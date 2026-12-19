/** The car paints on offer: `hex` is the 3D paint colour, and the 2D gradients are toned from it. */

export const PAINTS = [
  { id: 'silver', name: 'Silver', hex: '#70757b' },
  { id: 'black', name: 'Black', hex: '#2c2e31' },
  { id: 'white', name: 'White', hex: '#cfd2d4' },
  { id: 'red', name: 'Red', hex: '#a53a3c' },
  { id: 'blue', name: 'Blue', hex: '#3b6797' },
  { id: 'green', name: 'Green', hex: '#47805e' },
  { id: 'yellow', name: 'Yellow', hex: '#d2ab2e' },
  { id: 'orange', name: 'Orange', hex: '#d27434' },
] as const;

export type PaintId = (typeof PAINTS)[number]['id'];
export const DEFAULT_PAINT: PaintId = 'silver';

export const isPaintId = (v: unknown): v is PaintId => PAINTS.some((p) => p.id === v);
export const paintOf = (id: PaintId | null) => PAINTS.find((p) => p.id === id) ?? PAINTS[0];

/** `hex` with every channel scaled by `k`, clamped. */
export function tone(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (shift: number) => Math.min(255, Math.round(((n >> shift) & 255) * k));
  return `#${((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, '0')}`;
}
