/* ============================================================
   coalescing.test.js — parity tests for engine/sim/coalescing-model.js
   against the ORIGINAL coalescing demo in memory.html (lines
   709–807: COAL_INFO + renderCoal).

   Reference method (per task spec): the original inline JS was
   copied verbatim into tests/fixtures/memory-reference.mjs and
   EXECUTED under a micro-DOM stub that captures every write. The
   pinned values below are what the stub captured, and the
   differential tests rebuild the exact stage HTML from the
   module's data model and require byte-for-byte equality with the
   page's own innerHTML string.

   Hand-checked facts:
   - 128-B aligned segments, 4-byte floats, base address 0x1000;
     seg addresses 0x1000 / 0x1080 / 0x1100 / 0x1180.
   - tx counts 1/2/4/32; fetched = tx·128 → util = 128/fetched·100
     = 100% / 50% / 25% / 3.125% (displayed '3.1%').
   - bar fill width = max(util, 1.5); color ≥75 green, ≥40 amber,
     else red.
   - scattered shows 8 of 32 segments; lit word = (s·11+5) % 32
     → first eight: 5, 16, 27, 6, 17, 28, 7, 18.
   ============================================================ */

import test from 'node:test';
import assert from 'node:assert/strict';

import * as M from '../engine/sim/coalescing-model.js';
import { renderCoalWith, COAL_INFO } from './fixtures/memory-reference.mjs';

/* ---------- constants ---------- */

test('constants: 128-B segments, 4-B words, base 0x1000, 8 segments shown when scattered', () => {
  assert.equal(M.SEGMENT_BYTES, 128);
  assert.equal(M.WORD_BYTES, 4);
  assert.equal(M.BASE_ADDR, 0x1000);
  assert.equal(M.SCATTERED_SEGMENTS_SHOWN, 8); // "8 of 32 shown" in the page's zoom note
});

/* ---------- transaction counts (the headline numbers) ---------- */

test('transaction counts pinned: 1 / 2 / 4 / 32', () => {
  assert.equal(M.coalescingModel('consecutive').tx, 1);
  assert.equal(M.coalescingModel('stride2').tx, 2);
  assert.equal(M.coalescingModel('stride4').tx, 4);
  assert.equal(M.coalescingModel('scattered').tx, 32);
  assert.deepEqual(Object.keys(M.COAL_MODES).map(k => M.COAL_MODES[k].tx), [1, 2, 4, 32]);
});

/* ---------- stats strip (what the page's four readouts showed) ---------- */

test('stats strip pinned per pattern: fetched bytes, utilization, bar width & color', () => {
  const expected = {
    consecutive: { fetchedText: '128 B',  util: 100,   display: '100%',  width: 100,    color: 'green' },
    stride2:     { fetchedText: '256 B',  util: 50,    display: '50%',   width: 50,     color: 'amber' },
    stride4:     { fetchedText: '512 B',  util: 25,    display: '25%',   width: 25,     color: 'red'   },
    scattered:   { fetchedText: '4,096 B', util: 3.125, display: '3.1%', width: 3.125,  color: 'red'   }
  };
  for (const [mode, x] of Object.entries(expected)) {
    const m = M.coalescingModel(mode);
    assert.equal(m.fetchedBytes, x.util === 100 ? 128 : Math.round(128 / (x.util / 100)));
    assert.equal(m.fetchedText, x.fetchedText, mode);
    assert.equal(m.wantedText, '128 B', mode); // 'used' readout is always 128 B
    assert.equal(m.utilizationPct, x.util, mode);
    assert.equal(m.utilizationDisplay, x.display, mode); // 3.125% renders as '3.1%'
    assert.equal(m.barWidthPct, x.width, mode);
    assert.equal(m.barColor, x.color, mode); // var(--green)/var(--amber)/var(--red)
  }
});

test('utilization bar color thresholds: ≥75 green, ≥40 amber, else red', () => {
  // the four patterns hit all three branches of the page's ternary
  assert.equal(M.coalescingModel('consecutive').barColor, 'green'); // 100%
  assert.equal(M.coalescingModel('stride2').barColor, 'amber');     // 50%
  assert.equal(M.coalescingModel('stride4').barColor, 'red');       // 25%
  assert.equal(M.coalescingModel('scattered').barColor, 'red');     // 3.125%
  // bar width floors at 1.5% — scattered's 3.125% stays above the floor
  assert.equal(M.coalescingModel('scattered').barWidthPct, Math.max(3.125, 1.5));
});

