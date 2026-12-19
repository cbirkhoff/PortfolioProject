/** What each parked car is doing, from the pointer and the game state: the one view model both renderers draw. */

import { CAR, gridSpots, homeSpot, inBeam, type Ground, type Spot } from './lot';

/** Seconds the grid takes to fade out, and the most its stagger adds; the fade back in and the player's fade-out are quicker. */
export const FADE = { out: 1.6, back: 0.6, stagger: 0.6 };
/** Cars within this many plane px of the cursor swing aside, up to `deg` degrees; the side eases through zero across the car's middle half-width. */
export const SWING = { reach: 90, deg: 38 };

const smoothstep = (t: number) => t * t * (3 - 2 * t);

export interface ParkedCar {
  x: number;
  front: number;
  /** Degrees to swing, clockwise on screen. */
  rot: number;
  lit: boolean;
  /** Seconds after a game starts or ends before this car starts fading. */
  delay: number;
  /** The car the player takes over. */
  home: boolean;
}

export interface ParkedInput {
  /** Pointer in plane coordinates. */
  px: number;
  py: number;
  /** Spots whose popup is showing, which keeps their lights on. */
  lit: ReadonlySet<Spot>;
  /** A game is running or just ending: the cars are leaving or coming back, so none swing or light up. */
  scene: boolean;
  touch: boolean;
  reduced: boolean;
}

export function parkedCars(g: Ground, { px, py, lit, scene, touch, reduced }: ParkedInput): ParkedCar[] {
  const spots = gridSpots(g);
  const home = homeSpot(g);
  const reach = Math.max(...spots.map((s) => Math.hypot(s.x - home.x, s.front - home.front)));

  return spots.map((spot) => {
    const { x, front } = spot;
    const isLit = !scene && (lit.has(spot) || inBeam(spot, px, py));
    let rot = 0;
    const d = Math.hypot(px - x, py - (front + CAR.h / 2));
    if (!scene && !touch && !reduced && !isLit && d < SWING.reach) {
      rot = -Math.max(-1, Math.min(1, (px - x) / (CAR.w / 2))) * SWING.deg * smoothstep(Math.min(1, 1.15 - d / SWING.reach));
    }
    const isHome = spot === home;
    const delay = isHome ? 0 : (Math.hypot(x - home.x, front - home.front) / reach) * FADE.stagger;
    return { x, front, rot, lit: isLit, delay, home: isHome };
  });
}
