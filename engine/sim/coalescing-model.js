/* ============================================================
   coalescing-model.js — warp-load coalescing cost model
   ------------------------------------------------------------
   VERBATIM port of the coalescing demo in memory.html
   (original lines 709–807: COAL_INFO + renderCoal's math).

   Unchanged on purpose:
   - the 4 patterns: consecutive (stride 1) / stride 2 / stride 4 /
     scattered (random), with the same transaction counts
     (1 / 2 / 4 / 32)
   - 128-B segments; base 0x1000; 4-byte floats; one row = one
     aligned 128-B segment
   - hex address generation: '0x' + (0x1000 + seg*32*4).toString(16)
     → 0x1000, 0x1080, 0x1100, 0x1180
   - bytes fetched = tx × 128; bytes wanted = 128;
     bandwidth utilization = 128 / fetched × 100 (100% / 50% /
     25% / 3.1%), bar color thresholds (≥75 green, ≥40 amber,
     else red), bar width max(util, 1.5)
   - the scattered zoom-out: 8 of 32 segments shown, lit word
     (s·11+5) % 32, '…and 24 more segments exactly like these'
   - the same narration text per pattern
   ============================================================ */

/* pattern metadata — tx = transaction count; narr is the page's narration, verbatim */
export const COAL_MODES = {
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

export const SEGMENT_BYTES = 128;
export const WORD_BYTES = 4;
export const BASE_ADDR = 0x1000;
export const SCATTERED_SEGMENTS_SHOWN = 8; // the page renders 8 of the 32 segments

/* Build the model for one pattern. All numbers below are the exact
   values the demo's stats strip displayed. */
export function coalescingModel(mode) {
  var info = COAL_MODES[mode];
  var tx = info.tx;
  var fetched = tx * SEGMENT_BYTES;
  var util = SEGMENT_BYTES / fetched * 100;
  var model = {
    mode: mode,
    tx: tx,
    transactionsText: String(tx),
    fetchedBytes: fetched,
    fetchedText: Math.round(fetched).toLocaleString('en-US') + ' B',
    wantedBytes: SEGMENT_BYTES,
    wantedText: '128 B',
    utilizationPct: util,
    utilizationDisplay: (util >= 10 ? util.toFixed(0) : util.toFixed(1)) + '%',
    barWidthPct: Math.max(util, 1.5), // fill.style.width in the page
    barColor: util >= 75 ? 'green' : util >= 40 ? 'amber' : 'red', // var(--green)/var(--amber)/var(--red)
    narration: info.narr,
    segments: []
  };

  if (mode === 'scattered') {
    /* the page's zoomed-out scatter: every request lands in its own
       128-B segment; 8 of 32 shown, lit word = (s*11+5) % 32 */
    model.zoomNote = 'Zoomed out \u2014 every request lands in a different 128-B segment (8 of 32 shown):';
    model.trailingNote = '\u2026and 24 more segments exactly like these. The hardware must fetch <b>32 \u00d7 128 B</b> to deliver 128 useful bytes.';
    model.segmentsShown = SCATTERED_SEGMENTS_SHOWN;
    for (var s = 0; s < tx; s++) {
      var lit = (s * 11 + 5) % 32;
      var words = [];
      for (var w = 0; w < 32; w++) {
        words.push(w === lit
          ? { state: 'req', thread: s, label: 'T' + s, title: 'thread ' + s + ' wants this word \u2014 the whole segment is fetched' }
          : { state: 'waste', thread: null, label: '', title: 'fetched from DRAM, never used' });
      }
      model.segments.push({
        index: s + 1,
        headerMono: 'segment ' + (s + 1),
        headerText: 'thread T' + (s < 10 ? '0' + s : s) + ' wants 1 word \u2014 all 128 B fetched',
        litWord: lit,
        thread: s,
        requestCount: 1,
        words: words
      });
    }
  } else {
    /* stride patterns: 4 aligned segments of 32 words; thread t reads word t*stride */
    var stride = mode === 'consecutive' ? 1 : mode === 'stride2' ? 2 : 4;
    model.segmentsShown = 4;
    var reqWord = [];
    for (var t = 0; t < 32; t++) reqWord[t * stride] = t;
    for (var seg = 0; seg < 4; seg++) {
      var base = seg * 32;
      var cnt = 0;
      for (var w2 = 0; w2 < 32; w2++) {
        if (reqWord[base + w2] !== undefined) cnt++;
      }
      var addr = '0x' + (BASE_ADDR + base * WORD_BYTES).toString(16).toUpperCase();
      var words3 = [];
      for (var w3 = 0; w3 < 32; w3++) {
        var th = reqWord[base + w3];
        words3.push(th !== undefined
          ? { state: 'req', thread: th, label: String(th), title: 'thread ' + th + ' reads this word' }
          : { state: cnt ? 'waste' : 'untouched', thread: null, label: '', title: cnt ? 'fetched, wasted' : 'never fetched' });
      }
      model.segments.push({
        index: seg,
        addr: addr,
        headerMono: addr,
        statusText: cnt ? cnt + ' request' + (cnt > 1 ? 's' : '') + ' \u2192 1 transaction' : 'untouched \u2014 never fetched',
        requestCount: cnt,
        words: words3
      });
    }
  }
  return model;
}
