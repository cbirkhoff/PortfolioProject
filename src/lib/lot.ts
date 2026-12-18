/** Layout of the parking-lot grid and the popups that hang above it. */

export const CAR = { w: 50, h: 100, pitchX: 110, pitchY: 200, firstFront: 210, firstFrontNarrow: 280 };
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

/**
 * The lot is a flat plane tipped back in perspective: `perspective(P) rotateX(deg)` about its bottom edge,
 * P being `depth` viewport heights. Its box is as wide as the viewport and tall enough that the far edge
 * lands exactly on the top of the screen.
 */
const TILT = { deg: 36, depth: 2.1 };

export interface Ground {
  /** Size of the plane's box, in plane px. */
  w: number;
  h: number;
  /** Where the box starts, relative to the viewport. */
  top: number;
  persp: number;
  deg: number;
  /** Plane point to screen position, with `s` the scale at that depth. */
  toScreen(x: number, y: number): { x: number; y: number; s: number };
  toPlane(sx: number, sy: number): { x: number; y: number };
}

let groundCache: Ground | null = null;

export function ground(vw: number, vh: number): Ground {
  vw = Math.round(vw);
  vh = Math.round(vh);
  if (groundCache && groundCache.w === vw && groundCache.top === vh - groundCache.h) return groundCache;
  const { deg, depth } = TILT;
  const sin = Math.sin((deg * Math.PI) / 180);
  const cos = Math.cos((deg * Math.PI) / 180);
  const persp = depth * vh;
  const h = (vh * persp) / (persp * cos - vh * sin);
  groundCache = {
    w: vw,
    h,
    top: vh - h,
    persp,
    deg,
    toScreen(x, y) {
      const Y = y - h;
      const s = persp / (persp - Y * sin);
      return { x: vw / 2 + (x - vw / 2) * s, y: vh + Y * cos * s, s };
    },
    toPlane(sx, sy) {
      const v = sy - vh;
      const Y = (v * persp) / (persp * cos + v * sin);
      const s = persp / (persp - Y * sin);
      return { x: vw / 2 + (sx - vw / 2) / s, y: h + Y };
    },
  };
  return groundCache;
}

let gridFor: Ground | null = null;
let gridCache: Spot[] = [];

/** Spots in plane coordinates; row 0's nose is at screen y `CAR.firstFront`, and the far rows look compressed. */
/** Phone-width layout: row 0 sits lower and Hello further back, clear of the card. */
export const isNarrow = (w: number) => w <= 520;

export function gridSpots(g: Ground): Spot[] {
  if (gridFor === g) return gridCache;
  const { pitchX, pitchY } = CAR;
  // On a phone the card above row 1 would otherwise cover Hello.
  const firstFront = isNarrow(g.w) ? CAR.firstFrontNarrow : CAR.firstFront;
  const cols = Math.max(2, Math.floor(g.w / pitchX));
  const startX = (g.w - (cols - 1) * pitchX) / 2;
  const spots: Spot[] = [];
  for (let row = 0, front = g.toPlane(g.w / 2, firstFront).y; front < g.h; row++, front += pitchY) {
    for (let col = 0; col < cols; col++) spots.push({ x: startX + col * pitchX, front, row, col });
  }
  gridFor = g;
  gridCache = spots;
  return spots;
}

export function spotAt(g: Ground, row: number, col: number): Spot {
  const spots = gridSpots(g);
  const last = spots[spots.length - 1]!;
  const r = Math.min(row, last.row);
  const c = Math.min(col, last.col);
  return spots.find((s) => s.row === r && s.col === c)!;
}

/** The car the play button hangs above, where the game starts and ends. */
export function homeSpot(g: Ground): Spot {
  const play = POPUPS.find((p) => p.id === 'play')!;
  return spotAt(g, play.row, play.col);
}

const overlap = (a: Rect, b: Rect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/**
 * Popup rectangles in screen space (they stay flat), each centred above its car's projected nose and kept on screen. With `together`
 * (every popup visible at once) the play button slides right of the card to avoid it.
 */
export function popupSpots(g: Ground, together = false): PopupSpot[] {
  const popups = POPUPS.map((p): PopupSpot => {
    const spot = spotAt(g, p.row, p.col);
    const nose = g.toScreen(spot.x, spot.front);
    const left = Math.max(16, Math.min(g.w - p.w - 16, nose.x - p.w / 2));
    const top = nose.y - p.gap - p.h;
    return { id: p.id, w: p.w, h: p.h, spot, rect: { left, top, right: left + p.w, bottom: top + p.h } };
  });
  const [card, play] = popups as [PopupSpot, PopupSpot];
  if (together && overlap(card.rect, play.rect)) {
    const left = Math.min(card.rect.right + 12, g.w - play.w - 16);
    play.rect = { ...play.rect, left, right: left + play.w };
  }
  return popups;
}

/** Whether the pointer (in plane coordinates) is inside the cone of light in front of a car. */
export function inBeam(spot: Spot, mx: number, my: number): boolean {
  const ahead = spot.front - my;
  return ahead > 0 && ahead < 190 && Math.abs(mx - spot.x) < 40 + ahead * 0.35;
}

/** Where a car's centre ends up when it swings `deg` degrees clockwise about its pivot, 82% of the way back from its nose. */
export function swungPose(x: number, front: number, deg: number): { x: number; y: number; a: number } {
  const a = (deg * Math.PI) / 180;
  const arm = CAR.h * 0.32;
  return { x: x + arm * Math.sin(a), y: front + CAR.h * 0.82 - arm * Math.cos(a), a };
}
