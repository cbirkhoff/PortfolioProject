/** Tyre marks on the ground: a fixed-size ring of short segments, oldest overwritten first. No DOM. */

export interface Mark {
  /** Plane px, from where the tyre was to where it is. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Simulation time it was laid, in seconds. */
  t: number;
  /** How hard the tyre was sliding, 0 to 1. */
  strength: number;
}

export const SKID = { capacity: 1400, life: 5, minLength: 6 };

export class SkidTrail {
  readonly marks: Mark[] = [];
  private next = 0;

  add(mark: Mark) {
    if (this.marks.length < SKID.capacity) this.marks.push(mark);
    else this.marks[this.next] = mark;
    this.next = (this.next + 1) % SKID.capacity;
  }

  /** 1 for a mark just laid, fading to 0 as it reaches the end of its life. */
  static alpha(mark: Mark, now: number): number {
    return Math.max(0, 1 - (now - mark.t) / SKID.life) * mark.strength;
  }

  clear() {
    this.marks.length = 0;
    this.next = 0;
  }
}
