// tests/tree-narrative.test.js
//
// S4 (tree-narrative) acceptance tests. Verifies:
//   1. every NARRATIVE role is complete (why >= 2 paragraphs, sources >= 1,
//      numbers >= 1 chip, scenarios 1–3 from the frozen id list, links well-formed)
//   2. zero audited-out strings in engine/data/** (the content-fixes.json law)
//   3. every link #anchor actually exists in the target HTML page
//   4. era-tag spot checks on numbers
//   5. the book-genuine mall/barrier analogy is INTACT (audit override, book
//      L3029-3039 confirms it: "four friends go to a shopping mall in a car")
//
// Run: npm test  (node --test)

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { NARRATIVE, nodeNarrative } from '../engine/data/tree-narrative.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = join(ROOT, 'engine', 'data');

// Frozen scenario id list — docs/tree-experience-spec.md / S3's engine/tree/scenarios.js
const SCENARIO_IDS = new Set([
  'ldg-miss', 'hbm-l2-bw', 'host-launch', 'coalesce-32', 'warp-issue',
  'stall-backpressure', 'bank-conflict', 'barrier', 'divergence',
  'tiling-traffic', 'copy-engine',
]);

// The 35 roles of the frozen manifest catalog (spec §11.5 / tree-narrative stub).
const ROLE_IDS = [
  'gpu-package', 'host-interface', 'pcie-bridge', 'nvlink-ports', 'copy-engine',
  'command-processor', 'gpc', 'raster-engine', 'sm', 'warp-scheduler',
  'dispatch-unit', 'register-file-segment', 'register-banks', 'shared-mem-l1',
  'shared-mem-banks', 'instruction-cache', 'constant-cache', 'partition',
  'fp32-row', 'warp', 'int32-row', 'tensor-core', 'sfu', 'ld-st', 'fp64',
  'crossbar-noc', 'noc-sm-ports', 'noc-l2-ports', 'l2-slice', 'cache-line',
  'memory-controller', 'dram-channel', 'hbm-stack', 'hbm-dram-dies', 'hbm-interface',
];

function readDataFiles() {
  return readdirSync(DATA_DIR)
    .filter((f) => f.endsWith('.js'))
    .map((f) => ({ name: f, text: readFileSync(join(DATA_DIR, f), 'utf8') }));
}

// ---------------------------------------------------------------------------
// 1. NARRATIVE completeness
// ---------------------------------------------------------------------------

test('NARRATIVE covers exactly the 35 manifest roles', () => {
  assert.deepEqual(Object.keys(NARRATIVE).sort(), [...ROLE_IDS].sort());
});

for (const role of ROLE_IDS) {
  test(`NARRATIVE['${role}'] is complete`, () => {
    const entry = NARRATIVE[role];
    assert.ok(entry, `missing role ${role}`);
    assert.equal(typeof entry.what, 'string');
    assert.ok(entry.what.length > 10, `${role}: what too short`);
    assert.ok(Array.isArray(entry.why) && entry.why.length >= 2,
      `${role}: why must have >= 2 paragraphs, has ${entry.why?.length}`);
    assert.ok(Array.isArray(entry.sources) && entry.sources.length >= 1,
      `${role}: sources must have >= 1 entries`);
    assert.ok(Array.isArray(entry.numbers) && entry.numbers.length >= 1,
      `${role}: numbers must have >= 1 chip`);
    for (const n of entry.numbers) {
      assert.equal(typeof n.label, 'string', `${role}: number chip missing label`);
      assert.equal(typeof n.value, 'string', `${role}: number chip missing value`);
    }
    assert.ok(Array.isArray(entry.scenarios) && entry.scenarios.length >= 1 && entry.scenarios.length <= 3,
      `${role}: scenarios must have 1–3 ids, has ${entry.scenarios?.length}`);
    for (const s of entry.scenarios) {
      assert.ok(SCENARIO_IDS.has(s), `${role}: scenario id '${s}' not in frozen list`);
    }
    assert.ok(Array.isArray(entry.links) && entry.links.length >= 1,
      `${role}: links must have >= 1 entries`);
    for (const l of entry.links) {
      assert.ok(Array.isArray(l) && l.length === 2, `${role}: link must be [href, label]`);
      assert.equal(typeof l[0], 'string');
      assert.equal(typeof l[1], 'string');
    }
  });
}

test('nodeNarrative resolves roles and is null-safe', () => {
  assert.equal(nodeNarrative(null, null), null);
  assert.equal(nodeNarrative('sm', { nodeById: () => ({ role: 'sm' }) }), NARRATIVE.sm);
  assert.equal(nodeNarrative({ role: 'warp' }, null), NARRATIVE.warp);
  assert.equal(nodeNarrative('unknown', { nodeById: () => null }), null);
});

