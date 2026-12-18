/* ============================================================
   diagrams.test.js — behavior tests for assets/diagrams.js.

   diagrams.js is a classic browser script (no modules, no build),
   so this file boots it against a ~90-line fake DOM: just enough
   Element / event / rAF surface for GPUFlow, GPUScrubber, GPUStep.

   What is pinned here (the engine has no other tests):
     - scrubber timeline math, heuristics of locate(), seek, loop,
       non-loop ending, speed cycle + nearest-snap, dt clamp,
       pointer seek (incl. zero-width guard), destroy;
     - GPUFlow pulse: --flow-dur math, pause, dynamic paths, destroy;
     - GPUFlow bindCode: bidirectional .lit, child-move tolerance,
       idempotent binding, unbind;
     - GPUStep.machine: order, on(), next() wrap, empty-state guard.
   ============================================================ */

import test, { before } from 'node:test';
import assert from 'node:assert/strict';

/* ------------------------------------------------------------- *
   Micro-DOM
 * ------------------------------------------------------------- */

function makeStyle() {
  return {
    setProperty(name, value) { this[name] = String(value); },
    removeProperty(name) { delete this[name]; },
    getPropertyValue(name) { return this[name] == null ? '' : String(this[name]); },
  };
}

class FakeElement {
  constructor(tag) {
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.attrs = new Map();
    this.classes = new Set();
    this.listeners = new Map();
    this.style = makeStyle();
    this.textContent = '';
    this._innerHTML = '';
    this.rect = { left: 0, top: 0, width: 200, height: 8 };
  }

  get className() { return [...this.classes].join(' '); }
  set className(value) {
    this.classes = new Set(String(value).split(/\s+/).filter(Boolean));
  }

  get innerHTML() { return this._innerHTML; }
  set innerHTML(value) { this._innerHTML = String(value); }

  get classList() {
    const classes = this.classes;
    return {
      add: (...names) => names.forEach((n) => classes.add(n)),
      remove: (...names) => names.forEach((n) => classes.delete(n)),
      contains: (name) => classes.has(name),
      toggle: (name, force) => {
        const on = force === undefined ? !classes.has(name) : !!force;
        if (on) classes.add(name); else classes.delete(name);
        return on;
      },
    };
  }

  setAttribute(name, value) {
    if (name === 'class') { this.className = value; return; }
    this.attrs.set(name, String(value));
  }

  getAttribute(name) {
    if (name === 'class') return this.className || null;
    return this.attrs.has(name) ? this.attrs.get(name) : null;
  }

  appendChild(child) { child.parentNode = this; this.children.push(child); return child; }

  removeChild(child) {
    this.children = this.children.filter((c) => c !== child);
    child.parentNode = null;
    return child;
  }

  matches(selector) {
    if (selector.startsWith('.')) return this.classes.has(selector.slice(1));
    const attr = selector.match(/^\[([\w-]+)\]$/);
    if (attr) return this.attrs.has(attr[1]);
    return false;
  }

  closest(selector) {
    for (let node = this; node; node = node.parentNode) {
      if (node.matches && node.matches(selector)) return node;
    }
    return null;
  }

  contains(node) {
    for (let n = node; n; n = n.parentNode) if (n === this) return true;
    return false;
  }

  querySelectorAll(selector) {
    const found = [];
    const visit = (node) => {
      for (const child of node.children) {
        if (child.matches && child.matches(selector)) found.push(child);
        visit(child);
      }
    };
    visit(this);
    return found;
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }

  removeEventListener(type, fn) {
    const list = this.listeners.get(type) || [];
    this.listeners.set(type, list.filter((f) => f !== fn));
  }

  dispatch(type, extra = {}) {
    const event = {
      type,
      target: this,
      relatedTarget: null,
      pointerId: 1,
      clientX: 0,
      preventDefault() {},
      ...extra,
    };
    // mouseover/mouseout/focusin/focusout bubble in a real DOM
    for (let node = this; node; node = node.parentNode) {
      for (const fn of [...(node.listeners.get(type) || [])]) fn(event);
    }
    return event;
  }

