import test from 'node:test';
import assert from 'node:assert/strict';

import {
  GRID_DEFAULTS,
  FOCUS1D,
  FOCUS2D,
  applyMode,
  newGame,
  startGame,
  clickBlock,
  clickThread,
} from '../engine/sim/grid-math.js';
import {
  ANN,
  chapterContent,
  computeGrid,
  reverseLocation,
  vectorStorageBytes,
  createFlowState,
  flowStep,
  siliconTopics,
} from '../engine/two-d/software-model.js';

const defaults = () => ({ ...GRID_DEFAULTS });

test('default grid delegates parity to engine arithmetic: 8 blocks × 8 threads = 64', () => {
  const result = computeGrid(defaults());
  assert.equal(result.total, 64);
  assert.equal(result.panel.blocksText, '8');
  assert.equal(result.panel.threadsPerBlockText, '8');
  assert.equal(result.panel.totalText, '64');
  assert.equal(result.grid.blocks.length, 8);
  assert.equal(result.grid.blocks[0].threads.length, 8);
});

test('focused C[5] comes from the shared focus constant and maps to block 0 / thread 5', () => {
  assert.equal(FOCUS1D, 5);
  assert.deepEqual(reverseLocation(defaults(), { i: FOCUS1D }), { bx: 0, tx: 5 });
});

test('C[42] reverse lookup maps to block 5 / thread 2', () => {
  assert.deepEqual(reverseLocation(defaults(), { i: 42 }), { bx: 5, tx: 2 });
});

test('2D reverse lookup uses the shared row/column formula', () => {
  const state = applyMode(defaults(), '2d');
  assert.deepEqual(FOCUS2D, { r: 2, c: 3 });
  assert.deepEqual(reverseLocation(state, { r: 10, c: 19 }), { bx: 2, tx: 3, by: 1, ty: 2 });
});

test('one vector of 64 floats occupies 256 bytes', () => {
  assert.equal(vectorStorageBytes(defaults()), 256);
});

test('2D mode normalization stays owned by grid-math', () => {
  const state = applyMode(defaults(), '2d');
  assert.equal(state.gy, 4);
  assert.equal(state.by, 8);
  assert.equal(computeGrid(state).total, 2048);
});

test('annotated-code exposes all 11 complete source regions', () => {
  assert.deepEqual(Object.keys(ANN), [
    'incl', 'gq', 'idx', 'hdecl', 'mm', 'cm', 'h2d', 'cfg', 'launch', 'd2h', 'free',
  ]);
  for (const [key, region] of Object.entries(ANN)) {
    for (const field of ['tag', 'cls', 't', 'd', 'code']) {
      assert.equal(typeof region[field], 'string', `${key}.${field}`);
      assert.ok(region[field].trim(), `${key}.${field} is nonempty`);
    }
  }
});

test('chapter content is sourced from the corrected data module', () => {
  const content = chapterContent();
  assert.equal(content.regions, ANN);
  assert.equal(content.nvccSteps.length, 7);
  assert.equal(content.memorySequence.length, 5);
  assert.equal(content.qualifiers.length, 4);
  assert.equal(content.builtins.length, 4);
  assert.equal(content.limits.length, 5);
  assert.equal(content.notes.length, 6);
  assert.ok(content.extra.length > 100);
});

test('flow transport clamps Previous and Next at the ends', () => {
  const initial = createFlowState(7);
  assert.deepEqual(initial, { index: 0, length: 7 });
  assert.deepEqual(flowStep(initial, -1), initial);
  assert.deepEqual(flowStep(initial, 1), { index: 1, length: 7 });
  assert.deepEqual(flowStep({ index: 6, length: 7 }, 1), { index: 6, length: 7 });
});

test('flow state rejects an empty sequence', () => {
  assert.throws(() => createFlowState(0), /positive length/);
});

test('both silicon chips use the hardware deep-link contract', () => {
  assert.deepEqual(siliconTopics(), {
    command: { href: 'hardware.html#node=hostif.cmd', label: 'See it on silicon →' },
    copy: { href: 'hardware.html#node=hostif.copy', label: 'See it on silicon →' },
  });
});

test('deterministic reverse challenge solves C[42] through block 5 then thread 2', () => {
  const state = defaults();
  const game = newGame();
  startGame(state, game, true, () => 0);
  assert.equal(game.t.i, 42);
  assert.equal(game.phase, 'block');
  const block = clickBlock(state, game, 5, 0);
  assert.equal(block.sel, true);
  assert.equal(game.phase, 'thread');
  const thread = clickThread(state, game, true, 2, 0);
  assert.equal(thread.win, true);
  assert.equal(game.phase, 'done');
});