/* ---------- stride segments: addresses, request counts, status text ---------- */

test('stride patterns: four aligned segments at 0x1000/0x1080/0x1100/0x1180', () => {
  for (const mode of ['consecutive', 'stride2', 'stride4']) {
    const m = M.coalescingModel(mode);
    assert.deepEqual(m.segments.map(s => s.addr), ['0x1000', '0x1080', '0x1100', '0x1180'], mode);
    assert.equal(m.segmentsShown, 4, mode);
  }
});

test('consecutive: all 32 requests in segment 0; segments 1–3 untouched', () => {
  const m = M.coalescingModel('consecutive');
  assert.deepEqual(m.segments.map(s => s.requestCount), [32, 0, 0, 0]);
  assert.equal(m.segments[0].statusText, '32 requests → 1 transaction');
  assert.equal(m.segments[1].statusText, 'untouched — never fetched');
  assert.equal(m.segments[2].statusText, 'untouched — never fetched');
  assert.equal(m.segments[3].statusText, 'untouched — never fetched');
  // thread t reads word t: word w of segment 0 carries label t=w
  assert.deepEqual(m.segments[0].words.map(w => w.label),
    ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15',
     '16', '17', '18', '19', '20', '21', '22', '23', '24', '25', '26', '27', '28', '29', '30', '31']);
  // untouched segments: every cell 'never fetched', no waste class
  assert.ok(m.segments[1].words.every(w => w.state === 'untouched' && w.title === 'never fetched'));
});

