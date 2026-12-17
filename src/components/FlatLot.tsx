import { Component, type ComponentChildren, type JSX, type TargetedKeyboardEvent, type TargetedPointerEvent } from 'preact';
import { BEAM, CAR, gridSpots, inBeam, popupSpots, spotAt, type PopupId } from '../lib/lot';
import {
  buildTrack, clamp, createSim, ease, fieldFor, noKeys, readBestLap, resizeSim, snapshot, stepSim,
  type KeyName, type Keys, type Sim, type Snapshot,
} from '../lib/race';

const CAR_COLOR = '#8e9297';
const ROAD_COLOR = '#3a3c3e';

const KEY_MAP: Record<string, KeyName> = {
  ArrowUp: 'up', w: 'up', ArrowDown: 'down', s: 'down', ArrowLeft: 'left', a: 'left', ArrowRight: 'right', d: 'right', ' ': 'hand',
};

interface Props {
  dialogId: string;
  card: { title: string; description: string; image: { src: string; width: number; height: number } };
}

interface State {
  mx: number;
  my: number;
  w: number;
  h: number;
  found: Partial<Record<PopupId, boolean>>;
  game: Snapshot | null;
  leaving: Snapshot | null;
  mounted: boolean;
  touch: boolean;
}

type PointerEv = TargetedPointerEvent<HTMLDivElement>;
type KeyEv = TargetedKeyboardEvent<HTMLDivElement>;

const beamStyle = (left: number, bottom: string, top?: number) =>
  `position: absolute; left: ${left}px; ${top === undefined ? `bottom: ${bottom}` : `top: ${top}px`}; width: ${BEAM.w}px; height: ${BEAM.h}px; clip-path: polygon(38% 100%, 62% 100%, 100% 0, 0 0); background: linear-gradient(to top, rgba(255,244,214,.5), rgba(255,244,214,0)); pointer-events: none;`;

function CarBody({ color, lamp, beam, style }: { color: string; lamp: string; beam?: string; style: string }) {
  return (
    <div class="car" style={style}>
      <div class="car-shadow" />
      {beam && <div style={beam} />}
      <svg viewBox="0 0 56 112" width="100%" height="100%">
        <rect x="0" y="34" width="6" height="8" rx="2" fill={color} />
        <rect x="50" y="34" width="6" height="8" rx="2" fill={color} />
        <rect x="4" y="3" width="48" height="106" rx="14" fill={color} />
        <rect x="4" y="3" width="48" height="106" rx="14" fill="none" stroke="rgba(0,0,0,.25)" stroke-width="1" />
        <path d="M11 31 L45 31 L41 46 L15 46 Z" fill="#2c3136" />
        <rect x="14" y="46" width="28" height="34" rx="5" fill="rgba(0,0,0,.12)" />
        <path d="M15 80 L41 80 L44 92 L12 92 Z" fill="#2c3136" />
        <path d="M14 12 Q28 8 42 12" fill="none" stroke="rgba(0,0,0,.18)" stroke-width="1" />
        <rect x="8" y="5" width="11" height="4" rx="2" fill={lamp} />
        <rect x="37" y="5" width="11" height="4" rx="2" fill={lamp} />
        <rect x="8" y="104" width="10" height="3" rx="1.5" fill="#7a2f2f" />
        <rect x="38" y="104" width="10" height="3" rx="1.5" fill="#7a2f2f" />
      </svg>
    </div>
  );
}

export default class FlatLot extends Component<Props, State> {
  state: State = { mx: -9999, my: -9999, w: 1440, h: 900, found: {}, game: null, leaving: null, mounted: false, touch: false };

  root: HTMLDivElement | null = null;
  motion: MediaQueryList | null = null;
  frame = 0;
  loop = 0;
  leaveTimer = 0;
  pending: Partial<State> = {};
  keys: Keys = noKeys();
  sim: Sim | null = null;

  get reduced() {
    return this.motion?.matches ?? false;
  }

  measure = () => {
    if (!this.root) return;
    const r = this.root.getBoundingClientRect();
    const { w, h } = this.state;
    if (!r.width || !r.height || (r.width === w && r.height === h)) return;
    if (this.sim && this.state.game) resizeSim(this.sim, { w, h }, { w: r.width, h: r.height });
    this.setState({ w: r.width, h: r.height });
  };

  componentDidMount() {
    this.motion = matchMedia('(prefers-reduced-motion: reduce)');
    this.setState({ mounted: true, touch: matchMedia('(pointer: coarse)').matches });
    this.measure();
    window.addEventListener('resize', this.measure);
  }

  componentWillUnmount() {
    window.removeEventListener('resize', this.measure);
    cancelAnimationFrame(this.frame);
    cancelAnimationFrame(this.loop);
    clearTimeout(this.leaveTimer);
  }

