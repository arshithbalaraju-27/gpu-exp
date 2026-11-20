import test from 'node:test';
import assert from 'node:assert/strict';

import { DepthScroll, pickPrimaryChild } from '../engine/tree/scroll.js';
import {
  pathSegments,
  ascendLevels,
  buildSiblingChips,
  createBreadcrumbModel,
  createBreadcrumbView,
} from '../engine/tree/breadcrumb.js';
import { TreeNavigator } from '../engine/tree/navigation.js';
import tweens from '../engine/tween.js';

/* ------------------------------------------------------------------ helpers */

const DT = 1 / 60;
function run(spring, seconds, dt = DT) {
  const n = Math.round(seconds / dt);
  for (let i = 0; i < n; i++) spring.update(dt);
}
function collect(spring, ev) {
  const out = [];
  spring.on(ev, (p) => out.push(p));
  return out;
}

/* -------------------------------------------------------------- spring core */

test('spring: zero-overshoot step response, t90 within 100–140ms', () => {
  const s = new DepthScroll();
  s.setRange(-10, 10);
  s.feed(500); // +1 depth unit
  let max = -Infinity;
  let t90 = null;
  let frames = 0;
  for (let i = 0; i < 180; i++) {
    s.update(DT);
    frames++;
    max = Math.max(max, s.getDepth());
    if (t90 === null && s.getDepth() >= 0.9) t90 = frames * DT * 1000;
  }
  assert.ok(max <= 1 + 1e-9, `overshoot: max=${max}`);
  assert.ok(t90 !== null, 'reached 90%');
  assert.ok(t90 >= 100 && t90 <= 140, `t90=${t90}ms outside 100–140`);
  assert.ok(Math.abs(s.getDepth() - 1) < 0.01, 'settled at target');
});

test('spring: reverse input flips position direction within one update', () => {
  const s = new DepthScroll();
  s.setRange(-10, 10);
  s.feed(600); // target +1.2, moving up
  run(s, 5 * DT);
  const x0 = s.getDepth();
  const v0 = s.getVelocity();
  assert.ok(v0 > 0, 'moving downward (deeper) before reversal');
  s.feed(-1200); // hard reverse: target -1.2
  s.update(DT); // single update
  assert.ok(s.getDepth() < x0, 'position moved back after one update');
  assert.ok(s.getVelocity() <= 0, 'velocity no longer fights the user');
  run(s, 1.5);
  assert.ok(s.getDepth() < 0, 'continued to the reversed target');
  assert.ok(Math.abs(s.getDepth() - s.getTarget()) < 0.01, 'settled');
});

test('spring: settle event fires once per rest cycle', () => {
  const s = new DepthScroll();
  const settles = collect(s, 'settle');
  s.feed(500);
  run(s, 2);
  assert.equal(settles.length, 1);
  assert.equal(settles[0].level, 1);
  assert.ok(Math.abs(settles[0].depth - 1) < 0.02);
  run(s, 1);
  assert.equal(settles.length, 1, 'no duplicate settle while at rest');
});

test('crossings: boundary crossing fires exactly once', () => {
  const s = new DepthScroll();
  s.setRange(-5, 5);
  const crosses = collect(s, 'cross');
  s.feed(249); // 0.498 — just under the boundary
  run(s, 1);
  assert.equal(crosses.length, 0);
  s.feed(2); // 0.502 — just over
  run(s, 1);
  assert.equal(crosses.length, 1);
  assert.equal(crosses[0].dir, +1);
  assert.equal(crosses[0].level, 1);
  assert.equal(s.getLevel(), 1);
});

test('crossings: jitter at the boundary does not flap', () => {
  const s = new DepthScroll();
  s.setRange(-5, 5);
  const crosses = collect(s, 'cross');
  s.feed(252); // 0.504 — just past the boundary
  run(s, 1);
  assert.equal(crosses.length, 1);
  // ±0.02-depth jitter (±10px) around the boundary must not re-fire
  for (let i = 0; i < 20; i++) {
    s.feed(10);
    run(s, 0.05);
    s.feed(-10);
    run(s, 0.05);
  }
  assert.equal(crosses.length, 1, 'jitter flapped the boundary');
});

test('crossings: deliberate reversal past the boundary fires the ascend', () => {
  const s = new DepthScroll();
  s.setRange(-5, 5);
  const crosses = collect(s, 'cross');
  s.feed(252);
  run(s, 1);
  assert.equal(crosses.length, 1);
  s.feed(-252); // deliberate reverse back through the boundary
  run(s, 1);
  assert.equal(crosses.length, 2);
  assert.equal(crosses[1].dir, -1);
  assert.equal(crosses[1].level, 0);
  assert.equal(s.getLevel(), 0);
});