  getBoundingClientRect() { return this.rect; }
  setPointerCapture() {}
}

const raf = { next: 1, queue: new Map() };
const clock = { now: 0 };
const doc = {
  createElement: (tag) => new FakeElement(tag),
  querySelector: () => null,
};

before(async () => {
  globalThis.window = globalThis;
  globalThis.document = doc;
  globalThis.getComputedStyle = (el) => ({ getPropertyValue: (k) => el.style.getPropertyValue(k) });
  globalThis.requestAnimationFrame = (fn) => {
    const id = raf.next++;
    raf.queue.set(id, fn);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => { raf.queue.delete(id); };
  await import('../assets/diagrams.js');
});

/** Drain the rAF queue once, as the browser would with this timestamp. */
function frame(ms) {
  clock.now = ms;
  const pending = [...raf.queue.values()];
  raf.queue.clear();
  for (const fn of pending) fn(ms);
}

/** Advance playback in realistic 50 ms frames (the engine clamps dt to 100 ms). */
function advance(ms) {
  const end = clock.now + ms;
  while (clock.now < end) {
    frame(Math.min(end, clock.now + 50));
  }
}

const el = (tag = 'div') => new FakeElement(tag);

/** Build a scrubber host + a spy timeline that records every `at` call. */
function harness(timeline, opts = {}) {
  const calls = [];
  const host = el('div');
  const steps = timeline.map((step, index) => ({
    label: step.label || `step ${index}`,
    dur: step.dur,
    at: (t01, i, g) => calls.push({ t01, i, g }),
  }));
  const ctrl = window.GPUScrubber.create(host, steps, opts);
  const [btnPlay, btnBack, btnFwd, btnSpeed, track] = ctrl.el.children;
  return { host, ctrl, calls, btnPlay, btnBack, btnFwd, btnSpeed, track };
}

/* ------------------------------------------------------------- *
   GPUScrubber — creation contract
 * ------------------------------------------------------------- */

test('scrubber: rejects a missing container or an empty timeline', () => {
  assert.equal(window.GPUScrubber.create(null, [{ label: 'a', dur: 1 }]), null);
  assert.equal(window.GPUScrubber.create(el(), []), null);
  assert.equal(window.GPUScrubber.create(el(), null), null);
});

test('scrubber: builds the transport, boots at step 0, defaults to 1×', () => {
  const h = harness([{ label: 'fetch', dur: 1 }, { label: 'issue', dur: 2 }]);
  assert.equal(h.host.children.length, 1);
  assert.equal(h.ctrl.el.className, 'scrub');
  assert.equal(h.ctrl.el.getAttribute('role'), 'group');
  assert.equal(h.btnSpeed.textContent, '1×');
  assert.equal(h.btnPlay.getAttribute('aria-label'), 'Play');
  assert.equal(h.track.getAttribute('aria-valuenow'), '0');
  assert.equal(h.track.getAttribute('aria-valuetext'), 'fetch');
  assert.deepEqual(h.calls, [{ t01: 0, i: 0, g: 0 }]);
});

test('scrubber: non-positive durations normalize to 1s, exact boundaries advance', () => {
  const h = harness([{ label: 'a', dur: 0 }, { label: 'b', dur: -3 }]);
  h.ctrl.seek(0.25); // total 2 → 0.5s → step 0, t01 = 0.5
  assert.deepEqual(h.calls[h.calls.length - 1], { t01: 0.5, i: 0, g: 0.25 });
  h.ctrl.seek(0.5); // exactly at the boundary → the NEXT step starts at t01 = 0
  assert.deepEqual(h.calls[h.calls.length - 1], { t01: 0, i: 1, g: 0.5 });
});

/* ------------------------------------------------------------- *
   GPUScrubber — transport
 * ------------------------------------------------------------- */

test('scrubber: play advances the clock, steps switch, at() gets t01 within the step', () => {
  const h = harness([{ label: 'a', dur: 1 }, { label: 'b', dur: 1 }]);
  const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-6,
    `expected ${expected}, got ${actual}`);
  h.ctrl.play();
  frame(clock.now);
  advance(500);   // 0.5s done → step a at 0.5
  near(h.calls[h.calls.length - 1].t01, 0.5);
  near(h.calls[h.calls.length - 1].g, 0.25);
  advance(500);   // 1.0s done → step b at 0.0
  assert.equal(h.calls[h.calls.length - 1].i, 1);
  near(h.calls[h.calls.length - 1].t01, 0);
  near(h.calls[h.calls.length - 1].g, 0.5);
  h.ctrl.pause();
  assert.equal(h.btnPlay.getAttribute('aria-label'), 'Play');
});

