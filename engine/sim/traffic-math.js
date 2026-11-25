/* ============================================================
   traffic-math.js — tiling traffic calculator (2N³ → 2N³/T)
   ------------------------------------------------------------
   VERBATIM port of the traffic calculator in memory.html
   (original lines 443–452 helpers + 810–863: ERAS + recalc math).

   Formulas (corrected):
   - loadsN = 2N³; tiled loads = 2·T²·ceil(N/T)³ — exact even when T
     does not divide N (partial edge tiles still load a full tile);
     per-thread 2N → 2N/T; CGMA 1 → (loadsN/loadsT) flop per load;
     shared bytes per block = 2·T·(T+1)·4 (padded tile, the layout the
     page tells readers to use) with the "too big for a 16 KB SM!"
     warning when > 16384
   - hardware params: G80 {86.4 GB/s, 367 GFLOPS} /
     illustrative {1 TB/s, 10 TFLOPS} / H100 {3.35 TB/s, 67 TFLOPS}
   - DRAM/compute times: loads·4 / bw and loads / flops
   - log-scale bar percentages (logPct, clamped [3, 100])
   - time formatting: ns < 1e-6 < µs < 1e-3 < ms
   - the exact verdict text generation (both the T=1 branch and the
     normal branch)
   ============================================================ */

export function fmt(n) { return Math.round(n).toLocaleString('en-US'); }
export function fmtTime(sec) {
  if (sec < 1e-6) return (sec * 1e9).toFixed(1) + ' ns';
  if (sec < 1e-3) return (sec * 1e6).toFixed(1) + ' \u00b5s';
  return (sec * 1e3).toFixed(2) + ' ms';
}
/* Log-scale bar length, unit-independent: the slowest bar is 100%,
   every 10× faster halves the length, anything ≥100× faster clamps to 3%.
   (Comparing raw seconds inside log10(1+v) collapsed every bar to the 3%
   floor because the inputs are < 1.) */
export function logPct(v, max) {
  var top = Math.max(max, Number.MIN_VALUE);
  var ratio = Math.max(0, v) / top;
  if (!isFinite(ratio) || ratio <= 0) return 3;
  var p = 100 * (1 + Math.log10(ratio) / 2);
  return Math.max(3, Math.min(100, p));
}

export const ERAS = {
  g80: { bw: 86.4e9, flops: 367e9, label: 'G80 \u00b7 2006 \u00b7 86.4 GB/s \u00b7 367 GFLOPS (the book)' },
  mid: { bw: 1e12, flops: 10e12, label: 'illustrative \u00b7 1 TB/s \u00b7 10 TFLOPS' },
  h100: { bw: 3.35e12, flops: 67e12, label: 'H100 \u00b7 2022 \u00b7 3.35 TB/s \u00b7 67 TFLOPS' }
};

export const SHARED_LIMIT = 16384; // 16 KB per SM (GT200); smBytes > this → too big

/* computeTraffic(n, t, hw) — hw is 'g80' | 'mid' | 'h100' or an
   {bw, flops} object. Unknown keys fall back to ERAS.mid, exactly
   like the page's `ERAS[$("calc-era").value] || ERAS.mid`. */
export function computeTraffic(n, t, hw) {
  var era = (typeof hw === 'string' ? ERAS[hw] : hw) || ERAS.mid;

  var nn = Math.max(1, n);
  var tt = Math.max(1, t);

  var loadsN = 2 * nn * nn * nn;
  /* Each of the ceil(N/T)² blocks sweeps ceil(N/T) phases and loads two
     padded T×T tiles per phase. Equals 2N³/T when T divides N. */
  var phases = Math.ceil(nn / tt);
  var loadsT = 2 * tt * tt * phases * phases * phases;
  var memN = (loadsN * 4) / era.bw;
  var memT = (loadsT * 4) / era.bw;
  var comp = loadsN / era.flops;

  var pt = 2 * nn / tt;
  var smBytes = 2 * tt * (tt + 1) * 4;
  var tooBig = smBytes > SHARED_LIMIT;
  var reduction = loadsN / loadsT;
  var reductionText = (Math.abs(reduction - Math.round(reduction)) < 0.05
    ? fmt(reduction)
    : reduction.toFixed(1)) + '\u00d7';

  var max = Math.max(memN, memT, comp);
  var r = memN / comp;
  var rt = memT / comp;
  var v = 'Naive: hauling input data alone takes <b>' + fmtTime(memN) + '</b> \u2014 <b>' + r.toFixed(1) + '\u00d7</b> the pure compute time (' + fmtTime(comp) + '). ';
  if (tt === 1) {
    v += 'With T = 1 there is no reuse \u2014 every single load still goes to DRAM. Raise the tile width.';
  } else {
    v += 'Tiling at T = ' + tt + ' cuts DRAM time to <b>' + fmtTime(memT) + '</b> (' + rt.toFixed(1) + '\u00d7 compute) \u2014 the kernel stops drowning in memory traffic. <a href=\'matmul.html\'>See the kernel \u2192</a>';
    if (nn % tt !== 0) {
      v += ' <br><br>Note: T does not divide N, so ' + phases + ' phases run and every edge tile is partly wasted \u2014 the load count uses ceil(N/T).';
    }
  }

  return {
    n: nn, t: tt, hw: typeof hw === 'string' ? hw : 'custom',
    era: era,

    loadsN: loadsN,
    loadsT: loadsT,
    naiveText: fmt(loadsN),                       // "2,000,000" at N=100
    tiledText: fmt(loadsT),                       // "200,000" at N=100, T=10
    reductionText: reductionText,                 // "10×"
    reduction: reduction,

    perThreadRaw: pt,                             // 2N/T
    perThreadText: fmt(2 * nn) + ' \u2192 ' + (pt < 10 ? pt.toFixed(1) : fmt(pt)), // "200 → 20"
    naivePerThread: 2 * nn,                       // 2N

    cgmaText: reductionText.replace('\u00d7', '') + ' flop per load',
    cgma: reduction,

    sharedBytes: smBytes,                         // 2·T·(T+1)·4 (padded)
    tooBig: tooBig,
    sharedText: fmt(smBytes) + ' B \u2014 padded tile; ' +
      (tooBig ? 'too big for a 16 KB SM!' : 'fits a 16 KB SM (GT200)'),

    memN: memN, memT: memT, comp: comp,
    times: { memN: fmtTime(memN), memT: fmtTime(memT), comp: fmtTime(comp) },

    barMax: max,
    barPcts: { memN: logPct(memN, max), memT: logPct(memT, max), comp: logPct(comp, max) },

    ratioNaive: r, ratioTiled: rt,
    ratioNaiveText: r.toFixed(1) + '\u00d7',
    ratioTiledText: rt.toFixed(1) + '\u00d7',
    verdict: v
  };
}
