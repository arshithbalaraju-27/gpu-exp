/**
 * tests/two-d-matmul.test.js
 *
 * S-d acceptance tests for the flagship 2D matmul essay:
 *   - DOM-free model layer (beats, seek, cell classes, traffic choreography)
 *   - engine parity spot-checks (protagonist values, counters, traffic)
 *   - content law: banned strings absent, corrected strings present
 *   - kernel-span parity (HTML spans === REGIONS[key].code)
 *   - DOM contracts (§5.2, §5.9, §5.11) + section word ceilings
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import {
  createMatmulEngine, aVal, bVal, fmt,
  traceTable, traceSummary
} from '../engine/sim/matmul-engine.js';
import { computeTraffic } from '../engine/sim/traffic-math.js';
import { REGIONS, EXTRA, SVG_LABELS, TRAFFIC_TABLE } from '../engine/data/matmul-content.js';
import {
  BEATS, beatOf, seekBeat, cellClasses, trafficChoreo, TRAFFIC_CALLBACK
} from '../engine/two-d/matmul-player.js';
import { siliconLink, SILICON_LINKS } from '../engine/two-d/deeplink.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, '..');
const read = (p) => readFileSync(join(rootDir, p), 'utf8');

const unescapeHtml = (s) => s
  .replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"')
  .replace(/&#39;/g, "'")
  .replace(/&amp;/g, '&');
const normalize = (s) => unescapeHtml(s).replace(/\s+/g, ' ').trim();
const wordCount = (s) =>
  s.replace(/<pre[\s\S]*?<\/pre>/g, ' ')
   .replace(/<[^>]+>/g, ' ')
   .split(/\s+/)
   .filter(Boolean).length;

/* ================================================================
   MODEL LAYER
   ================================================================ */

test('matmul-2d: BEATS labels the five phases of the scrubber', () => {
  assert.equal(BEATS.length, 5);
  assert.equal(BEATS[0], 'Naive overview');
  assert.equal(BEATS[1], 'Tile load');
  assert.equal(BEATS[2], 'FMA execution');
  assert.equal(BEATS[3], 'Shared reads');
  assert.equal(BEATS[4], 'Complete');
});

test('matmul-2d: beatOf maps every engine sub-state to a beat', () => {
  assert.equal(beatOf('entry'), 0);
  assert.equal(beatOf('loadA'), 1);
  assert.equal(beatOf('loadB'), 1);
  assert.equal(beatOf('bar1'), 1);
  assert.equal(beatOf('mac'), 2);
  assert.equal(beatOf('bar2'), 3);
  assert.equal(beatOf('write'), 4);
  assert.equal(beatOf('done'), 4);
  assert.equal(beatOf('nonsense'), 0);
});

test('matmul-2d: seekBeat lands on deterministic beat anchors', () => {
  const eng = createMatmulEngine();

  seekBeat(eng, 0);
  assert.equal(eng.state.sub, 'entry');
  assert.equal(eng.state.phase, 0);
  assert.equal(eng.loadsDone(), 0);

  seekBeat(eng, 1);
  assert.equal(eng.state.sub, 'loadA');
  assert.equal(eng.state.phase, 0);
  assert.equal(eng.loadsDone(), 1);

  seekBeat(eng, 2);
  assert.equal(eng.state.sub, 'mac');
  assert.equal(eng.state.phase, 0);
  assert.equal(eng.state.k, 0);

  seekBeat(eng, 3);
  assert.equal(eng.state.sub, 'bar2');
  assert.equal(eng.state.phase, 0);
  assert.equal(eng.fmasDone(), 10);

  seekBeat(eng, 4);
  assert.equal(eng.state.sub, 'done');
  assert.equal(eng.state.heat, true);
  assert.equal(eng.cvalNow(), 786050);
});

test('matmul-2d: seekBeat preserves the current phase', () => {
  const eng = createMatmulEngine();
  /* walk to mac k=2 @ phase 5 — 14×5 + 4 + 2 = 76 advances */
  for (let i = 0; i < 76; i++) eng.advance();
  assert.equal(eng.state.sub, 'mac');
  assert.equal(eng.state.phase, 5);
  assert.equal(eng.state.k, 2);

  seekBeat(eng, 1);
  assert.equal(eng.state.sub, 'loadA');
  assert.equal(eng.state.phase, 5);
  assert.equal(eng.loadsDone(), 11);

  seekBeat(eng, 2);
  assert.equal(eng.state.sub, 'mac');
  assert.equal(eng.state.phase, 5);
  assert.equal(eng.loadsDone(), 12);
  assert.equal(eng.fmasDone(), 51); /* 5 complete phases × 10 + the live k=0 FMA */
});

