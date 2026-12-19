/** The camera of a game: the view window's offset from the home view, in plane px, following the player without overshoot. No DOM. */

import type { Body } from './collide';
import { worldBounds, type Ground, type Pose } from './lot';
import { stepSpring, type Spring, type SpringTune } from './scene/spring';

export interface Camera {
  x: Spring;
  y: Spring;
}

/** Critically damped, so it settles in about 1.4 s and never overshoots; it looks `ahead` seconds along the player's velocity, by at most `max` px. */
export const FOLLOW: SpringTune = { omega: 4, zeta: 1 };
/** Coming home at the end of a game, faster. */
export const RETURN: SpringTune = { omega: 7, zeta: 1 };
const LOOK = { ahead: 0.5, max: 260 };

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export const newCamera = (): Camera => ({ x: { x: 0, v: 0 }, y: { x: 0, v: 0 } });

/** Where the camera wants to be: the player kept where its home bay sits on screen, a little ahead, and never showing beyond the world. */
export function followTarget(g: Ground, player: Body, home: Pose): { x: number; y: number } {
  const world = worldBounds(g);
  const ahead = (v: number) => clamp(v * LOOK.ahead, -LOOK.max, LOOK.max);
  return {
    x: clamp(player.x - home.x + ahead(player.vx), world.left, world.right - g.w),
    y: clamp(player.y - home.y + ahead(player.vy), world.top, world.bottom - g.h),
  };
}

/** Eases the camera toward `to` (or snaps if `reduced`), never past the world; true once at rest. */
export function stepCamera(cam: Camera, to: { x: number; y: number }, g: Ground, dt: number, reduced: boolean, tune = FOLLOW): boolean {
  const world = worldBounds(g);
  let rest = true;
  for (const [s, target, lo, hi] of [
    [cam.x, to.x, world.left, world.right - g.w],
    [cam.y, to.y, world.top, world.bottom - g.h],
  ] as const) {
    if (reduced) {
      s.x = target;
      s.v = 0;
      continue;
    }
    rest = stepSpring(s, target, dt, tune) && rest;
    if (s.x < lo || s.x > hi) {
      s.x = clamp(s.x, lo, hi);
      s.v = 0;
    }
  }
  return rest;
}
