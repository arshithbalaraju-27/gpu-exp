/* ============================================================
   source-parity.test.js — HTML source sentinels
   ------------------------------------------------------------
   The seven engine/sim modules are VERBATIM ports of inline JS in
   the original pages, and the parity tests pin the ORIGINALS'
   behavior. Those guarantees hold only while the pages stay
   byte-identical — so these sentinels assert that the key
   constants still appear verbatim in the HTML. If any stream
   edits a page, these fail loudly and every parity pin in this
   suite must be re-derived.

   The pages are read-only for this stream; these tests only READ.
   ============================================================ */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

/* ---------- execution.html — the scheduler ----------
   Re-derived by the S-b 2D redesign: the sim logic is no longer
   inline JS — the page imports the verbatim-port engines, so the
   sentinels now pin the IMPORTS (the behavior itself is pinned by
   tests/scheduler|barrier|divergence.test.js). */

test('execution.html imports the two-d core + motion primitives', () => {
  const html = read('execution.html');
  assert.ok(html.includes('engine/two-d/core.js'));
  assert.ok(html.includes('engine/two-d/motion.js'));
});

test('execution.html binds the verbatim-port sim engines instead of inline JS', () => {
  const html = read('execution.html');
  assert.ok(html.includes('engine/sim/scheduler-engine.js'));
  assert.ok(html.includes('engine/sim/barrier-engine.js'));
  assert.ok(html.includes('engine/sim/divergence-model.js'));
  // narrations come from the barrel (fmt/NARRATION are absent there by design)
  assert.ok(html.includes('engine/sim/index.js'));
  assert.ok(html.includes('BARRIER_NARRATION'));
  assert.ok(html.includes('DIVERGENCE_NARRATION'));
});

/* ---------- matmul.html — the matrix walk ----------
   Re-derived by S-d (two-d-matmul): the page no longer carries an
   inline engine — it boots engine/two-d/matmul-player.js, which
   imports the verbatim port in engine/sim/matmul-engine.js. The
   sentinels now pin the module source + the page's binding to it. */

test('matmul.html binds the engine module carrying TILE_WIDTH=10, N=100, the 14-sub-step walk', () => {
  const eng = read('engine/sim/matmul-engine.js');
  assert.ok(eng.includes('export const T = 10, N = 100, PH = N / T;'));
  assert.ok(eng.includes('export const TOTAL_STEPS = PH * 14 + 1;'));
  const html = read('matmul.html');
  assert.ok(html.includes("import { bootMatmulPage } from './engine/two-d/matmul-player.js';"),
    'matmul.html must boot the player module (which imports the sim engine)');
});

test('matmul.html binds the engine module defining A[i][j] = i+j and B[i][j] = 2i−j', () => {
  const eng = read('engine/sim/matmul-engine.js');
  assert.ok(eng.includes('export function aVal(r, c) { return r + c; }'));
  assert.ok(eng.includes('export function bVal(r, c) { return 2 * r - c; }'));
});

/* ---------- memory.html — journey / coalescing / traffic ---------- */

/* memory.html was redesigned as a 2D interactive essay (stream S-c).
   The page no longer carries inline JS — it loads engine/two-d/memory-page.js
   which imports engine/two-d/memory-model.js, which in turn imports the four
   sim modules. These sentinels verify the import chain so parity still holds. */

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

/* ---------- software.html — the grid configurator ---------- */

test('software.html still carries the default grid and the focused elements C[5] / P[2][3]', () => {
  const html = read('software.html');
  assert.ok(html.includes("var S = { mode: '1d', gx: 8, gy: 1, bx: 8, by: 1 };"));
  assert.ok(html.includes('var FOCUS1D = 5;'));
  assert.ok(html.includes('var FOCUS2D = { r: 2, c: 3 };'));
});

/* ---------- execution.html — barrier + divergence (re-derived) ---------- */

test('execution.html wires the barrier + divergence components to the engines', () => {
  const html = read('execution.html');
  // the 2D components the page declares
  assert.ok(html.includes('data-td="barrier-sweep"'));
  assert.ok(html.includes('data-td="divergence-lanes"'));
  // engine calls the components make
  assert.ok(html.includes('createBarrierEngine'));
  assert.ok(html.includes('createDivergenceDemo'));
  assert.ok(html.includes('tickIntervalMs'));
  assert.ok(html.includes('issueSlotsBurned'));
});

/* ---------- memory.html — bank conflicts ---------- */

test('memory-model.js imports the bank-conflict sim (counting loop + padding fix)', () => {
  const src = read('engine/two-d/memory-model.js');
  assert.ok(src.includes("from '../sim/bank-conflict-model.js'"));
  assert.ok(src.includes('bankConflictModel'));
});

/* ---------- hardware.html — the instruction tracer ---------- */

test('hardware.html still carries the three instructions with their colors', () => {
  const html = read('hardware.html');
  assert.ok(html.includes("label: 'FFMA R2, R0, R1', color: 'green',"));
  assert.ok(html.includes("label: 'SIN.F R4, R3', color: 'amber',"));
  assert.ok(html.includes("label: 'LDG.E R0, [R1]', color: 'cyan',"));
});

test('hardware.html still pins the DRAM danger step and the warp-12 switch', () => {
  const html = read('hardware.html');
  assert.ok(html.includes('warp: 3, cyc: 400, danger: true }'));
  assert.ok(html.includes('warp: 12, cyc: 4 }'));
});
