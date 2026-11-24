/**
 * two-d-core.test.js — Node coverage for the engine/two-d foundation
 * (docs/2d-architecture.md §4): core.js, motion.js, svg.js, deeplink.js,
 * and the palette plumbing of ComponentCtx.
 *
 * Zero external deps: node:test + node:assert. DOM-dependent layers are
 * exercised through the DOM-free model layer or minimal stub elements
 * (plain objects with array classLists / getAttribute+setAttribute), the
 * same discipline as the engine/sim tests.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  initPage,
  registerComponent,
  getComponent,
  listComponentNames,
  clearComponents,
} from '../engine/two-d/core.js';
import {
  packetStream,
  morph,
  focusIn,
  layoutShift,
  createStreamModel,
  planMorph,
  planFocus,
  planShift,
} from '../engine/two-d/motion.js';
import { pathLength, pathPointAt, tracePath } from '../engine/two-d/svg.js';
import { SILICON_LINKS, siliconLink } from '../engine/two-d/deeplink.js';
import { PALETTE, SEM, dim } from '../engine/palette.js';

/* ---------- tiny element stubs (jsdom-free) ---------- */

function stubEl(attrs = {}) {
  const store = { ...attrs };
  return {
    classList: [], // plain array — the engine helpers support both shapes
    getAttribute: (k) => (k in store ? store[k] : null),
    setAttribute: (k, v) => { store[k] = String(v); },
    style: { vars: {}, setProperty(k, v) { this.vars[k] = v; } },
  };
}

const mockPath = () => ({
  getTotalLength: () => 100,
  getPointAtLength: (l) => ({ x: l, y: 100 - l }),
});

/* ================= core.js ================= */

test('core: initPage returns a PageHandle with the pinned methods', () => {
  const page = initPage();
  assert.equal(typeof page.reveal, 'function');
  assert.equal(typeof page.registerComponent, 'function');
  assert.equal(typeof page.scanComponents, 'function');
  assert.equal(typeof page.onMotionPref, 'function');
  assert.equal(typeof page.dispose, 'function');
  assert.equal(typeof page.reducedMotion, 'boolean');
  page.dispose();
});

test('core: reducedMotion defaults from boot (false in Node) and can be pinned', () => {
  assert.equal(initPage().reducedMotion, false);
  assert.equal(initPage({ reducedMotion: true }).reducedMotion, true);
  assert.equal(initPage({ reducedMotion: false }).reducedMotion, false);
});

test('core: registerComponent populates the module-level registry', () => {
  clearComponents();
  const init = () => {};
  registerComponent('x.test-1', init);
  assert.equal(getComponent('x.test-1'), init);
  assert.ok(listComponentNames().includes('x.test-1'));
  assert.equal(getComponent('x.test-404'), null);
  clearComponents();
  assert.deepEqual(listComponentNames(), []);
});

test('core: scanComponents wires [data-td] elements through the registry', () => {
  clearComponents();
  const seen = [];
  registerComponent('x.greet', (el, ctx) => { seen.push([el, ctx]); });
  const a = stubEl({ 'data-td': 'x.greet' });
  const b = stubEl({ 'data-td': 'x.unregistered' }); // skipped silently
  const c = stubEl({ 'data-td': 'x.greet' });
  const root = { querySelectorAll: (sel) => (sel === '[data-td]' ? [a, b, c] : []) };

  const page = initPage();
  const found = page.scanComponents(root);
  assert.equal(seen.length, 2);
  assert.equal(found.length, 2);
  assert.equal(found[0], a);
  assert.equal(found[1], c);
  const ctx = seen[0][1];
  assert.equal(typeof ctx.onMotionPref, 'function');
  assert.equal(typeof ctx.reducedMotion, 'boolean');
  page.dispose();
  clearComponents();
});

test('core: ctx.onMotionPref actually subscribes through the real page (regression)', () => {
  clearComponents();
  let ctx = null;
  registerComponent('x.motion', (_el, c) => { ctx = c; });
  const el = stubEl({ 'data-td': 'x.motion' });
  const root = { querySelectorAll: () => [el] };

  const page = initPage({ reducedMotion: true });
  page.scanComponents(root);
  assert.ok(ctx, 'component initializer ran and captured ctx');

  // Regression: makeComponentCtx forwards to initPage's *internal* page
  // object, which must carry onMotionPref — the glossary stream hit this as
  // a live TypeError (page.onMotionPref is not a function) because only the
  // returned PageHandle had the method.
  const calls = [];
  const off = ctx.onMotionPref((r) => calls.push(r));
  assert.equal(typeof off, 'function');
  assert.deepEqual(calls, [true]); // fires immediately with the pinned pref
  off();
  page.dispose();
  clearComponents();
});

