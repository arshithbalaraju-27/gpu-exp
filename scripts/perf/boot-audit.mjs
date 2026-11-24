/**
 * boot-audit.mjs — cold-load / boot timing for the GPU Explorer.
 *
 * Measures (3 trials, fresh-browser-per-trial = cold HTTP cache, headful Chrome
 * on the real Apple M4 Pro GPU):
 *   - module-graph fetch: count, total transfer bytes, biggest assets, per-module
 *     duration (ResourceTiming), TTFB of three.module.min.js
 *   - boot main-thread block: longtask entries (PerformanceObserver) + independent
 *     busy-gap detector (setInterval) — two methods cross-validated
 *   - boot→first-paint→first-frame→first-interactive-frame timeline
 *   - (lab-tree only) CDP CPU profiler self-time attribution of the boot block
 *   - (lab-tree only) renderer.info.memory + scene-graph geometry/material sharing
 *
 * Output: docs/perf-qa/boot-audit.json + docs/perf-qa/boot-trace-<page>-t1.json
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  WORKTREE, launchChrome, startStaticServer, BOOT_INIT_SCRIPT,
  SHARING_STATS_EVAL, median, mean,
} from './lib.mjs';

const OUT = resolve(WORKTREE, 'docs/perf-qa');
mkdirSync(OUT, { recursive: true });
const PAGES = [
  { key: 'lab-tree', path: '/engine/dev/lab-tree.html', hasStager: true },
  { key: 'engine-demo', path: '/engine-demo.html', hasStager: false },
];
const TRIALS = 3;

/** Wait until the page signals boot done (stager built) or first frame. */
async function waitBooted(page, hasStager, timeout = 12000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const done = await page.evaluate((hs) => {
      const P = window.__perf;
      if (!P) return false;
      if (hs) return !!P.marks.bootDone;
      return !!(window.__engineStats && window.__engineStats.frames >= 1);
    }, hasStager);
    if (done) return true;
    await page.waitForTimeout(60);
  }
  return false;
}

/** Parse a CDP CPU profile into per-function self-time (µs). */
function parseProfile(profile) {
  const self = new Map(); // nodeId -> selfTime(µs)
  let total = 0;
  for (let i = 0; i < profile.samples.length; i++) {
    const id = profile.samples[i];
    const dt = profile.timeDeltas[i] || 0;
    self.set(id, (self.get(id) || 0) + dt);
    total += dt;
  }
  const byFn = new Map(); // "fn @ file:line" -> µs
  for (const node of profile.nodes) {
    const t = self.get(node.id) || 0;
    if (!t) continue;
    const cf = node.callFrame;
    const fn = cf.functionName || '(anonymous)';
    let file = cf.url || '';
    try { file = file.split('/').pop(); } catch (_) {}
    const key = `${fn} @ ${file}:${cf.lineNumber + 1}`;
    byFn.set(key, (byFn.get(key) || 0) + t);
  }
  const ranked = [...byFn.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25)
    .map(([k, v]) => ({ fn: k, selfMs: +(v / 1000).toFixed(2), pct: +(100 * v / total).toFixed(1) }));
  return { totalMs: +(total / 1000).toFixed(1), ranked };
}