test('scrubber: a stalled tab cannot fast-forward the whole timeline (dt clamp)', () => {
  const h = harness([{ label: 'a', dur: 10 }]);
  h.ctrl.play();
  frame(clock.now);
  frame(60000); // tab was hidden for a minute
  const last = h.calls[h.calls.length - 1];
  assert.ok(last.g <= 0.011, `expected ≤0.011 of the timeline, got ${last.g}`);
  h.ctrl.pause();
});

test('scrubber: loop wraps to step 0; non-loop stops at the end', () => {
  const loop = harness([{ label: 'a', dur: 1 }, { label: 'b', dur: 1 }], { loop: true });
  loop.ctrl.play();
  frame(clock.now);
  advance(2050); // past total 2s → wraps
  const gs = loop.calls.map((call) => call.g);
  assert.ok(gs.some((g, i) => i > 0 && gs[i - 1] > 0.9 && g === 0),
    `playhead never wrapped: ${gs.slice(-6).join(', ')}`);
  assert.equal(loop.track.getAttribute('aria-valuetext'), 'a');
  loop.ctrl.pause();

  const once = harness([{ label: 'a', dur: 1 }, { label: 'b', dur: 1 }]);
  once.ctrl.play();
  frame(clock.now);
  advance(5000);
  assert.equal(once.track.getAttribute('aria-valuenow'), '100');
  assert.equal(once.btnPlay.getAttribute('aria-label'), 'Play');
  assert.deepEqual(once.calls[once.calls.length - 1], { t01: 1, i: 1, g: 1 });
});

test('scrubber: play() after the end replays from the top', () => {
  const h = harness([{ label: 'a', dur: 1 }]);
  h.ctrl.seek(1);
  h.ctrl.play();
  frame(clock.now);
  assert.equal(h.calls[h.calls.length - 1].g, 0);
  h.ctrl.pause();
});

test('scrubber: seek is clamped, idempotent and NaN-safe', () => {
  const h = harness([{ label: 'a', dur: 2 }]);
  h.ctrl.seek(2);
  assert.equal(h.track.getAttribute('aria-valuenow'), '100');
  h.ctrl.seek(-1);
  assert.equal(h.track.getAttribute('aria-valuenow'), '0');
  const before = h.calls.length;
  h.ctrl.seek(NaN);
  h.ctrl.seek(Infinity);
  assert.equal(h.calls.length, before, 'non-finite seeks are ignored');
});

test('scrubber: speed() cycles 1× → 2× → 4× → 0.25× → 0.5× → 1×', () => {
  const h = harness([{ label: 'a', dur: 1 }]);
  const label = () => h.btnSpeed.textContent;
  h.ctrl.speed();
  assert.equal(label(), '2×');
  h.ctrl.speed();
  assert.equal(label(), '4×');
  h.ctrl.speed();
  assert.equal(label(), '0.25×');
  h.ctrl.speed();
  assert.equal(label(), '0.5×');
  h.ctrl.speed();
  assert.equal(label(), '1×');
});

test('scrubber: speed(v) snaps to the nearest available rate', () => {
  const h = harness([{ label: 'a', dur: 1 }]);
  h.ctrl.speed(1.8);
  assert.equal(h.btnSpeed.textContent, '2×');
  h.ctrl.speed(100);
  assert.equal(h.btnSpeed.textContent, '4×');
  h.ctrl.speed(0); // invalid → cycles from 4×
  assert.equal(h.btnSpeed.textContent, '0.25×');
});

