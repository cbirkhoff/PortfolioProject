import { describe, expect, it } from 'vitest';
import { contact } from './collide';
import { exitPlan, leaver, newSim, noKeys, spawnCrossing, stepSim, type Keys, type Sim, type World } from './drive';
import { ground } from './lot';
import { cellKey } from './custom';
import { departures, driveWorld, parkedCars } from './parked';
import { SKID } from './skids';

const PX = 22;
const FRAME = 1 / 60;
const open: World = { x: -1e5, y: -1e5, w: 2e5, h: 2e5, obstacles: [], lanes: [] };
const seeded = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);

const start = (x = 3000, y = 3000, a = 0) => newSim({ x, y, a }, null, () => 0.5);
const keys = (k: Partial<Keys> = {}): Keys => ({ ...noKeys(), ...k });
const run = (sim: Sim, k: Keys, secs: number, world = open, rng = seeded(1)) => {
  for (let i = 0; i < Math.round(secs / FRAME); i++) stepSim(sim, k, FRAME, world, rng);
};
const speed = (sim: Sim) => Math.hypot(sim.player.vx, sim.player.vy) / PX;
/** Speed along the car's nose and across it, m/s. */
const axes = ({ player: p }: Sim) => ({
  u: (p.vx * Math.sin(p.a) - p.vy * Math.cos(p.a)) / PX,
  v: (p.vx * Math.cos(p.a) + p.vy * Math.sin(p.a)) / PX,
});
const cruise = (target: number, a = 0) => {
  const sim = start(3000, 3000, a);
  const k = keys({ up: true });
  for (let i = 0; i < 2000 && speed(sim) < target; i++) stepSim(sim, k, FRAME, open, seeded(1));
  return sim;
};

describe('driving', () => {
  it('accelerates to a top speed of about 20 m/s and no further', () => {
    const sim = start();
    run(sim, keys({ up: true }), 4);
    expect(speed(sim)).toBeGreaterThan(10);
    run(sim, keys({ up: true }), 10);
    expect(speed(sim)).toBeGreaterThan(18);
    expect(speed(sim)).toBeLessThan(21);
  });

  it('slows down when coasting, steadily', () => {
    const sim = cruise(15);
    let last = speed(sim);
    for (let i = 0; i < 5; i++) {
      run(sim, keys(), 1);
      expect(speed(sim)).toBeLessThan(last);
      last = speed(sim);
    }
  });

  it('brakes to a stop in a sensible distance and then reverses', () => {
    const sim = cruise(19);
    const y0 = sim.player.y;
    run(sim, keys({ down: true }), 3);
    expect(axes(sim).u).toBeLessThan(0.5);
    expect((y0 - sim.player.y) / PX).toBeLessThan(40);
    run(sim, keys({ down: true }), 3);
    expect(axes(sim).u).toBeLessThan(-3);
  });

  it('reverses from rest, to a lower top speed', () => {
    const sim = start();
    run(sim, keys({ down: true }), 8);
    expect(axes(sim).u).toBeLessThan(-4);
    expect(speed(sim)).toBeLessThan(7);
    expect(sim.player.y).toBeGreaterThan(3000);
  });

  it('sits still at rest, even with the wheel turned, and stays finite creeping', () => {
    const sim = start();
    run(sim, keys(), 3);
    expect(sim.player).toMatchObject({ x: 3000, y: 3000, a: 0 });
    run(sim, keys({ left: true }), 3);
    expect(sim.player).toMatchObject({ x: 3000, y: 3000, a: 0 });
    run(sim, keys({ up: true, right: true }), 0.2);
    run(sim, keys(), 6);
    expect(Object.values(sim.player).every((v) => typeof v !== 'number' || Number.isFinite(v))).toBe(true);
    expect(speed(sim)).toBeLessThan(0.1);
  });

  it('turns in the direction of the steering, and the other way when reversing', () => {
    const fwd = start();
    run(fwd, keys({ up: true, right: true }), 2);
    expect(fwd.player.a).toBeGreaterThan(0.5);
    const back = start();
    run(back, keys({ down: true, right: true }), 2);
    expect(back.player.a).toBeLessThan(-0.3);
  });

  it('steers less at speed than at a crawl', () => {
    const slow = cruise(5);
    const fast = cruise(19);
    run(slow, keys({ up: true, right: true }), 1);
    run(fast, keys({ up: true, right: true }), 1);
    expect(slow.player.steer).toBeGreaterThan(2 * fast.player.steer);
  });

  it('does not snap the wheels: steering eases in', () => {
    const sim = cruise(10);
    run(sim, keys({ up: true, right: true }), 1 / 30);
    expect(sim.player.steer).toBeGreaterThan(0);
    expect(sim.player.steer).toBeLessThan(0.15);
  });

  it('grips in an ordinary turn but slides with the handbrake on, leaving marks', () => {
    const grip = cruise(15);
    run(grip, keys({ up: true, right: true }), 1.5);
    const gripped = axes(grip);
    expect(Math.abs(Math.atan2(gripped.v, gripped.u))).toBeLessThan(0.15);
    expect(grip.skids.marks).toHaveLength(0);

    const drift = cruise(15);
    run(drift, keys({ up: true, right: true }), 0.25);
    run(drift, keys({ up: true, right: true, handbrake: true }), 0.7);
    const slid = axes(drift);
    expect(Math.abs(Math.atan2(slid.v, slid.u))).toBeGreaterThan(0.4);
    expect(Math.abs(drift.player.r)).toBeGreaterThan(1.2);
    expect(drift.skids.marks.length).toBeGreaterThan(10);
  });

  it('can catch a slide by steering into it', () => {
    const sim = cruise(15);
    run(sim, keys({ up: true, right: true }), 0.25);
    run(sim, keys({ up: true, right: true, handbrake: true }), 0.3);
    run(sim, keys({ up: true, left: true }), 0.5);
    run(sim, keys({ up: true }), 2);
    const { u, v } = axes(sim);
    expect(Math.abs(Math.atan2(v, u))).toBeLessThan(0.1);
    expect(u).toBeGreaterThan(8);
  });

  it('keeps marks within the ring and lets them age out', () => {
    const sim = cruise(15);
    for (let i = 0; i < 40; i++) {
      run(sim, keys({ up: true, right: i % 2 === 0, left: i % 2 === 1, handbrake: true }), 0.5);
    }
    expect(sim.skids.marks.length).toBeLessThanOrEqual(SKID.capacity);
    expect(sim.time).toBeGreaterThan(SKID.life);
  });

  it('shifts weight forward when braking, so the tail steps out in a turn', () => {
    const slip = (sim: Sim) => {
      const { u, v } = axes(sim);
      return Math.abs(Math.atan2(v, u));
    };
    const steady = cruise(17);
    run(steady, keys({ right: true, up: true }), 0.9);
    const braked = cruise(17);
    run(braked, keys({ right: true, down: true }), 0.9);
    expect(slip(braked)).toBeGreaterThan(slip(steady) + 0.05);
  });
});

