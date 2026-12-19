import { describe, expect, it } from 'vitest';
import { beamOf, CAR, ground, gridSpots, hitsCar, homeSpot, inBeam, lanes, onCar, restPose, swungPose, WORLD, worldBounds, worldSpots } from './lot';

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

const Q = Math.PI / 2;

describe('swungPose', () => {
  it('stays at the car centre when not swung', () => {
    expect(swungPose({ x: 300, y: 450, a: 0 }, 0)).toEqual({ x: 300, y: 450, a: 0 });
  });

  it('keeps the pivot, 82% back from the nose, fixed', () => {
    const p = swungPose({ x: 300, y: 450, a: 0 }, 30);
    const pivot = { x: p.x - 32 * Math.sin(p.a), y: p.y + 32 * Math.cos(p.a) };
    expect(pivot.x).toBeCloseTo(300, 9);
    expect(pivot.y).toBeCloseTo(482, 9);
  });

  it('swings about the pivot of a turned car, relative to its heading', () => {
    const turned = { x: 300, y: 450, a: Q };
    const p = swungPose(turned, 30);
    expect(p.a).toBeCloseTo(Q + (30 * Math.PI) / 180, 9);
    // A car facing right has its pivot 32px to its left.
    const pivot = { x: p.x - 32 * Math.sin(p.a), y: p.y + 32 * Math.cos(p.a) };
    expect(pivot.x).toBeCloseTo(268, 9);
    expect(pivot.y).toBeCloseTo(450, 9);
  });
});

describe('footprint', () => {
  const spot = gridSpots(ground(1440, 900))[0]!;

  it('rests on the spot, turned about its centre', () => {
    expect(restPose(spot)).toEqual({ x: spot.x, y: spot.front + CAR.h / 2, a: 0 });
    expect(restPose(spot, 1).a).toBeCloseTo(Q, 9);
  });

  it('hit-tests the turned rectangle, not the parked one', () => {
    const { x, y } = restPose(spot);
    const probe = (turns: number, dx: number, dy: number) => onCar(restPose(spot, turns), x + dx, y + dy);
    expect(probe(0, 0, 45)).toBe(true);
    expect(probe(0, 40, 0)).toBe(false);
    expect(probe(1, 45, 0)).toBe(true);
    expect(probe(1, 0, 45)).toBe(false);
    expect(probe(2, 0, -45)).toBe(true);
    expect(probe(3, -45, 0)).toBe(true);
    expect(onCar(restPose(spot, 1), x, y + 30, 6)).toBe(true);
  });

  it('also counts the body that stands up from the footprint, which is seen further up the plane', () => {
    const pose = restPose(spot, 1);
    expect(onCar(pose, pose.x, pose.y - 28)).toBe(false);
    expect(hitsCar(pose, pose.x, pose.y - 28)).toBe(true);
    expect(hitsCar(pose, pose.x, pose.y - 90)).toBe(false);
    expect(hitsCar(pose, pose.x, pose.y + 40)).toBe(false);
  });
});

