/** What each parked car is doing, from the pointer, the game state and the visitor's changes: the one view model both renderers draw. */

import { cellKey, customOf, type Customs } from './custom';
import { exitPlan, type World } from './drive';
import { CAR, gridSpots, homeBounds, homeSpot, inBeam, lanes, restPose, worldBounds, worldSpots, type Ground, type Pose, type Spot } from './lot';
import type { PaintId } from './paint';

/** Seconds the player and the car it replaced take to cross-fade. */
export const FADE = 0.6;
/** Cars within this many plane px of the cursor swing aside, up to `deg` degrees; the side eases through zero across the car's middle half-width. */
export const SWING = { reach: 90, deg: 38 };

const smoothstep = (t: number) => t * t * (3 - 2 * t);

/** A parked car at its resting pose, with the swing the pointer gives it. */
export interface ParkedCar extends Pose {
  spot: Spot;
  /** Clockwise quarter turns the visitor has given it, so `a` is `turns` quarter circles. */
  turns: number;
  paint: PaintId | null;
  /** Degrees to swing, clockwise on screen, on top of its heading. */
  rot: number;
  lit: boolean;
  /** The car the player takes over. */
  home: boolean;
  /** Beyond the screen's own grid: only there during a game, where the world is larger. */
  extra: boolean;
  /** Not in its bay for now: the player's car, or one that has driven away. */
  away: boolean;
}

export interface ParkedInput {
  /** Pointer in plane coordinates. */
  px: number;
  py: number;
  /** Spots whose popup is showing, which keeps their lights on. */
  lit: ReadonlySet<Spot>;
  customs: Customs;
  /** A game is running or just ending: no car swings or lights up, and the lot spreads out into the world. */
  scene: boolean;
  /** Cells (`row:col`) whose car is away. */
  gone?: ReadonlySet<string>;
  touch: boolean;
  reduced: boolean;
}

export function parkedCars(g: Ground, { px, py, lit, customs, scene, touch, reduced, gone }: ParkedInput): ParkedCar[] {
  const home = homeSpot(g);
  const grid = new Set(gridSpots(g));
  return (scene ? worldSpots(g) : gridSpots(g)).map((spot) => {
    const { turns, paint } = customOf(customs, spot);
    const pose = restPose(spot, turns);
    const isLit = !scene && (lit.has(spot) || inBeam(pose, px, py));
    let rot = 0;
    const d = Math.hypot(px - pose.x, py - pose.y);
    if (!scene && !touch && !reduced && !isLit && d < SWING.reach) {
      // Which side of its own middle the pointer is on, whatever way the car faces.
      const side = (px - pose.x) * Math.cos(pose.a) + (py - pose.y) * Math.sin(pose.a);
      rot = -Math.max(-1, Math.min(1, side / (CAR.w / 2))) * SWING.deg * smoothstep(Math.min(1, 1.15 - d / SWING.reach));
    }
    return { ...pose, spot, turns, paint, rot, lit: isLit, home: spot === home, extra: !grid.has(spot), away: !!gone?.has(cellKey(spot)) };
  });
}

/** What a game is played on: every parked car but the home one and those that have left stands as a solid obstacle, and traffic runs along the aisles between them. */
export function driveWorld(g: Ground, cars: readonly ParkedCar[], gone: ReadonlySet<string> = new Set()): World {
  const { left, top, right, bottom } = worldBounds(g);
  return {
    x: left,
    y: top,
    w: right - left,
    h: bottom - top,
    obstacles: cars.filter((c) => !c.home && !gone.has(cellKey(c.spot))).map(({ x, y, a }) => ({ x, y, a })),
    lanes: lanes(g, worldSpots(g), worldBounds(g)),
  };
}

/** Share of the cars on screen that drive away as a game starts, and the seconds over which they start up. */
export const DEPART = { share: 1 / 3, start: [0.25, 2.75] as const };

export interface Departure {
  car: ParkedCar;
  /** Seconds after the game starts that it pulls out. */
  delay: number;
}

const distance = (a: Pose, b: Pose) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * The cars that drive away as a game starts: about a third of those on screen, never the home car and only ones that can pull out
 * (upright or upside down, with an aisle to join). The home bay's neighbours go first, the rest are spread out evenly, and they start up in turn nearest the home bay first.
 */
export function departures(g: Ground, cars: readonly ParkedCar[], world: World, rng: () => number): Departure[] {
  const { left, top, right, bottom } = homeBounds(g);
  const onScreen = cars.filter((c) => c.x > left && c.x < right && c.y > top && c.y < bottom);
  const home = cars.find((c) => c.home);
  if (!home) return [];
  const free = onScreen.filter((c) => !c.home && exitPlan(c, world));
  const picked: ParkedCar[] = [];
  const take = (c: ParkedCar) => {
    picked.push(c);
    free.splice(free.indexOf(c), 1);
  };
  const quota = Math.min(free.length, Math.round(onScreen.length * DEPART.share));
  for (const c of [...free].sort((a, b) => distance(a, home) - distance(b, home))) {
    if (picked.length < Math.min(2, quota) && distance(c, home) < CAR.pitchX * 1.6) take(c);
  }
  while (picked.length < quota) {
    const scored = free.map((c) => ({ c, score: Math.min(...picked.map((p) => distance(c, p)), CAR.pitchY * 3) * (0.7 + 0.6 * rng()) }));
    take(scored.reduce((best, s) => (s.score > best.score ? s : best)).c);
  }
  const [from, to] = DEPART.start;
  return picked
    .sort((a, b) => distance(a, home) - distance(b, home))
    .map((car, i) => ({ car, delay: from + ((to - from) * i) / Math.max(1, picked.length - 1) }));
}
