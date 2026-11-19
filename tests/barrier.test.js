/* ============================================================
   barrier.test.js — parity tests for engine/sim/barrier-engine.js
   against the ORIGINAL barrier simulator in execution.html
   (lines 909–1017).

   Reference method (per task spec): the original barTick/barInit
   logic was copied verbatim into tests/fixtures/barrier-reference.mjs
   and EXECUTED; the pinned timeline below is its output. The
   differential test then runs engine and fixture tick by tick and
   requires identical warp positions, states, phase and narration
   events.

   Pinned timeline (deterministic — the jitter is a pure sine of
   the integer tick counter, no Math.random anywhere):
   - W0 arrives at tick 14  ('arrived first — and is HELD')
   - W1 arrives at tick 26  ('2/4 warps now at the barrier')
   - W2 arrives at tick 34  ('3/4')
   - W3 arrives at tick 50  ('4/4' + 'Barrier released!' — the
     release narration overwrites the arrival the same tick)
   - phase 2: W0 done t60, W1 t66, W2 t68, W3 t69 → 'done' at t69
   ============================================================ */

import test from 'node:test';
import assert from 'node:assert/strict';

import * as E from '../engine/sim/barrier-engine.js';
import * as R from './fixtures/barrier-reference.mjs';

/* ---------- constants ---------- */

test('constants: 4 warps, barrier at 55%, done at 100%, the two speed tables', () => {
  assert.equal(E.N_WARPS, 4);
  assert.equal(E.BARRIER_POS, 55);
  assert.equal(E.DONE_POS, 100);
  assert.deepEqual(E.BAR_PRE, [4.2, 3.2, 2.2, 1.5]);
  assert.deepEqual(E.BAR_POST, [5.5, 4.5, 3.5, 2.8]);
  assert.equal(E.DEFAULT_SPEED, 7);
  assert.equal(E.SPEED_MIN, 1);
  assert.equal(E.SPEED_MAX, 10);
});

test('speed slider only sets the cadence: interval = 1050 − 100·speed ms', () => {
  assert.equal(E.tickIntervalMs(7), 350);   // the page default
  assert.equal(E.tickIntervalMs(1), 950);
  assert.equal(E.tickIntervalMs(10), 50);
});

/* ---------- pure movement math ---------- */

test('phase-1 jitter pinned: positions after the first tick (t=1)', () => {
  // pos after tick 1 = BAR_PRE[i] · (0.75 + 0.25·sin(1/6 + i·1.7))
  assert.equal(E.phase1Speed(0, 1).toFixed(6), '3.324191');
  assert.equal(E.phase1Speed(1, 1).toFixed(6), '3.165239');
  assert.equal(E.phase1Speed(2, 1).toFixed(6), '1.423186');
  assert.equal(E.phase1Speed(3, 1).toFixed(6), '0.806145');
});

test('phase-2 jitter pinned: first release-phase movement (t=51) advances W0 to ≈60.28%', () => {
  // BAR_POST[0] · (0.8 + 0.2·sin(51/6 + 0)) added to 55
  assert.equal((55 + E.phase2Speed(0, 51)).toFixed(6), '60.278336');
  assert.equal((55 + E.phase2Speed(1, 51)).toFixed(6), '58.532364');
});

/* ---------- narrations (verbatim) ---------- */

test('all seven narration templates match the page byte-for-byte', () => {
  assert.equal(E.NARRATION.ready,
    '<b>Ready.</b> Press Start — four warps of ONE block race toward <code>__syncthreads()</code>. ' +
    'They arrive at different times; the barrier makes them leave together.');
  assert.equal(E.NARRATION.phase1,
    '<b>Phase 1.</b> Each warp loads its slice of the tile into shared memory — warps hit memory ' +
    'differently, so they arrive at the barrier at different times.');
  assert.equal(E.NARRATION.firstArrival(0),
    '<b>W0 arrived first — and is HELD.</b> A barrier is a rendezvous: it cannot pass ' +
    'until every warp of the block arrives. Early warps simply wait (dimmed).');
  assert.equal(E.NARRATION.arrives(1, 2),
    '<b>W1 arrives — 2/4 warps now at the barrier.</b> The early birds stay held; ' +
    'the barrier has not released.');
  assert.equal(E.NARRATION.released,
    '<b>Barrier released!</b> All 4 warps arrived, so they all leave together — every warp’s ' +
    'shared-memory writes are now visible to the whole block. Phase 2 begins.');
  assert.equal(E.NARRATION.done,
    '<b>Done — and notice what never happened:</b> no OTHER block was involved. ' +
    '<code>__syncthreads()</code> is block-scope ONLY. The hardware never synchronizes across blocks; ' +
    'grid-wide ordering comes from kernel boundaries (or cooperative launches).');
  assert.equal(E.NARRATION.paused, '<b>Paused.</b> Press Start to resume.');
});

