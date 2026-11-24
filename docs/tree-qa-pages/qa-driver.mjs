#!/usr/bin/env node
/**
 * qa-driver.mjs — S5-owned Playwright QA driver for the tree redesign pages.
 * Uses the shared playwright-core install from /Users/arshith.balaraju/gpu-exp-verify.
 * Captures screenshots + a JSON evidence summary under docs/tree-qa-pages/.
 *
 *   node docs/tree-qa-pages/qa-driver.mjs [--base http://localhost:8135] [--headful]
 */
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire('/Users/arshith.balaraju/Desktop/gpu-exp-verify/');
const { chromium } = require('playwright-core');

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(__dirname);
mkdirSync(OUT, { recursive: true });

const BASE = process.argv.includes('--base') ? process.argv[process.argv.indexOf('--base') + 1] : 'http://localhost:8135';
const HEADFUL = process.argv.includes('--headful');
const shot = (name) => resolve(OUT, name);

const summary = { base: BASE, headful: HEADFUL, tasks: [] };

async function newPage(browser, opts = {}) {
  const page = await browser.newPage({
    viewport: opts.viewport || { width: 1440, height: 900 },
    deviceScaleFactor: opts.deviceScaleFactor || 1,
  });
  if (opts.reducedMotion) await page.emulateMedia({ reducedMotion: 'reduce' });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); });
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  if (opts.abortModule) {
    await page.route('**/engine/pages/tree-experience.js', (r) => r.abort());
  }
  if (opts.killWebGL) {
    await page.addInitScript(() => {
      HTMLCanvasElement.prototype.getContext = function () { return null; };
    });
  }
  return { page, errors };
}

async function settle(page, ms = 3500) { await page.waitForTimeout(ms); }

async function stat(page, extra = {}) {
  return page.evaluate((x) => {
    const t = window.__tree || window.__hardwareTree;
    const tx = t && t.tx ? t.tx : t;
    return {
      ready: !!(window.__treeReady || window.__hardwareTreeReady),
      focus: tx && tx.nav ? (tx.nav.getFocus ? tx.nav.getFocus().id : null) : null,
      fps: tx && typeof tx.fps === 'number' ? Math.round(tx.fps) : null,
      drawCalls: tx && typeof tx.drawCalls === 'number' ? tx.drawCalls : null,
      inView: tx && typeof tx.inView === 'boolean' ? tx.inView : null,
      reducedMotion: tx ? tx.reducedMotion : null,
      frames: tx && tx.stats ? tx.stats.frames : null,
      activeScenario: tx ? tx.activeScenario : null,
      narrativeMissing: tx && tx.narrativeMissing ? tx.narrativeMissing : [],
      ...x,
    };
  }, extra);
}

