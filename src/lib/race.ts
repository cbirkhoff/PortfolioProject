/** Track geometry, driving physics, collisions and lap counting. No DOM. */

import { CAR, spotAt } from './lot';

/** Narrowest road, still wider than the 50px car. */
const MIN_ROAD = 64;
export const SAMPLES = 300;
/** Laps are checked in this many equal sectors; short ones make skipping part of the loop fail. */
export const SECTORS = 16;
export const BEST_LAP_KEY = 'flatlot-best-lap';
/** Arc length around the start line kept free of cones and traffic at spawn, so the first seconds of gas are clean. */
export const startClear = (length: number) => ({ ahead: Math.min(700, 0.3 * length), behind: Math.min(400, 0.25 * length) });

/** Per-tick values at 60fps. */
export const TUNE = {
  top: 9, accel: 0.2, brake: 0.38, reverse: 0.1, maxReverse: 2.5,
  drag: 0.02, offDrag: 0.06, handDrag: 0.012,
  yawGain: 0.02, yawMax: 0.055, handYaw: 1.3,
  grip: 0.78, handGrip: 0.965, offGrip: 0.1,
  wall: 56, wheelbase: 25, radius: 24,
  slipDeg: 15, slipSpeed: 3,
};

/** Closed loop in unit coordinates, clockwise from the start straight on the left. */
const LOOP: P2[] = [
  [0, 0.7], [0, 0.25], [0.1, 0.02], [0.3, 0.02], [0.41, 0.27], [0.5, 0.32], [0.58, 0.27], [0.68, 0.02],
  [0.86, 0.01], [0.98, 0.09], [0.98, 0.28], [0.88, 0.37], [0.72, 0.39], [0.64, 0.53], [0.69, 0.71], [0.88, 0.71],
  [0.98, 0.77], [0.98, 0.9], [0.86, 1], [0.62, 0.98], [0.4, 0.96], [0.2, 1], [0.04, 0.92],
];

/** For tall and near-square fields: one inward notch on the right instead of the chicane. */
const LOOP_PORTRAIT: P2[] = [
  [0.01, 0.76], [0.04, 0.31], [0.09, 0.06], [0.54, 0.02], [0.84, 0.06], [0.99, 0.14], [1, 0.25], [0.93, 0.4],
  [0.55, 0.5], [0.5, 0.62], [0.66, 0.69], [0.99, 0.76], [1, 0.91], [0.72, 0.97], [0.43, 0.98], [0.11, 0.93],
];

/**
 * Fallback for fields too cramped for the loops above: a rounded rectangle with circular corners,
 * sampled evenly so the spline through it stays true. Starts mid-left, heading up.
 */
function ovalLoop(w: number, h: number): P2[] {
  const r = Math.max(1, 0.45 * Math.min(w, h)), step = (Math.PI * r) / 16;
  const pts: P2[] = [];
  const line = (x0: number, y0: number, x1: number, y1: number) => {
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / step));
    for (let k = 0; k < n; k++) pts.push([x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n]);
  };
  const arc = (cx: number, cy: number, from: number) => {
    for (let k = 0; k < 8; k++) {
      const a = from + (k / 16) * Math.PI;
      pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  };
  line(0, h / 2, 0, r);
  arc(r, r, Math.PI);
  line(r, 0, w - r, 0);
  arc(w - r, r, 1.5 * Math.PI);
  line(w, r, w, h - r);
  arc(w - r, h - r, 0);
  line(w - r, h, r, h);
  arc(r, h - r, 0.5 * Math.PI);
  line(0, h - r, 0, h / 2);
  return pts.map(([x, y]) => [x / w, y / h]);
}

type P2 = [number, number];

/** Bands kept clear of the road: the HUD along the top, and the on-screen controls on touch screens. */
export interface Field {
  top: number;
  bottom: number;
}

/** Sized to the `.hud` (about 82px tall from the top) and the touch `.pad`s (150px plus a 16px inset) in global.css. */
export const fieldFor = (touch: boolean): Field => ({ top: 84, bottom: touch ? 166 : 0 });

