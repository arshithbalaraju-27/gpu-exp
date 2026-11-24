/**
 * two-d-glossary.test.js — data parity, DOM-free interaction models, and the
 * declarative component contract for the 2D glossary + self-check page.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { TERMS, QUIZ } from '../engine/data/glossary-data.js';

const htmlUrl = new URL('../glossary.html', import.meta.url);
const loadModel = () => import('../engine/two-d/glossary.js');
const term = (name) => TERMS.find((entry) => entry.t === name);

test('page: stable anchors, declarative sources, and derived-count bindings', async () => {
  const html = await readFile(htmlUrl, 'utf8');
  assert.match(html, /<body[^>]+data-td-page/);
  assert.match(html, /<chapter-progress[^>]+data-td="chapter-progress"/);
  assert.match(html, /id="glossary"[^>]+data-td="stat-panel"[^>]+data-td-source="engine\/data\/glossary-data\.js#TERMS"/);
  assert.match(html, /id="quiz"[^>]+data-td="chapter-quiz"[^>]+data-td-source="engine\/data\/glossary-data\.js#QUIZ"/);
  assert.match(html, /data-term-count/);
  assert.match(html, /data-quiz-count/);
  assert.match(html, /assets\/two-d\/styles\.css/);
  assert.match(html, /assets\/two-d\/glossary\.css/);
  assert.match(html, /engine\/two-d\/glossary\.js/);
});

test('page: no copied term or quiz arrays remain in the HTML', async () => {
  const html = await readFile(htmlUrl, 'utf8');
  assert.doesNotMatch(html, /(?:const|var)\s+(?:TERMS|QUIZ)\s*=/);
  assert.doesNotMatch(html, /960 GB\/s|2N³ of them|megabytes per SM|fifteen years|9³-block/);
  const archive = await readFile(new URL('../archive/glossary-v1.html', import.meta.url), 'utf8');
  assert.match(archive, /var TERMS = \[/);
  assert.equal(TERMS.length, 65);
  assert.equal(QUIZ.length, 15);
});

test('data: all historical hardware and formula corrections stay sourced', () => {
  assert.match(term('GT200').x, /~150 GB\/s to DRAM versus 8 GB\/s over PCIe/);
  assert.match(term('HBM / DRAM').x, /Book-era GT200 reached ~150 GB\/s/);
  assert.match(term('HBM / DRAM').x, /roughly ten times a contemporary CPU/);
  assert.match(term('PCIe').x, /~86 GB\/s from SMs to device DRAM versus ~8 GB\/s/);
  assert.match(term('PCIe').x, /book's G80 — about one order of magnitude/);
  assert.match(term('FMA').x, /N³ of them/);
  assert.match(term('FMA').x, /each FMA computes 2 FLOPs, hence the 2N³ floating-point operations/);
  assert.match(term('register file').d, /hundreds of kilobytes per SM \(256 KB on an H100, 32 KB on the book's G80\)/);
  assert.match(term('L1 / L2 cache').x, /On Fermi \(2010\) and later/);
  assert.match(term('L1 / L2 cache').x, /GT200 had a dedicated 16 KB shared memory per SM and no L1 cache/);
  assert.match(term('Volta \/ H100').x, /fourteen years earlier/);
  assert.match(term('halo cells').x, /8³ loaded block holds only 6³ = 216/);
  assert.match(term('halo cells').x, /11³ loaded block holds 9³ = 729/);
  assert.match(term('dispatch unit').x, /finer fetch → decode → issue \(warp scheduler\) → dispatch pipeline is this site's modern gloss/);
});

test('data: quiz tile-width question teaches the traffic model and correct answer', () => {
  const question = QUIZ[8];
  assert.match(question.q, /2N³\/T/);
  assert.equal(question.a, 2);
  assert.equal(question.opts[question.a], 'The tile width');
  assert.match(question.why, /T is the tile width/);
  assert.match(question.why, /each shared-memory element is reused T times/);
  assert.match(question.why, /traffic model/);
});

test('data: obsolete numbers and wrong-era explanations are banned', () => {
  const source = [...TERMS.flatMap((entry) => [entry.t, entry.d, entry.x]),
    ...QUIZ.flatMap((entry) => [entry.q, entry.why, ...entry.opts])].join('\n');
  for (const banned of ['960 GB/s', '2N³ of them', 'megabytes per SM', 'fifteen years', '9³-block']) {
    assert.equal(source.includes(banned), false, `found obsolete copy: ${banned}`);
  }
  assert.doesNotMatch(source, /GT200 (?:has|includes|features) (?:an )?L1 cache/);
});

test('filter: blank search and all categories preserve every term', async () => {
  const { filterTerms } = await loadModel();
  const result = filterTerms(TERMS, { query: '  ', category: 'all' });
  assert.equal(result.length, TERMS.length);
  assert.equal(result[0], TERMS[0]);
  assert.notEqual(result, TERMS);
});

test('filter: search is case-insensitive and includes definitions and details', async () => {
  const { filterTerms } = await loadModel();
  assert.ok(filterTerms(TERMS, { query: 'CUDA UNIFIED' }).some((entry) => entry.t === 'CUDA'));
  assert.ok(filterTerms(TERMS, { query: 'zero-overhead switching' }).some((entry) => entry.t === 'register file'));
  assert.ok(filterTerms(TERMS, { query: 'HBM3' }).some((entry) => entry.t === 'Volta / H100'));
  assert.deepEqual(filterTerms(TERMS, { query: 'no-such-gpu-term-404' }), []);
});

test('filter: category and query are combined without mutating the source', async () => {
  const { filterTerms } = await loadModel();
  const snapshot = TERMS.slice();
  const memory = filterTerms(TERMS, { query: 'bandwidth', category: 'mem' });
  assert.ok(memory.length > 0);
  assert.ok(memory.every((entry) => entry.c === 'mem'));
  assert.ok(filterTerms(TERMS, { category: 'exec' }).every((entry) => entry.c === 'exec'));
  assert.deepEqual(TERMS, snapshot);
});

test('filter: accessible category metadata covers every source category', async () => {
  const { CATEGORIES } = await loadModel();
  assert.deepEqual(Object.keys(CATEGORIES), ['sw', 'hw', 'mem', 'exec', 'perf']);
  for (const category of new Set(TERMS.map((entry) => entry.c))) {
    assert.equal(typeof CATEGORIES[category].label, 'string');
    assert.equal(typeof CATEGORIES[category].color, 'string');
  }
});

test('quiz: a deterministic shuffle uses source questions without mutating them', async () => {
  const { createQuizModel } = await loadModel();
  const snapshot = QUIZ.slice();
  const model = createQuizModel(QUIZ, { random: () => 0 });
  assert.equal(model.total, QUIZ.length);
  assert.equal(model.order.length, QUIZ.length);
  assert.deepEqual(model.order.slice().sort((a, b) => a - b), QUIZ.map((_, index) => index));
  assert.notDeepEqual(model.order, QUIZ.map((_, index) => index));
  assert.equal(model.question, QUIZ[model.order[0]]);
  assert.deepEqual(QUIZ, snapshot);
});

test('quiz: next is blocked until an answer and advances exactly once', async () => {
  const { createQuizModel } = await loadModel();
  const model = createQuizModel(QUIZ, { random: () => 0.5 });
  const first = model.question;
  assert.equal(model.next(), false);
  assert.equal(model.question, first);
  assert.equal(model.answer(model.question.a), true);
  assert.equal(model.answered, true);
  assert.equal(model.next(), true);
  assert.equal(model.questionNumber, 2);
  assert.equal(model.answered, false);
  assert.equal(model.selected, null);
});

test('quiz: correct answers score once and duplicate answers are rejected', async () => {
  const { createQuizModel } = await loadModel();
  const model = createQuizModel(QUIZ, { random: () => 0.5 });
  assert.equal(model.answer(model.question.a), true);
  assert.equal(model.score, 1);
  assert.deepEqual(model.missed, []);
  assert.equal(model.answer(model.question.a), false);
  assert.equal(model.score, 1);
});

test('quiz: a wrong answer is recorded once and cannot be corrected for score', async () => {
  const { createQuizModel } = await loadModel();
  const model = createQuizModel(QUIZ, { random: () => 0.5 });
  const sourceIndex = model.order[0];
  const wrong = (model.question.a + 1) % model.question.opts.length;
  assert.equal(model.answer(wrong), true);
  assert.equal(model.selected, wrong);
  assert.equal(model.score, 0);
  assert.deepEqual(model.missed, [sourceIndex]);
  assert.equal(model.answer(model.question.a), false);
  assert.equal(model.score, 0);
  assert.deepEqual(model.missed, [sourceIndex]);
});

test('quiz: finishing exposes results and blocks further answers', async () => {
  const { createQuizModel } = await loadModel();
  const model = createQuizModel(QUIZ.slice(0, 2), { random: () => 0.5 });
  for (let index = 0; index < 2; index++) {
    assert.equal(model.complete, false);
    assert.equal(model.answer(model.question.a), true);
    assert.equal(model.next(), true);
  }
  assert.equal(model.complete, true);
  assert.equal(model.question, null);
  assert.equal(model.score, 2);
  assert.equal(model.answer(0), false);
  assert.equal(model.next(), false);
});

test('quiz: retry-missed creates an independent round with a fresh score', async () => {
  const { createQuizModel } = await loadModel();
  const model = createQuizModel(QUIZ.slice(0, 3), { random: () => 0.5 });
  const missedSourceIndex = model.order[0];
  model.answer((model.question.a + 1) % model.question.opts.length);
  model.next();
  while (!model.complete) {
    model.answer(model.question.a);
    model.next();
  }
  assert.equal(model.score, 2);
  assert.equal(model.retryMissed(), true);
  assert.deepEqual(model.order, [missedSourceIndex]);
  assert.equal(model.total, 1);
  assert.equal(model.score, 0);
  assert.deepEqual(model.missed, []);
  assert.equal(model.complete, false);
  const order = model.order;
  order.push(99);
  assert.deepEqual(model.order, [missedSourceIndex]);
});

test('quiz: retry-missed is unavailable after a perfect round', async () => {
  const { createQuizModel } = await loadModel();
  const model = createQuizModel(QUIZ.slice(0, 1), { random: () => 0.5 });
  model.answer(model.question.a);
  model.next();
  assert.equal(model.retryMissed(), false);
  assert.equal(model.complete, true);
});

test('quiz: shuffle and restart clears progress and supports a different seed', async () => {
  const { createQuizModel } = await loadModel();
  let value = 0;
  const model = createQuizModel(QUIZ, { random: () => value });
  model.answer(model.question.a);
  model.next();
  value = 0.999999;
  model.restart();
  assert.equal(model.questionNumber, 1);
  assert.equal(model.score, 0);
  assert.equal(model.answered, false);
  assert.equal(model.complete, false);
  assert.deepEqual(model.missed, []);
  assert.deepEqual(model.order, QUIZ.map((_, index) => index));
});

test('quiz: empty question sets fail explicitly instead of rendering a broken card', async () => {
  const { createQuizModel } = await loadModel();
  assert.throws(() => createQuizModel([]), /at least one question/);
});

test('content law: section narrative respects its per-ID word ceiling', async () => {
  const html = await readFile(htmlUrl, 'utf8');
  const ceilings = { 'hero-lead': 60, 'glossary-lead': 50, 'quiz-lead': 50 };
  for (const [id, ceiling] of Object.entries(ceilings)) {
    const match = html.match(new RegExp(`<([a-z][\\w-]*)\\b[^>]*\\bid="${id}"[^>]*>([\\s\\S]*?)<\\/\\1>`));
    assert.ok(match, `missing #${id}`);
    const words = match[2].replace(/<[^>]*>/g, ' ').trim().split(/\s+/).filter(Boolean);
    assert.ok(words.length <= ceiling, `#${id} has ${words.length} words; ceiling is ${ceiling}`);
  }
});

test('content law: source card bodies, details, and quiz explanations fit their budgets', () => {
  const words = (text) => text.replace(/<[^>]*>/g, ' ').trim().split(/\s+/).filter(Boolean).length;
  for (const entry of TERMS) {
    assert.ok(words(entry.d) <= 40, `${entry.t} definition exceeds 40 words`);
    assert.ok(words(entry.x) <= 80, `${entry.t} detail exceeds 80 words`);
  }
  for (const [index, question] of QUIZ.entries()) {
    assert.ok(words(question.why) <= 80, `quiz explanation ${index + 1} exceeds 80 words`);
  }
});

test('content law: owned concepts link to their canonical chapter instead of duplicating detail', async () => {
  const { CANONICAL_TOPICS, termDetail } = await loadModel();
  const owners = {
    warp: ['execution', 'execution.html#scheduler'],
    'register file': ['hardware', 'hardware.html'],
    occupancy: ['hardware', 'hardware.html'],
    'CPU / host': ['software', 'software.html'],
    device: ['software', 'software.html'],
    PCIe: ['software', 'software.html'],
    'traffic (global)': ['memory', 'memory.html'],
    coalescing: ['memory', 'memory.html#coal'],
    grid: ['software', 'software.html#grid'],
    gridDim: ['software', 'software.html#grid'],
  };
  for (const [name, [owner, href]] of Object.entries(owners)) {
    assert.deepEqual(CANONICAL_TOPICS[name], { owner, href });
    assert.equal(termDetail(term(name)), null, `${name} must not re-tell its canonical detail`);
  }
  assert.equal(termDetail(term('GT200')), term('GT200').x);
});
