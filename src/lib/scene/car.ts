/**
 * A procedural car, built once: a 50 x 100 px footprint and about 39 px tall, nose toward -z, resting on y = 0.
 * Parts are merged per material so a whole fleet draws in a handful of instanced calls.
 */

import {
  BufferGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  Float32BufferAttribute,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  SphereGeometry,
  SplineCurve,
  Vector2,
  Vector3,
  type Material,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const PARTS = ['paint', 'glass', 'tyre', 'rim', 'lamp', 'tail'] as const;
export type PartName = (typeof PARTS)[number];
export type CarParts = Record<PartName, { geometry: BufferGeometry; material: Material }>;

const RING = 24;
const HALF_PI = Math.PI / 2;

interface Station {
  z: number;
  /** Half-width, at the widest point of the section. */
  hw: number;
  bottom: number;
  top: number;
}

/** A smooth curve through (z, value) points, read back at any z. */
function profile(points: [number, number][]) {
  const dense = new SplineCurve(points.map(([z, v]) => new Vector2(z, v))).getPoints(96);
  return (z: number) => {
    const i = dense.findIndex((p) => p.x >= z);
    if (i <= 0) return dense[Math.max(i, 0)]!.y;
    const a = dense[i - 1]!;
    const b = dense[i]!;
    return a.y + ((b.y - a.y) * (z - a.x)) / (b.x - a.x || 1);
  };
}

/**
 * A hull swept along z, each station a squircle section that narrows toward its top by `tumble`. `pick` sorts every
 * quad (by its z and the sine of its angle around the section) into a part; the normals stay smooth across them.
 */
function sweep<K extends string>(stations: Station[], tumble: number, pick: (z: number, sin: number) => K) {
  const position: number[] = [];
  for (const { z, hw, bottom, top } of stations) {
    const yc = (top + bottom) / 2;
    const hh = (top - bottom) / 2;
    for (let j = 0; j < RING; j++) {
      const a = (j / RING) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const y = Math.sign(s) * Math.abs(s) ** 0.5;
      position.push(Math.sign(c) * Math.abs(c) ** 0.5 * hw * (1 - tumble * Math.max(0, y)), yc + hh * y, z);
    }
  }

  const indices = {} as Record<K, number[]>;
  const all: number[] = [];
  for (let i = 0; i < stations.length - 1; i++) {
    const z = (stations[i]!.z + stations[i + 1]!.z) / 2;
    for (let j = 0; j < RING; j++) {
      const a = i * RING + j;
      const b = i * RING + ((j + 1) % RING);
      const c = a + RING;
      const d = b + RING;
      const quad = [a, b, c, b, d, c];
      all.push(...quad);
      (indices[pick(z, Math.sin(((j + 0.5) / RING) * Math.PI * 2))] ??= []).push(...quad);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setIndex(all);
  geometry.computeVertexNormals();
  const parts = {} as Record<K, BufferGeometry>;
  for (const key of Object.keys(indices) as K[]) parts[key] = geometry.clone().setIndex(indices[key]);
  return parts;
}

/** Corner depth of the plan outline at each end, and how square the corners are (2 is an ellipse). */
const END = { front: 13, rear: 11, square: 2.8 };
const BODY = { hw: 23.5, bottom: 7, length: 100 };

/** The lower body: elliptical ends in plan, a low hood and a high tail. */
function bodyStations(): Station[] {
  const top = profile([[-50, 18], [-44, 20.5], [-30, 23], [-16, 25], [-6, 26], [10, 26.5], [30, 26.5], [42, 25.5], [50, 23]]);
  const half = BODY.length / 2;
  const stations: Station[] = [];
  const add = (z: number, k: number) =>
    stations.push({ z, hw: BODY.hw * k, bottom: BODY.bottom + 3 * (1 - k) ** 2, top: top(z) });
  // Along the corner arc the width follows a superellipse, so the nose is blunter than a plain ellipse.
  const corner = (i: number, depth: number): [number, number] => {
    const t = (i / 8) * HALF_PI;
    return [depth * (1 - Math.cos(t)), Math.sin(t) ** (2 / END.square)];
  };
  for (let i = 0; i <= 8; i++) add(-half + corner(i, END.front)[0], corner(i, END.front)[1]);
  for (let z = -half + END.front + 8; z < half - END.rear - 6; z += 8) add(z, 1);
  for (let i = 8; i >= 0; i--) add(half - corner(i, END.rear)[0], corner(i, END.rear)[1]);
  return stations;
}

/** The greenhouse: a tapered hull from the base of the windshield to the base of the rear window, sunk into the body at both ends. */
function cabinStations(): Station[] {
  const curve = new CatmullRomCurve3(
    [
      [-19, 19.5, 23.5], [-15, 19.2, 28.5], [-9, 18.4, 34.5], [-3, 17.6, 38], [4, 17.2, 39],
      [12, 17.2, 38.7], [19, 17.6, 36.5], [26, 18.8, 31.5], [31, 20, 27], [34, 20.5, 23],
    ].map(([z, hw, top]) => new Vector3(z, hw, top)),
    false,
    'centripetal',
  );
  return curve.getPoints(40).map(({ x: z, y: hw, z: top }) => ({ z, hw, bottom: 21, top }));
}

/** Roof and pillars are paint, everything else around the greenhouse is glass. */
function cabinPart(z: number, sin: number): 'paint' | 'glass' {
  if (sin > 0.9) return z > -2 && z < 17 ? 'paint' : 'glass';
  if (sin > 0.5 || sin < -0.2) return 'paint';
  return (z > 6 && z < 9.5) || z < -13 || z > 26 ? 'paint' : 'glass';
}

const place = (g: BufferGeometry, x: number, y: number, z: number, yaw = 0) => g.rotateY(yaw).translate(x, y, z);

function wheels(): { tyre: BufferGeometry[]; rim: BufferGeometry[] } {
  const tyre: BufferGeometry[] = [];
  const rim: BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    for (const z of [-30, 31]) {
      tyre.push(place(new CylinderGeometry(9.2, 9.2, 8.5, 20).rotateZ(HALF_PI), side * 19.8, 9.2, z));
      rim.push(place(new CylinderGeometry(5.4, 5.4, 8.8, 14).rotateZ(HALF_PI), side * 19.8, 9.2, z));
    }
  }
  return { tyre, rim };
}

const lens = (sx: number, sy: number, sz: number) => new SphereGeometry(1, 14, 8).scale(sx, sy, sz);

export function createCarParts(): CarParts {
  const body = sweep(bodyStations(), 0.04, () => 'paint');
  const cabin = sweep(cabinStations(), 0.12, cabinPart);
  const mirrors = [-1, 1].map((side) => place(new RoundedBoxGeometry(4.8, 3, 3.4, 2, 1.1), side * 22.2, 28, -13));
  const { tyre, rim } = wheels();
  const heads = [-1, 1].map((side) => place(lens(6.2, 1.8, 3.2), side * 11.6, 19.2, -44.4, side * 0.3));
  const tails = [-1, 1].map((side) => place(lens(4.5, 1.2, 1.1), side * 10, 22, 47.6, side * -0.15));

  const merged = (parts: BufferGeometry[]) =>
    mergeGeometries(
      parts.map((p) => {
        const flat = p.index ? p.toNonIndexed() : p;
        flat.deleteAttribute('uv');
        return flat;
      }),
    );

  return {
    paint: {
      geometry: merged([body.paint, cabin.paint, ...mirrors]),
      // White, so that the colour each instance carries is the paint.
      material: new MeshPhysicalMaterial({ color: 0xffffff, metalness: 0.85, roughness: 0.36, clearcoat: 1, clearcoatRoughness: 0.12 }),
    },
    glass: {
      geometry: merged([cabin.glass]),
      material: new MeshPhysicalMaterial({ color: 0x101418, metalness: 0.3, roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 0.35 }),
    },
    tyre: { geometry: merged(tyre), material: new MeshStandardMaterial({ color: 0x151719, roughness: 0.9 }) },
    rim: { geometry: merged(rim), material: new MeshStandardMaterial({ color: 0x8c9096, metalness: 1, roughness: 0.35 }) },
    // Tinted per instance: warm white when lit, grey when not.
    lamp: { geometry: merged(heads), material: new MeshBasicMaterial() },
    tail: {
      geometry: merged(tails),
      material: new MeshStandardMaterial({ color: 0x5a1010, emissive: 0xb01818, emissiveIntensity: 0.6, roughness: 0.4 }),
    },
  };
}

export function disposeCarParts(parts: CarParts) {
  for (const { geometry, material } of Object.values(parts)) {
    geometry.dispose();
    material.dispose();
  }
}
