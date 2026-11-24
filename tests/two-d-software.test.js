import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  GRID_DEFAULTS,
  FOCUS1D,
  FOCUS2D,
  applyMode,
  newGame,
  startGame,
  clickBlock,
  clickThread,
  threadTooltip,
  blockTooltip,
} from '../engine/sim/grid-math.js';
import { EXTRA, NVCC_STEPS, MEMORY_SEQUENCE, QUALIFIERS } from '../engine/data/software-content.js';
import {
  ANN,
  chapterContent,
  computeGrid,
  reverseLocation,
  vectorStorageBytes,
  createFlowState,
  flowStep,
  siliconTopics,
  sectionNarrative,
  wordCount,
  WORD_BUDGETS,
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

const html = readFileSync(new URL('../software.html', import.meta.url), 'utf8');

test('software.html preserves every stable section ID and declares its copy roles', () => {
  for (const id of ['anatomy', 'pipeline', 'qualifiers', 'grid', 'spmd', 'sequence']) {
    assert.match(html, new RegExp(`id=["']${id}["']`), `#${id}`);
    assert.match(html, new RegExp(`data-td-copy=["']${id}["']`), `#${id} copy role`);
  }
  assert.match(html, /id=["']software-hero["']/);
  assert.match(html, /data-td-copy=["']hero["']/);
});

test('software.html uses the shared foundation and page module without inline JavaScript', () => {
  assert.ok(html.includes('assets/two-d/styles.css'));
  assert.ok(html.includes('assets/two-d/software.css'));
  assert.ok(html.includes('src="./engine/two-d/software-page.js"'));
  assert.ok(html.includes('data-td="grid-configurator"'));
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)/);
});

test('software.html does not duplicate engine narrative in the static shell', () => {
  assert.ok(!html.includes('CUDA is <strong>ANSI C plus'));
  assert.ok(!html.includes('Threads live in a <strong>two-level hierarchy</strong>'));
  assert.ok(!html.includes('Strip away the details and classic CUDA host code'));
});

test('software.html contains none of the audited stale phrases', () => {
  for (const banned of [
    'legal C program',
    'Control jumps to the device',
    "The book's Chapter 5 opens with",
    'generates all of the threadIdx values',
    "can be compiled to any GPU's real instruction set",
  ]) {
    assert.ok(!html.includes(banned), banned);
  }
  assert.ok(EXTRA[18].includes('running example is matrix multiplication'));
  assert.ok(EXTRA[95].includes('threadIdx.x</code> and <code>threadIdx.y'));
  assert.ok(EXTRA[98].includes('pinned (page-locked) host memory'));
});

const expectedSectionRoles = {
  hero: ['heroLead'],
  anatomy: ['sectionLead', 'fold'],
  pipeline: ['sectionLead'],
  qualifiers: ['sectionLead', 'clickThrough'],
  grid: ['sectionLead', 'fold'],
  spmd: ['clickThrough', 'fold', 'fold', 'clickThrough', 'fold'],
  sequence: ['sectionLead', 'fold', 'fold'],
};

for (const [id, roles] of Object.entries(expectedSectionRoles)) {
  test(`#${id} obeys its §6.5 per-element word ceilings`, () => {
    const entries = sectionNarrative()[id];
    assert.deepEqual(entries.map((entry) => entry.role), roles);
    for (const entry of entries) {
      const ceiling = WORD_BUDGETS[entry.role];
      assert.ok(wordCount(entry.html) <= ceiling,
        `${id}/${entry.slot}: ${wordCount(entry.html)} > ${ceiling}`);
    }
  });
}

test('annotation, nvcc, and memory details stay within the 80-word click-through budget', () => {
  const details = [
    ...Object.values(ANN).map((entry) => entry.d),
    ...NVCC_STEPS.map((entry) => entry.d),
    ...MEMORY_SEQUENCE.map((entry) => entry.d),
  ];
  for (const detail of details) assert.ok(wordCount(detail) <= 80, detail);
});

test('qualifier primary card bodies stay within 40 words', () => {
  for (const qualifier of QUALIFIERS) assert.ok(wordCount(qualifier.rules) <= 40);
});

test('grid captions and engine tooltips stay within their §6.5 budgets', () => {
  for (const caption of ['gridDim', 'blockDim', 'total threads', 'focused element']) {
    assert.ok(wordCount(caption) <= WORD_BUDGETS.statCaption);
  }
  for (const state of [defaults(), applyMode(defaults(), '2d')]) {
    assert.ok(wordCount(threadTooltip(state, 1, 0, 2, 0)) <= WORD_BUDGETS.tooltip);
    assert.ok(wordCount(blockTooltip(state, 1, 0)) <= WORD_BUDGETS.tooltip);
  }
});

test('modern unified-memory and streams fold includes both caveats within 120 words', () => {
  const modern = sectionNarrative().spmd.find((entry) => entry.slot === 'modern');
  assert.ok(modern.html.includes('pinned (page-locked) host memory'));
  assert.ok(modern.html.includes('cudaMallocManaged'));
  assert.ok(wordCount(modern.html) <= WORD_BUDGETS.fold);
});

test('section folds add canonical detail without repeating section headings or leads', () => {
  const headings = [EXTRA[17], EXTRA[33], EXTRA[64], EXTRA[76], EXTRA[93], EXTRA[99]];
  for (const entries of Object.values(sectionNarrative())) {
    const seen = new Set();
    for (const entry of entries) {
      assert.ok(!seen.has(entry.html), `duplicate narrative: ${entry.slot}`);
      assert.ok(!headings.includes(entry.html), `heading repeated as body: ${entry.slot}`);
      seen.add(entry.html);
    }
  }
});

test('page module registers every chapter component and remains Node-safe', async () => {
  const { registerSoftwareComponents } = await import('../engine/two-d/software-page.js');
  const registered = [];
  registerSoftwareComponents({
    registerComponent(name, init) {
      registered.push(name);
      assert.equal(typeof init, 'function');
    },
  });
  assert.deepEqual(registered, [
    'chapter-progress',
    'annotated-code',
    'flow-diagram',
    'stat-panel',
    'code-fragment',
    'grid-configurator',
  ]);
});

test('mode controls cannot swallow clicks whose ancestors only label grid geometry', () => {
  const source = readFileSync(new URL('../engine/two-d/software-page.js', import.meta.url), 'utf8');
  assert.match(source, /event\.target\.closest\('button\[data-mode\]'\)/);
  assert.match(source, /blocks\.dataset\.mode = state\.mode/);
});

test('flow components use the live PageHandle motion subscription', async () => {
  const { motionContext } = await import('../engine/two-d/software-page.js');
  assert.equal(typeof motionContext, 'function');
  const listener = () => {};
  const received = [];
  const page = { onMotionPref(callback) { received.push(callback); return 'unsubscribe'; } };
  const ctx = motionContext(page, { reducedMotion: false });
  assert.equal(ctx.reducedMotion, false);
  assert.equal(ctx.onMotionPref(listener), 'unsubscribe');
  assert.deepEqual(received, [listener]);
});

test('SVG labels decode entities without destroying literal CUDA launch syntax', async () => {
  const { svgText } = await import('../engine/two-d/software-flows.js');
  assert.equal(typeof svgText, 'function');
  assert.equal(svgText(EXTRA[16]), 'kernel launch — VecAddKernel<<<grid, block>>>(args)');
  assert.equal(svgText(MEMORY_SEQUENCE[2].t), MEMORY_SEQUENCE[2].t);
});
