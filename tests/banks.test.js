/* ============================================================
   banks.test.js — parity tests for
   engine/sim/bank-conflict-model.js against the ORIGINAL bank
   demo in memory.html (renderBanks, lines 866–889).

   Reference method (per task spec): renderBanks was copied
   verbatim into tests/fixtures/banks-reference.mjs and EXECUTED;
   the differential tests compare the module's outputs with the
   captured innerHTML byte-for-byte. Pinned facts:

   - 32 banks, 4 bytes per bank; thread t reads word t·stride →
     bank (t·stride) mod 32
   - stride 1: every bank exactly 1 request → served in 1 cycle
   - stride 2: every EVEN bank 2 requests, odd banks 0 → 2-way
     conflict, serialized into 2 cycles
   - the page only ships strides 1 and 2, but the loop
     generalizes: stride 32 → all 32 requests in bank 0 (the
     prose's "worst case"), stride 4 → 4-way, stride 3 (coprime
     to 32) → still conflict-free
   ============================================================ */

import test from 'node:test';
import assert from 'node:assert/strict';

import * as B from '../engine/sim/bank-conflict-model.js';
import * as R from './fixtures/banks-reference.mjs';

/* ---------- constants ---------- */

test('constants: 32 banks, 4 bytes each, the page ships strides 1 and 2', () => {
  assert.equal(B.BANK_COUNT, 32);
  assert.equal(B.BYTES_PER_BANK, 4);
  assert.deepEqual(B.KNOWN_STRIDES, [1, 2]);
});

/* ---------- the counting loop ---------- */

test('stride 1: thread i → word i → every bank exactly one request, 1 cycle', () => {
  const m = B.bankConflictModel(1);
  assert.deepEqual(m.hits, Array(32).fill(1));
  assert.equal(m.cycles, 1);
  assert.equal(m.maxHits, 1);
  assert.equal(m.conflictWay, 1);
  assert.equal(m.conflictFree, true);
});

test('stride 2: thread i → word 2·i → even banks 2 requests, odd banks 0, 2 cycles', () => {
  const m = B.bankConflictModel(2);
  assert.deepEqual(m.hits, [2, 0, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0,
    2, 0, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0, 2, 0]);
  assert.equal(m.cycles, 2);
  assert.equal(m.conflictWay, 2);
  assert.equal(m.conflictFree, false);
  // 32 requests split over 16 banks: half the bandwidth wasted
  assert.equal(m.hits.reduce((a, b) => a + b, 0), 32);
});

test('generalized strides (same verbatim loop): 4-way at 4, 16-way at 16, 32-way worst case at 32, coprime 3 stays free', () => {
  assert.equal(B.serviceCycles(4), 4);    // banks 0,4,8,…,28 get 4 requests each
  assert.equal(B.serviceCycles(16), 16);  // banks 0 and 16 get 16 requests each
  assert.equal(B.serviceCycles(32), 32);  // the prose worst case: every request in bank 0
  assert.equal(B.serviceCycles(3), 1);    // 3 is coprime to 32 → conflict-free
  assert.equal(B.serviceCycles(5), 1);

  const worst = B.bankConflictModel(32);
  assert.equal(worst.hits[0], 32);
  assert.equal(worst.hits.reduce((a, b) => a + b, 0), 32);
  assert.deepEqual(worst.hits.slice(1), Array(31).fill(0));
  // the padding prescription is exactly about this case
  assert.ok(B.PADDING_TEXT.includes('a 32-way conflict, the worst case'));
});

/* ---------- verdict texts (verbatim) ---------- */

test('verdict texts pinned byte-for-byte for both chips', () => {
  const free = B.bankConflictModel(1);
  assert.equal(free.resultText,
    "Thread i reads word i → every bank gets exactly one request → <b class='green'>all 32 words served in 1 cycle</b>. Conflict-free.");
  const bad = B.bankConflictModel(2);
  assert.equal(bad.resultText,
    "Thread i reads word 2·i → every even bank gets two requests → <b class='red'>2-way bank conflict — serialized into 2 cycles</b>. Odd banks idle, so half the bandwidth is wasted. Padding cannot fix this one — see the note below.");
  assert.equal(free.resultText, B.RESULT_TEXT.conflictFree);
  assert.equal(bad.resultText, B.RESULT_TEXT.conflict);
});

