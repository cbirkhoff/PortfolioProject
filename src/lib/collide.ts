/** Contact between car-sized rectangles and the impulse that resolves it. Plane px and seconds throughout; no DOM. */

import { CAR, type Pose } from './lot';

/** A pose with a velocity: `vx` and `vy` in px/s, and `r` the yaw rate in rad/s, clockwise like the heading. */
export interface Body extends Pose {
  vx: number;
  vy: number;
  r: number;
}

/** Inverse mass and moment of inertia; zero for something that does not move. */
export interface Mass {
  invM: number;
  invI: number;
}

export interface Contact {
  /** Unit normal, from the second rectangle toward the first. */
  nx: number;
  ny: number;
  /** How far they overlap along it. */
  depth: number;
  /** Where to apply the impulse. */
  x: number;
  y: number;
}

export const RESTITUTION = 0.2;
export const FRICTION = 0.35;
/** Below this closing speed (px/s, about 1 m/s) a hit does not bounce, which keeps a car pressed on a wall from jittering. */
const BOUNCE_MIN = 22;
const HW = CAR.w / 2;
const HH = CAR.h / 2;
/** Two cars further apart than this cannot touch at any heading. */
const REACH = 2 * Math.hypot(HW, HH);

const axes = (a: number) => ({ rx: Math.cos(a), ry: Math.sin(a), fx: Math.sin(a), fy: -Math.cos(a) });
const radius = (a: ReturnType<typeof axes>, nx: number, ny: number) => Math.abs(nx * a.rx + ny * a.ry) * HW + Math.abs(nx * a.fx + ny * a.fy) * HH;

function corners(p: Pose, a: ReturnType<typeof axes>): [number, number][] {
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => [p.x + sx! * HW * a.rx + sy! * HH * a.fx, p.y + sx! * HW * a.ry + sy! * HH * a.fy]);
}

/** The separating-axis test for two car footprints: null when apart, else the shallowest way out. */
export function contact(a: Pose, b: Pose): Contact | null {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  if (dx * dx + dy * dy > REACH * REACH) return null;
  const A = axes(a.a);
  const B = axes(b.a);
  let best: { depth: number; nx: number; ny: number; ref: Pose; inc: Pose; incAxes: typeof A; sign: number } | null = null;
  for (const [owner, axis] of [[A, [A.rx, A.ry]], [A, [A.fx, A.fy]], [B, [B.rx, B.ry]], [B, [B.fx, B.fy]]] as const) {
    const [ax, ay] = axis;
    const along = dx * ax + dy * ay;
    const depth = radius(A, ax, ay) + radius(B, ax, ay) - Math.abs(along);
    if (depth <= 0) return null;
    if (!best || depth < best.depth) {
      const sign = along >= 0 ? 1 : -1;
      const own = owner === A;
      best = { depth, nx: ax * sign, ny: ay * sign, ref: own ? a : b, inc: own ? b : a, incAxes: own ? B : A, sign: own ? -1 : 1 };
    }
  }
  const { depth, nx, ny, ref, inc, incAxes, sign } = best!;
  // The corners of the incident car that sank through the reference car's face, the deepest ones, give the point of contact.
  const mx = nx * sign;
  const my = ny * sign;
  const refAxes = ref === a ? A : B;
  const face = mx * ref.x + my * ref.y + radius(refAxes, mx, my);
  const sunk = corners(inc, incAxes).map(([x, y]) => ({ x, y, d: face - (mx * x + my * y) }));
  const deep = sunk.filter((c) => c.d >= depth - 1.5);
  return {
    nx,
    ny,
    depth,
    x: deep.reduce((s, c) => s + c.x, 0) / deep.length,
    y: deep.reduce((s, c) => s + c.y, 0) / deep.length,
  };
}

const cross = (ax: number, ay: number, bx: number, by: number) => ax * by - ay * bx;

/**
 * Pushes `a` and `b` apart and gives them an impulse with some bounce and scrape. `b` is immovable unless it has a mass.
 * Returns whether they touched.
 */
export function resolve(a: Body, ma: Mass, b: Pose | Body, mb?: Mass): boolean {
  const hit = contact(a, b);
  if (!hit) return false;
  const { nx, ny, depth } = hit;
  const wall = !mb;
  const other = (wall ? { vx: 0, vy: 0, r: 0 } : b) as Body;
  const mo = mb ?? { invM: 0, invI: 0 };

  const share = ma.invM / (ma.invM + mo.invM);
  a.x += nx * depth * share;
  a.y += ny * depth * share;
  if (!wall) {
    (b as Body).x -= nx * depth * (1 - share);
    (b as Body).y -= ny * depth * (1 - share);
  }

  const ax = hit.x - a.x;
  const ay = hit.y - a.y;
  const bx = hit.x - b.x;
  const by = hit.y - b.y;
  // Velocity of each car at the contact point: its own plus its spin, (-r*y, r*x).
  const rvx = a.vx - a.r * ay - (other.vx - other.r * by);
  const rvy = a.vy + a.r * ax - (other.vy + other.r * bx);
  const closing = rvx * nx + rvy * ny;
  if (closing >= 0) return true;

  const effective = (tx: number, ty: number) => {
    const ca = cross(ax, ay, tx, ty);
    const cb = cross(bx, by, tx, ty);
    return ma.invM + mo.invM + ca * ca * ma.invI + cb * cb * mo.invI;
  };
  const apply = (jx: number, jy: number) => {
    a.vx += jx * ma.invM;
    a.vy += jy * ma.invM;
    a.r += cross(ax, ay, jx, jy) * ma.invI;
    if (!wall) {
      other.vx -= jx * mo.invM;
      other.vy -= jy * mo.invM;
      other.r -= cross(bx, by, jx, jy) * mo.invI;
    }
  };

  const bounce = closing < -BOUNCE_MIN ? RESTITUTION : 0;
  const j = (-(1 + bounce) * closing) / effective(nx, ny);
  apply(j * nx, j * ny);

  // Scrape: friction opposes what is left of the sliding, up to a share of the normal impulse.
  const tx = -ny;
  const ty = nx;
  const slide = (a.vx - a.r * ay - (other.vx - other.r * by)) * tx + (a.vy + a.r * ax - (other.vy + other.r * bx)) * ty;
  const jt = Math.max(-FRICTION * j, Math.min(FRICTION * j, -slide / effective(tx, ty)));
  apply(jt * tx, jt * ty);
  return true;
}