/** Near-square and portrait fields get the tall loop. */
const isTall = (w: number, h: number, f: Field) => w < (h - f.top - f.bottom) * 1.25;

export type KeyName = 'up' | 'down' | 'left' | 'right' | 'hand';
export type Keys = Record<KeyName, boolean>;
export const noKeys = (): Keys => ({ up: false, down: false, left: false, right: false, hand: false });

export const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
export const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t));

interface Point {
  x: number;
  y: number;
}

interface TrackPoint extends Point {
  tx: number;
  ty: number;
  a: number;
}

export interface Track {
  pts: TrackPoint[];
  length: number;
  roadW: number;
  roadD: string;
  edgeLeftD: string;
  edgeRightD: string;
  startTransform: string;
  startLightD: string;
  startDarkD: string;
}

/** Closed Catmull-Rom loop through the control points, as a dense polyline. */
function densePath(ctrl: P2[]): Point[] {
  const n = ctrl.length;
  const dense: Point[] = [];
  for (let i = 0; i < n; i++) {
    const [p0, p1, p2, p3] = [-1, 0, 1, 2].map((o): [number, number] => ctrl[(i + o + n) % n]!) as [P2, P2, P2, P2];
    for (let j = 0; j < 24; j++) {
      const t = j / 24, t2 = t * t, t3 = t2 * t;
      const at = (k: 0 | 1) =>
        0.5 * (2 * p1[k]! + (p2[k]! - p0[k]!) * t + (2 * p0[k]! - 5 * p1[k]! + 4 * p2[k]! - p3[k]!) * t2 + (3 * p1[k]! - p0[k]! - 3 * p2[k]! + p3[k]!) * t3);
      dense.push({ x: at(0), y: at(1) });
    }
  }
  return dense;
}

/** Fit the loop between the field's bands and resample it evenly by arc length. */
function fitPoints(w: number, h: number, field: Field, roadW: number, oval: boolean): { pts: TrackPoint[]; length: number } {
  const m = 30 + roadW / 2;
  const top = field.top + m, bottom = h - field.bottom - m;
  const dense = densePath(oval ? ovalLoop(w - 2 * m, bottom - top) : isTall(w, h, field) ? LOOP_PORTRAIT : LOOP);
  const xs = dense.map((p) => p.x), ys = dense.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const fit = dense.map(({ x, y }) => ({ x: m + ((x - x0) / (x1 - x0)) * (w - 2 * m), y: top + ((y - y0) / (y1 - y0)) * (bottom - top) }));

  const cum = [0];
  fit.forEach((p, i) => {
    const q = fit[(i + 1) % fit.length]!;
    cum.push(cum[i]! + Math.hypot(q.x - p.x, q.y - p.y));
  });
  const length = cum[fit.length]!;
  const raw: Point[] = [];
  for (let k = 0, j = 0; k < SAMPLES; k++) {
    const s = (k * length) / SAMPLES;
    while (cum[j + 1]! < s) j++;
    const a = fit[j]!, b = fit[(j + 1) % fit.length]!, f = (s - cum[j]!) / (cum[j + 1]! - cum[j]!);
    raw.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
  }
  const pts = raw.map(({ x, y }, i) => {
    const a = raw[(i - 1 + raw.length) % raw.length]!, b = raw[(i + 1) % raw.length]!;
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    const tx = (b.x - a.x) / d, ty = (b.y - a.y) / d;
    return { x, y, tx, ty, a: Math.atan2(tx, -ty) };
  });
  return { pts, length };
}

