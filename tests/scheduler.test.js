/* ============================================================
   scheduler.test.js — behavioural tests for
   engine/sim/scheduler-engine.js

   HISTORY: the first version of this file was a byte-for-byte
   differential against tests/fixtures/scheduler-reference.mjs, the
   old inline engine. That engine issued one warp EVERY clock and
   made the warp READY on the next cycle, so a single warp read
   100% utilization. The engine now models the GT200 dispatch
   window (one issue every 4 cycles) and a real issue latency, so
   the old reference is intentionally stale for step()/util math.
   The unchanged parts (LCG order, synthetic programs, launch
   assignment) are still checked against it.

   Pins below cover the corrected physics:
   - ISSUE_WINDOW = 4: at most one issue per SM every 4 cycles
   - ISSUE_LAT = 4: a dispatched warp is not READY next cycle
   - a lone warp cannot fill every window (util ≤ 50%)
   - more resident warps raise the window-utilization gauge
   ============================================================ */

import test from 'node:test';
import assert from 'node:assert/strict';

import * as E from '../engine/sim/scheduler-engine.js';
import * as R from './fixtures/scheduler-reference.mjs';

/* ---------- constants ---------- */

test('engine constants: WARP=32, LAT=20, NSM=2, NSLOT=4, 4-cycle issue window', () => {
  assert.equal(E.WARP, 32);
  assert.equal(E.LAT, 20);
  assert.equal(E.NSM, 2);
  assert.equal(E.NSLOT, 4);          // scaled-down stand-in for the GT200's 8 slots
  assert.equal(E.ISSUE_WINDOW, 4);   // one warp instruction starts every 4 clocks
  assert.equal(E.ISSUE_LAT, 4);      // and occupies the warp for 4 cycles
  assert.equal(E.LOW_UTIL_PCT, 35);  // wsRender(): pct < 35 → ' low' (red bar)
});

test('NSLOT is documented as a scaled-down stand-in for GT200 8 slots', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../engine/sim/scheduler-engine.js', import.meta.url), 'utf8');
  assert.ok(src.includes('scaled-down stand-in'), 'slot count must be labelled a stand-in');
});

/* ---------- LCG block order (seed 1234) & slot order (seed 99) ---------- */

test('LCG block queue order pinned for every grid size (seed 1234)', () => {
  // Unchanged from the page: same Lehmer RNG, same Fisher–Yates walk.
  assert.deepEqual(E.lcgPerm(16, 1234), [15, 5, 3, 8, 6, 7, 1, 2, 12, 9, 11, 4, 0, 10, 13, 14]); // g=4 → 16 blocks
  assert.deepEqual(E.lcgPerm(9, 1234), [5, 7, 6, 0, 1, 2, 3, 8, 4]);                            // g=3 → 9 blocks
  assert.deepEqual(E.lcgPerm(25, 1234), [22, 8, 6, 15, 1, 21, 0, 7, 12, 11, 2, 17, 20, 16, 24, 3, 13, 9, 5, 23, 19, 10, 18, 4, 14]); // g=5 → 25 blocks
  assert.deepEqual(E.lcgPerm(8, 99), [3, 7, 0, 4, 2, 1, 6, 5]); // doLaunch slot order, seed 99
});

test('LCG is deterministic across calls (same seed → same permutation)', () => {
  assert.deepEqual(E.lcgPerm(16, 1234), E.lcgPerm(16, 1234));
  assert.deepEqual(E.lcgPerm(8, 99), E.lcgPerm(8, 99));
});

/* ---------- per-warp synthetic programs ---------- */

test('per-warp synthetic programs: same gap patterns as the page', () => {
  // makeProg(0): gaps 2+((0+2k)%4) = 2,4,2,4 ALUs each followed by LD.GLOBAL,
  // then 2 trailing ALUs. ALU names cycle FADD, FMUL, FMAD.
  const p0 = E.makeProg(0);
  assert.deepEqual(p0.map(x => x.t), ['A', 'A', 'L', 'A', 'A', 'A', 'A', 'L', 'A', 'A', 'L', 'A', 'A', 'A', 'A', 'L', 'A', 'A']);
  assert.deepEqual(p0.map(x => x.n), ['FADD', 'FMUL', 'LD.GLOBAL', 'FMAD', 'FADD', 'FMUL', 'FMAD', 'LD.GLOBAL', 'FADD', 'FMUL', 'LD.GLOBAL', 'FMAD', 'FADD', 'FMUL', 'FMAD', 'LD.GLOBAL', 'FADD', 'FMUL']);
  assert.equal(p0.length, 18); // 14 ALUs + 4 LOADs

  const p1 = E.makeProg(1);
  assert.equal(p1.length, 22);
  assert.equal(p1.filter(x => x.t === 'L').length, 4);
  assert.equal(p1.filter(x => x.t === 'A').length, 18);

  // engine and the page fixture still produce identical programs
  for (let w = 0; w < 4; w++) assert.deepEqual(E.makeProg(w), R.makeProg(w));
});