async function narrativeFor(page, id) {
  return page.evaluate(async (nodeId) => {
    const t = (window.__tree && window.__tree.tx) || (window.__hardwareTree && window.__hardwareTree.tx);
    if (!t || !t.focusNode) return { id: nodeId, ok: false, reason: 'no tree' };
    t.focusNode(nodeId);
    await new Promise((r) => setTimeout(r, 2400));
    const name = (document.querySelector('.tree-detail-name') || {}).textContent || '';
    const crumbs = [...document.querySelectorAll('.gpu-nav-crumb *')].filter((e) => e.children.length === 0).map((e) => e.textContent.trim()).filter(Boolean);
    const leafCrumb = crumbs[crumbs.length - 1] || '';
    const what = (document.querySelector('.tree-detail-what') || {}).textContent || '';
    const why = (document.querySelector('.tree-detail-why') || {}).textContent || '';
    const pending = !!document.querySelector('.tree-detail-pending');
    const consistent = nodeId.endsWith('.part.1')
      ? name.trim().startsWith('SMSP') && leafCrumb.startsWith('SMSP')
      : nodeId.includes('.part.')
        ? name.trim().split(' · ')[0] === leafCrumb.split(' · ')[0]
        : true;
    return { id: nodeId, name: name.trim(), focus: t.nav.getFocus().id, leafCrumb, what: what.trim().slice(0, 120), why: why.trim().slice(0, 160), pending, ok: name.length > 0 && !pending && t.nav.getFocus().id === nodeId && consistent };
  }, id);
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: !HEADFUL });

  // 1. Index hero + entered root + representative narratives
  {
    const { page, errors } = await newPage(browser);
    await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
    await settle(page, 3500);
    await page.screenshot({ path: shot('ix-01-hero.png') });
    await page.click('#ixEnter');
    await settle(page, 3000);
    await page.screenshot({ path: shot('ix-02-entered-root.png') });
    const reps = ['gpu', 'gpc.2', 'sm.2.3', 'sm.2.3.part.1', 'sm.2.3.part.1.fp32', 'sm.2.3.sched.0', 'sm.2.3.part.1.ldst'];
    const narr = [];
    for (const id of reps) {
      const n = await narrativeFor(page, id);
      narr.push(n);
      if (id === 'gpc.2') await page.screenshot({ path: shot('ix-03-gpc.png') });
      if (id === 'sm.2.3') await page.screenshot({ path: shot('ix-04-sm.png') });
      if (id === 'sm.2.3.part.1') await page.screenshot({ path: shot('ix-03b-partition.png') });
      if (id === 'sm.2.3.part.1.fp32') await page.screenshot({ path: shot('ix-03c-fp32.png') });
    }
    const st = await stat(page);
    summary.tasks.push({ name: 'index-root-narrative', screenshot: 'ix-02-entered-root.png', errors, stats: st, narrative: narr });
    await page.close();
  }

  // 2. LDG-miss scenario on real traces
  {
    const { page, errors } = await newPage(browser);
    await page.goto(`${BASE}/index.html#node=sm.2.3`, { waitUntil: 'load' });
    await settle(page, 4000);
    await page.evaluate(() => window.__tree && window.__tree.runScenario('ldg-miss'));
    await settle(page, 2400);
    await page.screenshot({ path: shot('ix-05-ldg-miss.png') });
    const st = await stat(page, { scenario: 'ldg-miss' });
    summary.tasks.push({ name: 'ldg-miss-scenario', screenshot: 'ix-05-ldg-miss.png', errors, stats: st });
    await page.close();
  }

  // 3. Keyboard sibling orbit
  {
    const { page, errors } = await newPage(browser);
    await page.goto(`${BASE}/index.html#node=sm.2.3`, { waitUntil: 'load' });
    await settle(page, 4000);
    const before = await stat(page);
    await page.keyboard.press('ArrowRight');
    await settle(page, 1500);
    await page.screenshot({ path: shot('ix-06-keyboard-sibling.png') });
    const after = await stat(page);
    summary.tasks.push({ name: 'keyboard-sibling', screenshot: 'ix-06-keyboard-sibling.png', errors, before, after });
    await page.close();
  }

  // 4. Hardware deep link + 2D sync
  {
    const { page, errors } = await newPage(browser);
    await page.goto(`${BASE}/hardware.html#node=sm.2.3`, { waitUntil: 'load' });
    await settle(page, 4500);
    await page.screenshot({ path: shot('hw-01-deeplink-sm.png') });
    const st = await page.evaluate(() => ({
      ready: !!window.__hardwareTreeReady,
      focus: window.__hardwareTree && window.__hardwareTree.tx ? window.__hardwareTree.tx.nav.getFocus().id : null,
      drawCalls: window.__hardwareTree ? window.__hardwareTree.drawCalls : null,
      legacySm: typeof window.curSm !== 'undefined' ? window.curSm : null,
      hash: location.hash,
    }));
    summary.tasks.push({ name: 'hardware-deeplink', screenshot: 'hw-01-deeplink-sm.png', errors, stats: st });
    await page.close();
  }

  // 5. Mobile layout
  {
    const { page, errors } = await newPage(browser, { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
    await settle(page, 3000);
    await page.click('#ixEnter');
    await settle(page, 2500);
    await page.screenshot({ path: shot('ix-07-mobile.png') });
    const st = await stat(page);
    summary.tasks.push({ name: 'mobile-layout', screenshot: 'ix-07-mobile.png', errors, stats: st });
    await page.close();
  }

  // 6. Reduced motion
  {
    const { page, errors } = await newPage(browser, { reducedMotion: true });
    await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
    await settle(page, 3000);
    await page.click('#ixEnter');
    await settle(page, 2500);
    await page.screenshot({ path: shot('ix-08-reduced-motion.png') });
    const st = await stat(page, { reducedMotion: true });
    summary.tasks.push({ name: 'reduced-motion', screenshot: 'ix-08-reduced-motion.png', errors, stats: st });
    await page.close();
  }

  // 7. WebGL fallback
  {
    const { page, errors } = await newPage(browser, { killWebGL: true });
    await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
    await settle(page, 3500);
    await page.screenshot({ path: shot('ix-09-webgl-fallback.png') });
    const st = await page.evaluate(() => ({
      ready: !!window.__treeReady,
      skeletonVisible: !!document.querySelector('#skeleton'),
      fallbackText: (document.querySelector('[role="note"]') || {}).textContent || '',
    }));
    summary.tasks.push({ name: 'webgl-fallback', screenshot: 'ix-09-webgl-fallback.png', errors, stats: st });
    await page.close();
  }

  // 8. Dynamic module fetch fallback
  {
    const { page, errors } = await newPage(browser, { abortModule: true });
    await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
    await settle(page, 11500);
    await page.screenshot({ path: shot('ix-10-module-fallback.png') });
    const st = await page.evaluate(() => ({
      ready: !!window.__treeReady,
      skeletonVisible: !!document.querySelector('#skeleton'),
      bodyClass: document.body.className,
      fallbackText: (document.getElementById('ixImportFallback') || {}).textContent || '',
    }));
    summary.tasks.push({ name: 'module-fetch-fallback', screenshot: 'ix-10-module-fallback.png', errors, stats: st });
    await page.close();
  }

  // 9. Offscreen gating
  {
    const { page, errors } = await newPage(browser);
    await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
    await settle(page, 3000);
    await page.click('#ixEnter');
    await settle(page, 2000);
    const on = await stat(page);
    await page.evaluate(() => document.querySelector('.hero')?.scrollIntoView());
    await settle(page, 1200);
    const off = await stat(page);
    await settle(page, 1400);
    const frozen = await stat(page);
    summary.tasks.push({ name: 'offscreen-gating', errors, onScreen: on, offScreen: off, laterOffScreen: frozen });
    await page.close();
  }

  // 10. Hidden-tab rendering stops as well as offscreen rendering.
  {
    const { page, errors } = await newPage(browser);
    await page.goto(`${BASE}/index.html#node=sm.2.3`, { waitUntil: 'load' });
    await settle(page, 4000);
    const before = await stat(page);
    const cover = await browser.newPage();
    await cover.goto('about:blank');
    await cover.bringToFront();
    await settle(cover, 1200);
    const after = await page.evaluate(() => ({
      hidden: document.hidden,
      frames: window.__tree?.tx?.stats?.frames,
      inView: window.__tree?.tx?.inView,
    }));
    await cover.close();
    await page.bringToFront();
    summary.tasks.push({ name: 'hidden-tab-gating', errors, before, after });
    await page.close();
  }

  // 11. Engine-demo selftest JSON
  {
    const { page, errors } = await newPage(browser);
    const selftestResult = [];
    page.on('console', (m) => { if (m.text().includes('SELFTEST')) selftestResult.push(m.text().slice(0, 300)); });
    await page.goto(`${BASE}/engine-demo.html?selftest=1`, { waitUntil: 'load' });
    await settle(page, 6000);
    await page.screenshot({ path: shot('ed-01-selftest.png') });
    summary.tasks.push({ name: 'engine-demo-selftest', screenshot: 'ed-01-selftest.png', errors, selftest: selftestResult });
    await page.close();
  }

  // 12. Ordinary boot preserves the entire corrected 2D curriculum.
  {
    const { page, errors } = await newPage(browser);
    await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
    await settle(page, 2500);
    await page.locator('h2', { hasText: 'From a line of CUDA to the runner' }).scrollIntoViewIfNeeded();
    await settle(page, 500);
    await page.screenshot({ path: shot('ix-12-curriculum.png') });
    const curriculum = await page.evaluate(() => [...document.querySelectorAll('.jnode')].map((a) => ({ text: a.innerText.replace(/\s+/g, ' ').trim(), href: a.getAttribute('href') })));
    const checks = await Promise.all(curriculum.map((item) => page.request.get(`${BASE}/${item.href}`).then((r) => ({ href: item.href, status: r.status() }))));
    const offscreen = await stat(page);
    summary.tasks.push({ name: 'curriculum-preserved', screenshot: 'ix-12-curriculum.png', errors, curriculum, linkChecks: checks, offscreen });
    await page.close();
  }

  // 13. Hardware WebGL failure keeps the complete 2D reference and deep links.
  {
    const { page, errors } = await newPage(browser, { killWebGL: true });
    await page.goto(`${BASE}/hardware.html#node=sm.2.3`, { waitUntil: 'load' });
    await settle(page, 1200);
    await page.evaluate(() => document.getElementById('die')?.scrollIntoView());
    await settle(page, 400);
    await page.screenshot({ path: shot('hw-03-webgl-fallback.png') });
    const state = await page.evaluate(() => ({
      ready: !!window.__hardwareTreeReady,
      fallback: document.querySelector('.hw-tree-intro .lead')?.innerText.includes('3D could not start'),
      dieSvg: !!document.getElementById('die-svg'),
      smButtons: document.querySelectorAll('#die-svg .comp[data-id="sm"]').length,
      tracer: !!document.getElementById('instr'),
      evolution: !!document.getElementById('evolution'),
    }));
    summary.tasks.push({ name: 'hardware-webgl-fallback', screenshot: 'hw-03-webgl-fallback.png', errors, state });
    await page.close();
  }

  await browser.close();

  // 11. Headful performance (optional, separate browser)
  if (HEADFUL) {
    const hb = await chromium.launch({ channel: 'chrome', headless: false });
    const { page, errors } = await newPage(hb);
    await page.goto(`${BASE}/index.html#node=sm.2.3`, { waitUntil: 'load' });
    await settle(page, 5000);
    const perf = await stat(page);
    await page.screenshot({ path: shot('ix-11-headful-perf.png') });
    summary.tasks.push({ name: 'headful-perf', screenshot: 'ix-11-headful-perf.png', errors, stats: perf });
    await page.close();
    await hb.close();
  }

  writeFileSync(resolve(OUT, 'qa-summary.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ ok: true, tasks: summary.tasks.length, out: OUT }, null, 2));
})().catch((e) => {
  summary.fatal = String(e).slice(0, 500);
  writeFileSync(resolve(OUT, 'qa-summary.json'), JSON.stringify(summary, null, 2));
  console.error('QA DRIVER FATAL', e);
  process.exit(1);
});