test('verdicts for unseen strides are generated from the computed service cycles (resultTextFor)', () => {
  // CORRECTED: the old page ternary echoed the 2·i story for every
  // non-free stride; the module now generates the text from the
  // counted conflicts, so stride 32 reads as the 32-way worst case.
  const worst = B.bankConflictModel(32);
  assert.ok(worst.resultText.includes('word 32·i'));
  assert.ok(worst.resultText.includes("<b class='red'>32-way bank conflict — serialized into 32 cycles</b>."));
  assert.ok(worst.resultText.includes('float tile[T][T+1]'), 'stride 32 IS the padding case');
  const four = B.bankConflictModel(4);
  assert.ok(four.resultText.includes('4-way bank conflict — serialized into 4 cycles'));
  // resultText and resultTextFor agree everywhere
  for (const n of [1, 2, 3, 4, 5, 8, 16, 31, 32]) {
    const m = B.bankConflictModel(n);
    assert.equal(m.resultText, B.resultTextFor(n, m.cycles), 'stride=' + n);
  }
});

/* ---------- cells + static texts ---------- */

test('cells: class bk bk{h}, title "bank {b}: {h} simultaneous request(s)", en-dash for idle banks', () => {
  const m = B.bankConflictModel(2);
  assert.equal(m.cells.length, 32);
  assert.equal(m.cells[0].cls, 'bk bk2');
  assert.equal(m.cells[0].title, 'bank 0: 2 simultaneous request(s)');
  assert.equal(m.cells[0].display, '2');
  assert.equal(m.cells[1].cls, 'bk bk0');
  assert.equal(m.cells[1].title, 'bank 1: 0 simultaneous request(s)');
  assert.equal(m.cells[1].display, '\u2013');   // en-dash, exactly as the page prints idle banks

  const f = B.bankConflictModel(1);
  assert.ok(f.cells.every(c => c.cls === 'bk bk1' && c.display === '1'));
});

test('base narration + padding prescription pinned byte-for-byte', () => {
  assert.equal(B.BASE_NARRATION,
    'Shared memory is 32 banks wide, 4 bytes per bank. A warp\'s 32 requests are served in one cycle <em>if</em> ' +
    'they hit 32 distinct banks. Two requests to the same bank = a 2-way conflict = serialized into 2 cycles.');
  assert.equal(B.PADDING_TITLE, 'Padding, the classic fix');
  assert.equal(B.PADDING_TEXT,
    'Column-major access through a T×T float tile gives stride T. If T is 32, every warp request lands in the ' +
    '<em>same bank</em> — a 32-way conflict, the worst case. Declaring <code>float tile[T][T+1]</code> shifts each ' +
    'row by one word and scatters requests across banks. One wasted column of memory buys back the entire bandwidth.');
});

/* ---------- differential: module vs the verbatim fixture ---------- */

test('differential: banks-row innerHTML rebuilt from the model equals the page render byte-for-byte', () => {
  for (const n of B.KNOWN_STRIDES) {
    const ref = R.renderBanks(n);        // runs the ORIGINAL renderBanks
    const m = B.bankConflictModel(n);
    assert.equal(B.banksRowHtml(m), ref.html, 'stride=' + n);
    assert.deepEqual(m.hits, ref.hits, 'stride=' + n);
  }
});

test('differential: hit counts equal the original for every page stride + generalized ones; verdict matches the legacy page where the model is unchanged', () => {
  // CORRECTED: the counting loop is verbatim (hits match byte-for-byte
  // for every stride), but the verdict text is generated from the
  // computed cycles — stride ≠ 1 intentionally diverges from the
  // legacy ternary, which echoed the 2-way story for every conflict
  // (stride 32 would have printed "2-way bank conflict").
  for (const n of [1, 2, 3, 4, 5, 8, 16, 31, 32]) {
    const ref = R.renderBanks(n);
    const m = B.bankConflictModel(n);
    assert.deepEqual(m.hits, ref.hits, 'stride=' + n);
    if (n === 1) {
      // the conflict-free text is unchanged — still matches the page
      assert.equal(m.resultText, R.captured.bankResult, 'stride=' + n);
    } else {
      assert.notEqual(m.resultText, R.captured.bankResult, 'corrected verdict diverges at stride=' + n);
    }
  }
});
