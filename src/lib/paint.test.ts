import { describe, expect, it } from 'vitest';
import { MAX_PAINTS, parsePaints, togglePaint } from './paint';

describe('togglePaint', () => {
  it('adds a paint after the others and removes one already there', () => {
    expect(togglePaint([], 'red')).toEqual(['red']);
    expect(togglePaint(['red'], 'blue')).toEqual(['red', 'blue']);
    expect(togglePaint(['red', 'blue', 'green'], 'blue')).toEqual(['red', 'green']);
  });

  it('stops at the cap but still lets a paint be removed', () => {
    const full = parsePaints(['silver', 'black', 'white', 'red', 'blue', 'green', 'yellow', 'orange']);
    expect(full).toHaveLength(MAX_PAINTS);
    expect(togglePaint(full, 'red')).toHaveLength(MAX_PAINTS - 1);
  });
});

describe('parsePaints', () => {
  it('accepts a list or a single id and rejects anything else', () => {
    expect(parsePaints('red')).toEqual(['red']);
    expect(parsePaints(['red', 'red', 'nope'])).toEqual(['red']);
    expect(parsePaints(undefined)).toEqual([]);
    expect(parsePaints(5)).toEqual([]);
  });
});
