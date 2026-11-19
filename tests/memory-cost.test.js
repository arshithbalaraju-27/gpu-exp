/* ============================================================
   memory-cost.test.js — parity tests for
   engine/sim/memory-cost-model.js against the ORIGINAL "one load's
   journey" simulator in memory.html (lines 529–639: jrnState,
   jrnTotal, jrnUpdate, jrnLegs; LAT_KEYS at line 540).

   Reference method (per task spec): the original inline JS was
   copied verbatim into tests/fixtures/memory-reference.mjs and
   EXECUTED; the pinned values below are its output, hand-checked:
   - cycle estimate: l1 = 30+(T−1)·2; l2 = …+200·T; dram = …+200+600·T
   - coalesced → 1 transaction, scattered → 32 (page jrnState)
   - totals: 30 / 92 (L1), 230 / 6,492 (L2), 830 / 19,492 (DRAM)
   - default page state (dram + coalesced) → "estimated: ≈ 830 cycles"
   - the page's prose rounds the worst case to "30 vs ~19,400 cycles"
   ============================================================ */

import test from 'node:test';
import assert from 'node:assert/strict';

import * as M from '../engine/sim/memory-cost-model.js';
import { jrnTotal, jrnLegs } from './fixtures/memory-reference.mjs';

/* ---------- hierarchy constants ---------- */

test('latency ladder matches the page LAT_KEYS: reg 1 / shared 30 / L2 200 / DRAM 600', () => {
  assert.deepEqual(M.LATENCY_LEVELS.map(l => [l.key, l.cycles]), [
    ['reg', 1], ['shared', 30], ['l2', 200], ['global', 600]
  ]);
  assert.deepEqual(M.LATENCY_LEVELS.map(l => l.label),
    ['Registers', 'Shared / L1', 'L2 cache', 'DRAM / HBM']);
  assert.equal(M.CYCLES.ONCHIP, 30);
  assert.equal(M.CYCLES.L2, 200);
  assert.equal(M.CYCLES.DRAM, 600);
  assert.equal(M.CYCLES.PER_EXTRA_TRANSACTION, 2);
  assert.equal(M.LATENCY_BAR_MAX, 800); // page: logPct(cycles, 800)
});

/* ---------- journey state ---------- */

test('journeyState: coalesced → 1 transaction, scattered → 32', () => {
  assert.deepEqual(M.journeyState('dram', true), { cached: 'dram', coal: true, T: 1 });
  assert.deepEqual(M.journeyState('dram', false), { cached: 'dram', coal: false, T: 32 });
});

/* ---------- cycle totals (the headline numbers) ---------- */

test('cycle totals pinned for all 3 levels × coalesced/scattered', () => {
  //        coalesced (T=1)            scattered (T=32)
  // l1:    30 + 0·2        = 30       30 + 31·2        = 92
  // l2:    30 + 200·1      = 230      92 + 200·32      = 6,492
  // dram:  30 + 200 + 600  = 830      92 + 200 + 600·32 = 19,492
  assert.equal(M.totalCycles(M.journeyState('l1', true)), 30);
  assert.equal(M.totalCycles(M.journeyState('l1', false)), 92);
  assert.equal(M.totalCycles(M.journeyState('l2', true)), 230);
  assert.equal(M.totalCycles(M.journeyState('l2', false)), 6492);
  assert.equal(M.totalCycles(M.journeyState('dram', true)), 830);
  assert.equal(M.totalCycles(M.journeyState('dram', false)), 19492);
});

test('BEST_CASE = 30, WORST_CASE = 19,492 (page prose: "30 vs ~19,400")', () => {
  assert.equal(M.BEST_CASE, 30);
  assert.equal(M.WORST_CASE, 19492);
  // worst/best ≈ 650× — the scattered warp pays for 32 transactions
  assert.ok(M.WORST_CASE / M.BEST_CASE > 649 && M.WORST_CASE / M.BEST_CASE < 650);
});