test('scrubber: back/fwd jump to phase boundaries', () => {
  const h = harness([{ label: 'a', dur: 1 }, { label: 'b', dur: 1 }, { label: 'c', dur: 1 }]);
  h.ctrl.seek(0.5);   // step b start
  h.btnBack.dispatch('click');
  assert.equal(h.calls[h.calls.length - 1].i, 1);
  assert.equal(h.calls[h.calls.length - 1].t01, 0);
  h.btnFwd.dispatch('click');
  assert.deepEqual(h.calls[h.calls.length - 1], { t01: 0, i: 2, g: 2 / 3 });
  h.btnFwd.dispatch('click');
  assert.equal(h.track.getAttribute('aria-valuenow'), '100');
});

test('scrubber: phase-boundary seeks never stick on float round-trip undershoot', () => {
  // For these durations (bounds[2] = 4, total = 7.4), (bounds[2]/total)*total
  // = 3.9999999999999996. Without boundary snapping, step-forward re-lands in
  // the PREVIOUS phase locate() bucket and the Next button sticks forever.
  const h = harness([{ label: 'a', dur: 1.6 }, { label: 'b', dur: 2.4 }, { label: 'c', dur: 1.8 }, { label: 'd', dur: 1.6 }]);
  h.btnFwd.dispatch('click'); // phase b start (bounds[1] = 1.6)
  assert.equal(h.calls[h.calls.length - 1].i, 1);
  h.btnFwd.dispatch('click'); // phase c start (bounds[2] = 4)
  assert.equal(h.calls[h.calls.length - 1].i, 2, 'must not re-land in phase 1');
  assert.equal(h.calls[h.calls.length - 1].t01, 0);
  h.btnFwd.dispatch('click'); // phase d start
  assert.equal(h.calls[h.calls.length - 1].i, 3);
});

test('scrubber: step-forward wraps to the top on looping timelines', () => {
  // At the last phase, bounds[steps.length]/total = 1 → locate() buckets back
  // into the final phase, so Next used to stick at the end forever even with
  // loop:true (loop only governed autoplay). Looping scrubbers cycle: the
  // Next click taken FROM the last phase restarts the timeline at phase 0.
  const h = harness([{ label: 'a', dur: 1 }, { label: 'b', dur: 1 }], { loop: true });
  h.btnFwd.dispatch('click'); // advance to phase b
  assert.equal(h.calls[h.calls.length - 1].i, 1);
  h.btnFwd.dispatch('click'); // taken from the last phase → wrap to phase a
  assert.equal(h.calls[h.calls.length - 1].i, 0, 'Next from the last phase must wrap to phase 0 when loop is on');
  assert.equal(h.calls[h.calls.length - 1].t01, 0);
  assert.equal(h.track.getAttribute('aria-valuetext'), 'a');
  h.btnFwd.dispatch('click'); // and the cycle continues
  assert.equal(h.calls[h.calls.length - 1].i, 1);
});

test('scrubber: step-forward still stops at the end when loop is off', () => {
  const h = harness([{ label: 'a', dur: 1 }, { label: 'b', dur: 1 }]);
  h.btnFwd.dispatch('click'); // phase b
  h.btnFwd.dispatch('click'); // park at the end — no wrap without loop
  h.btnFwd.dispatch('click');
  assert.equal(h.calls[h.calls.length - 1].i, 1, 'non-looping timelines stay parked at the last phase');
  assert.equal(h.calls[h.calls.length - 1].t01, 1);
});

test('scrubber: pointer seek maps clientX onto the track; a zero-width track is ignored', () => {
  const h = harness([{ label: 'a', dur: 1 }]);
  h.track.rect = { left: 10, top: 0, width: 200, height: 8 };
  h.track.dispatch('pointerdown', { clientX: 110 });
  assert.equal(h.track.getAttribute('aria-valuenow'), '50');
  h.track.dispatch('pointerup');

  h.track.rect = { left: 0, top: 0, width: 0, height: 0 };
  h.track.dispatch('pointerdown', { clientX: 999 });
  assert.equal(h.track.getAttribute('aria-valuenow'), '50', 'no NaN / no jump');
});

