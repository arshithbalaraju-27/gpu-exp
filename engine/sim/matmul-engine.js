/* ============================================================
   matmul-engine.js — tiled matmul phase player engine
   ------------------------------------------------------------
   VERBATIM port of the inline engine in matmul.html
   (original lines 563–660: "data & math" + "state" blocks, plus
   the data-driven parts of render() and the buildTrace() foldout).

   Unchanged on purpose:
   - T=10 (TILE_WIDTH), N=100, PH=10 phases, TOTAL_STEPS=141
     (14 sub-steps per phase + final write)
   - A[i][j] = i + j, B[i][j] = 2i − j
   - Protagonist: Thread(2,3) of Block(2,3) → Row=3·10+2=32,
     Col=2·10+3=23 → C[32][23]
   - State machine: entry→loadA→loadB→bar1→mac k=0..9→bar2→
     next phase → … → write → done
   - Counters: 20 global loads / 100 FMAs / 200 shared reads;
     traffic meters 2N (=200) vs 2N/T and 2N³ (=2,000,000) vs
     2N³/T (=200,000)
   - Whole-matrix C with min/max heat normalization (cyan→green→
     amber) and per-block averages
   - The hand-check trace tables for phases 0–1

   state is plain serializable data. advance() is the same
   single-substep function the page's Play/Step buttons drove; the
   view helpers (narration, formula, counters, chips, windows)
   return the exact strings/numbers the page rendered.
   ============================================================ */

export const T = 10, N = 100, PH = N / T;      // TILE_WIDTH=10, N=100 → 10 phases
export const TOTAL_STEPS = PH * 14 + 1;        // 14 sub-steps per phase + final write

export function aVal(r, c) { return r + c; }         // A[i][j] = i + j
export function bVal(r, c) { return 2 * r - c; }    // B[i][j] = 2i - j
export function fmt(n) { return n.toLocaleString('en-US'); }

/* whole-matrix C (memoized, like the page's computeFullC) */
var fullC = null, cMin = 0, cMax = 1, blockAvg = null;
export function computeFullC() {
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
export function fullCStats() {
  computeFullC();
  return { C: fullC, cMin: cMin, cMax: cMax, blockAvg: blockAvg, N: N };
}
export function heatNorm(v) {
  return Math.max(0, Math.min(1, (v - cMin) / (cMax - cMin || 1)));
}
export function heatColor(v) {
  var t = heatNorm(v);
  var stops = [[0.21, 0.82, 1.0], [0.46, 0.73, 0.0], [1.0, 0.71, 0.33]]; // cyan→green→amber
  var a, b, f;
  if (t < 0.5) { a = stops[0]; b = stops[1]; f = t * 2; } else { a = stops[1]; b = stops[2]; f = (t - 0.5) * 2; }
  var rgb = [0, 1, 2].map(function (i) { return Math.round(255 * (a[i] + (b[i] - a[i]) * f)); });
  return 'rgb(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ')';
}
export function heatRGB(v) {
  var m = /rgb\((\d+),(\d+),(\d+)\)/.exec(heatColor(v));
  return [+m[1], +m[2], +m[3]];
}

/* hand-check trace (protagonist C[32][23], phases 0–1) — same math as buildTrace() */
export function traceTable(p) {
  var R = 32, Cc = 23, rows = [], run = 0;
  for (var k = 0; k < T; k++) {
    var x = aVal(R, p * T + k), y = bVal(p * T + k, Cc);
    run += x * y;
    rows.push({ k: k, as: 'As[2][' + k + '] = ' + x, bs: 'Bs[' + k + '][3] = ' + y, product: x * y, run: run });
  }
  return { rows: rows, total: run, totalText: 'phase ' + p + ' total: ' + run };
}
export function traceSummary() {
  var R = 32, Cc = 23, p0 = 0, p1 = 0, kk;
  for (kk = 0; kk < T; kk++) { p0 += aVal(R, kk) * bVal(kk, Cc); p1 += aVal(R, T + kk) * bVal(T + kk, Cc); }
  var total = computeFullC()[R * N + Cc];
  return {
    p0: p0, p1: p1, afterPhase1: p0 + p1, total: total,
    text: 'After phase 0: Cval = <b>' + p0 + '</b>. After phase 1: ' + p0 + ' + ' + p1 +
      ' = <b>' + (p0 + p1) + '</b>. Continuing phases 2\u20139, the trace ends at <b>C[32][23] = ' + fmt(total) +
      '</b> \u2014 identical to the naive 100-term dot product \u03a3 A[32][i]\u00b7B[i][23], as it must be. \u2713'
  };
}

