import { Component, type ComponentChildren, type JSX, type TargetedKeyboardEvent, type TargetedMouseEvent, type TargetedPointerEvent } from 'preact';
import { BEAM, beamOf, CAR, ground, gridSpots, hitsCar, homeSpot, inBeam, isNarrow, popupSpots, restPose, type Pose, type PopupId, type Spot } from '../lib/lot';
import { leaver, newSim, noKeys, stepSim, type KeyName, type Keys, type Sim, type World } from '../lib/drive';
import { anyCustomised, cellKey, clearCustoms, customOf, loadCustoms, saveCustoms, withSaved, type Custom, type Customs } from '../lib/custom';
import { followTarget, newCamera, RETURN, stepCamera } from '../lib/follow';
import { departures, driveWorld, FADE, parkedCars, type ParkedCar } from '../lib/parked';
import type { LotScene, SceneView } from '../lib/scene/LotScene';
import { beamStyle, CarBody, CarDefs } from './FlatCars';
import { togglePaint } from '../lib/paint';
import PaintPopover from './PaintPopover';

const HINT_MS = 5000;
/** Milliseconds the camera takes to come home when a game ends, before the cars that left return. */
const HOME_MS = 600;
/** Milliseconds the canvas takes to fade in over the 2D cars. */
const CROSSFADE_MS = 300;
/** Seconds a quarter turn and a swing take in the 2D lot, matching where the 3D springs settle; the 3D lot uses springs. */
const TURN_S = 0.3;
const SWING_OUT_S = 0.17;
const SWING_BACK_S = 0.25;
const FIRM = 'cubic-bezier(.3,0,.1,1)';
/** How long a finger rests on a car before its colour popover or popup opens, and how far it may drift meanwhile (px). */
const LONG_PRESS = { ms: 500, slop: 10 };

const KEY_MAP: Record<string, KeyName> = {
  ArrowUp: 'up', w: 'up', ArrowDown: 'down', s: 'down', ArrowLeft: 'left', a: 'left', ArrowRight: 'right', d: 'right', ' ': 'handbrake',
};

interface Props {
  dialogId: string;
  card: { title: string; description: string; image: { src: string; width: number; height: number } };
}

interface State {
  /** Pointer on the tilted ground plane. */
  px: number;
  py: number;
  w: number;
  h: number;
  found: Partial<Record<PopupId, boolean>>;
  /** The popup a long press has brought up on touch, which stays until the next tap elsewhere. */
  held: PopupId | null;
  game: boolean;
  leaving: boolean;
  /** Set once the camera is home again: the cars that drove away return. */
  refill: boolean;
  hint: boolean;
  mounted: boolean;
  touch: boolean;
  /** What the visitor has turned and painted. */
  customs: Customs;
  /** The car whose colour is being chosen, and where its popover goes on screen. */
  picker: { spot: Spot; x: number; y: number } | null;
  /** Which renderer draws the cars: the 2D ones, both while they crossfade, or the 3D scene. */
  three: 'off' | 'fade' | 'on';
}

type PointerEv = TargetedPointerEvent<HTMLDivElement>;
type KeyEv = TargetedKeyboardEvent<HTMLDivElement>;
type MouseEv = TargetedMouseEvent<HTMLDivElement>;

function webgl2() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}

/**
 * A parked car in the 2D lot: the outer box turns it about its middle and the inner one swings it about its pivot, each on its own transition.
 * `arrive` is set while a game's first fade runs, so the world's extra cars fade in then, not each time the camera brings one back into view.
 */
function ParkedBody({ car, out, arrive }: { car: ParkedCar; out: boolean; arrive: boolean }) {
  const turn = `transform ${TURN_S}s ${FIRM}`;
  const swing = `transform ${car.rot === 0 ? SWING_BACK_S : SWING_OUT_S}s ${FIRM}`;
  // A car that is away (the one the player takes over, or one that drove off) is gone at once and returns with a fade.
  const fade = car.away ? 'opacity 0s' : `opacity ${FADE}s linear`;
  return (
    <div
      class={car.extra && arrive ? 'car arrive' : 'car'}
      style={`left: ${car.x - CAR.w / 2}px; top: ${car.y - CAR.h / 2}px; width: ${CAR.w}px; height: ${CAR.h}px; opacity: ${car.away || (car.extra && out) ? 0 : 1}; transform: rotate(${car.turns * 90}deg); transition: ${turn}, ${fade};`}
    >
      <CarBody
        lamp={car.lit ? '#fff6d8' : '#c3c6ca'}
        paint={car.paint}
        style={`left: 0; top: 0; width: 100%; height: 100%; transform-origin: 50% 82%; transform: rotate(${car.rot.toFixed(1)}deg); transition: ${swing};`}
      />
    </div>
  );
}

