/* ============================================================
   traffic-math.js — tiling traffic calculator (2N³ → 2N³/T)
   ------------------------------------------------------------
   VERBATIM port of the traffic calculator in memory.html
   (original lines 443–452 helpers + 810–863: ERAS + recalc math).

   Unchanged on purpose:
   - formulas: loadsN = 2N³, loadsT = 2N³/T; per-thread 2N → 2N/T;
     CGMA 1.0 → T flop per load; shared bytes per block = 2·T²·4
     with the "too big for a 16 KB SM!" warning when > 16384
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
export function logPct(v, max) {
  var p = Math.log10(1 + Math.max(0, v)) / Math.log10(1 + Math.max(1, max)) * 100;
  return Math.max(3, Math.min(100, p));
}

export const ERAS = {
  g80: { bw: 86.4e9, flops: 367e9, label: 'G80 \u00b7 2008 \u00b7 86.4 GB/s \u00b7 367 GFLOPS (the book)' },
  mid: { bw: 1e12, flops: 10e12, label: 'illustrative \u00b7 1 TB/s \u00b7 10 TFLOPS' },
  h100: { bw: 3.35e12, flops: 67e12, label: 'H100 \u00b7 2022 \u00b7 3.35 TB/s \u00b7 67 TFLOPS' }
};

export const SHARED_LIMIT = 16384; // 16 KB per SM (GT200); smBytes > this → too big

/* computeTraffic(n, t, hw) — hw is 'g80' | 'mid' | 'h100' or an
   {bw, flops} object. Unknown keys fall back to ERAS.mid, exactly
   like the page's `ERAS[$("calc-era").value] || ERAS.mid`. */
export function computeTraffic(n, t, hw) {
  var era = (typeof hw === 'string' ? ERAS[hw] : hw) || ERAS.mid;

  var loadsN = 2 * n * n * n;
  var loadsT = loadsN / t;
  var memN = (loadsN * 4) / era.bw;
  var memT = (loadsT * 4) / era.bw;
  var comp = loadsN / era.flops;

  var pt = 2 * n / t;
  var smBytes = 2 * t * t * 4;
  var tooBig = smBytes > SHARED_LIMIT;

  var max = Math.max(memN, memT, comp);
  var r = memN / comp;
  var rt = memT / comp;
  var v = 'Naive: hauling input data alone takes <b>' + fmtTime(memN) + '</b> \u2014 <b>' + r.toFixed(1) + '\u00d7</b> the pure compute time (' + fmtTime(comp) + '). ';
  if (t === 1) {
    v += 'With T = 1 there is no reuse \u2014 every single load still goes to DRAM. Raise the tile width.';
  } else {
    v += 'Tiling at T = ' + t + ' cuts DRAM time to <b>' + fmtTime(memT) + '</b> (' + rt.toFixed(1) + '\u00d7 compute) \u2014 the kernel stops drowning in memory traffic. <a href=\'matmul.html\'>See the kernel \u2192</a>';
  }

  return {
    n: n, t: t, hw: typeof hw === 'string' ? hw : 'custom',
    era: era,

    loadsN: loadsN,
    loadsT: loadsT,
    naiveText: fmt(loadsN),                       // "2,000,000" at N=100
    tiledText: fmt(loadsT),                       // "200,000" at N=100, T=10
    reductionText: t + '\u00d7',                  // "10×"
    reduction: t,

    perThreadRaw: pt,                             // 2N/T
    perThreadText: fmt(2 * n) + ' \u2192 ' + (pt < 10 ? pt.toFixed(1) : fmt(pt)), // "200 → 20"
    naivePerThread: 2 * n,                        // 2N

    cgmaText: t + ' flop per load',               // "10 flop per load"
    cgma: t,

    sharedBytes: smBytes,                         // 2·T²·4
    tooBig: tooBig,
    sharedText: fmt(smBytes) + ' B' +
      (tooBig ? ' \u2014 too big for a 16 KB SM!' : ' \u2014 fits even a 16 KB SM (GT200)'),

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
