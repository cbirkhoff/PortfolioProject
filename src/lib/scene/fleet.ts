import { Color, Group, InstancedBufferAttribute, InstancedMesh, Object3D } from 'three';
import { DEFAULT_PAINT, MAX_PAINTS, PAINTS, type Paints } from '../paint';
import { PARTS, type CarParts, type PartName } from './car';
import { PAINT_BITS } from './paint-shader';

const LIT = new Color(0xfff6d8).multiplyScalar(2);
const UNLIT = new Color(0xc3c6ca);
const PAINT = new Map(PAINTS.map((p) => [p.id, new Color(p.hex)]));
const PALETTE = PAINTS.map((p) => p.id);
const dummy = new Object3D();
const tint = new Color();

/** Many cars in one instanced mesh per material. */
export class CarFleet {
  readonly group = new Group();
  private readonly meshes: InstancedMesh[];
  private readonly lamps: InstancedMesh;
  private readonly paints: InstancedMesh;
  /** Per car, its paints' palette indices packed `PAINT_BITS` apiece, and how many there are. */
  private readonly mix: InstancedBufferAttribute;

  constructor(parts: CarParts, readonly capacity: number) {
    this.meshes = PARTS.map((name: PartName) => {
      const { material } = parts[name];
      // The paint mesh gets a geometry of its own to hold its instance attribute.
      const geometry = name === 'paint' ? parts[name].geometry.clone() : parts[name].geometry;
      const mesh = new InstancedMesh(geometry, material, capacity);
      mesh.count = 0;
      mesh.castShadow = name !== 'lamp';
      mesh.receiveShadow = name === 'paint' || name === 'glass';
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    });
    this.lamps = this.meshes[PARTS.indexOf('lamp')]!;
    this.paints = this.meshes[PARTS.indexOf('paint')]!;
    this.paints.setColorAt(0, PAINT.get(DEFAULT_PAINT)!);
    this.mix = new InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
    this.paints.geometry.setAttribute('aPaint', this.mix);
    this.lamps.setColorAt(0, UNLIT);
  }

  /** Puts car `i` at lot-space (x, z), nose toward heading `a` (0 is -z, clockwise on screen), shrunk by `scale`, its headlamps `glow` bright and its paints `paints`. */
  set(i: number, x: number, z: number, a: number, scale: number, glow: number, paints: Paints) {
    dummy.position.set(x, 0, z);
    dummy.rotation.y = -a;
    dummy.scale.setScalar(Math.max(scale, 1e-4));
    dummy.updateMatrix();
    for (const mesh of this.meshes) mesh.setMatrixAt(i, dummy.matrix);
    this.lamps.setColorAt(i, tint.copy(UNLIT).lerp(LIT, glow));
    this.paints.setColorAt(i, PAINT.get(paints[0] ?? DEFAULT_PAINT)!);
    const bits = paints.slice(0, MAX_PAINTS).reduce((acc, id, k) => acc | (PALETTE.indexOf(id) << (PAINT_BITS * k)), 0);
    this.mix.setXY(i, bits, paints.length);
  }

  /** Shows the first `count` cars and uploads what `set` wrote. */
  commit(count: number) {
    for (const mesh of this.meshes) {
      mesh.count = Math.min(count, this.capacity);
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.mix.needsUpdate = true;
    for (const mesh of [this.lamps, this.paints]) if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  dispose() {
    for (const mesh of this.meshes) mesh.dispose();
    this.paints.geometry.dispose();
  }
}