describe('determinism and numerical health', () => {
  const script = (seed: number) => {
    const rng = seeded(seed);
    return Array.from({ length: 1800 }, (_, i) => (i % 30 === 0 ? keys({ up: rng() < 0.7, down: rng() < 0.2, left: rng() < 0.4, right: rng() < 0.4, handbrake: rng() < 0.2 }) : null));
  };
  const play = (seed: number, world: World, frame = FRAME) => {
    const sim = start(1000, 1000);
    let k = keys();
    for (const change of script(seed)) {
      k = change ?? k;
      stepSim(sim, k, frame, world, seeded(seed));
    }
    return sim;
  };

  it.each([1, 2, 3, 4, 5, 6])('stays finite and bounded under random inputs, seed %i', (seed) => {
    const sim = play(seed, open);
    for (const v of [sim.player.x, sim.player.y, sim.player.a, sim.player.vx, sim.player.vy, sim.player.r, sim.player.steer, sim.player.ax]) {
      expect(Number.isFinite(v)).toBe(true);
    }
    expect(speed(sim)).toBeLessThan(25);
  });

  it('gives the same drive for the same inputs', () => {
    expect(play(7, open)).toEqual(play(7, open));
  });

  it('does not depend on how the frames fall, within a pixel or two', () => {
    const k = keys({ up: true, right: true });
    const a = start();
    const b = start();
    for (let i = 0; i < 120; i++) stepSim(a, k, 1 / 60, open, seeded(1));
    for (let i = 0; i < 240; i++) stepSim(b, k, 1 / 120, open, seeded(1));
    expect(Math.hypot(a.player.x - b.player.x, a.player.y - b.player.y)).toBeLessThan(2);
  });

  it('ignores a long stall: the clock never runs ahead by more than a short time', () => {
    const sim = start();
    stepSim(sim, keys({ up: true }), 30, open, seeded(1));
    expect(sim.time).toBeLessThanOrEqual(0.1 + 1e-9);
  });
});

