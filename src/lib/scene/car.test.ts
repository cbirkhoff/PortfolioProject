import { Box3 } from 'three';
import { describe, expect, it } from 'vitest';
import { createCarParts, disposeCarParts, PARTS } from './car';

describe('createCarParts', () => {
  const parts = createCarParts();
  const box = (name: (typeof PARTS)[number]) => {
    parts[name].geometry.computeBoundingBox();
    return parts[name].geometry.boundingBox as Box3;
  };
  const whole = new Box3();
  for (const name of PARTS) whole.union(box(name));

  it('fills the 50 x 100 px footprint at a believable height, resting on the ground', () => {
    expect(whole.max.x - whole.min.x).toBeGreaterThan(48);
    expect(whole.max.x - whole.min.x).toBeLessThan(52);
    expect(whole.max.z - whole.min.z).toBeGreaterThan(98);
    expect(whole.max.z - whole.min.z).toBeLessThan(102);
    expect(whole.max.y).toBeGreaterThan(36);
    expect(whole.max.y).toBeLessThan(41);
    expect(whole.min.y).toBeGreaterThanOrEqual(0);
  });

  it('is symmetrical and has its nose toward -z: headlamps in front, taillights behind', () => {
    expect(whole.min.x).toBeCloseTo(-whole.max.x, 1);
    expect(box('lamp').max.z).toBeLessThan(0);
    expect(box('tail').min.z).toBeGreaterThan(0);
  });

  it('has every part, with normals for lighting', () => {
    for (const name of PARTS) {
      expect(parts[name].geometry.getAttribute('position').count).toBeGreaterThan(0);
      expect(parts[name].geometry.getAttribute('normal')).toBeDefined();
    }
    disposeCarParts(parts);
  });
});
