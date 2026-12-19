import { describe, expect, it } from 'vitest';
import { SKID, SkidTrail } from './skids';

const mark = (t: number, strength = 1) => ({ x0: 0, y0: 0, x1: 5, y1: 0, t, strength });

describe('SkidTrail', () => {
  it('overwrites the oldest marks once full, never growing past its capacity', () => {
    const trail = new SkidTrail();
    for (let i = 0; i < SKID.capacity + 10; i++) trail.add(mark(i));
    expect(trail.marks).toHaveLength(SKID.capacity);
    expect(Math.min(...trail.marks.map((m) => m.t))).toBe(10);
    expect(Math.max(...trail.marks.map((m) => m.t))).toBe(SKID.capacity + 9);
  });

  it('fades a mark over its life, scaled by how hard the tyre slid', () => {
    expect(SkidTrail.alpha(mark(0), 0)).toBe(1);
    expect(SkidTrail.alpha(mark(0), SKID.life / 2)).toBeCloseTo(0.5, 9);
    expect(SkidTrail.alpha(mark(0), SKID.life + 1)).toBe(0);
    expect(SkidTrail.alpha(mark(0, 0.4), 0)).toBeCloseTo(0.4, 9);
  });

  it('clears', () => {
    const trail = new SkidTrail();
    trail.add(mark(0));
    trail.clear();
    expect(trail.marks).toHaveLength(0);
    trail.add(mark(1));
    expect(trail.marks).toHaveLength(1);
  });
});
