/** Layout of the parking-lot grid and the popups that hang above it. */

export const CAR = { w: 50, h: 100, pitchX: 110, pitchY: 280, firstFront: 210, firstFrontNarrow: 280 };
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

/** A car's centre and heading `a` in radians: 0 points up the plane, positive is clockwise, so the nose is at (sin a, -cos a). */
export interface Pose {
  x: number;
  y: number;
  a: number;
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

/** How much larger than the screen a game's world is, in each dimension. */
export const WORLD = 1.75;
/** Share of the spots outside the screen that hold a car. */
const SPARSE = 0.5;

export const homeBounds = (g: Ground): Rect => ({ left: 0, top: 0, right: g.w, bottom: g.h });

/** The world of a game: the screen at its centre and room to drive all round it. */
export function worldBounds(g: Ground): Rect {
  const ex = ((WORLD - 1) * g.w) / 2;
  const ey = ((WORLD - 1) * g.h) / 2;
  return { left: -ex, top: -ey, right: g.w + ex, bottom: g.h + ey };
}

/** A fixed pseudo-random 0 to 1 per grid cell, so the same cells stay empty every game. */
const chance = (row: number, col: number) => ((Math.imul(row, 73856093) ^ Math.imul(col, 19349663)) >>> 0) % 1000 / 1000;

let worldFor: Ground | null = null;
let worldCache: Spot[] = [];

/** The grid carried on past the screen's edges to fill the world, thinned out there; the screen's own spots come first and are the very same objects. */
export function worldSpots(g: Ground): Spot[] {
  if (worldFor === g) return worldCache;
  const home = gridSpots(g);
  const { left, top, right, bottom } = worldBounds(g);
  const { pitchX, pitchY, h } = CAR;
  const { x: x0, front: f0 } = home[0]!;
  const rows = home[home.length - 1]!.row + 1;
  const cols = home[home.length - 1]!.col + 1;
  const spots = [...home];
  const margin = CAR.h / 2 + 10;
  for (let row = Math.ceil((top + 10 - f0) / pitchY); f0 + row * pitchY + h <= bottom - 10; row++) {
    for (let col = Math.ceil((left + margin - x0) / pitchX); x0 + col * pitchX <= right - margin; col++) {
      const inside = row >= 0 && row < rows && col >= 0 && col < cols;
      if (!inside && chance(row, col) < SPARSE) spots.push({ x: x0 + col * pitchX, front: f0 + row * pitchY, row, col });
    }
  }
  worldFor = g;
  worldCache = spots;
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

/** The car parked at `spot` after `turns` clockwise quarter turns about its centre. */
export const restPose = (spot: Spot, turns = 0): Pose => ({ x: spot.x, y: spot.front + CAR.h / 2, a: (turns * Math.PI) / 2 });

/** Plane point's offset from a car's centre, as distances `right` of and `ahead` of its heading. */
function local(pose: Pose, px: number, py: number) {
  const dx = px - pose.x;
  const dy = py - pose.y;
  return { right: dx * Math.cos(pose.a) + dy * Math.sin(pose.a), ahead: dx * Math.sin(pose.a) - dy * Math.cos(pose.a) };
}

/** Whether a plane point is on the car's footprint, grown by `pad`. */
export function onCar(pose: Pose, px: number, py: number, pad = 0): boolean {
  const { right, ahead } = local(pose, px, py);
  return Math.abs(right) <= CAR.w / 2 + pad && Math.abs(ahead) <= CAR.h / 2 + pad;
}

/** Roughly how far up the plane, in px, a car's roof appears to sit from the footprint under it, given the tilt. */
const LIFT = 30;

/** Whether a plane point is where a car is seen: on its footprint or on its body standing up from it. */
export const hitsCar = (pose: Pose, px: number, py: number) => onCar(pose, px, py, 2) || onCar(pose, px, py + LIFT, 2);

/** The cone of light in front of a car: where it starts, the centre of its brightest part and, for the mask, the half-extents of that part. */
export function beamOf(pose: Pose) {
  const fx = Math.sin(pose.a);
  const fy = -Math.cos(pose.a);
  const nose = { x: pose.x + (fx * CAR.h) / 2, y: pose.y + (fy * CAR.h) / 2 };
  // Headings are quarter turns, so the beam either runs along the plane's y axis or along its x axis.
  const sideways = Math.abs(fx) > 0.5;
  return {
    nose,
    centre: { x: nose.x + fx * BEAM.h * 0.4, y: nose.y + fy * BEAM.h * 0.4 },
    rx: (sideways ? BEAM.h * 0.5 : BEAM.w * 0.42),
    ry: (sideways ? BEAM.w * 0.42 : BEAM.h * 0.5),
  };
}

/** Whether the pointer (in plane coordinates) is inside the cone of light in front of a car. */
export function inBeam(pose: Pose, mx: number, my: number): boolean {
  const { nose } = beamOf(pose);
  const { right, ahead } = local({ ...pose, x: nose.x, y: nose.y }, mx, my);
  return ahead > 0 && ahead < 190 && Math.abs(right) < 40 + ahead * 0.35;
}

/** Where a car ends up when it swings `deg` degrees clockwise about its pivot, 82% of the way back from its nose. */
export function swungPose(pose: Pose, deg: number): Pose {
  const arm = CAR.h * 0.32;
  const a = pose.a + (deg * Math.PI) / 180;
  const px = pose.x - arm * Math.sin(pose.a);
  const py = pose.y + arm * Math.cos(pose.a);
  return { x: px + arm * Math.sin(a), y: py - arm * Math.cos(a), a };
}

/** Plane y of every lane crossing traffic can use: the strip above the first row and each aisle between rows, within `bounds`. */
export function lanes(g: Ground, spots: readonly Spot[] = gridSpots(g), bounds: Rect = homeBounds(g)): number[] {
  const fronts = [...new Set(spots.map((s) => s.front))].sort((a, b) => a - b);
  const aisle = (CAR.pitchY - CAR.h) / 2;
  const ys = [fronts[0]! - CAR.h * 0.7, ...fronts.map((f) => f + CAR.h + aisle)];
  return ys.filter((y) => y > bounds.top + CAR.w && y < bounds.bottom - CAR.w / 2);
}
