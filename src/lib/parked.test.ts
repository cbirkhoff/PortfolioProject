import { describe, expect, it } from 'vitest';
import { CAR, ground, gridSpots, homeSpot } from './lot';
import { cellKey } from './custom';
import { exitPlan } from './drive';
import { DEPART, departures, driveWorld, parkedCars, type ParkedInput } from './parked';

const g = ground(1440, 900);
const idle: ParkedInput = { px: -9999, py: -9999, lit: new Set(), customs: {}, scene: false, touch: false, reduced: false };

describe('parkedCars', () => {
  it('has one entry per spot and none moving when the pointer is away', () => {
    const cars = parkedCars(g, idle);
    expect(cars).toHaveLength(gridSpots(g).length);
    expect(cars.every((c) => c.rot === 0 && !c.lit)).toBe(true);
    expect(cars.filter((c) => c.home)).toHaveLength(1);
  });

  it('lights the car whose beam holds the pointer and swings its neighbours aside', () => {
    const [a, b] = gridSpots(g) as [ReturnType<typeof gridSpots>[number], ReturnType<typeof gridSpots>[number]];
    const cars = parkedCars(g, { ...idle, px: a.x, py: a.front - 60 });
    expect(cars[0]!.lit).toBe(true);
    expect(cars[0]!.rot).toBe(0);
    const near = parkedCars(g, { ...idle, px: b.x - CAR.w, py: b.front + CAR.h / 2 })[1]!;
    expect(near.rot).toBeGreaterThan(0);
  });

  it('keeps cars still under reduced motion and touch', () => {
    const s = gridSpots(g)[1]!;
    for (const mode of [{ reduced: true }, { touch: true }]) {
      const cars = parkedCars(g, { ...idle, ...mode, px: s.x - 30, py: s.front + 50 });
      expect(cars.every((c) => c.rot === 0)).toBe(true);
    }
  });

  it('puts nothing in the light during a game and leaves the other cars where they are as obstacles', () => {
    const s = gridSpots(g)[0]!;
    const cars = parkedCars(g, { ...idle, scene: true, lit: new Set([s]), px: s.x, py: s.front - 60 });
    expect(cars.some((c) => c.lit || c.rot !== 0)).toBe(false);
    expect(driveWorld(g, cars).obstacles).toHaveLength(cars.length - 1);
    expect(driveWorld(g, cars).obstacles).not.toContainEqual(expect.objectContaining({ x: homeSpot(g).x, y: homeSpot(g).front + CAR.h / 2 }));
  });

  it('applies the visitor\'s turns and paint, and lights the car in the direction it now faces', () => {
    const s = gridSpots(g)[3]!;
    const customs = { [`${s.row}:${s.col}`]: { turns: 1, paint: ['red' as const] } };
    const centre = { x: s.x, y: s.front + CAR.h / 2 };
    const ahead = parkedCars(g, { ...idle, customs, px: centre.x + 50 + 80, py: centre.y })[3]!;
    expect(ahead).toMatchObject({ turns: 1, paint: ['red'], lit: true, rot: 0 });
    expect(ahead.a).toBeCloseTo(Math.PI / 2, 9);
    expect(parkedCars(g, { ...idle, customs, px: s.x, py: s.front - 80 })[3]!.lit).toBe(false);
  });

  it('swings a turned car away from the pointer on its own side', () => {
    const s = gridSpots(g)[3]!;
    const customs = { [`${s.row}:${s.col}`]: { turns: 1, paint: [] } };
    const centre = { x: s.x, y: s.front + CAR.h / 2 };
    // Facing right, the car's right-hand side is the bottom of the screen.
    const below = parkedCars(g, { ...idle, customs, px: centre.x, py: centre.y + 40 })[3]!;
    const above = parkedCars(g, { ...idle, customs, px: centre.x, py: centre.y - 40 })[3]!;
    expect(below.rot).toBeLessThan(0);
    expect(above.rot).toBeGreaterThan(0);
  });
});

describe('departures', () => {
  const game: ParkedInput = { ...idle, scene: true, reduced: true };
  const seeded = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const plan = (customs: ParkedInput['customs'] = {}, seed = 1) => {
    const cars = parkedCars(g, { ...game, customs });
    const world = driveWorld(g, cars);
    return { cars, world, out: departures(g, cars, world, seeded(seed)) };
  };
  const onScreen = (c: { x: number; y: number }) => c.x > 0 && c.x < g.w && c.y > 0 && c.y < g.h;

  it('spreads the game over a world with the screen\'s cars first and the added ones marked', () => {
    const cars = parkedCars(g, game);
    expect(cars.length).toBeGreaterThan(gridSpots(g).length);
    expect(cars.filter((c) => c.extra)).toHaveLength(cars.length - gridSpots(g).length);
    expect(parkedCars(g, idle).some((c) => c.extra)).toBe(false);
  });

  it('picks about a third of the cars on screen, never the home car, and only ones that can pull out', () => {
    const { cars, world, out } = plan();
    const shown = cars.filter(onScreen).length;
    expect(out.length).toBeGreaterThan(shown * 0.2);
    expect(out.length).toBeLessThanOrEqual(Math.round(shown * DEPART.share));
    expect(out.some((d) => d.car.home)).toBe(false);
    expect(out.every((d) => onScreen(d.car) && exitPlan(d.car, world))).toBe(true);
    expect(new Set(out.map((d) => d.car)).size).toBe(out.length);
  });

  it('is the same for the same seed and lot, and differs with the seed', () => {
    const keys = (seed: number) => plan({}, seed).out.map((d) => cellKey(d.car.spot));
    expect(keys(3)).toEqual(keys(3));
    expect(keys(3)).not.toEqual(keys(4));
  });

  it('clears the home bay\'s neighbours first and staggers the start-ups over a second or three', () => {
    const { cars, out } = plan();
    const home = cars.find((c) => c.home)!;
    expect(out.slice(0, 2).every((d) => Math.abs(d.car.y - home.y) < 1 && Math.abs(d.car.x - home.x) < CAR.pitchX * 1.6)).toBe(true);
    const delays = out.map((d) => d.delay);
    expect(delays).toEqual([...delays].sort((a, b) => a - b));
    expect(delays[0]).toBeGreaterThan(0);
    expect(delays[delays.length - 1]).toBeGreaterThan(2);
    expect(delays[delays.length - 1]).toBeLessThan(3);
  });

  it('leaves out cars the visitor turned on their side, which could not pull out', () => {
    const base = plan();
    const turned = Object.fromEntries(base.out.map((d) => [cellKey(d.car.spot), { turns: 1, paint: [] }]));
    const { out } = plan(turned);
    expect(out.every((d) => d.car.turns % 2 === 0)).toBe(true);
    expect(out.every((d) => !(cellKey(d.car.spot) in turned))).toBe(true);
  });

  it('removes the departed cars from the obstacles, and refilling brings every one back', () => {
    const { cars, world, out } = plan();
    const gone = new Set([cars.find((c) => c.home)!, ...out.map((d) => d.car)].map((c) => cellKey(c.spot)));
    const emptied = driveWorld(g, cars, gone);
    expect(emptied.obstacles).toHaveLength(world.obstacles.length - out.length);
    for (const { car } of out) expect(emptied.obstacles).not.toContainEqual({ x: car.x, y: car.y, a: car.a });
    const away = parkedCars(g, { ...game, gone });
    expect(away.filter((c) => c.away)).toHaveLength(gone.size);
    expect(parkedCars(g, { ...game, gone: new Set() }).some((c) => c.away)).toBe(false);
    expect(driveWorld(g, cars).obstacles).toEqual(world.obstacles);
  });
});
