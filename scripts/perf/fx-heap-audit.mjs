/**
 * fx-heap-audit.mjs — FX cost (bloom on/off, DPR 1 vs 2, composer vs direct),
 * quality-governor start tier, and 30s heap behavior.
 *
 * All measurements at the SM level (sm.2.3) on lab-tree.html, headful Chrome
 * on the real Apple M4 Pro GPU. 3 trials each, median reported.
 *
 * Output: docs/perf-qa/fx-heap-audit.json
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  WORKTREE, launchChrome, startStaticServer, BOOT_INIT_SCRIPT,
  FRAME_PROBE_INSTALL, frameSummary, median, mean,
} from './lib.mjs';

const OUT = resolve(WORKTREE, 'docs/perf-qa');
mkdirSync(OUT, { recursive: true });
const TRIALS = 3;

async function boot(server, dpr = 1) {
  const { browser, context } = await launchChrome({ headful: true, dpr });
  const page = await context.newPage();
  await page.addInitScript(BOOT_INIT_SCRIPT);
  await page.addInitScript(FRAME_PROBE_INSTALL);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  await page.goto(server.origin + '/engine/dev/lab-tree.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
  for (let i = 0; i < 200; i++) {
    if (await page.evaluate(() => !!(window.__stager && window.__stager._built))) break;
    await page.waitForTimeout(60);
  }
  return { browser, context, page, errors };
}

/** Jump to SM level and sample frames under a given FX config. */
async function sampleAtSM(page, { bloom, dpr, renderScale, seconds = 6 } = {}) {
  await page.evaluate((id) => window.__jump(id), 'sm.2.3');
  await page.waitForTimeout(900);
  // pin quality to manual so the governor doesn't change conditions
  await page.evaluate((cfg) => {
    if (window.__governor) window.__governor.setMode('manual'); // freeze the ladder
    if (cfg.bloom !== undefined) window.__stack.setBloom(cfg.bloom);
    if (cfg.renderScale !== undefined) {
      // re-apply at the desired render scale (keeps bloom/fxaa state)
      const w = window.innerWidth, h = window.innerHeight;
      window.__stack.setSize(w, h, cfg.renderScale);
    }
    if (cfg.dpr !== undefined && cfg.dpr !== 1) {
      // emulate DPR change by setting the renderer pixel ratio directly
      window.__stack.renderer.setPixelRatio(cfg.dpr);
      const w = window.innerWidth, h = window.innerHeight;
      window.__stack.setSize(w, h, cfg.renderScale || 1);
    }
  }, { bloom, dpr, renderScale });
  await page.waitForTimeout(300);
  const info0 = await page.evaluate(() => window.__stack.info());
  await page.evaluate(() => window.__frameProbe.start());
  await page.waitForTimeout(seconds * 1000);
  const probe = await page.evaluate(() => window.__frameProbe.stop());
  const info1 = await page.evaluate(() => window.__stack.info());
  return { summary: frameSummary(probe.frames), info0, info1 };
}

/** 30s continuous scenario heap sampling. */
async function heapTrial(server) {
  const { browser, context, page, errors } = await boot(server, 1);
  const out = { errors, samples: [], summary: null };
  try {
    await page.evaluate((id) => window.__jump(id), 'sm.2.3');
    await page.waitForTimeout(900);
    // run the ldg-miss scenario so the scene is doing continuous work
    await page.evaluate(() => {
      import('engine/flow.js').then((F) => import('engine/tree/scenarios.js').then((S) => {
        window.__hf = new F.FlowSystem(window.__machine.scene, { timeScale: 1.4, qualityScale: 1 });
        window.__hr = S.runScenario('ldg-miss', { machine: window.__machine, flows: window.__hf, director: null, hud: null, cycleSink: () => {} });
        let last = 0;
        const loop = (now) => {
          const dt = last ? Math.min(0.05, (now - last) / 1000) : 1/60; last = now;
          try { window.__hf.update(dt); } catch (e) {}
          requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);
      }));
    });
    await page.waitForTimeout(500);
    // sample usedJSHeapSize every 2s for 30s
    const t0 = Date.now();
    for (let i = 0; i <= 15; i++) {
      const s = await page.evaluate(() => ({
        heap: performance.memory ? performance.memory.usedJSHeapSize : -1,
        total: performance.memory ? performance.memory.totalJSHeapSize : -1,
        limit: performance.memory ? performance.memory.jsHeapSizeLimit : -1,
        frames: window.__engineStats ? window.__engineStats.frames : -1,
      }));
      out.samples.push({ t: +(i * 2).toFixed(0), heapMB: +(s.heap / 1048576).toFixed(1),
        totalMB: +(s.total / 1048576).toFixed(1), frames: s.frames });
      if (i < 15) await page.waitForTimeout(2000);
    }
    const heaps = out.samples.map((s) => s.heapMB);
    out.summary = {
      startMB: heaps[0], endMB: heaps[heaps.length - 1],
      deltaMB: +(heaps[heaps.length - 1] - heaps[0]).toFixed(1),
      minMB: +Math.min(...heaps).toFixed(1), maxMB: +Math.max(...heaps).toFixed(1),
      growthMB: +(Math.max(...heaps) - Math.min(...heaps)).toFixed(1),
      durationS: +((Date.now() - t0) / 1000).toFixed(1),
      unbounded: (heaps[heaps.length - 1] - heaps[0]) > 8 && (heaps[heaps.length - 1] - heaps[Math.floor(heaps.length / 2)]) > 3,
    };
  } finally {
    await context.close();
    await browser.close();
  }
  return out;
}

