/**
 * motion.js — the four motion primitives of the 2D chapter language
 * (docs/2d-architecture.md §3.4 / §4.2).
 *
 *   M2 packetStream — a colored pulse traveling an SVG path or a point pair.
 *   M3 morph        — CSS class state-morph with an eased transition.
 *   M1 focusIn      — IntersectionObserver-driven entry-focus reveal.
 *   M4 layoutShift  — CSS grid/transform layout transition.
 *
 * Pinned API (§4.2):
 *   packetStream(opts) -> StreamHandle { play, pause, step(n?), reset, dispose }
 *   morph(el, toState, opts?)
 *   focusIn(el, opts?) -> unsubscribe
 *   layoutShift(el, toClass, opts?)
 *
 * DOM-free model layer (hard constraint #5): createStreamModel and the
 * plan* functions are pure and Node-testable; the DOM wrappers only touch
 * the document behind `typeof document` guards. Reduced-motion semantics
 * per §3.6: under reduced motion play() cuts straight to the end state
 * (start + end shown statically with a direction arrow), transitions cap
 * at a 150ms crossfade, and step() keeps working — Step is the primary
 * mode. Colors arrive from the caller (engine/palette.js values); the
 * preference comes from ../boot.js, never reimplemented.
 */

import { prefersReducedMotion } from '../boot.js';

/* ------------------------------------------------------------------ *
 * DOM-free model layer
 * ------------------------------------------------------------------ */

/**
 * The stream state machine behind packetStream / tracePath. `t` is the
 * traveling head (0..1); each wrap = one completed packet (cycle), which
 * fires onCycle exactly once.
 */
export function createStreamModel(opts = {}) {
  const rawDuration = Number(opts.duration);
  const duration = rawDuration > 0 ? rawDuration : 1000;
  const reduced = opts.reducedMotion === true;
  const onCycle = typeof opts.onCycle === 'function' ? opts.onCycle : null;
  const s = { playing: false, t: 0, cycles: 0 };
  const fire = () => { if (onCycle) onCycle(); };
  return {
    get playing() { return s.playing; },
    get t() { return s.t; },
    get cycles() { return s.cycles; },
    get reduced() { return reduced; },
    play() {
      if (reduced) { s.t = 1; s.cycles += 1; s.playing = false; fire(); return; }
      s.playing = true;
    },
    pause() { s.playing = false; },
    /** Advance by simulated time (the browser rAF loop supplies real dt). */
    tick(dtMs) {
      if (!s.playing || reduced) return;
      s.t += Math.max(0, dtMs) / duration;
      while (s.t >= 1) { s.t -= 1; s.cycles += 1; fire(); }
    },
    /** Advance n discrete packets (Step transport; primary reduced-motion mode). */
    step(n = 1) {
      const count = Math.max(0, Math.floor(Number(n) || 0));
      for (let i = 0; i < count; i++) { s.cycles += 1; fire(); }
      s.t = 0;
    },
    reset() { s.playing = false; s.t = 0; s.cycles = 0; },
  };
}

/** M3 planner: state class + duration. Reduced caps at the §3.6 crossfade. */
export function planMorph(toState, opts = {}) {
  const raw = Number(opts.duration);
  const base = raw > 0 ? raw : 300;
  const reduced = opts.reducedMotion === true;
  return {
    stateClass: 'two-d-morph--' + String(toState),
    baseClass: 'two-d-morph',
    duration: reduced ? Math.min(base, 150) : base,
    reduced,
  };
}

/** M1 planner: entry-focus threshold/once/instants. */
export function planFocus(opts = {}) {
  const raw = Number(opts.threshold);
  const threshold = opts.threshold == null ? 0.15
    : (Number.isFinite(raw) ? Math.min(1, Math.max(0, raw)) : 0.15);
  return {
    threshold,
    once: opts.once !== false,
    reduced: opts.reducedMotion === true,
  };
}

/** M4 planner: layout-shift duration. Reduced caps at the §3.6 crossfade. */
export function planShift(opts = {}) {
  const raw = Number(opts.duration);
  const base = raw > 0 ? raw : 400;
  const reduced = opts.reducedMotion === true;
  return {
    baseClass: 'two-d-layout-shift',
    duration: reduced ? Math.min(base, 150) : base,
    reduced,
  };
}

/* ------------------------------------------------------------------ *
 * class/style helpers — DOMTokenList or plain-array stubs (Node tests)
 * ------------------------------------------------------------------ */

function classAdd(el, cls) {
  const cl = el.classList;
  if (!cl) return;
  if (typeof cl.add === 'function') { cl.add(cls); return; }
  if (Array.isArray(cl) && !cl.includes(cls)) cl.push(cls);
}

function classRemove(el, cls) {
  const cl = el.classList;
  if (!cl) return;
  if (typeof cl.remove === 'function') { cl.remove(cls); return; }
  if (Array.isArray(cl)) { const i = cl.indexOf(cls); if (i >= 0) cl.splice(i, 1); }
}

