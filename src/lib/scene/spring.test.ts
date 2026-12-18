import { describe, expect, it } from 'vitest';
import { stepSpring, type Spring } from './spring';

const run = (tune: { omega: number; zeta: number }, target: number, seconds: number) => {
  const s: Spring = { x: 0, v: 0 };
  let peak = 0;
  for (let t = 0; t < seconds; t += 1 / 60) {
    stepSpring(s, target, 1 / 60, tune);
    peak = Math.max(peak, s.x);
  }
  return { s, peak };
};

describe('stepSpring', () => {
  it('settles exactly on the target', () => {
    const { s } = run({ omega: 12, zeta: 0.5 }, 30, 4);
    expect(s).toEqual({ x: 30, v: 0 });
  });

  it('overshoots only when underdamped', () => {
    expect(run({ omega: 12, zeta: 0.45 }, 30, 4).peak).toBeGreaterThan(31);
    expect(run({ omega: 16, zeta: 1 }, 30, 4).peak).toBeLessThanOrEqual(30);
  });

  it('reports rest only once it is there', () => {
    const s: Spring = { x: 0, v: 0 };
    expect(stepSpring(s, 10, 1 / 60, { omega: 12, zeta: 1 })).toBe(false);
    expect(stepSpring({ x: 5, v: 0 }, 5, 1 / 60, { omega: 12, zeta: 1 })).toBe(true);
  });
});
