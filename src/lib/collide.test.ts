import { describe, expect, it } from 'vitest';
import { contact, resolve, type Body, type Mass } from './collide';

const PX = 22;
const car: Mass = { invM: 1 / 1300, invI: 1 / (2400 * PX * PX) };
const body = (x: number, y: number, a = 0, vx = 0, vy = 0, r = 0): Body => ({ x, y, a, vx, vy, r });
const momentum = (...bs: Body[]) => bs.reduce((s, b) => [s[0]! + b.vx, s[1]! + b.vy], [0, 0]);

describe('contact', () => {
  it('finds nothing between cars that are apart, side by side or end to end', () => {
    expect(contact(body(0, 0), body(60, 0))).toBeNull();
    expect(contact(body(0, 0), body(0, 120))).toBeNull();
    expect(contact(body(0, 0), body(500, 500))).toBeNull();
  });

  it('measures how far aligned cars overlap, with the normal pointing from the second to the first', () => {
    const side = contact(body(40, 0), body(0, 0))!;
    expect(side.depth).toBeCloseTo(10, 9);
    expect(side.nx).toBeCloseTo(1, 9);
    expect(Math.abs(side.ny)).toBeLessThan(1e-9);
    const end = contact(body(0, -90), body(0, 0))!;
    expect(end.depth).toBeCloseTo(10, 9);
    expect(end.ny).toBeCloseTo(-1, 9);
  });

  it('is symmetric and handles turned cars: a car on its side is 100 wide and 50 tall', () => {
    const a = body(0, 0, Math.PI / 2);
    expect(contact(a, body(60, 0))!.depth).toBeCloseTo(15, 9);
    expect(contact(a, body(0, 80))).toBeNull();
    const ab = contact(body(10, 20, 0.3), body(0, 0, 1.2))!;
    const ba = contact(body(0, 0, 1.2), body(10, 20, 0.3))!;
    expect(ab.depth).toBeCloseTo(ba.depth, 9);
    expect(ab.nx).toBeCloseTo(-ba.nx, 9);
  });

  it('puts the contact point where the cars meet', () => {
    const c = contact(body(40, 0), body(0, 0))!;
    expect(c.x).toBeGreaterThan(14);
    expect(c.x).toBeLessThan(26);
  });
});

describe('resolve', () => {
  it('pushes a car out of a parked one and leaves them touching, not overlapping', () => {
    const player = body(30, 0, 0, -300, 0);
    const wall = { x: 0, y: 0, a: 0 };
    expect(resolve(player, car, wall)).toBe(true);
    expect(contact(player, wall)?.depth ?? 0).toBeLessThan(1e-6);
    expect(player.x).toBeCloseTo(50, 9);
    expect(player.vx).toBeGreaterThan(0);
  });

  it('bounces a fast hit a little and a slow one not at all', () => {
    const fast = body(48, 0, 0, -330, 0);
    resolve(fast, car, { x: 0, y: 0, a: 0 });
    expect(fast.vx).toBeCloseTo(330 * 0.2, 0);
    const slow = body(48, 0, 0, -10, 0);
    resolve(slow, car, { x: 0, y: 0, a: 0 });
    expect(Math.abs(slow.vx)).toBeLessThan(1e-9);
  });

  it('spins a car that hits off centre, losing energy to the hit', () => {
    const player = body(48, 40, 0, -300, 80);
    const energy = (b: Body) => (b.vx ** 2 + b.vy ** 2) / car.invM + (b.r ** 2) / car.invI;
    const before = energy(player);
    resolve(player, car, { x: 0, y: 0, a: 0 });
    expect(Math.abs(player.r)).toBeGreaterThan(0.05);
    expect(energy(player)).toBeLessThan(before);
  });

  it('conserves momentum between two movable cars and never adds energy', () => {
    const a = body(40, 0, 0, -200, 10);
    const b = body(0, 0, 0, 100, 0);
    const lighter: Mass = { invM: 1 / 1100, invI: 1 / (2000 * PX * PX) };
    const energy = () => a.vx ** 2 / car.invM + b.vx ** 2 / lighter.invM + a.vy ** 2 / car.invM + b.vy ** 2 / lighter.invM;
    const before = energy();
    const p0 = [a.vx / car.invM + b.vx / lighter.invM, a.vy / car.invM + b.vy / lighter.invM];
    expect(resolve(a, car, b, lighter)).toBe(true);
    expect(a.vx / car.invM + b.vx / lighter.invM).toBeCloseTo(p0[0]!, 6);
    expect(a.vy / car.invM + b.vy / lighter.invM).toBeCloseTo(p0[1]!, 6);
    expect(energy()).toBeLessThan(before);
    expect(contact(a, b)?.depth ?? 0).toBeLessThan(1e-6);
    expect(momentum(a, b)).toBeDefined();
  });

  it('does nothing to cars that are apart or already separating', () => {
    const a = body(200, 0, 0, 50, 0);
    expect(resolve(a, car, { x: 0, y: 0, a: 0 })).toBe(false);
    const leaving = body(45, 0, 0, 80, 0);
    resolve(leaving, car, { x: 0, y: 0, a: 0 });
    expect(leaving.vx).toBe(80);
  });
});