test('crossings: multi-level scrub descends then ascends, both directions', () => {
  const s = new DepthScroll();
  s.setRange(0, 5);
  const crosses = collect(s, 'cross');
  s.feed(1500); // three levels down
  run(s, 2);
  assert.deepEqual(crosses.map((c) => c.level), [1, 2, 3]);
  assert.ok(crosses.every((c) => c.dir === +1));
  assert.equal(s.getLevel(), 3);
  assert.ok(Math.abs(s.getDepth() - 3) < 0.01, 'settled 3 deep');

  s.feed(-1500); // three levels back up
  run(s, 2);
  assert.deepEqual(crosses.map((c) => c.level), [1, 2, 3, 2, 1, 0]);
  assert.equal(s.getLevel(), 0);
  assert.ok(Math.abs(s.getDepth() - 0) < 0.01, 'settled back at root');
});

test('crossings: rapid multi-level flick fires consecutive crossings without waiting', () => {
  const s = new DepthScroll();
  s.setRange(0, 5);
  const crosses = collect(s, 'cross');
  s.feed(2500); // target 5 in one gesture
  // Fast-forward the spring with big steps: several boundaries per step.
  for (let i = 0; i < 6; i++) s.update(0.25);
  const levels = crosses.map((c) => c.level);
  assert.deepEqual(levels, [1, 2, 3, 4, 5]);
  assert.equal(s.getLevel(), 5);
});

test('resync: programmatic jump snaps spring + machine, no phantom crossings', () => {
  const s = new DepthScroll();
  s.setRange(0, 5);
  const crosses = collect(s, 'cross');
  s.feed(1500);
  run(s, 2);
  assert.equal(crosses.length, 3);
  s.resync(1);
  assert.equal(s.getDepth(), 1);
  assert.equal(s.getTarget(), 1);
  assert.equal(s.getLevel(), 1);
  assert.equal(s.getVelocity(), 0);
  run(s, 0.5);
  assert.equal(crosses.length, 3, 'resync caused phantom crossings');
});

test('reducedMotion: spring snaps instantly, crossings still run', () => {
  const s = new DepthScroll({ reducedMotion: true });
  s.setRange(0, 5);
  const crosses = collect(s, 'cross');
  s.feed(500);
  s.update(DT);
  assert.equal(s.getDepth(), 1);
  assert.equal(s.getVelocity(), 0);
  assert.equal(s.getLevel(), 1);
  assert.equal(crosses.length, 1);
});

test('range: target clamps at edges and overflow fires while pinned', () => {
  let t = 1e6; // controllable clock: overflow throttle must be testable
  const s = new DepthScroll({ now: () => t });
  s.setRange(0, 1); // leaf: [parent boundary, leaf]
  const overflows = collect(s, 'overflow');
  const crosses = collect(s, 'cross');
  s.feed(600); // clamps to 1 — mid-flight clamp is NOT overflow
  assert.equal(overflows.length, 0, 'clamped feed before arriving must not overflow');
  run(s, 1);
  assert.equal(s.getTarget(), 1);
  assert.equal(s.getLevel(), 1);
  // continued scroll-down at the leaf: throttled overflow pulses
  s.feed(200);
  s.feed(200);
  s.feed(200);
  assert.equal(overflows.length, 1, 'throttle collapsed rapid overflow pulses');
  assert.equal(overflows[0].dir, +1);
  assert.equal(overflows[0].level, 1);
  // scroll back up to the root end of the range
  s.feed(-1200);
  run(s, 1);
  assert.equal(s.getLevel(), 0);
  t += 100; // let the throttle window elapse
  s.feed(-500); // pinned at min
  assert.equal(overflows.length, 2);
  assert.equal(overflows[1].dir, -1);
});

test('feed: same-direction input keeps spring momentum (flicks feel alive)', () => {
  const s = new DepthScroll();
  s.setRange(-10, 10);
  s.feed(600);
  s.update(DT);
  const v1 = s.getVelocity();
  s.feed(600); // more downward input while already moving down
  assert.equal(s.getVelocity(), v1, 'momentum preserved for assisting input');
});

/* ---------------------------------------------------------- pickPrimaryChild */

