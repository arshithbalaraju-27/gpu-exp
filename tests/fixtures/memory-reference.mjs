/* ============================================================
   memory-reference.mjs — REFERENCE FIXTURE, DO NOT EDIT LOGIC
   ------------------------------------------------------------
   Verbatim copy of the inline logic in memory.html:
   - helpers (lines 443–452): fmt, fmtTime, logPct
   - one-load journey (lines 577–639): jrnState, jrnTotal, jrnLegs
     (jrnState's DOM reads replaced by an explicit state object —
      the page built {cached, coal, T} from two widgets)
   - coalescing demo (lines 710–798): COAL_INFO, coalMode,
     renderCoal — run UNMODIFIED under a micro-DOM stub
   - traffic calculator (lines 810–857): ERAS, recalc — run
     UNMODIFIED under the same stub

   The stub ($ + document.querySelector) only records what the
   original functions write, so tests can compare the captured
   strings/numbers against engine/sim/* outputs. All computation
   lines below are byte-for-byte the page's.
   ============================================================ */

/* ---------------- helpers (verbatim) ---------------- */
function fmt(n) { return Math.round(n).toLocaleString('en-US'); }
function fmtTime(sec) {
  if (sec < 1e-6) return (sec * 1e9).toFixed(1) + ' ns';
  if (sec < 1e-3) return (sec * 1e6).toFixed(1) + ' \u00b5s';
  return (sec * 1e3).toFixed(2) + ' ms';
}
function logPct(v, max) {
  var p = Math.log10(1 + Math.max(0, v)) / Math.log10(1 + Math.max(1, max)) * 100;
  return Math.max(3, Math.min(100, p));
}

/* ---------------- one load's journey (verbatim) ---------------- */
function jrnTotal(st) {
  if (st.cached === 'l1') return 30 + (st.T - 1) * 2;
  if (st.cached === 'l2') return 30 + (st.T - 1) * 2 + 200 * st.T;
  return 30 + (st.T - 1) * 2 + 200 + 600 * st.T;
}

