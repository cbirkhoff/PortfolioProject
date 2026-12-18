/** Free-drive physics and the crossing cars that steer around the player. No DOM. */

import { CAR } from './lot';

export type KeyName = 'up' | 'down' | 'left' | 'right';
export type Keys = Record<KeyName, boolean>;
export const noKeys = (): Keys => ({ up: false, down: false, left: false, right: false });

/** Heading `a` is in radians, 0 pointing up, so the nose is at (sin a, -cos a). */
export interface Car {
  x: number;
  y: number;
  a: number;
}

export interface Player extends Car {
  vx: number;
  vy: number;
}

export interface Crossing extends Car {
  speed: number;
  /** Turn rate, eased toward its target so the heading never twitches. */
  yaw: number;
  /** Side it is passing an obstacle on (-1 left, 1 right), kept until the way is clear so it never dithers between two. */
  dodge: number;
  /** Cruising speed and heading it returns to once the way is clear. */
  cruise: number;
  course: number;
  /** Ticks spent entirely off screen; past `CROSSING.linger` the car is gone. */
  away: number;
}

export interface Traffic {
  cars: Crossing[];
  /** Ticks until the next spawn. */
  wait: number;
}

type Rng = () => number;

/** Per-tick values at 60fps; `dt` scales them to the real frame time. */
const TUNE = { top: 7, accel: 0.18, brake: 0.38, reverse: 0.1, maxReverse: 2.5, drag: 0.025, grip: 0.6, yawGain: 0.02, yawMax: 0.045 };
const CROSSING = {
  max: 3,
  wait: [150, 300],
  speed: [2.5, 4],
  jitter: 0.5,
  clear: 200,
  lookAhead: 160,
  lookSide: 60,
  turn: 0.04,
  /** Furthest a car turns off its course to get around something, in radians. */
  maxDodge: 0.9,
  recover: 0.03,
  linger: 45,
};
/** Each car is two circles along its axis, which keeps cars from ever overlapping. */
const WHEELBASE = 25;
const GAP = 52;