test('core: scanComponents returns [] without a DOM root', () => {
  const page = initPage();
  assert.deepEqual(page.scanComponents(), []);
  assert.deepEqual(page.scanComponents(null), []);
  page.dispose();
});

test('core: ComponentCtx exposes PALETTE / SEM / dim from engine/palette.js', () => {
  clearComponents();
  let ctx = null;
  registerComponent('x.pal', (_el, c) => { ctx = c; });
  const el = stubEl({ 'data-td': 'x.pal' });
  const root = { querySelectorAll: () => [el] };
  initPage().scanComponents(root);

  assert.equal(ctx.palette, PALETTE);
  assert.equal(ctx.sem, SEM);
  assert.equal(ctx.dim, dim);
  assert.equal(ctx.palette.green, '#76b900');
  assert.equal(ctx.palette.cyan, '#35d0ff');
  assert.equal(ctx.palette.ink, '#e8eef7');
  assert.equal(ctx.sem.compute, PALETTE.green);
  assert.equal(ctx.sem.stall, PALETTE.red);
  assert.equal(ctx.dim('#76b900'), dim('#76b900'));
  clearComponents();
});

test('core: onMotionPref fires immediately with the current value and unsubscribes', () => {
  const page = initPage();
  const calls = [];
  const off = page.onMotionPref((r) => calls.push(r));
  assert.equal(typeof off, 'function');
  assert.deepEqual(calls, [false]); // current value at subscribe time (Node: false)
  off();
  off(); // idempotent
  const off2 = page.onMotionPref(() => {});
  off2();
  page.dispose();
});

test('core: dispose is idempotent and stops motion callbacks', () => {
  const page = initPage({ reducedMotion: true });
  let n = 0;
  page.onMotionPref(() => { n += 1; });
  assert.equal(n, 1); // fired once at subscribe
  page.dispose();
  page.dispose(); // idempotent
  const late = page.onMotionPref(() => { n += 1; });
  assert.equal(typeof late, 'function');
  late();
  assert.equal(n, 1); // a disposed page never fires
});

test('core: reveal applies the M1 entry-focus classes (reduced → instant)', () => {
  const page = initPage({ reducedMotion: true });
  const el = stubEl();
  page.reveal(el);
  assert.ok(el.classList.includes('two-d-entry-focus'));
  assert.ok(el.classList.includes('two-d-in'));
  assert.ok(el.classList.includes('two-d-reduced')); // §3.6 instant appear
  page.dispose();
});

test('core: reveal on a non-reduced page still reveals (no rAF in Node → instant)', () => {
  const page = initPage();
  const el = stubEl();
  page.reveal(el);
  assert.ok(el.classList.includes('two-d-entry-focus'));
  assert.ok(el.classList.includes('two-d-in'));
  page.dispose();
});

/* ================= motion.js ================= */

test('motion: packetStream returns a StreamHandle with the pinned transport', () => {
  const h = packetStream({
    path: { from: { x: 0, y: 0 }, to: { x: 10, y: 10 } },
    color: PALETTE.green,
  });
  assert.equal(typeof h.play, 'function');
  assert.equal(typeof h.pause, 'function');
  assert.equal(typeof h.step, 'function');
  assert.equal(typeof h.reset, 'function');
  assert.equal(typeof h.dispose, 'function');
  h.dispose();
});

test('motion: packetStream step(n) advances n packets (model-only in Node)', () => {
  let done = 0;
  const h = packetStream({
    path: { from: { x: 0, y: 0 }, to: { x: 10, y: 0 } },
    color: PALETTE.cyan,
    onComplete: () => { done += 1; },
  });
  h.play();
  assert.equal(done, 0); // play only starts the travel; no time has passed
  h.pause();
  h.step(3);
  assert.equal(done, 3);
  h.step(); // step() defaults to 1
  assert.equal(done, 4);
  h.reset();
  h.step(0);
  assert.equal(done, 4);
  h.dispose(); // idempotent teardown
  h.dispose();
});

test('motion: packetStream under reduced motion cuts straight to the end state', () => {
  let done = 0;
  const h = packetStream({
    path: { from: { x: 0, y: 0 }, to: { x: 10, y: 0 } },
    color: PALETTE.green,
    reducedMotion: true,
    onComplete: () => { done += 1; },
  });
  h.play();
  assert.equal(done, 1); // §3.6: play() completes one packet instantly
  h.step(2);
  assert.equal(done, 3); // Step stays the primary mode
  h.reset();
  h.dispose();
});

