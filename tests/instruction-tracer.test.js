/* ============================================================
   instruction-tracer.test.js — parity tests for
   engine/sim/instruction-tracer.js against the ORIGINAL datapath
   simulator in hardware.html (lines 998–1151).

   Reference method (per task spec): the INSTR table and the SIM
   stepping semantics were copied verbatim into
   tests/fixtures/tracer-reference.mjs and EXECUTED; the pinned
   values below are its output, hand-checked against the page:

   - FFMA R2, R0, R1 (green): 5 steps, cycles 0+1+1+4+1  = 7
   - SIN.F R4, R3    (amber): 5 steps, cycles 0+1+1+8+1  = 11
   - LDG.E R0, [R1]  (cyan):  7 steps, cycles 0+1+1+250+400+4+70 = 726
   - the cycle badge runs 'cycle 0', 'cycle 1', 'cycle 2', …
     'cycle 726' for the load (cumulative, +cyc per step)
   - the L2 hop is corrected to ~250 cycles (L1 ≈ 30, L2 ≈ 200–300,
     DRAM ≈ 400–600); the checked-in fixture still records the page's
     old ~30 figure, so the differential keeps that one delta explicit.
   - step 6 of the load (the DRAM hop, cyc 400) carries the
     danger flag that turns the badge red
   - warp cursor tick = warp % 24
   ============================================================ */

import test from 'node:test';
import assert from 'node:assert/strict';

import * as M from '../engine/sim/instruction-tracer.js';
import { INSTR as RINSTR, makeSim } from './fixtures/tracer-reference.mjs';

/* ---------- the instruction table ---------- */

test('three instructions: FFMA / SIN.F / LDG.E with their labels and colors', () => {
  assert.equal(M.INSTR.fma.label, 'FFMA R2, R0, R1');
  assert.equal(M.INSTR.fma.color, 'green');
  assert.equal(M.INSTR.sin.label, 'SIN.F R4, R3');
  assert.equal(M.INSTR.sin.color, 'amber');
  assert.equal(M.INSTR.load.label, 'LDG.E R0, [R1]');
  assert.equal(M.INSTR.load.color, 'cyan');
  assert.deepEqual(Object.keys(M.INSTR), ['fma', 'sin', 'load']);
});

test('step counts pinned: 5 / 5 / 7', () => {
  assert.equal(M.INSTR.fma.steps.length, 5);
  assert.equal(M.INSTR.sin.steps.length, 5);
  assert.equal(M.INSTR.load.steps.length, 7);
});

test('total cycles pinned: FFMA 7, SIN 11, LDG 726', () => {
  assert.equal(M.instrCycles('fma'), 7);    // 0+1+1+4+1
  assert.equal(M.instrCycles('sin'), 11);   // 0+1+1+8+1
  assert.equal(M.instrCycles('load'), 726); // 0+1+1+250+400+4+70
  assert.deepEqual(M.INSTR.fma.steps.map(s => s.cyc), [0, 1, 1, 4, 1]);
  assert.deepEqual(M.INSTR.sin.steps.map(s => s.cyc), [0, 1, 1, 8, 1]);
  assert.deepEqual(M.INSTR.load.steps.map(s => s.cyc), [0, 1, 1, 250, 400, 4, 70]);
});

test('the L2 hop is ~250 cycles, not ~30 (real L2 ≈ 200–300)', () => {
  const l2 = M.INSTR.load.steps[3];
  assert.equal(l2.cyc, 250);
  assert.ok(l2.n.includes('~250 cycles'));
  assert.ok(!l2.n.includes('~30 cycles'));
});

test('the DRAM hop (load step 6) is the only dangerous step', () => {
  const danger = M.INSTR.load.steps.filter(s => s.danger);
  assert.equal(danger.length, 1);
  assert.equal(danger[0].cyc, 400);
  assert.equal(danger[0].act[0], 'dram');
  // no other instruction flags danger
  assert.ok(M.INSTR.fma.steps.every(s => !s.danger));
  assert.ok(M.INSTR.sin.steps.every(s => !s.danger));
});

test('warp numbers pinned: FMA/SIN on warp 7, LOAD on warp 3 (warp 12 hides latency)', () => {
  assert.ok(M.INSTR.fma.steps.every(s => s.warp === 7));
  assert.ok(M.INSTR.sin.steps.every(s => s.warp === 7));
  assert.deepEqual(M.INSTR.load.steps.map(s => s.warp), [3, 3, 3, 3, 3, 12, 3]);
});

/* ---------- text formats ---------- */

test('intro text pinned per instruction', () => {
  assert.equal(M.introText(M.INSTR.fma),
    '<b>FFMA R2, R0, R1</b> \u2014 press \u25B6 Play, or Step through one stage at a time.');
  assert.equal(M.introText(M.INSTR.load),
    '<b>LDG.E R0, [R1]</b> \u2014 press \u25B6 Play, or Step through one stage at a time.');
});