test('matmul-2d: full walk visits all five beats and ends at Complete', () => {
  const eng = createMatmulEngine();
  const seen = new Set();
  let guard = 0;
  while (guard++ < 1000) {
    seen.add(beatOf(eng.state.sub));
    if (!eng.advance()) break;
  }
  seen.add(beatOf(eng.state.sub));
  assert.deepEqual([...seen].sort(), [0, 1, 2, 3, 4]);
  assert.equal(eng.state.sub, 'done');
  assert.equal(beatOf(eng.state.sub), 4);
});

test('matmul-2d: cellClasses maps engine view flags to CSS classes', () => {
  assert.deepEqual(cellClasses('threads', { focus: true, warp: 2 }), ['mm-focus', 'mm-w2']);
  assert.deepEqual(cellClasses('as', { loaded: true, kpair: true }), ['mm-loaded', 'mm-kpair']);
  assert.deepEqual(cellClasses('a', { src: true, focus: true }), ['mm-focus', 'mm-src']);
  assert.deepEqual(cellClasses('c', { written: true }), ['mm-written']);
  assert.deepEqual(cellClasses('map', { selected: true, retired: true }), ['mm-retired', 'mm-selected']);
  assert.deepEqual(cellClasses('bs', { stale: true, colhl: true }), ['mm-colhl', 'mm-stale']);
});

test('matmul-2d: trafficChoreo derives 20:1 pacing from the latency ladder', () => {
  const c = trafficChoreo({ n: 100, t: 10, hw: 'g80' });
  assert.equal(c.naivePerPhase, 20);
  assert.equal(c.tiledGlobalPerPhase, 2);
  assert.equal(c.sharedPerPhase, 20);
  assert.equal(c.phases, 10);
  assert.equal(c.naiveTotalPerThread, 200);
  assert.equal(c.tiledTotalPerThread, 20);
  assert.equal(c.durations.dramMs, 600);
  assert.equal(c.durations.sharedMs, 30);
  assert.equal(c.durations.ratio, 20);
  assert.equal(c.durations.dramMs / c.durations.sharedMs, 20);
  /* totals trace to traffic-math */
  assert.equal(c.tr.loadsN, 2000000);
  assert.equal(c.tr.loadsT, 200000);
  assert.equal(c.tr.naiveText, '2,000,000');
  assert.equal(c.tr.tiledText, '200,000');
  assert.equal(c.tr.reductionText, '10×');
});

/* ================================================================
   ENGINE PARITY SPOT-CHECKS (§8.4 — all four)
   ================================================================ */

test('matmul-2d parity: protagonist values A[32][3]=35, B[2][23]=−19, product −665', () => {
  const eng = createMatmulEngine();
  assert.equal(eng.row(), 32);
  assert.equal(eng.col(), 23);
  assert.equal(aVal(32, 3), 35);
  assert.equal(bVal(2, 23), -19);
  assert.equal(aVal(32, 3) * bVal(2, 23), -665);
});

test('matmul-2d parity: C[32][23] = 786,050 — tiled and naive agree', () => {
  const eng = createMatmulEngine();
  eng.runAll();
  assert.equal(eng.cvalNow(), 786050);
  assert.equal(fmt(eng.cvalNow()), '786,050');

  /* the hand-check fold: phase tables sum to the running Cval */
  const t0 = traceTable(0), t1 = traceTable(1);
  assert.equal(t0.total, -4945);
  assert.equal(t1.total, 2955);
  assert.equal(t0.total + t1.total, -1990);
  assert.ok(traceSummary().text.includes('C[32][23] = 786,050'));
});

test('matmul-2d parity: one thread retires 20 loads, 100 FMAs, 200 shared reads', () => {
  const eng = createMatmulEngine();
  eng.runAll();
  assert.equal(eng.loadsDone(), 20);
  assert.equal(eng.fmasDone(), 100);
  assert.equal(eng.sharedReadsDone(), 200);
  const c = eng.counters();
  assert.equal(c.loads, '20');
  assert.equal(c.fmas, '100');
  assert.equal(c.sharedReads, '200');
});

test('matmul-2d parity: whole-matrix traffic 2,000,000 vs 200,000', () => {
  const tr = computeTraffic(100, 10, 'g80');
  assert.equal(tr.loadsN, 2000000);
  assert.equal(tr.loadsT, 200000);
  assert.equal(tr.reduction, 10);
  assert.equal(tr.sharedBytes, 880); // padded tile 2·10·11·4
});