test('scrubber: opt-in prevStep makes Back leave the current phase', () => {
  // Narration readers asked for a real previous-phase button: by default Back
  // only restarts the current phase; prevStep:true walks back one phase when
  // already sitting at a phase start (first press mid-phase still restarts it).
  const h = harness([{ label: 'a', dur: 1 }, { label: 'b', dur: 1 }, { label: 'c', dur: 1 }], { prevStep: true });
  h.btnFwd.dispatch('click'); // phase b
  h.btnFwd.dispatch('click'); // phase c
  h.btnBack.dispatch('click'); // at phase-c start → previous phase (b)
  assert.equal(h.calls[h.calls.length - 1].i, 2 - 1, 'Back from a phase start must step to the previous phase');
  assert.equal(h.calls[h.calls.length - 1].t01, 0);
  h.ctrl.seek(0.5); // mid phase b (b spans t01 0.333–0.667)
  h.btnBack.dispatch('click'); // mid-phase → restart current phase
  assert.equal(h.calls[h.calls.length - 1].i, 1, 'mid-phase Back restarts the current phase');
  assert.equal(h.calls[h.calls.length - 1].t01, 0);
  h.btnBack.dispatch('click'); // at phase-b start → phase a
  assert.equal(h.calls[h.calls.length - 1].i, 0);
  h.btnBack.dispatch('click'); // at phase-a start → clamped, stays
  assert.equal(h.calls[h.calls.length - 1].i, 0);
});

test('scrubber: onPhase fires on init, on steps, and on seeks — but not redundantly', () => {
  const seen = [];
  // prevStep so Back genuinely changes phase (default Back only restarts it)
  const h = harness([{ label: 'a', dur: 1 }, { label: 'b', dur: 1 }], { prevStep: true, onPhase: (i, step) => seen.push([i, step.label]) });
  assert.deepEqual(seen[0], [0, 'a'], 'fires once on init for the first phase');
  h.btnFwd.dispatch('click');
  assert.deepEqual(seen[seen.length - 1], [1, 'b'], 'fires on step-forward');
  h.btnBack.dispatch('click');
  assert.equal(seen[seen.length - 1][0], 0, 'fires on backward navigation');
  h.btnBack.dispatch('click'); // at phase-a start, clamped — no phase change
  assert.equal(seen.length, 3, 'does not refire when the phase has not changed');
});

test('scrubber: a throwing setPointerCapture never breaks pointer seeking', () => {
  const h = harness([{ label: 'a', dur: 1 }]);
  h.track.setPointerCapture = () => { throw new Error('detached pointer'); };
  h.track.rect = { left: 0, top: 0, width: 100, height: 8 };
  h.track.dispatch('pointerdown', { clientX: 50 });
  assert.equal(h.track.getAttribute('aria-valuenow'), '50', 'seek still applied despite the capture failure');
});

test('scrubber: arrow keys nudge, space toggles, destroy unmounts and stops', () => {
  const h = harness([{ label: 'a', dur: 1 }]);
  h.track.dispatch('keydown', { key: 'ArrowRight' });
  assert.equal(h.track.getAttribute('aria-valuenow'), '2');
  h.track.dispatch('keydown', { key: 'ArrowLeft' });
  assert.equal(h.track.getAttribute('aria-valuenow'), '0');

  h.ctrl.el.dispatch('keydown', { code: 'Space' });
  assert.equal(h.btnPlay.getAttribute('aria-label'), 'Pause');
  h.ctrl.el.dispatch('keydown', { code: 'Space' });
  assert.equal(h.btnPlay.getAttribute('aria-label'), 'Play');

  h.ctrl.destroy();
  assert.equal(h.host.children.length, 0);
  assert.equal(h.ctrl.el.parentNode, null);
});

