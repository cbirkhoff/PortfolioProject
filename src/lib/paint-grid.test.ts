import { describe, expect, it } from 'vitest';
import { paintCells } from './paint-grid';

const area = ({ x0, x1, z0, z1 }: { x0: number; x1: number; z0: number; z1: number }) => (x1 - x0) * (z1 - z0);

describe('paintCells', () => {
  it('gives one paint the whole car and two a front and a back half', () => {
    expect(paintCells(1)).toEqual([{ x0: 0, x1: 1, z0: 0, z1: 1 }]);
    expect(paintCells(2)).toEqual([
      { x0: 0, x1: 1, z0: 0, z1: 0.5 },
      { x0: 0, x1: 1, z0: 0.5, z1: 1 },
    ]);
  });

  it('puts the odd paint in a full-width front row', () => {
    expect(paintCells(3)).toEqual([
      { x0: 0, x1: 1, z0: 0, z1: 0.5 },
      { x0: 0, x1: 0.5, z0: 0.5, z1: 1 },
      { x0: 0.5, x1: 1, z0: 0.5, z1: 1 },
    ]);
    expect(paintCells(5).map((c) => c.x1 - c.x0)).toEqual([1, 0.5, 0.5, 0.5, 0.5]);
  });

  it('fills even counts as two columns, left then right, row by row', () => {
    expect(paintCells(4).map(({ x0, z0 }) => [x0, z0])).toEqual([[0, 0], [0.5, 0], [0, 0.5], [0.5, 0.5]]);
    expect(paintCells(8)).toHaveLength(8);
    expect(new Set(paintCells(8).map((c) => c.z0)).size).toBe(4);
  });

  it('tiles the body exactly for every count', () => {
    for (let n = 1; n <= 8; n++) {
      const cells = paintCells(n);
      expect(cells).toHaveLength(n);
      expect(cells.reduce((sum, c) => sum + area(c), 0)).toBeCloseTo(1);
    }
  });
});
