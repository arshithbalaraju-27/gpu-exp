/**
 * svg.js — SVG path math + the M2 trace helper
 * (docs/2d-architecture.md §4.3).
 *
 * Pinned API:
 *   pathLength(path)  -> number          total length of an SVGPathElement
 *   pathPointAt(path, t) -> { x, y }     point at fraction t (0..1), clamped
 *   tracePath(path, opts) -> StreamHandle moving dot along the path
 *
 * DOM-free discipline (hard constraint #5): pathLength / pathPointAt are
 * pure delegating math — testable in Node against any mock exposing
 * getTotalLength / getPointAtLength (the exact surface real
 * SVGPathElements provide). tracePath renders only behind DOM guards and
 * shares the stream state machine from ./motion.js (no cycle: svg imports
 * motion, motion never imports svg).
 */

import { createStreamModel } from './motion.js';

/** Total length of an SVG path (0 when the geometry is unavailable). */
export function pathLength(path) {
  if (!path || typeof path.getTotalLength !== 'function') return 0;
  try {
    const len = path.getTotalLength();
    return Number.isFinite(len) && len >= 0 ? len : 0;
  } catch (_) { return 0; }
}

/** The {x, y} point at fraction t (0..1) along the path; t is clamped. */
export function pathPointAt(path, t) {
  const frac = Math.min(1, Math.max(0, Number(t) || 0));
  if (!path || typeof path.getPointAtLength !== 'function') return { x: 0, y: 0 };
  try {
    const p = path.getPointAtLength(frac * pathLength(path));
    return { x: p.x, y: p.y };
  } catch (_) { return { x: 0, y: 0 }; }
}

/**
 * M2 helper: a dot tracing an SVG path. Fires onTick(t, point) as the dot
 * travels and onComplete per completed traversal.
 *
 * Under reduced motion the start AND end states render statically (plus a
 * '→' direction arrow) and onTick reports both immediately; transport calls
 * complete packets instantly — Step stays the primary mode (§3.6).
 *
 * @param {SVGPathElement} path
 * @param {{ color?: string, duration?: number, reducedMotion?: boolean,
 *            onTick?: (t: number, point: {x: number, y: number}) => void,
 *            onComplete?: () => void, radius?: number }} [opts]
 * @returns StreamHandle { play, pause, step(n?), reset, dispose }
 */
export function tracePath(path, opts = {}) {
  const model = createStreamModel({
    duration: opts.duration,
    reducedMotion: opts.reducedMotion,
    onCycle: opts.onComplete,
  });
  const reduced = model.reduced;
  const onTick = typeof opts.onTick === 'function' ? opts.onTick : null;
  const emit = (t) => { if (onTick) onTick(t, pathPointAt(path, t)); };

  // Render layer (browser only; Node runs the model against mock paths).
  const svg = (typeof document !== 'undefined' && path && path.ownerSVGElement &&
               typeof path.ownerSVGElement.appendChild === 'function')
    ? path.ownerSVGElement : null;
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const color = opts.color || '';
  const made = [];
  let dot = null;
  if (svg) {
    dot = document.createElementNS(SVG_NS, 'circle');
    dot.setAttribute('class', 'two-d-trace-dot');
    dot.setAttribute('r', String(opts.radius || 4));
    dot.setAttribute('fill', color);
    dot.style.color = color; // currentColor drives the CSS glow
    svg.appendChild(dot);
    made.push(dot);
    if (reduced) {
      for (const [cls, t] of [['two-d-packet-start', 0], ['two-d-packet-end', 1]]) {
        const p = pathPointAt(path, t);
        const c = document.createElementNS(SVG_NS, 'circle');
        c.setAttribute('class', cls);
        c.setAttribute('r', '3');
        c.setAttribute('fill', color);
        c.setAttribute('cx', String(p.x));
        c.setAttribute('cy', String(p.y));
        svg.appendChild(c);
        made.push(c);
      }
      // static direction arrow at the path midpoint, aimed along the tangent
      const a = pathPointAt(path, 0.49), b = pathPointAt(path, 0.51), m = pathPointAt(path, 0.5);
      const deg = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
      const txt = document.createElementNS(SVG_NS, 'text');
      txt.setAttribute('class', 'two-d-packet-arrow');
      txt.setAttribute('fill', color);
      txt.setAttribute('text-anchor', 'middle');
      txt.setAttribute('dominant-baseline', 'central');
      txt.setAttribute('x', String(m.x));
      txt.setAttribute('y', String(m.y));
      txt.setAttribute('transform', 'rotate(' + deg + ' ' + m.x + ' ' + m.y + ')');
      txt.textContent = '→';
      svg.appendChild(txt);
      made.push(txt);
    }
  }

  const place = (t) => {
    if (!dot) return;
    const p = pathPointAt(path, t);
    dot.setAttribute('cx', String(p.x));
    dot.setAttribute('cy', String(p.y));
  };

  // Static start + end states reported immediately (§3.6), then transport.
  if (reduced) { emit(0); emit(1); }
  place(model.t);

  let raf = 0, lastTs = 0, disposed = false;
  const stopLoop = () => {
    if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf);
    raf = 0; lastTs = 0;
  };
  const frame = (ts) => {
    if (disposed || raf === 0) return;
    if (lastTs) model.tick(ts - lastTs);
    lastTs = ts;
    emit(model.t);
    place(model.t);
    raf = requestAnimationFrame(frame);
  };

  return {
    play() {
      model.play();
      emit(model.t);
      place(model.t);
      if (!reduced && model.playing && svg && typeof requestAnimationFrame === 'function' && !raf) {
        raf = requestAnimationFrame(frame);
      }
    },
    pause() { model.pause(); stopLoop(); },
    step(n = 1) { model.step(n); emit(model.t); place(model.t); },
    reset() { model.reset(); emit(model.t); place(model.t); },
    dispose() {
      disposed = true;
      stopLoop();
      model.pause();
      for (const el of made) {
        try { if (el.remove) el.remove(); else if (el.parentNode) el.parentNode.removeChild(el); } catch (_) { /* gone */ }
      }
      made.length = 0;
    },
  };
}
