/* ============================================================
   grid-math.test.js — parity tests for engine/sim/grid-math.js
   against the ORIGINAL grid configurator in software.html.

   Reference method (per task spec): the pure parts of the
   original inline JS (totalThreads, isFocus, panel's focus math,
   the challenge game helpers, narrations, tooltips, setMode)
   were copied verbatim into tests/fixtures/grid-reference.mjs
   and EXECUTED; the differential tests below run module and
   fixture side by side across a config matrix. The pinned values
   were additionally hand-derived from the index formulas:

     1D: i = blockIdx.x·blockDim.x + threadIdx.x  (focus C[5])
     2D: col = blockIdx.x·blockDim.x + threadIdx.x
         row = blockIdx.y·blockDim.y + threadIdx.y (focus P[2][3])

   All four sliders on the page are 1–8; the default config is
   {mode:'1d', gx:8, gy:1, bx:8, by:1}.
   ============================================================ */

import test from 'node:test';
import assert from 'node:assert/strict';

import * as G from '../engine/sim/grid-math.js';
import * as R from './fixtures/grid-reference.mjs';

const S1D = { ...G.GRID_DEFAULTS };                                   // {1d, 8, 1, 8, 1}
const S2D = G.applyMode(G.GRID_DEFAULTS, '2d');                      // {2d, 8, 4, 8, 8}

/* ---------- constants & defaults ---------- */

test('defaults and focus constants: {1d, gx:8, gy:1, bx:8, by:1}, C[5], P[2][3]', () => {
  assert.deepEqual(G.GRID_DEFAULTS, { mode: '1d', gx: 8, gy: 1, bx: 8, by: 1 });
  assert.equal(G.FOCUS1D, 5);
  assert.deepEqual(G.FOCUS2D, { r: 2, c: 3 });
  assert.equal(G.DIM_MIN, 1);
  assert.equal(G.DIM_MAX, 8); // every slider: min=1 max=8
});

test('totalThreads: 64 in the 1D default, 2048 in the 2D default, 4096 at the max', () => {
  assert.equal(G.totalThreads(S1D), 8 * 8);
  assert.equal(G.totalThreads(S2D), 8 * 4 * 8 * 8);
  assert.equal(G.totalThreads({ mode: '2d', gx: 8, gy: 8, bx: 8, by: 8 }), 4096);
  assert.equal(G.totalThreads({ mode: '1d', gx: 1, gy: 1, bx: 1, by: 1 }), 1);
});

/* ---------- index math ---------- */

test('1D index formula: i = blockIdx.x·blockDim.x + threadIdx.x', () => {
  assert.equal(G.threadIndex1D(S1D, 2, 3), 19);   // block 2, thread 3 → C[19]
  assert.equal(G.threadIndex1D(S1D, 0, 0), 0);
  assert.equal(G.threadIndex1D(S1D, 7, 7), 63);  // last element of the default grid
});

test('2D index formula: col/row computed independently', () => {
  assert.deepEqual(G.threadIndex2D(S2D, 1, 1, 3, 2), { row: 10, col: 11 });
  assert.deepEqual(G.threadIndex2D(S2D, 0, 0, 0, 0), { row: 0, col: 0 });
});

test('locate round-trips the index formula (1D and 2D)', () => {
  for (let i = 0; i < 64; i++) {
    const { bx, tx } = G.locate1D(S1D, i);
    assert.equal(G.threadIndex1D(S1D, bx, tx), i);
  }
  for (let r = 0; r < 6; r++) {
    for (let c = 0; c < 6; c++) {
      const { bx, by, tx, ty } = G.locate2D({ mode: '2d', gx: 4, gy: 4, bx: 2, by: 2 }, r, c);
      assert.deepEqual(G.threadIndex2D({ mode: '2d', gx: 4, gy: 4, bx: 2, by: 2 }, bx, by, tx, ty), { row: r, col: c });
    }
  }
});

/* ---------- isFocus + grid model ---------- */

test('isFocus: C[5] is computed by block 0 / thread 5 in the default grid', () => {
  assert.equal(G.isFocus(S1D, 0, 0, 5, 0), true);
  assert.equal(G.isFocus(S1D, 0, 0, 4, 0), false);
  assert.equal(G.isFocus(S1D, 0, 0, 6, 0), false);
  assert.equal(G.isFocus(S1D, 1, 0, 5, 0), false); // would be C[13]
});