test('step text format: "<b>Step X/N</b> — narration"', () => {
  assert.equal(M.stepText(3, 7, 'narration here'), '<b>Step 3/7</b> \u2014 narration here');
});

test('finish text pinned: "<b>Done — ≈N cycles.</b> Notice the pattern: …"', () => {
  assert.equal(M.finishText(726),
    '<b>Done \u2014 \u2248726 cycles.</b> Notice the pattern: the magenta units only ever <i>issue and route</i>; the colored units <i>compute or move data</i>. Reset, or pick another instruction.');
  assert.equal(M.finishText(7), '<b>Done \u2014 \u22487 cycles.</b> Notice the pattern: the magenta units only ever <i>issue and route</i>; the colored units <i>compute or move data</i>. Reset, or pick another instruction.');
});

test('cycle badge text: "cycle N"', () => {
  assert.equal(M.cycleBadgeText(0), 'cycle 0');
  assert.equal(M.cycleBadgeText(726), 'cycle 726');
});

/* ---------- the state machine ---------- */

test('reset(): cycle 0, intro narration, warp cursor on the first step\'s warp', () => {
  const t = M.createTracer('fma');
  const r = t.reset();
  assert.equal(t.state.step, 0);
  assert.equal(t.state.cycles, 0);
  assert.equal(r.cycleBadge, 'cycle 0');
  assert.equal(r.redwarn, false);
  assert.equal(r.curWarpTick, 7 % 24);
  assert.equal(r.narration, M.introText(M.INSTR.fma));
  assert.deepEqual(r.litUnits, []);

  const l = M.createTracer('load');
  assert.equal(l.reset().curWarpTick, 3 % 24);
});

test('FFMA walkthrough: badges 0→1→2→6→7, warp tick 7, finish at 7 cycles', () => {
  const t = M.createTracer('fma');
  t.reset();
  const badges = [];
  const units = [];
  const reds = [];
  for (let i = 0; i < 5; i++) {
    const ev = t.advance();
    assert.equal(ev.type, 'step');
    badges.push(ev.cycleBadge);
    units.push(ev.litUnits);
    reds.push(ev.redwarn);
  }
  assert.deepEqual(badges, ['cycle 0', 'cycle 1', 'cycle 2', 'cycle 6', 'cycle 7']);
  assert.deepEqual(units, [
    ['pool'], ['wsc'], ['disp', 'fp32'], ['fp32'], ['regfile']
  ]);
  assert.deepEqual(reds, [false, false, false, false, false]);
  assert.equal(t.state.step, 5);
  const done = t.advance();
  assert.equal(done.type, 'finish');
  assert.equal(done.narration, M.finishText(7));
});

test('SIN walkthrough: badges 0→1→2→10→11 (the 8-cycle SFU pass), finish at 11', () => {
  const t = M.createTracer('sin');
  t.reset();
  const badges = [];
  for (let i = 0; i < 5; i++) {
    const ev = t.advance();
    badges.push(ev.cycleBadge);
  }
  assert.deepEqual(badges, ['cycle 0', 'cycle 1', 'cycle 2', 'cycle 10', 'cycle 11']);
  assert.equal(t.advance().narration, M.finishText(11));
});

test('LOAD walkthrough: badges 0→1→2→252→652→656→726, redwarn only on the DRAM hop', () => {
  const t = M.createTracer('load');
  t.reset();
  const badges = [];
  const reds = [];
  const ticks = [];
  for (let i = 0; i < 7; i++) {
    const ev = t.advance();
    assert.equal(ev.type, 'step');
    assert.equal(ev.step, i + 1);
    assert.equal(ev.total, 7);
    badges.push(ev.cycleBadge);
    reds.push(ev.redwarn);
    ticks.push(ev.curWarpTick);
  }
  assert.deepEqual(badges, ['cycle 0', 'cycle 1', 'cycle 2', 'cycle 252', 'cycle 652', 'cycle 656', 'cycle 726']);
  assert.deepEqual(reds, [false, false, false, false, true, false, false]);
  assert.deepEqual(ticks, [3, 3, 3, 3, 3, 12 % 24, 3]); // warp 12 takes over during the stall
  assert.equal(t.advance().type, 'finish');
});

test('step narrations use the Step X/N format with the verbatim body text', () => {
  const t = M.createTracer('load');
  t.reset();
  const ev = t.advance(); // step 1
  assert.equal(ev.narration, '<b>Step 1/7</b> \u2014 Warp 3 wants <code>LDG.E R0, [R1]</code> \u2014 load one float per lane from global memory.');
  const ev5 = (() => { t.advance(); t.advance(); t.advance(); return t.advance(); })(); // step 5 — DRAM
  assert.equal(ev5.narration,
    '<b>Step 5/7</b> \u2014 L2: <b>miss too</b>. On to <b>DRAM</b>: a ~500-cycle round trip. Warp 3 is now stalled \u2014 its next instruction needs R0.');
  assert.equal(ev5.redwarn, true);
});

