/** A damped spring for the swing; `omega` is its natural frequency in rad/s and `zeta` the damping ratio (below 1 overshoots). */

export interface Spring {
  x: number;
  v: number;
}

export interface SpringTune {
  omega: number;
  zeta: number;
}

const STEP = 1 / 120;
const REST = 0.02;

/** Moves `s` toward `target` over `dt` seconds; true once it has come to rest on it. */
export function stepSpring(s: Spring, target: number, dt: number, { omega, zeta }: SpringTune): boolean {
  for (let left = dt; left > 0; left -= STEP) {
    const h = Math.min(STEP, left);
    s.v += (omega * omega * (target - s.x) - 2 * zeta * omega * s.v) * h;
    s.x += s.v * h;
  }
  if (Math.abs(target - s.x) < REST && Math.abs(s.v) < REST) {
    s.x = target;
    s.v = 0;
    return true;
  }
  return false;
}
