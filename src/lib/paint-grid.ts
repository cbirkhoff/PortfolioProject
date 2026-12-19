/** How the paints of a car split its body, top-down: two columns across, rows along, the nose at the top. */

/** A cell as fractions of the body: `x` across from its left, `z` along from its nose. */
export interface PaintCell {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/** Cells per row, front first. Two paints are two full-width rows; an odd count puts its odd one in a full-width front row. */
const rowSizes = (n: number): number[] => {
  if (n === 2) return [1, 1];
  return [...(n % 2 ? [1] : []), ...Array<number>(Math.floor(n / 2)).fill(2)];
};

/** The cells for `n` paints, in the order the paints fill them: row by row from the front, left then right. */
export function paintCells(n: number): PaintCell[] {
  const sizes = rowSizes(n);
  return sizes.flatMap((size, row) =>
    Array.from({ length: size }, (_, col) => ({
      x0: col / size,
      x1: (col + 1) / size,
      z0: row / sizes.length,
      z1: (row + 1) / sizes.length,
    })),
  );
}