test('estimate text: default page state (DRAM + coalesced) reads "estimated: ≈ 830 cycles"', () => {
  assert.equal(M.estimateText(M.journeyState('dram', true)), 'estimated: ≈ 830 cycles');
  assert.equal(M.estimateText(M.journeyState('dram', false)), 'estimated: ≈ 19,492 cycles');
  assert.equal(M.estimateText(M.journeyState('l2', true)), 'estimated: ≈ 230 cycles');
  assert.equal(M.estimateText(M.journeyState('l1', true)), 'estimated: ≈ 30 cycles');
});

test('transaction badge: "1 × 128 B transaction" ok / "32 × 128 B transactions" bad', () => {
  assert.deepEqual(M.transactionBadge(true), { text: '1 × 128 B transaction', cls: 'ok' });
  assert.deepEqual(M.transactionBadge(false), { text: '32 × 128 B transactions', cls: 'bad' });
});

/* ---------- legs: hop chain, cycle spans, animation durations ---------- */

test('leg counts: L1 → 1 leg, L2 → 2 legs, DRAM → 3 legs', () => {
  for (const coal of [true, false]) {
    assert.equal(M.journeyLegs(M.journeyState('l1', coal)).length, 1);
    assert.equal(M.journeyLegs(M.journeyState('l2', coal)).length, 2);
    assert.equal(M.journeyLegs(M.journeyState('dram', coal)).length, 3);
  }
});

test('DRAM coalesced legs pinned: sm→l1→l2→dram with exact cycle spans and durations', () => {
  const legs = M.journeyLegs(M.journeyState('dram', true));
  assert.deepEqual(legs.map(l => [l.from, l.to]), [['sm', 'l1'], ['l1', 'l2'], ['l2', 'dram']]);
  assert.deepEqual(legs.map(l => [l.c0, l.c1]), [[0, 30], [30, 230], [230, 830]]);
  // durations: min(2400, 500 + 30·2.2) = 566; fixed 950; min(2500, 500 + 600·0.11) = 566
  assert.deepEqual(legs.map(l => l.dur), [566, 950, 566]);
});

test('DRAM scattered legs pinned: spans widen to 0→92→292→19,492, durations 702.4/950/2500', () => {
  const legs = M.journeyLegs(M.journeyState('dram', false));
  assert.deepEqual(legs.map(l => [l.c0, l.c1]), [[0, 92], [92, 292], [292, 19492]]);
  // durations: min(2400, 500 + 92·2.2) = 702.4; 950; min(2500, 500 + 600·32·0.11) = 2500 (clamped)
  assert.deepEqual(legs.map(l => l.dur), [702.4, 950, 2500]);
});

test('L2 legs pinned: single hop l1→l2 spanning to the total', () => {
  const coal = M.journeyLegs(M.journeyState('l2', true));
  assert.deepEqual(coal.map(l => [l.from, l.to, l.c0, l.c1, l.dur]),
    [['sm', 'l1', 0, 30, 566], ['l1', 'l2', 30, 230, Math.min(2400, 500 + 200 * 1 * 2.2)]]);
  const scat = M.journeyLegs(M.journeyState('l2', false));
  assert.deepEqual(scat.map(l => [l.c0, l.c1]),
    [[0, 92], [92, 6492]]);
  assert.equal(scat[1].dur, 2400); // min(2400, 500 + 200·32·2.2) — clamped
});

/* ---------- narration text (verbatim page templates) ---------- */

test('coalesced LDG say-text: merged into one 128-B transaction', () => {
  const first = M.journeyLegs(M.journeyState('dram', true))[0];
  assert.equal(first.say,
    'Warp executes <b>LDG</b> — 32 threads, one float each. Coalescer: 32 consecutive addresses → merged into <b>one 128-B transaction</b>. Checking L1…');
});