/* ---------- the pinned timeline ---------- */

function runToDone(engine) {
  engine.reset();
  const start = engine.toggle();          // Start from idle
  const ticks = [];
  for (let k = 1; k <= 200; k++) {
    const ev = engine.tick();
    ticks.push(ev);
    if (ev.state.phase === 'done') break;
  }
  return { start, ticks };
}

test('pinned timeline: arrivals at t14/t26/t34/t50, release t50, done t69', () => {
  const eng = E.createBarrierEngine();
  const { ticks } = runToDone(eng);
  assert.equal(ticks.length, 69);        // the whole run is 69 ticks

  const arrivalTick = (warp) => ticks.find(t => t.arrived === warp);
  assert.equal(arrivalTick(0).state.t, 14);
  assert.equal(arrivalTick(1).state.t, 26);
  assert.equal(arrivalTick(2).state.t, 34);
  assert.equal(arrivalTick(3).state.t, 50);

  // arrival states: the arriving warp parks exactly at 55
  assert.equal(arrivalTick(0).state.warps[0].pos, 55);
  assert.equal(arrivalTick(0).state.warps[0].st, 'wait');
  assert.equal(arrivalTick(0).waiting, 1);

  // W3's arrival releases the barrier in the SAME tick
  const rel = arrivalTick(3);
  assert.equal(rel.released, true);
  assert.equal(rel.state.phase, 'release');
  assert.deepEqual(rel.state.warps.map(w => w.st), ['go', 'go', 'go', 'go']);
  assert.equal(rel.events.length, 2);    // arrival narration, then released (which wins on screen)
  assert.equal(rel.narration, E.NARRATION.released);

  // phase 2 finishes: W0 at t60, W1 t66, W2 t68, W3 t69
  const doneAt = (warp) => ticks.find(t => t.state.warps[warp].st === 'done');
  assert.equal(doneAt(0).state.t, 60);
  assert.equal(doneAt(1).state.t, 66);
  assert.equal(doneAt(2).state.t, 68);
  assert.equal(doneAt(3).state.t, 69);
  assert.equal(ticks[68].finished, true);
  assert.equal(ticks[68].narration, E.NARRATION.done);
});

test('pinned positions: exact warp tracks at key ticks', () => {
  const eng = E.createBarrierEngine();
  const { ticks } = runToDone(eng);
  const at = (t) => ticks[t - 1].state.warps.map(w => w.pos);

  assert.deepEqual(at(1).map(p => p.toFixed(6)), ['3.324191', '3.165239', '1.423186', '0.806145']);
  assert.deepEqual(at(13).map(p => p.toFixed(6)), ['51.197488', '33.505278', '15.673862', '14.559251']);
  assert.deepEqual(at(14).map(p => p.toFixed(6)), ['55.000000', '35.282745', '17.036454', '16.026560']);
  assert.deepEqual(at(26).map(p => p.toFixed(6)), ['55.000000', '55.000000', '39.663975', '32.515174']);
  assert.deepEqual(at(34).map(p => p.toFixed(6)), ['55.000000', '55.000000', '55.000000', '39.598835']);
  assert.deepEqual(at(50), [55, 55, 55, 55]);
  assert.deepEqual(at(51).map(p => p.toFixed(6)), ['60.278336', '58.532364', '57.184213', '56.749747']);
  assert.deepEqual(at(60).map(p => p.toFixed(6)), ['100.000000', '85.120084', '76.975698', '75.850703']);
  assert.deepEqual(at(69), [100, 100, 100, 100]);
});