/** A road width is usable when the loop never pinches or crosses itself. */
function roadFits(pts: TrackPoint[], length: number, roadW: number): boolean {
  const n = pts.length, ds = length / n;
  for (let i = 0; i < n; i++) {
    const a = pts[(i - 2 + n) % n]!, b = pts[i]!, d = pts[(i + 2) % n]!;
    const ab = Math.hypot(b.x - a.x, b.y - a.y), bd = Math.hypot(d.x - b.x, d.y - b.y), ad = Math.hypot(d.x - a.x, d.y - a.y);
    const area = Math.abs((b.x - a.x) * (d.y - a.y) - (d.x - a.x) * (b.y - a.y)) / 2;
    if (area > 1e-6 && (ab * bd * ad) / (4 * area) < roadW / 2) return false;
    for (let j = i + 1; j < n; j++) {
      const arc = Math.min(j - i, n - (j - i)) * ds;
      if (arc >= 2 * roadW && Math.hypot(b.x - pts[j]!.x, b.y - pts[j]!.y) <= roadW) return false;
    }
  }
  return true;
}

let trackKey = '';
let trackCache: Track | null = null;

/**
 * The preferred road width shrinks on small screens until every corner is at least half a road wide.
 * If the loop is still too tight at the narrowest road, the plain oval takes its place.
 */
function fitTrack(w: number, h: number, field: Field) {
  const preferred = clamp(Math.round((h - field.top - field.bottom) * 0.133), 88, 120);
  for (const oval of [false, true]) {
    for (let roadW = preferred; roadW >= MIN_ROAD; roadW -= 2) {
      const fitted = fitPoints(w, h, field, roadW, oval);
      if (roadFits(fitted.pts, fitted.length, roadW)) return { ...fitted, roadW };
    }
  }
  return { ...fitPoints(w, h, field, MIN_ROAD, true), roadW: MIN_ROAD };
}

export function buildTrack(w: number, h: number, field: Field): Track {
  const key = `${Math.round(w)}x${Math.round(h)}:${field.top}:${field.bottom}`;
  if (trackCache && trackKey === key) return trackCache;

  const { pts, length, roadW } = fitTrack(w, h, field);

  const line = (off: number) => 'M' + pts.map((p) => `${(p.x - p.ty * off).toFixed(1)} ${(p.y + p.tx * off).toFixed(1)}`).join('L') + 'Z';
  const half = roadW / 2, cols = Math.round(roadW / 8), cell = roadW / cols;
  let dark = '';
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < cols; c++) {
      if ((r + c) % 2) dark += `M${(-half + c * cell).toFixed(1)} ${-8 + r * 8}h${cell.toFixed(1)}v8h${(-cell).toFixed(1)}z`;
    }
  }

  trackKey = key;
  trackCache = {
    pts, length, roadW,
    roadD: line(0),
    edgeLeftD: line(-(half - 8)),
    edgeRightD: line(half - 8),
    startTransform: `translate(${pts[0]!.x.toFixed(1)} ${pts[0]!.y.toFixed(1)}) rotate(${((pts[0]!.a * 180) / Math.PI).toFixed(1)})`,
    startLightD: `M${-half} -8h${roadW}v16h${-roadW}z`,
    startDarkD: dark,
  };
  return trackCache;
}

export function nearest(track: Track, x: number, y: number): { i: number; d: number } {
  let i = 0, d2 = Infinity;
  track.pts.forEach((p, j) => {
    const d = (p.x - x) ** 2 + (p.y - y) ** 2;
    if (d < d2) { d2 = d; i = j; }
  });
  return { i, d: Math.sqrt(d2) };
}

/** Point at arc length s, pushed `off` px to the right of the direction of travel. */
export function pointAt(track: Track, s: number, off = 0): Point & { a: number } {
  const { pts, length } = track;
  const f = ((((s % length) + length) % length) / length) * pts.length;
  const i = Math.floor(f), t = f - i;
  const p = pts[i]!, q = pts[(i + 1) % pts.length]!;
  const tx = p.tx + (q.tx - p.tx) * t, ty = p.ty + (q.ty - p.ty) * t;
  const d = Math.hypot(tx, ty);
  return { x: p.x + (q.x - p.x) * t - (ty / d) * off, y: p.y + (q.y - p.y) * t + (tx / d) * off, a: Math.atan2(tx, -ty) };
}

