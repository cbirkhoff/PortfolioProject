/** Tyre marks drawn as one instanced mesh of thin dark quads lying on the ground, each fading with its age. */

import { DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Object3D, PlaneGeometry, ShaderMaterial } from 'three';
import { SKID, SkidTrail } from '../skids';
import { toLot } from './camera';
import type { Ground } from '../lot';

const WIDTH = 8;
/** Just above the ground, clear of the shadow plane. */
const LIFT = 0.4;
const OPACITY = 0.7;
const dummy = new Object3D();

const vertex = /* glsl */ `
  attribute float alpha;
  varying float vAlpha;
  varying vec2 vUv;
  void main() {
    vAlpha = alpha;
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }
`;

// Soft across the tyre, so the mark has no hard edge.
const fragment = /* glsl */ `
  varying float vAlpha;
  varying vec2 vUv;
  void main() {
    float edge = smoothstep(0.0, 0.3, vUv.x) * smoothstep(1.0, 0.7, vUv.x);
    gl_FragColor = vec4(0.0, 0.0, 0.0, vAlpha * edge * ${OPACITY.toFixed(2)});
  }
`;

export class SkidMarks {
  readonly mesh: InstancedMesh;
  private readonly alpha = new InstancedBufferAttribute(new Float32Array(SKID.capacity), 1).setUsage(DynamicDrawUsage);

  constructor() {
    const geometry = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    geometry.setAttribute('alpha', this.alpha);
    const material = new ShaderMaterial({ vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false });
    this.mesh = new InstancedMesh(geometry, material, SKID.capacity);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  /** Lays out the marks still visible at simulation time `now`; a null trail shows none. */
  update(trail: SkidTrail | null, now: number, g: Ground) {
    let n = 0;
    for (const m of trail?.marks ?? []) {
      const a = SkidTrail.alpha(m, now);
      if (a <= 0.01) continue;
      const from = toLot(g, m.x0, m.y0);
      const to = toLot(g, m.x1, m.y1);
      const dx = to.x - from.x;
      const dz = to.z - from.z;
      // Slightly long, so that consecutive marks overlap into one stroke.
      dummy.position.set((from.x + to.x) / 2, LIFT, (from.z + to.z) / 2);
      dummy.rotation.set(0, Math.atan2(dx, dz), 0);
      dummy.scale.set(WIDTH, 1, Math.hypot(dx, dz) + 1.5);
      dummy.updateMatrix();
      this.mesh.setMatrixAt(n, dummy.matrix);
      this.alpha.setX(n, a);
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.alpha.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
    this.mesh.dispose();
  }
}
