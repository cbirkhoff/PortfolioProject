import { Color, Group, InstancedMesh, Object3D } from 'three';
import { DEFAULT_PAINT, PAINTS, type PaintId } from '../paint';
import { PARTS, type CarParts, type PartName } from './car';

const LIT = new Color(0xfff6d8).multiplyScalar(2);
const UNLIT = new Color(0xc3c6ca);
const PAINT = new Map(PAINTS.map((p) => [p.id, new Color(p.hex)]));
const dummy = new Object3D();
const tint = new Color();

/** Many cars in one instanced mesh per material. */
export class CarFleet {
  readonly group = new Group();
  private readonly meshes: InstancedMesh[];
  private readonly lamps: InstancedMesh;
  private readonly paints: InstancedMesh;

  constructor(parts: CarParts, readonly capacity: number) {
    this.meshes = PARTS.map((name: PartName) => {
      const { geometry, material } = parts[name];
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
    this.lamps.setColorAt(0, UNLIT);
  }

  /** Puts car `i` at lot-space (x, z), nose toward heading `a` (0 is -z, clockwise on screen), shrunk by `scale`, its headlamps `glow` bright and its paint `paint`. */
  set(i: number, x: number, z: number, a: number, scale: number, glow: number, paint: PaintId | null) {
    dummy.position.set(x, 0, z);
    dummy.rotation.y = -a;
    dummy.scale.setScalar(Math.max(scale, 1e-4));
    dummy.updateMatrix();
    for (const mesh of this.meshes) mesh.setMatrixAt(i, dummy.matrix);
    this.lamps.setColorAt(i, tint.copy(UNLIT).lerp(LIT, glow));
    this.paints.setColorAt(i, PAINT.get(paint ?? DEFAULT_PAINT)!);
  }

  /** Shows the first `count` cars and uploads what `set` wrote. */
  commit(count: number) {
    for (const mesh of this.meshes) {
      mesh.count = Math.min(count, this.capacity);
      mesh.instanceMatrix.needsUpdate = true;
    }
    for (const mesh of [this.lamps, this.paints]) if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  dispose() {
    for (const mesh of this.meshes) mesh.dispose();
  }
}