function jrnLegs(st) {
  var total = jrnTotal(st);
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

/* ---------------- coalescing demo (verbatim COAL_INFO + renderCoal) ---------------- */
var COAL_INFO = {
  consecutive: {
    tx: 1,
    narr: 'Threads 0\u201331 read <b>consecutive</b> floats \u2014 all 32 requests fall inside one aligned 128-B segment \u2192 <b>1 transaction</b>. Every fetched byte is used. This is what <code>x = input[threadIdx.x]</code> does.'
  },
  stride2: {
    tx: 2,
    narr: 'Every other float is read: requests spread across 256 B \u2192 <b>2 transactions</b>, and half of each fetched segment is thrown away. Culprits: a <code>float2</code> array read as floats, or one wasted field per struct.'
  },
  stride4: {
    tx: 4,
    narr: 'One float in every four: 512 B touched \u2192 <b>4 transactions</b>, 25% utilization. Culprit: <code>float4</code> structures read element-wise, or a 2-D array walked with a stride-4 row.'
  },
  scattered: {
    tx: 32,
    narr: 'Random indices \u2014 a hash table, a particle lookup, indirect addressing: each request lands in its own segment \u2192 <b>32 transactions</b>, ~3% utilization. Chapter 9 shows how even reasonable-looking code lands here.'
  }
};

/* ---------------- traffic calculator (verbatim ERAS + recalc) ---------------- */
var ERAS = {
  g80: { bw: 86.4e9, flops: 367e9 },
  mid: { bw: 1e12, flops: 10e12 },
  h100: { bw: 3.35e12, flops: 67e12 }
};

/* ---------------- micro-DOM stub harness ----------------
   Provides just enough $/document for the ORIGINAL renderCoal and
   recalc bodies below to run unmodified, capturing every write. */
function makeStub() {
  var els = {};
  var captured = {};
  function el(id) {
    if (els[id]) return els[id];
    var style = {};
    var e = {
      value: '',
      textContent: '',
      innerHTML: '',
      style: style,
      classList: { add: function (c) { captured._cls = captured._cls || []; captured._cls.push(id + '+' + c); },
                   remove: function (c) { captured._cls = captured._cls || []; captured._cls.push(id + '-' + c); },
                   toggle: function () {} },
      setAttribute: function () {}
    };
    Object.defineProperty(e, 'textContent', {
      get: function () { return e._tc || ''; },
      set: function (v) { e._tc = String(v); captured[id + '.textContent'] = String(v); }
    });
    Object.defineProperty(e, 'innerHTML', {
      get: function () { return e._ih || ''; },
      set: function (v) { e._ih = String(v); captured[id + '.innerHTML'] = String(v); }
    });
    Object.defineProperty(e, 'value', {
      get: function () { return e._v || ''; },
      set: function (v) { e._v = String(v); captured[id + '.value'] = String(v); }
    });
    var styleProxy = new Proxy({}, {
      get: function (t, k) { return t[k]; },
      set: function (t, k, v) { t[k] = String(v); captured[id + '.style.' + k] = String(v); return true; }
    });
    e.style = styleProxy;
    els[id] = e;
    return e;
  }
  return {
    $: function (id) { return el(id); },
    document: null, // set per-run
    captured: captured
  };
}

/* ---------------- ORIGINAL renderCoal (verbatim body) ---------------- */
function renderCoalWith(mode) {
  var stub = makeStub();
  var $ = stub.$;
  var document = { querySelector: function () { return { dataset: { mode: mode } }; } };
  /* vvv verbatim from memory.html (coalMode inlined via the stub above) vvv */
  function coalMode() {
    var chip = document.querySelector('.coal-chip.on');
    return chip ? chip.dataset.mode : 'consecutive';
  }
  function renderCoal() {
    var mode = coalMode();
    var stage = $('coal-stage');
    var html = '';
    if (mode === 'scattered') {
      html += '<p class="coal-zoom">Zoomed out \u2014 every request lands in a different 128-B segment (8 of 32 shown):</p>';
      html += '<div class="coal-scatter">';
      for (var s = 0; s < 8; s++) {
        var lit = (s * 11 + 5) % 32;
        html += '<div class="coal-seg hit">';
        html += '<div class="coal-segh"><span class="mono">segment ' + (s + 1) + '</span><span>thread T' + (s < 10 ? '0' + s : s) + ' wants 1 word \u2014 all 128 B fetched</span></div>';
        html += '<div class="coal-cells mini">';
        for (var w = 0; w < 32; w++) {
          if (w === lit) {
            html += '<div class="coal-cell req" title="thread ' + s + ' wants this word \u2014 the whole segment is fetched">T' + s + '</div>';
          } else {
            html += '<div class="coal-cell waste" title="fetched from DRAM, never used"></div>';
          }
        }
        html += '</div></div>';
      }
      html += '</div>';
      html += '<p class="coal-zoom">\u2026and 24 more segments exactly like these. The hardware must fetch <b>32 \u00d7 128 B</b> to deliver 128 useful bytes.</p>';
    } else {
      var stride = mode === 'consecutive' ? 1 : mode === 'stride2' ? 2 : 4;
      var reqWord = [];
      for (var t = 0; t < 32; t++) reqWord[t * stride] = t;
      for (var seg = 0; seg < 4; seg++) {
        var base = seg * 32;
        var cnt = 0;
        for (var w2 = 0; w2 < 32; w2++) {
          if (reqWord[base + w2] !== undefined) cnt++;
        }
        var addr = '0x' + (0x1000 + base * 4).toString(16).toUpperCase();
        html += '<div class="coal-seg' + (cnt ? ' hit' : '') + '">';
        html += '<div class="coal-segh"><span class="mono">' + addr + '</span><span>' +
          (cnt ? cnt + ' request' + (cnt > 1 ? 's' : '') + ' \u2192 1 transaction' : 'untouched \u2014 never fetched') +
          '</span></div>';
        html += '<div class="coal-cells">';
        for (var w3 = 0; w3 < 32; w3++) {
          var th = reqWord[base + w3];
          if (th !== undefined) {
            html += '<div class="coal-cell req" title="thread ' + th + ' reads this word">' + th + '</div>';
          } else {
            html += '<div class="coal-cell' + (cnt ? ' waste' : '') + '" title="' + (cnt ? 'fetched, wasted' : 'never fetched') + '"></div>';
          }
        }
        html += '</div></div>';
      }
    }
    stage.innerHTML = html;

    var info = COAL_INFO[mode];
    var tx = info.tx;
    var fetched = tx * 128;
    var util = 128 / fetched * 100;
    $('coal-tx').textContent = tx;
    $('coal-fetched').textContent = fmt(fetched) + ' B';
    $('coal-used').textContent = '128 B';
    var fill = $('coal-util-fill');
    fill.style.width = Math.max(util, 1.5) + '%';
    fill.style.background = util >= 75 ? 'var(--green)' : util >= 40 ? 'var(--amber)' : 'var(--red)';
    $('coal-util-pct').textContent = util >= 10 ? util.toFixed(0) + '%' : util.toFixed(1) + '%';
    $('coal-narr').innerHTML = '<span>' + info.narr + '</span>';
  }
  /* ^^^ verbatim ^^^ */
  renderCoal();
  return stub.captured;
}

/* ---------------- ORIGINAL recalc (verbatim body) ---------------- */
function recalcWith(nVal, tVal, eraVal) {
  var stub = makeStub();
  var $ = stub.$;
  $('calc-n').value = String(nVal);
  $('calc-t').value = String(tVal);
  $('calc-era').value = String(eraVal);
  function recalc() {
    var N = +$('calc-n').value;
    var T = +$('calc-t').value;
    var era = ERAS[$('calc-era').value] || ERAS.mid;
    $('calc-n-val').textContent = N;
    $('calc-t-val').textContent = T;

    var loadsN = 2 * N * N * N;
    var loadsT = loadsN / T;
    var memN = (loadsN * 4) / era.bw;
    var memT = (loadsT * 4) / era.bw;
    var comp = loadsN / era.flops;

    $('calc-naive').textContent = fmt(loadsN);
    $('calc-tiled').textContent = fmt(loadsT);
    $('calc-red').textContent = T + '\u00d7';
    var pt = 2 * N / T;
    $('calc-pt').textContent = fmt(2 * N) + ' \u2192 ' + (pt < 10 ? pt.toFixed(1) : fmt(pt));
    $('calc-cgma').textContent = T + ' flop per load';
    var smBytes = 2 * T * T * 4;
    $('calc-tilesm').textContent = fmt(smBytes) + ' B' +
      (smBytes > 16384 ? ' \u2014 too big for a 16 KB SM!' : ' \u2014 fits even a 16 KB SM (GT200)');

    $('val-memn').textContent = fmtTime(memN);
    $('val-memt').textContent = fmtTime(memT);
    $('val-comp').textContent = fmtTime(comp);

    var max = Math.max(memN, memT, comp);
    $('bar-memn').style.width = logPct(memN, max) + '%';
    $('bar-memt').style.width = logPct(memT, max) + '%';
    $('bar-comp').style.width = logPct(comp, max) + '%';

    var r = memN / comp;
    var rt = memT / comp;
    var v = 'Naive: hauling input data alone takes <b>' + fmtTime(memN) + '</b> \u2014 <b>' + r.toFixed(1) + '\u00d7</b> the pure compute time (' + fmtTime(comp) + '). ';
    if (T === 1) {
      v += 'With T = 1 there is no reuse \u2014 every single load still goes to DRAM. Raise the tile width.';
    } else {
      v += 'Tiling at T = ' + T + ' cuts DRAM time to <b>' + fmtTime(memT) + '</b> (' + rt.toFixed(1) + '\u00d7 compute) \u2014 the kernel stops drowning in memory traffic. <a href=\'matmul.html\'>See the kernel \u2192</a>';
    }
    $('calc-verdict').innerHTML = '<span>' + v + '</span>';
  }
  recalc();
  return stub.captured;
}

/* --- fixture exports (logic above is untouched) --- */
export {
  fmt, fmtTime, logPct,
  jrnTotal, jrnLegs, COAL_INFO, ERAS,
  renderCoalWith, recalcWith
};
