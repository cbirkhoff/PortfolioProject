import { useEffect, useRef } from 'preact/hooks';
import type { TargetedKeyboardEvent } from 'preact';
import { PAINTS, tone, type PaintId, type Paints } from '../lib/paint';

const SIZE = { w: 188, h: 142, margin: 8, offset: 40 };
const COLUMNS = 4;

interface Props {
  /** The car's centre on screen, and the screen the popover must stay inside. */
  x: number;
  y: number;
  bounds: { w: number; h: number };
  /** The paints on the car, in the order they were added. */
  current: Paints;
  /** Adds the paint to the car, or takes it off if it is already there. */
  onPick: (paint: PaintId) => void;
  onReset: () => void;
  /** `refocus` is set when the keyboard closed it, so focus should go back to the lot. */
  onClose: (refocus: boolean) => void;
}

/** Index of the button an arrow key moves to: eight swatches in a grid, then Reset beneath them. */
export function arrowTarget(from: number, key: string, count = PAINTS.length + 1): number {
  const last = count - 1;
  switch (key) {
    case 'ArrowRight':
      return (from + 1) % count;
    case 'ArrowLeft':
      return (from + last) % count;
    case 'ArrowDown':
      return from < COLUMNS ? from + COLUMNS : last;
    case 'ArrowUp':
      return from === last ? last - COLUMNS : from >= COLUMNS ? from - COLUMNS : from;
    case 'Home':
      return 0;
    case 'End':
      return last;
    default:
      return from;
  }
}

export default function PaintPopover({ x, y, bounds, current, onPick, onReset, onClose }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const buttons = () => [...(box.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];

  useEffect(() => {
    const away = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) onClose(false);
    };
    const close = () => onClose(false);
    buttons()[Math.max(0, PAINTS.findIndex((p) => p.id === current[0]))]?.focus({ preventScroll: true });
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', close, true);
    };
  }, []);

  const keyDown = (e: TargetedKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      return onClose(true);
    }
    // Tabbing moves on to whatever comes next, leaving the popover behind.
    if (e.key === 'Tab') return onClose(false);
    const all = buttons();
    const from = all.indexOf(document.activeElement as HTMLButtonElement);
    const to = arrowTarget(from, e.key, all.length);
    if (to === from || from < 0) return;
    e.preventDefault();
    all[to]?.focus({ preventScroll: true });
  };

  // Beside the car, on whichever side has room, and always fully on screen.
  const room = bounds.w - SIZE.margin;
  const left = x + SIZE.offset + SIZE.w <= room ? x + SIZE.offset : x - SIZE.offset - SIZE.w;
  const style = {
    left: `${Math.max(SIZE.margin, Math.min(room - SIZE.w, left))}px`,
    top: `${Math.max(SIZE.margin, Math.min(bounds.h - SIZE.h - SIZE.margin, y - SIZE.h / 2))}px`,
  };

  return (
    <div
      ref={box}
      class="paint"
      role="dialog"
      aria-label="Car colour"
      style={style}
      onKeyDown={keyDown}
    >
      <div class="swatches">
        {PAINTS.map(({ id, name, hex }) => {
          const place = current.indexOf(id);
          return (
            <button
              type="button"
              class="swatch"
              aria-label={place < 0 ? name : `${name}, colour ${place + 1}`}
              aria-pressed={place >= 0}
              style={`background: linear-gradient(135deg, ${tone(hex, 1.55)}, ${hex} 55%, ${tone(hex, 0.7)});`}
              onClick={() => onPick(id)}
            >
              {place >= 0 && <span class="swatch-order" aria-hidden="true">{place + 1}</span>}
            </button>
          );
        })}
      </div>
      <button type="button" class="reset-car" aria-label="Reset this car" onClick={onReset}>
        Reset
      </button>
    </div>
  );
}
