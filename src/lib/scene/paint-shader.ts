import { Color, MeshPhysicalMaterial, Vector4 } from 'three';
import { MAX_PAINTS, PAINTS } from '../paint';
import { paintCells } from '../paint-grid';

/** The body's extent in car-local px, which the paint cells are fractions of. */
export const HULL = { hw: 24, length: 100 };

/** Bits per paint in an instance's packed list. */
export const PAINT_BITS = 3;

// Cells for 1..MAX_PAINTS paints laid end to end, so that n paints start at n(n-1)/2.
const CELLS = Array.from({ length: MAX_PAINTS }, (_, i) => paintCells(i + 1))
  .flat()
  .map(({ x0, z0, x1, z1 }) => new Vector4(x0, z0, x1, z1));

/**
 * The car paint: white, so that the colour an instance carries is the paint. An instance with several paints also carries
 * `aPaint` = (their palette indices packed in `PAINT_BITS` each, how many), and the fragment picks the colour of the cell its
 * body-local position falls in. With one paint the shader does nothing, so that case shades exactly as it always did.
 */
export function createPaintMaterial() {
  const material = new MeshPhysicalMaterial({ color: 0xffffff, metalness: 0.85, roughness: 0.36, clearcoat: 1, clearcoatRoughness: 0.12 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPalette = { value: PAINTS.map((p) => new Color(p.hex)) };
    shader.uniforms.uCells = { value: CELLS };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aPaint;\nflat varying vec2 vPaint;\nvarying vec2 vLocal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaint = aPaint;\nvLocal = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
flat varying vec2 vPaint;
varying vec2 vLocal;
uniform vec3 uPalette[${MAX_PAINTS}];
uniform vec4 uCells[${CELLS.length}];`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
int paints = int(vPaint.y + 0.5);
if (paints > 1) {
  vec2 at = clamp(vec2((vLocal.x + ${HULL.hw.toFixed(1)}) / ${(HULL.hw * 2).toFixed(1)}, (vLocal.y + ${(HULL.length / 2).toFixed(1)}) / ${HULL.length.toFixed(1)}), 0.0, 0.9999);
  int bits = int(vPaint.x + 0.5);
  int first = paints * (paints - 1) / 2;
  int cell = 0;
  for (int i = 0; i < ${MAX_PAINTS}; i++) {
    vec4 c = uCells[first + i];
    if (i < paints && at.x >= c.x && at.y >= c.y && at.x < c.z && at.y < c.w) cell = i;
  }
  diffuseColor.rgb = uPalette[(bits >> (${PAINT_BITS} * cell)) & 7];
}`,
      );
  };
  return material;
}