test('scattered LDG say-text: 32 separate transactions', () => {
  const first = M.journeyLegs(M.journeyState('dram', false))[0];
  assert.equal(first.say,
    'Warp executes <b>LDG</b> — 32 threads, one float each. Coalescer: addresses scattered → <b>32 separate transactions</b>. Checking L1…');
});

test('arrival texts pinned (L1 hit / L1 miss / L2 hit / L2 miss / DRAM ×2 branches)', () => {
  const l1 = M.journeyLegs(M.journeyState('l1', true))[0];
  assert.equal(l1.arrive, 'L1 hit — the data was already on chip: <b>total ≈ 30 cycles</b>. This is what a tiled inner loop feels like.');
  const l1m = M.journeyLegs(M.journeyState('l2', true))[0];
  assert.equal(l1m.arrive, 'L1 miss — the transaction leaves the SM…');
  const l2 = M.journeyLegs(M.journeyState('l2', false))[1];
  assert.equal(l2.arrive, 'L2 hit: <b>total ≈ 6,492 cycles</b> — the device cache saved the day. This time.');
  const dramLegs = M.journeyLegs(M.journeyState('dram', false));
  assert.equal(dramLegs[1].arrive, 'L2 miss — now the long haul to DRAM/HBM. Watch the counter…');
  assert.equal(dramLegs[2].say, 'Hundreds of cycles of pure waiting — <b>times 32 transactions</b>…');
  assert.equal(dramLegs[2].arrive,
    'DRAM answers — but the scatter made this warp pay ≈32× the toll: <b>total ≈ 19,492 cycles</b>.');
});

test('DRAM coalesced arrival: "about 28× a register read" (fmt rounds 830/30)', () => {
  const leg = M.journeyLegs(M.journeyState('dram', true))[2];
  assert.equal(leg.say, 'Hundreds of cycles of pure waiting…');
  assert.equal(leg.arrive,
    'DRAM delivers one 128-B burst with all 32 floats: <b>total ≈ 830 cycles</b> — about 28× a register read.');
  // 830/30 = 27.67 → Math.round → 28
});

/* ---------- journey() convenience wrapper ---------- */

test('journey() bundles state, total, estimate, badge and legs consistently', () => {
  const j = M.journey('dram', true);
  assert.equal(j.totalCycles, 830);
  assert.equal(j.estimateText, 'estimated: ≈ 830 cycles');
  assert.deepEqual(j.badge, { text: '1 × 128 B transaction', cls: 'ok' });
  assert.equal(j.legs.length, 3);
  assert.equal(j.state.T, 1);
});

/* ---------- latency bar (log scale) ---------- */

test('latency bar percentages pinned: 1→10.37%, 30→51.36%, 200→79.32%, 600→95.70%, 0→3% floor', () => {
  assert.equal(M.latencyBarPct(1).toFixed(2), '10.37');
  assert.equal(M.latencyBarPct(30).toFixed(2), '51.36');
  assert.equal(M.latencyBarPct(200).toFixed(2), '79.32');
  assert.equal(M.latencyBarPct(600).toFixed(2), '95.70');
  assert.equal(M.latencyBarPct(800), 100); // the scale max tops out
  assert.equal(M.latencyBarPct(0), 3);     // clamp floor
});

/* ---------- differential: engine vs the verbatim fixture ---------- */

test('differential: totals match the original jrnTotal for all 6 states', () => {
  for (const cached of ['l1', 'l2', 'dram']) {
    for (const coal of [true, false]) {
      const st = { cached, coal, T: coal ? 1 : 32 };
      assert.equal(M.totalCycles(st), jrnTotal(st), cached + '/' + coal);
    }
  }
});

test('differential: legs deep-equal the original jrnLegs for all 6 states', () => {
  for (const cached of ['l1', 'l2', 'dram']) {
    for (const coal of [true, false]) {
      const st = { cached, coal, T: coal ? 1 : 32 };
      assert.deepEqual(M.journeyLegs(st), jrnLegs(st), cached + '/' + coal);
    }
  }
});
