import { describe, expect, it } from 'vitest';
import { arrowTarget } from './PaintPopover';

// Eight swatches in two rows of four, then Reset (index 8).
describe('arrowTarget', () => {
  it('moves along the swatches and wraps', () => {
    expect(arrowTarget(0, 'ArrowRight')).toBe(1);
    expect(arrowTarget(8, 'ArrowRight')).toBe(0);
    expect(arrowTarget(0, 'ArrowLeft')).toBe(8);
  });

  it('moves between rows and down to Reset', () => {
    expect(arrowTarget(1, 'ArrowDown')).toBe(5);
    expect(arrowTarget(5, 'ArrowDown')).toBe(8);
    expect(arrowTarget(8, 'ArrowUp')).toBe(4);
    expect(arrowTarget(5, 'ArrowUp')).toBe(1);
    expect(arrowTarget(1, 'ArrowUp')).toBe(1);
  });

  it('jumps to the ends and ignores other keys', () => {
    expect(arrowTarget(3, 'Home')).toBe(0);
    expect(arrowTarget(3, 'End')).toBe(8);
    expect(arrowTarget(3, 'a')).toBe(3);
  });
});
