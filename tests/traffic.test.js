/* ============================================================
   traffic.test.js — tiling-traffic calculator (engine/sim/traffic-math.js)

   These tests assert the CORRECTED physics, not parity with the old
   page copy (which divided 2N³ by T unconditionally, ignored padding,
   and collapsed every log-scale bar to the 3% floor).

   Hand-checked facts:
   - loadsN = 2N³ = 2,000,000 at N=100
   - tiled loads = 2·T²·ceil(N/T)³  → 200,000 at T=10 (10×), and
     330,750 at T=7 (N=100 does not divide by 7)
   - times: memN = loadsN·4/bw, memT = loadsT·4/bw, comp = loadsN/flops
   - shared per block = 2·T·(T+1)·4 bytes (padded tile); > 16,384 →
     "too big for a 16 KB SM!". T=44 fits (15,840 B), T=45 does not
     (16,560 B) — so the warning is reachable once the slider is
     raised past 32.
   - log bars: slowest = 100%, each 10× faster halves the length.
   ============================================================ */

import test from 'node:test';
import assert from 'node:assert/strict';

import * as T from '../engine/sim/traffic-math.js';
import { fmt, fmtTime } from './fixtures/memory-reference.mjs';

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

test('fmt: en-US grouping — 2,000,000 / 200,000 / 16,560', () => {
  assert.equal(T.fmt(2000000), '2,000,000');
  assert.equal(T.fmt(200000), '200,000');
  assert.equal(T.fmt(16560), '16,560');
});

test('fmtTime: ns below 1 µs, µs below 1 ms, then ms', () => {
  assert.equal(T.fmtTime(2e-7), '200.0 ns');
  assert.equal(T.fmtTime(8e-7), '800.0 ns');
  assert.equal(T.fmtTime(8e-6), '8.0 µs');
  assert.equal(T.fmtTime(9.26e-5), '92.6 µs');
  assert.equal(T.fmtTime(1.5e-3), '1.50 ms');
});

test('logPct: slowest bar 100%, 10× faster 50%, clamps to [3, 100]', () => {
  assert.equal(T.logPct(0, 1), 3);          // floor
  assert.equal(T.logPct(100, 100), 100);    // ceiling
  assert.equal(T.logPct(10, 100), 50);      // one decade faster
  assert.equal(T.logPct(1, 100), 3);        // two decades → clamped
  assert.ok(Math.abs(T.logPct(20, 100) - 65.05) < 0.01); // 65.05%
  // unit-independent: seconds behave exactly like nanoseconds
  assert.equal(T.logPct(1e-6, 1e-5), T.logPct(1, 10));
});

/* ---------- the page's default case: N=100, T=10, era mid ---------- */

test('default case: 2,000,000 → 200,000 loads, 8.0 µs → 800.0 ns vs 200.0 ns compute', () => {
  const m = T.computeTraffic(100, 10, 'mid');
  assert.equal(m.loadsN, 2000000);            // 2·100³
  assert.equal(m.loadsT, 200000);             // 2·T²·(N/T)³
  assert.equal(m.naiveText, '2,000,000');
  assert.equal(m.tiledText, '200,000');
  assert.equal(m.reductionText, '10×');
  assert.equal(m.perThreadText, '200 → 20');  // 2N → 2N/T
  assert.equal(m.cgmaText, '10 flop per load');
  assert.equal(m.sharedBytes, 880);           // 2·10·11·4 — padded tile
  assert.equal(m.sharedText, '880 B — padded tile; fits a 16 KB SM (GT200)');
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

test('default case: log bars differ — 100% / 50% / ~20% (the 10× story is visible)', () => {
  const m = T.computeTraffic(100, 10, 'mid');
  assert.equal(m.barMax, m.memN);
  assert.equal(m.barPcts.memN, 100);
  assert.equal(m.barPcts.memT, 50);
  assert.ok(Math.abs(m.barPcts.comp - 19.9) < 0.1, `comp bar ${m.barPcts.comp}`);
});

/* ---------- shared-memory guard (now reachable with padding) ---------- */

test('shared memory guard: padded T=44 fits (15,840 B), T=45 is too big (16,560 B)', () => {
  const fits = T.computeTraffic(100, 44, 'mid');
  assert.equal(fits.sharedBytes, 15840);      // 2·44·45·4
  assert.equal(fits.tooBig, false);
  assert.equal(fits.sharedText, '15,840 B — padded tile; fits a 16 KB SM (GT200)');

  const big = T.computeTraffic(100, 45, 'mid');
  assert.equal(big.sharedBytes, 16560);       // 2·45·46·4
  assert.equal(big.tooBig, true);
  assert.equal(big.sharedText, '16,560 B — padded tile; too big for a 16 KB SM!');
});

/* ---------- T = 1 verdict branch ---------- */

test('T=1 branch: "no reuse — every single load still goes to DRAM"', () => {
  const m = T.computeTraffic(100, 1, 'mid');
  assert.equal(m.tiledText, '2,000,000');   // no reduction
  assert.equal(m.reductionText, '1×');
  assert.equal(m.perThreadText, '200 → 200');
  assert.equal(m.cgmaText, '1 flop per load');
  assert.equal(m.sharedBytes, 16);          // 2·1·2·4
  assert.ok(m.verdict.includes('With T = 1 there is no reuse — every single load still goes to DRAM. Raise the tile width.'));
  assert.ok(!m.verdict.includes('Tiling at T = 1'));
});

/* ---------- partial tiles: T does not divide N ---------- */

test('N=100 T=7: ceil(N/T)=15 phases → 330,750 loads (not 285,714)', () => {
  const m = T.computeTraffic(100, 7, 'mid');
  assert.equal(m.loadsT, 330750);           // 2·49·15³
  assert.equal(m.tiledText, '330,750');
  assert.equal(m.reductionText, '6×');      // 2,000,000 / 330,750 = 6.047
  assert.ok(m.verdict.includes('T does not divide N, so 15 phases run'));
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
  assert.equal(m.barPcts.memN, 100);
  assert.equal(m.barPcts.memT, 50);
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
  assert.equal(m.sharedBytes, 576);         // 2·8·9·4
  assert.deepEqual(m.times, { memN: '512.0 ns', memT: '64.0 ns', comp: '12.8 ns' });
  assert.equal(m.ratioTiledText, '5.0×');
});

/* ---------- helper parity with the page copy (unchanged behaviour) ---------- */

test('fmt/fmtTime remain identical to the page helpers', () => {
  for (const n of [0, 1, 999.5, 200000, 19492.4, 16928]) {
    assert.equal(T.fmt(n), fmt(n), String(n));
  }
  for (const s of [1e-9, 2e-7, 8e-7, 8e-6, 9.26e-5, 1.5e-3, 2.5]) {
    assert.equal(T.fmtTime(s), fmtTime(s), String(s));
  }
});
