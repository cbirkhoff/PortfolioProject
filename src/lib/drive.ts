/**
 * Free-drive physics and the traffic that shares the lot. No DOM.
 *
 * The player is a bicycle model integrated at a fixed 120 Hz: slip-angle tyre forces that saturate (a simplified Pacejka curve) on
 * each axle, a friction circle shared with throttle and brakes, weight transfer under acceleration and rear-wheel drive. Positions
 * are plane px; the tyre model works in SI, at 22 px to the metre (a car is 50 x 100 px, about 1.9 x 4.5 m).
 */

import { resolve, type Body, type Mass } from './collide';
import { CAR, type Pose, type Rect } from './lot';
import { PAINTS, type PaintId } from './paint';
import { SKID, SkidTrail } from './skids';

export type KeyName = 'up' | 'down' | 'left' | 'right' | 'handbrake';
export type Keys = Record<KeyName, boolean>;
export const noKeys = (): Keys => ({ up: false, down: false, left: false, right: false, handbrake: false });

export interface Player extends Body {
  paint: PaintId | null;
  /** Front wheel angle in radians, eased toward what the keys ask. */
  steer: number;
  /** Throttle (negative is reverse), brake and handbrake, each eased 0 to 1. */
  drive: number;
  brake: number;
  hand: number;
  /** Smoothed forward acceleration in m/s^2, which moves weight between the axles. */
  ax: number;
  /** How hard each axle slid since the marks were last laid, 0 to 1. */
  skid: { front: number; rear: number };
  /** Where each wheel (front pair, then rear pair) last left a mark, or null while it grips. */
  tracks: ({ x: number; y: number } | null)[];
}

/** A parked car pulling out of its bay to join a lane: first by its own steering, then as any crossing car. */
export interface Leave {
  /** Seconds before it starts up, and which way it drives out: 1 nose first, -1 backing. */
  delay: number;
  gear: 1 | -1;
  /** False while it waits for its lane to clear; it never starts out into traffic. */
  go: boolean;
  /** True until it has turned to run along its lane. */
  bay: boolean;
  /** Seconds spent barely moving, after which it gives up and fades away. */
  idle: number;
}

/** A car crossing the lot along one lane, driven by a simple controller but a real body: a hit shoves it and it drives back. */
export interface Crossing extends Body {
  paint: PaintId | null;
  /** Which way along its lane it drives, and the lane's y. */
  dir: 1 | -1;
  lane: number;
  /** Cruising speed in px/s. */
  cruise: number;
  /** Seconds spent entirely off the world; past `TRAFFIC.linger` the car is gone. */
  away: number;
  /** 1 until it gives up, then falling to 0. */
  fade: number;
  leave?: Leave;
}

export interface Sim {
  player: Player;
  traffic: Crossing[];
  skids: SkidTrail;
  /** Seconds of simulated time, and what is left of the last frame that did not fill a whole step. */
  time: number;
  rest: number;
  /** Seconds until the next car may spawn. */
  wait: number;
}

/** What the cars drive on and around. */
export interface World {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Parked cars, which never move. */
  obstacles: readonly Pose[];
  /** The y of each lane crossing traffic can use. */
  lanes: readonly number[];
}

type Rng = () => number;

const PX = 22;
const STEP = 1 / 120;
const MAX_FRAME = 0.1;
const G = 9.81;

/** A compact sedan, measured from its centre of gravity; distances in metres, mass in kg. */
const CAR_BODY = { mass: 1300, inertia: 2400, front: 28 / PX, rear: 33 / PX, track: 1.8, cg: 0.55 };
const WHEELBASE = CAR_BODY.front + CAR_BODY.rear;
const WEIGHT = CAR_BODY.mass * G;
/** `stiffness` and `shape` form the curve force = grip * sin(shape * atan(stiffness * slip)): it peaks near 10 degrees and eases off beyond. */
const TYRE = { stiffness: 10, shape: 1.55, peak: 0.17, gripFront: 1.1, gripRear: 1.25, sliding: 0.85 };
/** Forces in N. Brakes are a share of the car's weight, split front to rear by `bias`; `top` and `reverseTop` are m/s. */
const ENGINE = { force: 5200, top: 20, reverse: 2800, reverseTop: 6, brake: 1, bias: 0.65, rolling: 250, engineBrake: 700, aero: 0.5 };
/** Steering lock in radians narrows with speed; sliding earns back some, so a slide can be caught. */
const STEER = { lock: 0.6, taper: 7, catch: 0.35, rate: 2.4, back: 4 };
/** Below `lo` m/s a car follows its wheels like a kinematic bicycle; the tyre model takes over by `hi`. */
const CRAWL = { lo: 1, hi: 3, pull: 15, stop: 0.5 };
const PLAYER: Mass = { invM: 1 / CAR_BODY.mass, invI: 1 / (CAR_BODY.inertia * PX * PX) };
const TRAFFIC_MASS: Mass = { invM: 1 / 1100, invI: 1 / (2000 * PX * PX) };

