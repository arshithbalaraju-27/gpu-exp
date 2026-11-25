/* ============================================================
   coalescing.test.js — engine/sim/coalescing-model.js

   Asserts the CORRECTED coalescing physics (not parity with the
   old page demo, which fetched whole 128-B segments even for the
   scattered case and called it ~3.1% utilization).

   Hand-checked facts:
   - 128-B aligned segments, 4-byte floats, base address 0x1000;
     seg addresses 0x1000 / 0x1080 / 0x1100 / 0x1180.
   - tx counts 1/2/4/32. Fetch granularity is a 32-B sector inside
     the 128-B line (hardware.html): the strided patterns sweep
     whole lines (fetched = tx·128 → 100% / 50% / 25% utilization),
     but the scattered case pays one 32-B sector per request:
     fetched = 32 × 32 = 1,024 B → 12.5% utilization.
   - bar fill width = max(util, 1.5); color ≥75 green, ≥40 amber,
     else red.
   - scattered shows 8 of 32 segments; lit word = (s·11+5) % 32
     → first eight: 5, 16, 27, 6, 17, 28, 7, 18.
   ============================================================ */

import test from 'node:test';
import assert from 'node:assert/strict';

import * as M from '../engine/sim/coalescing-model.js';

/* ---------- constants ---------- */

test('constants: 128-B segments, 32-B sectors, 4-B words, base 0x1000, 8 segments shown when scattered', () => {
  assert.equal(M.SEGMENT_BYTES, 128);
  assert.equal(M.SECTOR_BYTES, 32);   // the corrected granularity
  assert.equal(M.WORD_BYTES, 4);
  assert.equal(M.BASE_ADDR, 0x1000);
  assert.equal(M.SCATTERED_SEGMENTS_SHOWN, 8); // "8 of 32 shown" zoom note
});

/* ---------- transaction counts (the headline numbers) ---------- */

test('transaction counts pinned: 1 / 2 / 4 / 32', () => {
  assert.equal(M.coalescingModel('consecutive').tx, 1);
  assert.equal(M.coalescingModel('stride2').tx, 2);
  assert.equal(M.coalescingModel('stride4').tx, 4);
  assert.equal(M.coalescingModel('scattered').tx, 32);
  assert.deepEqual(Object.keys(M.COAL_MODES).map(k => M.COAL_MODES[k].tx), [1, 2, 4, 32]);
});

/* ---------- stats strip ---------- */

test('stats strip pinned per pattern: fetched bytes, utilization, bar width & color', () => {
  const expected = {
    consecutive: { fetchedText: '128 B',   util: 100,  display: '100%',   width: 100,  color: 'green' },
    stride2:     { fetchedText: '256 B',   util: 50,   display: '50%',    width: 50,   color: 'amber' },
    stride4:     { fetchedText: '512 B',   util: 25,   display: '25%',    width: 25,   color: 'red'   },
    scattered:   { fetchedText: '1,024 B', util: 12.5, display: '12.5%',  width: 12.5, color: 'red'   }
  };
  for (const [mode, x] of Object.entries(expected)) {
    const m = M.coalescingModel(mode);
    assert.equal(m.fetchedBytes, x.util === 100 ? 128 : Math.round(128 / (x.util / 100)), mode);
    assert.equal(m.fetchedText, x.fetchedText, mode);
    assert.equal(m.wantedText, '128 B', mode); // 'used' readout is always 128 B
    assert.equal(m.utilizationPct, x.util, mode);
    assert.equal(m.utilizationDisplay, x.display, mode);
    assert.equal(m.barWidthPct, x.width, mode);
    assert.equal(m.barColor, x.color, mode); // var(--green)/var(--amber)/var(--red)
  }
});

test('utilization bar color thresholds: ≥75 green, ≥40 amber, else red', () => {
  // the four patterns hit all three branches of the ternary
  assert.equal(M.coalescingModel('consecutive').barColor, 'green'); // 100%
  assert.equal(M.coalescingModel('stride2').barColor, 'amber');     // 50%
  assert.equal(M.coalescingModel('stride4').barColor, 'red');       // 25%
  assert.equal(M.coalescingModel('scattered').barColor, 'red');     // 12.5%
  // bar width floors at 1.5% — every pattern stays above the floor
  assert.equal(M.coalescingModel('scattered').barWidthPct, Math.max(12.5, 1.5));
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
  assert.equal(m.segmentsShown, 8);              // the view renders 8 of them
  assert.equal(m.zoomNote, 'Zoomed out — every request lands in a different 128-B line (8 of 32 shown):');
  assert.equal(m.trailingNote,
    '…and 24 more lines exactly like these. The hardware fetches <b>one 32-B sector per line — 32 × 32 B</b> to deliver 128 useful bytes.');
});

test('scattered: lit word per segment = (s·11+5) mod 32 — first eight pinned', () => {
  const m = M.coalescingModel('scattered');
  assert.deepEqual(m.segments.slice(0, 8).map(s => s.litWord), [5, 16, 27, 6, 17, 28, 7, 18]);
  // the full sequence stays in [0,32) and hits every residue once (11 is coprime to 32)
  const all = m.segments.map(s => s.litWord);
  assert.equal(Math.max(...all), 31);
  assert.equal(new Set(all).size, 32);
  // segment headers: 'segment N' + per-thread sector note
  assert.equal(m.segments[0].headerMono, 'segment 1');
  assert.equal(m.segments[0].headerText, 'thread T00 wants 1 word — its 32-B sector is fetched');
  assert.equal(m.segments[7].headerMono, 'segment 8');
  assert.equal(m.segments[7].headerText, 'thread T07 wants 1 word — its 32-B sector is fetched');
  assert.equal(m.segments[10].headerText, 'thread T10 wants 1 word — its 32-B sector is fetched'); // two digits
  // lit cell: label T<s>; cells inside the sector are waste, cells outside untouched
  assert.equal(m.segments[0].words[5].state, 'req');
  assert.equal(m.segments[0].words[5].label, 'T0');
  assert.equal(m.segments[0].words[5].title, 'thread 0 wants this word — its 32-B sector is fetched');
  // word 0 shares the sector with word 5 (sector 0 covers words 0–7) → fetched, wasted
  assert.equal(m.segments[0].words[0].state, 'waste');
  assert.equal(m.segments[0].words[0].title, 'fetched with the sector from DRAM, never used');
  // word 8 is outside the sector → never fetched
  assert.equal(m.segments[0].words[8].state, 'untouched');
});

/* ---------- narrations ---------- */

test('per-pattern narration is pinned (scattered corrected to 12.5% / 32-B sector)', () => {
  assert.match(M.coalescingModel('consecutive').narration, /consecutive<\/b> floats .*<b>1 transaction<\/b>/s);
  assert.match(M.coalescingModel('stride2').narration, /<b>2 transactions<\/b>/);
  assert.match(M.coalescingModel('stride4').narration, /<b>4 transactions<\/b>, 25% utilization/);
  const sc = M.coalescingModel('scattered').narration;
  assert.match(sc, /<b>32 transactions<\/b>/);
  assert.match(sc, /12\.5% utilization/);
  assert.ok(!/3\.1%|~3%/.test(sc), 'old 3.1% figure must be gone');
});