function classListAll(el) {
  const cl = el.classList;
  if (!cl) return [];
  if (Array.isArray(cl)) return cl.slice();
  try { return Array.from(cl); } catch (_) { return []; }
}

function setVar(el, name, value) {
  const st = el.style;
  if (st && typeof st.setProperty === 'function') st.setProperty(name, value);
}

/* ------------------------------------------------------------------ *
 * M3 morph / M1 focusIn / M4 layoutShift
 * ------------------------------------------------------------------ */

/**
 * M3: morph an element to a named state via class toggling + transition.
 * Removes any previous two-d-morph--* state, adds two-d-morph--<toState>.
 */
export function morph(el, toState, opts = {}) {
  if (!el || typeof el !== 'object') return;
  const plan = planMorph(toState, { ...opts, reducedMotion: opts.reducedMotion ?? prefersReducedMotion() });
  for (const cls of classListAll(el)) {
    if (cls.indexOf('two-d-morph--') === 0) classRemove(el, cls);
  }
  classAdd(el, plan.baseClass);
  classAdd(el, plan.stateClass);
  if (plan.reduced) classAdd(el, 'two-d-reduced'); // CSS: 150ms crossfade only
  setVar(el, '--td-morph-duration', plan.duration + 'ms');
}

/**
 * M1: IntersectionObserver-driven entry-focus reveal.
 * Under reduced motion (or without IO) the element appears instantly.
 *
 * @param {Element} el
 * @param {{ threshold?: number, once?: boolean, reducedMotion?: boolean }} [opts]
 * @returns {() => void} unsubscribe
 */
export function focusIn(el, opts = {}) {
  const plan = planFocus({ ...opts, reducedMotion: opts.reducedMotion ?? prefersReducedMotion() });
  if (!el || typeof el !== 'object') return () => {};
  classAdd(el, 'two-d-entry-focus');
  if (plan.reduced) classAdd(el, 'two-d-reduced');
  // Reduced motion, no DOM, or no IntersectionObserver: instant appear (§3.6).
  if (plan.reduced || typeof document === 'undefined' || typeof IntersectionObserver === 'undefined') {
    classAdd(el, 'two-d-in');
    return () => {};
  }
  let io = new IntersectionObserver((entries) => {
    let visible = false;
    for (const e of entries) if (e.isIntersecting) visible = true;
    if (visible) {
      classAdd(el, 'two-d-in');
      if (plan.once) io.disconnect();
    } else if (!plan.once) {
      classRemove(el, 'two-d-in');
    }
  }, { threshold: plan.threshold });
  io.observe(el);
  return () => { io.disconnect(); io = null; };
}

/**
 * M4: transition an element to a new layout class (grid/transform). The
 * previous shift class (tracked on data-td-layout-class) is removed so
 * repeated calls swap cleanly.
 */
export function layoutShift(el, toClass, opts = {}) {
  if (!el || typeof el !== 'object' || typeof toClass !== 'string' || !toClass) return;
  const plan = planShift({ ...opts, reducedMotion: opts.reducedMotion ?? prefersReducedMotion() });
  let prev = null;
  try { prev = el.getAttribute('data-td-layout-class'); } catch (_) { prev = null; }
  if (prev && prev !== toClass) classRemove(el, prev);
  classAdd(el, plan.baseClass);
  classAdd(el, toClass);
  if (plan.reduced) classAdd(el, 'two-d-reduced'); // CSS: 150ms crossfade only
  setVar(el, '--td-shift-duration', plan.duration + 'ms');
  try { el.setAttribute('data-td-layout-class', toClass); } catch (_) { /* stub */ }
}

/* ------------------------------------------------------------------ *
 * M2 packetStream
 * ------------------------------------------------------------------ */

const SVG_NS = 'http://www.w3.org/2000/svg';

function lerp(a, b, t) { return a + (b - a) * t; }

/**
 * Resolve where a packet pulse can render. Returns null in Node (no DOM)
 * or when no render target is reachable — the stream then runs model-only,
 * which is exactly what the Node tests exercise.
 */
function resolveTarget(opts) {
  if (typeof document === 'undefined') return null;
  const path = opts.path;
  if (path && typeof path.getTotalLength === 'function' &&
      path.ownerSVGElement && typeof path.ownerSVGElement.appendChild === 'function') {
    return { kind: 'svg-path', path, parent: path.ownerSVGElement };
  }
  if (path && path.from && path.to) {
    const mount = opts.mount || null;
    if (mount && typeof mount.createElementNS === 'function') {
      return { kind: 'svg-points', parent: mount, from: path.from, to: path.to };
    }
    if (mount && typeof mount.appendChild === 'function') {
      return { kind: 'div-points', parent: mount, from: path.from, to: path.to };
    }
  }
  return null;
}

