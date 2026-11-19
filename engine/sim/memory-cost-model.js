/* ============================================================
   memory-cost-model.js — one load's journey through the hierarchy
   ------------------------------------------------------------
   VERBATIM port of the load-journey simulator in memory.html
   (original lines 443–452 helpers + 529–639: LAT_KEYS, jrnState,
   jrnTotal, jrnUpdate, jrnLegs).

   Model (page text): "~30 cycles for an on-chip hit, ~200 for L2,
   ~600 for DRAM — per 128-byte transaction. A scattered warp pays
   the latency once per transaction." Cycle estimate:

     l1:   30 + (T-1)·2                    (T = 1 coalesced / 32 scattered)
     l2:   30 + (T-1)·2 + 200·T
     dram: 30 + (T-1)·2 + 200 + 600·T

   → best case 30 cycles (L1 hit, coalesced), worst case 19,492
   (DRAM cold miss, scattered) — the page's prose rounds this to
   "30 vs ~19,400 cycles for the same 32 floats".
   ============================================================ */

import { fmt, logPct } from './traffic-math.js';
export { fmt };

/* hierarchy latency levels (page LAT_KEYS — also drives the log-scale latency bar chart) */
export const LATENCY_LEVELS = [
  { key: 'reg', cycles: 1, label: 'Registers' },
  { key: 'shared', cycles: 30, label: 'Shared / L1' },
  { key: 'l2', cycles: 200, label: 'L2 cache' },
  { key: 'global', cycles: 600, label: 'DRAM / HBM' }
];
export const CYCLES = { ONCHIP: 30, L2: 200, DRAM: 600, PER_EXTRA_TRANSACTION: 2 };
export const LATENCY_BAR_MAX = 800; // page: logPct(cycles, 800)

/* the three "where is the data" scenarios (page select options) */
export const LOAD_SCENARIOS = [
  { key: 'l1', label: 'L1 / shared — hit' },
  { key: 'l2', label: 'L2 — hit' },
  { key: 'dram', label: 'DRAM — cold miss', isDefault: true }
];

/* page jrnState(): coalesced → 1 transaction; scattered → 32 */
export function journeyState(cached, coalesced) {
  return { cached: cached, coal: !!coalesced, T: coalesced ? 1 : 32 };
}

/* page jrnTotal() — the cycle estimate, verbatim */
export function totalCycles(st) {
  if (st.cached === 'l1') return 30 + (st.T - 1) * 2;
  if (st.cached === 'l2') return 30 + (st.T - 1) * 2 + 200 * st.T;
  return 30 + (st.T - 1) * 2 + 200 + 600 * st.T;
}

/* the two ends of the spectrum (page prose: "30 vs ~19,400") */
export const BEST_CASE = totalCycles(journeyState('l1', true));      // 30
export const WORST_CASE = totalCycles(journeyState('dram', false));  // 19,492

/* page jrnUpdate(): the "estimated: ≈ N cycles" readout */
export function estimateText(st) {
  return 'estimated: \u2248 ' + fmt(totalCycles(st)) + ' cycles';
}

/* page jrnUpdate(): the transaction badge */
export function transactionBadge(coal) {
  return coal
    ? { text: '1 \u00d7 128 B transaction', cls: 'ok' }
    : { text: '32 \u00d7 128 B transactions', cls: 'bad' };
}

/* page jrnLegs() — the journey's legs: hop endpoints, cycle ranges
   c0→c1, animation duration, and the say/arrive narration. Verbatim. */
export function journeyLegs(st) {
  var total = totalCycles(st);
  var legs = [];
  legs.push({
    from: 'sm', to: 'l1', c0: 0, c1: 30 + (st.T - 1) * 2,
    dur: Math.min(2400, 500 + (30 + (st.T - 1) * 2) * 2.2),
    say: 'Warp executes <b>LDG</b> \u2014 32 threads, one float each. ' +
      (st.coal
        ? 'Coalescer: 32 consecutive addresses \u2192 merged into <b>one 128-B transaction</b>. Checking L1\u2026'
        : 'Coalescer: addresses scattered \u2192 <b>32 separate transactions</b>. Checking L1\u2026'),
    arrive: st.cached === 'l1'
      ? 'L1 hit \u2014 the data was already on chip: <b>total \u2248 ' + fmt(total) + ' cycles</b>. This is what a tiled inner loop feels like.'
      : 'L1 miss \u2014 the transaction leaves the SM\u2026'
  });
  if (st.cached === 'l2') {
    legs.push({
      from: 'l1', to: 'l2', c0: 30 + (st.T - 1) * 2, c1: total,
      dur: Math.min(2400, 500 + 200 * st.T * 2.2),
      say: 'Crossing the chip to the shared L2\u2026',
      arrive: 'L2 hit: <b>total \u2248 ' + fmt(total) + ' cycles</b> \u2014 the device cache saved the day. This time.'
    });
  } else if (st.cached === 'dram') {
    legs.push({
      from: 'l1', to: 'l2', c0: 30 + (st.T - 1) * 2, c1: 230 + (st.T - 1) * 2,
      dur: 950,
      say: 'Off the SM, across the chip to L2\u2026',
      arrive: 'L2 miss \u2014 now the long haul to DRAM/HBM. Watch the counter\u2026'
    });
    legs.push({
      from: 'l2', to: 'dram', c0: 230 + (st.T - 1) * 2, c1: total,
      dur: Math.min(2500, 500 + 600 * st.T * 0.11),
      say: st.coal
        ? 'Hundreds of cycles of pure waiting\u2026'
        : 'Hundreds of cycles of pure waiting \u2014 <b>times 32 transactions</b>\u2026',
      arrive: st.coal
        ? 'DRAM delivers one 128-B burst with all 32 floats: <b>total \u2248 ' + fmt(total) + ' cycles</b> \u2014 about ' + fmt(total / 30) + '\u00d7 a register read.'
        : 'DRAM answers \u2014 but the scatter made this warp pay \u224832\u00d7 the toll: <b>total \u2248 ' + fmt(total) + ' cycles</b>.'
    });
  }
  return legs;
}

/* convenience: the whole journey description for a scenario */
export function journey(cached, coalesced) {
  var st = journeyState(cached, coalesced);
  return {
    state: st,
    totalCycles: totalCycles(st),
    estimateText: estimateText(st),
    badge: transactionBadge(st.coal),
    legs: journeyLegs(st)
  };
}

/* log-scale latency bar helper (page: logPct(cycles, 800), clamped [3,100]) */
export function latencyBarPct(cycles) {
  return logPct(cycles, LATENCY_BAR_MAX);
}
