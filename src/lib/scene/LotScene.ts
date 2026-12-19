/** The 3D lot: real cars, lighting, reflections and shadows over the DOM ground, drawn only while something moves. */

import {
  ACESFilmicToneMapping,
  AmbientLight,
  Box3,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  PCFShadowMap,
  PMREMGenerator,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShadowMaterial,
  SpotLight,
  Vector3,
  WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ground, swungPose, type Pose } from '../lot';
import { FADE, type ParkedCar } from '../parked';
import type { PaintId } from '../paint';
import type { SkidTrail } from '../skids';
import { createCarParts, disposeCarParts } from './car';
import { fitCamera, lotTilt, toLot } from './camera';
import { CarFleet } from './fleet';
import { SkidMarks } from './skidmarks';
import { stepSpring, type Spring, type SpringTune } from './spring';

/** What the shell wants drawn; the scene owns every animation between two views. */
export interface SceneView {
  w: number;
  h: number;
  parked: readonly ParkedCar[];
  /** Free driving: the home car gives way to the player and the traffic. */
  game: boolean;
  player: Driven | null;
  traffic: readonly Driven[];
  /** The tyre marks of the game and the simulation time they are aged by. */
  skids: SkidTrail | null;
  time: number;
  /** How far the view window is panned from the home view, in plane px. */
  camera: { x: number; y: number };
  reduced: boolean;
}

/** A car that is being driven rather than parked; `fade` is how present it is, 1 unless it is giving up and leaving. */
export type Driven = Pose & { paint: PaintId | null; fade?: number };

/** Every spring is critically damped, so nothing overshoots: swinging out settles in about 0.17 s, back in 0.25 s, and a quarter turn in 0.3 s, like the 2D transitions. */
const SWING: Record<'out' | 'back', SpringTune> = { out: { omega: 40, zeta: 1 }, back: { omega: 26, zeta: 1 } };
const TURN: SpringTune = { omega: 22, zeta: 1 };
const GLOW_RATE = 14;
const PARKED_MAX = 600;
const DYNAMIC_MAX = 48;
const SPOTS = 3;
const KEY = new Vector3(-0.6, 1, -0.5).normalize();

const ease = (t: number) => t * t * (3 - 2 * t);
const approach = (v: number, to: number, step: number) => (v < to ? Math.min(to, v + step) : Math.max(to, v - step));

interface Slot {
  light: SpotLight;
  /** Index of the parked car it follows, or -1. */
  car: number;
  level: number;
}

export class LotScene {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera();
  private readonly lot = new Group();
  /** Everything that moves with the plane as the camera pans; the floor and key light stay put over the view. */
  private readonly pan = new Group();
  private readonly parts = createCarParts();
  private readonly skids = new SkidMarks();
  private readonly parked: CarFleet;
  private readonly dynamic: CarFleet;
  private readonly floor: Mesh;
  private readonly key = new DirectionalLight(0xfff0dc, 2);
  private readonly slots: Slot[];
  private readonly playerLight: SpotLight;
  private readonly envTarget;

