/**
 * tests/two-d-matmul.test.js
 *
 * Acceptance tests for the matmul model + engine.
 *
 * History: this suite was written for the v0 `matmul.html` 2D essay.
 * v2 retired that page (tiling is now acts/05-tile.html, driven by
 * assets/diagrams.js), so the DOM-contract / kernel-span / word-ceiling
 * half of the suite was removed — it could only read a deleted file.
 * The model layer, engine parity, and the content-module contract below
 * are live and unchanged.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createMatmulEngine, aVal, bVal, fmt,
  traceTable, traceSummary
} from '../engine/sim/matmul-engine.js';
import { computeTraffic } from '../engine/sim/traffic-math.js';
import { REGIONS, TRAFFIC_TABLE } from '../engine/data/matmul-content.js';
import {
  BEATS, beatOf, seekBeat, cellClasses, trafficChoreo, TRAFFIC_CALLBACK
} from '../engine/two-d/matmul-player.js';

const wordCount = (s) =>
  s.replace(/<pre[\s\S]*?<\/pre>/g, ' ')
   .replace(/<[^>]+>/g, ' ')
   .split(/\s+/)
   .filter(Boolean).length;

/* ================================================================
   MODEL LAYER
   ================================================================ */

test('matmul-2d: BEATS labels the five phases of the scrubber', () => {
  assert.equal(BEATS.length, 5);
  assert.equal(BEATS[0], 'Naive overview');
  assert.equal(BEATS[1], 'Tile load');
  assert.equal(BEATS[2], 'FMA execution');
  assert.equal(BEATS[3], 'Shared reads');
  assert.equal(BEATS[4], 'Complete');
});

test('matmul-2d: beatOf maps every engine sub-state to a beat', () => {
  assert.equal(beatOf('entry'), 0);
  assert.equal(beatOf('loadA'), 1);
  assert.equal(beatOf('loadB'), 1);
  assert.equal(beatOf('bar1'), 1);
  assert.equal(beatOf('mac'), 2);
  assert.equal(beatOf('bar2'), 3);
  assert.equal(beatOf('write'), 4);
  assert.equal(beatOf('done'), 4);
  assert.equal(beatOf('nonsense'), 0);
});

test('matmul-2d: seekBeat lands on deterministic beat anchors', () => {
  const eng = createMatmulEngine();

  seekBeat(eng, 0);
  assert.equal(eng.state.sub, 'entry');
  assert.equal(eng.state.phase, 0);
  assert.equal(eng.loadsDone(), 0);

  seekBeat(eng, 1);
  assert.equal(eng.state.sub, 'loadA');
  assert.equal(eng.state.phase, 0);
  assert.equal(eng.loadsDone(), 1);

  seekBeat(eng, 2);
  assert.equal(eng.state.sub, 'mac');
  assert.equal(eng.state.phase, 0);
  assert.equal(eng.state.k, 0);

  seekBeat(eng, 3);
  assert.equal(eng.state.sub, 'bar2');
  assert.equal(eng.state.phase, 0);
  assert.equal(eng.fmasDone(), 10);

  seekBeat(eng, 4);
  assert.equal(eng.state.sub, 'done');
  assert.equal(eng.state.heat, true);
  assert.equal(eng.cvalNow(), 786050);
});

test('matmul-2d: seekBeat preserves the current phase', () => {
  const eng = createMatmulEngine();
  /* walk to mac k=2 @ phase 5 — 14×5 + 4 + 2 = 76 advances */
  for (let i = 0; i < 76; i++) eng.advance();
  assert.equal(eng.state.sub, 'mac');
  assert.equal(eng.state.phase, 5);
  assert.equal(eng.state.k, 2);

  seekBeat(eng, 1);
  assert.equal(eng.state.sub, 'loadA');
  assert.equal(eng.state.phase, 5);
  assert.equal(eng.loadsDone(), 11);

  seekBeat(eng, 2);
  assert.equal(eng.state.sub, 'mac');
  assert.equal(eng.state.phase, 5);
  assert.equal(eng.loadsDone(), 12);
  assert.equal(eng.fmasDone(), 51); /* 5 complete phases × 10 + the live k=0 FMA */
});

test('matmul-2d: full walk visits all five beats and ends at Complete', () => {
  const eng = createMatmulEngine();
  const seen = new Set();
  let guard = 0;
  while (guard++ < 1000) {
    seen.add(beatOf(eng.state.sub));
    if (!eng.advance()) break;
  }
  seen.add(beatOf(eng.state.sub));
  assert.deepEqual([...seen].sort(), [0, 1, 2, 3, 4]);
  assert.equal(eng.state.sub, 'done');
  assert.equal(beatOf(eng.state.sub), 4);
});