export interface Cone extends Point {
  u: number;
  off: number;
  vx: number;
  vy: number;
  spin: number;
  hit: boolean;
  hitAt: number;
  bornAt: number;
}

export interface Traffic extends Point {
  u: number;
  off: number;
  speed: number;
  a: number;
}

interface SkidMark {
  l: [number, number];
  r: [number, number];
  seg: string;
}

export interface Sim {
  field: Field;
  phase: 'intro' | 'race';
  started: number;
  last: number;
  t: number;
  from: Point;
  x: number;
  y: number;
  a: number;
  vx: number;
  vy: number;
  slip: number;
  idx: number;
  sector: number;
  lap: number;
  lapStart: number;
  lapTime: number;
  raceStart: number;
  best: number | null;
  score: number;
  combo: number;
  driftGap: number;
  hitUntil: number;
  flashUntil: number;
  toast: string;
  toastUntil: number;
  skid: SkidMark[];
  skidD: string;
  skidLive: boolean;
  cones: Cone[];
  traffic: Traffic[];
}

/** A random spot on the road outside the start window, preferably 300px or more from `avoidU`. */
export function randomSpot(track: Track, avoidU?: number): { u: number; off: number } {
  const { length, roadW } = track;
  const { ahead, behind } = startClear(length);
  let u = 0, off = 0;
  for (let tries = 0; tries < 8; tries++) {
    u = (ahead + Math.random() * (length - ahead - behind)) / length;
    off = (Math.random() * 2 - 1) * (roadW / 2 - 18);
    if (avoidU == null) break;
    const gap = Math.abs(u - avoidU);
    if (Math.min(gap, 1 - gap) * length > 300) break;
  }
  return { u, off };
}

export function readBestLap(): number | null {
  try { return parseFloat(localStorage.getItem(BEST_LAP_KEY) ?? '') || null; } catch { return null; }
}

/** `instant` skips the intro and starts on the line. */
export function createSim(w: number, h: number, field: Field, now: number, best: number | null, instant = false): Sim {
  const track = buildTrack(w, h, field);
  const from = homeFrom(w, h);
  // Short (phone) loops get fewer cones and cars. Traffic starts spread out from the far edge of the start
  // window, fastest first, so it also takes longest to come round to a car still waiting on the line.
  const { ahead, behind } = startClear(track.length);
  const cones = clamp(Math.round(track.length / 450), 4, 8);
  const cars = track.length < 2000 ? 2 : 3;
  const at = (k: number) => (ahead + (k / cars) * (track.length - ahead - behind)) / track.length;
  const sim: Sim = {
    field, phase: 'intro', started: now, last: now, t: 0,
    from, x: from.x, y: from.y, a: 0, vx: 0, vy: 0, slip: 0,
    idx: 0, sector: 1, lap: 1, lapStart: now, lapTime: 0, raceStart: now, best,
    score: 0, combo: 0, driftGap: 0, hitUntil: 0, flashUntil: 0, toast: '', toastUntil: 0,
    skid: [], skidD: '', skidLive: false,
    cones: Array.from({ length: cones }, () => ({ ...randomSpot(track), x: 0, y: 0, vx: 0, vy: 0, spin: 0, hit: false, hitAt: 0, bornAt: -1e9 })),
    traffic: [
      { off: 26, speed: 3.4 },
      { off: -26, speed: 2.4 },
      { off: -26, speed: 2.4 },
    ].slice(0, cars).map((t, k) => ({ ...t, u: at(k), x: 0, y: 0, a: 0 })),
  };
  moveObstacles(sim, track, 0);
  if (instant) startRace(sim, track, now);
  return sim;
}

function startRace(s: Sim, track: Track, now: number) {
  const start = track.pts[0]!;
  Object.assign(s, { phase: 'race', x: start.x, y: start.y, a: Math.atan2(Math.sin(start.a), Math.cos(start.a)), vx: 0, vy: 0, raceStart: now, lapStart: now });
}