  private view: SceneView | null = null;
  private size = { w: 0, h: 0, dpr: 0 };
  private swings: Spring[] = [];
  /** In quarter turns. */
  private turns: Spring[] = [];
  /** How far each parked car has faded in; one that is away is gone at once and fades back in. */
  private fades: number[] = [];
  private glows: number[] = [];
  private shown = 1;
  private last = 0;
  private frame = 0;
  private animating = false;
  private firstDraw = () => {};
  /** Resolves once shaders are compiled and the first frame is on the canvas. */
  readonly ready: Promise<void>;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly onLost: () => void) {
    const renderer = (this.renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' }));
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = ACESFilmicToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;

    canvas.addEventListener('webglcontextlost', this.onContextLost);
    document.addEventListener('visibilitychange', this.onVisibility);

    const pmrem = new PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    this.envTarget = pmrem.fromScene(room, 0.04);
    this.scene.environment = this.envTarget.texture;
    this.scene.environmentIntensity = 0.45;
    room.dispose();
    pmrem.dispose();

    this.scene.add(this.lot, new AmbientLight(0xffffff, 0.15), new HemisphereLight(0xdde6f0, 0x4b4e51, 0.4));

    this.parked = new CarFleet(this.parts, PARKED_MAX);
    this.dynamic = new CarFleet(this.parts, DYNAMIC_MAX);

    this.floor = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new ShadowMaterial({ opacity: 0.5 }));
    this.floor.receiveShadow = true;

    const { key } = this;
    key.castShadow = true;
    key.shadow.mapSize.setScalar(matchMedia('(pointer: coarse)').matches ? 1024 : 2048);
    key.shadow.radius = 3;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.6;

    const spot = () => {
      const light = new SpotLight(0xfff0d0, 0, 0, 0.5, 1, 0);
      this.pan.add(light, light.target);
      return light;
    };
    this.slots = Array.from({ length: SPOTS }, () => ({ light: spot(), car: -1, level: 0 }));
    this.playerLight = spot();

    this.pan.add(this.skids.mesh, this.parked.group, this.dynamic.group);
    this.lot.add(this.floor, this.pan, key, key.target);

    this.ready = new Promise<void>((resolve) => {
      this.firstDraw = resolve;
    });
    renderer.compileAsync(this.scene, this.camera).catch(() => {});
  }

  resize(w: number, h: number) {
    // The pixel ratio changes on its own when the window moves to another screen.
    const dpr = Math.min(devicePixelRatio, 2);
    if (this.size.w === w && this.size.h === h && this.size.dpr === dpr) return;
    this.size = { w, h, dpr };
    const g = fitCamera(this.camera, w, h);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.lot.rotation.x = lotTilt(g);
    this.lot.position.set(0, 0, 0);
    this.floor.position.set(0, 0, -g.h / 2);
    this.floor.scale.set(w + 400, 1, g.h + 400);
    this.fitShadow(w, g.h);
  }

  update(view: SceneView) {
    const was = this.view;
    this.view = view;
    this.resize(view.w, view.h);
    this.pan.position.set(-view.camera.x, 0, -view.camera.y);
    if (!was || was.game !== view.game) {
      if (view.game && !this.animating) this.last = 0;
      if (view.game) this.shown = 1;
    }
    // While driving the shell renders every frame, so draw in step with it rather than a frame later.
    if (view.game) this.draw(performance.now());
    else this.request();
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.parked.dispose();
    this.dynamic.dispose();
    this.skids.dispose();
    disposeCarParts(this.parts);
    this.floor.geometry.dispose();
    (this.floor.material as ShadowMaterial).dispose();
    this.envTarget.dispose();
    this.key.shadow.dispose();
    this.renderer.dispose();
  }

  private onContextLost = (e: Event) => {
    e.preventDefault();
    cancelAnimationFrame(this.frame);
    this.onLost();
  };

  private onVisibility = () => {
    if (!document.hidden) this.request();
  };

  /** Fits the key light's shadow camera around the lot, in its own light space. */
  private fitShadow(w: number, h: number) {
    const { key, lot } = this;
    key.position.copy(KEY).multiplyScalar(1200).add(new Vector3(0, 0, -h / 2));
    key.target.position.set(0, 0, -h / 2);
    lot.updateMatrixWorld(true);
    const cam = key.shadow.camera;
    cam.position.setFromMatrixPosition(key.matrixWorld);
    cam.lookAt(key.target.getWorldPosition(new Vector3()));
    cam.updateMatrixWorld();
    const box = new Box3();
    for (const x of [-w / 2 - 40, w / 2 + 40]) {
      for (const y of [0, 45]) {
        for (const z of [-h - 40, 40]) box.expandByPoint(lot.localToWorld(new Vector3(x, y, z)).applyMatrix4(cam.matrixWorldInverse));
      }
    }
    Object.assign(cam, { left: box.min.x, right: box.max.x, bottom: box.min.y, top: box.max.y, near: -box.max.z, far: -box.min.z });
    cam.updateProjectionMatrix();
  }

  private request() {
    if (this.frame) return;
    // After idling, restart the clock so the first frame does not jump by the whole idle time.
    if (!this.animating) this.last = 0;
    this.frame = requestAnimationFrame(this.loop);
  }

  private loop = (now: number) => {
    this.frame = 0;
    if (this.view?.game) return;
    this.draw(now);
    if (this.animating) this.frame = requestAnimationFrame(this.loop);
  };

  private draw(now: number) {
    const { view, renderer } = this;
    if (!view || document.hidden || renderer.getContext().isContextLost()) return;
    const dt = this.last ? Math.min(0.1, Math.max(0, (now - this.last) / 1000)) : 0;
    this.last = now;
    this.animating = this.step(view, dt);
    renderer.shadowMap.needsUpdate = true;
    renderer.render(this.scene, this.camera);
    this.firstDraw();
  }

  /** Advances every animation by `dt` and writes the fleets; true while any is still moving. */
  private step(view: SceneView, dt: number): boolean {
    const { parked, reduced, game } = view;
    const g = ground(view.w, view.h);
    const n = Math.min(parked.length, PARKED_MAX);
    let busy = false;
    let drawn = 0;

    if (this.swings.length !== n) {
      // The cars the game adds beyond the screen's grid start unseen.
      const grow = <T>(old: T[], make: (c: ParkedCar) => T) => parked.slice(0, n).map((c, i) => old[i] ?? make(c));
      this.swings = grow(this.swings, () => ({ x: 0, v: 0 }));
      this.turns = grow(this.turns, (c) => ({ x: c.turns, v: 0 }));
      this.glows = grow(this.glows, () => 0);
      this.fades = grow(this.fades, (c) => +!c.extra);
    }

    for (let i = 0; i < n; i++) {
      const car = parked[i]!;
      const swing = this.swings[i]!;
      const turn = this.turns[i]!;
      if (reduced) {
        swing.x = car.rot;
        swing.v = 0;
        turn.x = car.turns;
        turn.v = 0;
      } else {
        if (!stepSpring(swing, car.rot, dt, car.rot === 0 ? SWING.back : SWING.out)) busy = true;
        if (!stepSpring(turn, car.turns, dt, TURN)) busy = true;
      }

      const glow = (this.glows[i] = reduced ? +car.lit : approach(this.glows[i]!, +car.lit, dt * GLOW_RATE));
      if (glow !== +car.lit) busy = true;

      // A car that is away is gone at once, being replaced by the driven one; it fades back in when it returns. The extra cars of the world come and go with the game.
      const present = +!(car.away || (car.extra && !game));
      const fade = (this.fades[i] = car.away || reduced ? present : approach(this.fades[i]!, present, dt / FADE));
      if (fade !== present) busy = true;
      if (fade === 0) continue;
      const pose = swungPose({ x: car.x, y: car.y, a: (turn.x * Math.PI) / 2 }, swing.x);
      const at = toLot(g, pose.x, pose.y);
      this.parked.set(drawn++, at.x, at.z, pose.a, ease(fade), glow, car.paint);
    }
    this.parked.commit(drawn);

    // The player and traffic appear at once with the game and fade out together once it ends.
    this.shown = reduced || game ? +game : approach(this.shown, 0, dt / FADE);
    if (this.shown > 0 && this.shown < 1) busy = true;
    const cars = view.player ? [view.player, ...view.traffic].slice(0, DYNAMIC_MAX) : [];
    cars.forEach((c, i) => {
      const at = toLot(g, c.x, c.y);
      this.dynamic.set(i, at.x, at.z, c.a, ease(this.shown * (c.fade ?? 1)), i === 0 ? 1 : 0, c.paint);
    });
    this.dynamic.commit(this.shown > 0 ? cars.length : 0);
    this.skids.update(view.skids, view.time, g);

    this.light(view, g.w, g.h, dt) && (busy = true);
    return busy;
  }

  /** Points the pooled headlight spots at the lit cars and the player; the count never changes, so nothing recompiles. */
  private light(view: SceneView, w: number, h: number, dt: number): boolean {
    const g = ground(w, h);
    let busy = false;
    const lit = new Set<number>();
    view.parked.forEach((c, i) => c.lit && lit.add(i));

    for (const slot of this.slots) {
      const car = view.parked[slot.car];
      if (!car) {
        Object.assign(slot, { car: -1, level: 0 });
        slot.light.intensity = 0;
        continue;
      }
      slot.level = approach(slot.level, lit.has(slot.car) ? 1 : 0, dt * GLOW_RATE);
      if (slot.level === 0) slot.car = -1;
      busy ||= slot.level > 0 && slot.level < 1;
      this.aim(slot.light, g, swungPose(car, this.swings[slot.car]?.x ?? 0), slot.level * 3);
    }
    for (const i of lit) {
      const free = this.slots.find((s) => s.car < 0);
      if (!free || this.slots.some((s) => s.car === i)) continue;
      Object.assign(free, { car: i, level: 0 });
      busy = true;
    }

    const p = view.player;
    if (p) this.aim(this.playerLight, g, p, 3 * ease(this.shown));
    else this.playerLight.intensity = 0;
    return busy;
  }

  private aim(light: SpotLight, g: ReturnType<typeof ground>, car: Pose, intensity: number) {
    const fx = Math.sin(car.a);
    const fz = -Math.cos(car.a);
    const at = toLot(g, car.x, car.y);
    light.position.set(at.x - fx * 20, 50, at.z - fz * 20);
    light.target.position.set(at.x + fx * 140, 0, at.z + fz * 140);
    light.intensity = intensity;
  }
}
