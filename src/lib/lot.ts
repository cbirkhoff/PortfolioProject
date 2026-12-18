/** Layout of the parking-lot grid and the popups that hang above it. */

export const CAR = { w: 50, h: 100, pitchX: 110, pitchY: 200, firstFront: 210 };
export const BEAM = { w: 170, h: 220 };

/** Each popup sits `gap` px above its car. The card's `h` is its usual content height; it grows upward if the text wraps longer. */
export const POPUPS = [
  { id: 'maze', row: 1, col: 0, w: 240, h: 268, gap: 12 },
  { id: 'play', row: 1, col: 3, w: 72, h: 72, gap: 40 },
] as const;

export type PopupId = (typeof POPUPS)[number]['id'];

export interface Spot {
  /** Centre of the car. */
  x: number;
  /** Top edge of the car, which is its nose. */
  front: number;
  row: number;
  col: number;
}

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface PopupSpot {
  id: PopupId;
  w: number;
  h: number;
  spot: Spot;
  rect: Rect;
}

let gridKey = '';
let gridCache: Spot[] = [];

export function gridSpots(w: number, h: number): Spot[] {
  const key = `${Math.round(w)}x${Math.round(h)}`;
  if (gridKey === key) return gridCache;
  const { pitchX, pitchY, firstFront } = CAR;
  const cols = Math.max(2, Math.floor(w / pitchX));
  const startX = (w - (cols - 1) * pitchX) / 2;
  const spots: Spot[] = [];
  for (let row = 0, front = firstFront; front < h; row++, front += pitchY) {
    for (let col = 0; col < cols; col++) spots.push({ x: startX + col * pitchX, front, row, col });
  }
  gridKey = key;
  gridCache = spots;
  return spots;
}

export function spotAt(w: number, h: number, row: number, col: number): Spot {
  const spots = gridSpots(w, h);
  const last = spots[spots.length - 1]!;
  const r = Math.min(row, last.row);
  const c = Math.min(col, last.col);
  return spots.find((s) => s.row === r && s.col === c)!;
}

/** The car the play button hangs above, where the game starts and ends. */
export function homeSpot(w: number, h: number): Spot {
  const play = POPUPS.find((p) => p.id === 'play')!;
  return spotAt(w, h, play.row, play.col);
}

const overlap = (a: Rect, b: Rect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/**
 * Popup rectangles, each centred above its car and kept on screen. With `together`
 * (every popup visible at once) the play button slides right of the card to avoid it.
 */
export function popupSpots(w: number, h: number, together = false): PopupSpot[] {
  const popups = POPUPS.map((p): PopupSpot => {
    const spot = spotAt(w, h, p.row, p.col);
    const left = Math.max(16, Math.min(w - p.w - 16, spot.x - p.w / 2));
    const top = spot.front - p.h - p.gap;
    return { id: p.id, w: p.w, h: p.h, spot, rect: { left, top, right: left + p.w, bottom: top + p.h } };
  });
  const [card, play] = popups as [PopupSpot, PopupSpot];
  if (together && overlap(card.rect, play.rect)) {
    const left = Math.min(card.rect.right + 12, w - play.w - 16);
    play.rect = { ...play.rect, left, right: left + play.w };
  }
  return popups;
}

/** Whether the pointer is inside the cone of light in front of a car. */
export function inBeam(spot: Spot, mx: number, my: number): boolean {
  const ahead = spot.front - my;
  return ahead > 0 && ahead < 190 && Math.abs(mx - spot.x) < 40 + ahead * 0.35;
}