const homeFrom = (w: number, h: number): Point => {
  const home = spotAt(w, h, 1, 1);
  return { x: home.x, y: home.front + CAR.h / 2 };
};

/** On resize the car keeps its place along the loop, its offset from the centreline and its heading relative to the road. */
export function resizeSim(s: Sim, from: { w: number; h: number }, to: { w: number; h: number }) {
  s.from = homeFrom(to.w, to.h);
  s.skid = [];
  s.skidD = '';
  if (s.phase !== 'race') return;
  const before = buildTrack(from.w, from.h, s.field);
  const { i } = nearest(before, s.x, s.y);
  const p = before.pts[i]!;
  const side = clamp((s.x - p.x) * -p.ty + (s.y - p.y) * p.tx, -150, 150);
  const after = buildTrack(to.w, to.h, s.field);
  const q = pointAt(after, (i / SAMPLES) * after.length, side);
  const turn = q.a - p.a, c = Math.cos(turn), sn = Math.sin(turn);
  Object.assign(s, { x: q.x, y: q.y, a: s.a + turn, vx: s.vx * c - s.vy * sn, vy: s.vx * sn + s.vy * c });
}

/** Nose and tail circles used for every car-shaped collision. */
export function wheels(o: { x: number; y: number; a: number }): Point[] {
  const d = TUNE.wheelbase;
  return [1, -1].map((k) => ({ x: o.x + Math.sin(o.a) * d * k, y: o.y - Math.cos(o.a) * d * k }));
}

function moveObstacles(s: Sim, track: Track, dt: number) {
  const { length } = track;
  for (const c of s.cones) {
    if (!c.hit) Object.assign(c, pointAt(track, c.u * length, c.off));
  }
  for (const t of s.traffic) {
    t.u = (t.u + (t.speed * dt) / length) % 1;
    Object.assign(t, pointAt(track, t.u * length, t.off));
  }
}

export function stepSim(s: Sim, keys: Keys, now: number, w: number, h: number) {
  const dt = Math.min(3, (now - s.last) / (1000 / 60));
  s.last = now;
  const track = buildTrack(w, h, s.field);
  if (s.phase === 'intro') stepIntro(s, track, now);
  else stepRace(s, keys, track, dt, now, w, h);
}

function stepIntro(s: Sim, track: Track, now: number) {
  const start = track.pts[0]!;
  s.t = (now - s.started) / 1000;
  const e = ease(clamp((s.t - 0.3) / 1));
  const turn = Math.atan2(Math.sin(start.a), Math.cos(start.a));
  s.x = s.from.x + (start.x - s.from.x) * e;
  s.y = s.from.y + (start.y - s.from.y) * e;
  s.a = turn * e;
  moveObstacles(s, track, 0);
  if (s.t >= 1.6) startRace(s, track, now);
}

