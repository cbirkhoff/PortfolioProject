import { Fragment, type ComponentChildren } from 'preact';
import { BEAM } from '../lib/lot';
import { DEFAULT_PAINT, MAX_PAINTS, PAINTS, tone, type PaintId, type Paints } from '../lib/paint';
import { paintCells } from '../lib/paint-grid';

/** The 2D cars, which draw the lot while three.js loads and wherever WebGL is unavailable. */

/** A cone of light, its narrow end at the bottom of the box; `place` positions it. */
export const beamStyle = (place: string) =>
  `position: absolute; ${place} width: ${BEAM.w}px; height: ${BEAM.h}px; clip-path: polygon(38% 100%, 62% 100%, 100% 0, 0 0); background: linear-gradient(to top, rgba(255,244,214,.22), rgba(255,244,214,0)); pointer-events: none;`;

/** The body's box in the car's 56 x 112 viewBox, which the paint cells divide. */
const BODY = { x: 0, y: 3, w: 56, h: 106 };

/** Clips for each count of paints, one per cell, shared by every car with that many. */
const CELL_CLIPS = Array.from({ length: MAX_PAINTS - 1 }, (_, i) => i + 2).map((n) => ({ n, cells: paintCells(n) }));
const clipId = (n: number, k: number) => `lot-cell-${n}-${k}`;

/** Draws the painted parts once per paint, each in its own cell when there are several. */
function Painted({ paint, children }: { paint: Paints; children: (id: PaintId) => ComponentChildren }) {
  if (paint.length < 2) return <>{children(paint[0] ?? DEFAULT_PAINT)}</>;
  return (
    <>
      {paint.map((id, k) => (
        <g key={k} clip-path={`url(#${clipId(paint.length, k)})`}>
          {children(id)}
        </g>
      ))}
    </>
  );
}

/** Gradients shared by every car, defined once: the paint ones per colour. */
export function CarDefs() {
  return (
    <svg width="0" height="0" aria-hidden="true" style="position: absolute">
      <defs>
        {PAINTS.map(({ id, hex }) => (
          <Fragment key={id}>
            <linearGradient id={`lot-bodyX-${id}`} x1="0" x2="1">
              <stop offset="0" stop-color={tone(hex, 0.81)} />
              <stop offset=".2" stop-color={tone(hex, 1.2)} />
              <stop offset=".5" stop-color={tone(hex, 1.45)} />
              <stop offset=".8" stop-color={tone(hex, 1.2)} />
              <stop offset="1" stop-color={tone(hex, 0.73)} />
            </linearGradient>
            <radialGradient id={`lot-roof-${id}`} cx=".4" cy=".35" r=".8">
              <stop offset="0" stop-color={tone(hex, 1.7)} />
              <stop offset="1" stop-color={tone(hex, 1.19)} />
            </radialGradient>
          </Fragment>
        ))}
        {CELL_CLIPS.map(({ n, cells }) =>
          cells.map(({ x0, x1, z0, z1 }, k) => (
            <clipPath id={clipId(n, k)} key={`${n}-${k}`}>
              <rect x={BODY.x + x0 * BODY.w} y={BODY.y + z0 * BODY.h} width={(x1 - x0) * BODY.w} height={(z1 - z0) * BODY.h} />
            </clipPath>
          )),
        )}
        <linearGradient id="lot-bodyY" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#fff" stop-opacity=".14" />
          <stop offset=".45" stop-color="#fff" stop-opacity="0" />
          <stop offset="1" stop-color="#000" stop-opacity=".22" />
        </linearGradient>
        <linearGradient id="lot-hood" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#fff" stop-opacity="0" />
          <stop offset="1" stop-color="#fff" stop-opacity=".16" />
        </linearGradient>
        <linearGradient id="lot-glass" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#3b434b" />
          <stop offset="1" stop-color="#171a1d" />
        </linearGradient>
        <linearGradient id="lot-rim" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#fff" stop-opacity=".5" />
          <stop offset=".5" stop-color="#fff" stop-opacity=".05" />
          <stop offset="1" stop-color="#000" stop-opacity=".45" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function CarBody({ lamp, beam, paint = [], style }: { lamp: string; beam?: string; paint?: Paints; style: string }) {
  return (
    <div class="car" style={style}>
      <div class="car-amb" />
      <div class="car-contact" />
      {beam && <div style={beam} />}
      <svg viewBox="0 0 56 112" width="100%" height="100%">
        <rect x="1.5" y="18" width="5" height="17" rx="2" fill="#1e2124" />
        <rect x="49.5" y="18" width="5" height="17" rx="2" fill="#1e2124" />
        <rect x="1.5" y="78" width="5" height="17" rx="2" fill="#1e2124" />
        <rect x="49.5" y="78" width="5" height="17" rx="2" fill="#1e2124" />
        <Painted paint={paint}>
          {(id) => (
            <>
              <rect x="0" y="34" width="6" height="8" rx="2" fill={`url(#lot-bodyX-${id})`} />
              <rect x="50" y="34" width="6" height="8" rx="2" fill={`url(#lot-bodyX-${id})`} />
              <rect x="4" y="3" width="48" height="106" rx="14" fill={`url(#lot-bodyX-${id})`} />
            </>
          )}
        </Painted>
        <rect x="4" y="3" width="48" height="106" rx="14" fill="url(#lot-bodyY)" />
        <path d="M10 12 Q28 6 46 12 L45 31 L11 31 Z" fill="url(#lot-hood)" />
        <path d="M28 8 L28 30" stroke="#000" stroke-opacity=".12" />
        <path d="M11 31 L45 31 L41 46 L15 46 Z" fill="url(#lot-glass)" />
        <path d="M17 32.5 L23 32.5 L19 44.5 L16.2 44.5 Z" fill="#fff" fill-opacity=".22" />
        <path d="M25 32.5 L27 32.5 L23.5 44.5 L22.5 44.5 Z" fill="#fff" fill-opacity=".12" />
        <Painted paint={paint}>
          {(id) => <rect x="14" y="46" width="28" height="34" rx="5" fill={`url(#lot-roof-${id})`} stroke="#000" stroke-opacity=".18" />}
        </Painted>
        <path d="M15 80 L41 80 L44 92 L12 92 Z" fill="url(#lot-glass)" />
        <path d="M18 81.5 L22 81.5 L19 90.5 L15.5 90.5 Z" fill="#fff" fill-opacity=".14" />
        <rect x="4.75" y="3.75" width="46.5" height="104.5" rx="13.3" fill="none" stroke="url(#lot-rim)" stroke-width="1.5" />
        <rect x="4" y="3" width="48" height="106" rx="14" fill="none" stroke="#000" stroke-opacity=".35" stroke-width=".6" />
        <rect x="8" y="5" width="11" height="4" rx="2" fill={lamp} />
        <rect x="37" y="5" width="11" height="4" rx="2" fill={lamp} />
        <rect x="8" y="104" width="10" height="3" rx="1.5" fill="#8a3434" />
        <rect x="38" y="104" width="10" height="3" rx="1.5" fill="#8a3434" />
      </svg>
    </div>
  );
}