// Camera at (0,0,10) looking down -Z. View = translate(-10 in z).
const VIEW = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -10, 1];
// Perspective fov 90°, aspect 1, near 1, far 100 (column-major).
const PROJ = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -(100 + 1) / (100 - 1), -1, 0, 0, (-2 * 100 * 1) / (1 - 100), 0];
const CAM = { matrixWorldInverse: { elements: VIEW }, projectionMatrix: { elements: PROJ } };

test('pickPrimaryChild: child nearest screen center wins', () => {
  const children = [
    { id: 'a', world: [0, 0, 0] },
    { id: 'b', world: [2, 0, 0] },
    { id: 'c', world: [-5, 0, 0] },
  ];
  assert.equal(pickPrimaryChild(children, CAM).id, 'a');
});

test('pickPrimaryChild: accepts {x,y,z} vectors and ties break to lower index', () => {
  const children = [
    { id: 'near', world: { x: 0, y: 0, z: -30 } }, // dead center, far away
    { id: 'center-too', world: [0, 0, 0] }, // dead center, close — tie
  ];
  assert.equal(pickPrimaryChild(children, CAM).id, 'near');
});

test('pickPrimaryChild: children behind the camera are skipped', () => {
  const children = [
    { id: 'behind', world: [0, 0, 20] },
    { id: 'visible', world: [2, 0, 0] },
  ];
  assert.equal(pickPrimaryChild(children, CAM).id, 'visible');
});

test('pickPrimaryChild: preferred (last-clicked) child overrides projection', () => {
  const children = [
    { id: 'a', world: [0, 0, 0] },
    { id: 'c', world: [-5, 0, 0] },
  ];
  assert.equal(pickPrimaryChild(children, CAM, { preferredId: 'c' }).id, 'c');
  // unknown preferredId falls back to nearest-center
  assert.equal(pickPrimaryChild(children, CAM, { preferredId: 'zzz' }).id, 'a');
});

test('pickPrimaryChild: empty or missing input', () => {
  assert.equal(pickPrimaryChild([], CAM), null);
  assert.equal(pickPrimaryChild(null, CAM), null);
  // no camera → deterministic first-child fallback (degraded mode still drills)
  assert.deepEqual(pickPrimaryChild([{ id: 'only' }], null), { id: 'only' });
});

/* ------------------------------------------------------- breadcrumb (pure) */

const META = {
  gpu: { label: 'GPU', sem: 'compute' },
  'gpc.2': { label: 'GPC 2', sem: 'compute' },
  'sm.2.3': { label: 'SM 2.3', sem: 'data' },
  'sm.2.0': { label: 'SM 2.0', sem: 'data' },
  'sm.2.1': { label: 'SM 2.1', sem: 'data' },
};

test('breadcrumb: pathSegments builds clickable ancestor chain', () => {
  const segs = pathSegments(['gpu', 'gpc.2', 'sm.2.3'], (id) => META[id]);
  assert.equal(segs.length, 3);
  assert.deepEqual(segs.map((s) => s.label), ['GPU', 'GPC 2', 'SM 2.3']);
  assert.deepEqual(segs.map((s) => s.current), [false, false, true]);
  assert.deepEqual(segs.map((s) => s.ancestorIndex), [0, 1, 2]);
  assert.equal(segs[2].sem, 'data');
  // metaOf missing → id is the label
  const bare = pathSegments(['x', 'y']);
  assert.deepEqual(bare.map((s) => s.label), ['x', 'y']);
  assert.deepEqual(pathSegments([]), []);
  assert.deepEqual(pathSegments(null), []);
});

test('breadcrumb: ascendLevels — clicking ancestor k of n links ascends n−k', () => {
  const path = ['gpu', 'gpc.2', 'sm.2.3', 'part.1'];
  assert.equal(ascendLevels(path, 0), 3);
  assert.equal(ascendLevels(path, 1), 2);
  assert.equal(ascendLevels(path, 2), 1);
  assert.equal(ascendLevels(path, 3), 0); // current
  assert.equal(ascendLevels([], 0), 0);
});

test('breadcrumb: sibling chips flag the focused sibling', () => {
  const chips = buildSiblingChips(['sm.2.0', 'sm.2.1', 'sm.2.3'], 2, (id) => META[id]);
  assert.equal(chips.length, 3);
  assert.deepEqual(chips.map((c) => c.current), [false, false, true]);
  assert.equal(chips[2].id, 'sm.2.3');
  assert.equal(chips[1].label, 'SM 2.1');
  assert.deepEqual(buildSiblingChips(null, 0), []);
});

