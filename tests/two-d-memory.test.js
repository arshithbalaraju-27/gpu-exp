/**
 * tests/two-d-memory.test.js — S-c parity + model + content + source guards.
 *
 * Tests run under node --test (zero deps). They verify:
 *   1. Sim parity: the numbers the page renders match the four sim modules.
 *   2. memory-model: the DOM-free builders join content + sim correctly.
 *   3. Content regression: the 12 audit corrections are in memory-content.js.
 *   4. Banned-string guards: my source files contain none of the stale strings.
 *   5. Structural guards: memory.html has the required sections + components.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');

/* ---- sim imports (parity) ---- */
import {
  BEST_CASE, WORST_CASE, journey,
} from '../engine/sim/memory-cost-model.js';
import { coalescingModel } from '../engine/sim/coalescing-model.js';
import { computeTraffic } from '../engine/sim/traffic-math.js';
import { bankConflictModel } from '../engine/sim/bank-conflict-model.js';

/* ---- model imports ---- */
import {
  fillTemplate, contentPath,
  pyramidLayers, levelDetail, latencyBars,
  journeyScenario, journeyLocations,
  coalescingPattern, bankPattern,
  trafficPanel, trafficEraLabel, TRAFFIC_ERAS,
  COAL_PATTERN_ORDER,
} from '../engine/two-d/memory-model.js';

/* ---- content imports (regression) ---- */
import {
  LEVELS, COALESCING, VMD_CASE_STUDY, TRAFFIC_CALC,
  BANK_CONFLICT, SCOPE_TABLE, NOTES, EXTRA,
} from '../engine/data/memory-content.js';

/* ================================================================== *
 * 1 — SIM PARITY (the numbers the page must show)
 * ================================================================== */

test('journey best/worst case', () => {
  assert.equal(BEST_CASE, 30);
  assert.equal(WORST_CASE, 19492);
});

test('journey totals per scenario', () => {
  assert.equal(journey('l1', true).totalCycles, 30);
  assert.equal(journey('l2', true).totalCycles, 230);
  assert.equal(journey('dram', true).totalCycles, 830);
  assert.equal(journey('dram', false).totalCycles, 19492);
});

test('journey transaction badges', () => {
  const j1 = journey('dram', true);
  assert.match(j1.badge.text, /1.*128.*B.*transaction/);
  assert.equal(j1.badge.cls, 'ok');
  const j2 = journey('dram', false);
  assert.match(j2.badge.text, /32.*128.*B.*transactions/);
  assert.equal(j2.badge.cls, 'bad');
});

test('coalescing: transactions + utilization + fetched bytes', () => {
  const modes = ['consecutive', 'stride2', 'stride4', 'scattered'];
  const expTx = [1, 2, 4, 32];
  const expUtil = [100, 50, 25, 3.125];
  const expUtilDisp = ['100%', '50%', '25%', '3.1%'];
  const expFetched = [128, 256, 512, 4096];
  modes.forEach((m, i) => {
    const model = coalescingModel(m);
    assert.equal(model.tx, expTx[i], `${m} tx`);
    assert.equal(model.utilizationPct, expUtil[i], `${m} util`);
    assert.equal(model.utilizationDisplay, expUtilDisp[i], `${m} utilDisp`);
    assert.equal(model.fetchedBytes, expFetched[i], `${m} fetched`);
  });
});

test('coalescing: content COALESCING[i].transactions === sim tx', () => {
  const simTx = { consecutive: 1, stride2: 2, stride4: 4, scattered: 32 };
  COALESCING.forEach((c) => {
    assert.equal(c.transactions, simTx[c.key], `content vs sim: ${c.key}`);
  });
});

test('traffic: computeTraffic(100,10,g80) numbers', () => {
  const m = computeTraffic(100, 10, 'g80');
  assert.equal(m.naiveText, '2,000,000');
  assert.equal(m.tiledText, '200,000');
  assert.equal(m.reductionText, '10×');
  assert.equal(m.perThreadText, '200 → 20');
  assert.equal(m.cgmaText, '10 flop per load');
  assert.equal(m.sharedBytes, 800);
  assert.equal(m.tooBig, false);
});

test('traffic: CGMA cap sentence in EXTRA.traffic.lead', () => {
  assert.match(EXTRA.traffic.lead, /21\.6 GFLOPS/);
  assert.match(EXTRA.traffic.lead, /367/);
});

test('bank: stride-1 conflict-free, stride-2 two-way', () => {
  const m1 = bankConflictModel(1);
  assert.equal(m1.cycles, 1);
  assert.equal(m1.conflictFree, true);
  const m2 = bankConflictModel(2);
  assert.equal(m2.conflictWay, 2);
  assert.equal(m2.cycles, 2);
  assert.equal(m2.resultText, BANK_CONFLICT.conflictResult);
});

test('bank: journeyLocations parity with LOAD_SCENARIOS', () => {
  const locs = journeyLocations();
  assert.equal(locs.length, 3);
  assert.equal(locs[2].label, 'DRAM — cold miss');
  assert.equal(locs[2].isDefault, true);
});

