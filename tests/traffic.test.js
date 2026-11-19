/* ============================================================
   traffic.test.js — parity tests for engine/sim/traffic-math.js
   against the ORIGINAL tiling-traffic calculator in memory.html
   (lines 443–452 helpers + 810–863: ERAS + recalc).

   Reference method (per task spec): the original inline JS was
   copied verbatim into tests/fixtures/memory-reference.mjs and
   EXECUTED under a micro-DOM stub; the pinned values below are
   the stub's captures for the page's default inputs (N=100,
   T=10, era 'mid' — the selected <option> in the markup).

   Hand-checked facts:
   - loadsN = 2N³ = 2,000,000 at N=100; loadsT = loadsN/T = 200,000
   - times: memN = loadsN·4/bw, memT = loadsT·4/bw, comp = loadsN/flops
   - shared per block = 2·T²·4 bytes; "> 16,384 → too big for a
     16 KB SM!". The page's T slider maxes at 32 (= 8,192 B), so
     the warning is unreachable from the UI — but T=46 (16,928 B)
     fires it while T=45 (16,200 B) still fits.
   - the page's log-scale bars clamp to the 3% floor for all
     sub-second times, so N=100/T=10 renders three 3% bars.
   ============================================================ */

import test from 'node:test';
import assert from 'node:assert/strict';

import * as T from '../engine/sim/traffic-math.js';
import { recalcWith, fmt, fmtTime, logPct } from './fixtures/memory-reference.mjs';

/* ---------- hardware era table ---------- */

test('ERAS pinned: G80 86.4 GB/s · 367 GFLOPS / mid 1 TB/s · 10 TFLOPS / H100 3.35 TB/s · 67 TFLOPS', () => {
  assert.equal(T.ERAS.g80.bw, 86.4e9);
  assert.equal(T.ERAS.g80.flops, 367e9);
  assert.equal(T.ERAS.mid.bw, 1e12);
  assert.equal(T.ERAS.mid.flops, 10e12);
  assert.equal(T.ERAS.h100.bw, 3.35e12);
  assert.equal(T.ERAS.h100.flops, 67e12);
  assert.equal(T.SHARED_LIMIT, 16384); // 16 KB per SM
});

/* ---------- helpers ---------- */

test('fmt: en-US grouping — 2,000,000 / 200,000 / 16,928', () => {
  assert.equal(T.fmt(2000000), '2,000,000');
  assert.equal(T.fmt(200000), '200,000');
  assert.equal(T.fmt(16928), '16,928');
});

test('fmtTime: ns below 1 µs, µs below 1 ms, then ms', () => {
  assert.equal(T.fmtTime(2e-7), '200.0 ns');
  assert.equal(T.fmtTime(8e-7), '800.0 ns');
  assert.equal(T.fmtTime(8e-6), '8.0 µs');
  assert.equal(T.fmtTime(9.26e-5), '92.6 µs');
  assert.equal(T.fmtTime(1.5e-3), '1.50 ms');
});

test('logPct: clamps to [3, 100] and log-scales in between', () => {
  assert.equal(T.logPct(0, 1), 3);        // floor
  assert.equal(T.logPct(100, 100), 100);  // ceiling
  assert.equal(T.logPct(100, 1000), Math.log10(101) / Math.log10(1001) * 100);
});

/* ---------- the page's default case: N=100, T=10, era mid ---------- */

test('default case pinned: 2,000,000 → 200,000 loads, 8.0 µs → 800.0 ns vs 200.0 ns compute', () => {
  const m = T.computeTraffic(100, 10, 'mid');
  assert.equal(m.loadsN, 2000000);            // 2·100³
  assert.equal(m.loadsT, 200000);             // ÷10
  assert.equal(m.naiveText, '2,000,000');
  assert.equal(m.tiledText, '200,000');
  assert.equal(m.reductionText, '10×');
  assert.equal(m.perThreadText, '200 → 20');  // 2N → 2N/T
  assert.equal(m.cgmaText, '10 flop per load');
  assert.equal(m.sharedText, '800 B — fits even a 16 KB SM (GT200)');
  assert.deepEqual(m.times, { memN: '8.0 µs', memT: '800.0 ns', comp: '200.0 ns' });
  assert.equal(m.ratioNaiveText, '40.0×');    // 4·flops/bw = 4·10/1
  assert.equal(m.ratioTiledText, '4.0×');     // 40/10
  assert.equal(m.tooBig, false);
});