test('scrubber: autoplay starts playback; reduced motion would keep it paused', () => {
  const h = harness([{ label: 'a', dur: 1 }], { autoplay: true, label: 'Fig. demo' });
  assert.equal(h.ctrl.el.getAttribute('aria-label'), 'Fig. demo');
  assert.equal(h.btnPlay.getAttribute('aria-label'), 'Pause');
  h.ctrl.pause();
});

test('scrubber: jumpToPhase seeks directly to any phase boundary and clamps out-of-range indices', () => {
  const h = harness([{ label: 'load', dur: 1 }, { label: 'sync', dur: 2 }, { label: 'compute', dur: 1 }]);
  assert.equal(h.ctrl.jumpToPhase(2), 2);
  assert.equal(h.calls[h.calls.length - 1].i, 2);
  assert.equal(h.calls[h.calls.length - 1].t01, 0);
  assert.equal(h.ctrl.jumpToPhase(-5), 0);
  assert.equal(h.calls[h.calls.length - 1].i, 0);
  assert.equal(h.ctrl.jumpToPhase(99), 2);
  assert.equal(h.calls[h.calls.length - 1].i, 2);
});

test('scrubber: renders phase boundary tick marks and data-role hooks for native labels', () => {
  const h = harness([{ label: 'a', dur: 1 }, { label: 'b', dur: 3 }, { label: 'c', dur: 4 }]);
  const ticks = h.track.querySelectorAll('.scrub-tick');
  assert.equal(ticks.length, 2);
  assert.equal(ticks[0].style.left, '12.50%');
  assert.equal(ticks[1].style.left, '50.00%');
  assert.equal(h.btnPlay.getAttribute('data-role'), 'play');
  assert.equal(h.btnBack.getAttribute('data-role'), 'back');
  assert.equal(h.btnFwd.getAttribute('data-role'), 'fwd');
  assert.equal(h.btnSpeed.getAttribute('data-role'), 'speed');
});

/* ------------------------------------------------------------- *
   GPUFlow.pulse
 * ------------------------------------------------------------- */

function svgWithFlows() {
  const svg = el('svg');
  const a = el('path');
  a.className = 'flow';
  a.setAttribute('data-dur', '2');
  const b = el('path');
  b.className = 'flow';
  svg.appendChild(a);
  svg.appendChild(b);
  return { svg, a, b };
}

test('pulse: null target returns null', () => {
  assert.equal(window.GPUFlow.pulse(null), null);
});

test('pulse: sets --flow-dur from data-dur / speed and keeps one controller', () => {
  const { svg, a, b } = svgWithFlows();
  const ctrl = window.GPUFlow.pulse(svg, { speed: 2, paused: false });
  assert.equal(a.style['--flow-dur'], '1.000s');
  assert.equal(b.style['--flow-dur'], '0.600s'); // 1.2s fallback
  assert.equal(a.style.animationPlayState, 'running');

  assert.equal(window.GPUFlow.pulse(svg, { speed: 1 }), ctrl, 'same controller');
  assert.equal(a.style['--flow-dur'], '2.000s');
  ctrl.destroy();
  assert.equal(a.style['--flow-dur'], undefined);
});

test('pulse: pause/play flip animation-play-state; new .flow paths join in', () => {
  const { svg, a } = svgWithFlows();
  const ctrl = window.GPUFlow.pulse(svg, { paused: false });
  ctrl.pause();
  assert.equal(a.style.animationPlayState, 'paused');

  const late = el('path');
  late.className = 'flow';
  svg.appendChild(late);
  ctrl.play();
  assert.equal(late.style.animationPlayState, 'running');
  assert.ok(late.style['--flow-dur']);
});

/* ------------------------------------------------------------- *
   GPUFlow.bindCode
 * ------------------------------------------------------------- */

function bindFixture() {
  const diagram = el('svg');
  const shape = el('rect');
  shape.setAttribute('data-bind', 'idx');
  diagram.appendChild(shape);

  const code = el('pre');
  const token = el('code');
  token.setAttribute('data-bind', 'idx');
  code.appendChild(token);
  return { diagram, shape, code, token };
}

