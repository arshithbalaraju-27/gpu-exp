/* ============================================================
   matmul.test.js — parity tests for engine/sim/matmul-engine.js
   against the ORIGINAL inline engine (matmul.html).

   Reference method: the original state machine ("data & math" +
   "state" blocks) was copied verbatim into
   tests/fixtures/matmul-reference.mjs and EXECUTED to produce the
   pinned values below. The differential test walks the full
   141-step-index run (143 states: entry + 142 advance() calls,
   stepIndex 0→141) side by side with the reference.

   Hand-check notes documented in the tests:
   - C[r][c] = Σᵢ (r+i)(2i−c) = 2Σi² + (2r−c)Σi − 100rc
     → C[32][23] = 656700 + 41·4950 − 73600 = 786,050.
   - cMin = C[99][99] = C[0][99] = 166,650; cMax = C[99][0] = 1,636,800.
   - The site pairs the protagonist's k=3 MAC row as the phase-0
     product call-out: A[32][3]=35 and B[3][23]=−17 → 35 × −17 = −595
     (the phase-0 LOADS are still As[2][3]=35 and Bs[2][3]=−19, i.e.
     B[2][23] — the hand-check fold texts stay with those).
     The MAC row pairings are As[2][2]×Bs[2][3] = 34 × −19 = −646
     and As[2][3]×Bs[3][3] = 35 × −17 = −595.
   ============================================================ */

import test from 'node:test';
import assert from 'node:assert/strict';

import * as E from '../engine/sim/matmul-engine.js';
import * as R from './fixtures/matmul-reference.mjs';

/* ---------- constants & data formulas ---------- */

test('constants: TILE_WIDTH=10, N=100, 10 phases, 141 step indices', () => {
  assert.equal(E.T, 10);
  assert.equal(E.N, 100);
  assert.equal(E.PH, 10);
  assert.equal(E.TOTAL_STEPS, 10 * 14 + 1);
  assert.equal(E.TOTAL_STEPS, 141);
});

test('A[i][j]=i+j and B[i][j]=2i−j (the deterministic data)', () => {
  assert.equal(E.aVal(32, 3), 35);   // A[32][3] = 35
  assert.equal(E.bVal(2, 23), -19);  // B[2][23] = −19 (the phase-0 Bs[2][3] load)
  assert.equal(E.aVal(32, 3) * E.bVal(3, 23), -595); // the phase-0 product the site calls out: 35 × −17
  assert.equal(E.aVal(32, 2), 34);
  assert.equal(E.bVal(3, 23), -17);
  assert.equal(E.aVal(32, 2) * E.bVal(2, 23), -646); // actual MAC row k=2
  assert.equal(E.aVal(32, 3) * E.bVal(3, 23), -595); // actual MAC row k=3
  for (let r = 0; r < 100; r += 7) for (let c = 0; c < 100; c += 13) {
    assert.equal(E.aVal(r, c), R.aVal(r, c));
    assert.equal(E.bVal(r, c), R.bVal(r, c));
  }
});

/* ---------- protagonist mapping ---------- */

test('protagonist Thread(2,3) of Block(2,3) → C[32][23]', () => {
  const eng = E.createMatmulEngine();
  assert.equal(eng.row(), 32); // by·TILE_WIDTH + ty = 3·10+2
  assert.equal(eng.col(), 23); // bx·TILE_WIDTH + tx = 2·10+3
  assert.deepEqual(eng.badges(), {
    block: 'Block(2,3)',
    thread: 'Thread(2,3) → C[32][23]',
    phase: '0',
    step: '0'
  });
});

/* ---------- the 141-step state machine ---------- */