test('matmul-2d: cellClasses maps engine view flags to CSS classes', () => {
  assert.deepEqual(cellClasses('threads', { focus: true, warp: 2 }), ['mm-focus', 'mm-w2']);
  assert.deepEqual(cellClasses('as', { loaded: true, kpair: true }), ['mm-loaded', 'mm-kpair']);
  assert.deepEqual(cellClasses('a', { src: true, focus: true }), ['mm-focus', 'mm-src']);
  assert.deepEqual(cellClasses('c', { written: true }), ['mm-written']);
  assert.deepEqual(cellClasses('map', { selected: true, retired: true }), ['mm-retired', 'mm-selected']);
  assert.deepEqual(cellClasses('bs', { stale: true, colhl: true }), ['mm-colhl', 'mm-stale']);
});

test('matmul-2d: trafficChoreo derives 20:1 pacing from the latency ladder', () => {
  const c = trafficChoreo({ n: 100, t: 10, hw: 'g80' });
  assert.equal(c.naivePerPhase, 20);
  assert.equal(c.tiledGlobalPerPhase, 2);
  assert.equal(c.sharedPerPhase, 20);
  assert.equal(c.phases, 10);
  assert.equal(c.naiveTotalPerThread, 200);
  assert.equal(c.tiledTotalPerThread, 20);
  assert.equal(c.durations.dramMs, 600);
  assert.equal(c.durations.sharedMs, 30);
  assert.equal(c.durations.ratio, 20);
  assert.equal(c.durations.dramMs / c.durations.sharedMs, 20);
  /* totals trace to traffic-math */
  assert.equal(c.tr.loadsN, 2000000);
  assert.equal(c.tr.loadsT, 200000);
  assert.equal(c.tr.naiveText, '2,000,000');
  assert.equal(c.tr.tiledText, '200,000');
  assert.equal(c.tr.reductionText, '10×');
});

/* ================================================================
   ENGINE PARITY SPOT-CHECKS (§8.4 — all four)
   ================================================================ */

test('matmul-2d parity: protagonist values A[32][3]=35, B[2][23]=−19, product −665', () => {
  const eng = createMatmulEngine();
  assert.equal(eng.row(), 32);
  assert.equal(eng.col(), 23);
  assert.equal(aVal(32, 3), 35);
  assert.equal(bVal(2, 23), -19);
  assert.equal(aVal(32, 3) * bVal(2, 23), -665);
});

test('matmul-2d parity: C[32][23] = 786,050 — tiled and naive agree', () => {
  const eng = createMatmulEngine();
  eng.runAll();
  assert.equal(eng.cvalNow(), 786050);
  assert.equal(fmt(eng.cvalNow()), '786,050');

  /* the hand-check fold: phase tables sum to the running Cval */
  const t0 = traceTable(0), t1 = traceTable(1);
  assert.equal(t0.total, -4945);
  assert.equal(t1.total, 2955);
  assert.equal(t0.total + t1.total, -1990);
  assert.ok(traceSummary().text.includes('C[32][23] = 786,050'));
});

test('matmul-2d parity: one thread retires 20 loads, 100 FMAs, 200 shared reads', () => {
  const eng = createMatmulEngine();
  eng.runAll();
  assert.equal(eng.loadsDone(), 20);
  assert.equal(eng.fmasDone(), 100);
  assert.equal(eng.sharedReadsDone(), 200);
  const c = eng.counters();
  assert.equal(c.loads, '20');
  assert.equal(c.fmas, '100');
  assert.equal(c.sharedReads, '200');
});

test('matmul-2d parity: whole-matrix traffic 2,000,000 vs 200,000', () => {
  const tr = computeTraffic(100, 10, 'g80');
  assert.equal(tr.loadsN, 2000000);
  assert.equal(tr.loadsT, 200000);
  assert.equal(tr.reduction, 10);
  assert.equal(tr.sharedBytes, 880); // padded tile 2·10·11·4
});

/* ================================================================
   CONTENT MODULE — the 11 annotated kernel regions stay complete
   ================================================================ */

test('matmul-2d: REGIONS carries all 11 annotated kernel regions', () => {
  assert.deepEqual(Object.keys(REGIONS), [
    'shared', 'idx', 'rowcol', 'accum', 'phase', 'loadA',
    'loadB', 'bar1', 'mac', 'bar2', 'write',
  ]);
  for (const [key, region] of Object.entries(REGIONS)) {
    for (const field of ['code', 't', 'what', 'why', 'hw']) {
      assert.equal(typeof region[field], 'string', `${key}.${field}`);
      assert.ok(region[field].trim(), `${key}.${field} is nonempty`);
    }
  }
});

test('matmul-2d: traffic callback ≤80 words and links the derivation', () => {
  assert.ok(TRAFFIC_CALLBACK.includes('2,000,000 → 200,000'));
  assert.ok(wordCount(TRAFFIC_CALLBACK) <= 80,
    `traffic callback is ${wordCount(TRAFFIC_CALLBACK)} words`);
  assert.ok(TRAFFIC_TABLE.trafficBars, 'trafficBars present for bar labels');
});