test('motion: createStreamModel tick/step/reset math (DOM-free)', () => {
  const cyc = [];
  const m = createStreamModel({ duration: 1000, onCycle: () => cyc.push(1) });
  assert.equal(m.playing, false);
  assert.equal(m.t, 0);
  assert.equal(m.reduced, false);

  m.play();
  assert.equal(m.playing, true);
  m.tick(250);
  assert.equal(m.t, 0.25);
  m.tick(250);
  assert.equal(m.t, 0.5);
  m.tick(250);
  assert.equal(m.t, 0.75);
  m.tick(250); // wraps once, fires one cycle
  assert.equal(m.t, 0);
  assert.equal(m.cycles, 1);
  assert.equal(cyc.length, 1);

  m.pause();
  assert.equal(m.playing, false);
  m.tick(100); // paused → no advance
  assert.equal(m.t, 0);

  m.step(2);
  assert.equal(m.cycles, 3);
  assert.equal(cyc.length, 3);
  assert.equal(m.t, 0);

  m.reset();
  assert.equal(m.t, 0);
  assert.equal(m.cycles, 0);
  assert.equal(m.playing, false);
});

test('motion: createStreamModel under reduced motion never animates', () => {
  const m = createStreamModel({ duration: 1000, reducedMotion: true });
  assert.equal(m.reduced, true);
  m.play();
  assert.equal(m.playing, false); // reduced play() cuts to the end state
  assert.equal(m.t, 1);
  assert.equal(m.cycles, 1);
  m.tick(500);
  assert.equal(m.t, 1); // no animation
  m.step(2);
  assert.equal(m.cycles, 3);
  assert.equal(m.t, 0);
});

test('motion: planMorph / planFocus / planShift defaults + §3.6 reduced caps', () => {
  assert.deepEqual(planMorph('active'), {
    stateClass: 'two-d-morph--active',
    baseClass: 'two-d-morph',
    duration: 300,
    reduced: false,
  });
  assert.equal(planMorph('active', { duration: 400, reducedMotion: true }).duration, 150);
  assert.equal(planMorph('x', { duration: 100, reducedMotion: true }).duration, 100); // under the cap stays

  assert.deepEqual(planFocus(), { threshold: 0.15, once: true, reduced: false });
  assert.deepEqual(planFocus({ threshold: 2, once: false }), { threshold: 1, once: false, reduced: false });
  assert.deepEqual(planFocus({ threshold: -1 }), { threshold: 0, once: true, reduced: false });

  assert.equal(planShift().duration, 400);
  assert.equal(planShift({ duration: 500 }).duration, 500);
  assert.equal(planShift({ reducedMotion: true }).duration, 150);
  assert.equal(planShift().baseClass, 'two-d-layout-shift');
});

test('motion: morph toggles state classes on a stub element', () => {
  const el = stubEl();
  morph(el, 'warm', { reducedMotion: true });
  assert.ok(el.classList.includes('two-d-morph'));
  assert.ok(el.classList.includes('two-d-morph--warm'));
  assert.ok(el.classList.includes('two-d-reduced'));
  assert.equal(el.style.vars['--td-morph-duration'], '150ms');
  morph(el, 'cool', { reducedMotion: true }); // swaps state cleanly
  assert.ok(!el.classList.includes('two-d-morph--warm'));
  assert.ok(el.classList.includes('two-d-morph--cool'));
  assert.ok(el.classList.includes('two-d-morph'));
});

test('motion: focusIn returns an unsubscribe; reduced reveals instantly', () => {
  const el = stubEl();
  const off = focusIn(el, { reducedMotion: true });
  assert.equal(typeof off, 'function');
  assert.ok(el.classList.includes('two-d-entry-focus'));
  assert.ok(el.classList.includes('two-d-in')); // §3.6 instant appear
  assert.ok(el.classList.includes('two-d-reduced'));
  off();

  // Node: no DOM/IntersectionObserver → instant-reveal fallback
  const el2 = stubEl();
  const off2 = focusIn(el2);
  assert.ok(el2.classList.includes('two-d-in'));
  assert.equal(typeof off2, 'function');
  off2();

  const off3 = focusIn(null); // defensive
  assert.equal(typeof off3, 'function');
  off3();
});

