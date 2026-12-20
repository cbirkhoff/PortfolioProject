import { describe, expect, it } from 'vitest';
import { followTarget, newCamera, RETURN, stepCamera } from './follow';
import { ground, worldBounds } from './lot';

const g = ground(1440, 900);
const world = worldBounds(g);
const home = { x: 500, y: 900, a: 0 };
const at = (x: number, y: number, vx = 0, vy = 0) => ({ x, y, a: 0, vx, vy, r: 0 });

describe('follow camera', () => {
  it('starts exactly on the home view, which is where it wants to be while the player is still at home', () => {
    expect(followTarget(g, at(home.x, home.y), home)).toEqual({ x: 0, y: 0 });
    expect(newCamera()).toEqual({ x: { x: 0, v: 0 }, y: { x: 0, v: 0 } });
  });

  it('follows the player and looks ahead along the way it is going', () => {
    expect(followTarget(g, at(home.x + 100, home.y - 80), home)).toEqual({ x: 100, y: -80 });
    expect(followTarget(g, at(home.x, home.y, 200, 0), home).x).toBeGreaterThan(50);
    expect(followTarget(g, at(home.x, home.y, -200, 0), home).x).toBeLessThan(-50);
    expect(followTarget(g, at(home.x, home.y, 5000, 0), home).x).toBeLessThanOrEqual(300);
  });

  it('never shows beyond the world, however far the player is', () => {
    const far = followTarget(g, at(1e5, -1e5, 900, -900), home);
    expect(far.x).toBe(world.right - g.w);
    expect(far.y).toBe(world.top);
    const other = followTarget(g, at(-1e5, 1e5), home);
    expect(other).toEqual({ x: world.left, y: world.bottom - g.h });
  });

  it('eases toward its target without overshooting, and stays within the world', () => {
    const cam = newCamera();
    const to = { x: world.right - g.w, y: 300 };
    let last = 0;
    for (let i = 0; i < 60 * 8; i++) {
      stepCamera(cam, to, g, 1 / 60, false);
      expect(cam.x.x).toBeLessThanOrEqual(to.x + 1e-9);
      expect(cam.x.x).toBeGreaterThanOrEqual(last - 1e-9);
      expect(cam.x.x).toBeLessThanOrEqual(world.right - g.w);
      last = cam.x.x;
    }
    expect(cam.x.x).toBeCloseTo(to.x, 1);
    expect(cam.y.x).toBeCloseTo(300, 1);
  });

  it('is clamped even if a spring would carry it past the edge', () => {
    const cam = newCamera();
    cam.x.x = world.right - g.w - 10;
    cam.x.v = 4000;
    stepCamera(cam, { x: world.right - g.w, y: 0 }, g, 0.1, false);
    expect(cam.x.x).toBeLessThanOrEqual(world.right - g.w);
  });

  it('comes home faster than it follows, and snaps under reduced motion', () => {
    const slow = newCamera();
    const fast = newCamera();
    slow.x.x = fast.x.x = 400;
    for (let i = 0; i < 30; i++) {
      stepCamera(slow, { x: 0, y: 0 }, g, 1 / 60, false);
      stepCamera(fast, { x: 0, y: 0 }, g, 1 / 60, false, RETURN);
    }
    expect(fast.x.x).toBeLessThan(slow.x.x);
    stepCamera(slow, { x: 123, y: -45 }, g, 1 / 60, true);
    expect(slow).toEqual({ x: { x: 123, v: 0 }, y: { x: -45, v: 0 } });
  });
});