describe('parked cars', () => {
  const wall = { x: 3000, y: 2500, a: 0 };
  const walled: World = { ...open, obstacles: [wall] };

  it('stop the player at top speed without tunnelling, and the two never end a frame overlapping', () => {
    const sim = start(3000, 3300);
    const k = keys({ up: true });
    let hit = false;
    for (let i = 0; i < 60 * 8; i++) {
      stepSim(sim, k, FRAME, walled, seeded(1));
      // The nose may never be past the far side of the parked car.
      expect(sim.player.y).toBeGreaterThan(wall.y);
      expect(contact(sim.player, wall)?.depth ?? 0).toBeLessThan(1e-6);
      hit ||= sim.player.y < wall.y + 120;
    }
    expect(hit).toBe(true);
    expect(speed(sim)).toBeLessThan(5);
  });

  it('bounce a head-on hit back at a fraction of its speed', () => {
    const sim = start(3000, 3300);
    let before = 0;
    let after = 0;
    for (let i = 0; i < 60 * 8 && !after; i++) {
      before = Math.max(before, speed(sim));
      stepSim(sim, keys({ up: true }), FRAME, walled, seeded(1));
      if (sim.player.y < wall.y + 101 && sim.player.vy > 0) after = axes(sim).u;
    }
    expect(before).toBeGreaterThan(10);
    expect(after).toBeLessThan(0);
    expect(Math.abs(after)).toBeLessThan(before * 0.3);
  });

  it('spin the player on a glancing hit, and let it back away rather than stick', () => {
    const sim = start(2975, 3200);
    run(sim, keys({ up: true }), 2.5, walled);
    expect(contact(sim.player, wall)?.depth ?? 0).toBeLessThan(1e-6);
    run(sim, keys({ down: true }), 4, walled);
    expect(Math.hypot(sim.player.x - wall.x, sim.player.y - wall.y)).toBeGreaterThan(150);
  });

  it('never overlap the player over a long random drive through a real lot', () => {
    const g = ground(1440, 900);
    const world = driveWorld(g, parkedCars(g, { px: -9, py: -9, lit: new Set(), customs: {}, scene: true, touch: false, reduced: true }));
    const home = world.obstacles[0]!;
    const sim = newSim({ x: home.x, y: home.y + 100, a: 0 }, null, seeded(3));
    const rng = seeded(11);
    let k = keys();
    let deepest = 0;
    for (let i = 0; i < 60 * 90; i++) {
      if (i % 20 === 0) k = keys({ up: rng() < 0.75, down: rng() < 0.15, left: rng() < 0.4, right: rng() < 0.4, handbrake: rng() < 0.1 });
      stepSim(sim, k, FRAME, world, seeded(i));
      for (const o of world.obstacles) deepest = Math.max(deepest, contact(sim.player, o)?.depth ?? 0);
    }
    expect(deepest).toBeLessThan(0.5);
    expect(Number.isFinite(sim.player.x + sim.player.y + sim.player.a)).toBe(true);
  });
});

