import { describe, expect, it } from 'vitest';
import { anyCustomised, clearCustoms, customOf, KEY, loadCustoms, saveCustoms, withSaved, type Store } from './custom';

const cells = [0, 1].flatMap((row) => [0, 1, 2].map((col) => ({ row, col })));

function memory(initial?: string): Store & { data: Map<string, string> } {
  const data = new Map<string, string>(initial === undefined ? [] : [[KEY, initial]]);
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => void data.set(k, v),
    removeItem: (k) => void data.delete(k),
  };
}

const throwing: Store = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('full');
  },
  removeItem: () => {
    throw new Error('blocked');
  },
};

describe('custom lot storage', () => {
  it('round-trips turns and paint by grid position, keeping turns mod 4', () => {
    const store = memory();
    saveCustoms({ '0:1': { turns: 5, paint: ['red'] }, '1:2': { turns: 0, paint: ['blue'] } }, cells, store);
    expect(JSON.parse(store.data.get(KEY)!)).toEqual({ '0:1': { q: 1, c: ['red'] }, '1:2': { q: 0, c: ['blue'] } });
    expect(loadCustoms(cells, store)).toEqual({ '0:1': { turns: 1, paint: ['red'] }, '1:2': { turns: 0, paint: ['blue'] } });
  });

  it('keeps several paints in order, and reads the single paint of older saves as a list', () => {
    const store = memory();
    saveCustoms({ '0:0': { turns: 0, paint: ['blue', 'red', 'silver'] } }, cells, store);
    expect(JSON.parse(store.data.get(KEY)!)).toEqual({ '0:0': { q: 0, c: ['blue', 'red', 'silver'] } });
    expect(loadCustoms(cells, store)['0:0']!.paint).toEqual(['blue', 'red', 'silver']);
    expect(loadCustoms(cells, memory(JSON.stringify({ '0:0': { q: 1, c: 'green' } })))).toEqual({ '0:0': { turns: 1, paint: ['green'] } });
  });

  it('drops unknown and repeated paints from a saved list and caps it at eight', () => {
    const all = ['silver', 'black', 'white', 'red', 'blue', 'green', 'yellow', 'orange'];
    const store = memory(JSON.stringify({ '0:0': { q: 0, c: ['red', 'plaid', 'red', 7, 'blue'] }, '0:1': { q: 0, c: [...all, ...all, 'red'] } }));
    const loaded = loadCustoms(cells, store);
    expect(loaded['0:0']!.paint).toEqual(['red', 'blue']);
    expect(loaded['0:1']!.paint).toEqual(all);
  });

  it('does not store cars that are back to their defaults, and removes the key when nothing is left', () => {
    const store = memory();
    saveCustoms({ '0:0': { turns: 4, paint: [] } }, cells, store);
    expect(store.data.has(KEY)).toBe(false);
  });

  it('ignores entries outside the grid, malformed entries and unknown paints', () => {
    const store = memory(JSON.stringify({ '0:0': { q: 2 }, '9:9': { q: 1 }, '0:1': { q: 7, c: 'plaid' }, '1:1': 'x', '1:0': { q: 1.5 }, nope: {} }));
    expect(loadCustoms(cells, store)).toEqual({ '0:0': { turns: 2, paint: [] } });
  });

  it('keeps entries for other grid sizes when saving', () => {
    const store = memory(JSON.stringify({ '9:9': { q: 1 } }));
    saveCustoms({ '0:0': { turns: 1, paint: [] } }, cells, store);
    expect(JSON.parse(store.data.get(KEY)!)).toEqual({ '9:9': { q: 1 }, '0:0': { q: 1 } });
  });

  it('picks up what was stored for the cars a grown grid adds, keeping what the page already holds', () => {
    const store = memory(JSON.stringify({ '0:0': { q: 2 }, '9:9': { q: 1, c: 'red' } }));
    const grown = [...cells, { row: 9, col: 9 }];
    const customs = withSaved({ '0:0': { turns: 5, paint: [] } }, grown, store);
    expect(customs).toEqual({ '0:0': { turns: 5, paint: [] }, '9:9': { turns: 1, paint: ['red'] } });
    saveCustoms(customs, grown, store);
    expect(JSON.parse(store.data.get(KEY)!)).toEqual({ '0:0': { q: 1 }, '9:9': { q: 1, c: ['red'] } });
  });

  it('survives corrupt JSON and storage that throws', () => {
    expect(loadCustoms(cells, memory('{not json'))).toEqual({});
    expect(loadCustoms(cells, memory('[1,2]'))).toEqual({});
    expect(loadCustoms(cells, throwing)).toEqual({});
    expect(loadCustoms(cells, null)).toEqual({});
    expect(() => saveCustoms({ '0:0': { turns: 1, paint: [] } }, cells, throwing)).not.toThrow();
    expect(() => clearCustoms(throwing)).not.toThrow();
  });

  it('clears everything', () => {
    const store = memory(JSON.stringify({ '0:0': { q: 1 } }));
    clearCustoms(store);
    expect(loadCustoms(cells, store)).toEqual({});
  });

  it('tells whether any car of the grid is customised', () => {
    expect(anyCustomised({}, cells)).toBe(false);
    expect(anyCustomised({ '0:0': { turns: 4, paint: [] } }, cells)).toBe(false);
    expect(anyCustomised({ '1:1': { turns: 1, paint: [] } }, cells)).toBe(true);
    expect(anyCustomised({ '9:9': { turns: 1, paint: ['red'] } }, cells)).toBe(false);
    expect(customOf({}, cells[0]!)).toEqual({ turns: 0, paint: [] });
  });
});
