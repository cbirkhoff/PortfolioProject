import { describe, expect, it } from 'vitest';
import { CAR, ground, gridSpots, homeSpot } from './lot';
import { parkedCars, type ParkedInput } from './parked';

const g = ground(1440, 900);
const idle: ParkedInput = { px: -9999, py: -9999, lit: new Set(), scene: false, touch: false, reduced: false };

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

  it('puts nothing in the light and staggers the fade outward from the home car during a game', () => {
    const s = gridSpots(g)[0]!;
    const cars = parkedCars(g, { ...idle, scene: true, lit: new Set([s]), px: s.x, py: s.front - 60 });
    const home = homeSpot(g);
    expect(cars.some((c) => c.lit)).toBe(false);
    expect(cars.find((c) => c.home)!.delay).toBe(0);
    expect(Math.max(...cars.map((c) => c.delay))).toBeCloseTo(0.6, 5);
    expect(cars.every((c) => c.delay >= 0)).toBe(true);
    expect(home).toBeTruthy();
  });
});