function stepRace(s: Sim, k: Keys, track: Track, dt: number, now: number, w: number, h: number) {
  const T = TUNE;
  const near = nearest(track, s.x, s.y);
  const off = near.d > track.roadW / 2;
  const steer = (k.right ? 1 : 0) - (k.left ? 1 : 0);

  // Steer, then split velocity into forward and lateral parts of the new heading.
  let fx = Math.sin(s.a), fy = -Math.cos(s.a);
  const speed = Math.hypot(s.vx, s.vy);
  s.a += steer * clamp((s.vx * fx + s.vy * fy) * T.yawGain, -T.yawMax, T.yawMax) * (k.hand ? T.handYaw : 1) * dt;
  fx = Math.sin(s.a); fy = -Math.cos(s.a);
  const rx = -fy, ry = fx;
  let vf = s.vx * fx + s.vy * fy;
  let vl = s.vx * rx + s.vy * ry;

  if (k.up) vf += T.accel * dt;
  if (k.down) vf = vf > 0.2 ? vf - T.brake * dt : Math.max(-T.maxReverse, vf - T.reverse * dt);
  vf *= 1 - ((off ? T.offDrag : T.drag) + (k.hand ? T.handDrag : 0)) * dt;

  let grip = T.grip;
  if (steer && speed > 5) grip += Math.min(0.06, (speed - 5) * 0.015);
  if (k.hand) grip = T.handGrip;
  if (off) grip = Math.min(0.985, grip + T.offGrip);
  vl *= grip ** dt;

  s.vx = fx * vf + rx * vl;
  s.vy = fy * vf + ry * vl;
  const sp = Math.hypot(s.vx, s.vy);
  if (sp > T.top) { s.vx *= T.top / sp; s.vy *= T.top / sp; }
  s.x += s.vx * dt;
  s.y += s.vy * dt;
  // Walls keep the whole car on screen and out from under the HUD and the touch controls.
  const [x0, x1, y0, y1] = [T.wall, w - T.wall, s.field.top + T.wall, h - s.field.bottom - T.wall];
  if (s.x < x0 || s.x > x1) { s.x = clamp(s.x, x0, x1); s.vx *= -0.3; }
  if (s.y < y0 || s.y > y1) { s.y = clamp(s.y, y0, y1); s.vy *= -0.3; }

  driftStep(s, vf, vl, dt, fx, fy, rx, ry);
  moveObstacles(s, track, dt);
  hitCones(s, track, now, dt);
  hitTraffic(s, now);
  lapStep(s, near, track.roadW, now);
  s.lapTime = (now - s.lapStart) / 1000;
}

function driftStep(s: Sim, vf: number, vl: number, dt: number, fx: number, fy: number, rx: number, ry: number) {
  const T = TUNE;
  const slip = (Math.atan2(Math.abs(vl), Math.abs(vf)) * 180) / Math.PI;
  const speed = Math.hypot(s.vx, s.vy);
  s.slip = slip;
  if (slip > T.slipDeg && speed > T.slipSpeed) {
    s.combo += (slip / 45) * speed * 0.35 * dt;
    s.driftGap = 0;
    const l: [number, number] = [s.x - fx * 34 - rx * 17, s.y - fy * 34 - ry * 17];
    const r: [number, number] = [s.x - fx * 34 + rx * 17, s.y - fy * 34 + ry * 17];
    const prev = s.skid[s.skid.length - 1];
    const f = (p: [number, number]) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
    s.skid.push({ l, r, seg: s.skidLive && prev ? `M${f(prev.l)}L${f(l)}M${f(prev.r)}L${f(r)}` : '' });
    if (s.skid.length > 400) s.skid.shift();
    s.skidD = s.skid.map((p) => p.seg).join('');
    s.skidLive = true;
  } else {
    s.skidLive = false;
    s.driftGap += dt;
    if (s.combo > 0 && s.driftGap > 12) {
      s.score += Math.round(s.combo);
      s.combo = 0;
    }
  }
}

function hitCones(s: Sim, track: Track, now: number, dt: number) {
  const reach = TUNE.radius + 9;
  for (const c of s.cones) {
    if (c.hit) {
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.vx *= 0.93 ** dt;
      c.vy *= 0.93 ** dt;
      c.spin += 18 * dt;
      if (now - c.hitAt > 3000) {
        Object.assign(c, randomSpot(track, s.idx / SAMPLES), { hit: false, bornAt: now, spin: 0 });
        Object.assign(c, pointAt(track, c.u * track.length, c.off));
      }
    } else if (wheels(s).some((p) => Math.hypot(p.x - c.x, p.y - c.y) < reach)) {
      Object.assign(c, { hit: true, hitAt: now, vx: s.vx * 1.4 + Math.sin(s.a) * 2, vy: s.vy * 1.4 - Math.cos(s.a) * 2 });
      s.vx *= 0.65;
      s.vy *= 0.65;
      s.score -= 50;
      s.combo = 0;
    }
  }
}

