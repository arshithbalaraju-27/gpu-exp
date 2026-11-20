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