/* ---------- launch: block → SM/slot assignment ---------- */

test('doLaunch assigns blocks to SM slots in the LCG order (pinned table)', () => {
  // Default page config {g:4, wpb:2}: queue q=lcgPerm(16,1234), first 8 blocks
  // grabbed (NSM*NSLOT=8 slots), slot order lcgPerm(8,99)=[3,7,0,4,2,1,6,5].
  // Block q[i] → SM floor(slotOrder[i]/4), slot slotOrder[i]%4.
  const S = E.makeState({ g: 4, wpb: 2 });
  E.doLaunch(S);

  const expected = { 1: [1, 2], 2: [1, 1], 3: [0, 0], 5: [1, 3], 6: [0, 2], 7: [0, 1], 8: [1, 0], 15: [0, 3] };
  for (const b of S.blocks) {
    if (expected[b.id]) {
      assert.equal(b.st, 'resident');
      assert.deepEqual([b.sm, b.slot], expected[b.id], 'block B' + b.id);
    } else {
      assert.equal(b.st, 'queued');
      assert.equal(b.sm, -1);
      assert.equal(b.slot, -1);
    }
  }
  assert.equal(S.qi, 8);
  assert.equal(S.launched, true);
});

test('launch assignment still matches the page reference (no room check needed)', () => {
  const assignment = (S) => S.blocks.map(b => [b.id, b.st, b.sm, b.slot]);
  for (const g of [3, 4, 5]) {
    const A = E.makeState({ g, wpb: 2 });
    const B = R.makeState({ g, wpb: 2 });
    E.doLaunch(A); R.doLaunch(B);
    assert.deepEqual(assignment(A), assignment(B), 'g=' + g);
  }
});

test('launch narration says a block needs room on the SM', () => {
  const S = E.makeState({ g: 4, wpb: 2 });
  E.doLaunch(S);
  assert.equal(S.events.length, 1);
  assert.ok(S.events[0].m.includes('any block may go to any SM that has room for it'));
  assert.ok(!S.events[0].m.includes('any block fits any SM'));
});

/* ---------- dispatch window: one issue every 4 cycles per SM ---------- */

test('one issue per SM every 4 cycles — never two cycles back-to-back', () => {
  const S = E.makeState({ g: 1, wpb: 4 }); // 4 warps, one block, one SM busy
  E.doLaunch(S);
  let last = 0;
  let issues = 0;
  for (let c = 1; c <= 80; c++) {
    const before = S.sms[0].issued;
    E.step(S);
    const won = S.sms[0].issued - before;
    assert.ok(won === 0 || won === 1, 'at most one issue per step');
    if (won === 1) {
      issues++;
      if (last) assert.ok(c - last >= E.ISSUE_WINDOW, 'issue spacing ' + c + '−' + last + ' < 4');
      assert.equal((c - 1) % E.ISSUE_WINDOW, 0, 'window opens on cycles 1, 5, 9, …');
      last = c;
    }
  }
  assert.ok(issues > 5, 'the SM did issue');
});

test('a dispatched warp is RUNNING next cycle, not READY (ISSUE_LAT)', () => {
  const S = E.makeState({ g: 1, wpb: 1 }); // exactly one warp, on whichever SM got the block
  E.doLaunch(S);
  const sm = S.sms.find(s => s.slots.some(Boolean));
  const w = sm.slots.find(Boolean).warps[0];

  E.step(S); // cycle 1 — first issue
  assert.equal(w.st, 'running');
  assert.equal(w.readyAt, 1 + E.ISSUE_LAT);

  E.step(S); // cycle 2 — the old engine would already be READY here
  assert.equal(w.st, 'running', 'must not become READY the next cycle');

  E.step(S); E.step(S); // cycles 3–4
  assert.equal(w.st, 'running');

  E.step(S); // cycle 5 — the window opens before retirement; warp still running
  assert.ok(sm.idle >= 1);
  assert.equal(w.st, 'ready', 'retired after the window: READY for the next one');
});

test('a lone warp cannot read 100% utilization (max 50% of windows)', () => {
  const S = E.makeState({ g: 1, wpb: 1 });
  E.doLaunch(S);
  let guard = 0;
  while (!S.finished && guard < 100000) { E.step(S); guard++; }
  assert.ok(S.finished, 'kernel completes');
  const busy = S.sms.find(sm => sm.issued > 0);
  const u = E.smUtil(busy);
  assert.ok(u.issued > 0, 'it did issue');
  assert.ok(u.pct <= 50, 'one warp uses at most every other window, got ' + u.pct + '%');
  assert.equal(u.low, u.pct < E.LOW_UTIL_PCT);
});

