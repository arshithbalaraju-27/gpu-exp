/* ============================================================
   memory-cost.test.js — engine/sim/memory-cost-model.js
   ("one load's journey" simulator)

   Asserts the CORRECTED cost model, not parity with the old page
   copy (which charged 200 cycles per extra transaction for L2 and
   called a DRAM hit "28× a register read" when it is ~830×).

   Corrected model:
   - l1   = 30 + (T−1)·2                      → 30 / 92
   - l2   = l1 + 200 + 12·(T−1)               → 230 / 664
     (latency paid once; extra sectors stream at ~12 cycles each)
   - dram = l1 + 200 + 600·T                  → 830 / 19,492
   - L2 scattered (664) is ~29× cheaper than DRAM scattered
     (19,492) — the cache always wins.
   - latency bar: ratio log scale vs 800-cycle max (see
     traffic-math.logPct): slowest = 100%, each 10× faster halves
     the bar, floor 3%.
   ============================================================ */

import test from 'node:test';
import assert from 'node:assert/strict';

import * as M from '../engine/sim/memory-cost-model.js';

/* ---------- hierarchy constants ---------- */

test('latency ladder matches the model: reg 1 / shared 30 / L2 200 / DRAM 600', () => {
  assert.deepEqual(M.LATENCY_LEVELS.map(l => [l.key, l.cycles]), [
    ['reg', 1], ['shared', 30], ['l2', 200], ['global', 600]
  ]);
  assert.deepEqual(M.LATENCY_LEVELS.map(l => l.label),
    ['Registers', 'Shared / L1', 'L2 cache', 'DRAM / HBM']);
  assert.equal(M.CYCLES.ONCHIP, 30);
  assert.equal(M.CYCLES.L2, 200);
  assert.equal(M.CYCLES.DRAM, 600);
  assert.equal(M.CYCLES.PER_EXTRA_TRANSACTION, 2);
  assert.equal(M.CYCLES.L2_PER_EXTRA_SECTOR, 12);
  assert.equal(M.LATENCY_BAR_MAX, 800);
});

/* ---------- journey state ---------- */

test('journeyState: coalesced → 1 transaction, scattered → 32', () => {
  assert.deepEqual(M.journeyState('dram', true), { cached: 'dram', coal: true, T: 1 });
  assert.deepEqual(M.journeyState('dram', false), { cached: 'dram', coal: false, T: 32 });
});

/* ---------- cycle totals (the headline numbers) ---------- */

test('cycle totals pinned for all 3 levels × coalesced/scattered', () => {
  //        coalesced (T=1)                scattered (T=32)
  // l1:    30 + 0·2            = 30       30 + 31·2            = 92
  // l2:    30 + 200            = 230      92 + 200 + 12·31     = 664
  // dram:  30 + 200 + 600      = 830      92 + 200 + 600·32    = 19,492
  assert.equal(M.totalCycles(M.journeyState('l1', true)), 30);
  assert.equal(M.totalCycles(M.journeyState('l1', false)), 92);
  assert.equal(M.totalCycles(M.journeyState('l2', true)), 230);
  assert.equal(M.totalCycles(M.journeyState('l2', false)), 664);
  assert.equal(M.totalCycles(M.journeyState('dram', true)), 830);
  assert.equal(M.totalCycles(M.journeyState('dram', false)), 19492);
});

test('BEST_CASE = 30, WORST_CASE = 19,492 (page prose: "30 vs ~19,400")', () => {
  assert.equal(M.BEST_CASE, 30);
  assert.equal(M.WORST_CASE, 19492);
  // worst/best ≈ 650× — the scattered warp pays for 32 transactions
  assert.ok(M.WORST_CASE / M.BEST_CASE > 649 && M.WORST_CASE / M.BEST_CASE < 650);
});

test('L2 is always far cheaper than the same warp from DRAM', () => {
  // coalesced: 830/230 ≈ 3.6×; scattered: 19,492/664 ≈ 29.4×
  const coalRatio = 830 / 230;
  const scatRatio = 19492 / 664;
  assert.ok(coalRatio > 3.5 && coalRatio < 3.7);
  assert.ok(scatRatio > 29 && scatRatio < 30);
});