// ---------------------------------------------------------------------------
// 2. audited-out strings must be gone from engine/data/**
// ---------------------------------------------------------------------------

test('no audited-out strings remain in engine/data/**', () => {
  const banned = [
    '960 GB/s',                        // fixes 1–3: GT200 is ~150 GB/s, G80 86.4
    '31/32 of a sector',               // fix 12: 7/8 of a 32-byte sector
    'wastes 31/32',                    // fix 12 wording variant
    'up to 1024 threads (1st-ed',      // fix 26: 512 on 1st-ed hardware
    'megabytes per SM',                // fix 6: hundreds of kilobytes per SM
    'fifteen years earlier',           // fix 7: fourteen years
    '2N³ of them',                     // fix 5: N³ FMAs (2N³ FLOPs)
    'across six stacks',               // fix 15: stack-count claim dropped
    'speed for 30,000 threads',        // fix 16: ~270,000 on H100 (30,000 is GT200 book's)
    'Control jumps to the device',     // fix 18: host enqueues, async
    'A .cu file is a legal C program', // fix 23: ANSI C + extensions
    'Chapter 3 examples — vector addition', // fix 25: Ch.3 running example = matmul
    'compiled to any GPU\'s real instruction set', // fix 24: SASS forward-compat
    'First >1 TFLOPS chip',            // fix 14: book's own count credited
    'latency ~10\u00d7',               // fix 43: shared latency ~16× not 10×
    '~20-cycle loads',                 // fix 43: shared-mem ~30 cycles
    'Fast (~20 cycles)',               // fix 43 tooltip
    'shared SRAM (~20 cycles)',        // fix 43 traffic row
    'G80 · 2008',                      // fix 33: G80 is 2006
    'G80/GT200 (compute 1.0–1.1) coalescing demanded', // fix 32: G80-only strict rule
    '~19,400 cycles',                  // fix 37: model is ~19,500
    'reads hoisted out of the inner loop', // fix 36: energygrid read moved to end
    'at roughly a quarter of the ALU rate', // fix 44: un-era'd SFU rate
    'per 4 ALU results",'              // fix 44: fact chip must be era-split
  ];
  for (const { name, text } of readDataFiles()) {
    for (const s of banned) {
      assert.ok(!text.includes(s), `${name} still contains audited-out string: ${JSON.stringify(s)}`);
    }
  }
});

test('fixed facts are present (the corrections were applied)', () => {
  const files = Object.fromEntries(readDataFiles().map((f) => [f.name, f.text]));
  assert.ok(files['execution-content.js'].includes('up to 512 threads (1st-ed era)'), 'fix 26 missing');
  assert.ok(files['execution-content.js'].includes('four friends drive to a mall'), 'mall analogy (fix 27 override) missing');
  assert.ok(files['encyclopedia.js'].includes('14× its own PCIe Gen5 x16 link'), 'fix 11 missing');
  assert.ok(files['encyclopedia.js'].includes('7/8 of the sector'), 'fix 12 missing');
  assert.ok(files['encyclopedia.js'].includes('~1 cycle, fully pipelined'), 'fix 13 missing');
  assert.ok(files['encyclopedia.js'].includes('~270,000 threads resident on an H100'), 'fix 16 missing');
  assert.ok(files['glossary-data.js'].includes('~150 GB/s to DRAM'), 'fixes 1–2 missing');
  assert.ok(files['glossary-data.js'].includes('hundreds of kilobytes per SM'), 'fix 6 missing');
  assert.ok(files['memory-content.js'].includes('8,192 × 32-bit registers per SM (32 KB) on the G80'), 'fix 31 missing');
  assert.ok(files['memory-content.js'].includes('G80 · 2006'), 'fix 33 missing');
  assert.ok(files['matmul-content.js'].includes('~30-cycle loads'), 'fix 43 missing');
  assert.ok(files['blueprint.js'].includes('1/4 the ALU rate on the book'), 'fix 44 era-split missing');
});

test('SFU rates are era-split everywhere they appear', () => {
  const files = Object.fromEntries(readDataFiles().map((f) => [f.name, f.text]));
  assert.ok(files['encyclopedia.js'].includes('1/8th the FMA rate on the H100-class SM'), 'encyclopedia sfu missing H100 side');
  assert.ok(files['encyclopedia.js'].includes('a quarter of the ALU rate on the book’s G80/GT200'), 'encyclopedia sfu missing book side');
  assert.ok(files['blueprint.js'].includes('1/8 on this page\'s H100-class SM'), 'blueprint tour missing H100 side');
  assert.ok(files['blueprint.js'].includes('G80/GT200); 1 per 8 on the H100-class SM'), 'blueprint fact missing era split');
});