export default class FlatLot extends Component<Props, State> {
  state: State = { px: -9999, py: -9999, w: 1440, h: 900, found: {}, held: null, game: false, leaving: false, refill: false, hint: false, mounted: false, touch: false, customs: {}, picker: null, three: 'off' };

  root: HTMLDivElement | null = null;
  canvas: HTMLCanvasElement | null = null;
  scene: LotScene | null = null;
  view: SceneView | null = null;
  fadeTimer = 0;
  dead = false;
  motion: MediaQueryList | null = null;
  frame = 0;
  loop = 0;
  leaveTimer = 0;
  pressTimer = 0;
  pressAt = { x: 0, y: 0 };
  /** Set once a press has opened the popover, so the click that ends it does not also turn the car. */
  pressed = false;
  hintTimer = 0;
  last = 0;
  pending: Partial<State> = {};
  keys: Keys = noKeys();
  sim: Sim | null = null;
  world: World | null = null;
  /** Where the player's car started, the camera's zero, and the cars (by `row:col`) that are away for the game. */
  home: Pose = { x: 0, y: 0, a: 0 };
  gone: ReadonlySet<string> = new Set();
  cam = newCamera();

  get reduced() {
    return this.motion?.matches ?? false;
  }

  measure = () => {
    if (!this.root) return;
    const r = this.root.getBoundingClientRect();
    const { w, h } = this.state;
    if (!r.width || !r.height || (r.width === w && r.height === h)) return;
    // Keep the player at the same relative spot, so a rotated phone does not throw it off screen. The rest of the game starts over on the new grid.
    if (this.sim) {
      const was = ground(w, h);
      const now = ground(r.width, r.height);
      this.sim.player.x *= now.w / was.w;
      this.sim.player.y *= now.h / was.h;
      this.sim.player.tracks.fill(null);
      this.home = { ...this.home, x: (this.home.x * now.w) / was.w, y: (this.home.y * now.h) / was.h };
      // The home bay can move to another cell (a phone turned sideways has more columns): that car is the one away now.
      const gone = new Set(this.gone);
      gone.delete(cellKey(homeSpot(was)));
      gone.add(cellKey(homeSpot(now)));
      this.gone = gone;
      this.sim.traffic = [];
      this.sim.skids.clear();
      this.buildWorld(r.width, r.height);
    }
    // A bigger grid has cars the lot has not loaded yet; without them, the next save would drop what was stored for them.
    const cells = gridSpots(ground(r.width, r.height));
    this.setState(({ customs }) => ({ w: r.width, h: r.height, customs: withSaved(customs, cells) }));
  };

  componentDidMount() {
    this.motion = matchMedia('(prefers-reduced-motion: reduce)');
    window.addEventListener('scroll', this.dismiss, true);
    this.measure();
    const r = this.root?.getBoundingClientRect();
    const g = r?.width && r.height ? ground(r.width, r.height) : ground(this.state.w, this.state.h);
    this.setState({ mounted: true, touch: matchMedia('(pointer: coarse)').matches, customs: loadCustoms(gridSpots(g)) });
    window.addEventListener('resize', this.measure);
    void this.enable3d();
  }

  componentDidUpdate(_: Props, was: State) {
    if (this.scene && this.view) this.scene.update(this.view);
    if (was.customs !== this.state.customs) saveCustoms(this.state.customs, gridSpots(ground(this.state.w, this.state.h)));
  }