/* ================================================================== *
 * 2 — memory-model builders
 * ================================================================== */

test('pyramidLayers: 4 floors, labels, chips', () => {
  const layers = pyramidLayers();
  assert.equal(layers.length, 4);
  const labels = EXTRA.hierarchy.pyramidLabels;
  layers.forEach((L, i) => {
    assert.equal(L.name, labels[i].name);
    assert.equal(L.caption, labels[i].caption);
  });
  assert.equal(layers[2].chip, 'l2.slice');
  assert.equal(layers[3].chip, 'hbm.stack');
});

test('levelDetail: reg capC corrected (8,192 + G80 + 16,384 GT200)', () => {
  const d = levelDetail('reg');
  assert.ok(d, 'reg detail exists');
  assert.match(d.capC, /8,192/);
  assert.match(d.capC, /G80/);
  assert.match(d.capC, /16,384 \(64 KB\) on the GT200/);
});

test('levelDetail: texture is modern-era addition', () => {
  const d = levelDetail('texture');
  assert.ok(d);
  assert.match(d.desc, /modern-era addition/);
});

test('latencyBars: monotonic pct, end values', () => {
  const bars = latencyBars();
  assert.equal(bars.length, 4);
  assert.equal(bars[0].cycles, 1);
  assert.equal(bars[3].cycles, 600);
  for (let i = 1; i < bars.length; i++) {
    assert.ok(bars[i].pct >= bars[i - 1].pct, `pct monotonic at ${i}`);
  }
});

test('journeyScenario: dram scattered worst case', () => {
  const s = journeyScenario('dram', false);
  assert.equal(s.totalCycles, 19492);
  assert.equal(s.totalFormatted, '19,492');
  assert.equal(s.estimate, 'estimated: ≈ 19,492 cycles');
  assert.match(s.narration.dramArriveScattered, /19,492/);
});

test('journeyScenario: dram coalesced arrive has 28×', () => {
  const s = journeyScenario('dram', true);
  assert.equal(s.totalCycles, 830);
  assert.match(s.narration.dramArriveCoalesced, /28×/);
});

test('coalescingPattern: scattered has 32 segments, 8 shown', () => {
  const p = coalescingPattern('scattered');
  assert.equal(p.segments.length, 32);
  assert.equal(p.segmentsShown, 8);
  assert.match(p.trailingNote, /32 × 128 B/);
});

test('bankPattern: narration has era note (16 banks + Fermi)', () => {
  const p = bankPattern(2);
  assert.match(p.narration, /16 banks/);
  assert.match(p.narration, /32 banks on Fermi/);
  assert.equal(p.conflictWay, 2);
});

test('trafficPanel: era label is 2006 (not 2008)', () => {
  const p = trafficPanel(100, 10, 'g80');
  assert.match(p.eraLabel, /2006/);
  assert.doesNotMatch(p.eraLabel, /2008/);
  assert.match(trafficEraLabel('g80'), /2006/);
});

test('trafficPanel: verdict is a string', () => {
  const p = trafficPanel(100, 10, 'mid');
  assert.equal(typeof p.verdict, 'string');
  assert.ok(p.verdict.length > 10);
});

test('contentPath + fillTemplate helpers', () => {
  assert.match(contentPath('NOTES.0'), /memory wall/);
  assert.match(contentPath('NOTES.0'), /bring data as close/);
  assert.equal(contentPath('EXTRA.nonexistent'), '');
  assert.equal(contentPath(''), '');
  assert.equal(fillTemplate('{a} {b}', { a: 1, b: 2 }), '1 2');
  assert.equal(fillTemplate('{a} {c}', { a: 'x' }), 'x {c}');
});

/* ================================================================== *
 * 3 — CONTENT-MODULE REGRESSION (the 12 audit corrections)
 * ================================================================== */

test('reg capC: 8,192 attributed to G80, 16,384 to GT200 (not G80)', () => {
  assert.match(LEVELS.reg.capC, /8,192/);
  assert.match(LEVELS.reg.capC, /G80/);
  assert.match(LEVELS.reg.capC, /16,384/);
  // banned: "16,384...G80" within 80 chars (stale attribution)
  assert.doesNotMatch(LEVELS.reg.capC, /16,384[\s\S]{0,80}G80/);
});

test('TRAFFIC_CALC era label: 2006 not 2008', () => {
  assert.match(TRAFFIC_CALC.labels.hardwareOptions.g80, /2006/);
  assert.doesNotMatch(TRAFFIC_CALC.labels.hardwareOptions.g80, /2008/);
});

test('NOTES[5]: G80 compute 1.0–1.1, GT200 compute 1.3', () => {
  assert.match(NOTES[5], /G80 \(compute 1\.0–1\.1\)/);
  assert.match(NOTES[5], /GT200 \(compute 1\.3\)/);
});

test('NOTES[2]: ~600× not ~1000×', () => {
  assert.match(NOTES[2], /~600×/);
  assert.doesNotMatch(NOTES[2], /~1000×/);
});

test('modelNote: ~19,500 not ~19,400', () => {
  assert.match(EXTRA.journey.modelNote, /~19,500/);
  assert.doesNotMatch(EXTRA.journey.modelNote, /~19,400/);
});