test('motion: layoutShift toggles layout classes and remembers the previous one', () => {
  const el = stubEl();
  layoutShift(el, 'grid-2col', { reducedMotion: true });
  assert.ok(el.classList.includes('two-d-layout-shift'));
  assert.ok(el.classList.includes('grid-2col'));
  assert.equal(el.getAttribute('data-td-layout-class'), 'grid-2col');
  assert.equal(el.style.vars['--td-shift-duration'], '150ms');
  layoutShift(el, 'grid-3col', { reducedMotion: true });
  assert.ok(!el.classList.includes('grid-2col')); // previous removed
  assert.ok(el.classList.includes('grid-3col'));
  assert.equal(el.getAttribute('data-td-layout-class'), 'grid-3col');
});

/* ================= svg.js ================= */

test('svg: pathLength delegates to the path geometry', () => {
  assert.equal(pathLength(mockPath()), 100);
  assert.equal(pathLength({ getTotalLength: () => 123.4 }), 123.4);
  assert.equal(pathLength({ getTotalLength: () => -5 }), 0);
  assert.equal(pathLength({}), 0);
  assert.equal(pathLength(null), 0);
});

test('svg: pathPointAt maps t (0..1) along the path, clamped', () => {
  const path = mockPath();
  assert.deepEqual(pathPointAt(path, 0), { x: 0, y: 100 });
  assert.deepEqual(pathPointAt(path, 0.5), { x: 50, y: 50 });
  assert.deepEqual(pathPointAt(path, 1), { x: 100, y: 0 });
  assert.deepEqual(pathPointAt(path, 1.7), { x: 100, y: 0 }); // clamped up
  assert.deepEqual(pathPointAt(path, -0.5), { x: 0, y: 100 }); // clamped down
});

test('svg: tracePath returns a StreamHandle; reduced motion reports start + end', () => {
  const ticks = [];
  let done = 0;
  const h = tracePath(mockPath(), {
    color: PALETTE.amber,
    reducedMotion: true,
    onTick: (t, p) => ticks.push([t, p]),
    onComplete: () => { done += 1; },
  });
  assert.equal(typeof h.play, 'function');
  assert.equal(typeof h.pause, 'function');
  assert.equal(typeof h.step, 'function');
  assert.equal(typeof h.reset, 'function');
  assert.equal(typeof h.dispose, 'function');

  // §3.6: static start + end states reported immediately
  assert.deepEqual(ticks, [
    [0, { x: 0, y: 100 }],
    [1, { x: 100, y: 0 }],
  ]);
  h.play();
  assert.equal(done, 1); // reduced play() completes one traversal instantly
  assert.deepEqual(ticks[2], [1, { x: 100, y: 0 }]); // end state on play
  h.step(2);
  assert.equal(done, 3);
  h.reset();
  h.dispose();
});

test('svg: tracePath animated mode only completes on wraps (model discipline)', () => {
  let done = 0;
  const h = tracePath(mockPath(), {
    color: PALETTE.cyan,
    onComplete: () => { done += 1; },
  });
  h.play();
  assert.equal(done, 0); // no time has passed in Node
  h.step(2);
  assert.equal(done, 2);
  h.pause();
  h.reset();
  assert.equal(done, 2);
  h.dispose();
});

/* ================= deeplink.js ================= */

test('deeplink: SILICON_LINKS covers every 2D topic key (spec §7.1)', () => {
  const keys = [
    'hostif.cmd', 'hostif.copy', 'sm.scheduler', 'sm.warp-divergence',
    'sm.barrier', 'hbm.stack', 'l2.slice', 'sm.shared-mem-banks',
    'sm.fma', 'sm.tiles',
  ];
  for (const k of keys) {
    assert.ok(Array.isArray(SILICON_LINKS[k]), 'missing topic: ' + k);
    assert.ok(SILICON_LINKS[k].length > 0, 'empty node list: ' + k);
  }
  assert.equal(Object.keys(SILICON_LINKS).length, keys.length);
});

test('deeplink: siliconLink builds hardware.html#node= hrefs', () => {
  assert.deepEqual(siliconLink('sm.scheduler'), {
    href: 'hardware.html#node=sm.2.3.sched.0',
    label: 'See it on silicon →',
  });
  assert.equal(siliconLink('sm.fma').href, 'hardware.html#node=sm.2.3.part.1.fp32');
  assert.equal(siliconLink('l2.slice').href, 'hardware.html#node=l2.0');
  assert.equal(siliconLink('sm.warp-divergence').href, 'hardware.html#node=sm.2.3.part.1.fp32.warp');
  for (const key of Object.keys(SILICON_LINKS)) {
    assert.ok(siliconLink(key).href.startsWith('hardware.html#node='));
  }
});

test('deeplink: unknown topics return null', () => {
  assert.equal(siliconLink('nonexistent'), null);
  assert.equal(siliconLink(''), null);
  assert.equal(siliconLink(undefined), null);
});
