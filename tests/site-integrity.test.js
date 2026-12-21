/* ============================================================
   site-integrity.test.js — guards the LIVE v2 site, not the engine.

   The v0 page suites were retired with their pages. This suite is
   the replacement for that coverage: it reads the 14 shipped pages
   and enforces the invariants every page must keep.

     1. every page loads the five shared assets (tokens, base,
        components, diagrams engine, nav, progress);
     2. every local href/src resolves to a file on disk;
     3. every local #anchor resolves to an id on the target page;
     4. no page pulls in the archived engine/ tree (v2 is 2D-only:
        inline SVG + assets/diagrams.js, no three.js, no GSAP).

   It is deliberately structural: copy, layout, and figure markup
   stay owned by the page streams and are free to change.
   ============================================================ */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname, resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

const walkHtml = (dir) =>
  readdirSync(dir)
    .filter((name) => name.endsWith('.html'))
    .map((name) => join(dir, name));

const PAGES = [
  ...walkHtml(ROOT),
  ...walkHtml(join(ROOT, 'acts')),
].map((abs) => relative(ROOT, abs).split(sep).join('/')).sort();

const SOURCE = new Map(PAGES.map((page) => [page, readFileSync(join(ROOT, page), 'utf8')]));

const IDS = new Map();
for (const [page, html] of SOURCE) {
  const ids = new Set();
  for (const match of html.matchAll(/\bid=["']([^"']+)["']/g)) ids.add(match[1]);
  IDS.set(page, ids);
}

const SHARED = [
  'assets/tokens.css',
  'assets/base.css',
  'assets/components.css',
  'assets/diagrams.js',
  'assets/nav.js',
  'assets/progress.js',
];

test('the shipped site is the v2 notebook: home, prologue + 10 acts, lab, atlas, map', () => {
  assert.ok(PAGES.length >= 15, `found only ${PAGES.length} pages: ${PAGES.join(', ')}`);
  for (const page of ['index.html', 'lab.html', 'atlas.html', 'map.html']) {
    assert.ok(PAGES.includes(page), `${page} is missing`);
  }
  for (let act = 0; act <= 10; act++) {
    assert.ok(PAGES.some((page) => page.startsWith(`acts/${String(act).padStart(2, '0')}-`)),
      `act ${act} page is missing`);
  }
});

test('every page loads the shared design system + diagram engine', () => {
  for (const [page, html] of SOURCE) {
    for (const asset of SHARED) {
      assert.ok(html.includes(asset), `${page} does not load ${asset}`);
    }
  }
});

test('every local href/src resolves to a real file', () => {
  const missing = [];
  for (const [page, html] of SOURCE) {
    for (const match of html.matchAll(/(?:href|src)=["']([^"']+)["']/g)) {
      const raw = match[1];
      if (!raw || /^(?:[a-z]+:|#|\/\/)/i.test(raw)) continue; // external, mailto:, data:, bare #
      const pathPart = raw.split('#')[0];
      if (!pathPart) continue;
      const target = pathPart.startsWith('/')
        ? pathPart.slice(1)
        : relative(ROOT, resolve(ROOT, dirname(page), pathPart)).split(sep).join('/');
      const abs = join(ROOT, target);
      if (!existsSync(abs) || !statSync(abs).isFile()) missing.push(`${page} → ${raw}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('every local #anchor resolves to an id on the target page', () => {
  const broken = [];
  for (const [page, html] of SOURCE) {
    for (const match of html.matchAll(/href=["']([^"']*#[^"']+)["']/g)) {
      const raw = match[1];
      if (/^(?:[a-z]+:|\/\/)/i.test(raw)) continue; // external
      const [pathPart, anchor] = raw.split('#');
      if (!anchor || /[=?]/.test(anchor)) continue; // non-id fragments are not anchors
      const target = pathPart
        ? (pathPart.startsWith('/')
          ? pathPart.slice(1)
          : relative(ROOT, resolve(ROOT, dirname(page), pathPart)).split(sep).join('/'))
        : page;
      const ids = IDS.get(target);
      if (!ids) continue; // non-HTML target (e.g. a CSS file)
      if (!ids.has(anchor)) broken.push(`${page} → ${raw}`);
    }
  }
  assert.deepEqual(broken, []);
});

test('no page loads the archived engine/ tree (v2 is 2D-only)', () => {
  for (const [page, html] of SOURCE) {
    assert.ok(!/["'(]\.{0,2}\/?engine\//.test(html), `${page} references engine/`);
    assert.ok(!/<script[^>]+three(?:\.module)?\.min\.js/.test(html), `${page} loads three.js`);
    assert.ok(!/<script[^>]+gsap/.test(html), `${page} loads GSAP`);
  }
});

test('assets/glossary.js covers every atlas #term-* link used across all pages', () => {
  const glossarySrc = readFileSync(join(ROOT, 'assets/glossary.js'), 'utf8');
  const jsonStart = glossarySrc.indexOf('{');
  const jsonEnd = glossarySrc.lastIndexOf('}');
  assert.ok(jsonStart !== -1 && jsonEnd > jsonStart, 'assets/glossary.js must define GPUGlossary object');
  const dict = JSON.parse(glossarySrc.slice(jsonStart, jsonEnd + 1));
  const missing = [];
  for (const [page, html] of SOURCE) {
    for (const match of html.matchAll(/atlas\.html#(term-[a-z0-9-]+)/g)) {
      if (!dict[match[1]]) missing.push(`${page} → ${match[1]}`);
    }
  }
  assert.deepEqual(missing, []);
});

test('lab.html wires all six cumulative .ipynb notebooks and each parses as valid nbformat 4', () => {
  const labHtml = SOURCE.get('lab.html');
  const expected = [
    'notebooks/n1-first-light.ipynb',
    'notebooks/n2-coordinates.ipynb',
    'notebooks/n3-tiled-matmul.ipynb',
    'notebooks/n4-divergence-coalescing.ipynb',
    'notebooks/n5-occupancy-precision.ipynb',
    'notebooks/n6-capstone-dcs.ipynb',
  ];
  for (const relPath of expected) {
    assert.ok(labHtml.includes(relPath), `lab.html does not link ${relPath}`);
    const nb = JSON.parse(readFileSync(join(ROOT, relPath), 'utf8'));
    assert.equal(nb.nbformat, 4, `${relPath} must be nbformat 4`);
    assert.equal(nb.metadata?.accelerator, 'GPU', `${relPath} must request Colab GPU accelerator`);
    assert.ok(Array.isArray(nb.cells) && nb.cells.length >= 4, `${relPath} must contain guided cells`);
  }
});