/** A car's centre this far past an edge means it is entirely off that side, at any heading. */
const OFF = Math.hypot(CAR.w / 2, CAR.h / 2);
const WRAP = CAR.h / 2;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const between = ([lo, hi]: readonly number[], t: number) => lo! + (hi! - lo!) * t;
const angleDiff = (to: number, from: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export const newPlayer = (x: number, y: number): Player => ({ x, y, a: 0, vx: 0, vy: 0 });
export const newTraffic = (rng: Rng): Traffic => ({ cars: [], wait: between(CROSSING.wait, rng()) });

/** `others` are the crossing cars: the player only wraps onto a clear spot, and waits off screen until there is one. */
export function stepPlayer(p: Player, keys: Keys, dt: number, w: number, h: number, others: readonly Car[] = []) {
  const steer = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  const along = (a: number) => [Math.sin(a), -Math.cos(a)] as const;

  // Steer by the forward speed, so turning is reversed when backing up, then split velocity by the new heading.
  let [fx, fy] = along(p.a);
  p.a += steer * clamp((p.vx * fx + p.vy * fy) * TUNE.yawGain, -TUNE.yawMax, TUNE.yawMax) * dt;
  [fx, fy] = along(p.a);
  let vf = p.vx * fx + p.vy * fy;
  let vl = p.vx * -fy + p.vy * fx;

  if (keys.up) vf += TUNE.accel * dt;
  if (keys.down) vf = vf > 0.2 ? vf - TUNE.brake * dt : Math.max(-TUNE.maxReverse, vf - TUNE.reverse * dt);
  vf *= (1 - TUNE.drag) ** dt;
  vl *= TUNE.grip ** dt;

  p.vx = fx * vf - fy * vl;
  p.vy = fy * vf + fx * vl;
  const speed = Math.hypot(p.vx, p.vy);
  if (speed > TUNE.top) {
    p.vx *= TUNE.top / speed;
    p.vy *= TUNE.top / speed;
  }
  p.x += p.vx * dt;
  p.y += p.vy * dt;

  const to = { ...p };
  if (p.x < -WRAP) to.x = w + WRAP;
  else if (p.x > w + WRAP) to.x = -WRAP;
  if (p.y < -WRAP) to.y = h + WRAP;
  else if (p.y > h + WRAP) to.y = -WRAP;
  if ((to.x !== p.x || to.y !== p.y) && others.every((o) => closest(to, o).d >= GAP)) Object.assign(p, to);
}

/** A car just off a random side, heading across the page; null if that entry is too close to the player or another car. */
export function spawnCrossing(w: number, h: number, others: readonly Car[], rng: Rng): Crossing | null {
  const side = Math.floor(rng() * 4);
  const x = side < 2 ? between([0.1 * w, 0.9 * w], rng()) : side === 2 ? -OFF : w + OFF;
  const y = side >= 2 ? between([0.1 * h, 0.9 * h], rng()) : side === 0 ? -OFF : h + OFF;
  if (others.some((o) => Math.hypot(x - o.x, y - o.y) < CROSSING.clear)) return null;
  const course = [Math.PI, 0, Math.PI / 2, -Math.PI / 2][side]! + (rng() - 0.5) * CROSSING.jitter;
  const cruise = between(CROSSING.speed, rng());
  return { x, y, a: course, course, speed: cruise, cruise, yaw: 0, dodge: 0, away: 0 };
}

const ends = (c: Car): [number, number][] => [1, -1].map((k) => [c.x + Math.sin(c.a) * WHEELBASE * k, c.y - Math.cos(c.a) * WHEELBASE * k]);

/** The nearest pair of circles of `a` and `b`: their distance and the unit vector from `b` to `a`. */
function closest(a: Car, b: Car) {
  let best = { d: Infinity, nx: 1, ny: 0 };
  for (const [px, py] of ends(a)) {
    for (const [qx, qy] of ends(b)) {
      const d = Math.hypot(px - qx, py - qy);
      if (d < best.d) best = { d, nx: d ? (px - qx) / d : 1, ny: d ? (py - qy) / d : 0 };
    }
  }
  return best;
}

/** Push `a` and `b` apart along their deepest circle overlap, `a` taking `share` of the shift; true if they overlapped. */
function separate(a: Car, b: Car, share: number): boolean {
  const deepest = closest(a, b);
  if (deepest.d >= GAP) return false;
  const push = GAP - deepest.d;
  a.x += deepest.nx * push * share;
  a.y += deepest.ny * push * share;
  b.x -= deepest.nx * push * (1 - share);
  b.y -= deepest.ny * push * (1 - share);
  return true;
}

/** Steer away from the nearest car in the forward cone and slow down; otherwise ease back to the course. */
function avoid(c: Crossing, others: Car[], dt: number) {
  const fx = Math.sin(c.a), fy = -Math.cos(c.a);
  let blocker: { ahead: number; side: number } | null = null;
  for (const o of others) {
    const dx = o.x - c.x, dy = o.y - c.y;
    const ahead = dx * fx + dy * fy;
    const side = dx * -fy + dy * fx;
    if (ahead > 0 && ahead < CROSSING.lookAhead && Math.abs(side) < CROSSING.lookSide && (!blocker || ahead < blocker.ahead)) blocker = { ahead, side };
  }
  if (blocker) {
    if (!c.dodge) c.dodge = blocker.side > 0 ? -1 : 1;
    // Far enough off course: try the other side rather than loop back the way it came or stall.
    if (angleDiff(c.a, c.course) * c.dodge > CROSSING.maxDodge) c.dodge = -c.dodge;
    steer(c, c.dodge * CROSSING.turn, dt);
    c.speed += (c.cruise * 0.5 - c.speed) * (1 - 0.92 ** dt);
  } else {
    c.dodge = 0;
    steer(c, clamp(angleDiff(c.course, c.a) * 0.05, -CROSSING.recover, CROSSING.recover), dt);
    c.speed += (c.cruise - c.speed) * (1 - 0.97 ** dt);
  }
}

function steer(c: Crossing, yaw: number, dt: number) {
  c.yaw += (yaw - c.yaw) * (1 - 0.85 ** dt);
  c.a += c.yaw * dt;
}

export function stepTraffic(t: Traffic, player: Car, w: number, h: number, dt: number, rng: Rng) {
  t.wait -= dt;
  if (t.wait <= 0) {
    t.wait = between(CROSSING.wait, rng());
    const car = t.cars.length < CROSSING.max ? spawnCrossing(w, h, [player, ...t.cars], rng) : null;
    if (car) t.cars.push(car);
  }

  for (const c of t.cars) {
    avoid(c, [player, ...t.cars.filter((o) => o !== c)], dt);
    c.x += Math.sin(c.a) * c.speed * dt;
    c.y -= Math.cos(c.a) * c.speed * dt;
  }
  // Repeat until settled: one push can shove a car into another.
  for (let pass = 0, hit = true; hit && pass < 8; pass++) {
    hit = false;
    t.cars.forEach((c, i) => {
      hit = separate(c, player, 1) || hit;
      for (const o of t.cars.slice(i + 1)) hit = separate(c, o, 0.5) || hit;
    });
  }

  // A car out of sight for a moment is gone, including one steered away before it ever entered.
  for (const c of t.cars) c.away = c.x > -OFF && c.x < w + OFF && c.y > -OFF && c.y < h + OFF ? 0 : c.away + dt;
  t.cars = t.cars.filter((c) => c.away < CROSSING.linger);
}
