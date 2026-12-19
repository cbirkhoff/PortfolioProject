import { describe, expect, it } from 'vitest';
import { CAR, ground, gridSpots, homeSpot, swungPose } from './lot';

const viewports = [
  [1440, 900],
  [1920, 1080],
  [1024, 768],
  [390, 844],
] as const;

describe('ground', () => {
  it.each(viewports)('projects the far edge to the top of a %ix%i screen', (w, h) => {
    const g = ground(w, h);
    expect(g.toScreen(w / 2, 0).y).toBeCloseTo(0, 6);
    expect(g.toScreen(w / 2, g.h).y).toBeCloseTo(h, 6);
  });

  it.each(viewports)('round-trips toScreen and toPlane at %ix%i', (w, h) => {
    const g = ground(w, h);
    for (const [x, y] of [[0, 0], [w / 2, g.h / 2], [w, g.h], [w * 0.3, g.h * 0.8]] as const) {
      const s = g.toScreen(x, y);
      const p = g.toPlane(s.x, s.y);
      expect(p.x).toBeCloseTo(x, 6);
      expect(p.y).toBeCloseTo(y, 6);
    }
  });
});

describe('grid', () => {
  it('puts row 0 nose where the layout asks and keeps spots on the plane', () => {
    const g = ground(1440, 900);
    const spots = gridSpots(g);
    expect(g.toScreen(g.w / 2, spots[0]!.front).y).toBeCloseTo(210, 6);
    expect(spots.every((s) => s.x >= 0 && s.x <= g.w && s.front < g.h)).toBe(true);
    expect(spots).toContain(homeSpot(g));
  });
});

describe('swungPose', () => {
  it('stays at the car centre when not swung', () => {
    expect(swungPose(300, 400, 0)).toEqual({ x: 300, y: 400 + CAR.h / 2, a: 0 });
  });

  it('keeps the pivot, 82% back from the nose, fixed', () => {
    const p = swungPose(300, 400, 30);
    const pivot = { x: p.x - 32 * Math.sin(p.a), y: p.y + 32 * Math.cos(p.a) };
    expect(pivot.x).toBeCloseTo(300, 9);
    expect(pivot.y).toBeCloseTo(482, 9);
  });
});