const TRAFFIC = {
  max: 6,
  wait: [1.5, 3.5],
  speed: [150, 240],
  accel: 3 * PX,
  brake: 6 * PX,
  /** Clear road it keeps to whatever is ahead, and how wide a car counts as being in its way. */
  margin: 24,
  width: 52,
  linger: 0.75,
};

/** Cars pulling out of their bays: how fast they drive out, the turning circle they steer, and how long they wait before giving up. */
const LEAVE = { speed: 130, accel: 160, radius: 100, speeds: [220, 290], clear: 200, ahead: 70, wait: 10, patience: 2.5, fade: 0.4 };

/** A car's centre this far past an edge means it is entirely off that side, at any heading. */
const OFF = Math.hypot(CAR.w / 2, CAR.h / 2);
/** How hard the player rebounds off the edge of the world. */
const EDGE_BOUNCE = 0.2;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const toward = (v: number, to: number, step: number) => (v < to ? Math.min(to, v + step) : Math.max(to, v - step));
const smoothstep = (lo: number, hi: number, v: number) => {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};
const between = ([lo, hi]: readonly number[], t: number) => lo! + (hi! - lo!) * t;
const angleDiff = (to: number, from: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

export const newPlayer = (pose: Pose, paint: PaintId | null = null): Player => ({
  ...pose,
  vx: 0,
  vy: 0,
  r: 0,
  paint,
  steer: 0,
  drive: 0,
  brake: 0,
  hand: 0,
  ax: 0,
  skid: { front: 0, rear: 0 },
  tracks: [null, null, null, null],
});

export const newSim = (pose: Pose, paint: PaintId | null, rng: Rng): Sim => ({
  player: newPlayer(pose, paint),
  traffic: [],
  skids: new SkidTrail(),
  time: 0,
  rest: 0,
  wait: between(TRAFFIC.wait, rng()),
});

export const edges = (w: World): Rect => ({ left: w.x, top: w.y, right: w.x + w.w, bottom: w.y + w.h });

/** How much grip is left sideways once `along` of a tyre's `grip` is spent on driving or braking. */
const spare = (grip: number, along: number) => Math.sqrt(Math.max(0, grip * grip - along * along));
/** Sideways force on a tyre sliding at `slip` radians, against the movement. */
const sideways = (slip: number, cap: number) => -cap * Math.sin(TYRE.shape * Math.atan(TYRE.stiffness * slip));

function stepCar(p: Player, keys: Keys, dt: number) {
  const { mass, inertia, front: a, rear: b } = CAR_BODY;
  const sin = Math.sin(p.a);
  const cos = Math.cos(p.a);
  // Velocity in the car's own axes, m/s: u forward, v to the right.
  let u = (p.vx * sin - p.vy * cos) / PX;
  let v = (p.vx * cos + p.vy * sin) / PX;
  let r = p.r;
  const speed = Math.hypot(u, v);

  // Pedals: pressing against the way the car is rolling brakes; otherwise it drives. They ease on and off, which also paces the weight transfer.
  const want = (keys.up ? 1 : 0) - (keys.down ? 1 : 0);
  const braking = (want > 0 && u < -CRAWL.stop) || (want < 0 && u > CRAWL.stop) ? 1 : 0;
  const driving = braking ? 0 : want;
  p.drive = toward(p.drive, driving, dt * (Math.abs(driving) > Math.abs(p.drive) ? 5 : 10));
  p.brake = toward(p.brake, braking, dt * 10);
  p.hand = toward(p.hand, keys.handbrake ? 1 : 0, dt * 10);

  const dir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  // Steering into the way the tail is sliding is counter-steering, which gets extra lock.
  const catching = dir * v > 0 ? Math.min(STEER.catch, Math.abs(Math.atan2(v, Math.max(Math.abs(u), 2)))) : 0;
  const lock = STEER.lock / (1 + (speed / STEER.taper) ** 2) + catching;
  const asked = dir * lock;
  const opening = asked * p.steer >= 0 && Math.abs(asked) > Math.abs(p.steer);
  p.steer = clamp(toward(p.steer, asked, dt * (opening ? STEER.rate : STEER.back)), -lock, lock);

  // Load on each axle: the car's weight shared by where its centre of gravity sits, and shifted back by accelerating.
  const shift = (mass * p.ax * CAR_BODY.cg) / WHEELBASE;
  const loadFront = clamp((WEIGHT * b) / WHEELBASE - shift, 0.2 * WEIGHT, 0.8 * WEIGHT);
  const loadRear = WEIGHT - loadFront;
  const gripFront = TYRE.gripFront * loadFront;
  const gripRear = TYRE.gripRear * loadRear;

  // What each axle is asked to deliver along the car, before the friction circle has its say.
  const roll = clamp(u / 0.5, -1, 1);
  let driveRear =
    p.drive > 0
      ? p.drive * ENGINE.force * clamp((ENGINE.top - u) / (ENGINE.top * 0.15), 0, 1)
      : p.drive * ENGINE.reverse * clamp((ENGINE.reverseTop + u) / (ENGINE.reverseTop * 0.3), 0, 1);
  driveRear -= ENGINE.engineBrake * clamp(u, -1, 1) * (1 - Math.abs(p.drive)) * (1 - p.brake);
  const stopping = p.brake * ENGINE.brake * WEIGHT * roll;
  const wantFront = -stopping * ENGINE.bias;
  const wantRear = driveRear * (1 - p.hand) - stopping * (1 - ENGINE.bias);

  const fxFront = clamp(wantFront, -gripFront, gripFront);
  const fxRear = clamp(wantRear, -gripRear, gripRear);

  // Slip angles, from how each axle is moving across the way its wheels point.
  const cd = Math.cos(p.steer);
  const sd = Math.sin(p.steer);
  const vFront = v + a * r;
  const vRear = v - b * r;
  const slipFront = Math.atan2(-u * sd + vFront * cd, Math.max(Math.abs(u * cd + vFront * sd), 1));
  const slipRear = Math.atan2(vRear, Math.max(Math.abs(u), 1));

  const fyFront = sideways(slipFront, spare(gripFront, fxFront));
  let fxRearOut = fxRear;
  let fyRear = sideways(slipRear, spare(gripRear, fxRear));
  // Locked rear wheels slide along their own contact velocity with sliding friction, which is little sideways grip at speed.
  if (p.hand > 0) {
    const slide = Math.hypot(u, vRear);
    const drag = (TYRE.sliding * loadRear) / (slide + 0.3);
    fxRearOut += (-u * drag - fxRear) * p.hand;
    fyRear += (-vRear * drag - fyRear) * p.hand;
  }

  const fxBody = fxFront * cd - fyFront * sd + fxRearOut - ENGINE.rolling * clamp(u / 0.15, -1, 1) - ENGINE.aero * u * Math.abs(u);
  const fyFrontBody = fxFront * sd + fyFront * cd;
  const fyBody = fyFrontBody + fyRear;
  const yawMoment = a * fyFrontBody - b * fyRear;

  u += (fxBody / mass + v * r) * dt;
  v += (fyBody / mass - u * r) * dt;
  r += (yawMoment / inertia) * dt;
  p.ax += (fxBody / mass - p.ax) * (1 - Math.exp(-dt / 0.15));

  // Slow down, the tyres lose their grip on the sums: the car is steered like a kinematic bicycle instead, which is stable at rest and in a crawl.
  const crawl = 1 - smoothstep(CRAWL.lo, CRAWL.hi, Math.hypot(u, v));
  if (crawl > 0) {
    const pull = crawl * (1 - Math.exp(-dt * CRAWL.pull));
    const yaw = (u * Math.tan(p.steer)) / WHEELBASE;
    r += (yaw - r) * pull;
    v += (yaw * b - v) * pull;
  }
  if (!driving && !braking && Math.abs(u) < 0.08 && Math.abs(v) < 0.08 && Math.abs(r) < 0.02) {
    u = v = r = 0;
  }
  const fast = Math.hypot(u, v);
  if (fast > ENGINE.top * 1.5) {
    u *= (ENGINE.top * 1.5) / fast;
    v *= (ENGINE.top * 1.5) / fast;
  }

  p.r = r;
  p.a += r * dt;
  const s2 = Math.sin(p.a);
  const c2 = Math.cos(p.a);
  p.vx = (u * s2 + v * c2) * PX;
  p.vy = (-u * c2 + v * s2) * PX;
  p.x += p.vx * dt;
  p.y += p.vy * dt;

  if (speed > 2) {
    const sat = (use: number) => (use > 1 ? clamp(0.35 + (use - 1) * 1.5, 0, 1) : 0);
    p.skid.front = Math.max(p.skid.front, sat(Math.max(Math.abs(slipFront) / TYRE.peak, Math.abs(wantFront) / gripFront)));
    p.skid.rear = Math.max(p.skid.rear, sat(Math.max(Math.abs(slipRear) / TYRE.peak, Math.abs(wantRear) / gripRear, p.hand * 1.3)));
  }
}

/** Where a wheel is: `along` px ahead of the car's centre and `side` px to its right. */
const wheel = (c: Pose, along: number, side: number) => ({
  x: c.x + Math.sin(c.a) * along + Math.cos(c.a) * side,
  y: c.y - Math.cos(c.a) * along + Math.sin(c.a) * side,
});

/** Lays a mark from where each sliding wheel last left one, then forgets how hard the axles slid. */
function leaveMarks(sim: Sim) {
  const p = sim.player;
  const half = (CAR_BODY.track * PX) / 2;
  const wheels = [
    wheel(p, CAR_BODY.front * PX, -half),
    wheel(p, CAR_BODY.front * PX, half),
    wheel(p, -CAR_BODY.rear * PX, -half),
    wheel(p, -CAR_BODY.rear * PX, half),
  ];
  wheels.forEach((at, i) => {
    const strength = i < 2 ? p.skid.front : p.skid.rear;
    const from = p.tracks[i];
    if (strength === 0) p.tracks[i] = null;
    else if (!from || Math.hypot(at.x - from.x, at.y - from.y) > CAR.h) p.tracks[i] = at;
    else if (Math.hypot(at.x - from.x, at.y - from.y) >= SKID.minLength) {
      sim.skids.add({ x0: from.x, y0: from.y, x1: at.x, y1: at.y, t: sim.time, strength });
      p.tracks[i] = at;
    }
  });
  p.skid.front = p.skid.rear = 0;
}

/** Half the room a car takes up along the x axis, at its heading. */
const reachX = (o: Pose) => (CAR.w / 2) * Math.abs(Math.cos(o.a)) + (CAR.h / 2) * Math.abs(Math.sin(o.a));

/** Keeps a crossing car on its lane at its cruising speed, slowing for anything ahead of it, and pulls it back after a knock. */
function drive(c: Crossing, player: Pose, traffic: readonly Crossing[], dt: number) {
  let gap = Infinity;
  for (const o of [player, ...traffic]) {
    const ahead = (o.x - c.x) * c.dir;
    if (o !== c && ahead > 0 && Math.abs(o.y - c.y) < TRAFFIC.width) gap = Math.min(gap, ahead - CAR.h / 2 - reachX(o));
  }
  // The fastest it can be going and still stop in the room it has, braking more gently than it could.
  const safe = Math.sqrt(2 * 0.7 * TRAFFIC.brake * Math.max(0, gap - TRAFFIC.margin));
  const along = c.vx * c.dir;
  c.vx += c.dir * clamp((Math.min(c.cruise, safe) - along) * 8, -TRAFFIC.brake, TRAFFIC.accel) * dt;
  c.vy += clamp(-(c.y - c.lane) * 6 - c.vy * 3, -5 * PX, 5 * PX) * dt;
  c.r += clamp(-angleDiff(c.a, (c.dir * Math.PI) / 2) * 8 - c.r * 3, -4, 4) * dt;
  c.x += c.vx * dt;
  c.y += c.vy * dt;
  c.a += c.r * dt;
}

/** Steers a car out of its bay by a bicycle model, straight until the lane is a turning circle away and then round onto it. */
function pullOut(c: Crossing, leave: Leave, others: readonly (Body & { leave?: Leave })[], dt: number) {
  if (leave.delay > 0) leave.delay -= dt;
  if (!leave.go) {
    c.vx = c.vy = c.r = 0;
    // Parked cars and cars still waiting their turn do not hold it up; anything moving that is coming up its lane, or just alongside, does.
    const moving = (o: Body & { leave?: Leave }) => (o.leave ? o.leave.go : Math.hypot(o.vx, o.vy) > 20);
    if (leave.delay > 0 || others.some((o) => o !== c && moving(o) && (c.x - o.x) * c.dir > -LEAVE.ahead && (c.x - o.x) * c.dir < LEAVE.clear && Math.abs(o.y - c.lane) < CAR.h * 1.6)) return;
    leave.go = true;
    leave.idle = 0;
  }
  const nx = Math.sin(c.a);
  const ny = -Math.cos(c.a);
  const target = (c.dir * Math.PI) / 2;
  const turn = angleDiff(target, c.a);
  let u = c.vx * nx + c.vy * ny;
  u += clamp((leave.gear * LEAVE.speed - u) * 6, -LEAVE.accel, LEAVE.accel) * dt;
  const turning = Math.abs(c.lane - c.y) <= LEAVE.radius || Math.abs(turn) < Math.PI / 2 - 0.1;
  c.vx = u * nx;
  c.vy = u * ny;
  // On a fixed circle the heading turns toward the lane's way whichever gear it is in.
  c.r = turning ? (Math.abs(u) * Math.sign(turn)) / LEAVE.radius : 0;
  c.x += c.vx * dt;
  c.y += c.vy * dt;
  c.a += c.r * dt;
  if (Math.abs(angleDiff(target, c.a)) < 0.2) leave.bay = false;
}

/** Pushes every pair of touching bodies apart, the parked cars last so that nothing ends a step inside one. */
function settle(sim: Sim, world: World) {
  const { player, traffic } = sim;
  for (let pass = 0; pass < 4; pass++) {
    let hit = false;
    for (let i = 0; i < traffic.length; i++) {
      hit = resolve(player, PLAYER, traffic[i]!, TRAFFIC_MASS) || hit;
      for (let j = i + 1; j < traffic.length; j++) hit = resolve(traffic[i]!, TRAFFIC_MASS, traffic[j]!, TRAFFIC_MASS) || hit;
    }
    for (const o of world.obstacles) {
      hit = resolve(player, PLAYER, o) || hit;
      for (const c of traffic) hit = resolve(c, TRAFFIC_MASS, o) || hit;
    }
    if (!hit) break;
  }
}

/** The edge of the world is a low kerb: the player stops against it, with a little rebound, and never leaves. */
function fence(p: Player, world: World) {
  const { left, top, right, bottom } = edges(world);
  const rx = reachX(p);
  const ry = (CAR.w / 2) * Math.abs(Math.sin(p.a)) + (CAR.h / 2) * Math.abs(Math.cos(p.a));
  const x = clamp(p.x, left + rx, right - rx);
  const y = clamp(p.y, top + ry, bottom - ry);
  if (x !== p.x) p.vx = Math.abs(p.vx) * EDGE_BOUNCE * Math.sign(x - p.x);
  if (y !== p.y) p.vy = Math.abs(p.vy) * EDGE_BOUNCE * Math.sign(y - p.y);
  if (x !== p.x || y !== p.y) p.tracks.fill(null);
  p.x = x;
  p.y = y;
}

/** A car at the edge of a lane, heading across; null if something is in the way of its entry. */
export function spawnCrossing(world: World, others: readonly Pose[], rng: Rng): Crossing | null {
  if (!world.lanes.length) return null;
  const index = Math.floor(rng() * world.lanes.length);
  const lane = world.lanes[index]!;
  // Neighbouring aisles run opposite ways, so cars never meet head on.
  const dir = index % 2 ? -1 : 1;
  const { left, right } = edges(world);
  const x = dir > 0 ? left - OFF : right + OFF;
  const cruise = between(TRAFFIC.speed, rng());
  // Anything but the default silver, so that crossing cars stand out from the parked ones.
  const paint = PAINTS[1 + Math.floor(rng() * (PAINTS.length - 1))]!.id;
  if (others.some((o) => Math.abs(o.x - x) < 260 && Math.abs(o.y - lane) < 80)) return null;
  return { x, y: lane, a: (dir * Math.PI) / 2, vx: dir * cruise, vy: 0, r: 0, paint, dir, lane, cruise, away: 0, fade: 1 };
}

/** Which lane a car parked at `pose` pulls out onto, and how: nose first into the aisle it faces or backing into the one behind, whichever sends it toward the nearer edge. */
export function exitPlan(pose: Pose, world: World): { lane: number; dir: 1 | -1; gear: 1 | -1 } | null {
  if (Math.abs(Math.sin(pose.a)) > 0.01) return null;
  const { left, right } = edges(world);
  let best: { lane: number; dir: 1 | -1; gear: 1 | -1; far: number } | null = null;
  for (const gear of [1, -1] as const) {
    const side = -Math.cos(pose.a) * gear;
    const lane = world.lanes.find((y) => (y - pose.y) * side > 90 && (y - pose.y) * side < 200);
    if (lane === undefined) continue;
    const dir = world.lanes.indexOf(lane) % 2 ? -1 : 1;
    const far = dir > 0 ? right - pose.x : pose.x - left;
    if (!best || far < best.far) best = { lane, dir, gear, far };
  }
  return best;
}

/** A parked car that starts up after `delay` seconds and pulls out; null if it has no lane to join. */
export function leaver(car: Pose & { paint: PaintId | null }, delay: number, world: World, rng: Rng): Crossing | null {
  const plan = exitPlan(car, world);
  if (!plan) return null;
  const { lane, dir, gear } = plan;
  return {
    x: car.x, y: car.y, a: car.a, vx: 0, vy: 0, r: 0, paint: car.paint,
    dir, lane, cruise: between(LEAVE.speeds, rng()), away: 0, fade: 1,
    leave: { delay, gear, go: false, bay: true, idle: 0 },
  };
}

function substep(sim: Sim, keys: Keys, world: World) {
  sim.time += STEP;
  stepCar(sim.player, keys, STEP);
  for (const c of sim.traffic) {
    if (c.leave?.bay) pullOut(c, c.leave, [sim.player, ...sim.traffic], STEP);
    else drive(c, sim.player, sim.traffic, STEP);
  }
  settle(sim, world);
}

/** Advances the game by `dt` seconds of real time, in fixed steps so that the same inputs always give the same drive. */
export function stepSim(sim: Sim, keys: Keys, dt: number, world: World, rng: Rng) {
  sim.rest += Math.min(dt, MAX_FRAME);
  while (sim.rest >= STEP) {
    sim.rest -= STEP;
    substep(sim, keys, world);
  }
  leaveMarks(sim);
  fence(sim.player, world);

  sim.wait -= dt;
  if (sim.wait <= 0) {
    sim.wait = between(TRAFFIC.wait, rng());
    const car = sim.traffic.filter((c) => !c.leave).length < TRAFFIC.max ? spawnCrossing(world, [sim.player, ...sim.traffic], rng) : null;
    if (car) sim.traffic.push(car);
  }
  const { left, top, right, bottom } = edges(world);
  for (const c of sim.traffic) {
    // A car out of sight for a moment is gone, including one knocked off before it ever entered.
    c.away = c.x > left - OFF && c.x < right + OFF && c.y > top - OFF && c.y < bottom + OFF ? 0 : c.away + dt;
    if (c.leave && c.leave.delay <= 0) {
      c.leave.idle = Math.hypot(c.vx, c.vy) < 12 ? c.leave.idle + dt : c.fade < 1 ? c.leave.idle : 0;
      if (c.leave.idle > (c.leave.go ? LEAVE.patience : LEAVE.wait)) c.fade = Math.max(0, c.fade - dt / LEAVE.fade);
    }
  }
  sim.traffic = sim.traffic.filter((c) => c.away < TRAFFIC.linger && c.fade > 0);
}