test('state machine walks entry→…→done with the pinned step indices', () => {
  const eng = E.createMatmulEngine();
  const seq = [{ sub: eng.state.sub, phase: 0, k: 0, step: 0, ld: 0, fd: 0, cv: 0 }];
  let n = 0;
  while (eng.state.sub !== 'done' && n < 200) {
    assert.equal(eng.advance(), true);
    n++;
    seq.push({ sub: eng.state.sub, phase: eng.state.phase, k: eng.state.k,
      step: eng.stepIndex(), ld: eng.loadsDone(), fd: eng.fmasDone(), cv: eng.cvalNow() });
  }
  assert.equal(n, 142);                        // 142 advance() calls
  assert.equal(seq.length, 143);               // entry + 142
  assert.equal(eng.stepIndex(), 141);          // final index
  assert.equal(eng.state.heat, false);

  // pinned spot checks (from the reference fixture run):
  const at = (step) => seq.filter(s => s.step === step);
  assert.deepEqual(at(0)[0], { sub: 'entry', phase: 0, k: 0, step: 0, ld: 0, fd: 0, cv: 0 });
  assert.deepEqual(at(1)[0], { sub: 'loadA', phase: 0, k: 0, step: 1, ld: 1, fd: 0, cv: 0 });
  assert.deepEqual(at(2)[0], { sub: 'loadB', phase: 0, k: 0, step: 2, ld: 2, fd: 0, cv: 0 });
  assert.deepEqual(at(3)[0], { sub: 'bar1', phase: 0, k: 0, step: 3, ld: 2, fd: 0, cv: 0 });
  assert.deepEqual(at(4)[0], { sub: 'mac', phase: 0, k: 0, step: 4, ld: 2, fd: 1, cv: -736 });
  assert.deepEqual(at(13)[0], { sub: 'mac', phase: 0, k: 9, step: 13, ld: 2, fd: 10, cv: -4945 });
  assert.deepEqual(at(14)[0], { sub: 'bar2', phase: 0, k: 9, step: 14, ld: 2, fd: 10, cv: -4945 });
  assert.deepEqual(at(15)[0], { sub: 'loadA', phase: 1, k: 9, step: 15, ld: 3, fd: 10, cv: -4945 });
  assert.deepEqual(at(26)[0], { sub: 'mac', phase: 1, k: 8, step: 26, ld: 4, fd: 19, cv: -2755 });
  assert.deepEqual(at(139)[0], { sub: 'mac', phase: 9, k: 9, step: 139, ld: 20, fd: 100, cv: 786050 });
  assert.deepEqual(at(140)[0], { sub: 'bar2', phase: 9, k: 9, step: 140, ld: 20, fd: 100, cv: 786050 });
  assert.deepEqual(at(141), [
    { sub: 'write', phase: 9, k: 9, step: 141, ld: 20, fd: 100, cv: 786050 },
    { sub: 'done', phase: 9, k: 9, step: 141, ld: 20, fd: 100, cv: 786050 }
  ]);

  // sub-state census: 10× each of loadA/loadB/bar1/bar2, 100 macs, 1 write, 1 done
  const census = {};
  for (const s of seq) census[s.sub] = (census[s.sub] || 0) + 1;
  assert.deepEqual(census, { entry: 1, loadA: 10, loadB: 10, bar1: 10, mac: 100, bar2: 10, write: 1, done: 1 });

  // advance() past done returns false (page behavior: default case)
  assert.equal(eng.advance(), false);
  assert.equal(eng.state.sub, 'done');
});

test('differential: engine === verbatim reference across the whole run', () => {
  const eng = E.createMatmulEngine();
  R.resetS();
  let guard = 0;
  const cmp = () => {
    assert.equal(eng.state.sub, R.S.sub, 'sub');
    assert.equal(eng.state.phase, R.S.phase, 'phase');
    assert.equal(eng.state.k, R.S.k, 'k');
    assert.equal(eng.stepIndex(), R.stepIndex(), 'stepIndex');
    assert.equal(eng.loadsDone(), R.loadsDone(), 'loadsDone');
    assert.equal(eng.fmasDone(), R.fmasDone(), 'fmasDone');
    assert.equal(eng.cvalNow(), R.cvalNow(), 'cvalNow');
    assert.equal(eng.termOf(eng.state.phase, Math.min(eng.state.k, 9)), R.termOf(R.S.phase, Math.min(R.S.k, 9)), 'termOf');
  };
  cmp();
  while (R.S.sub !== 'done' && guard < 200) {
    eng.advance(); R.advance(); guard++;
    cmp();
  }
  assert.equal(guard, 142);
});

/* ---------- Cval checkpoints ---------- */

test('Cval accumulates −4945 after phase 0, −1990 after phase 1, 786,050 at write', () => {
  const eng = E.createMatmulEngine();
  eng.advanceToNextPhase();            // → loadA of phase 1 (phase 0 fully consumed)
  assert.equal(eng.state.phase, 1);
  assert.equal(eng.state.sub, 'loadA');
  assert.equal(eng.cvalNow(), -4945);  // phase 0 total
  eng.advance();                       // loadA→loadB (phase 1)
  eng.advanceToNextPhase();            // → loadA of phase 2
  assert.equal(eng.state.phase, 2);
  assert.equal(eng.cvalNow(), -1990);  // −4945 + 2955
  while (eng.state.sub !== 'done') eng.advance();
  assert.equal(eng.cvalNow(), 786050); // identical to the naive 100-term dot product
});