test('isFocus: P[2][3] is computed by block(0,0) / thread(3,2) in the 2D default', () => {
  assert.equal(G.isFocus(S2D, 0, 0, 3, 2), true);
  assert.equal(G.isFocus(S2D, 0, 0, 3, 3), false); // row 3 ≠ 2
  assert.equal(G.isFocus(S2D, 0, 0, 2, 2), false); // col 2 ≠ 3
});

test('gridModel: layout strings, block labels, thread order, exactly one focus', () => {
  const m = G.gridModel(S1D);
  assert.equal(m.columns, 'repeat(8, minmax(0, 1fr))');
  assert.equal(m.blocks.length, 8);
  assert.deepEqual(m.blocks.map(b => b.label), ['b(0)', 'b(1)', 'b(2)', 'b(3)', 'b(4)', 'b(5)', 'b(6)', 'b(7)']);
  assert.equal(m.blocks[0].threadColumns, 'repeat(8, minmax(0, 1fr))');
  assert.equal(m.blocks[0].threads.length, 8);
  assert.deepEqual(m.blocks[0].threads.map(t => t.tx), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(m.blocks[0].threads[5].focus, true);
  assert.equal(m.focusCount, 1);

  const m2 = G.gridModel({ mode: '2d', gx: 4, gy: 4, bx: 2, by: 2 });
  assert.equal(m2.blocks.length, 16);
  assert.deepEqual(m2.blocks.slice(0, 4).map(b => [b.bx, b.by]), [[0, 0], [1, 0], [2, 0], [3, 0]]); // by outer, bx inner
  assert.deepEqual(m2.blocks.slice(0, 4).map(b => b.label), ['b(0,0)', 'b(1,0)', 'b(2,0)', 'b(3,0)']);
  // threads: ty outer, tx inner → (0,0),(1,0),(0,1),(1,1)
  assert.deepEqual(m2.blocks[0].threads.map(t => [t.tx, t.ty]), [[0, 0], [1, 0], [0, 1], [1, 1]]);
  // P[2][3] in this config: col 3 → block bx=1/tx=1; row 2 → by=1/ty=0
  const fb = m2.blocks.find(b => b.bx === 1 && b.by === 1);
  assert.deepEqual(fb.threads.filter(t => t.focus).map(t => [t.tx, t.ty]), [[1, 0]]);
  assert.equal(m2.focusCount, 1);
});

/* ---------- panel readouts ---------- */

test('panel: 1D default readouts and formula HTML', () => {
  const p = G.panelModel(S1D);
  assert.equal(p.blocksText, '8');
  assert.equal(p.threadsPerBlockText, '8');
  assert.equal(p.totalText, '64');
  assert.equal(p.formulaHtml, 'i&nbsp;= blockIdx.x * blockDim.x<br>&nbsp;&nbsp;&nbsp;&nbsp;+ threadIdx.x');
});

test('panel: 2D readouts use the "a × b = n" form', () => {
  const p = G.panelModel(S2D);
  assert.equal(p.blocksText, '8 × 4 = 32');
  assert.equal(p.threadsPerBlockText, '8 × 8 = 64');
  assert.equal(p.totalText, '2048');
  assert.equal(p.formulaHtml,
    'col = blockIdx.x * blockDim.x<br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; + threadIdx.x<br>row = blockIdx.y * blockDim.y<br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; + threadIdx.y');
});

test('focus readout pinned (1D default): C[5] → block 0, thread 5, check 0*8+5 = 5', () => {
  const f = G.panelModel(S1D).focus;
  assert.equal(f.outside, false);
  assert.equal(f.html,
    'C[5] &rarr; block 0, thread 5<br><span class="faint">check:&nbsp;</span>0 * 8 + 5 = 5 <span class="green">✓</span>');
});

test('focus readout pinned (1D, blockDim 3): C[5] → block 1, thread 2', () => {
  const f = G.panelModel({ mode: '1d', gx: 4, gy: 1, bx: 3, by: 1 }).focus;
  assert.equal(f.html,
    'C[5] &rarr; block 1, thread 2<br><span class="faint">check:&nbsp;</span>1 * 3 + 2 = 5 <span class="green">✓</span>');
});

test('focus readout (2D default): P[2][3] → block(0,0), thread(3,2)', () => {
  const f = G.panelModel(S2D).focus;
  assert.equal(f.outside, false);
  assert.equal(f.html,
    'P[2][3] &rarr; block(0,0), thread(3,2)' +
    '<br><span class="faint">check:&nbsp;</span>col = 0*8+3 = 3 · row = 0*8+2 = 2 <span class="green">✓</span>');
});

test('focus readout (2D, 4×4 grid of 2×2 blocks): P[2][3] → block(1,1), thread(1,0)', () => {
  const f = G.panelModel({ mode: '2d', gx: 4, gy: 4, bx: 2, by: 2 }).focus;
  assert.equal(f.html,
    'P[2][3] &rarr; block(1,1), thread(1,0)' +
    '<br><span class="faint">check:&nbsp;</span>col = 1*2+1 = 3 · row = 1*2+0 = 2 <span class="green">✓</span>');
});

test('outside-the-grid warnings: both red texts pinned, boundary included', () => {
  // 1D: C[5] needs totalThreads > 5; total 2 → outside; total 5 → STILL outside (strict <)
  assert.equal(G.panelModel({ mode: '1d', gx: 1, gy: 1, bx: 2, by: 1 }).focus.text,
    'C[5] lies outside this grid — no thread computes it. Add blocks!');
  assert.equal(G.panelModel({ mode: '1d', gx: 1, gy: 1, bx: 5, by: 1 }).focus.outside, true);
  assert.equal(G.panelModel({ mode: '1d', gx: 1, gy: 1, bx: 6, by: 1 }).focus.outside, false); // total 6

  // 2D: both dimensions must cover r=2 and c=3
  assert.equal(G.panelModel({ mode: '2d', gx: 1, gy: 1, bx: 1, by: 1 }).focus.text,
    'P[2][3] lies outside this grid — add blocks to cover it.');
  // row covered (by=8), col not (bx=1 → c=3 ≥ 1)
  assert.equal(G.panelModel({ mode: '2d', gx: 1, gy: 1, bx: 1, by: 8 }).focus.outside, true);
  // col covered, row not
  assert.equal(G.panelModel({ mode: '2d', gx: 2, gy: 1, bx: 8, by: 1 }).focus.outside, true);
});

/* ---------- challenge game: solvers ---------- */

test('game solvers pinned (1D, target C[42] via the prefer-42 start)', () => {
  const game = { active: true, phase: 'block', t: { i: 42 }, tries: 0 };
  assert.equal(G.targetLabel(S1D, game), 'C[42]');
  assert.deepEqual(G.expBlock(S1D, game), { bx: 5, by: 0 });   // 42/8 = 5
  assert.deepEqual(G.expThread(S1D, game), { tx: 2, ty: 0 });  // 42%8 = 2
  assert.equal(G.expString(S1D, game),
    'blockIdx.x = 42 / 8 = 5 · threadIdx.x = 42 % 8 = 2 · check: 5*8+2 = 42');
});

test('game solvers pinned (2D, target P[16][6])', () => {
  const game = { active: true, phase: 'block', t: { r: 16, c: 6 }, tries: 0 };
  assert.equal(G.targetLabel(S2D, game), 'P[16][6]');
  assert.deepEqual(G.expBlock(S2D, game), { bx: 0, by: 2 });   // col 6/8, row 16/8
  assert.deepEqual(G.expThread(S2D, game), { tx: 6, ty: 0 });
  assert.equal(G.expString(S2D, game),
    'block(0,2) · thread(6,0) · check: col=0*8+6=6, row=2*8+0=16');
});

test('newTarget: prefer42 picks C[42] when the grid is big enough, else random', () => {
  const g1 = G.newGame();
  G.newTarget(S1D, g1, true, () => 0.999);
  assert.deepEqual(g1.t, { i: 42 });          // 42 < 64 → deterministic pick
  const g2 = G.newGame();
  G.newTarget({ mode: '1d', gx: 1, gy: 1, bx: 8, by: 1 }, g2, true, () => 0.999);
  assert.deepEqual(g2.t, { i: 7 });           // total 8 ≤ 42 → floor(0.999·8)
  const g3 = G.newGame();
  G.newTarget(S2D, g3, false, (() => { let i = 0; return () => [0.999, 0.1][i++]; })());
  assert.deepEqual(g3.t, { r: 31, c: 6 });    // floor(0.999·32), floor(0.1·64)
});

/* ---------- challenge game: narration flow (1D, target C[42]) ---------- */

test('game flow: start → wrong blocks (hint at try 2) → right block → thread phase', () => {
  const game = G.newGame();
  const start = G.startGame(S1D, game, true, Math.random);
  assert.equal(game.t.i, 42);
  assert.equal(start.narration, 'Challenge: who computes <b>C[42]</b>? Work out blockIdx from the formula, then click that block.');

  const w1 = G.clickBlock(S1D, game, 0, 0);
  assert.equal(w1.tries, 1);
  assert.equal(w1.narration, '✗ Block (0) doesn\u2019t cover C[42]. Try again.');

  const w2 = G.clickBlock(S1D, game, 1, 0);
  assert.equal(w2.tries, 2);
  assert.equal(w2.narration, '✗ Block (1) doesn\u2019t cover C[42]. Try again. Hint: blockIdx.x = ⌊42 / 8⌋.');

  const right = G.clickBlock(S1D, game, 5, 0);
  assert.equal(right.sel, true);
  assert.equal(game.phase, 'thread');
  assert.equal(right.narration, '✓ Right block! Now click the thread inside it that computes <b>C[42]</b>.');
});

test('game flow: thread phase — wrong threads (hint at try 3), click outside the selected block, then win', () => {
  const game = { active: true, phase: 'thread', t: { i: 42 }, tries: 0 };

  const outside = G.clickThread(S1D, game, false, 2, 0);
  assert.equal(outside.narration, 'Pick the thread inside the <b>highlighted block</b>.');
  assert.equal(game.tries, 0); // not a guess

  const w1 = G.clickThread(S1D, game, true, 0, 0);
  assert.equal(w1.tries, 1);
  assert.equal(w1.narration, '✗ Not that thread — it computes a different element. Try again.');

  const w2 = G.clickThread(S1D, game, true, 1, 0);
  assert.equal(w2.tries, 2);
  assert.equal(w2.narration, '✗ Not that thread — it computes a different element. Try again.');

  const w3 = G.clickThread(S1D, game, true, 3, 0);
  assert.equal(w3.tries, 3);
  assert.equal(w3.narration,
    '✗ Not that thread — it computes a different element. Try again. Hint: threadIdx = element index % blockDim.');

  const win = G.clickThread(S1D, game, true, 2, 0);
  assert.equal(win.win, true);
  assert.equal(game.phase, 'done');
  assert.equal(win.narration,
    '✓ <b>C[42]</b> is computed by that thread. blockIdx.x = 42 / 8 = 5 · threadIdx.x = 42 % 8 = 2 · check: 5*8+2 = 42');
});

test('game flow (2D): wrong-block narration names both coordinates', () => {
  const game = { active: true, phase: 'block', t: { r: 16, c: 6 }, tries: 0 };
  const w = G.clickBlock(S2D, game, 3, 1);
  assert.equal(w.narration, '✗ Block (3,1) doesn\u2019t cover P[16][6]. Try again.');
  const w2 = G.clickBlock(S2D, game, 0, 1);
  assert.equal(w2.narration, '✗ Block (0,1) doesn\u2019t cover P[16][6]. Try again. Hint: blockIdx.x = ⌊6 / 8⌋.');
});

/* ---------- gameBox texts ---------- */

test('gameBox: status line and button label per phase', () => {
  const idle = G.newGame();
  assert.deepEqual(G.gameBoxTexts(S1D, idle), {
    targetText: '—',
    phaseText: 'idle — press start, then find who computes the target element',
    buttonText: 'Start challenge'
  });
  const block = { active: true, phase: 'block', t: { i: 42 }, tries: 0 };
  assert.equal(G.gameBoxTexts(S1D, block).phaseText, '1) click the block that computes it');
  assert.equal(G.gameBoxTexts(S1D, block).buttonText, 'Restart');
  assert.equal(G.gameBoxTexts(S1D, block).targetText, 'C[42]');
  const thread = { active: true, phase: 'thread', t: { i: 42 }, tries: 0 };
  assert.equal(G.gameBoxTexts(S1D, thread).phaseText, '2) now click the exact thread inside the highlighted block');
  const done = { active: true, phase: 'done', t: { i: 42 }, tries: 3 };
  assert.deepEqual(G.gameBoxTexts(S1D, done), {
    targetText: 'C[42]',
    phaseText: 'solved ✓ — press for a new target',
    buttonText: 'New target'
  });
});

test('restart narration pinned (mid-game Restart button)', () => {
  const game = { active: true, phase: 'thread', t: { i: 42 }, tries: 2 };
  const r = G.restartNarration(S1D, game);
  assert.equal(game.phase, 'block');
  assert.equal(game.tries, 0);
  assert.equal(r.narration, 'Restarted — click the block that computes <b>C[42]</b>.');
});

/* ---------- config change mid-game ---------- */

test('onConfigChange: thread phase demotes to block, out-of-range target re-rolls', () => {
  // thread → block
  const g1 = { active: true, phase: 'thread', t: { i: 3 }, tries: 1 };
  const r1 = G.onConfigChange({ mode: '1d', gx: 8, gy: 1, bx: 8, by: 1 }, g1, Math.random);
  assert.equal(g1.phase, 'block');
  assert.equal(g1.t.i, 3); // still in range (3 < 64) → kept
  assert.equal(r1.narration, 'Config changed — click the block that computes <b>C[3]</b>.');

  // 1D target falls outside the shrunken grid → re-rolled
  const g2 = { active: true, phase: 'block', t: { i: 42 }, tries: 0 };
  const r2 = G.onConfigChange({ mode: '1d', gx: 2, gy: 1, bx: 8, by: 1 }, g2, () => 0.5);
  assert.equal(g2.t.i, 8); // floor(0.5 · 16)
  assert.equal(r2.narration, 'Config changed — click the block that computes <b>C[8]</b>.');

  // 2D target falls outside after a shrink → whole target re-rolled
  // (the page's newTarget() picks BOTH r and c fresh)
  const g3 = { active: true, phase: 'block', t: { r: 16, c: 6 }, tries: 0 };
  G.onConfigChange({ mode: '2d', gx: 8, gy: 1, bx: 8, by: 8 }, g3, (() => { let i = 0; return () => [0.9, 0.1][i++]; })());
  assert.deepEqual(g3.t, { r: 7, c: 6 }); // floor(0.9·8), floor(0.1·64) — c coincidentally stays 6

  // idle game → no narration
  const g4 = G.newGame();
  assert.equal(G.onConfigChange(S1D, g4, Math.random), null);
});

/* ---------- setMode normalization ---------- */

test('setMode normalization: 1d → gy=1,by=1; 2d → gy 1→4, by 1→8', () => {
  const to2d = G.applyMode(S1D, '2d');
  assert.deepEqual(to2d, { mode: '2d', gx: 8, gy: 4, bx: 8, by: 8 });
  const back = G.applyMode(to2d, '1d');
  assert.deepEqual(back, { mode: '1d', gx: 8, gy: 1, bx: 8, by: 1 });
  // non-1 values pass through untouched in 2D
  const stay = G.applyMode({ mode: '2d', gx: 3, gy: 3, bx: 3, by: 3 }, '2d');
  assert.deepEqual(stay, { mode: '2d', gx: 3, gy: 3, bx: 3, by: 3 });
  const fx = G.setModeEffects('2d');
  assert.deepEqual(fx.game, { active: false, t: null, phase: 'idle' });
  assert.equal(fx.narration,
    '2D: separate formulas for <b>col</b> and <b>row</b> — hover a thread to see which element it computes.');
  assert.equal(G.setModeEffects('1d').narration,
    '1D: <b>i = blockIdx.x * blockDim.x + threadIdx.x</b> — hover blocks and threads, then try the challenge.');
});

/* ---------- hover tooltips ---------- */

test('tooltips pinned (1D default grid)', () => {
  assert.equal(G.threadTooltip(S1D, 2, 0, 3, 0), 'threadIdx.x = 3 · block 2 → C[19]');
  assert.equal(G.blockTooltip(S1D, 2, 0), 'blockIdx.x = 2 → covers C[16] … C[23]');
  assert.equal(G.blockTooltip(S1D, 0, 0), 'blockIdx.x = 0 → covers C[0] … C[7]');
  assert.equal(G.blockTooltip(S1D, 7, 0), 'blockIdx.x = 7 → covers C[56] … C[63]');
});

test('tooltips pinned (2D default grid)', () => {
  assert.equal(G.threadTooltip(S2D, 1, 1, 3, 2), 'threadIdx(3,2) · block(1,1) → P[10][11]');
  assert.equal(G.blockTooltip(S2D, 1, 1), 'blockIdx(1,1) → rows 8–15, cols 8–15');
  assert.equal(G.blockTooltip(S2D, 0, 0), 'blockIdx(0,0) → rows 0–7, cols 0–7');
});

test('initial narration matches the page load text', () => {
  assert.equal(G.INITIAL_NARRATION,
    'Hover a <b>block</b> to see its blockIdx; hover a <b>thread</b> to see its threadIdx and the element it computes. Then try the reverse-lookup challenge →');
});

/* ---------- differential: module vs the verbatim fixture ---------- */

test('differential: totals, focus and panel equal the page across every 1D config (gx×bx 1–8)', () => {
  for (let gx = 1; gx <= 8; gx++) {
    for (let bx = 1; bx <= 8; bx++) {
      const S = { mode: '1d', gx, gy: 1, bx, by: 1 };
      R.setS(S);
      assert.equal(G.totalThreads(S), R.totalThreads(), `gx=${gx} bx=${bx}`);
      for (let b = 0; b < gx; b++) {
        for (let t = 0; t < bx; t++) {
          assert.equal(G.isFocus(S, b, 0, t, 0), R.isFocus(b, 0, t, 0), `gx=${gx} bx=${bx} b=${b} t=${t}`);
        }
      }
      const ref = R.focusReadout();
      const f = G.panelModel(S).focus;
      assert.equal(f.outside, ref.oor, `gx=${gx} bx=${bx}`);
      assert.equal(f.html, ref.html, `gx=${gx} bx=${bx}`);
      assert.equal(f.text, ref.text, `gx=${gx} bx=${bx}`);
      const pr = R.panelReadout();
      const p = G.panelModel(S);
      assert.deepEqual(
        { blocks: p.blocksText, thPerBlk: p.threadsPerBlockText, total: p.totalText, formula: p.formulaHtml },
        { blocks: pr.blocks, thPerBlk: pr.thPerBlk, total: pr.total, formula: pr.formula },
        `gx=${gx} bx=${bx}`);
    }
  }
});

test('differential: focus/panel/tooltips equal the page across a 2D config matrix', () => {
  const dims = [1, 2, 3, 8];
  for (const gx of dims) for (const gy of dims) for (const bx of dims) for (const by of dims) {
    const S = { mode: '2d', gx, gy, bx, by };
    R.setS(S);
    const ref = R.focusReadout();
    const f = G.panelModel(S).focus;
    assert.equal(f.outside, ref.oor, `${gx},${gy},${bx},${by}`);
    assert.equal(f.html, ref.html, `${gx},${gy},${bx},${by}`);
    assert.equal(f.text, ref.text, `${gx},${gy},${bx},${by}`);
    const pr = R.panelReadout();
    const p = G.panelModel(S);
    assert.equal(p.blocksText, pr.blocks, `${gx},${gy},${bx},${by}`);
    assert.equal(p.threadsPerBlockText, pr.thPerBlk, `${gx},${gy},${bx},${by}`);
    assert.equal(p.totalText, pr.total, `${gx},${gy},${bx},${by}`);
    assert.equal(G.threadTooltip(S, 0, 0, 0, 0), R.threadTip(0, 0, 0, 0), `${gx},${gy},${bx},${by}`);
    assert.equal(G.blockTooltip(S, 0, 0), R.blockTip(0, 0), `${gx},${gy},${bx},${by}`);
  }
});

test('differential: game solvers and narrations equal the page (1D + 2D targets)', () => {
  for (const S of [S1D, S2D]) {
    const targets = S.mode === '1d'
      ? [0, 1, 5, 7, 8, 41, 42, 63].map(i => ({ i }))
      : [{ r: 0, c: 0 }, { r: 2, c: 3 }, { r: 16, c: 6 }, { r: 31, c: 63 }];
    for (const t of targets) {
      if (S.mode === '2d' && (t.r >= S.gy * S.by || t.c >= S.gx * S.bx)) continue;
      R.setS(S);

      // pure solvers — no state mutation on either side
      const gm = { active: true, phase: 'block', t: { ...t }, tries: 0 };
      R.setGame(gm);
      assert.equal(G.targetLabel(S, gm), R.targetLabel(), JSON.stringify(t));
      assert.deepEqual(G.expBlock(S, gm), R.expBlock(), JSON.stringify(t));
      assert.deepEqual(G.expThread(S, gm), R.expThread(), JSON.stringify(t));
      assert.equal(G.expString(S, gm), R.expString(), JSON.stringify(t));

      // restart narration (reads only the target)
      assert.equal(G.restartNarration(S, gm).narration, R.restartNarration(), JSON.stringify(t));

      // start narration: module re-rolls the target, so seed the rng to
      // reproduce the same target the fixture still holds
      const rng = S.mode === '1d'
        ? () => t.i / G.totalThreads(S)
        : (() => { let k = 0; return () => [t.r / (S.gy * S.by), t.c / (S.gx * S.bx)][k++]; })();
      const started = G.startGame(S, { active: false, phase: 'idle', t: null, tries: 0 }, false, rng);
      R.setGame({ active: true, phase: 'block', t: { ...t }, tries: 0 });
      assert.equal(started.narration, R.startNarration(), JSON.stringify(t));

      // wrong-guess narrations — fresh, independent try counters per side
      const wm = { active: true, phase: 'block', t: { ...t }, tries: 0 };
      const wf = { active: true, phase: 'block', t: { ...t }, tries: 0 };
      R.setGame(wf);
      assert.equal(G.clickBlock(S, wm, 999, 999).narration, R.wrongBlockNarration(999, 999), JSON.stringify(t));
      assert.equal(wm.tries, wf.tries, JSON.stringify(t));

      const tm = { active: true, phase: 'thread', t: { ...t }, tries: 0 };
      const tf = { active: true, phase: 'thread', t: { ...t }, tries: 0 };
      R.setGame(tf);
      assert.equal(G.clickThread(S, tm, true, 999, 999).narration, R.wrongThreadNarration(), JSON.stringify(t));
      assert.equal(tm.tries, tf.tries, JSON.stringify(t));

      // gameBox readouts
      const gb = { active: true, phase: 'block', t: { ...t }, tries: 0 };
      R.setGame(gb);
      const ref = R.gameBoxTexts();
      assert.deepEqual(G.gameBoxTexts(S, gb),
        { targetText: ref.target, phaseText: ref.phase, buttonText: ref.button }, JSON.stringify(t));
    }
  }
});

test('differential: newTarget matches the page under a seeded Math.random', () => {
  const seq = [0.999, 0.5, 0.1, 0.25, 0.75];
  for (const S of [S1D, S2D, { mode: '1d', gx: 1, gy: 1, bx: 8, by: 1 }, { mode: '2d', gx: 2, gy: 2, bx: 2, by: 2 }]) {
    for (const prefer42 of [true, false]) {
      // fixture path: stub Math.random (the page calls it directly)
      const fg = { active: true, phase: 'block', t: null, tries: 0 };
      R.setS(S); R.setGame(fg);
      const orig = Math.random;
      let i = 0;
      Math.random = () => seq[i++ % seq.length];
      try { R.newTarget(prefer42); } finally { Math.random = orig; }
      // module path: same sequence via the injectable rng
      const mg = { active: true, phase: 'block', t: null, tries: 0 };
      let j = 0;
      G.newTarget(S, mg, prefer42, () => seq[j++ % seq.length]);
      assert.deepEqual(mg.t, fg.t, `${S.mode} prefer42=${prefer42}`);
    }
  }
});

test('differential: setMode normalization equals the page setMode', () => {
  for (const start of [
    { mode: '1d', gx: 8, gy: 1, bx: 8, by: 1 },
    { mode: '1d', gx: 3, gy: 1, bx: 5, by: 1 },
    { mode: '2d', gx: 8, gy: 4, bx: 8, by: 8 },
    { mode: '2d', gx: 2, gy: 3, bx: 4, by: 5 }
  ]) {
    for (const m of ['1d', '2d']) {
      R.setS({ ...start });
      const ref = R.setMode(m);
      const mod = G.applyMode(start, m);
      assert.deepEqual(mod, ref.S, JSON.stringify(start) + ' → ' + m);
    }
  }
});

test('differential: onConfigChange narrations and re-rolls equal the page semantics', () => {
  // the page's onCfg: demote thread→block, re-roll out-of-range targets,
  // narrate when active && phase==='block'
  const S = { mode: '1d', gx: 8, gy: 1, bx: 8, by: 1 };
  const game = { active: true, phase: 'thread', t: { i: 42 }, tries: 0 };
  R.setS(S); R.setGame(game);
  // emulate the page: phase demotion happens before the narration
  game.phase = 'block';
  assert.equal(G.onConfigChange(S, game, Math.random).narration, R.configChangedNarration());
});