test('sawWait: only the FIRST arrival narrates "arrived first"', () => {
  const eng = E.createBarrierEngine();
  const { ticks } = runToDone(eng);
  const firsts = ticks.filter(t => t.narration === E.NARRATION.firstArrival(0));
  assert.equal(firsts.length, 1);         // tick 14 only
  assert.equal(firsts[0].state.t, 14);
  // the next arrivals use the "n/4" template with the right counts
  assert.equal(ticks[25].narration, E.NARRATION.arrives(1, 2));
  assert.equal(ticks[33].narration, E.NARRATION.arrives(2, 3));
  assert.equal(ticks[49].events[0], E.NARRATION.arrives(3, 4));
});

/* ---------- start / pause / resume / restart ---------- */

test('start from idle: Phase-1 narration; ticking before start moves nothing', () => {
  const eng = E.createBarrierEngine();
  const r0 = eng.reset();
  assert.equal(r0.narration, E.NARRATION.ready);
  assert.equal(r0.state.phase, 'idle');

  const idleTick = eng.tick();           // page: barTick in idle only bumps t
  assert.equal(idleTick.state.t, 1);
  assert.deepEqual(idleTick.state.warps.map(w => w.pos), [0, 0, 0, 0]);
  assert.equal(idleTick.state.phase, 'idle');
  assert.equal(idleTick.narration, null);

  const start = eng.toggle();
  assert.equal(start.playing, true);
  assert.equal(start.button, '\u23F8 Pause');
  assert.equal(start.narration, E.NARRATION.phase1);
  assert.equal(eng.state.phase, 'run');
});

test('pause and resume: Paused narration, then silent resume', () => {
  const eng = E.createBarrierEngine();
  eng.reset();
  eng.toggle();                            // start
  eng.tick(); eng.tick();                  // t=2, moved a little

  const pause = eng.toggle();
  assert.equal(pause.playing, false);
  assert.equal(pause.button, '\u25B6 Start');
  assert.equal(pause.narration, E.NARRATION.paused);

  const posAtPause = eng.snapshot().warps.map(w => w.pos);
  eng.tick();                              // still moves — the MODEL caller owns the cadence
  const resume = eng.toggle();             // page: no new text on resume
  assert.equal(resume.playing, true);
  assert.equal(resume.narration, null);
  assert.deepEqual(eng.snapshot().warps.map(w => w.pos), posAtPause.map((p, i) =>
    p + E.phase1Speed(i, 3)));             // deterministic: exactly one more tick happened
});

test('Start after done resets and restarts (page: barInit then run)', () => {
  const eng = E.createBarrierEngine();
  const { ticks } = runToDone(eng);
  assert.equal(eng.state.phase, 'done');
  assert.equal(eng.state.playing, false);  // the done transition stops play

  const again = eng.toggle();
  assert.equal(again.narration, E.NARRATION.phase1);
  assert.equal(eng.state.phase, 'run');
  assert.equal(eng.state.t, 0);
  assert.deepEqual(eng.snapshot().warps.map(w => w.pos), [0, 0, 0, 0]);
});

test('determinism: two engines driven the same 69 ticks agree exactly', () => {
  const a = runToDone(E.createBarrierEngine());
  const b = runToDone(E.createBarrierEngine());
  assert.deepEqual(a.ticks, b.ticks);
});

/* ---------- differential: engine vs the verbatim fixture ---------- */

test('differential: 69-tick run identical to the original barTick (state + narrations)', () => {
  // fixture: original code, narrations captured per tick
  R.barInit();
  R.barStart();
  const eng = E.createBarrierEngine();
  eng.reset();
  eng.toggle();

  for (let t = 1; t <= 69; t++) {
    R.narrations.length = 0;              // clear the capture for this tick (same array, live binding)
    R.barTick();
    const ev = eng.tick();

    assert.equal(ev.state.t, R.BAR.t, 't=' + t);
    assert.equal(ev.state.phase, R.BAR.phase, 't=' + t);
    assert.deepEqual(
      ev.state.warps.map(w => w.pos),
      R.BAR.w.map(w => w.pos),
      't=' + t);
    assert.deepEqual(
      ev.state.warps.map(w => w.st),
      R.BAR.w.map(w => w.st),
      't=' + t);
    assert.deepEqual(ev.events, [...R.narrations], 'narrations at t=' + t);
    if (ev.state.phase === 'done') break;
  }
});
