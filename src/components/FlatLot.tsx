import { Component, type ComponentChildren, type JSX, type TargetedKeyboardEvent, type TargetedPointerEvent } from 'preact';
import { BEAM, CAR, gridSpots, homeSpot, inBeam, popupSpots, type PopupId } from '../lib/lot';
import { newPlayer, newTraffic, noKeys, stepPlayer, stepTraffic, type Car, type KeyName, type Keys, type Player, type Traffic } from '../lib/drive';

const CAR_COLOR = '#8e9297';
/** Seconds the grid takes to fade out, and the most its stagger adds; the fade back in and the player's fade-out are quicker. */
const FADE = { out: 1.6, back: 0.6, stagger: 0.6 };
const HINT_MS = 5000;

const KEY_MAP: Record<string, KeyName> = {
  ArrowUp: 'up', w: 'up', ArrowDown: 'down', s: 'down', ArrowLeft: 'left', a: 'left', ArrowRight: 'right', d: 'right',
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
  game: boolean;
  leaving: boolean;
  hint: boolean;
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
  state: State = { mx: -9999, my: -9999, w: 1440, h: 900, found: {}, game: false, leaving: false, hint: false, mounted: false, touch: false };

  root: HTMLDivElement | null = null;
  motion: MediaQueryList | null = null;
  frame = 0;
  loop = 0;
  leaveTimer = 0;
  hintTimer = 0;
  last = 0;
  pending: Partial<State> = {};
  keys: Keys = noKeys();
  player: Player | null = null;
  traffic: Traffic | null = null;

  get reduced() {
    return this.motion?.matches ?? false;
  }

  measure = () => {
    if (!this.root) return;
    const r = this.root.getBoundingClientRect();
    const { w, h } = this.state;
    if (!r.width || !r.height || (r.width === w && r.height === h)) return;
    // Keep the player at the same relative spot, so a rotated phone does not throw it off screen.
    if (this.player) {
      this.player.x *= r.width / w;
      this.player.y *= r.height / h;
    }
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
    clearTimeout(this.hintTimer);
  }

  move = (e: PointerEv) => {
    // The touch layout stays fixed from Play until the cars are back.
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
    clearTimeout(this.hintTimer);
    cancelAnimationFrame(this.loop);
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    const { w, h } = this.state;
    const home = homeSpot(w, h);
    this.keys = noKeys();
    this.player = newPlayer(home.x, home.front + CAR.h / 2);
    this.traffic = newTraffic(Math.random);
    this.last = performance.now();
    this.setState({ found: {}, leaving: false, game: true, hint: true });
    this.hintTimer = window.setTimeout(() => this.setState({ hint: false }), HINT_MS);
    this.root?.focus({ preventScroll: true });
    this.loop = requestAnimationFrame(this.tick);
  };

  exitGame = () => {
    cancelAnimationFrame(this.loop);
    clearTimeout(this.leaveTimer);
    clearTimeout(this.hintTimer);
    this.keys = noKeys();
    this.setState({ game: false, leaving: true, hint: false, mx: -9999, my: -9999, found: {} }, () =>
      this.root?.querySelector<HTMLButtonElement>('.play')?.focus({ preventScroll: true }),
    );
    this.leaveTimer = window.setTimeout(() => {
      this.player = this.traffic = null;
      this.setState({ leaving: false });
    }, this.reduced ? 0 : (FADE.back + FADE.stagger) * 1000 + 100);
  };

  tick = (now: number) => {
    const { player, traffic } = this;
    if (!player || !traffic || !this.state.game) return;
    // The first frame's timestamp can predate the click that started the loop.
    const dt = Math.max(0, Math.min(3, (now - this.last) / (1000 / 60)));
    this.last = now;
    stepPlayer(player, this.keys, dt, this.state.w, this.state.h, traffic.cars);
    stepTraffic(traffic, player, this.state.w, this.state.h, dt, Math.random);
    this.forceUpdate();
    this.loop = requestAnimationFrame(this.tick);
  };

  keyDown = (e: KeyEv) => {
    if (!this.state.game) return;
    if (e.key === 'Escape') return this.exitGame();
    const k = KEY_MAP[e.key] ?? KEY_MAP[e.key.toLowerCase()];
    if (!k || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    this.keys[k] = true;
  };

  keyUp = (e: KeyEv) => {
    const k = KEY_MAP[e.key] ?? KEY_MAP[e.key.toLowerCase()];
    if (k) this.keys[k] = false;
  };

  /** Focus leaving the lot or anything in it (the Exit button, another window) would swallow the key-up. */
  release = () => {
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

  render({ card }: Props, { mx, my, w, h, found, game, leaving, hint, mounted, touch }: State) {
    const scene = game || leaving;
    const reduced = this.reduced;
    const popups = mounted ? popupSpots(w, h, touch) : [];
    const shown = (id: PopupId) => !scene && (touch || !!found[id]);
    const litSpots = new Set(popups.filter((p) => shown(p.id)).map((p) => p.spot));

    const cars: JSX.Element[] = [];
    const beams: JSX.Element[] = [];
    const masks: string[] = [];

    if (mounted) {
      const spots = gridSpots(w, h);
      const home = homeSpot(w, h);
      const reach = Math.max(...spots.map((s) => Math.hypot(s.x - home.x, s.front - home.front)));

      for (const spot of spots) {
        const { x, front } = spot;
        const isHome = spot === home;
        const lit = !scene && (litSpots.has(spot) || inBeam(spot, mx, my));

        let tx = 0, rot = 0;
        const d = Math.hypot(mx - x, my - (front + CAR.h / 2));
        if (!scene && !touch && !reduced && !lit && d < 75) {
          const push = 1 - d / 75;
          const side = mx > x ? -1 : 1;
          tx = side * push * 34;
          rot = side * push * 10;
        }

        // The grid fades out with a stagger by distance from the home car, which the player takes over, and back in the same way.
        const delay = isHome ? 0 : (Math.hypot(x - home.x, front - home.front) / reach) * FADE.stagger;
        const fade = game
          ? isHome ? 'opacity 0s' : `opacity ${FADE.out}s ease-in-out ${delay.toFixed(2)}s`
          : `opacity ${FADE.back}s ease ${delay.toFixed(2)}s`;

        if (lit) {
          beams.push(<div aria-hidden="true" style={beamStyle(x - BEAM.w / 2, '', front - BEAM.h + 6)} />);
          masks.push(`radial-gradient(ellipse ${BEAM.w * 0.42}px ${BEAM.h * 0.5}px at ${x}px ${front - BEAM.h * 0.4}px, #000 55%, transparent 100%)`);
        }

        cars.push(
          <CarBody
            color={CAR_COLOR}
            lamp={lit ? '#fff6d8' : '#c3c6ca'}
            style={`left: ${x - CAR.w / 2}px; top: ${front}px; width: ${CAR.w}px; height: ${CAR.h}px; opacity: ${game ? 0 : 1}; transform: translateX(${tx}px) rotate(${rot}deg); transition: transform .45s cubic-bezier(.2,.8,.2,1), ${fade};`}
          />,
        );
      }
    }

    const carAt = (c: Car, z: number) =>
      `left: 0; top: 0; width: ${CAR.w}px; height: ${CAR.h}px; transform: translate(${(c.x - CAR.w / 2).toFixed(1)}px, ${(c.y - CAR.h / 2).toFixed(1)}px) rotate(${c.a}rad); z-index: ${z}; opacity: ${game ? 1 : 0}; transition: ${game ? 'none' : `opacity ${FADE.back}s`};`;

    const { player, traffic } = this;
    const road =
      scene && player && traffic ? (
        <div aria-hidden="true" class="layer">
          {traffic.cars.map((c) => (
            <CarBody color={CAR_COLOR} lamp="#c3c6ca" style={carAt(c, 1)} />
          ))}
          <CarBody color={CAR_COLOR} lamp="#fff6d8" beam={beamStyle((CAR.w - BEAM.w) / 2, '94%')} style={carAt(player, 2)} />
        </div>
      ) : null;

    const mask = touch && !scene ? 'none' : masks.length ? masks.join(', ') : 'linear-gradient(transparent, transparent)';
    // Anchored by the bottom edge so a card taller than expected grows upward, never into its car.
    const popupStyle = (id: PopupId) => {
      const p = popups.find((q) => q.id === id)!;
      return `left: ${p.rect.left}px; bottom: ${h - p.rect.bottom}px; width: ${p.w}px; min-height: ${p.h}px;`;
    };
    const inert = game;

    return (
      <div
        ref={(el) => { this.root = el; }}
        class="lot"
        tabIndex={-1}
        role={game ? 'application' : undefined}
        aria-label={game ? 'Free driving. Arrow keys or WASD to drive, Escape to exit.' : undefined}
        onPointerMove={this.move}
        onPointerDown={this.move}
        onPointerLeave={this.leave}
        onKeyDown={this.keyDown}
        onKeyUp={this.keyUp}
        onFocusOut={this.release}
        style={`cursor: ${game || touch ? 'default' : 'crosshair'}; touch-action: ${game ? 'none' : 'manipulation'};`}
      >
        {beams}

        <div class="hello" style={`-webkit-mask-image: ${mask}; mask-image: ${mask};`}>
          <h1>Hello</h1>
        </div>

        <div aria-hidden="true">{cars}</div>

        {road}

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
              aria-label="Drive around the lot"
              inert={inert}
            >
              <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M8 5v14l11-7z" fill="#2b2d2f" />
              </svg>
            </button>
          </>
        )}

        {game && (
          <>
            <button type="button" class="btn exit" onClick={this.exitGame}>Exit</button>
            <div class="hint" style={`opacity: ${hint ? 1 : 0};`}>{touch ? 'Use the buttons to drive' : 'Arrows or WASD to drive · Esc to exit'}</div>
          </>
        )}

        {game && touch && (
          <>
            <div class="pad pad-left">
              {this.pad('left', 'Steer left', '', <svg viewBox="0 0 24 24"><path d="M15 4 7 12l8 8" /></svg>)}
              {this.pad('right', 'Steer right', '', <svg viewBox="0 0 24 24"><path d="m9 4 8 8-8 8" /></svg>)}
            </div>
            <div class="pad pad-right">
              {this.pad('down', 'Brake', '', 'Brake')}
              {this.pad('up', 'Gas', 'gas', 'Gas')}
            </div>
          </>
        )}
      </div>
    );
  }
}