test('breadcrumb: model setPath/click state machine', () => {
  const m = createBreadcrumbModel();
  const segs = m.setPath(['gpu', 'gpc.2', 'sm.2.3'], (id) => META[id]);
  assert.equal(segs.length, 3);
  assert.deepEqual(m.segments().map((s) => s.id), ['gpu', 'gpc.2', 'sm.2.3']);
  assert.deepEqual(m.click(0), { levels: 2, id: 'gpu' });
  assert.deepEqual(m.click(1), { levels: 1, id: 'gpc.2' });
  assert.equal(m.click(2), null); // current segment is not clickable
  assert.equal(m.click(-1), null);
  assert.equal(m.click(99), null);
  // single-segment path: nothing to click
  m.setPath(['gpu']);
  assert.equal(m.click(0), null);
  assert.deepEqual(m.path(), ['gpu']);
});

test('breadcrumb: DOM factories import cleanly under Node (document undefined)', () => {
  const v = createBreadcrumbView({ onAscend: () => {} });
  assert.equal(v.el, null);
  assert.doesNotThrow(() => v.setSegments([]));
});

/* ------------------------------------------------------- TreeNavigator mocks */

function mockStager() {
  const calls = { drillIn: [], drillOut: 0, setFocusPath: [] };
  const cbs = {};
  return {
    calls,
    cbs,
    drillIn(id) { calls.drillIn.push(id); },
    drillOut() { calls.drillOut++; },
    setFocusPath(p) { calls.setFocusPath.push(p.slice()); },
    on(ev, cb) { cbs[ev] = cb; return () => {}; },
  };
}

function mockDirector(camera) {
  const d = {
    camera,
    mode: 'timeline',
    pose: { position: { x: 0, y: 0, z: 0 }, target: { x: 0, y: 0, z: 0 }, fov: 45 },
    flyCalls: [],
    flyToAnchor(anchor, opts) { d.flyCalls.push({ type: 'anchor', anchor, opts }); d.mode = 'rejoining'; },
    flyTo(shot, opts) { d.flyCalls.push({ type: 'to', shot, opts }); },
    enterFreeFlight() { d.mode = 'free'; },
    onModeChange(cb) { d._modeCb = cb; cb(d.mode); return () => {}; },
  };
  return d;
}

const WORLD = {
  gpu: [0, 0, 0], g0: [2, 0, 0], g1: [4, 0, 0], g2: [6, 0, 0],
  k0: [2, 2, -2], k1: [4, 2, -2],
};
function mockMachine() {
  return {
    anchorWorld: (id) => {
      const w = WORLD[id] || [0, 0, 0];
      return { x: w[0], y: w[1], z: w[2] };
    },
    anchor: () => ({ userData: { hint: { dir: [0.3, 0.6, 1], dist: 11, fov: 42 } } }),
  };
}

function mockTree() {
  const kids = { gpu: ['g0', 'g1', 'g2'], g0: ['k0', 'k1'], g1: [], g2: [] };
  const parent = { g0: 'gpu', g1: 'gpu', g2: 'gpu', k0: 'g0', k1: 'g0' };
  const meta = {
    gpu: { label: 'GPU' }, g0: { label: 'GPC 0' }, g1: { label: 'GPC 1' },
    g2: { label: 'GPC 2' }, k0: { label: 'SM 0' }, k1: { label: 'SM 1' },
  };
  return {
    rootId: 'gpu',
    childrenOf: (id) => (kids[id] || []).slice(),
    parentOf: (id) => parent[id] || null,
    pathTo: (id) => (id === 'gpu' ? ['gpu'] : id[0] === 'g' ? ['gpu', id] : ['gpu', 'g0', id]),
    anchorOf: (id) => id,
    metaOf: (id) => meta[id] || null,
  };
}

function makeNav(over = {}) {
  const stager = mockStager();
  const director = mockDirector(CAM);
  const machine = mockMachine();
  const tree = mockTree();
  const nav = new TreeNavigator(Object.assign(
    { stager, director, machine, tree, chrome: null, hud: null }, over));
  nav.attach(null);
  return { nav, stager, director, machine, tree };
}

const key = (k, target = {}) => ({ key: k, target, preventDefault() {} });
const tick = (seconds = 0.4, dt = 0.02) => {
  for (let i = 0; i < Math.ceil(seconds / dt); i++) tweens.update(dt);
};

/* ------------------------------------------------------ TreeNavigator tests */