/* sub-state order index (page idxOf) */
export function idxOf(sub) { return { entry: -1, loadA: 0, loadB: 1, bar1: 2, mac: 3, bar2: 4, write: 5, done: 6 }[sub]; }

/* code-region auto-highlight mapping (page regionMap) */
export function regionFor(sub) {
  return { loadA: 'loadA', loadB: 'loadB', bar1: 'bar1', mac: 'mac', bar2: 'bar2', write: 'write', done: 'write' }[sub] || null;
}

/* ============================================================
   createMatmulEngine(focus?) — engine instance
   focus defaults to the page protagonist {bx:2, by:3, ty:2, tx:3}.
   ============================================================ */
export function createMatmulEngine(focus) {
  focus = focus || { bx: 2, by: 3, ty: 2, tx: 3 };

  var S = {
    sub: 'entry',   // entry|loadA|loadB|bar1|mac|bar2|write|done
    phase: 0, k: 0,
    bx: focus.bx, by: focus.by,   // Block(2,3): covers C rows 30–39, cols 20–29
    ty: focus.ty, tx: focus.tx,   // Thread(2,3): computes C[32][23]
    retired: {}, heat: false
  };

  function row() { return S.by * T + S.ty; }
  function col() { return S.bx * T + S.tx; }
  function key() { return S.bx + ',' + S.by; }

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
    syncRetired();
    return true;
  }

  /* the page's "step phase" button loop, verbatim */
  function advanceToNextPhase() {
    var startPhase = S.phase, guard = 0;
    do {
      if (!advance()) break;
      guard++;
    } while (!(S.sub === 'loadA' && S.phase !== startPhase) && S.sub !== 'write' && S.sub !== 'done' && guard < 60);
    return guard;
  }

  /* retired-bookkeeping the page did inside render():
     if (sub === 'write' || (sub === 'done' && !S.heat)) S.retired[key()] = true; */
  function syncRetired() {
    if (S.sub === 'write' || (S.sub === 'done' && !S.heat)) S.retired[key()] = true;
  }

  /* the page's map-click behavior */
  function setBlock(bx, by) {
    S.bx = bx; S.by = by;
    if (S.sub === 'done' && !S.heat) { S.sub = 'entry'; S.phase = 0; S.k = 0; }
    syncRetired();
  }
  /* the page's thread-click behavior */
  function setThread(ty, tx) {
    S.ty = ty; S.tx = tx;
    syncRetired();
  }
  /* the page's reset button */
  function reset() {
    S.sub = 'entry'; S.phase = 0; S.k = 0; S.retired = {}; S.heat = false;
  }
  /* the page's "Run all 100 blocks" button */
  function runAll() {
    computeFullC();
    S.heat = true;
    for (var y = 0; y < 10; y++) for (var x = 0; x < 10; x++) S.retired[x + ',' + y] = true;
    S.sub = 'done'; S.phase = PH - 1; S.k = T - 1;
  }

  function isWritten() {
    return (S.sub === 'write' || S.sub === 'done') && (!!S.retired[key()] || S.heat);
  }

  /* ---------- view data (same values the page rendered) ---------- */

  function badges() {
    return {
      block: 'Block(' + S.bx + ',' + S.by + ')',
      thread: 'Thread(' + S.ty + ',' + S.tx + ') \u2192 C[' + row() + '][' + col() + ']',
      phase: S.sub === 'entry' ? '0' : String(S.phase + 1),
      step: String(stepIndex())
    };
  }

  function counters() {
    var ld = loadsDone(), fd = fmasDone();
    return {
      loads: String(ld),
      fmas: String(fd),
      sharedReads: String(2 * fd),
      blockLoads: fmt(ld * 100),
      blockReads: fmt(fd * 200),
      threadTrafficNum: String(ld),          // per-thread loads so far (→ 20)
      matrixTrafficNum: fmt(ld * 10000),      // whole-matrix loads so far (→ 200,000)
      threadTrafficBarPct: (ld / 200 * 100) + '%',            // vs naive per-thread 2N = 200
      matrixTrafficBarPct: (ld * 10000 / 2000000 * 100) + '%' // vs naive 2N³ = 2,000,000
    };
  }

  function formula() {
    var p = S.phase, k = S.k, sub = S.sub;
    var r = row(), c = col();
    var cv = cvalNow();
    var ask, bsk, prod;
    if (sub === 'entry') {
      return 'float Cval = 0;   // accumulator lives in a register';
    } else if (sub === 'loadA') {
      return 'As[' + S.ty + '][' + S.tx + '] = A[' + r + '][' + (p * T + S.tx) + ']  // = ' + aVal(r, p * T + S.tx) + ' \u2190 global \u2192 shared';
    } else if (sub === 'loadB') {
      return 'Bs[' + S.ty + '][' + S.tx + '] = B[' + (p * T + S.ty) + '][' + c + ']  // = ' + bVal(p * T + S.ty, c) + ' \u2190 global \u2192 shared';
    } else if (sub === 'bar1') {
      return '__syncthreads();  // tiles fully staged \u2014 safe to read';
    } else if (sub === 'mac') {
      ask = aVal(r, p * T + k); bsk = bVal(p * T + k, c); prod = ask * bsk;
      return 'Cval += As[' + S.ty + '][' + k + '] * Bs[' + k + '][' + S.tx + ']  // ' + ask + ' \u00d7 ' + bsk + ' = ' + fmt(prod);
    } else if (sub === 'bar2') {
      return '__syncthreads();  // done reading \u2014 safe to overwrite';
    } else if (sub === 'write' || sub === 'done') {
      return 'C[' + r + '][' + c + '] = Cval;  // ' + fmt(cv);
    }
    return '';
  }

  function varsStrip() {
    var sub = S.sub, p = S.phase, k = S.k;
    var r = row(), c = col();
    var cv = cvalNow();
    return 'p=<b>' + (sub === 'entry' ? 0 : p) + '</b> \u00b7 k=<b>' + (sub === 'mac' ? k : '\u2013') +
      '</b> \u00b7 ty=<b>' + S.ty + '</b> \u00b7 tx=<b>' + S.tx + '</b> \u00b7 Row=<b>' + r + '</b> \u00b7 Col=<b>' + c +
      '</b> \u00b7 Cval=<b>' + fmt(cv) + '</b> \u00b7 step <b>' + stepIndex() + '/' + TOTAL_STEPS + '</b>';
  }

  function narration() {
    var p = S.phase, k = S.k, sub = S.sub;
    var r = row(), c = col();
    var ty = S.ty, tx = S.tx;
    var cv = cvalNow();
    var ask, bsk, prod;
    if (sub === 'entry') {
      return '<b>Kernel entry.</b> 10,000 threads as a 10\u00d710 grid of 10\u00d710 blocks, all running this one function \u2014 <span class="term" data-tip="Single Program, Multiple Data: one kernel, each thread picks its own data via its IDs.">SPMD</span>. Thread(' + ty + ',' + tx + ') of Block(' + S.bx + ',' + S.by + ') owns C[' + r + '][' + c + ']. Press <b>Play</b> or step through.';
    } else if (sub === 'loadA') {
      return '<code>As[ty][tx] = A[Row*Width + p*TILE_WIDTH + tx];</code> \u2014 <b>LOAD</b> (phase ' + (p + 1) + '/10). Thread(' + ty + ',' + tx + ') copies A[' + r + '][' + (p * T + tx) + '] = <b>' + aVal(r, p * T + tx) + '</b> into shared As[' + ty + '][' + tx + ']. All 100 threads do the same \u2192 the whole A-tile lands in the SM\u2019s shared memory. One of just 2 global loads this phase \u2014 the naive kernel would need 20 for the same math.';
    } else if (sub === 'loadB') {
      return '<code>Bs[ty][tx] = B[(p*TILE_WIDTH + ty)*Width + Col];</code> \u2014 Thread(' + ty + ',' + tx + ') copies B[' + (p * T + ty) + '][' + c + '] = <b>' + bVal(p * T + ty, c) + '</b> into Bs[' + ty + '][' + tx + ']. Both tiles staged: 200 loads this phase serve 100 threads \u2014 each element will be read 10\u00d7.';
    } else if (sub === 'bar1') {
      return '<code>__syncthreads();</code> \u2014 <b>BARRIER</b> (magenta wave). Thread(' + ty + ',' + tx + ') is about to read As[' + ty + '][k] and Bs[k][' + tx + '] \u2014 cells filled by other threads. Nobody multiplies until all 200 stores are visible.';
    } else if (sub === 'mac') {
      ask = aVal(r, p * T + k); bsk = bVal(p * T + k, c); prod = ask * bsk;
      return '<code>Cval += As[ty][k] * Bs[k][tx];</code> \u2014 k=' + k + ': As[' + ty + '][' + k + '] \u00d7 Bs[' + k + '][' + tx + '] = ' + ask + ' \u00d7 ' + bsk + ' = <b>' + fmt(prod) + '</b> \u2192 Cval = <b>' + fmt(cv) + '</b>. Both operands are in shared memory \u2014 zero DRAM traffic in this loop.';
    } else if (sub === 'bar2') {
      return p < PH - 1
        ? '<code>__syncthreads();</code> \u2014 <b>BARRIER #2</b>. Everyone finished reading phase ' + (p + 1) + '\u2019s tiles before anyone overwrites them in phase ' + (p + 2) + '. Skip this and fast warps corrupt slow warps\u2019 math \u2014 the #1 student bug.'
        : '<code>__syncthreads();</code> \u2014 <b>BARRIER #2</b> (last phase: no overwrite follows, so it costs ~nothing here). In every earlier phase it stopped a fast thread from clobbering tiles a slow thread was still reading.';
    } else if (sub === 'write') {
      return '<code>C[Row*Width + Col] = Cval;</code> \u2014 Thread(' + ty + ',' + tx + ') writes C[' + r + '][' + c + '] = <b>' + fmt(cv) + '</b> (green flash). 20 global loads \u00b7 100 FMAs \u00b7 1 store. Block(' + S.bx + ',' + S.by + ') retires \u2014 watch the grid map.';
    } else if (sub === 'done') {
      return S.heat
        ? '<b>All 100 blocks retired.</b> 10,000 threads \u00d7 100 FMAs = <b>' + fmt(1000000) + '</b> multiply-adds; DRAM reads: <span class="red">2,000,000 naive</span> vs <span class="green">200,000 tiled</span>. One loop nest, every page of this site.'
        : '<b>Block(' + S.bx + ',' + S.by + ') retired.</b> Thread(' + ty + ',' + tx + ') tally: 20 global loads (naive: 200), 100 FMAs, 200 shared reads, 1 store. Pick another block on the map, or hit <b>Run all 100 blocks</b>.';
    }
    return '';
  }

  /* phase ribbon p0–p9 (same class states the page computed) */
  function phaseRibbon() {
    var p = S.phase, sub = S.sub;
    var out = [];
    for (var rp = 0; rp < PH; rp++) {
      var state = sub === 'entry' ? (rp === 0 ? 'cur' : '') : (rp < p ? 'done' : rp === p ? 'cur' : '');
      if (sub === 'write' || sub === 'done') state = 'done';
      out.push({ p: rp, state: state });
    }
    return out;
  }

  /* product chips for the current phase (values + per-chip state) */
  function productChips() {
    var p = S.phase, k = S.k, sub = S.sub;
    var i = idxOf(sub);
    var r = row(), c = col();
    var ty = S.ty, tx = S.tx;
    var out = [];
    for (var ck = 0; ck < T; ck++) {
      var cprod = termOf(p, ck);
      var state = '';
      if (sub === 'mac') { if (ck < k) state = 'done'; else if (ck === k) state = 'cur'; }
      else if (i >= 4 || sub === 'write' || sub === 'done') state = 'done';
      out.push({
        k: ck, value: cprod, state: state,
        title: 'As[' + ty + '][' + ck + '] \u00d7 Bs[' + ck + '][' + tx + '] = ' +
          aVal(r, p * T + ck) + ' \u00d7 ' + bVal(p * T + ck, c)
      });
    }
    return { chips: out, label: 'As[' + ty + '][k]\u00b7Bs[k][' + tx + '] (phase ' + p + ')' };
  }

  /* thread grid: warp tinting = linear index ty*10+tx, warp = idx>>5 */
  function threadGrid() {
    var out = [];
    for (var t2 = 0; t2 < 100; t2++) {
      var tty = (t2 / 10) | 0, ttx = t2 % 10;
      out.push({
        ty: tty, tx: ttx, warp: t2 >> 5, focus: tty === S.ty && ttx === S.tx,
        title: 'Thread(ty=' + tty + ', tx=' + ttx + ') \u2192 C[' + (S.by * 10 + tty) + '][' + (S.bx * 10 + ttx) + '] \u2014 click to focus'
      });
    }
    return out;
  }

  /* A window (rows by*10..+9, cols p*10..+9) */
  function aWindow() {
    var p = S.phase, sub = S.sub, out = [];
    for (var af = 0; af < 100; af++) {
      var awr = (af / 10) | 0, awc = af % 10;
      out.push({
        r: S.by * 10 + awr, c: p * T + awc, value: aVal(S.by * 10 + awr, p * T + awc),
        focus: awr === S.ty && awc === S.tx,
        src: sub === 'loadA' && awr === S.ty && awc === S.tx
      });
    }
    return { cells: out, title: 'A rows ' + (S.by * 10) + '\u2013' + (S.by * 10 + 9) + ', cols ' + (p * T) + '\u2013' + (p * T + 9) };
  }

  /* B window (rows p*10..+9, cols bx*10..+9) */
  function bWindow() {
    var p = S.phase, sub = S.sub, out = [];
    for (var bf = 0; bf < 100; bf++) {
      var bwr = (bf / 10) | 0, bwc = bf % 10;
      out.push({
        r: p * T + bwr, c: S.bx * 10 + bwc, value: bVal(p * T + bwr, S.bx * 10 + bwc),
        focus: bwr === S.ty && bwc === S.tx,
        src: sub === 'loadB' && bwr === S.ty && bwc === S.tx
      });
    }
    return { cells: out, title: 'B rows ' + (p * T) + '\u2013' + (p * T + 9) + ', cols ' + (S.bx * 10) + '\u2013' + (S.bx * 10 + 9) };
  }

  /* shared tiles: As filled from loadA onward, Bs from loadB onward;
     Bs shows phase p-1 leftovers (stale) before its first load */
  function asTile() {
    var p = S.phase, sub = S.sub, i = idxOf(sub);
    var asLoaded = sub !== 'entry';
    var out = [];
    for (var asf = 0; asf < 100; asf++) {
      var air = (asf / 10) | 0, aic = asf % 10;
      var cell = { r: air, c: aic, loaded: asLoaded, focus: false, kpair: false, rowhl: false, value: null };
      if (asLoaded) {
        cell.focus = air === S.ty && aic === S.tx;
        if (sub === 'mac') {
          if (air === S.ty && aic === S.k) cell.kpair = true;
          else if (air === S.ty) cell.rowhl = true;
        }
        cell.value = aVal(S.by * 10 + air, p * T + aic);
      }
      out.push(cell);
    }
    return { cells: out, loaded: asLoaded, title: 'As \u00b7 shared \u00b7 phase ' + p };
  }
  function bsTile() {
    var p = S.phase, sub = S.sub, i = idxOf(sub);
    var bsLoaded = sub !== 'entry' && i >= 1;
    var out = [];
    for (var bsf = 0; bsf < 100; bsf++) {
      var bir = (bsf / 10) | 0, bic = bsf % 10;
      var cell = { r: bir, c: bic, loaded: bsLoaded, stale: false, focus: false, kpair: false, colhl: false, value: null };
      if (bsLoaded) {
        cell.focus = bir === S.ty && bic === S.tx;
        if (sub === 'mac') {
          if (bir === S.k && bic === S.tx) cell.kpair = true;
          else if (bic === S.tx) cell.colhl = true;
        }
        cell.value = bVal(p * T + bir, S.bx * 10 + bic);
      } else if (p > 0) {
        cell.stale = true;
        cell.value = bVal((p - 1) * T + bir, S.bx * 10 + bic);
      }
      out.push(cell);
    }
    return { cells: out, loaded: bsLoaded, title: 'Bs \u00b7 shared \u00b7 phase ' + p };
  }

  /* C window (heat mode after "Run all 100 blocks", otherwise the block's 10×10 slice) */
  function cWindow() {
    var out = [];
    var written = isWritten();
    for (var cf = 0; cf < 100; cf++) {
      var crw = (cf / 10) | 0, ccw = cf % 10;
      var cr = S.by * 10 + crw, cc = S.bx * 10 + ccw;
      var cell = { r: crw, c: ccw, gr: cr, gc: cc, focus: crw === S.ty && ccw === S.tx };
      if (S.heat) {
        var v = computeFullC()[cr * N + cc];
        cell.value = v;
        cell.color = heatColor(v);
        cell.title = 'C[' + cr + '][' + cc + '] = ' + fmt(v);
      } else if (written && cell.focus) {
        cell.written = true;
        cell.title = 'C[' + cr + '][' + cc + '] = ' + fmt(cvalNow());
      } else {
        cell.title = 'C[' + cr + '][' + cc + '] \u2014 computed by Thread(' + ccw + ',' + crw + ') of this block';
      }
      out.push(cell);
    }
    return {
      cells: out,
      title: S.heat ? 'C \u2014 final (heat = value)' : 'C rows ' + (S.by * 10) + '\u2013' + (S.by * 10 + 9) + ', cols ' + (S.bx * 10) + '\u2013' + (S.bx * 10 + 9)
    };
  }

  /* grid map (100 blocks; heat averages after runAll) */
  function mapState() {
    var out = [];
    var stats = S.heat ? fullCStats() : null;
    for (var m = 0; m < 100; m++) {
      var mx = m % 10, my = (m / 10) | 0, mk = mx + ',' + my;
      var cell = { bx: mx, by: my, selected: mx === S.bx && my === S.by, retired: !!S.retired[mk] };
      if (S.heat) {
        cell.avg = stats.blockAvg[my * 10 + mx];
        cell.color = heatColor(stats.blockAvg[my * 10 + mx]);
        cell.title = 'Block(bx=' + mx + ', by=' + my + ') \u00b7 avg C \u2248 ' + fmt(Math.round(stats.blockAvg[my * 10 + mx]));
      } else {
        cell.title = 'Block(bx=' + mx + ', by=' + my + ') \u2014 C rows ' + (my * 10) + '\u2013' + (my * 10 + 9) + ', cols ' + (mx * 10) + '\u2013' + (mx * 10 + 9);
      }
      out.push(cell);
    }
    return out;
  }

  /* Cval readout under the C window (page mm-cvalout) */
  function cvalOut() {
    var r = row(), c = col();
    var written = isWritten();
    if (S.heat) {
      return 'all 10,000 elements computed \u00b7 C[' + r + '][' + c + '] = ' + fmt(computeFullC()[r * N + c]);
    }
    return written
      ? 'C[' + r + '][' + c + '] = <b class="green">' + fmt(cvalNow()) + '</b> \u2713 written'
      : 'C[' + r + '][' + c + '] \u2014 not written yet';
  }

  return {
    // plain serializable state (the page's S minus playing/timer, which are UI-only)
    state: S,
    constants: { T: T, N: N, PH: PH, TOTAL_STEPS: TOTAL_STEPS },
    row: row, col: col, key: key,
    loadsDone: loadsDone, fmasDone: fmasDone, sharedReadsDone: function () { return 2 * fmasDone(); },
    termOf: termOf, cvalNow: cvalNow, stepIndex: stepIndex, idxOf: idxOf,
    advance: advance, advanceToNextPhase: advanceToNextPhase,
    setBlock: setBlock, setThread: setThread, reset: reset, runAll: runAll,
    isWritten: isWritten,
    badges: badges, counters: counters, formula: formula, varsStrip: varsStrip,
    narration: narration, phaseRibbon: phaseRibbon, productChips: productChips,
    threadGrid: threadGrid, aWindow: aWindow, bWindow: bWindow,
    asTile: asTile, bsTile: bsTile, cWindow: cWindow, mapState: mapState,
    cvalOut: cvalOut, regionFor: regionFor
  };
}