function targetPoint(target, t) {
  const frac = Math.min(1, Math.max(0, t));
  if (target.kind === 'svg-path') {
    // Note: svg.js#pathPointAt does the same math; duplicated locally here
    // so motion.js and svg.js never import each other in a cycle.
    const p = target.path.getPointAtLength(frac * target.path.getTotalLength());
    return { x: p.x, y: p.y };
  }
  return { x: lerp(target.from.x, target.to.x, frac), y: lerp(target.from.y, target.to.y, frac) };
}

function makeDot(target, cls, color, r) {
  if (target.kind === 'div-points') {
    const d = document.createElement('div');
    d.className = cls;
    d.style.background = color;
    d.style.color = color; // currentColor drives the CSS glow
    target.parent.appendChild(d);
    return d;
  }
  const c = document.createElementNS(SVG_NS, 'circle');
  c.setAttribute('class', cls);
  c.setAttribute('r', String(r));
  c.setAttribute('fill', color);
  c.style.color = color;
  target.parent.appendChild(c);
  return c;
}

function place(el, kind, p) {
  if (kind === 'div-points') {
    el.style.left = p.x + 'px';
    el.style.top = p.y + 'px';
  } else {
    el.setAttribute('cx', String(p.x));
    el.setAttribute('cy', String(p.y));
  }
}

/** Static '→' direction indicator — reduced motion shows start + end + arrow (§3.6). */
function makeArrow(target, color) {
  let mid, deg;
  if (target.kind === 'svg-path') {
    // Sit on the path itself, aimed along the local tangent.
    const a = targetPoint(target, 0.49);
    const b = targetPoint(target, 0.51);
    mid = targetPoint(target, 0.5);
    deg = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI;
  } else {
    const p0 = targetPoint(target, 0), p1 = targetPoint(target, 1);
    mid = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
    deg = Math.atan2(p1.y - p0.y, p1.x - p0.x) * 180 / Math.PI;
  }
  if (target.kind === 'div-points') {
    const a = document.createElement('div');
    a.className = 'two-d-packet-arrow';
    a.textContent = '→';
    a.style.color = color;
    a.style.left = mid.x + 'px';
    a.style.top = mid.y + 'px';
    a.style.transform = 'translate(-50%, -50%) rotate(' + deg + 'deg)';
    target.parent.appendChild(a);
    return a;
  }
  const t = document.createElementNS(SVG_NS, 'text');
  t.setAttribute('class', 'two-d-packet-arrow');
  t.setAttribute('fill', color);
  t.setAttribute('text-anchor', 'middle');
  t.setAttribute('dominant-baseline', 'central');
  t.setAttribute('x', String(mid.x));
  t.setAttribute('y', String(mid.y));
  t.setAttribute('transform', 'rotate(' + deg + ' ' + mid.x + ' ' + mid.y + ')');
  t.textContent = '→';
  target.parent.appendChild(t);
  return t;
}

/**
 * M2: a colored packet pulse traveling an SVG path (an SVGPathElement) or a
 * from→to point pair (rendered inside `opts.mount` — an SVGSVGElement in
 * user units, or any positioned element in pixels). Without a DOM the
 * stream runs model-only, which is how Node tests drive it.
 *
 * Under reduced motion: start + end markers render statically with a
 * direction arrow; play() completes one packet instantly (§3.6).
 *
 * @param {{ path: (SVGPathElement|{from:{x:number,y:number},to:{x:number,y:number}}),
 *           color: string, duration?: number, reducedMotion?: boolean,
 *           onComplete?: () => void, mount?: Element, radius?: number }} opts
 * @returns StreamHandle
 */
export function packetStream(opts = {}) {
  const model = createStreamModel({
    duration: opts.duration,
    reducedMotion: opts.reducedMotion,
    onCycle: opts.onComplete,
  });
  const reduced = model.reduced;
  const color = opts.color || '';
  const target = resolveTarget(opts);
  const made = [];
  let pulse = null;
  if (target) {
    pulse = makeDot(target, 'two-d-packet', color, opts.radius || 5);
    made.push(pulse);
    if (reduced) {
      made.push(makeDot(target, 'two-d-packet-start', color, 3));
      made.push(makeDot(target, 'two-d-packet-end', color, 3));
      made.push(makeArrow(target, color));
    }
  }

  let raf = 0, lastTs = 0, disposed = false;
  const stopLoop = () => {
    if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf);
    raf = 0; lastTs = 0;
  };
  const sync = () => { if (pulse) place(pulse, target.kind, targetPoint(target, model.t)); };
  const frame = (ts) => {
    if (disposed || raf === 0) return;
    if (lastTs) model.tick(ts - lastTs);
    lastTs = ts;
    sync();
    raf = requestAnimationFrame(frame);
  };
  const startLoop = () => {
    if (reduced || !target || raf || typeof requestAnimationFrame !== 'function') return;
    raf = requestAnimationFrame(frame);
  };

  sync(); // initial static position (t = 0)

  return {
    play() { model.play(); sync(); startLoop(); },
    pause() { model.pause(); stopLoop(); },
    step(n = 1) { model.step(n); sync(); },
    reset() { model.reset(); sync(); },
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
