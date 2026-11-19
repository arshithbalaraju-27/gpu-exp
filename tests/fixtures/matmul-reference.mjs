/* ============================================================
   matmul-reference.mjs — REFERENCE FIXTURE, DO NOT EDIT LOGIC
   ------------------------------------------------------------
   Verbatim copy of the inline engine in matmul.html
   (lines 563–660: "data & math" + "state" blocks, ending with
   advance()). Byte-for-byte: same var declarations, same formulas,
   same strings. Only this header + the export block at the bottom
   were added. The page's singleton S is exported so tests can
   drive it exactly like the page's buttons did (S.sub = 'entry',
   S.phase = 0, …). Parity tests run THIS code against
   engine/sim/matmul-engine.js.
   ============================================================ */

var T = 10, N = 100, PH = N / T;      // TILE_WIDTH=10, N=100 → 10 phases
var TOTAL_STEPS = PH * 14 + 1;        // 14 sub-steps per phase + final write

function aVal(r, c) { return r + c; }         // A[i][j] = i + j
function bVal(r, c) { return 2 * r - c; }    // B[i][j] = 2i - j
function fmt(n) { return n.toLocaleString('en-US'); }

var fullC = null, cMin = 0, cMax = 1, blockAvg = null;
function computeFullC() {
  if (fullC) return fullC;
  fullC = new Float64Array(N * N);
  cMin = Infinity; cMax = -Infinity;
  for (var r = 0; r < N; r++) {
    for (var c = 0; c < N; c++) {
      var s = 0;
      for (var i = 0; i < N; i++) s += aVal(r, i) * bVal(i, c);
      var v = fullC[r * N + c] = s;
      if (v < cMin) cMin = v;
      if (v > cMax) cMax = v;
    }
  }
  blockAvg = new Float64Array(100);
  for (var by = 0; by < 10; by++) for (var bx = 0; bx < 10; bx++) {
    var t = 0;
    for (var i2 = 0; i2 < 10; i2++) for (var j2 = 0; j2 < 10; j2++)
      t += fullC[(by * 10 + i2) * N + (bx * 10 + j2)];
    blockAvg[by * 10 + bx] = t / 100;
  }
  return fullC;
}
function heatColor(v) {
  var t = Math.max(0, Math.min(1, (v - cMin) / (cMax - cMin || 1)));
  var stops = [[0.21, 0.82, 1.0], [0.46, 0.73, 0.0], [1.0, 0.71, 0.33]]; // cyan→green→amber
  var a, b, f;
  if (t < 0.5) { a = stops[0]; b = stops[1]; f = t * 2; } else { a = stops[1]; b = stops[2]; f = (t - 0.5) * 2; }
  var rgb = [0, 1, 2].map(function (i) { return Math.round(255 * (a[i] + (b[i] - a[i]) * f)); });
  return 'rgb(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ')';
}

/* ================= state ================= */
var S = {
  sub: 'entry',   // entry|loadA|loadB|bar1|mac|bar2|write|done
  phase: 0, k: 0,
  bx: 2, by: 3,   // Block(2,3): bx=2, by=3 → covers C rows 30–39, cols 20–29
  ty: 2, tx: 3,   // Thread(2,3): ty=2, tx=3 → computes C[32][23]
  retired: {}, heat: false, playing: false, timer: null
};
function row() { return S.by * T + S.ty; }
function col() { return S.bx * T + S.tx; }
function key() { return S.bx + ',' + S.by; }
function idxOf(sub) { return { entry: -1, loadA: 0, loadB: 1, bar1: 2, mac: 3, bar2: 4, write: 5, done: 6 }[sub]; }
function loadsDone() {
  if (S.sub === 'entry') return 0;
  var i = idxOf(S.sub);
  return 2 * S.phase + (i >= 0 ? 1 : 0) + (i >= 1 ? 1 : 0);
}
function fmasDone() {
  if (S.sub === 'entry') return 0;
  var i = idxOf(S.sub);
  if (i <= 2) return 10 * S.phase;
  if (i === 3) return 10 * S.phase + S.k + 1;
  return 10 * S.phase + 10;
}
function termOf(p, k) { return aVal(row(), p * T + k) * bVal(p * T + k, col()); }
function cvalNow() {
  if (S.sub === 'entry') return 0;
  var i = idxOf(S.sub), lastP, lastK, s = 0, p, k;
  if (S.sub === 'mac') { lastP = S.phase; lastK = S.k; }
  else if (i <= 2) { lastP = S.phase - 1; lastK = T - 1; }
  else { lastP = S.phase; lastK = T - 1; }
  for (p = 0; p <= lastP; p++)
    for (k = 0; k <= (p === lastP ? lastK : T - 1); k++)
      s += termOf(p, k);
  return s;
}
function stepIndex() {
  if (S.sub === 'entry') return 0;
  if (S.sub === 'write' || S.sub === 'done') return TOTAL_STEPS;
  return S.phase * 14 + ({ loadA: 1, loadB: 2, bar1: 3, bar2: 14 }[S.sub] || (4 + S.k));
}

function advance() {
  switch (S.sub) {
    case 'entry': S.phase = 0; S.sub = 'loadA'; break;
    case 'loadA': S.sub = 'loadB'; break;
    case 'loadB': S.sub = 'bar1'; break;
    case 'bar1': S.k = 0; S.sub = 'mac'; break;
    case 'mac': if (S.k < T - 1) S.k++; else S.sub = 'bar2'; break;
    case 'bar2':
      if (S.phase < PH - 1) { S.phase++; S.sub = 'loadA'; }
      else S.sub = 'write';
      break;
    case 'write': S.sub = 'done'; break;
    default: return false;
  }
  return true;
}

/* --- fixture exports (added for tests; logic above is untouched) --- */
function resetS() {
  S.sub = 'entry'; S.phase = 0; S.k = 0;
  S.bx = 2; S.by = 3; S.ty = 2; S.tx = 3;
  S.retired = {}; S.heat = false; S.playing = false; S.timer = null;
}
export {
  T, N, PH, TOTAL_STEPS,
  aVal, bVal, fmt, computeFullC, heatColor,
  S, resetS, row, col, key, idxOf,
  loadsDone, fmasDone, termOf, cvalNow, stepIndex, advance
};
