/* ============================================================
   source-parity.test.js — engine source sentinels
   ------------------------------------------------------------
   engine/sim and engine/two-d were extracted as VERBATIM ports of
   the v0 inline page JS. v2 retired those pages (the site is now
   the 10 acts + lab/atlas/map, all driven by assets/diagrams.js),
   so the page-sentinel half of this file is gone — a test that
   reads a deleted HTML file can only fail. What remains pins the
   ENGINE side of the parity contract: the constants and import
   chain the engine modules still own.

   Behavior itself is pinned by the unit suites:
   tests/scheduler|barrier|divergence|matmul|memory-cost|
   coalescing|traffic|bank|grid-math|instruction-tracer.test.js.
   ============================================================ */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

/* ---------- matmul-engine.js — the matrix walk ---------- */

test('matmul-engine.js carries TILE_WIDTH=10, N=100, the 14-sub-step walk', () => {
  const eng = read('engine/sim/matmul-engine.js');
  assert.ok(eng.includes('export const T = 10, N = 100, PH = N / T;'));
  assert.ok(eng.includes('export const TOTAL_STEPS = PH * 14 + 1;'));
});

test('matmul-engine.js defines A[i][j] = i+j and B[i][j] = 2i−j', () => {
  const eng = read('engine/sim/matmul-engine.js');
  assert.ok(eng.includes('export function aVal(r, c) { return r + c; }'));
  assert.ok(eng.includes('export function bVal(r, c) { return 2 * r - c; }'));
});

/* ---------- memory-model.js — journey / coalescing / traffic ---------- */

test('memory-model.js imports the journey sim (latency ladder 30 / 200 / 600 / +2)', () => {
  const src = read('engine/two-d/memory-model.js');
  assert.ok(src.includes("from '../sim/memory-cost-model.js'"));
  assert.ok(src.includes('journey'));
});

test('memory-model.js imports the coalescing sim (tx 1 / 2 / 4 / 32)', () => {
  const src = read('engine/two-d/memory-model.js');
  assert.ok(src.includes("from '../sim/coalescing-model.js'"));
  assert.ok(src.includes('coalescingModel'));
});

test('memory-model.js imports the traffic sim (ERAS + 16 KB shared guard)', () => {
  const src = read('engine/two-d/memory-model.js');
  assert.ok(src.includes("from '../sim/traffic-math.js'"));
  assert.ok(src.includes('computeTraffic'));
});

test('memory-model.js imports the bank-conflict sim (counting loop + padding fix)', () => {
  const src = read('engine/two-d/memory-model.js');
  assert.ok(src.includes("from '../sim/bank-conflict-model.js'"));
  assert.ok(src.includes('bankConflictModel'));
});