  move = (e: PointerEv) => {
    // The track layout depends on `touch`, so it stays fixed from Play until the cars are back.
    if (this.state.game || this.state.leaving) return;
    // A touch switches to touch mode; only a mouse that really moved switches back, since browsers
    // also send zero-movement mouse events (after a layout change, for example) on touch screens.
    const touch = e.pointerType === 'touch';
    const mouse = e.pointerType === 'mouse' && (e.movementX !== 0 || e.movementY !== 0);
    if (touch !== this.state.touch && (touch || mouse)) this.setState({ touch });
    const r = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - r.left;
    const my = e.clientY - r.top;
    const popups = popupSpots(r.width, r.height);
    const over = (p: (typeof popups)[number]) =>
      mx > p.rect.left - 20 && mx < p.rect.right + 20 && my > p.rect.top - 20 && my < p.rect.bottom + 20;
    const held = popups.find((p) => this.state.found[p.id] && over(p));
    const fresh = popups
      .filter((p) => inBeam(p.spot, mx, my))
      .sort((a, b) => Math.abs(mx - a.spot.x) - Math.abs(mx - b.spot.x))[0];
    const shown = held ?? fresh;
    this.pending = { mx, my, w: r.width, h: r.height, found: shown ? { [shown.id]: true } : {} };
    if (!this.frame) {
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        this.setState(this.pending as State);
      });
    }
  };

  leave = (e: PointerEv) => {
    if (e.pointerType !== 'touch' && !this.state.game) this.setState({ mx: -9999, my: -9999, found: {} });
  };

  startGame = () => {
    clearTimeout(this.leaveTimer);
    cancelAnimationFrame(this.loop);
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    const { w, h, touch } = this.state;
    const now = performance.now();
    this.keys = noKeys();
    this.sim = createSim(w, h, fieldFor(touch), now, readBestLap(), this.reduced);
    this.setState({ found: {}, leaving: null, game: snapshot(this.sim, now) });
    this.root?.focus({ preventScroll: true });
    this.loop = requestAnimationFrame(this.tick);
  };

  exitGame = () => {
    cancelAnimationFrame(this.loop);
    clearTimeout(this.leaveTimer);
    this.keys = noKeys();
    this.sim = null;
    this.setState({ game: null, leaving: this.state.game, mx: -9999, my: -9999, found: {} }, () =>
      this.root?.querySelector<HTMLButtonElement>('.play')?.focus({ preventScroll: true }),
    );
    this.leaveTimer = window.setTimeout(() => this.setState({ leaving: null }), 1500);
  };

  tick = (now: number) => {
    const s = this.sim;
    if (!s || !this.state.game) return;
    stepSim(s, this.keys, now, this.state.w, this.state.h);
    this.setState({ game: snapshot(s, now) });
    this.loop = requestAnimationFrame(this.tick);
  };

  keyDown = (e: KeyEv) => {
    const g = this.state.game;
    if (!g) return;
    if (e.key === 'Escape') return this.exitGame();
    const k = KEY_MAP[e.key] ?? KEY_MAP[e.key.toLowerCase()];
    if (!k || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    if (g.phase === 'race') this.keys[k] = true;
  };

  keyUp = (e: KeyEv) => {
    const k = KEY_MAP[e.key] ?? KEY_MAP[e.key.toLowerCase()];
    if (k) this.keys[k] = false;
  };

  blur = () => {
    this.keys = noKeys();
  };

  openProject = () => {
    (document.getElementById(this.props.dialogId) as HTMLDialogElement | null)?.showModal();
  };

  /** A held on-screen button; the captured pointer keeps it down even if the finger slides off. */
  pad(k: KeyName, label: string, className: string, children: ComponentChildren) {
    const down = (e: TargetedPointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      this.keys[k] = true;
    };
    const up = () => {
      this.keys[k] = false;
    };
    return (
      <button
        type="button"
        class={`${className}${this.keys[k] ? ' on' : ''}`}
        aria-label={label}
        onPointerDown={down}
        onPointerUp={up}
        onPointerCancel={up}
        onLostPointerCapture={up}
        onContextMenu={(e) => e.preventDefault()}
      >
        {children}
      </button>
    );
  }

  render({ card }: Props, { mx, my, w, h, found, game, leaving, mounted, touch }: State) {
    const lapSec = (v: number) => `${v.toFixed(1)}s`;
    const scene = game ?? leaving;
    const racing = !!game && game.phase === 'race';
    const reduced = this.reduced;
    const popups = mounted ? popupSpots(w, h, touch) : [];
    const shown = (id: PopupId) => !scene && (touch || !!found[id]);
    const litSpots = new Set(popups.filter((p) => shown(p.id)).map((p) => p.spot));

    const cars: JSX.Element[] = [];
    const beams: JSX.Element[] = [];
    const masks: string[] = [];

    if (mounted) {
      const spots = gridSpots(w, h);
      const home = spotAt(w, h, 1, 1);
      const reach = Math.max(...spots.map((s) => Math.hypot(s.x - home.x, s.front - home.front)));

      for (const spot of spots) {
        const { x, front } = spot;
        const isHome = spot === home;
        const lit = !scene && (litSpots.has(spot) || inBeam(spot, mx, my));

        let tx = 0, rot = 0;
        let transition = 'transform .45s cubic-bezier(.2,.8,.2,1)';
        const d = Math.hypot(mx - x, my - (front + CAR.h / 2));
        if (!scene && !touch && !reduced && !lit && d < 75) {
          const push = 1 - d / 75;
          const side = mx > x ? -1 : 1;
          tx = side * push * 34;
          rot = side * push * 10;
        }

        // Everyone but the home car peels off toward the nearer edge, nearest first, and returns the same way.
        if (scene && !isHome) {
          const delay = Math.min(0.5, (Math.hypot(x - home.x, front - home.front) / reach) * 0.5).toFixed(2);
          transition = `transform .7s ${game ? 'ease-in' : 'ease-out'} ${delay}s`;
          if (game) {
            rot = x < w / 2 ? -14 : 14;
            // Half the rotated car's width plus room for its shadow, so it ends fully off-screen.
            const r = (Math.abs(rot) * Math.PI) / 180;
            const clear = (CAR.w / 2) * Math.cos(r) + (CAR.h / 2) * Math.sin(r) + 16;
            tx = rot < 0 ? -(x + clear) : w - x + clear;
          }
        }
        const fade = isHome ? `opacity: ${game ? 0 : 1}; transition: ${transition}, opacity ${game ? '0s' : leaving ? '.5s .5s' : '.5s'};` : `transition: ${transition};`;

        if (lit) {
          beams.push(<div aria-hidden="true" style={beamStyle(x - BEAM.w / 2, '', front - BEAM.h + 6)} />);
          masks.push(`radial-gradient(ellipse ${BEAM.w * 0.42}px ${BEAM.h * 0.5}px at ${x}px ${front - BEAM.h * 0.4}px, #000 55%, transparent 100%)`);
        }

        cars.push(
          <CarBody
            color={CAR_COLOR}
            lamp={lit ? '#fff6d8' : '#c3c6ca'}
            style={`left: ${x - CAR.w / 2}px; top: ${front}px; width: ${CAR.w}px; height: ${CAR.h}px; transform: translateX(${tx}px) rotate(${rot}deg); ${fade}`}
          />,
        );
      }
    }

    const carAt = (x: number, y: number, rad: number, z: number, extra = '') =>
      `left: ${x - CAR.w / 2}px; top: ${y - CAR.h / 2}px; width: ${CAR.w}px; height: ${CAR.h}px; transform: rotate(${(rad * 180) / Math.PI}deg); z-index: ${z}; ${extra}`;

    let road: JSX.Element | null = null;
    let objects: JSX.Element | null = null;
    if (scene) {
      const track = buildTrack(w, h, fieldFor(touch));
      const t = scene.phase === 'intro' ? scene.t : 9;
      const paint = ease(clamp((t - 0.4) / 0.9));
      const dash = Math.ceil(track.length);
      road = (
        <div aria-hidden="true" class="layer" style={`opacity: ${game ? 1 : 0}; transition: opacity .6s;`}>
          <svg width="100%" height="100%" style="position: absolute; inset: 0; display: block;">
            <path
              d={track.roadD}
              fill="none"
              stroke-linejoin="round"
              style={`stroke: ${ROAD_COLOR}; stroke-width: ${track.roadW}; stroke-dasharray: ${dash} ${dash}; stroke-dashoffset: ${((1 - paint) * dash).toFixed(1)};`}
            />
            <g opacity={clamp((t - 1.3) / 0.3).toFixed(2)} fill="none" stroke="#e8e4d6" stroke-linejoin="round">
              <path d={track.edgeLeftD} stroke-width="2.5" opacity=".8" />
              <path d={track.edgeRightD} stroke-width="2.5" opacity=".8" />
              <path d={track.roadD} stroke-width="3" stroke-dasharray="18 16" opacity=".6" />
              <g transform={track.startTransform} stroke="none">
                <path d={track.startLightD} fill="#f0eee4" />
                <path d={track.startDarkD} fill="#2b2d2f" />
              </g>
            </g>
            <path d={scene.skid} fill="none" stroke="rgba(18,19,20,.32)" stroke-width="4" stroke-linecap="round" />
          </svg>
        </div>
      );
      objects = (
        <div aria-hidden="true" class="layer" style={`z-index: 2; opacity: ${game ? 1 : 0}; transition: opacity .6s;`}>
          {scene.cones.map((c) => (
            <div
              style={`position: absolute; left: ${c.x - 9}px; top: ${c.y - 9}px; width: 18px; height: 18px; border-radius: 50%; background: radial-gradient(circle, #f3c9a2 0 18%, #d9874a 19% 55%, #b9703c 56% 100%); box-shadow: 0 2px 4px rgba(0,0,0,.35); opacity: ${(c.alpha * scene.fade).toFixed(2)}; transform: rotate(${c.spin}deg);`}
            />
          ))}
          {scene.traffic.map((v) => (
            <CarBody color={CAR_COLOR} lamp="#c3c6ca" style={carAt(v.x, v.y, v.a, 1, `opacity: ${scene.fade.toFixed(2)};`)} />
          ))}
          <CarBody
            color={scene.flash ? '#b9605a' : CAR_COLOR}
            lamp="#fff6d8"
            beam={beamStyle((CAR.w - BEAM.w) / 2, '94%')}
            style={carAt(scene.x, scene.y, scene.a, 2)}
          />
        </div>
      );
    }

    const mask = touch && !scene ? 'none' : masks.length ? masks.join(', ') : 'linear-gradient(transparent, transparent)';
    // Anchored by the bottom edge so a card taller than expected grows upward, never into its car.
    const popupStyle = (id: PopupId) => {
      const p = popups.find((q) => q.id === id)!;
      return `left: ${p.rect.left}px; bottom: ${h - p.rect.bottom}px; width: ${p.w}px; min-height: ${p.h}px;`;
    };
    const inert = !!game;

    return (
      <div
        ref={(el) => { this.root = el; }}
        class="lot"
        tabIndex={-1}
        role={game ? 'application' : undefined}
        aria-label={game ? 'Driving game. Arrow keys or WASD to drive, Space to drift, Escape to exit.' : undefined}
        onPointerMove={this.move}
        onPointerDown={this.move}
        onPointerLeave={this.leave}
        onKeyDown={this.keyDown}
        onKeyUp={this.keyUp}
        onBlur={this.blur}
        style={`cursor: ${game || touch ? 'default' : 'crosshair'}; touch-action: ${game ? 'none' : 'manipulation'};`}
      >
        {beams}

        <div class="hello" style={`-webkit-mask-image: ${mask}; mask-image: ${mask};`}>
          <h1>Hello</h1>
        </div>

        {road}

        <div aria-hidden="true">{cars}</div>

        {objects}

        {mounted && (
          <>
            <button
              type="button"
              class={`popup card${shown('maze') ? ' shown' : ''}`}
              style={popupStyle('maze')}
              onClick={this.openProject}
              aria-haspopup="dialog"
              inert={inert}
            >
              <img src={card.image.src} width={card.image.width} height={card.image.height} alt="" />
              <span class="card-text">
                <span class="card-title">{card.title}</span>
                <span class="card-desc">{card.description}</span>
                <span class="card-open">Open project →</span>
              </span>
            </button>
            <button
              type="button"
              class={`popup play${shown('play') ? ' shown' : ''}`}
              style={popupStyle('play')}
              onClick={this.startGame}
              aria-label="Play the driving game"
              inert={inert}
            >
              <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M8 5v14l11-7z" fill="#2b2d2f" />
              </svg>
            </button>
          </>
        )}

        {racing && (
          <>
            <div class="hud">
              <strong class="lap">Lap {game.lap}</strong>
              <strong class="clock">{lapSec(game.lapTime)}</strong>
              <span class="dim">Best {game.best != null ? lapSec(game.best) : '—'}</span>
              <span class="dim">
                Score <strong style="color: var(--text);">{game.score}</strong>
              </span>
              <button type="button" class="btn" onClick={this.exitGame}>Exit</button>
            </div>
            <div class="notes">
              {game.toast && <div class="toast">{game.toast}</div>}
              {game.combo > 0 && <div class="drift">+{game.combo} drift</div>}
              {!touch && <div class="hint" style={`opacity: ${game.raceTime < 5 ? 1 : 0};`}>Arrows or WASD to drive · Space to drift · Esc to exit</div>}
            </div>
          </>
        )}

        {racing && touch && (
          <>
            <div class="pad pad-left">
              {this.pad('left', 'Steer left', '', <svg viewBox="0 0 24 24"><path d="M15 4 7 12l8 8" /></svg>)}
              {this.pad('right', 'Steer right', '', <svg viewBox="0 0 24 24"><path d="m9 4 8 8-8 8" /></svg>)}
            </div>
            <div class="pad pad-right">
              {this.pad('hand', 'Drift', 'drift-btn', 'Drift')}
              <div class="pad-row">
                {this.pad('down', 'Brake', '', 'Brake')}
                {this.pad('up', 'Gas', 'gas', 'Gas')}
              </div>
            </div>
          </>
        )}
      </div>
    );
  }
}