describe('beam', () => {
  const spot = gridSpots(ground(1440, 900))[3]!;

  it('lights the cone ahead of an unturned car as before', () => {
    const pose = restPose(spot);
    expect(inBeam(pose, spot.x, spot.front - 60)).toBe(true);
    expect(inBeam(pose, spot.x + 45, spot.front - 20)).toBe(true);
    expect(inBeam(pose, spot.x + 45, spot.front - 200)).toBe(false);
    expect(inBeam(pose, spot.x, spot.front + 30)).toBe(false);
  });

  it('follows the heading: turned cars light the side they face', () => {
    const { x, y } = restPose(spot);
    const probe = (turns: number, dx: number, dy: number) => inBeam(restPose(spot, turns), x + dx, y + dy);
    // Facing right, the nose is 50px to the right of the centre.
    expect(probe(1, 50 + 80, 0)).toBe(true);
    expect(probe(1, 0, -130)).toBe(false);
    expect(probe(1, -80, 0)).toBe(false);
    expect(probe(2, 0, 50 + 80)).toBe(true);
    expect(probe(2, 0, -130)).toBe(false);
    expect(probe(3, -50 - 80, 0)).toBe(true);
    expect(probe(3, 50 + 80, 0)).toBe(false);
  });

  it('puts the mask where the beam is, with its radii swapped when it runs sideways', () => {
    const { x, y } = restPose(spot);
    const up = beamOf(restPose(spot));
    expect(up.nose).toEqual({ x, y: y - 50 });
    expect(up.centre.y).toBeLessThan(up.nose.y);
    expect(up.ry).toBeGreaterThan(up.rx);
    const right = beamOf(restPose(spot, 1));
    expect(right.nose.x).toBeCloseTo(x + 50, 9);
    expect(right.centre.x).toBeGreaterThan(right.nose.x);
    expect(right.rx).toBeCloseTo(up.ry, 9);
    expect(right.ry).toBeCloseTo(up.rx, 9);
  });
});

describe('lanes', () => {
  it.each(viewports)('runs between the rows without touching a car at %ix%i', (w, h) => {
    const g = ground(w, h);
    const ys = lanes(g);
    expect(ys.length).toBeGreaterThan(2);
    for (const y of ys) {
      for (const s of gridSpots(g)) {
        // A traffic car is 50px across when driving along a lane.
        expect(Math.abs(y - (s.front + CAR.h / 2))).toBeGreaterThanOrEqual(CAR.h / 2 + CAR.w / 2);
      }
    }
  });
});

describe('the world of a game', () => {
  const g = ground(1440, 900);
  const world = worldBounds(g);

  it('is 1.75 times the screen each way, centred on it', () => {
    expect((world.right - world.left) / g.w).toBeCloseTo(WORLD, 9);
    expect((world.bottom - world.top) / g.h).toBeCloseTo(WORLD, 9);
    expect(-world.left).toBeCloseTo(world.right - g.w, 9);
    expect(-world.top).toBeCloseTo(world.bottom - g.h, 9);
  });

  it('starts with the screen\'s own spots, the very same ones, and adds more on the same grid', () => {
    const spots = worldSpots(g);
    const home = gridSpots(g);
    expect(spots.slice(0, home.length).every((s, i) => s === home[i])).toBe(true);
    expect(spots.length).toBeGreaterThan(home.length * 1.5);
    for (const s of spots.slice(home.length)) {
      expect((s.x - home[0]!.x) % CAR.pitchX).toBeCloseTo(0, 6);
      expect((s.front - home[0]!.front) % CAR.pitchY).toBeCloseTo(0, 6);
      expect(s.x).toBeGreaterThan(world.left);
      expect(s.x).toBeLessThan(world.right);
      expect(s.front).toBeGreaterThan(world.top);
      expect(s.front + CAR.h).toBeLessThan(world.bottom);
    }
    expect(new Set(spots.map((s) => `${s.row}:${s.col}`)).size).toBe(spots.length);
  });

  it('is sparser beyond the screen than on it, and the same every time', () => {
    const extra = worldSpots(g).length - gridSpots(g).length;
    const cells = (world.right - world.left) / CAR.pitchX * ((world.bottom - world.top) / CAR.pitchY) - gridSpots(g).length;
    expect(extra / cells).toBeLessThan(0.7);
    expect(worldSpots(ground(1440, 900))).toEqual(worldSpots(g));
  });

  it('has lanes between its rows that never touch a car', () => {
    const ys = lanes(g, worldSpots(g), world);
    expect(ys.length).toBeGreaterThan(lanes(g).length);
    for (const y of ys) {
      for (const s of worldSpots(g)) expect(Math.abs(y - (s.front + CAR.h / 2))).toBeGreaterThanOrEqual(CAR.h / 2 + CAR.w / 2);
    }
  });
});