test('default case: verdict string pinned verbatim', () => {
  const m = T.computeTraffic(100, 10, 'mid');
  assert.equal(m.verdict,
    'Naive: hauling input data alone takes <b>8.0 µs</b> — <b>40.0×</b> the pure compute time (200.0 ns). ' +
    'Tiling at T = 10 cuts DRAM time to <b>800.0 ns</b> (4.0× compute) — the kernel stops drowning in memory traffic. ' +
    '<a href=\'matmul.html\'>See the kernel →</a>');
});

test('default case: all three log-scale bars clamp to the 3% floor (sub-second times)', () => {
  // page quirk reproduced faithfully: logPct denominators use max(1, max),
  // so µs/ns-scale values all collapse to the 3% floor
  const m = T.computeTraffic(100, 10, 'mid');
  assert.deepEqual(m.barPcts, { memN: 3, memT: 3, comp: 3 });
  assert.equal(m.barMax, m.memN);
});

/* ---------- shared-memory guard (unreachable from the T≤32 slider) ---------- */

test('shared memory guard: T=45 fits (16,200 B), T=46 is too big (16,928 B > 16,384)', () => {
  const fits = T.computeTraffic(100, 45, 'mid');
  assert.equal(fits.sharedBytes, 16200);
  assert.equal(fits.tooBig, false);
  assert.equal(fits.sharedText, '16,200 B — fits even a 16 KB SM (GT200)');
  assert.equal(fits.perThreadText, '200 → 4.4'); // 200/45 = 4.444 → toFixed(1)

  const big = T.computeTraffic(100, 46, 'mid');
  assert.equal(big.sharedBytes, 16928);
  assert.equal(big.tooBig, true);
  assert.equal(big.sharedText, '16,928 B — too big for a 16 KB SM!');
  assert.equal(big.perThreadText, '200 → 4.3');  // 200/46 = 4.348 → toFixed(1)
  assert.equal(big.tiledText, '43,478');         // 2,000,000/46 → fmt rounds
  assert.equal(big.times.memT, '173.9 ns');
});

/* ---------- T = 1 verdict branch ---------- */

test('T=1 branch: "no reuse — every single load still goes to DRAM"', () => {
  const m = T.computeTraffic(100, 1, 'mid');
  assert.equal(m.tiledText, '2,000,000');   // no reduction
  assert.equal(m.reductionText, '1×');
  assert.equal(m.perThreadText, '200 → 200');
  assert.equal(m.cgmaText, '1 flop per load');
  assert.equal(m.sharedText, '8 B — fits even a 16 KB SM (GT200)');
  assert.ok(m.verdict.includes('With T = 1 there is no reuse — every single load still goes to DRAM. Raise the tile width.'));
  assert.ok(!m.verdict.includes('Tiling at T = 1'));
});

/* ---------- era fallback (page: ERAS[...] || ERAS.mid) ---------- */

test('unknown era key falls back to the illustrative mid era', () => {
  const bogus = T.computeTraffic(100, 10, 'nosuchera');
  const mid = T.computeTraffic(100, 10, 'mid');
  assert.equal(bogus.era, T.ERAS.mid);
  assert.equal(bogus.verdict, mid.verdict);
  assert.deepEqual(bogus.times, mid.times);
});

/* ---------- per-era samples ---------- */