/* ---------- hand-check trace (phases 0–1) ---------- */

test('phase-0 trace table pinned (As[2][k] = A[32][k], Bs[k][3] = B[k][23])', () => {
  const t0 = E.traceTable(0);
  assert.deepEqual(t0.rows.map(r => [r.k, r.as, r.bs, r.product, r.run]), [
    [0, 'As[2][0] = 32', 'Bs[0][3] = -23', -736, -736],
    [1, 'As[2][1] = 33', 'Bs[1][3] = -21', -693, -1429],
    [2, 'As[2][2] = 34', 'Bs[2][3] = -19', -646, -2075],   // B[2][23] = −19 lives on this row
    [3, 'As[2][3] = 35', 'Bs[3][3] = -17', -595, -2670],   // A[32][3] = 35 lives on this row
    [4, 'As[2][4] = 36', 'Bs[4][3] = -15', -540, -3210],
    [5, 'As[2][5] = 37', 'Bs[5][3] = -13', -481, -3691],
    [6, 'As[2][6] = 38', 'Bs[6][3] = -11', -418, -4109],
    [7, 'As[2][7] = 39', 'Bs[7][3] = -9', -351, -4460],
    [8, 'As[2][8] = 40', 'Bs[8][3] = -7', -280, -4740],
    [9, 'As[2][9] = 41', 'Bs[9][3] = -5', -205, -4945]
  ]);
  assert.equal(t0.total, -4945);
  assert.equal(t0.totalText, 'phase 0 total: -4945');

  const t1 = E.traceTable(1);
  assert.deepEqual(t1.rows.map(r => r.product), [-126, -43, 44, 135, 230, 329, 432, 539, 650, 765]);
  assert.equal(t1.total, 2955);
});

test('trace summary reproduces the foldout sentence with C[32][23] = 786,050', () => {
  const s = E.traceSummary();
  assert.equal(s.p0, -4945);
  assert.equal(s.p1, 2955);
  assert.equal(s.afterPhase1, -1990);
  assert.equal(s.total, 786050);
  assert.equal(s.text,
    'After phase 0: Cval = <b>-4945</b>. After phase 1: -4945 + 2955 = <b>-1990</b>. ' +
    'Continuing phases 2\u20139, the trace ends at <b>C[32][23] = 786,050</b> ' +
    '\u2014 identical to the naive 100-term dot product \u03a3 A[32][i]\u00b7B[i][23], as it must be. \u2713');
});

/* ---------- whole-matrix C + heat normalization ---------- */

test('whole-matrix C: C[32][23]=786,050; min 166,650; max 1,636,800; block averages', () => {
  const stats = E.fullCStats();
  assert.equal(stats.C.length, 100 * 100);
  assert.equal(stats.C[32 * 100 + 23], 786050);   // the value the current site displays
  assert.equal(E.fmt(stats.C[32 * 100 + 23]), '786,050');
  assert.equal(stats.cMin, 166650);               // C[99][99] (and C[0][99])
  assert.equal(stats.cMax, 1636800);              // C[99][0]
  assert.equal(stats.C[99 * 100 + 99], 166650);
  assert.equal(stats.C[99 * 100 + 0], 1636800);
  assert.equal(stats.C[0 * 100 + 99], 166650);
  assert.equal(stats.blockAvg.length, 100);
  assert.equal(stats.blockAvg[3 * 10 + 2], 792450); // Block(2,3) average C
  // differential vs the verbatim reference
  const RC = R.computeFullC();
  for (let r = 0; r < 100; r += 3) for (let c = 0; c < 100; c += 3) {
    assert.equal(stats.C[r * 100 + c], RC[r * 100 + c]);
  }
});

test('heat normalization: cyan→green→amber with the same normalization as the page', () => {
  const stats = E.fullCStats();
  assert.equal(E.heatColor(stats.cMin), 'rgb(54,209,255)');    // t=0 → cyan stop
  assert.equal(E.heatColor(stats.cMax), 'rgb(255,181,84)');    // t=1 → amber stop
  assert.equal(E.heatColor((stats.cMin + stats.cMax) / 2), 'rgb(117,186,0)'); // t=0.5 → green stop
  assert.equal(E.heatColor(786050), 'rgb(107,190,40)');       // the protagonist cell
  assert.deepEqual(E.heatRGB(786050), [107, 190, 40]);
  assert.ok(Math.abs(E.heatNorm(786050) - 619400 / 1470150) < 1e-12); // (v−cMin)/(cMax−cMin)
  // reference cross-check on a few values
  for (const v of [stats.cMin, 786050, stats.cMax, 500000]) {
    assert.equal(E.heatColor(v), R.heatColor(v));
  }
});