function hitTraffic(s: Sim, now: number) {
  const gap = TUNE.radius * 2;
  for (const t of s.traffic) {
    const tvx = Math.sin(t.a) * t.speed, tvy = -Math.cos(t.a) * t.speed;
    let hit = false;
    for (const j of [0, 1]) {
      for (const i of [0, 1]) {
        const p = wheels(s)[i]!, q = wheels(t)[j]!;
        const d = Math.hypot(p.x - q.x, p.y - q.y);
        if (d >= gap) continue;
        hit = true;
        const nx = d ? (p.x - q.x) / d : 1, ny = d ? (p.y - q.y) / d : 0;
        s.x += nx * (gap - d);
        s.y += ny * (gap - d);
        const vn = (s.vx - tvx) * nx + (s.vy - tvy) * ny;
        if (vn < 0) { s.vx -= 1.5 * vn * nx; s.vy -= 1.5 * vn * ny; }
      }
    }
    if (hit && now >= s.hitUntil) {
      s.score -= 100;
      s.combo = 0;
      s.hitUntil = now + 500;
      s.flashUntil = now + 300;
    }
  }
}

/**
 * A lap needs every sector of the loop in order, driven with the car at least partly on the road,
 * so reversing over the line or cutting across the infield never counts.
 */
export function lapStep(
  s: Pick<Sim, 'idx' | 'sector' | 'lap' | 'lapStart' | 'best' | 'score' | 'toast' | 'toastUntil'>,
  near: { i: number; d: number },
  roadW: number,
  now: number,
) {
  if (near.d > roadW / 2 + CAR.w / 2) return;
  const n = SAMPLES, prev = s.idx, idx = near.i;
  s.idx = idx;
  if (prev >= n * 0.75 && idx < n * 0.25) {
    if (s.sector === SECTORS) finishLap(s, now);
    s.sector = 1;
  } else if (prev < n * 0.25 && idx >= n * 0.75) {
    s.sector = 1;
  } else if (Math.floor((idx * SECTORS) / n) === s.sector) {
    s.sector += 1;
  }
}

function finishLap(s: Pick<Sim, 'lap' | 'lapStart' | 'best' | 'score' | 'toast' | 'toastUntil'>, now: number) {
  const sec = (now - s.lapStart) / 1000;
  const record = s.best == null || sec < s.best;
  if (record) {
    s.best = sec;
    try { localStorage.setItem(BEST_LAP_KEY, String(sec)); } catch { /* storage blocked */ }
  }
  s.score += 500 + Math.max(0, Math.round((60 - sec) * 10));
  s.toast = `Lap ${s.lap} · ${sec.toFixed(1)}s${record ? ' · best' : ''}`;
  s.toastUntil = now + 2500;
  s.lap += 1;
  s.lapStart = now;
}

export interface Snapshot {
  phase: Sim['phase'];
  t: number;
  x: number;
  y: number;
  a: number;
  flash: boolean;
  fade: number;
  traffic: { x: number; y: number; a: number }[];
  cones: { x: number; y: number; spin: number; alpha: number }[];
  skid: string;
  score: number;
  lap: number;
  lapTime: number;
  best: number | null;
  combo: number;
  toast: string;
  raceTime: number;
}

export function snapshot(s: Sim, now: number): Snapshot {
  return {
    phase: s.phase, t: s.t,
    x: s.x, y: s.y, a: s.a, flash: now < s.flashUntil,
    fade: s.phase === 'intro' ? clamp((s.t - 1.2) / 0.4) : 1,
    traffic: s.traffic.map(({ x, y, a }) => ({ x, y, a })),
    cones: s.cones.map((c) => ({
      x: c.x, y: c.y, spin: c.spin,
      alpha: c.hit ? clamp(1 - (now - c.hitAt) / 800) : clamp((now - c.bornAt) / 400),
    })),
    skid: s.skidD, score: s.score, lap: s.lap, lapTime: s.lapTime, best: s.best,
    combo: Math.floor(s.combo), toast: now < s.toastUntil ? s.toast : '',
    raceTime: (now - s.raceStart) / 1000,
  };
}