test('G80 sample pinned: 92.6 µs → 9.3 µs, 17.0× → 1.7× compute', () => {
  const m = T.computeTraffic(100, 10, 'g80');
  assert.deepEqual(m.times, { memN: '92.6 µs', memT: '9.3 µs', comp: '5.4 µs' });
  assert.equal(m.ratioNaiveText, '17.0×');  // 4·367/86.4 = 16.99
  assert.equal(m.ratioTiledText, '1.7×');
});

test('H100 sample pinned: 2.4 µs → 238.8 ns, 80.0× → 8.0× compute', () => {
  const m = T.computeTraffic(100, 10, 'h100');
  assert.deepEqual(m.times, { memN: '2.4 µs', memT: '238.8 ns', comp: '29.9 ns' });
  assert.equal(m.ratioNaiveText, '80.0×');  // 4·67/3.35 = 80 exactly
  assert.equal(m.ratioTiledText, '8.0×');
});

test('N=40 T=8 sample pinned: 128,000 → 16,000, "80 → 10", 5.0× compute', () => {
  const m = T.computeTraffic(40, 8, 'mid');
  assert.equal(m.naiveText, '128,000');    // 2·40³
  assert.equal(m.tiledText, '16,000');
  assert.equal(m.perThreadText, '80 → 10');
  assert.equal(m.sharedText, '512 B — fits even a 16 KB SM (GT200)');
  assert.deepEqual(m.times, { memN: '512.0 ns', memT: '64.0 ns', comp: '12.8 ns' });
  assert.equal(m.ratioTiledText, '5.0×');
});

/* ---------- differential: engine vs the original recalc ---------- */

const CASES = [
  [100, 10, 'mid'], [100, 10, 'g80'], [100, 10, 'h100'],
  [100, 1, 'mid'], [100, 45, 'mid'], [100, 46, 'mid'],
  [100, 10, 'nosuchera'], [40, 8, 'mid']
];

test('differential: every readout equals the original recalc for 8 input cases', () => {
  for (const [n, t, era] of CASES) {
    const cap = recalcWith(n, t, era); // runs the ORIGINAL recalc
    const m = T.computeTraffic(n, t, era);
    const label = `N=${n} T=${t} era=${era}`;
    assert.equal(cap['calc-n-val.textContent'], String(n), label);
    assert.equal(cap['calc-t-val.textContent'], String(t), label);
    assert.equal(cap['calc-naive.textContent'], m.naiveText, label);
    assert.equal(cap['calc-tiled.textContent'], m.tiledText, label);
    assert.equal(cap['calc-red.textContent'], m.reductionText, label);
    assert.equal(cap['calc-pt.textContent'], m.perThreadText, label);
    assert.equal(cap['calc-cgma.textContent'], m.cgmaText, label);
    assert.equal(cap['calc-tilesm.textContent'], m.sharedText, label);
    assert.equal(cap['val-memn.textContent'], m.times.memN, label);
    assert.equal(cap['val-memt.textContent'], m.times.memT, label);
    assert.equal(cap['val-comp.textContent'], m.times.comp, label);
    assert.equal(cap['bar-memn.style.width'], m.barPcts.memN + '%', label);
    assert.equal(cap['bar-memt.style.width'], m.barPcts.memT + '%', label);
    assert.equal(cap['bar-comp.style.width'], m.barPcts.comp + '%', label);
    assert.equal(cap['calc-verdict.innerHTML'], '<span>' + m.verdict + '</span>', label);
  }
});

test('differential: helpers fmt/fmtTime/logPct identical to the page copies', () => {
  for (const n of [0, 1, 999.5, 200000, 19492.4, 16928]) {
    assert.equal(T.fmt(n), fmt(n), String(n));
  }
  for (const s of [1e-9, 2e-7, 8e-7, 8e-6, 9.26e-5, 1.5e-3, 2.5]) {
    assert.equal(T.fmtTime(s), fmtTime(s), String(s));
  }
  for (const [v, mx] of [[0, 800], [30, 800], [600, 800], [100, 100], [5, 0], [1e6, 1e3]]) {
    assert.equal(T.logPct(v, mx), logPct(v, mx), `${v}/${mx}`);
  }
});