test('estimate text: default page state (DRAM + coalesced) reads "estimated: ≈ 830 cycles"', () => {
  assert.equal(M.estimateText(M.journeyState('dram', true)), 'estimated: ≈ 830 cycles');
  assert.equal(M.estimateText(M.journeyState('dram', false)), 'estimated: ≈ 19,492 cycles');
  assert.equal(M.estimateText(M.journeyState('l2', true)), 'estimated: ≈ 230 cycles');
  assert.equal(M.estimateText(M.journeyState('l2', false)), 'estimated: ≈ 664 cycles');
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

test('L2 legs pinned: hop chain spans to 230 (coalesced) / 664 (scattered)', () => {
  const coal = M.journeyLegs(M.journeyState('l2', true));
  assert.deepEqual(coal.map(l => [l.from, l.to, l.c0, l.c1]),
    [['sm', 'l1', 0, 30], ['l1', 'l2', 30, 230]]);
  assert.equal(coal[1].dur, Math.min(2400, 500 + 200 * 1 * 2.2)); // 940
  const scat = M.journeyLegs(M.journeyState('l2', false));
  assert.deepEqual(scat.map(l => [l.c0, l.c1]), [[0, 92], [92, 664]]);
  assert.equal(scat[1].dur, 1758.4); // min(2400, 500 + 212·2.2)
});

/* ---------- narration text ---------- */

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
  assert.equal(l2.arrive, 'L2 hit: <b>total ≈ 664 cycles</b> — the device cache absorbed the scatter, ≈29× cheaper than the same warp from DRAM. This time.');
  const dramLegs = M.journeyLegs(M.journeyState('dram', false));
  assert.equal(dramLegs[1].arrive, 'L2 miss — now the long haul to DRAM/HBM. Watch the counter…');
  assert.equal(dramLegs[2].say, 'Hundreds of cycles of pure waiting — <b>times 32 transactions</b>…');
  assert.equal(dramLegs[2].arrive,
    'DRAM answers — but the scatter made this warp pay ≈32× the toll: <b>total ≈ 19,492 cycles</b>.');
});

test('DRAM coalesced arrival: ~830× a register read (was wrongly "28×")', () => {
  const leg = M.journeyLegs(M.journeyState('dram', true))[2];
  assert.equal(leg.say, 'Hundreds of cycles of pure waiting…');
  assert.equal(leg.arrive,
    'DRAM delivers one 128-B transaction with all 32 floats: <b>total ≈ 830 cycles</b> — about 830× a register read.');
  // 830 cycles vs 1 cycle for a register — three orders of magnitude
  assert.ok(!/28×/.test(leg.arrive), 'the old 28× label must be gone');
});

test('L2 coalesced arrival quotes the ≈4× saving vs DRAM', () => {
  const leg = M.journeyLegs(M.journeyState('l2', true))[1];
  assert.match(leg.arrive, /total ≈ 230 cycles<\/b> — the device cache absorbed the scatter, ≈4× cheaper than the same warp from DRAM/);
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

/* ---------- latency bar (ratio log scale) ---------- */

test('latency bar: slowest bar 100%, each 10× faster halves, floor 3%', () => {
  assert.equal(M.latencyBarPct(800), 100); // the scale max tops out
  assert.equal(M.latencyBarPct(80).toFixed(2), '50.00');  // one decade faster
  assert.equal(M.latencyBarPct(8).toFixed(2), '3.00');    // clamped at the floor
  assert.ok(Math.abs(M.latencyBarPct(600) - 93.75) < 0.01); // DRAM vs 800 max
  assert.equal(M.latencyBarPct(200).toFixed(2), '69.90'); // L2 vs 800 max
  assert.equal(M.latencyBarPct(30).toFixed(2), '28.70');  // L1/shared
  assert.equal(M.latencyBarPct(1), 3);                    // register → floor
  assert.equal(M.latencyBarPct(0), 3);                    // clamp floor
  // monotonic in cycles
  assert.ok(M.latencyBarPct(600) > M.latencyBarPct(200));
  assert.ok(M.latencyBarPct(200) > M.latencyBarPct(30));
});