test('constant latN: starts with ≈', () => {
  assert.match(LEVELS.constant.latN, /^≈/);
});

test('SCOPE_TABLE local row: cached in L1/L2 on Fermi', () => {
  const localRow = SCOPE_TABLE.find((r) => r.level.includes('Local'));
  assert.ok(localRow, 'local row exists');
  assert.match(localRow.latency, /cached in L1\/L2 on Fermi/);
});

test('BANK_CONFLICT narration: 16 banks + 32 banks on Fermi', () => {
  assert.match(BANK_CONFLICT.conflictNarration, /16 banks/);
  assert.match(BANK_CONFLICT.conflictNarration, /32 banks on Fermi/);
});

test('VMD: multiple of 128, not hoisted', () => {
  assert.match(VMD_CASE_STUDY.body, /multiple of 128 elements/);
  assert.doesNotMatch(VMD_CASE_STUDY.body, /hoisted/);
});

test('coalescing lead: Fermi-class + 128-byte segment', () => {
  assert.match(EXTRA.coalescing.lead, /Fermi-class/);
  assert.match(EXTRA.coalescing.lead, /128-byte segment/);
});

test('NOTES[10]: Automatic array variables', () => {
  assert.match(NOTES[10], /Automatic array variables/);
});

/* ================================================================== *
 * 4 — BANNED-STRING GUARDS ON MY SOURCE FILES
 * ================================================================== */

const srcFiles = [
  join(root, 'memory.html'),
  join(root, 'assets/two-d/memory.css'),
  join(root, 'engine/two-d/memory-model.js'),
  join(root, 'engine/two-d/memory-page.js'),
];

const readAll = () => srcFiles.map((f) => readFileSync(f, 'utf8')).join('\n');

test('banned: no "16,384…G80" attribution', () => {
  assert.doesNotMatch(readAll(), /16,384[\s\S]{0,80}G80/);
});

test('banned: no "G80…2008"', () => {
  assert.doesNotMatch(readAll(), /G80[\s\S]{0,20}2008/);
});

test('banned: no "G80/GT200 (compute 1.0"', () => {
  assert.doesNotMatch(readAll(), /G80\/GT200 \(compute 1\.0/);
});

test('banned: no "~19,400"', () => {
  assert.doesNotMatch(readAll(), /~19,400/);
});

test('banned: no "grows ~1000×"', () => {
  assert.doesNotMatch(readAll(), /grows ~1000×/);
});

test('banned: no "hoisted"', () => {
  assert.doesNotMatch(readAll(), /hoisted/);
});

test('banned: no "960 GB/s"', () => {
  assert.doesNotMatch(readAll(), /960 GB\/s/);
});

test('banned: no "trip time (~20×)"', () => {
  assert.doesNotMatch(readAll(), /trip time \(~20×\)/);
});

test('banned: no register "~20 cycles"', () => {
  assert.doesNotMatch(readAll(), /register latency[^"]{0,20}~20 cycles/);
});

test('banned: no "1024 threads (1st-ed era)"', () => {
  assert.doesNotMatch(readAll(), /1024 threads \(1st-ed era\)/);
});

/* ================================================================== *
 * 5 — STRUCTURAL GUARDS ON memory.html
 * ================================================================== */

const html = readFileSync(join(root, 'memory.html'), 'utf8');

test('memory.html: required section IDs', () => {
  ['hier', 'jrn', 'coal', 'banks', 'traffic', 'scope'].forEach((id) => {
    assert.ok(html.includes(`id="${id}"`), `section #${id} exists`);
  });
});

test('memory.html: at least 6 sections', () => {
  const count = (html.match(/<section\b/g) || []).length;
  assert.ok(count >= 6, `found ${count} sections, need ≥6`);
});

test('memory.html: required data-td components', () => {
  [
    'data-td="chapter-progress"',
    'data-td="memory-pyramid"',
    'data-td="flow-diagram"',
    'data-td="transaction-merge"',
    'data-td="stat-panel"',
    'data-td="prose-fill"',
  ].forEach((s) => {
    assert.ok(html.includes(s), `contains ${s}`);
  });
});

test('memory.html: data-td-page="memory"', () => {
  assert.ok(html.includes('data-td-page="memory"'));
});

test('memory.html: nav.js + memory-page.js scripts', () => {
  assert.ok(html.includes('assets/nav.js'));
  assert.ok(html.includes('engine/two-d/memory-page.js'));
});

test('memory.html: no inline <style> block', () => {
  assert.doesNotMatch(html, /<style[\s>]/);
});

test('memory.html: no hardcoded hero title (JS-injected)', () => {
  // the title comes from EXTRA.hero.title via prose-fill
  assert.doesNotMatch(html, /Memory is the real boss/);
});

test('memory.html: silicon deep-links via hardware.html (not hardcoded prose)', () => {
  // chips are built dynamically by memory-page.js via siliconLink()
  // the href template appears in deeplink.js, not in the page source
  assert.ok(!html.includes('hardware.html#node='));
});