test('play/pause: button texts "▶ Play" / "❚❚ Pause"; play from done auto-resets', () => {
  const t = M.createTracer('fma');
  t.reset();
  let r = t.play();
  assert.equal(r.playBtnText, '\u275A\u275A Pause');
  assert.equal(r.type, 'step');
  r = t.play(); // toggles to pause
  assert.equal(r.playBtnText, '\u25B6 Play');
  // run to the end, then play again → resets first (page: simReset in simPlay)
  t.play();
  while (t.tick()?.type === 'step') { /* drain */ }
  assert.equal(t.state.step, 5);
  const again = t.play();
  assert.equal(again.step, 1);       // fresh run after the auto-reset
  assert.equal(again.cycles, 0);
});

test('stepOnce(): drains the table, then restarts from step 1 like the page\'s Step button', () => {
  const t = M.createTracer('fma');
  t.reset();
  for (let i = 0; i < 5; i++) t.stepOnce();
  assert.equal(t.state.step, 5);
  // page Step button at the end: simReset() then simAdvance() in the same press
  const fresh = t.stepOnce();
  assert.equal(fresh.type, 'step');
  assert.equal(t.state.step, 1);
  assert.equal(t.state.cycles, 0);
  assert.equal(fresh.cycleBadge, 'cycle 0');
  assert.ok(fresh.narration.startsWith('<b>Step 1/5</b> \u2014'));
});

test('setInstr(): badge class "badge <color>", full reset, intro of the new instruction', () => {
  const t = M.createTracer('fma');
  t.advance(); t.advance();
  const r = t.setInstr('load');
  assert.equal(t.state.def.label, 'LDG.E R0, [R1]');
  assert.equal(r.instrLabel, 'LDG.E R0, [R1]');
  assert.equal(r.badgeClass, 'badge cyan');
  assert.equal(t.state.step, 0);
  assert.equal(t.state.cycles, 0);
  assert.equal(r.cycleBadge, 'cycle 0');
  assert.equal(r.narration, M.introText(M.INSTR.load));
  assert.equal(t.setInstr('sin').badgeClass, 'badge amber');
  assert.equal(t.setInstr('fma').badgeClass, 'badge green');
});

/* ---------- differential: module vs the verbatim fixture ---------- */

test('differential: INSTR equals the page data except the corrected L2 hop', () => {
  const mod = JSON.parse(JSON.stringify(M.INSTR));
  const ref = JSON.parse(JSON.stringify(RINSTR));
  // the fixture records the page's old ~30-cycle L2 claim
  assert.equal(ref.load.steps[3].cyc, 30);
  ref.load.steps[3].cyc = 250;
  ref.load.steps[3].n = mod.load.steps[3].n;
  assert.deepEqual(mod, ref);
});

test('differential: FMA/SIN walkthroughs identical; LOAD matches until the L2 correction', () => {
  const compare = (k, upto) => {
    const ref = makeSim(k);
    ref.reset();
    const mod = M.createTracer(k);
    mod.reset();
    const rr = ref.reset();
    const mr = mod.reset();
    assert.equal(mr.cycleBadge, rr.cycleBadge, k);
    assert.equal(mr.redwarn, rr.redwarn, k);
    assert.equal(mr.curWarpTick, rr.curWarpTick, k);
    assert.equal(mr.narration, rr.narr, k);
    let n = 0;
    for (;;) {
      const a = ref.advance();
      const b = mod.advance();
      assert.equal(b.type, a.done ? 'finish' : 'step', k);
      if (a.done) {
        if (k !== 'load') assert.equal(b.narration, a.narr, k);
        break;
      }
      n++;
      if (n > upto) return; // stop before the corrected hop (load step 4)
      assert.equal(b.step, a.step, k);
      assert.equal(b.cycleBadge, a.cycleBadge, k);
      assert.equal(b.redwarn, a.redwarn, k);
      assert.equal(b.curWarpTick, a.curWarpTick, k);
      assert.deepEqual(b.litUnits, a.litUnits, k);
      assert.equal(b.narration, a.narr, k);
    }
  };
  compare('fma');
  compare('sin');
  compare('load', 3); // steps 1–3 still match; step 4 is the corrected L2 hop
});

test('differential: unit ids and warp-tick count match the page', () => {
  assert.deepEqual(M.UNITS, ['pool', 'wsc', 'disp', 'fp32', 'sfu', 'ldst', 'l2', 'dram', 'regfile']);
  assert.equal(M.WARP_TICKS, 24);
  // every act/go id referenced by the steps is a known unit
  for (const k of Object.keys(M.INSTR)) {
    for (const s of M.INSTR[k].steps) {
      for (const id of [...s.act, ...s.go]) {
        assert.ok(M.UNITS.includes(id), `${k}: unknown unit ${id}`);
      }
    }
  }
});