  componentWillUnmount() {
    this.dead = true;
    this.scene?.dispose();
    this.scene = null;
    window.removeEventListener('resize', this.measure);
    window.removeEventListener('scroll', this.dismiss, true);
    clearTimeout(this.fadeTimer);
    cancelAnimationFrame(this.frame);
    cancelAnimationFrame(this.loop);
    clearTimeout(this.leaveTimer);
    clearTimeout(this.hintTimer);
    clearTimeout(this.pressTimer);
  }

  /** Loads three.js and, once its first frame is drawn, crossfades the 2D cars into it; any failure leaves the 2D lot as it is. */
  async enable3d() {
    const canvas = this.canvas;
    if (!canvas || new URLSearchParams(location.search).has('flat') || !webgl2()) return;
    try {
      const { LotScene } = await import('../lib/scene/LotScene');
      if (this.dead) return;
      const scene = new LotScene(canvas, this.fallBack);
      this.scene = scene;
      scene.update(this.view!);
      await scene.ready;
      if (this.scene !== scene) return;
      this.setState({ three: 'fade' });
      this.fadeTimer = window.setTimeout(() => this.setState({ three: 'on' }), this.reduced ? 0 : CROSSFADE_MS);
    } catch (err) {
      console.warn('3D lot unavailable, keeping the 2D lot.', err);
      this.fallBack();
    }
  }

  /** The 3D scene failed or lost its context: draw the 2D cars again. */
  fallBack = () => {
    clearTimeout(this.fadeTimer);
    this.scene?.dispose();
    this.scene = null;
    if (!this.dead) this.setState({ three: 'off' });
  };