describe('traffic', () => {
  const g = ground(1440, 900);
  const lot = () => driveWorld(g, parkedCars(g, { px: -9, py: -9, lit: new Set(), customs: {}, scene: true, touch: false, reduced: true }));

  it('crosses along the aisles and never drives through a parked car', () => {
    const world = lot();
    const sim = newSim({ x: -500, y: -500, a: 0 }, null, () => 0);
    const rng = seeded(5);
    let seen = 0;
    let crossed = 0;
    let deepest = 0;
    for (let i = 0; i < 60 * 240; i++) {
      stepSim(sim, keys({ handbrake: true }), FRAME, world, rng);
      seen = Math.max(seen, sim.traffic.length);
      for (const c of sim.traffic) {
        crossed = Math.max(crossed, c.dir > 0 ? c.x - world.x : world.x + world.w - c.x);
        for (const o of world.obstacles) deepest = Math.max(deepest, contact(c, o)?.depth ?? 0);
      }
    }
    expect(deepest).toBeLessThan(0.5);
    expect(seen).toBeGreaterThanOrEqual(2);
    expect(crossed).toBeGreaterThan(world.w * 0.8);
  });

  it('is never shoved into a parked car, however the player rams it', () => {
    const world = lot();
    const lane = world.lanes[4]!;
    const sim = newSim({ x: 300, y: lane + 4, a: Math.PI / 2 }, null, () => 0);
    // Stranded cars in the aisle, some close to the parked ones on either side.
    const strays = ([[600, 0], [850, 18], [1100, -18]] as const).map(([x, dy]) => {
      const car = spawnCrossing({ ...world, lanes: [lane] }, [], () => 0.9)!;
      return { ...car, x, y: lane + dy, a: Math.PI / 2, vx: 0, cruise: 0, dir: 1 as const, lane, home: x };
    });
    sim.traffic.push(...strays);
    const rng = seeded(9);
    let deepest = 0;
    let moved = 0;
    for (let i = 0; i < 60 * 60; i++) {
      stepSim(sim, keys({ up: true }), FRAME, world, () => 0.99);
      if (i % 300 === 299) Object.assign(sim.player, { x: 300, y: lane + (rng() - 0.5) * 40, a: Math.PI / 2, vx: 0, vy: 0, r: 0 });
      moved = Math.max(moved, ...strays.map((c) => Math.abs(c.x - c.home)));
      for (const c of sim.traffic) for (const o of world.obstacles) deepest = Math.max(deepest, contact(c, o)?.depth ?? 0);
    }
    expect(moved).toBeGreaterThan(30);
    expect(deepest).toBeLessThan(0.5);
  });

  it('stops for the player rather than driving into them', () => {
    const world = lot();
    const lane = world.lanes[4]!;
    const sim = newSim({ x: 900, y: lane, a: 0 }, null, () => 0);
    const car = spawnCrossing({ ...world, lanes: [world.lanes[0]!, world.lanes[1]!, lane] }, [sim.player], seeded(2).bind(null) as () => number)!;
    // Lane 2 is index 2, so it drives right.
    const crossing = { ...car, y: lane, lane, dir: 1 as const, x: 300, vx: 150, a: Math.PI / 2 };
    sim.traffic.push(crossing);
    for (let i = 0; i < 60 * 15; i++) stepSim(sim, keys({ handbrake: true }), FRAME, world, () => 0.99);
    expect(crossing.x).toBeLessThan(900 - 90);
    expect(contact(sim.player, crossing)?.depth ?? 0).toBeLessThan(0.5);
  });

  it('is shoved by a hit and drives back onto its lane', () => {
    const world = lot();
    const lane = world.lanes[4]!;
    const sim = newSim({ x: 2000, y: 2000, a: 0 }, null, () => 0);
    const car = { ...spawnCrossing({ ...world, lanes: [0, 0, lane] }, [], () => 0.7)!, y: lane, lane, x: 700, vx: 0, a: Math.PI / 2, dir: 1 as const };
    sim.traffic.push(car);
    sim.player.x = 700;
    sim.player.y = lane + 90;
    sim.player.vy = -330;
    sim.player.a = 0;
    run(sim, keys({ up: true }), 0.4, world, () => 0.99);
    expect(Math.abs(car.vy) + Math.abs(car.r)).toBeGreaterThan(0.2);
    run(sim, keys({ handbrake: true }), 12, world, () => 0.99);
    expect(Math.abs(car.y - lane)).toBeLessThan(3);
    expect(Math.abs(Math.atan2(Math.sin(car.a - Math.PI / 2), Math.cos(car.a - Math.PI / 2)))).toBeLessThan(0.1);
  });

  it('only spawns on lanes, off screen, and not into the player', () => {
    const world = lot();
    const car = spawnCrossing(world, [], () => 0.3)!;
    expect(world.lanes).toContain(car.y);
    expect(car.x < world.x || car.x > world.x + world.w).toBe(true);
    expect(spawnCrossing(world, [{ x: car.x, y: car.y, a: 0 }], () => 0.3)).toBeNull();
    expect(spawnCrossing({ ...world, lanes: [] }, [], () => 0.3)).toBeNull();
  });
});