test('bindCode: hover and focus light the paired element both ways', () => {
  const { diagram, shape, code, token } = bindFixture();
  window.GPUFlow.bindCode(diagram, code);

  token.dispatch('mouseover');
  assert.equal(shape.classList.contains('lit'), true);
  shape.dispatch('mouseover');
  assert.equal(token.classList.contains('lit'), true);

  token.dispatch('focusin');
  token.dispatch('focusout');
  assert.equal(shape.classList.contains('lit'), false);
});

test('bindCode: moving between children of the same token does not unlight it', () => {
  const { diagram, shape, code, token } = bindFixture();
  const inner = el('span');
  token.appendChild(inner);
  window.GPUFlow.bindCode(diagram, code);

  token.dispatch('mouseover');
  token.dispatch('mouseout', { relatedTarget: inner });
  assert.equal(shape.classList.contains('lit'), true);
  token.dispatch('mouseout', { relatedTarget: null });
  assert.equal(shape.classList.contains('lit'), false);
});

test('bindCode: binding is idempotent, null-safe, and returns a real unbind', () => {
  const { diagram, shape, code, token } = bindFixture();
  const unbind = window.GPUFlow.bindCode(diagram, code);
  const again = window.GPUFlow.bindCode(diagram, code);
  again(); // no-op: must not remove the first binding

  token.dispatch('mouseover');
  assert.equal(shape.classList.contains('lit'), true);
  token.dispatch('mouseout');

  unbind();
  token.dispatch('mouseover');
  assert.equal(shape.classList.contains('lit'), false, 'listeners are gone after unbind');

  const noop = window.GPUFlow.bindCode(null, null);
  assert.equal(typeof noop, 'function');
  noop();
});

test('flow.bindCode: click locks highlight on both sides and toggles off cleanly', () => {
  const diagram = new FakeElement('svg');
  const shape = new FakeElement('g');
  shape.setAttribute('data-bind', 'tile');
  diagram.appendChild(shape);

  const code = new FakeElement('pre');
  const token = new FakeElement('span');
  token.setAttribute('data-bind', 'tile');
  code.appendChild(token);

  const unbind = window.GPUFlow.bindCode(diagram, code);
  token.dispatch('click');
  assert.equal(shape.classList.contains('lit'), true);
  assert.equal(token.classList.contains('lit'), true);

  // mouseout does not clear a locked binding
  token.dispatch('mouseout');
  assert.equal(shape.classList.contains('lit'), true);

  // clicking again toggles the lock off
  token.dispatch('click');
  assert.equal(shape.classList.contains('lit'), false);
  assert.equal(token.classList.contains('lit'), false);
  unbind();
});

/* ------------------------------------------------------------- *
   GPUStep.machine
 * ------------------------------------------------------------- */

test('machine: go/get/on fire only on real transitions', () => {
  const seen = [];
  const m = window.GPUStep.machine(['fetch', 'issue', 'execute'], 'fetch');
  m.on('issue', (name) => seen.push(name));
  assert.equal(m.get(), 'fetch');
  assert.equal(m.go('fetch'), 'fetch', 'same-state go is a no-op');
  assert.deepEqual(seen, []);
  assert.equal(m.go('issue'), 'issue');
  assert.deepEqual(seen, ['issue']);
  assert.deepEqual(m.order, ['fetch', 'issue', 'execute']);
});

test('machine: next walks the declared order and wraps', () => {
  const m = window.GPUStep.machine(['a', 'b', 'c'], 'a');
  assert.equal(m.next(), 'b');
  assert.equal(m.next(), 'c');
  assert.equal(m.next(), 'a');
});

test('machine: object form derives order from keys; initial defaults to the first', () => {
  const m = window.GPUStep.machine({ load: 1, sync: 2, compute: 3 });
  assert.deepEqual(m.order, ['load', 'sync', 'compute']);
  assert.equal(m.get(), 'load');
});

test('machine: an empty state list fails loudly', () => {
  assert.throws(() => window.GPUStep.machine([]), /at least one state/);
  assert.throws(() => window.GPUStep.machine(), /at least one state/);
});