  move = (e: PointerEv) => {
    if (Math.hypot(e.clientX - this.pressAt.x, e.clientY - this.pressAt.y) > LONG_PRESS.slop) this.endPress();
    // The touch layout stays fixed from Play until the cars are back.
    if (this.state.game || this.state.leaving) return;
    // A touch switches to touch mode; only a mouse that really moved switches back, since browsers
    // also send zero-movement mouse events (after a layout change, for example) on touch screens.
    const mouse = e.pointerType === 'mouse' && (e.movementX !== 0 || e.movementY !== 0);
    const touch = e.pointerType === 'touch' || (!mouse && this.state.touch);
    if (touch !== this.state.touch) this.setState({ touch });
    const r = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - r.left;
    const my = e.clientY - r.top;
    const g = ground(r.width, r.height);
    const { x: px, y: py } = g.toPlane(mx, my);
    const popups = popupSpots(g);
    const over = (p: (typeof popups)[number]) =>
      mx > p.rect.left - 20 && mx < p.rect.right + 20 && my > p.rect.top - 20 && my < p.rect.bottom + 20;
    const stuck = popups.find((p) => this.state.found[p.id] && over(p));
    const fresh = popups
      .filter((p) => inBeam(restPose(p.spot, customOf(this.state.customs, p.spot).turns), px, py))
      .sort((a, b) => Math.abs(px - a.spot.x) - Math.abs(px - b.spot.x))[0];
    const shown = touch ? undefined : stuck ?? fresh;
    this.pending = { px, py, w: r.width, h: r.height, found: shown ? { [shown.id]: true } : {} };
    if (!this.frame) {
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.setState(this.pending as State);
      });
    }
  };

  /** The parked car seen at a viewport point, by where it rests, so one swinging away from the pointer can still be clicked. */
  carAt(clientX: number, clientY: number): Spot | null {
    if (!this.root || this.state.game || this.state.leaving) return null;
    const r = this.root.getBoundingClientRect();
    const g = ground(r.width, r.height);
    const { x, y } = g.toPlane(clientX - r.left, clientY - r.top);
    return gridSpots(g).find((s) => hitsCar(restPose(s, customOf(this.state.customs, s).turns), x, y)) ?? null;
  }

  /** A click on a car, but not on a popup or a control that happens to sit over it, turns it a quarter clockwise. */
  click = (e: MouseEv) => {
    if (this.pressed || (e.target as Element).closest('button, [role="dialog"]')) return;
    const spot = this.carAt(e.clientX, e.clientY);
    if (spot) this.change(spot, (car) => ({ ...car, turns: car.turns + 1 }));
  };

  change(spot: Spot, edit: (car: Custom) => Custom) {
    this.setState(({ customs }) => ({ customs: { ...customs, [cellKey(spot)]: edit(customOf(customs, spot)) } }));
  }

  /** Right-click on a car opens its colours; anywhere else, a popup or control over a car included, keeps the browser's own menu. */
  contextMenu = (e: MouseEv) => {
    if ((e.target as Element).closest('button, [role="dialog"]')) return;
    const spot = this.carAt(e.clientX, e.clientY);
    if (!spot) return;
    e.preventDefault();
    // A long press fires this too on some phones (Android): on the Play and Maze cars that press is for their popup, not the colours.
    const touch = (e as unknown as PointerEvent).pointerType === 'touch' || this.state.touch;
    if (touch && this.popupAt(spot)) return;
    this.openPicker(spot);
  };

  popupAt(spot: Spot) {
    return popupSpots(ground(this.state.w, this.state.h)).find((p) => p.spot.row === spot.row && p.spot.col === spot.col);
  }

  openPicker(spot: Spot) {
    clearTimeout(this.pressTimer);
    this.pressed = true;
    const centre = restPose(spot);
    const at = ground(this.state.w, this.state.h).toScreen(centre.x, centre.y);
    this.setState({ picker: { spot, x: at.x, y: at.y - 20 } });
  }

  /** Puts every car back as it was parked; the cars turn on forward to their upright heading instead of unwinding. */
  resetLot = () => {
    clearCustoms();
    this.setState(({ customs }) => ({
      customs: Object.fromEntries(Object.entries(customs).map(([key, { turns }]) => [key, { turns: Math.ceil(turns / 4) * 4, paint: [] }])),
      picker: null,
    }));
    this.root?.focus({ preventScroll: true });
  };

  closePicker = (refocus: boolean) => {
    this.setState({ picker: null });
    if (refocus) this.root?.focus({ preventScroll: true });
  };

  /** A finger resting on a car for long enough opens the same popover as a right-click; on the Play and Maze cars, their popup instead. */
  startPress(e: PointerEv) {
    this.pressed = false;
    clearTimeout(this.pressTimer);
    if (e.pointerType !== 'touch' || (e.target as Element).closest('button, [role="dialog"]')) return;
    const spot = this.carAt(e.clientX, e.clientY);
    if (!spot) return;
    this.pressAt = { x: e.clientX, y: e.clientY };
    const popup = this.popupAt(spot);
    this.pressTimer = window.setTimeout(() => (popup ? this.hold(popup.id) : this.openPicker(spot)), LONG_PRESS.ms);
  }

  hold(id: PopupId) {
    this.pressed = true;
    this.setState({ held: id });
  }

  dismiss = () => {
    if (this.state.held) this.setState({ held: null });
  };

  endPress = () => {
    clearTimeout(this.pressTimer);
  };

  down = (e: PointerEv) => {
    if (!(e.target as Element).closest('.popup')) this.dismiss();
    this.startPress(e);
    this.move(e);
  };

  leave = (e: PointerEv) => {
    this.endPress();
    if (e.pointerType !== 'touch' && !this.state.game) this.setState({ px: -9999, py: -9999, found: {} });
  };

  startGame = () => {
    clearTimeout(this.leaveTimer);
    clearTimeout(this.hintTimer);
    cancelAnimationFrame(this.loop);
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    const { w, h } = this.state;
    const g = ground(w, h);
    const cars = this.parkedAt(g);
    const home = cars.find((c) => c.home)!;
    const leaving = departures(g, cars, driveWorld(g, cars), Math.random);
    this.gone = new Set([home, ...leaving.map((d) => d.car)].map((c) => cellKey(c.spot)));
    this.buildWorld(w, h);
    this.home = { x: home.x, y: home.y, a: home.a };
    this.cam = newCamera();
    this.keys = noKeys();
    this.sim = newSim(this.home, home.paint, Math.random);
    // Under reduced motion the cars that would drive off are simply gone.
    if (!this.reduced) this.sim.traffic.push(...leaving.flatMap((d) => leaver(d.car, d.delay, this.world!, Math.random) ?? []));
    this.last = performance.now();
    this.setState({ found: {}, held: null, leaving: false, refill: false, game: true, hint: true, picker: null });
    this.hintTimer = window.setTimeout(() => this.setState({ hint: false }), HINT_MS);
    this.root?.focus({ preventScroll: true });
    this.loop = requestAnimationFrame(this.tick);
  };

  /** The camera glides home while the cars fade out, then the cars that drove away return. */
  exitGame = () => {
    clearTimeout(this.leaveTimer);
    clearTimeout(this.hintTimer);
    this.keys = noKeys();
    this.setState({ game: false, leaving: true, hint: false, px: -9999, py: -9999, found: {} }, () =>
      this.root?.querySelector<HTMLButtonElement>('.play')?.focus({ preventScroll: true }),
    );
    const wait = (ms: number, then: () => void) => {
      this.leaveTimer = window.setTimeout(then, this.reduced ? 0 : ms);
    };
    wait(HOME_MS, () => {
      this.setState({ refill: true });
      wait(FADE * 1000 + 100, () => {
        cancelAnimationFrame(this.loop);
        this.sim = this.world = null;
        this.gone = new Set();
        this.cam = newCamera();
        this.setState({ leaving: false, refill: false });
      });
    });
  };

  /** The parked cars as a game sees them: at rest, whatever the pointer is doing. */
  parkedAt(g: ReturnType<typeof ground>) {
    const { customs, touch } = this.state;
    return parkedCars(g, { px: -9999, py: -9999, lit: new Set(), customs, scene: true, touch, reduced: true });
  }

  buildWorld(w: number, h: number) {
    const g = ground(w, h);
    this.world = driveWorld(g, this.parkedAt(g), this.gone);
  }

  tick = (now: number) => {
    const { sim, world } = this;
    const { game, leaving, w, h } = this.state;
    if (!sim || !world || !(game || leaving)) return;
    // The first frame's timestamp can predate the click that started the loop.
    const dt = Math.max(0, (now - this.last) / 1000);
    this.last = now;
    const g = ground(w, h);
    if (game) stepSim(sim, this.keys, dt, world, Math.random);
    stepCamera(this.cam, game ? followTarget(g, sim.player, this.home) : { x: 0, y: 0 }, g, dt, this.reduced, game ? undefined : RETURN);
    this.forceUpdate();
    this.loop = requestAnimationFrame(this.tick);
  };

  keyDown = (e: KeyEv) => {
    if (!this.state.game) return;
    if (e.key === 'Escape') return this.exitGame();
    const k = KEY_MAP[e.key] ?? KEY_MAP[e.key.toLowerCase()];
    if (!k || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    this.keys[k] = true;
  };

  keyUp = (e: KeyEv) => {
    const k = KEY_MAP[e.key] ?? KEY_MAP[e.key.toLowerCase()];
    if (k) this.keys[k] = false;
  };

  /** Focus leaving the lot or anything in it (the Exit button, another window) would swallow the key-up. */
  release = () => {
    this.keys = noKeys();
  };

  openProject = () => {
    (document.getElementById(this.props.dialogId) as HTMLDialogElement | null)?.showModal();
  };

  /** A held on-screen button; the captured pointer keeps it down even if the finger slides off. */
  pad(k: KeyName, label: string, className: string, children: ComponentChildren) {
    const down = (e: TargetedPointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      this.keys[k] = true;
    };
    const up = () => {
      this.keys[k] = false;
    };
    return (
      <button
        type="button"
        class={`${className}${this.keys[k] ? ' on' : ''}`}
        aria-label={label}
        onPointerDown={down}
        onPointerUp={up}
        onPointerCancel={up}
        onLostPointerCapture={up}
        onContextMenu={(e) => e.preventDefault()}
      >
        {children}
      </button>
    );
  }

  render({ card }: Props, { px, py, w, h, found, held, game, leaving, refill, hint, mounted, touch, customs, picker, three }: State) {
    const scene = game || leaving;
    const reduced = this.reduced;
    const g = ground(w, h);
    const popups = mounted ? popupSpots(g, touch) : [];
    const shown = (id: PopupId) => !scene && (held === id || !!found[id]);
    const litSpots = new Set(popups.filter((p) => shown(p.id)).map((p) => p.spot));

    const gone = game || (leaving && !refill) ? this.gone : undefined;
    const parked = mounted ? parkedCars(g, { px, py, lit: litSpots, customs, scene, touch, reduced, gone }) : [];
    const { x: panX, y: panY } = { x: this.cam.x.x, y: this.cam.y.x };
    // In a game the 2D lot only draws what the camera can see.
    const visible = (c: Pose) => !scene || (c.x > panX - 150 && c.x < panX + g.w + 150 && c.y > panY - 150 && c.y < panY + g.h + 150);
    const arriving = game && (this.sim?.time ?? 0) < FADE;
    const cars: JSX.Element[] = [];
    const beams: JSX.Element[] = [];
    const masks: string[] = [];

    for (const car of parked) {
      if (car.lit) {
        const beam = beamOf(car);
        beams.push(
          <div
            aria-hidden="true"
            style={beamStyle(`left: ${beam.nose.x - BEAM.w / 2}px; top: ${beam.nose.y + 6 - BEAM.h}px; transform-origin: 50% ${BEAM.h - 6}px; transform: rotate(${car.a}rad);`)}
          />,
        );
        masks.push(`radial-gradient(ellipse ${beam.rx}px ${beam.ry}px at ${beam.centre.x}px ${beam.centre.y}px, #000 55%, transparent 100%)`);
      }
      if (three === 'on') continue;
      if (visible(car)) cars.push(<ParkedBody key={cellKey(car.spot)} car={car} out={leaving} arrive={arriving} />);
    }

    const carAt = (c: Pose & { fade?: number }, z: number) =>
      `left: 0; top: 0; width: ${CAR.w}px; height: ${CAR.h}px; transform: translate(${(c.x - CAR.w / 2).toFixed(1)}px, ${(c.y - CAR.h / 2).toFixed(1)}px) rotate(${c.a}rad); z-index: ${z}; opacity: ${game ? c.fade ?? 1 : 0}; transition: ${game ? 'none' : `opacity ${FADE}s`};`;

    const { sim } = this;
    this.view = {
      w,
      h,
      parked,
      game,
      player: scene && sim ? sim.player : null,
      traffic: scene && sim ? sim.traffic : [],
      skids: game && sim ? sim.skids : null,
      time: sim?.time ?? 0,
      camera: { x: panX, y: panY },
      reduced,
    };
    const road =
      three === 'off' && scene && sim ? (
        <div aria-hidden="true" class="layer">
          {sim.traffic.map((c) => (
            <CarBody lamp="#c3c6ca" paint={c.paint} style={carAt(c, 1)} />
          ))}
          <CarBody lamp="#fff6d8" paint={sim.player.paint} beam={beamStyle(`left: ${(CAR.w - BEAM.w) / 2}px; bottom: 94%;`)} style={carAt(sim.player, 2)} />
        </div>
      ) : null;

    // Beyond the beams' reach on a phone-width layout, so shown outright there, as on touch.
    const mask = (touch || isNarrow(w)) && !scene ? 'none' : masks.length ? masks.join(', ') : 'linear-gradient(transparent, transparent)';
    // Anchored by the bottom edge so a card taller than expected grows upward, never into its car.
    const popupStyle = (id: PopupId) => {
      const p = popups.find((q) => q.id === id)!;
      return `left: ${p.rect.left}px; bottom: ${h - p.rect.bottom}px; width: ${p.w}px; min-height: ${p.h}px;`;
    };
    const inert = game;
    const overCar = !scene && !touch && parked.some((c) => hitsCar(c, px, py));
    // Hello is painted on the ground just ahead of row 0, so row 0's beams cover it; sized up against the foreshortening.
    const helloTop = mounted ? gridSpots(g)[0]!.front - (isNarrow(w) ? 600 : 150) : 0;
    const helloSize = Math.min(110, w * 0.26);

    return (
      <div
        ref={(el) => { this.root = el; }}
        class="lot"
        tabIndex={-1}
        role={game ? 'application' : undefined}
        aria-label={game ? 'Free driving. Arrow keys or WASD to drive, Space for the handbrake, Escape to exit.' : undefined}
        onPointerMove={this.move}
        onPointerDown={this.down}
        onPointerUp={this.endPress}
        onPointerCancel={this.endPress}
        onContextMenu={this.contextMenu}
        onPointerLeave={this.leave}
        onClick={this.click}
        onKeyDown={this.keyDown}
        onKeyUp={this.keyUp}
        onFocusOut={this.release}
        style={`cursor: ${game || touch ? 'default' : overCar ? 'pointer' : 'crosshair'}; touch-action: ${game ? 'none' : 'manipulation'};`}
      >
        <CarDefs />

        <div class="ground" style={`top: ${g.top}px; width: ${g.w}px; height: ${g.h}px; transform: perspective(${g.persp}px) rotateX(${g.deg}deg);`}>
          {beams}

          <div class="hello" style={`-webkit-mask-image: ${mask}; mask-image: ${mask}; opacity: ${scene ? 0 : 1};`}>
            <h1 style={`top: ${helloTop}px; font-size: ${helloSize}px;`}>Hello</h1>
          </div>

          <div class="pan" style={`transform: translate(${-panX}px, ${-panY}px);`}>
            <div aria-hidden="true" class="cars" style={three === 'fade' ? 'opacity: 0;' : undefined}>{cars}</div>

            {road}
          </div>
        </div>

        <canvas ref={(el) => { this.canvas = el; }} class={`stage${three === 'off' ? '' : ' on'}`} aria-hidden="true" />

        {mounted && (
          <>
            <button
              type="button"
              class={`popup card${shown('maze') ? ' shown' : ''}`}
              style={popupStyle('maze')}
              onClick={this.openProject}
              aria-haspopup="dialog"
              inert={inert}
            >
              <img src={card.image.src} width={card.image.width} height={card.image.height} alt="" />
              <span class="card-text">
                <span class="card-title">{card.title}</span>
                <span class="card-desc">{card.description}</span>
                <span class="card-open">Open project →</span>
              </span>
            </button>
            <button
              type="button"
              class={`popup play${shown('play') ? ' shown' : ''}`}
              style={popupStyle('play')}
              onClick={this.startGame}
              aria-label="Drive around the lot"
              inert={inert}
            >
              <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M8 5v14l11-7z" fill="#2b2d2f" />
              </svg>
            </button>
          </>
        )}

        {mounted && !scene && anyCustomised(customs, gridSpots(g)) && (
          <button type="button" class="btn reset" onClick={this.resetLot}>
            Reset lot
          </button>
        )}

        {picker && (
          <PaintPopover
            x={picker.x}
            y={picker.y}
            bounds={{ w, h }}
            current={customOf(customs, picker.spot).paint}
            onPick={(id) => this.change(picker.spot, (car) => ({ ...car, paint: togglePaint(car.paint, id) }))}
            onReset={() => {
              this.change(picker.spot, ({ turns }) => ({ turns: Math.ceil(turns / 4) * 4, paint: [] }));
              this.closePicker(true);
            }}
            onClose={this.closePicker}
          />
        )}

        {game && (
          <>
            <button type="button" class="btn exit" onClick={this.exitGame}>Exit</button>
            <div class="hint" style={`opacity: ${hint ? 1 : 0};`}>{touch ? 'Use the buttons to drive' : 'Arrows or WASD to drive · Space for the handbrake · Esc to exit'}</div>
          </>
        )}

        {game && touch && (
          <>
            <div class="pad pad-left">
              {this.pad('left', 'Steer left', '', <svg viewBox="0 0 24 24"><path d="M15 4 7 12l8 8" /></svg>)}
              {this.pad('right', 'Steer right', '', <svg viewBox="0 0 24 24"><path d="m9 4 8 8-8 8" /></svg>)}
            </div>
            <div class="pad pad-right">
              {this.pad('handbrake', 'Handbrake', 'hand', 'Hand brake')}
              {this.pad('down', 'Brake', 'brake', 'Brake')}
              {this.pad('up', 'Gas', 'gas', 'Gas')}
            </div>
          </>
        )}
      </div>
    );
  }
}