describe('the edge of the world', () => {
  const room: World = { x: 0, y: 0, w: 1000, h: 1000, obstacles: [], lanes: [] };

  it('stops the player at the kerb with a little rebound, however fast, and keeps it inside', () => {
    const sim = start(500, 500, Math.PI / 2);
    for (let i = 0; i < 60 * 12; i++) {
      stepSim(sim, keys({ up: true }), FRAME, room, seeded(1));
      expect(sim.player.x).toBeLessThanOrEqual(1000 - 50 + 1e-9);
      expect(sim.player.x).toBeGreaterThanOrEqual(50);
    }
    expect(sim.player.x).toBeGreaterThan(900);
    expect(speed(sim)).toBeLessThan(8);
  });

  it('keeps a car that is side-on to the wall a half width from it', () => {
    const sim = start(500, 500, 0);
    run(sim, keys({ up: true }), 8, room);
    expect(sim.player.y).toBeGreaterThanOrEqual(50 - 1e-9);
    expect(sim.player.y).toBeLessThan(80);
  });

  it('lets traffic in from past the edge', () => {
    const car = spawnCrossing({ ...room, lanes: [400] }, [], () => 0)!;
    expect(car.x).toBeLessThan(0);
  });
});

describe('cars driving away', () => {
  const g = ground(1440, 900);
  const cars = parkedCars(g, { px: -9, py: -9, lit: new Set(), customs: {}, scene: true, touch: false, reduced: true });
  const home = cars.find((c) => c.home)!;
  const out = departures(g, cars, driveWorld(g, cars), seeded(4));
  const gone = new Set([home, ...out.map((d) => d.car)].map((c) => cellKey(c.spot)));
  const world = driveWorld(g, cars, gone);
  const game = () => {
    const sim = newSim({ x: home.x, y: home.y, a: home.a }, null, seeded(1));
    sim.traffic.push(...out.map((d) => leaver(d.car, d.delay, world, seeded(2))!));
    return sim;
  };

  it('has a way out for every car it picks, forwards or backwards, onto a lane running away from its bay', () => {
    const gears = out.map((d) => exitPlan(d.car, world)!.gear);
    expect(gears).toContain(1);
    expect(gears).toContain(-1);
    for (const { car } of out) expect(world.lanes).toContain(exitPlan(car, world)!.lane);
    expect(exitPlan({ x: 500, y: 500, a: Math.PI / 2 }, world)).toBeNull();
  });

  it('keeps every car in its bay until its turn, solid, and then pulls out in order', () => {
    const sim = game();
    run(sim, keys({ handbrake: true }), 0.2, world, () => 0.99);
    expect(sim.traffic.every((c, i) => Math.hypot(c.x - out[i]!.car.x, c.y - out[i]!.car.y) < 1e-9)).toBe(true);
    run(sim, keys({ handbrake: true }), 1, world, () => 0.99);
    const moved = sim.traffic.map((c, i) => Math.hypot(c.x - out[i]!.car.x, c.y - out[i]!.car.y) > 5);
    expect(moved[0]).toBe(true);
    expect(moved[moved.length - 1]).toBe(false);
  });

  it('all drive off without touching a parked car or giving up, and are gone within the minute', () => {
    const sim = game();
    const first = [...sim.traffic];
    let deepest = 0;
    let faded = false;
    for (let i = 0; i < 60 * 60 && first.some((c) => sim.traffic.includes(c)); i++) {
      stepSim(sim, keys({ handbrake: true }), FRAME, world, () => 0.99);
      for (const c of first) {
        faded ||= c.fade < 1;
        for (const o of world.obstacles) deepest = Math.max(deepest, contact(c, o)?.depth ?? 0);
      }
    }
    expect(first.some((c) => sim.traffic.includes(c))).toBe(false);
    expect(deepest).toBeLessThan(0.5);
    expect(faded).toBe(false);
  });

  it('is never counted as traffic when deciding whether another car may spawn', () => {
    const sim = game();
    sim.wait = 0;
    stepSim(sim, keys(), FRAME, world, () => 0.3);
    expect(sim.traffic.length).toBe(out.length + 1);
  });

  it('gives up when blocked for long, fading away rather than staying stuck', () => {
    const sim = game();
    const first = sim.traffic[0]!;
    const plan = exitPlan(first, world)!;
    // A car wedged across its lane right ahead of it, which never moves.
    const dir = plan.dir;
    const jam = { x: first.x + dir * 160, y: plan.lane, a: Math.PI / 2 };
    const blocked = { ...world, obstacles: [...world.obstacles, jam] };
    for (let i = 0; i < 60 * 25 && sim.traffic.includes(first); i++) stepSim(sim, keys({ handbrake: true }), FRAME, blocked, () => 0.99);
    expect(sim.traffic.includes(first)).toBe(false);
  });
});