/* ================================================================
   CONTENT LAW — banned strings, corrected strings, short callback
   ================================================================ */

test('matmul-2d: no banned strings in page-owned files', () => {
  const BANNED = [
    '~20 cycles', '~10×',
    'G80 · 2008', '960 GB/s', "The book's analogy",
    '2N³ of them', '16,384 registers', '31/32 of a sector'
  ];
  const FILES = ['matmul.html', 'assets/two-d/matmul.css', 'engine/two-d/matmul-player.js'];
  for (const f of FILES) {
    const src = read(f);
    for (const b of BANNED)
      assert.ok(!src.includes(b), `${f} contains banned string: ${b}`);
  }
});

test('matmul-2d: corrected latency strings present (~30 cycles)', () => {
  const html = read('matmul.html');
  assert.ok(html.includes('~30 cycles'), 'flow caption must carry the corrected shared-mem latency');
});

test('matmul-2d: traffic callback ≤80 words and links the derivation', () => {
  assert.ok(TRAFFIC_CALLBACK.includes('memory.html#tiling'));
  assert.ok(TRAFFIC_CALLBACK.includes('2,000,000 → 200,000'));
  assert.ok(wordCount(TRAFFIC_CALLBACK) <= 80,
    `traffic callback is ${wordCount(TRAFFIC_CALLBACK)} words`);
});

/* ================================================================
   KERNEL-SPAN PARITY — HTML spans === REGIONS[key].code
   ================================================================ */

test('matmul-2d: every kernel span matches REGIONS[key].code verbatim', () => {
  const html = read('matmul.html');
  const re = /<span class="two-d-ann[^"]*" data-td-ann="(\w+)">([\s\S]*?)<\/span>/g;
  const found = {};
  let m;
  while ((m = re.exec(html))) found[m[1]] = m[2];

  assert.equal(Object.keys(found).length, 11, 'exactly 11 annotated regions');
  for (const [key, region] of Object.entries(REGIONS)) {
    assert.ok(found[key], `missing kernel span for region "${key}"`);
    assert.equal(normalize(found[key]), normalize(region.code),
      `kernel span "${key}" diverges from engine/data/matmul-content.js`);
  }
});

/* ================================================================
   DOM CONTRACTS (§5.2 flow-diagram, §5.9 player, §5.11 stat-panel)
   ================================================================ */

test('matmul-2d: stable section ids #setup #kernel #player-section exist', () => {
  const html = read('matmul.html');
  assert.ok(html.includes('id="setup"'));
  assert.ok(html.includes('id="kernel"'));
  assert.ok(html.includes('id="player-section"'));
});

test('matmul-2d: matrix-phase-player satisfies the §5.9 DOM contract', () => {
  const html = read('matmul.html');
  assert.ok(html.includes('data-td="matrix-phase-player" data-td-source="engine/sim/matmul-engine"'));
  assert.ok(/class="two-d-phase-scrubber" data-mm-scrubber[^>]*min="0" max="4"/.test(html),
    'scrubber must be a 0–4 range input with the contract class');
  assert.ok(html.includes('data-td-phase-label'));
  assert.ok(html.includes('data-td-stat="loads"'));
  assert.ok(html.includes('data-td-stat="fmas"'));
  assert.ok(html.includes('data-td-stat="shared-reads"'));
});

test('matmul-2d: flow-diagram satisfies the §5.2 DOM contract', () => {
  const html = read('matmul.html');
  assert.ok(html.includes('data-td="flow-diagram" data-td-source="engine/sim/traffic-math"'));
  for (const t of ['naive', 'tiled-global', 'tiled-shared'])
    assert.ok(html.includes(`data-td-trace="${t}"`), `missing trace "${t}"`);
  for (const a of ['play', 'step', 'reset'])
    assert.ok(html.includes(`data-td-action="${a}"`), `missing transport action "${a}"`);
});

test('matmul-2d: every stat card carries a §5.11 data-source', () => {
  const html = read('matmul.html');
  const cards = html.match(/<div class="two-d-stat-card"[^>]*>/g) || [];
  assert.ok(cards.length >= 17, `expected ≥17 stat cards, found ${cards.length}`);
  for (const c of cards)
    assert.match(c, /data-source="engine\/sim\/[a-z-]+#[A-Za-z]+"/,
      `stat card missing data-source: ${c}`);
});

