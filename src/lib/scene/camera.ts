/**
 * A three.js camera that reproduces the CSS projection of the lot exactly (`ground()` in lot.ts), so the canvas and the
 * DOM layers line up pixel for pixel. World units are CSS px and the world origin is the plane's bottom-centre, the
 * transform origin. A "lot space" group is tipped by `lotTilt` so that plane point (x, y) sits at lot-space
 * (x - w/2, 0, y - h), with +y the plane's normal.
 */

import { PerspectiveCamera } from 'three';
import { ground, type Ground } from '../lot';

/** Rotation about x that carries lot space onto the tipped plane. */
export const lotTilt = (g: Ground) => Math.PI / 2 - (g.deg * Math.PI) / 180;

/** Plane position to lot-space x and z. */
export const toLot = (g: Ground, x: number, y: number) => ({ x: x - g.w / 2, z: y - g.h });

/**
 * The principal point is the viewport's bottom-centre, so the camera renders a virtual view twice as tall, centred
 * there, of which only the top half is shown.
 */
export function fitCamera(camera: PerspectiveCamera, w: number, vh: number): Ground {
  const g = ground(w, vh);
  camera.fov = (2 * Math.atan(vh / g.persp) * 180) / Math.PI;
  camera.aspect = w / (2 * vh);
  camera.near = g.persp * 0.25;
  camera.far = g.persp * 4;
  camera.position.set(0, 0, g.persp);
  camera.setViewOffset(w, 2 * vh, 0, 0, w, vh);
  camera.updateMatrixWorld();
  return g;
}
