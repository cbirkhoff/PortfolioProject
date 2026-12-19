/** What each visitor has done to the parked cars, kept in localStorage per grid position. */

import { parsePaints, type Paints } from './paint';

export interface Custom {
  /** Clockwise quarter turns. It only grows while the page is open, so a spring never unwinds a full circle; storage keeps it mod 4. */
  turns: number;
  /** Every paint on the car, in the order added; none is silver. */
  paint: Paints;
}

/** By `row:col`. */
export type Customs = Record<string, Custom>;

export type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

interface Cell {
  row: number;
  col: number;
}

export const KEY = 'lot:v1';
const NONE: Custom = { turns: 0, paint: [] };

export const cellKey = ({ row, col }: Cell) => `${row}:${col}`;
export const customOf = (customs: Customs, cell: Cell): Custom => customs[cellKey(cell)] ?? NONE;
export const isCustomised = ({ turns, paint }: Custom) => turns % 4 !== 0 || paint.length > 0;
export const anyCustomised = (customs: Customs, cells: readonly Cell[]) => cells.some((c) => isCustomised(customOf(customs, c)));

/** Private browsing can make even reading `localStorage` throw. */
export function browserStore(): Store | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

function read(store: Store | null): Record<string, { q?: unknown; c?: unknown }> {
  try {
    const raw: unknown = JSON.parse(store?.getItem(KEY) ?? '{}');
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, { q?: unknown; c?: unknown }>) : {};
  } catch {
    return {};
  }
}

/** The saved customisations for the cars of this grid; anything malformed or outside it is ignored. */
export function loadCustoms(cells: readonly Cell[], store: Store | null = browserStore()): Customs {
  const saved = read(store);
  const customs: Customs = {};
  for (const cell of cells) {
    const entry = saved[cellKey(cell)];
    if (!entry || typeof entry !== 'object') continue;
    const turns = Number.isInteger(entry.q) && (entry.q as number) >= 0 && (entry.q as number) < 4 ? (entry.q as number) : 0;
    const paint = parsePaints(entry.c);
    if (isCustomised({ turns, paint })) customs[cellKey(cell)] = { turns, paint };
  }
  return customs;
}

/** `customs` with the saved customisations of any of `cells` it does not yet hold, for when the grid changes size. */
export const withSaved = (customs: Customs, cells: readonly Cell[], store: Store | null = browserStore()): Customs => ({
  ...loadCustoms(cells, store),
  ...customs,
});

/** Writes the customisations of this grid, leaving the entries of other grid sizes as they were. */
export function saveCustoms(customs: Customs, cells: readonly Cell[], store: Store | null = browserStore()) {
  const keep = read(store);
  for (const cell of cells) delete keep[cellKey(cell)];
  for (const cell of cells) {
    const { turns, paint } = customOf(customs, cell);
    if (isCustomised({ turns, paint })) keep[cellKey(cell)] = { q: turns % 4, ...(paint.length > 0 && { c: paint }) };
  }
  try {
    if (Object.keys(keep).length) store?.setItem(KEY, JSON.stringify(keep));
    else store?.removeItem(KEY);
  } catch {
    // Storage full or blocked: the lot just is not remembered.
  }
}

export function clearCustoms(store: Store | null = browserStore()) {
  try {
    store?.removeItem(KEY);
  } catch {
    // As above.
  }
}