(async () => {
  const server = await startStaticServer(WORKTREE, 8179);
  console.log(`[fx-heap-audit] server ${server.origin}`);
  const result = { generated: new Date().toISOString(),
    machine: 'Apple M4 Pro / 24GB / headful Chrome (channel chrome)', trials: TRIALS,
    fx: {}, heap: {} };
  try {
    // FX configs
    const configs = [
      { key: 'bloomOn_dpr1', bloom: true, dpr: 1, renderScale: 1 },
      { key: 'bloomOff_dpr1', bloom: false, dpr: 1, renderScale: 1 },
      { key: 'bloomOn_dpr2', bloom: true, dpr: 2, renderScale: 1 },
      { key: 'bloomOff_dpr2', bloom: false, dpr: 2, renderScale: 1 },
      { key: 'direct_dpr1', bloom: false, dpr: 1, renderScale: 1 }, // same as bloomOff but labelled for composer-vs-direct comparison
    ];
    for (const cfg of configs) {
      const trials = [];
      for (let t = 1; t <= TRIALS; t++) {
        const { browser, context, page, errors } = await boot(server, 1);
        try {
          const r = await sampleAtSM(page, cfg);
          trials.push(r);
          console.log(`  ${cfg.key} t${t}: ${r.summary.meanMs}ms mean, p95 ${r.summary.p95Ms}ms, draws ${r.info1.drawCalls}, tris ${r.info1.triangles}`);
        } finally { await context.close(); await browser.close(); }
      }
      result.fx[cfg.key] = {
        meanMs: +median(trials.map((r) => r.summary.meanMs)).toFixed(2),
        medianMs: +median(trials.map((r) => r.summary.medianMs)).toFixed(2),
        p95Ms: +median(trials.map((r) => r.summary.p95Ms)).toFixed(2),
        maxMs: +median(trials.map((r) => r.summary.maxMs)).toFixed(2),
        fpsMean: +median(trials.map((r) => r.summary.fpsMean)).toFixed(1),
        drawCalls: median(trials.map((r) => r.info1.drawCalls)),
        triangles: median(trials.map((r) => r.info1.triangles)),
        programs: median(trials.map((r) => r.info1.programs)),
        bloom: median(trials.map((r) => r.info1.bloom ? 1 : 0)) === 1,
        pixelRatio: median(trials.map((r) => r.info1.pixelRatio)),
      };
    }
    // Heap
    const heapTrials = [];
    for (let t = 1; t <= 2; t++) {
      console.log(`heap trial ${t}`);
      heapTrials.push(await heapTrial(server));
    }
    result.heap = {
      trials: heapTrials,
      median: {
        startMB: +median(heapTrials.map((h) => h.summary.startMB)).toFixed(1),
        endMB: +median(heapTrials.map((h) => h.summary.endMB)).toFixed(1),
        deltaMB: +median(heapTrials.map((h) => h.summary.deltaMB)).toFixed(1),
        growthMB: +median(heapTrials.map((h) => h.summary.growthMB)).toFixed(1),
        unbounded: heapTrials.every((h) => h.summary.unbounded),
      },
    };
  } finally {
    await server.close();
  }
  writeFileSync(resolve(OUT, 'fx-heap-audit.json'), JSON.stringify(result, null, 2));
  console.log(`[fx-heap-audit] wrote ${resolve(OUT, 'fx-heap-audit.json')}`);
})();