test('stride2: 16 requests in segments 0–1, none in 2–3', () => {
  const m = M.coalescingModel('stride2');
  assert.deepEqual(m.segments.map(s => s.requestCount), [16, 16, 0, 0]);
  assert.equal(m.segments[0].statusText, '16 requests → 1 transaction');
  assert.equal(m.segments[2].statusText, 'untouched — never fetched');
  // thread t reads word 2t → within segment 0: words 0,2,4,…,30 carry threads 0…15
  const lit0 = m.segments[0].words.map((w, i) => w.state === 'req' ? i : -1).filter(i => i >= 0);
  assert.deepEqual(lit0, [0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30]);
  assert.deepEqual(m.segments[0].words.filter(w => w.state === 'req').map(w => w.label),
    ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15']);
  // odd words of a hit segment are 'fetched, wasted'
  assert.equal(m.segments[0].words[1].state, 'waste');
  assert.equal(m.segments[0].words[1].title, 'fetched, wasted');
});

test('stride4: 8 requests in each of all four segments', () => {
  const m = M.coalescingModel('stride4');
  assert.deepEqual(m.segments.map(s => s.requestCount), [8, 8, 8, 8]);
  assert.ok(m.segments.every(s => s.statusText === '8 requests → 1 transaction'));
  // thread t reads word 4t → words 0,4,8,…,124 → 8 lit words per 32-word segment
  for (const seg of m.segments) {
    const lit = seg.words.map((w, i) => w.state === 'req' ? i : -1).filter(i => i >= 0);
    assert.deepEqual(lit, [0, 4, 8, 12, 16, 20, 24, 28]);
  }
  // thread labels across the four segments: 0…31
  assert.deepEqual(m.segments.flatMap(s => s.words.filter(w => w.state === 'req').map(w => w.label)),
    Array.from({ length: 32 }, (_, t) => String(t)));
});

/* ---------- scattered: the zoom-out view ---------- */

test('scattered: 32 transactions, model carries all 32 segments, view shows 8', () => {
  const m = M.coalescingModel('scattered');
  assert.equal(m.segments.length, 32);          // one segment per request
  assert.equal(m.segmentsShown, 8);              // the page renders 8 of them
  assert.equal(m.zoomNote, 'Zoomed out — every request lands in a different 128-B segment (8 of 32 shown):');
  assert.equal(m.trailingNote, '…and 24 more segments exactly like these. The hardware must fetch <b>32 × 128 B</b> to deliver 128 useful bytes.');
});

test('scattered: lit word per segment = (s·11+5) mod 32 — first eight pinned', () => {
  const m = M.coalescingModel('scattered');
  assert.deepEqual(m.segments.slice(0, 8).map(s => s.litWord), [5, 16, 27, 6, 17, 28, 7, 18]);
  // the full sequence stays in [0,32) and hits every residue once (11 is coprime to 32)
  const all = m.segments.map(s => s.litWord);
  assert.equal(Math.max(...all), 31);
  assert.equal(new Set(all).size, 32);
  // segment headers: 'segment N' + 'thread TNN wants 1 word — all 128 B fetched'
  assert.equal(m.segments[0].headerMono, 'segment 1');
  assert.equal(m.segments[0].headerText, 'thread T00 wants 1 word — all 128 B fetched');
  assert.equal(m.segments[7].headerMono, 'segment 8');
  assert.equal(m.segments[7].headerText, 'thread T07 wants 1 word — all 128 B fetched');
  assert.equal(m.segments[10].headerText, 'thread T10 wants 1 word — all 128 B fetched'); // two digits
  // lit cell: label T<s>, waste cells empty with the DRAM title
  assert.equal(m.segments[0].words[5].state, 'req');
  assert.equal(m.segments[0].words[5].label, 'T0');
  assert.equal(m.segments[0].words[5].title, 'thread 0 wants this word — the whole segment is fetched');
  assert.equal(m.segments[0].words[0].state, 'waste');
  assert.equal(m.segments[0].words[0].title, 'fetched from DRAM, never used');
});

/* ---------- narrations (verbatim page text) ---------- */

test('per-pattern narration matches the page COAL_INFO verbatim', () => {
  for (const mode of ['consecutive', 'stride2', 'stride4', 'scattered']) {
    assert.equal(M.COAL_MODES[mode].narr, COAL_INFO[mode].narr, mode);
    assert.equal(M.coalescingModel(mode).narration, COAL_INFO[mode].narr, mode);
  }
});

/* ---------- differential: rebuild the page's exact stage HTML ---------- */

function rebuildStageHtml(m) {
  let html = '';
  if (m.mode === 'scattered') {
    html += '<p class="coal-zoom">' + m.zoomNote + '</p>';
    html += '<div class="coal-scatter">';
    for (const seg of m.segments.slice(0, m.segmentsShown)) {
      html += '<div class="coal-seg hit">';
      html += '<div class="coal-segh"><span class="mono">' + seg.headerMono + '</span><span>' + seg.headerText + '</span></div>';
      html += '<div class="coal-cells mini">';
      for (const w of seg.words) {
        html += w.state === 'req'
          ? '<div class="coal-cell req" title="' + w.title + '">' + w.label + '</div>'
          : '<div class="coal-cell waste" title="' + w.title + '"></div>';
      }
      html += '</div></div>';
    }
    html += '</div>';
    html += '<p class="coal-zoom">' + m.trailingNote + '</p>';
  } else {
    for (const seg of m.segments) {
      html += '<div class="coal-seg' + (seg.requestCount ? ' hit' : '') + '">';
      html += '<div class="coal-segh"><span class="mono">' + seg.headerMono + '</span><span>' + seg.statusText + '</span></div>';
      html += '<div class="coal-cells">';
      for (const w of seg.words) {
        html += w.state === 'req'
          ? '<div class="coal-cell req" title="' + w.title + '">' + w.label + '</div>'
          : '<div class="coal-cell' + (seg.requestCount ? ' waste' : '') + '" title="' + w.title + '"></div>';
      }
      html += '</div></div>';
    }
  }
  return html;
}

test('differential: stage HTML rebuilt from the model equals the page render byte-for-byte (all 4 patterns)', () => {
  for (const mode of ['consecutive', 'stride2', 'stride4', 'scattered']) {
    const cap = renderCoalWith(mode); // runs the ORIGINAL renderCoal
    const m = M.coalescingModel(mode);
    assert.equal(cap['coal-stage.innerHTML'], rebuildStageHtml(m), 'stage HTML differs for ' + mode);
  }
});

test('differential: stats strip values equal the page writes (all 4 patterns)', () => {
  const colorMap = { 'var(--green)': 'green', 'var(--amber)': 'amber', 'var(--red)': 'red' };
  for (const mode of ['consecutive', 'stride2', 'stride4', 'scattered']) {
    const cap = renderCoalWith(mode);
    const m = M.coalescingModel(mode);
    assert.equal(cap['coal-tx.textContent'], m.transactionsText, mode);
    assert.equal(cap['coal-fetched.textContent'], m.fetchedText, mode);
    assert.equal(cap['coal-used.textContent'], m.wantedText, mode);
    assert.equal(cap['coal-util-fill.style.width'], m.barWidthPct + '%', mode);
    assert.equal(colorMap[cap['coal-util-fill.style.background']], m.barColor, mode);
    assert.equal(cap['coal-util-pct.textContent'], m.utilizationDisplay, mode);
    assert.equal(cap['coal-narr.innerHTML'], '<span>' + m.narration + '</span>', mode);
  }
});
