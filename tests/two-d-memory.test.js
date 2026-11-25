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
  const expUtil = [100, 50, 25, 12.5];
  const expUtilDisp = ['100%', '50%', '25%', '12.5%'];
  const expFetched = [128, 256, 512, 1024];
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
  assert.equal(m.sharedBytes, 880); // padded tile 2·10·11·4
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

test('journeyScenario: dram coalesced arrive is ~830× a register read', () => {
  const s = journeyScenario('dram', true);
  assert.equal(s.totalCycles, 830);
  assert.match(s.narration.dramArriveCoalesced, /830×/);
  assert.doesNotMatch(s.narration.dramArriveCoalesced, /28×/);
});

test('coalescingPattern: scattered has 32 segments, 8 shown', () => {
  const p = coalescingPattern('scattered');
  assert.equal(p.segments.length, 32);
  assert.equal(p.segmentsShown, 8);
  assert.match(p.trailingNote, /32 × 32 B/); // one 32-B sector per request
  assert.doesNotMatch(p.trailingNote, /32 × 128 B/);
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

/* ================================================================== *
 * 6 — §6.5.1 per-section word ceilings + §6.5.2 concept ownership
 *     (docs/2d-architecture.md §6.5 — binding audit constraint)
 * ================================================================== */

const BUDGETS = {
  'hero-lead': 60, 'section-lead': 50, 'card-body': 40,
  'stat-caption': 15, 'tooltip': 25, 'fold-body': 120,
};
const _strip = (s) => String(s ?? '')
  .replace(/<[^>]+>/g, ' ')        // strip HTML tags
  .replace(/&[a-zA-Z#0-9]+;/g, ' '); // strip entities
const _words = (s) => _strip(s).split(/\s+/).filter(Boolean).length;
const _tips = (s) => {
  const m = String(s ?? '').match(/data-tip="([^"]+)"/g);
  return m ? m.map((x) => x.replace(/^data-tip="|"$/g, '')) : [];
};

// Inventory of every engine/data-sourced prose string memory.html renders,
// tagged by section + role. Built from the static data-td paths in memory.html
// plus the content/sim strings memory-model.js forwards verbatim.
const I = [];
const add = (section, role, id, text) => I.push({ id: section + ':' + id, section, role, text });

// --- hero ---
add('hero', 'hero-lead', 'NOTES.0', NOTES[0]);
add('hero', 'card-body', 'NOTES.1', NOTES[1]);
EXTRA.hero.stats.forEach((s, i) => add('hero', 'stat-caption', 'hero.stats.' + i + '.label', s.label));
_tips(NOTES[0]).forEach((t, i) => add('hero', 'tooltip', 'NOTES.0.tip.' + i, t));

// --- #hier ---
add('hier', 'section-lead', 'hierarchy.lead', EXTRA.hierarchy.lead);
['reg', 'shared', 'l2', 'global', 'constant', 'texture'].forEach((k) => {
  add('hier', 'card-body', 'LEVELS.' + k + '.desc', LEVELS[k].desc);
  add('hier', 'stat-caption', 'LEVELS.' + k + '.capC', LEVELS[k].capC);
  add('hier', 'stat-caption', 'LEVELS.' + k + '.capM', LEVELS[k].capM);
});
EXTRA.hierarchy.pyramidLabels.forEach((p, i) => add('hier', 'stat-caption', 'pyramidLabels.' + i + '.caption', p.caption));
add('hier', 'card-body', 'NOTES.2', NOTES[2]);
add('hier', 'stat-caption', 'NOTES.3', NOTES[3]);
add('hier', 'stat-caption', 'hierarchy.latencyCaption', EXTRA.hierarchy.latencyCaption);
EXTRA.hierarchy.axes.forEach((a, i) => add('hier', 'stat-caption', 'axes.' + i, a));
EXTRA.hierarchy.capacityChipLabels.forEach((c, i) => add('hier', 'stat-caption', 'capacityChipLabels.' + i, c));

// --- #jrn ---
add('jrn', 'section-lead', 'journey.lead', EXTRA.journey.lead);
add('jrn', 'card-body', 'journey.initialNarration', EXTRA.journey.initialNarration);
Object.entries(EXTRA.journey.narrationTemplates).forEach(([k, v]) => add('jrn', 'card-body', 'narrationTemplates.' + k, v));
add('jrn', 'card-body', 'journey.modelNote', EXTRA.journey.modelNote);
EXTRA.journey.nodes.forEach((n, i) => {
  add('jrn', 'stat-caption', 'nodes.' + i + '.title', n.title);
  add('jrn', 'stat-caption', 'nodes.' + i + '.caption', n.caption);
});
EXTRA.journey.locationOptions.forEach((s, i) => add('jrn', 'stat-caption', 'locationOptions.' + i, s));
EXTRA.journey.coalescedLabels.forEach((s, i) => add('jrn', 'stat-caption', 'coalescedLabels.' + i, s));
EXTRA.journey.transactionBadges.forEach((s, i) => add('jrn', 'stat-caption', 'transactionBadges.' + i, s));
add('jrn', 'stat-caption', 'journey.stalledLabel', EXTRA.journey.stalledLabel);
add('jrn', 'stat-caption', 'journey.estimatedTemplate', EXTRA.journey.estimatedTemplate);
EXTRA.journey.runLabels.forEach((s, i) => add('jrn', 'stat-caption', 'runLabels.' + i, s));
add('jrn', 'stat-caption', 'journey.simulatorBadge', EXTRA.journey.simulatorBadge);
add('jrn', 'stat-caption', 'journey.simulatorTitle', EXTRA.journey.simulatorTitle);
add('jrn', 'stat-caption', 'journey.locationLabel', EXTRA.journey.locationLabel);
_tips(EXTRA.journey.lead).forEach((t, i) => add('jrn', 'tooltip', 'journey.lead.tip.' + i, t));

// --- #coal ---
add('coal', 'section-lead', 'coalescing.lead', EXTRA.coalescing.lead);
COALESCING.forEach((c) => add('coal', 'card-body', 'COALESCING.' + c.key + '.narration', c.narration));
EXTRA.coalescing.statLabels.forEach((s, i) => add('coal', 'stat-caption', 'statLabels.' + i, s));
EXTRA.coalescing.legend.forEach((s, i) => add('coal', 'stat-caption', 'legend.' + i, s));
add('coal', 'card-body', 'NOTES.4', NOTES[4]);
add('coal', 'card-body', 'NOTES.5', NOTES[5]);
add('coal', 'card-body', 'stageLabels.scatteredZoom', EXTRA.coalescing.stageLabels.scatteredZoom);
add('coal', 'card-body', 'stageLabels.scatteredRemainder', EXTRA.coalescing.stageLabels.scatteredRemainder);
['scatteredSegment', 'scatteredRequest', 'requestTransactionSingular', 'requestTransactionPlural',
 'untouched', 'fetchedWasted', 'neverFetched', 'fetchedFromDramUnused',
 'requestedTooltip', 'scatteredRequestedTooltip'].forEach((k) =>
  add('coal', k.endsWith('Tooltip') ? 'tooltip' : 'stat-caption', 'stageLabels.' + k, EXTRA.coalescing.stageLabels[k]));
add('coal', 'fold-body', 'VMD_CASE_STUDY.body', VMD_CASE_STUDY.body);
add('coal', 'stat-caption', 'VMD_CASE_STUDY.title', VMD_CASE_STUDY.title);
add('coal', 'stat-caption', 'coalescing.simulatorBadge', EXTRA.coalescing.simulatorBadge);
add('coal', 'stat-caption', 'coalescing.simulatorTitle', EXTRA.coalescing.simulatorTitle);
add('coal', 'stat-caption', 'coalescing.patternLabel', EXTRA.coalescing.patternLabel);

// --- #banks ---
add('banks', 'section-lead', 'sharedMemory.lead', EXTRA.sharedMemory.lead);
add('banks', 'card-body', 'BANK_CONFLICT.conflictNarration', BANK_CONFLICT.conflictNarration);
add('banks', 'card-body', 'BANK_CONFLICT.conflictFreeResult', BANK_CONFLICT.conflictFreeResult);
add('banks', 'card-body', 'BANK_CONFLICT.conflictResult', BANK_CONFLICT.conflictResult);
add('banks', 'card-body', 'BANK_CONFLICT.paddingFix', BANK_CONFLICT.paddingFix);
add('banks', 'stat-caption', 'BANK_CONFLICT.paddingFixTitle', BANK_CONFLICT.paddingFixTitle);
add('banks', 'card-body', 'sharedMemory.chapter6Note', EXTRA.sharedMemory.chapter6Note);
add('banks', 'card-body', 'NOTES.7', NOTES[7]);
EXTRA.sharedMemory.bankButtons.forEach((s, i) => add('banks', 'stat-caption', 'bankButtons.' + i, s));
add('banks', 'stat-caption', 'sharedMemory.codeTitle', EXTRA.sharedMemory.codeTitle);
add('banks', 'stat-caption', 'sharedMemory.simulatorBadge', EXTRA.sharedMemory.simulatorBadge);
add('banks', 'stat-caption', 'sharedMemory.simulatorTitle', EXTRA.sharedMemory.simulatorTitle);
add('banks', 'tooltip', 'sharedMemory.bankTooltip', EXTRA.sharedMemory.bankTooltip);

// --- #traffic ---
add('traffic', 'section-lead', 'traffic.lead', EXTRA.traffic.lead);
TRAFFIC_CALC.verdictTemplates.forEach((v, i) => add('traffic', 'card-body', 'verdictTemplates.' + i, v));
['globalFloatLoadsNaive', 'globalFloatLoadsTiled', 'trafficReduction', 'perThreadReads',
 'cgmaRatio', 'sharedMemoryPerBlock', 'dramTimeNaive', 'dramTimeTiled', 'pureComputeTime',
 'matrixSize', 'tileWidth', 'hardware', 'matmulLink', 'simulatorTitle'].forEach((k) =>
  add('traffic', 'stat-caption', 'labels.' + k, TRAFFIC_CALC.labels[k]));
Object.entries(TRAFFIC_CALC.labels.hardwareOptions).forEach(([k, v]) => add('traffic', 'stat-caption', 'hardwareOptions.' + k, v));
Object.entries(TRAFFIC_CALC.labels.formulas).forEach(([k, v]) => add('traffic', 'stat-caption', 'formulas.' + k, v));
Object.entries(TRAFFIC_CALC.labels.valueTemplates).forEach(([k, v]) => add('traffic', 'stat-caption', 'valueTemplates.' + k, v));
add('traffic', 'card-body', 'labels.logScaleNote', TRAFFIC_CALC.labels.logScaleNote);
add('traffic', 'card-body', 'NOTES.6', NOTES[6]);
add('traffic', 'stat-caption', 'traffic.calculatorBadge', EXTRA.traffic.calculatorBadge);
_tips(EXTRA.traffic.lead).forEach((t, i) => add('traffic', 'tooltip', 'traffic.lead.tip.' + i, t));

// --- #scope ---
add('scope', 'section-lead', 'scopeLifetime.lead', EXTRA.scopeLifetime.lead);
SCOPE_TABLE.forEach((r, i) => {
  add('scope', 'card-body', 'SCOPE_TABLE.' + i + '.latency', r.latency);
  add('scope', 'stat-caption', 'SCOPE_TABLE.' + i + '.scope', r.scope);
  add('scope', 'stat-caption', 'SCOPE_TABLE.' + i + '.lifetime', r.lifetime);
  add('scope', 'stat-caption', 'SCOPE_TABLE.' + i + '.managedBy', r.managedBy);
});
EXTRA.scopeLifetime.tableHeaders.forEach((s, i) => add('scope', 'stat-caption', 'tableHeaders.' + i, s));
add('scope', 'stat-caption', 'scopeLifetime.localMemoryFoldTitle', EXTRA.scopeLifetime.localMemoryFoldTitle);
add('scope', 'card-body', 'NOTES.9', NOTES[9]);
add('scope', 'fold-body', 'NOTES.10', NOTES[10]);

test('§6.5.1: each section (hero, #hier, #jrn, #coal, #banks, #traffic, #scope) has inventoried strings', () => {
  ['hero', 'hier', 'jrn', 'coal', 'banks', 'traffic', 'scope'].forEach((s) =>
    assert.ok(I.some((e) => e.section === s), s + ' has no inventoried prose strings'));
});

test('§6.5.1: rendered engine/data prose respects word budgets (over-budget = documented residual)', () => {
  const over = I.filter((e) => _words(e.text) > BUDGETS[e.role])
    .map((e) => ({ id: e.id, w: _words(e.text), cap: BUDGETS[e.role] }));
  const overIds = over.map((e) => e.id).sort();
  // engine/data is READ-ONLY (spec §10). Strings over budget are documented here as
  // known residuals; trimming them is the data owner's job. A NEW over-budget string
  // (or a residual that got shorter) makes this assert fail — review & update the set.
  //
  // Residuals span every section: the level descriptions (LEVELS.*.desc) and the
  // long float-notes (NOTES.1/2/4/5/6/7/9) are the heaviest; several section leads
  // and the VMD fold body also exceed. None can be trimmed in this stream — the page
  // renders them verbatim from engine/data/memory-content.js.
  const KNOWN_RESIDUALS = [
    'banks:BANK_CONFLICT.conflictNarration',
    'banks:BANK_CONFLICT.conflictResult',
    'banks:BANK_CONFLICT.paddingFix',
    'banks:NOTES.7',
    'banks:sharedMemory.lead',
    'coal:NOTES.4',
    'coal:NOTES.5',
    'coal:VMD_CASE_STUDY.body',
    'coal:coalescing.lead',
    'hero:NOTES.1',
    'hier:LEVELS.constant.desc',
    'hier:LEVELS.global.capM',
    'hier:LEVELS.global.desc',
    'hier:LEVELS.l2.desc',
    'hier:LEVELS.reg.capC',
    'hier:LEVELS.reg.capM',
    'hier:LEVELS.reg.desc',
    'hier:LEVELS.shared.desc',
    'hier:LEVELS.texture.desc',
    'hier:NOTES.2',
    'hier:hierarchy.lead',
    'jrn:journey.lead.tip.0',
    'jrn:journey.modelNote',
    'scope:NOTES.9',
    'traffic:NOTES.6',
    'traffic:traffic.lead',
    'traffic:traffic.lead.tip.0',
  ].sort();
  assert.deepEqual(overIds, KNOWN_RESIDUALS,
    'word-budget residuals differ from the documented set.\n' +
    'over-budget: ' + JSON.stringify(over, null, 0));
});

/* ---- §6.5.2 concept ownership ---- */

test('§6.5.2: memory.html is the canonical home for 2N³→2N³/T + coalescing', () => {
  assert.ok(TRAFFIC_CALC.labels.title.includes('2N³') && TRAFFIC_CALC.labels.title.includes('2N³/T'),
    'traffic section title owns the 2N³→2N³/T derivation');
  assert.ok(EXTRA.coalescing.lead.includes('coalescing hardware'),
    'coalescing section owns the deep coalescing teaching');
});

test('§6.5.2: page forward-points (callback + deep link) to warp + register-file/latency-hiding owners', () => {
  // hero lead (NOTES.0) names warp + latency hiding; page adds one-sentence callbacks.
  assert.ok(html.includes('href="execution.html"'), 'warp → execution.html callback link present');
  assert.ok(html.includes('href="hardware.html"'), 'register file / latency hiding → hardware.html callback link present');
});

test('§6.5.2: page does NOT re-tell host/device/PCIe or grid limits (software-owned)', () => {
  const all = I.map((e) => String(e.text)).join(' ');
  assert.doesNotMatch(all, /PCIe|PCI-Express/i, 'no PCIe restatement (software.html owns)');
  assert.doesNotMatch(all, /grid\s+limit|maximum\s+(number\s+of\s+)?threads\s+per\s+block/i,
    'no grid-limit restatement (software.html owns)');
});

test('§6.5.2: documented engine/data ownership residuals (READ-ONLY data — trims are the data owner\'s job)', () => {
  // NOTES[0] hero lead opens with a latency-hiding sentence (hardware-owned concept)
  // and carries a warp=32 definition tooltip (execution-owned concept). The page
  // renders it verbatim (data is READ-ONLY) and adds forward-pointer callbacks next
  // to it; the data string itself cannot be trimmed in this stream.
  assert.match(NOTES[0], /hides latency/);
  assert.match(NOTES[0], /A warp is the 32 threads/);
  // LEVELS.reg.desc has one register-file context clause (hardware-owned) inside the
  // memory-owned spill story ("memory spills local only" is allowed by §6.5.2).
  assert.match(LEVELS.reg.desc, /register file sits inside each SM/);
});