/* ---------- counters & traffic meters ---------- */

test('counters end at 20 loads / 100 FMAs / 200 shared reads; traffic 2,000,000 vs 200,000', () => {
  const eng = E.createMatmulEngine();
  while (eng.state.sub !== 'done') eng.advance();

  assert.equal(eng.loadsDone(), 20);       // 2 loads × 10 phases
  assert.equal(eng.fmasDone(), 100);       // 10 MACs × 10 phases
  assert.equal(eng.sharedReadsDone(), 200); // 2 shared reads per FMA

  const c = eng.counters();
  assert.equal(c.loads, '20');
  assert.equal(c.fmas, '100');
  assert.equal(c.sharedReads, '200');
  assert.equal(c.blockLoads, '2,000');      // 20 loads × 100 threads of the block
  assert.equal(c.blockReads, '20,000');    // 100 FMAs × 200 shared reads
  assert.equal(c.threadTrafficNum, '20');   // per-thread: 2N/T = 20 (naive 2N = 200)
  assert.equal(c.matrixTrafficNum, '200,000'); // whole matrix: 2N³/T (naive 2N³ = 2,000,000)
  assert.equal(c.threadTrafficBarPct, '10%'); // 20/200
  assert.equal(c.matrixTrafficBarPct, '10%'); // 200,000/2,000,000

  // naive traffic constants implied by the meters (and stated in the done narration)
  assert.equal(2 * 100, 200);                    // 2N per thread, naive
  assert.equal(2 * 100 * 100 * 100, 2000000);    // 2N³ naive
  assert.equal(2000000 / 10, 200000);            // 2N³/T tiled at T=10
});

test('per-thread tally in the done narration (20 loads / 100 FMAs / 200 shared reads / 1 store)', () => {
  const eng = E.createMatmulEngine();
  while (eng.state.sub !== 'done') eng.advance();
  assert.equal(eng.narration(),
    '<b>Block(2,3) retired.</b> Thread(2,3) tally: 20 global loads (naive: 200), 100 FMAs, 200 shared reads, 1 store. Pick another block on the map, or hit <b>Run all 100 blocks</b>.');
  assert.equal(eng.cvalOut(), 'C[32][23] = <b class="green">786,050</b> \u2713 written');
  assert.equal(eng.formula(), 'C[32][23] = Cval;  // 786,050');
});

/* ---------- narration / formula at the pinned states ---------- */

test('loadA/loadB narrations carry A[32][3]=35 and B[2][23]=−19 (phase 0)', () => {
  const eng = E.createMatmulEngine();
  eng.advance(); // loadA p0
  assert.equal(eng.state.sub, 'loadA');
  assert.equal(eng.formula(), 'As[2][3] = A[32][3]  // = 35 \u2190 global \u2192 shared');
  assert.ok(eng.narration().includes('A[32][3] = <b>35</b>'), 'loadA narration names A[32][3]=35');
  assert.ok(eng.narration().includes('One of just 2 global loads this phase \u2014 the naive kernel would need 20 for the same math.'));

  eng.advance(); // loadB p0
  assert.equal(eng.formula(), 'Bs[2][3] = B[2][23]  // = -19 \u2190 global \u2192 shared');
  assert.ok(eng.narration().includes('B[2][23] = <b>-19</b>'), 'loadB narration names B[2][23]=−19');

  // mac k=2 of phase 0: 34 × −19 = −646 (the real MAC pairing for B[2][23])
  eng.advance(); eng.advance(); // bar1 → mac k=0
  eng.advance(); eng.advance(); // k=1 → k=2
  assert.equal(eng.state.k, 2);
  assert.equal(eng.formula(), 'Cval += As[2][2] * Bs[2][3]  // 34 \u00d7 -19 = -646');
  assert.ok(eng.narration().includes('As[2][2] \u00d7 Bs[2][3] = 34 \u00d7 -19 = <b>-646</b>'));
});