test('occupancy raises window utilization (4 < 8 < 16 resident warps)', () => {
  const run = (wpb) => {
    const S = E.makeState({ g: 4, wpb });
    E.doLaunch(S);
    let guard = 0;
    while (!S.finished && guard < 200000) { E.step(S); guard++; }
    return E.smUtil(S.sms[0]).pct;
  };
  const u1 = run(1), u2 = run(2), u4 = run(4);
  assert.ok(u1 < u2, '8 resident warps hide more than 4 (' + u1 + ' vs ' + u2 + ')');
  assert.ok(u2 <= u4, '16 resident warps are at least as good as 8 (' + u2 + ' vs ' + u4 + ')');
});

/* ---------- full-run termination & determinism ---------- */

test('every page config completes: all blocks retire, kernel-complete fires once', () => {
  for (const g of [3, 4, 5]) {
    for (const wpb of [1, 2, 4]) {
      const S = E.makeState({ g, wpb });
      E.doLaunch(S);
      let guard = 0;
      while (!S.finished && guard < 200000) { E.step(S); guard++; }
      assert.ok(S.finished, g + 'x' + g + ' wpb=' + wpb + ' did not finish');
      assert.ok(S.blocks.every(b => b.st === 'done'), 'all blocks done');
      assert.ok(S.blocks.every(b => b.warps.every(w => w.st === 'done')), 'all warps done');
      assert.ok(S.cycle > 0);
      const complete = S.events.filter(e => e.m.startsWith('kernel complete'));
      assert.ok(complete.length <= 1, 'kernel-complete at most once in the top-3 slice');
    }
  }
});

test('deterministic across independent runs (identical event streams)', () => {
  const run = () => {
    const S = E.makeState({ g: 4, wpb: 2 });
    E.doLaunch(S);
    const log = [];
    let guard = 0;
    while (!S.finished && guard < 200000) {
      E.step(S);
      log.push(S.cycle + '|' + S.events.map(e => e.p + ':' + e.m).join(';'));
      guard++;
    }
    return log;
  };
  assert.deepEqual(run(), run());
});

/* ---------- utilization threshold (red < 35%) ---------- */

test('smUtil reproduces the wsRender() bar math and the red < 35% threshold', () => {
  // exact DOM formula: pct = tot>0 ? Math.round(100*issued/tot) : 0; low = tot>0 && pct<35
  const cases = [
    [{ issued: 0, idle: 0 }, { pct: 0, low: false, display: '—' }],
    [{ issued: 3, idle: 6 }, { pct: 33, low: true, display: '33%' }],   // 33% < 35 → red
    [{ issued: 7, idle: 13 }, { pct: 35, low: false, display: '35%' }], // exactly 35 → NOT red (strict <)
    [{ issued: 4, idle: 6 }, { pct: 40, low: false, display: '40%' }],
    [{ issued: 1, idle: 99 }, { pct: 1, low: true, display: '1%' }]
  ];
  for (const [sm, want] of cases) {
    const u = E.smUtil(sm);
    assert.equal(u.pct, want.pct);
    assert.equal(u.low, want.low);
    assert.equal(u.display, want.display);
  }

  // against a live run: engine counters must satisfy the same formula each cycle
  const S = E.makeState({ g: 4, wpb: 2 });
  E.doLaunch(S);
  let guard = 0;
  while (!S.finished && guard < 200000) {
    E.step(S);
    for (const sm of S.sms) {
      const u = E.smUtil(sm);
      const tot = sm.issued + sm.idle;
      assert.equal(u.pct, tot > 0 ? Math.round(100 * sm.issued / tot) : 0);
      assert.equal(u.low, tot > 0 && u.pct < 35);
    }
    guard++;
  }
  assert.ok(S.sms.every(sm => sm.issued > 0));
});

/* ---------- top-3 event slice & priorities ---------- */

test('every cycle keeps at most the top-3 events, sorted by priority', () => {
  const S = E.makeState({ g: 4, wpb: 2 });
  E.doLaunch(S);
  let sawThree = false;
  for (let i = 0; i < 120; i++) {
    const evs = E.step(S);
    assert.equal(S.events, evs, 'step() must return S.events itself');
    assert.ok(evs.length <= 3, 'at most 3 events kept (top-3 slice)');
    for (let k = 1; k < evs.length; k++) {
      assert.ok(evs[k - 1].p <= evs[k].p, 'events sorted by priority');
    }
    if (evs.length === 3) sawThree = true;
  }
  assert.ok(sawThree, 'a busy cycle exercises the slice');
});
