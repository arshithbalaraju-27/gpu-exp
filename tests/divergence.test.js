/* ============================================================
   divergence.test.js — parity tests for
   engine/sim/divergence-model.js against the ORIGINAL divergence
   demo in execution.html (lines 1022–1095).

   Reference method (per task spec): divRender's logic was copied
   verbatim into tests/fixtures/divergence-reference.mjs and
   EXECUTED against all phases; the differential tests below
   compare module views with those captures. Pinned facts:

   - one warp, 32 lanes; laneA = i < 16 → t0–t15 camp A,
     t16–t31 camp B
   - phases: −1 ready / 0 evaluate / 1 execute A() / 2 execute
     B() / 3 reconverge
   - ph 1 lights issue slot is-0 ('on-a'), ph 2 lights is-1
     ('on-b') — a divergent if/else burns 2 issue slots vs 1 for
     a uniform branch
   - the Step button cycles (ph+1) % 4 — it WRAPS from
     reconverge back to evaluate; Play stops at reconverge
   ============================================================ */

import test from 'node:test';
import assert from 'node:assert/strict';

import * as D from '../engine/sim/divergence-model.js';
import * as R from './fixtures/divergence-reference.mjs';

/* ---------- constants ---------- */

test('constants: 32 lanes, 16 in camp A, the four phases, the 2-vs-1 slot score', () => {
  assert.equal(D.N_LANES, 32);
  assert.equal(D.A_LANE_COUNT, 16);
  assert.deepEqual(D.PHASE_NAMES, ['evaluate', 'pathA', 'pathB', 'reconverge']);
  assert.equal(D.READY_PH, -1);
  assert.equal(D.ISSUE_SLOTS_BURNED, 2);
  assert.equal(D.UNIFORM_SLOTS_BURNED, 1);
});

/* ---------- lane classes per phase (verbatim divRender) ---------- */

test('lane classes pinned per phase (the 2D view writes exactly these)', () => {
  assert.deepEqual(D.laneClasses(-1), Array(32).fill('dl'));
  assert.deepEqual(D.laneClasses(0),
    [...Array(16).fill('dl a-soft'), ...Array(16).fill('dl b-soft')]);
  assert.deepEqual(D.laneClasses(1),
    [...Array(16).fill('dl a'), ...Array(16).fill('dl masked')]);
  assert.deepEqual(D.laneClasses(2),
    [...Array(16).fill('dl masked'), ...Array(16).fill('dl b')]);
  assert.deepEqual(D.laneClasses(3), Array(32).fill('dl conv'));
});

test('issue slots: is-0 burns on-a during path A, is-1 burns on-b during path B', () => {
  assert.deepEqual(D.issueSlotClasses(-1), { is0: 'islot', is1: 'islot' });
  assert.deepEqual(D.issueSlotClasses(0), { is0: 'islot', is1: 'islot' });
  assert.deepEqual(D.issueSlotClasses(1), { is0: 'islot on-a', is1: 'islot' });
  assert.deepEqual(D.issueSlotClasses(2), { is0: 'islot', is1: 'islot on-b' });
  assert.deepEqual(D.issueSlotClasses(3), { is0: 'islot', is1: 'islot' });
});

test('phase pills: exactly one pill lit per phase 0–3, none at rest', () => {
  assert.deepEqual(D.phasePillClasses(-1), ['ph-pill', 'ph-pill', 'ph-pill', 'ph-pill']);
  assert.deepEqual(D.phasePillClasses(1), ['ph-pill', 'ph-pill on', 'ph-pill', 'ph-pill']);
  assert.deepEqual(D.phasePillClasses(3), ['ph-pill', 'ph-pill', 'ph-pill', 'ph-pill on']);
});

/* ---------- issue-slot accounting ---------- */

test('issue-slot burn: 0 at evaluate, 1 after A(), 2 after B() — held through reconverge', () => {
  assert.equal(D.issueSlotsBurned(-1), 0);
  assert.equal(D.issueSlotsBurned(0), 0);
  assert.equal(D.issueSlotsBurned(1), 1);
  assert.equal(D.issueSlotsBurned(2), 2);
  assert.equal(D.issueSlotsBurned(3), 2);
});

/* ---------- narrations (verbatim) ---------- */

test('all five narrations match the page byte-for-byte', () => {
  assert.equal(D.NARRATION.ready, '<b>Ready.</b> Step through the warp’s execution one scheduler decision at a time.');
  assert.equal(D.narration(-1), D.NARRATION.ready);
  assert.equal(D.narration(0),
    '<b>evaluate:</b> every lane runs the condition on its own thread ID. t0–t15 take the A path (green), ' +
    't16–t31 take B (amber). One warp, two camps — but only ONE instruction stream.');
  assert.equal(D.narration(1),
    '<b>path A:</b> the scheduler issues A() for the whole warp. Lanes 16–31 are masked off (grey) — they ' +
    'idle through the issue slot. In the pre-Volta SIMT model this demo follows, inactive lanes cannot skip ' +
    'ahead — one program counter per warp.');
  assert.equal(D.narration(2),
    '<b>path B:</b> now the else path executes, lanes 0–15 masked. The warp walked BOTH branches serially — ' +
    'divergence means paying for both.');
  assert.equal(D.narration(3),
    '<b>reconverge:</b> in this classic pre-Volta model all 32 lanes come together again (typical, not ' +
    'guaranteed on Volta+). Score: 2 issue slots burned for one if/else. Had every thread chosen the same path, ' +
    'it would have been 1 — that is the throughput cost of divergence.');
});

