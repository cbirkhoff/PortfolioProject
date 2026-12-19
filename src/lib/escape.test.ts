import { describe, expect, it } from 'vitest';
import { newSim, noKeys, stepSim, type Keys } from './drive';
import { CAR, ground, homeSpot, restPose } from './lot';
import { driveWorld, parkedCars } from './parked';

const FRAME = 1 / 60;
const seeded = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const MOVES: Partial<Keys>[] = [
  {},
  { up: true },
  { up: true, left: true },
  { up: true, right: true },
  { down: true },
  { down: true, left: true },
  { down: true, right: true },
  { up: true, left: true, handbrake: true },
  { up: true, right: true, handbrake: true },
];

describe('leaving the home bay', () => {
  const g = ground(1440, 900);
  const home = homeSpot(g);
  const world = driveWorld(g, parkedCars(g, { px: -9999, py: -9999, lit: new Set(), customs: {}, scene: true, touch: false, reduced: false }));
  const row = (front: number) => ({ top: front + CAR.h, bottom: front + CAR.pitchY });

  /** Wholly inside the aisle above or below the home row, facing along it, and a column or so over. */
  const escaped = ({ player: p }: ReturnType<typeof newSim>) => {
    const reach = Math.abs(Math.sin(p.a)) * (CAR.h / 2) + Math.abs(Math.cos(p.a)) * (CAR.w / 2);
    const inside = (a: { top: number; bottom: number }) => p.y - reach > a.top && p.y + reach < a.bottom;
    return Math.abs(Math.sin(p.a)) > 0.85 && Math.abs(p.x - home.x) > CAR.pitchX * 0.6 && (inside(row(home.front)) || inside(row(home.front - CAR.pitchY)));
  };

  it('has an aisle at least one and a half car lengths wide', () => {
    expect(CAR.pitchY - CAR.h).toBeGreaterThanOrEqual(CAR.h * 1.5);
  });

  it('lets a driver pressing random keys get out into the aisle often enough', () => {
    const trials = 400;
    let out = 0;
    for (let t = 1; t <= trials; t++) {
      const rng = seeded(t);
      const sim = newSim(restPose(home), null, rng);
      for (let i = 0; i < 40 && !escaped(sim); i++) {
        const keys = { ...noKeys(), ...MOVES[Math.floor(rng() * MOVES.length)] };
        for (let n = 15 + Math.floor(rng() * 20); n > 0; n--) stepSim(sim, keys, FRAME, world, rng);
      }
      if (escaped(sim)) out++;
    }
    // About 1 in 11 with these aisles, against none at all when they were one car length wide.
    expect(out / trials).toBeGreaterThan(0.05);
  }, 30000);
});