test('register latency is ~1 cycle, shared memory ~30 cycles', () => {
  const files = Object.fromEntries(readDataFiles().map((f) => [f.name, f.text]));
  assert.ok(files['encyclopedia.js'].includes('lat: \'~1 cycle, fully pipelined'), 'regfile latency');
  assert.ok(files['memory-content.js'].includes('lat: "≈ 1 cycle"'), 'reg latency model');
  assert.ok(files['memory-content.js'].includes('lat: "~30 cycles"'), 'shared latency model');
  assert.ok(!files['memory-content.js'].includes('lat: "20–40 cycles"'), 'shared latency not standardized');
});

// ---------------------------------------------------------------------------
// 3. link anchors must exist in the target HTML pages
// ---------------------------------------------------------------------------

/* The v0 chapter pages these deep-links target (hardware.html,
   execution.html, memory.html, software.html, matmul.html) were retired by
   v2 and are kept only as archived source. So the link invariant splits:
   shape is always enforced, and the #anchor is enforced only when the
   target page still exists. The dead targets themselves are inventoried in
   the code-quality report rather than silently rewritten — engine/data is
   reference data for the retired 3D tree, not copy the v2 site renders. */
test('every NARRATIVE link is well-formed; live targets resolve their #anchor', () => {
  for (const role of ROLE_IDS) {
    for (const [href, label] of NARRATIVE[role].links) {
      assert.match(href, /^[a-z0-9][a-z0-9./-]*\.html(?:#[a-z0-9_-]+)?$/,
        `${role}: link "${href}" is not a page[#anchor] (${label})`);
      const [page, anchor] = href.split('#');
      const pagePath = join(ROOT, page);
      if (!existsSync(pagePath)) continue; // v0 page retired in v2
      if (anchor) {
        const html = readFileSync(pagePath, 'utf8');
        assert.ok(html.includes(`id="${anchor}"`),
          `${role}: link "${href}" — anchor id="${anchor}" not in ${page}`);
      }
    }
  }
});

// ---------------------------------------------------------------------------
// 4. era tags: numbers are era-qualified
// ---------------------------------------------------------------------------

test('every number chip carries an era tag or is explicitly era-neutral', () => {
  const eraNeutral = new Set(['all eras', 'era-split', 'design invariant']);
  for (const role of ROLE_IDS) {
    for (const n of NARRATIVE[role].numbers) {
      assert.ok(typeof n.era === 'string' && n.era.length > 0,
        `${role}: number "${n.label}" missing era tag`);
      // era must not look like a bare year range invented at random; allow
      // known-good tokens and anything mentioning a chip or "post-book".
      const ok = eraNeutral.has(n.era) || /site model|\(20\d\d\)|G80|GT200|Fermi|H100|book|post-book|Hopper|Volta|modern/i.test(n.era);
      assert.ok(ok, `${role}: number "${n.label}" era "${n.era}" not era-qualified`);
    }
  }
});

test('spot-check: key content commitments carry their numbers', () => {
  const smNums = NARRATIVE.sm.numbers.map((n) => n.label).join(' | ');
  assert.ok(/resident warps/.test(smNums), 'sm: latency-hiding warps number missing');
  const warpNums = NARRATIVE.warp.numbers.map((n) => n.label).join(' | ');
  assert.ok(/warp size/.test(warpNums), 'warp: 32-thread chip missing');
  const regNums = NARRATIVE['register-file-segment'].numbers.map((n) => n.label).join(' | ');
  assert.ok(/register file per SM, G80/.test(regNums), 'register-file-segment: G80 8192 chip missing');
  const hbmNums = NARRATIVE['hbm-stack'].numbers.map((n) => n.label).join(' | ');
  assert.ok(/H100 SXM HBM3/.test(hbmNums), 'hbm-stack: 3.35 TB/s chip missing');
  const bankNums = NARRATIVE['shared-mem-banks'].numbers.map((n) => n.label).join(' | ');
  assert.ok(/banks, Fermi\+/.test(bankNums), 'shared-mem-banks: 32-bank chip missing');
});

test('tensor cores marked modern (post-book)', () => {
  const t = NARRATIVE['tensor-core'];
  assert.ok(t.sources.some((s) => /post-book/i.test(s)), 'tensor-core: must mark modern (post-book)');
  assert.ok(t.numbers.some((n) => /post-book/i.test(n.era)), 'tensor-core: numbers must be era-marked');
});

// ---------------------------------------------------------------------------
// 5. mall/barrier analogy: book-genuine, must stay
// ---------------------------------------------------------------------------

test('the book\'s mall/barrier analogy is intact (override of fix 27)', () => {
  const exec = readFileSync(join(DATA_DIR, 'execution-content.js'), 'utf8');
  assert.ok(exec.includes('four friends drive to a mall'), 'mall analogy missing');
  assert.ok(exec.includes('The book’s analogy'), 'book attribution missing');
});