test('navigator: attach initializes focus at root and emits focus', () => {
  const stager = mockStager();
  const director = mockDirector(CAM);
  const machine = mockMachine();
  const tree = mockTree();
  const nav = new TreeNavigator({ stager, director, machine, tree, chrome: null, hud: null });
  const seen = [];
  nav.on('focus', (f) => seen.push(f));
  nav.attach(null); // init focus emits the first focus event
  assert.deepEqual(stager.calls.setFocusPath[0], ['gpu']);
  assert.equal(director.flyCalls.length, 1);
  assert.deepEqual(nav.getPath(), ['gpu']);
  assert.deepEqual(seen.at(-1).node, { id: 'gpu', label: 'GPU' });
  assert.equal(seen.at(-1).level, 0);
  assert.equal(nav.getFocus().id, 'gpu');
});

test('navigator: keyboard ArrowDown drills the primary child', () => {
  const { nav, stager, director } = makeNav();
  nav._onKeyDown(key('ArrowDown'));
  // camera at (0,0,10) looking -Z: g0(2,0,0) is nearest center
  assert.deepEqual(stager.calls.drillIn, ['g0']);
  assert.deepEqual(nav.getPath(), ['gpu', 'g0']);
  assert.equal(director.flyCalls.length, 2); // init + drill flight
  assert.equal(director.flyCalls[1].opts.duration, 0.38);
  assert.equal(nav.scroll.getLevel(), 1, 'keyboard drill resyncs the spring level');
  // range: g0 has children → [L-1.5, L+1.5] = [-0.5, 2.5]
  nav.scroll.feed(-2000);
  assert.equal(nav.scroll.getTarget(), -0.5);
});

test('navigator: ArrowUp / Escape / Backspace ascend', () => {
  for (const k of ['ArrowUp', 'Escape', 'Backspace']) {
    const { nav, stager } = makeNav();
    nav._onKeyDown(key('ArrowDown'));
    const before = stager.calls.drillOut;
    nav._onKeyDown(key(k));
    assert.equal(stager.calls.drillOut, before + 1, k + ' ascends');
    assert.deepEqual(nav.getPath(), ['gpu']);
    assert.equal(nav.scroll.getLevel(), 0);
  }
});

test('navigator: Enter respects focused buttons (activation) but ArrowDown still drills', () => {
  const { nav, stager } = makeNav();
  nav._onKeyDown(key('Enter', { tagName: 'BUTTON' }));
  assert.equal(stager.calls.drillIn.length, 0, 'Enter on a button must activate the button');
  nav._onKeyDown(key('ArrowDown', { tagName: 'BUTTON' }));
  assert.equal(stager.calls.drillIn.length, 1, 'arrows are never hijacked by focus');
});

test('navigator: ArrowRight/Left orbits siblings and commits focus on arrival', () => {
  const { nav, stager, director } = makeNav();
  nav._onKeyDown(key('ArrowDown')); // focus g0; siblings [g0,g1,g2]
  const fliesBefore = director.flyCalls.length;
  nav._onKeyDown(key('ArrowRight'));
  tick(); // advance the 280ms rail tween to completion
  assert.deepEqual(nav.getPath(), ['gpu', 'g1'], 'orbit snap makes g1 focus');
  assert.deepEqual(stager.calls.setFocusPath.at(-1), ['gpu', 'g1']);
  assert.equal(director.flyCalls.length, fliesBefore, 'lateral orbit must not refly');
  nav._onKeyDown(key('ArrowLeft'));
  tick();
  assert.deepEqual(nav.getPath(), ['gpu', 'g0']);
  assert.equal(nav.scroll.getLevel(), 1, 'orbit stays on the same depth level');
});

test('navigator: reduced-motion orbit commits instantly, no tween', () => {
  const { nav } = makeNav({ reducedMotion: true });
  nav._onKeyDown(key('ArrowDown'));
  nav._onKeyDown(key('ArrowRight'));
  assert.deepEqual(nav.getPath(), ['gpu', 'g1'], 'committed without ticking tweens');
});

test('navigator: Space/P/./R emit scenario actions; ? and H emit chrome state', () => {
  const { nav } = makeNav();
  const scenario = [];
  const cheats = [];
  const hud = [];
  nav.on('scenario', (a) => scenario.push(a.action));
  nav.on('cheatsheet', (a) => cheats.push(a.visible));
  nav.on('hud', (a) => hud.push(a.visible));
  nav._onKeyDown(key(' '));
  nav._onKeyDown(key('p'));
  nav._onKeyDown(key('.'));
  nav._onKeyDown(key('r'));
  nav._onKeyDown(key('?'));
  nav._onKeyDown(key('h'));
  assert.deepEqual(scenario, ['toggle', 'toggle', 'step', 'reset']);
  assert.deepEqual(cheats, [true]);
  assert.deepEqual(hud, [false]);
  nav._onKeyDown(key('Escape')); // cheats open → Escape only closes
  assert.deepEqual(cheats, [true, false]);
});