/* ---------- semantic lane model ---------- */

test('semantic lanes: camps split at 16; active/masked/converged per phase', () => {
  const m0 = D.laneModel(0);
  assert.deepEqual(m0.map(l => l.camp), [...Array(16).fill('a'), ...Array(16).fill('b')]);
  assert.ok(m0.every(l => !l.active && !l.masked && !l.converged));

  const m1 = D.laneModel(1);
  assert.deepEqual(m1.map(l => l.active), [...Array(16).fill(true), ...Array(16).fill(false)]);
  assert.deepEqual(m1.map(l => l.masked), [...Array(16).fill(false), ...Array(16).fill(true)]);

  const m2 = D.laneModel(2);
  assert.deepEqual(m2.map(l => l.active), [...Array(16).fill(false), ...Array(16).fill(true)]);
  assert.deepEqual(m2.map(l => l.masked), [...Array(16).fill(true), ...Array(16).fill(false)]);

  const m3 = D.laneModel(3);
  assert.ok(m3.every(l => l.converged && !l.active && !l.masked));

  // the class strings ride along for the 2D view
  assert.equal(m1[0].cls, 'dl a');
  assert.equal(m1[31].cls, 'dl masked');
  assert.equal(m3[17].cls, 'dl conv');
});

/* ---------- state machine (Step / Play / Reset) ---------- */

test('Step button: cycles −1 → 0 → 1 → 2 → 3 → 0 (WRAPS), one phase per press', () => {
  const demo = D.createDivergenceDemo();
  assert.equal(demo.state.ph, -1);
  assert.equal(demo.step().ph, 0);
  assert.equal(demo.step().ph, 1);
  assert.equal(demo.step().ph, 2);
  assert.equal(demo.step().ph, 3);
  assert.equal(demo.step().ph, 0);       // divGo: (ph + 1) % 4
});

test('Play: rests at −1 or 3 rewind to −1, then ticks 0,1,2,3 and stops', () => {
  const demo = D.createDivergenceDemo();
  demo.playStart();                       // from −1 (rests already)
  const seen = [];
  for (let i = 0; i < 6; i++) {
    const r = demo.playTick();
    if (r.stopped) break;
    seen.push(r.view.ph);
  }
  assert.deepEqual(seen, [0, 1, 2, 3]);

  // play pressed at ph=3 (after a full Step cycle): rewinds to −1 first
  const demo2 = D.createDivergenceDemo();
  demo2.step(); demo2.step(); demo2.step(); demo2.step();  // ph = 3
  demo2.playStart();
  assert.equal(demo2.state.ph, -1);
  const first = demo2.playTick();
  assert.equal(first.view.ph, 0);
  assert.equal(first.stopped, false);
});

test('Reset: back to −1 with the Ready narration', () => {
  const demo = D.createDivergenceDemo();
  demo.step(); demo.step();
  const v = demo.reset();
  assert.equal(v.ph, -1);
  assert.equal(v.narration, D.NARRATION.ready);
  assert.deepEqual(v.laneClasses, Array(32).fill('dl'));
});

/* ---------- differential: module vs the verbatim fixture ---------- */

test('differential: lanes/slots match the original divRender; only the era qualifier is new', () => {
  for (const ph of [-1, 0, 1, 2, 3]) {
    const cap = R.divSet(ph);             // runs the ORIGINAL divRender
    const v = D.view(ph);
    assert.deepEqual(v.laneClasses, cap.lanes, 'ph=' + ph);
    assert.equal(v.issueSlots.is0, cap.is0, 'ph=' + ph);
    assert.equal(v.issueSlots.is1, cap.is1, 'ph=' + ph);
    assert.deepEqual(v.phasePills, cap.pills, 'ph=' + ph);
    if (ph === 1 || ph === 3) {
      // the classic pre-Volta model is now stated in the narration
      assert.notEqual(v.narration, cap.narr, 'ph=' + ph + ' must carry the era qualifier');
      assert.ok(v.narration.includes('pre-Volta'), 'ph=' + ph);
    } else {
      assert.equal(v.narration, cap.narr, 'ph=' + ph);
    }
  }
});

test('differential: the Step-button sequence matches the original divGo cycle', () => {
  const demo = D.createDivergenceDemo();
  R.divSet(-1);
  const seq = [-1, 0, 1, 2, 3, 0, 1, 2, 3, 0];
  for (const expected of seq.slice(1)) {
    const cap = R.divGo();                // ORIGINAL: DIV.ph = (DIV.ph + 1) % 4
    const v = demo.step();
    assert.equal(v.ph, expected);
    assert.equal(v.ph, R.DIV.ph);
    assert.deepEqual(v.laneClasses, cap.lanes, 'ph=' + v.ph);
    if (v.ph === 1 || v.ph === 3) assert.ok(v.narration.includes('pre-Volta'), 'ph=' + v.ph);
    else assert.equal(v.narration, cap.narr, 'ph=' + v.ph);
  }
});
