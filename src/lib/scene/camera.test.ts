import { Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { gridSpots } from '../lot';
import { fitCamera, lotTilt, toLot } from './camera';

const viewports = [
  [1440, 900],
  [1920, 1080],
  [1024, 768],
  [390, 844],
  [800, 640],
] as const;

describe('lot camera', () => {
  it.each(viewports)('matches the CSS projection at %ix%i', (w, vh) => {
    const camera = new PerspectiveCamera();
    const g = fitCamera(camera, w, vh);
    const tilt = new Matrix4().makeRotationX(lotTilt(g));
    const samples = [
      [0, 0], [w, 0], [0, g.h], [w, g.h], [w / 2, g.h / 2], [w * 0.2, g.h * 0.9],
      ...gridSpots(g).map((s) => [s.x, s.front] as const),
    ];
    for (const [x, y] of samples) {
      const lot = toLot(g, x!, y!);
      const ndc = new Vector3(lot.x, 0, lot.z).applyMatrix4(tilt).project(camera);
      const css = g.toScreen(x!, y!);
      expect((ndc.x + 1) * (w / 2)).toBeCloseTo(css.x, 1);
      expect((1 - ndc.y) * (vh / 2)).toBeCloseTo(css.y, 1);
    }
  });

  it('lifts a car roof up the screen, away from its ground point', () => {
    const camera = new PerspectiveCamera();
    const g = fitCamera(camera, 1440, 900);
    const tilt = new Matrix4().makeRotationX(lotTilt(g));
    const lot = toLot(g, 720, g.h * 0.7);
    const at = (y: number) => (1 - new Vector3(lot.x, y, lot.z).applyMatrix4(tilt).project(camera).y) * 450;
    expect(at(38)).toBeLessThan(at(0));
  });
});
