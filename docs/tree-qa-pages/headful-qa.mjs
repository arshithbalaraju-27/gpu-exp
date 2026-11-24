#!/usr/bin/env node
/**
 * headful-qa.mjs — evidence that needs real browser tab visibility / rAF pacing.
 * Usage: GPU_EXP_ALLOW_HEADFUL=1 node docs/tree-qa-pages/headful-qa.mjs
 * Requires the site on localhost:8135; writes headful-qa.json next to this file.
 */
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire('/Users/arshith.balaraju/Desktop/gpu-exp-verify/');
const { chromium } = require('playwright-core');
const BASE = process.argv.includes('--base')
  ? process.argv[process.argv.indexOf('--base') + 1]
  : 'http://localhost:8135';
const output = resolve(dirname(fileURLToPath(import.meta.url)), 'headful-qa.json');
const browser = await chromium.launch({ channel: 'chrome', headless: false });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push(String(error)));
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text());
});

async function sample() {
  return page.evaluate(() => ({
    documentHidden: document.hidden,
    frames: window.__tree.tx.stats.frames,
    inView: window.__tree.tx.inView,
    reportedFps: Math.round(window.__tree.fps),
    drawCalls: window.__tree.drawCalls,
    focus: window.__tree.tx.nav.getFocus().id,
  }));
}

try {
  await page.goto(`${BASE}/index.html#node=sm.2.3`, { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__treeReady);
  await page.waitForTimeout(5000);
  const visible = await sample();

  const other = await context.newPage();
  await other.goto('about:blank');
  await other.bringToFront();
  const afterSwitch = await sample();
  await page.waitForFunction(() => document.hidden, null, { polling: 100, timeout: 5000 });
  await page.waitForTimeout(700);
  const hiddenBefore = await sample();
  await page.waitForTimeout(1800);
  const hiddenAfter = await sample();
  const hiddenFrameDelta = hiddenAfter.frames - hiddenBefore.frames;

  await page.bringToFront();
  await page.waitForTimeout(700);
  const resumedBefore = await sample();
  await page.waitForTimeout(1200);
  const resumedAfter = await sample();
  const raf = await page.evaluate(() => new Promise((done) => {
    let start = null;
    let count = 0;
    function frame(now) {
      if (start === null) start = now;
      count++;
      if (now - start < 2500) requestAnimationFrame(frame);
      else done({ frames: count, milliseconds: Math.round(now - start), fps: Math.round(1000 * (count - 1) / (now - start)) });
    }
    requestAnimationFrame(frame);
  }));

  const result = {
    browser: 'Google Chrome, headful, two tabs in one context/window',
    base: BASE,
    visible,
    afterSwitch,
    hiddenBefore,
    hiddenAfter,
    hiddenFrameDelta,
    hiddenPass: hiddenBefore.documentHidden && hiddenAfter.documentHidden && hiddenFrameDelta === 0,
    resumedBefore,
    resumedAfter,
    resumeFrameDelta: resumedAfter.frames - resumedBefore.frames,
    resumePass: !resumedAfter.documentHidden && resumedAfter.inView && resumedAfter.frames > resumedBefore.frames,
    raf: { ...raf, drawCalls: resumedAfter.drawCalls },
    errors,
  };
  writeFileSync(output, JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
  if (!result.hiddenPass || !result.resumePass || errors.length || raf.fps < 55 || raf.drawCalls >= 300) {
    process.exitCode = 1;
  }
} finally {
  await browser.close();
}
