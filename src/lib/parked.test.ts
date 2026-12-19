import { describe, expect, it } from 'vitest';
import { CAR, ground, gridSpots, homeSpot } from './lot';
import { driveWorld, parkedCars, type ParkedInput } from './parked';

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