async function runTrial(server, pageKey, pagePath, hasStager, trial, doProfile) {
  const { browser, context } = await launchChrome({ headful: true, dpr: 1 });
  const page = await context.newPage();
  await page.addInitScript(BOOT_INIT_SCRIPT);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console:' + m.text().slice(0, 200)); });

  let profile = null;
  if (doProfile) {
    const client = await context.newCDPSession(page);
    await client.send('Profiler.enable');
    await client.send('Profiler.setSamplingInterval', { interval: 100 }); // 100µs
    await client.send('Profiler.start');
    const url = server.origin + pagePath;
    const navStart = Date.now();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await waitBooted(page, hasStager);
    await page.waitForTimeout(1200); // capture first frames too
    const prof = await client.send('Profiler.stop');
    profile = parseProfile(prof.profile);
  } else {
    await page.goto(server.origin + pagePath, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await waitBooted(page, hasStager);
    await page.waitForTimeout(1200);
  }

  const data = await page.evaluate(() => {
    const P = window.__perf || {};
    const res = performance.getEntriesByType('resource').map((e) => ({
      name: e.name.split('/').slice(-2).join('/'), type: e.initiatorType,
      dur: +e.duration.toFixed(1), ttfb: +(e.responseStart - e.startTime).toFixed(1),
      xfer: e.transferSize || 0, dec: e.encodedBodySize || 0,
    }));
    const nav = performance.getEntriesByType('navigation')[0] || {};
    return {
      marks: P.marks || {},
      longTasks: (P.longTasks || []).map((t) => ({ start: +t.start.toFixed(1), dur: +t.dur.toFixed(1) })),
      busyGaps: (P.busyGaps || []).map((g) => ({ start: +g.gapStart.toFixed(1), end: +g.gapEnd.toFixed(1), ms: +g.ms.toFixed(1) })),
      paints: P.paints || {}, lcp: P.lcp,
      nav: { ttfbMs: +(nav.responseStart - nav.startTime).toFixed(1), domContentLoadedMs: +nav.domContentLoadedEventEnd.toFixed(1),
        loadEventMs: +nav.loadEventEnd.toFixed(1), transferBytes: nav.transferSize || 0 },
      resourceCount: res.length, resourceBytes: res.reduce((s, r) => s + r.xfer, 0),
      resources: res.sort((a, b) => b.xfer - a.xfer).slice(0, 12),
      moduleCount: res.filter((r) => r.type === 'script' || r.name.endsWith('.mjs') || r.name.endsWith('.js')).length,
      engineStats: window.__engineStats ? { frames: window.__engineStats.frames, drawCalls: window.__engineStats.drawCalls } : null,
    };
  });

  let sharing = null;
  if (hasStager) sharing = await page.evaluate(SHARING_STATS_EVAL);

  await context.close();
  await browser.close();

  // Derive the boot block: largest longtask whose start is before bootDone.
  const bootDoneAt = data.marks.bootDone || data.marks.firstFrame || 0;
  const bootTasks = data.longTasks.filter((t) => t.start < bootDoneAt + 50);
  const bootBlock = bootTasks.length ? bootTasks.reduce((a, b) => a.dur > b.dur ? a : b) : null;
  const bootBlockMs = bootBlock ? +bootBlock.dur.toFixed(1) : 0;
  const bootBusyGaps = data.busyGaps.filter((g) => g.start < bootDoneAt + 50);
  const bootBusyMs = bootBusyGaps.length ? +Math.max(...bootBusyGaps.map((g) => g.ms)).toFixed(1) : 0;
  // Cross-validation: do the two independent methods agree on a stall near boot?
  const crossOk = !!bootBlock && bootBusyMs > 20 && Math.abs(bootBlockMs - bootBusyMs) < Math.max(bootBlockMs, bootBusyMs) * 0.6;

  return {
    page: pageKey, trial, hasStager, errors,
    ttfbDocMs: data.nav.ttfbMs,
    moduleCount: data.moduleCount, resourceCount: data.resourceCount, resourceBytes: data.resourceBytes,
    biggestAssets: data.resources.slice(0, 6),
    threeTtfbMs: (() => { const t = data.resources.find((r) => r.name.includes('three.module.min')); return t ? t.ttfb : null; })(),
    threeDurMs: (() => { const t = data.resources.find((r) => r.name.includes('three.module.min')); return t ? t.dur : null; })(),
    paints: data.paints, lcp: data.lcp ? +data.lcp.toFixed(1) : null,
    marks: data.marks,
    firstRafMs: data.marks.firstRaf != null ? +data.marks.firstRaf.toFixed(1) : null,
    bootDoneMs: data.marks.bootDone != null ? +data.marks.bootDone.toFixed(1) : null,
    firstFrameMs: data.marks.firstFrame != null ? +data.marks.firstFrame.toFixed(1) : null,
    firstInteractiveFrameMs: data.marks.firstInteractiveFrame != null ? +data.marks.firstInteractiveFrame.toFixed(1) : null,
    bootBlockMs, bootBusyMs, crossValidated: crossOk,
    bootLongTasks: bootTasks.map((t) => ({ start: +t.start.toFixed(1), dur: +t.dur.toFixed(1) })),
    engineStats: data.engineStats,
    sharing, profile,
  };
}

(async () => {
  const server = await startStaticServer(WORKTREE, 8179);
  console.log(`[boot-audit] server ${server.origin}`);
  const results = { generated: new Date().toISOString(), machine: 'Apple M4 Pro / 24GB / headful Chrome (channel chrome) / DPR 1', trials: TRIALS, pages: {} };
  try {
    for (const pg of PAGES) {
      const trials = [];
      for (let t = 1; t <= TRIALS; t++) {
        const r = await runTrial(server, pg.key, pg.path, pg.hasStager, t, pg.hasStager && t === 1);
        console.log(`  ${pg.key} t${t}: bootBlock=${r.bootBlockMs}ms busyGap=${r.bootBusyMs}ms crossOk=${r.crossValidated} modules=${r.moduleCount} resBytes=${r.resourceBytes} bootDone=${r.bootDoneMs} firstFrame=${r.firstFrameMs}`);
        trials.push(r);
        if (r.profile) writeFileSync(resolve(OUT, `boot-profile-${pg.key}-t${t}.json`), JSON.stringify(r.profile, null, 2));
      }
      // median summaries across trials (skip the profiled trial's profiler-only artifacts where relevant)
      const medBootBlock = median(trials.map((r) => r.bootBlockMs || 0));
      const medBootBusy = median(trials.map((r) => r.bootBusyMs || 0));
      const medModules = median(trials.map((r) => r.moduleCount));
      const medResBytes = median(trials.map((r) => r.resourceBytes));
      const medBootDone = median(trials.map((r) => r.bootDoneMs || r.firstFrameMs || 0));
      const medFirstFrame = median(trials.map((r) => r.firstFrameMs || 0));
      const medThreeTtfb = median(trials.filter((r) => r.threeTtfbMs != null).map((r) => r.threeTtfbMs));
      results.pages[pg.key] = {
        trials,
        median: {
          bootBlockMs: +medBootBlock.toFixed(1), bootBusyGapMs: +medBootBusy.toFixed(1),
          moduleCount: medModules, resourceBytes: medResBytes,
          bootDoneMs: +medBootDone.toFixed(1), firstFrameMs: +medFirstFrame.toFixed(1),
          threeTtfbMs: medThreeTtfb ? +medThreeTtfb.toFixed(1) : null,
          fcpMs: trials[0].paints['first-contentful-paint'] ? +trials[0].paints['first-contentful-paint'].toFixed(1) : null,
        },
        sharing: trials[0].sharing,
        profile: trials[0].profile,
      };
    }
  } finally {
    await server.close();
  }
  writeFileSync(resolve(OUT, 'boot-audit.json'), JSON.stringify(results, null, 2));
  console.log(`[boot-audit] wrote ${resolve(OUT, 'boot-audit.json')}`);
})();