test('matmul-2d: silicon chips deep-link the hardware tree', () => {
  const html = read('matmul.html');
  assert.ok(html.includes('data-td-silicon="sm.tiles"'));
  assert.ok(html.includes('data-td-silicon="sm.fma"'));
  assert.equal(siliconLink('sm.tiles').href, 'hardware.html#node=sm.2.3.smem');
  assert.equal(siliconLink('sm.fma').href, 'hardware.html#node=sm.2.3.part.1.fp32');
  assert.equal(siliconLink('sm.fma').label, 'See it on silicon →');
});

/* ================================================================
   WORD CEILINGS — no inline prose copies in the HTML
   ================================================================ */

test('matmul-2d: inline prose stays under section word ceilings', () => {
  const html = read('matmul.html');

  const hero = html.match(/<header class="two-d-hero">([\s\S]*?)<\/header>/);
  assert.ok(hero, 'hero block found');
  const heroWords = wordCount(hero[1]);
  assert.ok(heroWords <= 60, `hero has ${heroWords} inline words (budget 60)`);

  const secRe = /<section id="([a-z-]+)" data-td-section>([\s\S]*?)<\/section>/g;
  let m, count = 0;
  while ((m = secRe.exec(html))) {
    count++;
    const w = wordCount(m[2]);
    assert.ok(w <= 150, `section #${m[1]} has ${w} inline words (ceiling 150)`);
  }
  assert.equal(count, 7, 'setup, kernel, player-section, arithmetic, traffic, why, hwmap');
});

/* ================================================================
   WIRING — every hook in the HTML resolves to a real module key,
   and every class in the HTML exists in a stylesheet.
   (fillContent fills [data-mm-text] from EXTRA with a
   TRAFFIC_TABLE fallback.)
   ================================================================ */

test('matmul-2d: every content hook in the HTML resolves to a module key', () => {
  const html = read('matmul.html');

  for (const m of html.matchAll(/data-mm-text="(\w+)"/g)) {
    const key = m[1];
    assert.ok(EXTRA[key] !== undefined || TRAFFIC_TABLE[key] !== undefined,
      `data-mm-text="${key}" matches neither EXTRA nor TRAFFIC_TABLE`);
  }
  for (const m of html.matchAll(/data-mm-svg="(\w+)"/g))
    assert.ok(SVG_LABELS[m[1]] !== undefined, `SVG_LABELS missing key "${m[1]}"`);
  for (const m of html.matchAll(/data-mm-bar-label="(\w+)"/g))
    assert.ok(TRAFFIC_TABLE.trafficBars[m[1]] !== undefined,
      `trafficBars missing key "${m[1]}"`);
  for (const m of html.matchAll(/data-td-silicon="([\w.-]+)"/g))
    assert.ok(SILICON_LINKS[m[1]] !== undefined, `SILICON_LINKS missing key "${m[1]}"`);
});

test('matmul-2d: every class in the HTML is styled or JS-injected', () => {
  const html = read('matmul.html');
  const allCss =
    read('assets/two-d/matmul.css') +
    read('assets/two-d/styles.css') +
    read('assets/style.css');

  /* classes that matmul-player.js / engine narration strings inject at runtime */
  const jsInjected = new Set([
    'badge', 'green', 'magenta', 'amber', 'violet', 'red', 'card', 'small',
    'mono', 'float-note', 'note-key', 'note-warn', 'note-tip', 'ico',
    'flow-arrow', 'fn-t', 'fn-d', 'flow-node', 'swatch', 'fold',
    'table-wrap', 'table', 'mm-cell', 'mm-phchip', 'mm-ph', 'mm-chip',
    'term', 'two-d-in', 'two-d-entry-focus', 'two-d-morph', 'two-d-packet',
    'mm-ann-active', 'mm-ann-live', 'cmt', 'mm-trace-wrap', 'mm-trace-block',
    'two-d-anno-title', 'two-d-anno-what', 'two-d-anno-why', 'two-d-anno-hw',
    'two-d-reduced', 'two-d-focus-dim'
  ]);

  const seen = new Set();
  for (const m of html.matchAll(/class="([^"]+)"/g)) {
    for (const cls of m[1].split(/\s+/)) {
      if (!cls || jsInjected.has(cls) || seen.has(cls)) continue;
      seen.add(cls);
      assert.ok(allCss.includes('.' + cls),
        `class ".${cls}" is defined in neither matmul.css, two-d/styles.css nor style.css`);
    }
  }
  assert.ok(seen.size > 40, `expected a rich class surface, saw ${seen.size}`);
});
