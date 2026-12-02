/* ============================================================
   two-d-execution.test.js — parity guards for the execution sims.

   History: this suite was written for the v0 `execution.html` 2D
   redesign. v2 retired that page (its material now lives in
   acts/03-machine-room.html, which is driven by assets/diagrams.js
   rather than engine/two-d). The page-structure and content-law
   half of the suite therefore had no live target and was removed;
   the engine parity pins below are unchanged and still bind the
   numbers the sims own.

   Covered here:
     - scheduler LAT / WARP / LOW_UTIL_PCT + LCG seeds + cycle pins
     - barrier release timeline + narration barrel
     - divergence issue-slot burn + phase wrap
   ============================================================ */

import test from 'node:test';
import assert from 'node:assert/strict';

import * as SCHED from '../engine/sim/scheduler-engine.js';
import * as BAR from '../engine/sim/barrier-engine.js';
import * as DIV from '../engine/sim/divergence-model.js';
import { BARRIER_NARRATION, DIVERGENCE_NARRATION } from '../engine/sim/index.js';

/* ============================================================
   1. ENGINE PARITY — the page's numbers are the engines' numbers
   ============================================================ */

test('scheduler: the page binds LAT=20, WARP=32, LOW_UTIL_PCT=35 and the LCG seeds', () => {
  assert.equal(SCHED.LAT, 20);
  assert.equal(SCHED.WARP, 32);
  assert.equal(SCHED.LOW_UTIL_PCT, 35);
  // seed 1234 → block queue (g=4 → 16 blocks), seed 99 → slot order
  assert.deepEqual(SCHED.lcgPerm(16, 1234), [15, 5, 3, 8, 6, 7, 1, 2, 12, 9, 11, 4, 0, 10, 13, 14]);
  assert.deepEqual(SCHED.lcgPerm(8, 99), [3, 7, 0, 4, 2, 1, 6, 5]);
  assert.deepEqual(SCHED.lcgPerm(16, 1234), SCHED.lcgPerm(16, 1234)); // deterministic
});

test('scheduler: red utilization rule — below 35% is low, exactly 35% is not', () => {
  assert.deepEqual(
    { pct: SCHED.smUtil({ issued: 3, idle: 6 }).pct, low: SCHED.smUtil({ issued: 3, idle: 6 }).low },
    { pct: 33, low: true });
  const at35 = SCHED.smUtil({ issued: 7, idle: 13 });
  assert.equal(at35.pct, 35);
  assert.equal(at35.low, false); // strict <
  assert.equal(SCHED.smUtil({ issued: 0, idle: 0 }).display, '—'); // before first cycle
});

test('scheduler: default page config (g=4, wpb=2) finishes at the pinned cycle 1297, util 98%', () => {
  const S = SCHED.makeState({ g: 4, wpb: 2 });
  SCHED.doLaunch(S);
  let guard = 0;
  while (!S.finished && guard < 100000) { SCHED.step(S); guard++; }
  assert.equal(S.cycle, 1297);
  assert.deepEqual(S.sms.map(sm => ({ issued: sm.issued, idle: sm.idle })),
    [{ issued: 320, idle: 5 }, { issued: 320, idle: 5 }]);
  assert.equal(SCHED.smUtil(S.sms[0]).pct, 98);
  assert.equal(SCHED.smUtil(S.sms[0]).low, false);
});

test('barrier: release at t=50, whole episode done at t=69 (the pinned timeline)', () => {
  const eng = BAR.createBarrierEngine();
  eng.reset();
  eng.toggle(); // Start
  let releaseTick = null;
  let ticks = 0;
  for (let k = 1; k <= 200; k++) {
    const ev = eng.tick();
    ticks = k;
    if (ev.released && releaseTick === null) releaseTick = ev;
    if (ev.state.phase === 'done') break;
  }
  assert.equal(releaseTick.state.t, 50);            // 4th warp arrives → barrier releases
  assert.equal(releaseTick.narration, BARRIER_NARRATION.released);
  assert.deepEqual(releaseTick.state.warps.map(w => w.st), ['go', 'go', 'go', 'go']);
  assert.equal(ticks, 69);                          // the run the page animates
  assert.deepEqual(eng.snapshot().warps.map(w => w.pos), [100, 100, 100, 100]);
});

test('barrier: the narrations the page renders are the barrel exports', () => {
  assert.equal(BARRIER_NARRATION.released, BAR.NARRATION.released);
  assert.ok(BARRIER_NARRATION.released.startsWith('<b>Barrier released!</b>'));
});

test('divergence: issue-slot burn 0/0/1/2/2 across ready→evaluate→A→B→reconverge', () => {
  assert.equal(DIV.issueSlotsBurned(-1), 0);
  assert.equal(DIV.issueSlotsBurned(0), 0);
  assert.equal(DIV.issueSlotsBurned(1), 1);
  assert.equal(DIV.issueSlotsBurned(2), 2);
  assert.equal(DIV.issueSlotsBurned(3), 2);
  assert.equal(DIV.ISSUE_SLOTS_BURNED, 2);
  assert.equal(DIV.UNIFORM_SLOTS_BURNED, 1);
});

test('divergence: Step cycles the phases and WRAPS 3 → 0; narrations via the barrel', () => {
  const demo = DIV.createDivergenceDemo();
  assert.deepEqual(
    [demo.step().ph, demo.step().ph, demo.step().ph, demo.step().ph, demo.step().ph],
    [0, 1, 2, 3, 0]);
  assert.equal(DIVERGENCE_NARRATION.reconverge, DIV.NARRATION.reconverge);
});
