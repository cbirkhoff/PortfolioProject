/** What each parked car is doing, from the pointer, the game state and the visitor's changes: the one view model both renderers draw. */

import { customOf, type Customs } from './custom';
import type { World } from './drive';
import { CAR, gridSpots, homeSpot, inBeam, lanes, restPose, type Ground, type Pose, type Spot } from './lot';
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
}

export interface ParkedInput {
  /** Pointer in plane coordinates. */
  px: number;
  py: number;
  /** Spots whose popup is showing, which keeps their lights on. */
  lit: ReadonlySet<Spot>;
  customs: Customs;
  /** A game is running or just ending: no car swings or lights up. */
  scene: boolean;
  touch: boolean;
  reduced: boolean;
}

export function parkedCars(g: Ground, { px, py, lit, customs, scene, touch, reduced }: ParkedInput): ParkedCar[] {
  const home = homeSpot(g);
  return gridSpots(g).map((spot) => {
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
    return { ...pose, spot, turns, paint, rot, lit: isLit, home: spot === home };
  });
}

/** What a game is played on: every parked car but the home one stands as a solid obstacle, and traffic runs along the aisles between them. */
export const driveWorld = (g: Ground, cars: readonly ParkedCar[]): World => ({
  w: g.w,
  h: g.h,
  obstacles: cars.filter((c) => !c.home).map(({ x, y, a }) => ({ x, y, a })),
  lanes: lanes(g),
});