test('barrier narrations: #1 read-after-write, #2 write-after-read (the #1 student bug)', () => {
  const eng = E.createMatmulEngine();
  eng.advance(); eng.advance(); eng.advance(); // → bar1 p0
  assert.equal(eng.formula(), '__syncthreads();  // tiles fully staged \u2014 safe to read');
  assert.ok(eng.narration().includes('Nobody multiplies until all 200 stores are visible.'));
  // jump to bar2 of phase 8 (not the last phase)
  while (!(eng.state.sub === 'bar2' && eng.state.phase === 8)) eng.advance();
  assert.equal(eng.formula(), '__syncthreads();  // done reading \u2014 safe to overwrite');
  assert.equal(eng.narration(),
    '<code>__syncthreads();</code> \u2014 <b>BARRIER #2</b>. Everyone finished reading phase 9\u2019s tiles before anyone overwrites them in phase 10. Skip this and fast warps corrupt slow warps\u2019 math \u2014 the #1 student bug.');
});

test('write narration retires the block with the traffic tally', () => {
  const eng = E.createMatmulEngine();
  while (eng.state.sub !== 'write') eng.advance();
  assert.equal(eng.narration(),
    '<code>C[Row*Width + Col] = Cval;</code> \u2014 Thread(2,3) writes C[32][23] = <b>786,050</b> (green flash). ' +
    '20 global loads \u00b7 100 FMAs \u00b7 1 store. Block(2,3) retires \u2014 watch the grid map.');
  assert.equal(eng.isWritten(), true);
  assert.deepEqual(eng.state.retired, { '2,3': true }); // retired bookkeeping matches render()
});

/* ---------- code-region auto-highlight mapping ---------- */

test('regionFor() maps sub-states to kernel source regions like the page', () => {
  assert.equal(E.regionFor('entry'), null);
  assert.equal(E.regionFor('loadA'), 'loadA');
  assert.equal(E.regionFor('loadB'), 'loadB');
  assert.equal(E.regionFor('bar1'), 'bar1');
  assert.equal(E.regionFor('mac'), 'mac');
  assert.equal(E.regionFor('bar2'), 'bar2');
  assert.equal(E.regionFor('write'), 'write');
  assert.equal(E.regionFor('done'), 'write'); // done keeps the write region highlighted
});

/* ---------- step-phase button, run-all, block/thread focus ---------- */

test('advanceToNextPhase reproduces the page\u2019s step-phase loop', () => {
  const eng = E.createMatmulEngine();
  assert.equal(eng.advanceToNextPhase() > 0, true); // entry → loadA p1
  assert.deepEqual([eng.state.sub, eng.state.phase], ['loadA', 1]);
  while (!(eng.state.sub === 'mac' && eng.state.phase === 4 && eng.state.k === 5)) eng.advance();
  eng.advanceToNextPhase(); // mid-phase → next phase's loadA
  assert.deepEqual([eng.state.sub, eng.state.phase], ['loadA', 5]);
  while (eng.state.sub !== 'bar2' || eng.state.phase !== 9) eng.advance();
  eng.advanceToNextPhase(); // last bar2 → write
  assert.equal(eng.state.sub, 'write');
});

test('runAll(): all 100 blocks retire, heat mode narrates 2,000,000 vs 200,000', () => {
  const eng = E.createMatmulEngine();
  eng.runAll();
  assert.equal(eng.state.heat, true);
  assert.equal(eng.state.sub, 'done');
  assert.equal(eng.state.phase, 9);
  assert.equal(eng.state.k, 9);
  assert.equal(Object.keys(eng.state.retired).length, 100);
  assert.equal(eng.narration(),
    '<b>All 100 blocks retired.</b> 10,000 threads \u00d7 100 FMAs = <b>1,000,000</b> multiply-adds; ' +
    'DRAM reads: <span class="red">2,000,000 naive</span> vs <span class="green">200,000 tiled</span>. One loop nest, every page of this site.');
  assert.equal(eng.cvalOut(), 'all 10,000 elements computed \u00b7 C[32][23] = 786,050');

  // heat view: C window + map produce the page's colors/averages
  const cw = eng.cWindow();
  assert.equal(cw.title, 'C \u2014 final (heat = value)');
  const focus = cw.cells.find(x => x.focus);
  assert.equal(focus.value, 786050);
  assert.equal(focus.color, 'rgb(107,190,40)');
  const map = eng.mapState();
  const b23 = map.find(x => x.bx === 2 && x.by === 3);
  assert.equal(b23.retired, true);
  assert.equal(b23.avg, 792450);
  assert.equal(b23.title, 'Block(bx=2, by=3) \u00b7 avg C \u2248 792,450');
});