test('navigator: focusNode flies the full path and resyncs the spring', () => {
  const { nav, stager } = makeNav();
  nav.focusNode('k0');
  assert.deepEqual(stager.calls.setFocusPath.at(-1), ['gpu', 'g0', 'k0']);
  assert.deepEqual(nav.getPath(), ['gpu', 'g0', 'k0']);
  assert.equal(nav.scroll.getLevel(), 2);
  // leaf range: [L-1.5, L] = [0.5, 2]
  nav.scroll.feed(-2000);
  assert.equal(nav.scroll.getTarget(), 0.5);
  nav.scroll.feed(2000);
  assert.equal(nav.scroll.getTarget(), 2);
});

test('navigator: overflow at a leaf orbits to the next sibling', () => {
  let t = 1000; // injectable clock: distinct gestures must clear the overflow throttle
  const { nav } = makeNav({ scroll: { now: () => t } });
  nav.focusNode('k0'); // leaf, siblings [k0,k1]
  nav.scroll.feed(600); // target pinned at leaf max → overflow → orbit tween
  tick();
  assert.deepEqual(nav.getPath(), ['gpu', 'g0', 'k1'], 'leaf overflow orbited to k1');
  t += 200; // a later, distinct scroll gesture
  nav.scroll.feed(600); // ping-pong back
  tick();
  assert.deepEqual(nav.getPath(), ['gpu', 'g0', 'k0']);
});

test('navigator: scroll crossings drive drill/ascend and stay level-consistent', () => {
  const { nav, stager } = makeNav();
  nav.scroll.feed(500); // one level down
  for (let i = 0; i < 60; i++) nav.update(1 / 60);
  assert.deepEqual(stager.calls.drillIn, ['g0']);
  assert.equal(nav.scroll.getLevel(), 1);
  assert.equal(nav.getFocus().level, 1);
  assert.equal(nav.getFocus().level, nav.scroll.getLevel(), 'path and spring agree');
  nav.scroll.feed(-500);
  for (let i = 0; i < 60; i++) nav.update(1 / 60);
  assert.equal(stager.calls.drillOut, 1);
  assert.deepEqual(nav.getPath(), ['gpu']);
  assert.equal(nav.scroll.getLevel(), 0);
});

test('navigator: last-clicked child overrides nearest-center on the next drill', () => {
  const { nav, stager } = makeNav({ pick: () => 'g2' });
  nav._onClick(1, 1); // mouse click sets preferred, no drill yet
  assert.equal(stager.calls.drillIn.length, 0);
  nav._onKeyDown(key('ArrowDown'));
  assert.deepEqual(stager.calls.drillIn, ['g2'], 'preferred child beat nearest-center g0');
});

test('navigator: tap on empty space drills the primary child', () => {
  const { nav, stager } = makeNav({ pick: () => null });
  nav._onTap(10, 10);
  assert.deepEqual(stager.calls.drillIn, ['g0']);
});

test('navigator: rejoin flights to the focus anchor (not the timeline shot)', () => {
  const { nav, director } = makeNav();
  nav._onKeyDown(key('ArrowDown'));
  const before = director.flyCalls.length;
  nav._rejoin();
  assert.equal(director.flyCalls.length, before + 1);
  assert.equal(director.flyCalls.at(-1).opts.duration, 0.5);
});

test('navigator: external stager path changes are adopted with a spring resync', () => {
  const { nav, stager } = makeNav();
  const setCallsBefore = stager.calls.setFocusPath.length;
  stager.cbs.change({ path: ['gpu', 'g0', 'k1'] });
  assert.deepEqual(nav.getPath(), ['gpu', 'g0', 'k1']);
  assert.equal(nav.scroll.getLevel(), 2);
  assert.equal(stager.calls.setFocusPath.length, setCallsBefore, 'adoption must not echo setFocusPath');
});

test('navigator: dispose stops input handling', () => {
  const { nav, stager } = makeNav();
  nav.dispose();
  nav._onKeyDown(key('ArrowDown'));
  assert.equal(stager.calls.drillIn.length, 0);
});