test('setBlock/setThread/reset reproduce the page\u2019s click behaviors (incl. the done-state quirk)', () => {
  const eng = E.createMatmulEngine();
  while (eng.state.sub !== 'done') eng.advance();
  assert.deepEqual(eng.state.retired, { '2,3': true });

  // clicking another block while done (no heat) restarts the player at entry
  eng.setBlock(5, 6);
  assert.deepEqual([eng.state.bx, eng.state.by], [5, 6]);
  assert.deepEqual([eng.state.sub, eng.state.phase, eng.state.k], ['entry', 0, 0]);
  assert.deepEqual(eng.state.retired, { '2,3': true }); // old ✓ marks persist (page keeps S.retired)

  // the page quirk: clicking a THREAD while done re-renders and re-marks the
  // current block retired (render(): sub==='done' && !heat → retired[key()]=true)
  eng.setBlock(2, 3);
  eng.setThread(1, 1);
  assert.deepEqual(eng.state.retired, { '2,3': true }); // block unchanged → same mark
  assert.equal(eng.isWritten(), false); // but sub was reset to entry → nothing written yet
  eng.state.sub = 'done'; // simulate re-focus on a finished run (page: render at done)
  eng.setThread(2, 4);
  assert.equal(eng.state.retired['2,3'], true); // re-marked (idempotent, same key)
  assert.equal(eng.isWritten(), true);

  // reset clears the run but — like the page's reset button — keeps the focus
  // (S.sub/phase/k/retired/heat only; bx/by/ty/tx are untouched by mm-reset)
  eng.reset();
  assert.deepEqual(eng.state, {
    sub: 'entry', phase: 0, k: 0, bx: 2, by: 3, ty: 2, tx: 4, retired: {}, heat: false
  });
});

/* ---------- windows (six mini-grids) ---------- */

test('A/B windows and shared tiles expose the same cell values the page rendered', () => {
  const eng = E.createMatmulEngine();
  eng.advance(); eng.advance(); eng.advance(); eng.advance(); // → mac k=0 p0

  const aw = eng.aWindow();
  assert.equal(aw.title, 'A rows 30\u201339, cols 0\u20139');
  assert.equal(aw.cells[23].value, 35);            // row 32, col 3 → A[32][3]
  assert.equal(aw.cells[23].focus, true);
  assert.equal(aw.cells[23].r, 32);
  assert.equal(aw.cells[23].c, 3);

  const bw = eng.bWindow();
  assert.equal(bw.title, 'B rows 0\u20139, cols 20\u201329');
  assert.equal(bw.cells[2 * 10 + 3].value, -19);  // B[2][23]

  const as = eng.asTile();
  assert.equal(as.loaded, true);
  assert.equal(as.cells[2 * 10 + 3].value, 35);    // As[2][3]
  const kcell = as.cells[2 * 10 + 0];              // As[2][k=0] during mac
  assert.equal(kcell.kpair, true);
  assert.equal(as.cells[2 * 10 + 5].rowhl, true);  // rest of row 2 highlighted during mac
  assert.equal(as.cells[0 * 10 + 5].rowhl, false);

  const bs = eng.bsTile();
  assert.equal(bs.loaded, true);
  assert.equal(bs.cells[0 * 10 + 3].kpair, true);  // Bs[k=0][3]
  assert.equal(bs.cells[5 * 10 + 3].colhl, true);  // rest of column 3 highlighted

  // thread grid warp tinting: 3 full warps + 4-thread tail (indices 0..99 → warp = idx>>5)
  const tg = eng.threadGrid();
  assert.deepEqual(tg.map(c => c.warp), Array.from({ length: 100 }, (_, i) => i >> 5));
  assert.equal(tg.filter(c => c.focus).length, 1);
});

test('Bs tile shows stale phase p−1 leftovers before its load (barrier-2 protection)', () => {
  const eng = E.createMatmulEngine();
  eng.advanceToNextPhase();     // → loadA p1: Bs not yet reloaded for phase 1
  const bs = eng.bsTile();
  assert.equal(bs.loaded, false);
  assert.equal(bs.cells[0].stale, true);
  assert.equal(bs.cells[0].value, -20);            // stale: B[0][20] = bVal(0·10+0, 2·10+0)
  assert.equal(bs.cells[0].value, E.bVal(0 * 10 + 0, 2 * 10 + 0));
  // at entry of phase 0 Bs is simply empty
  eng.reset();
  const bs0 = eng.bsTile();
  assert.equal(bs0.loaded, false);
  assert.equal(bs0.cells[0].stale, false);
  assert.equal(bs0.cells[0].value, null);
});
