/**
 * frame-audit.mjs — frame time at every tree level + shader-hitch detection +
 * sharing stats, with the ldg-miss flow scenario running.
 *
 * Protocol (per trial, headful Chrome on the real Apple M4 Pro GPU):
 *   1. boot lab-tree.html, wait for the stager
 *   2. install the ldg-miss scenario (real FlowSystem traces over the live
 *      machine; scenario camera flights suppressed — the probe owns the camera
 *      via window.__jump so each level is deterministic)
 *   3. for each level [gpu, gpc.2, sm.2.3, sm.2.3.part.1, sm.2.3.part.1.fp32]:
 *      - __jump(level), wait 900ms for the camera flight to settle
 *      - sample N≈480 frames via window.__frameProbe (real inter-frame dt)
 *      - capture drawCalls/triangles/programs + renderer.info.memory every 30 frames
 *   4. hitch detection: fresh browser (cold shader cache), jump root→GPC→SM→…
 *      and record the max single frame dt in the 1.2s window after each drill,
 *      plus renderer.info.programs delta across the drill (new compilations),
 *      plus longtask entries in the same window.
 *
 * Output: docs/perf-qa/frame-audit.json, docs/perf-qa/hitch-audit.json
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  WORKTREE, launchChrome, startStaticServer, BOOT_INIT_SCRIPT,
  FRAME_PROBE_INSTALL, SCENARIO_INSTALL, SHARING_STATS_EVAL,
  frameSummary, median,
} from './lib.mjs';

const OUT = resolve(WORKTREE, 'docs/perf-qa');
mkdirSync(OUT, { recursive: true });
const LEVELS = ['gpu', 'gpc.2', 'sm.2.3', 'sm.2.3.part.1', 'sm.2.3.part.1.fp32'];
const TRIALS = 3;

async function bootLab(server, { dpr = 1 } = {}) {
  const { browser, context } = await launchChrome({ headful: true, dpr });
  const page = await context.newPage();
  await page.addInitScript(BOOT_INIT_SCRIPT);
  await page.addInitScript(FRAME_PROBE_INSTALL);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  await page.goto(server.origin + '/engine/dev/lab-tree.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
  // wait for boot
  for (let i = 0; i < 200; i++) {
    if (await page.evaluate(() => !!(window.__stager && window.__stager._built))) break;
    await page.waitForTimeout(60);
  }
  // pin quality to the shipped default (tier 3 'balanced', auto) so the ladder's
  // automatic stepping does not change conditions mid-measurement
  await page.evaluate(() => { window.__governor && window.__governor.setMode && window.__governor.setMode('auto'); }).catch(() => {});
  return { browser, context, page, errors };
}

async function runScenarioTrial(server) {
  const { browser, context, page, errors } = await bootLab(server);
  const out = { errors, levels: {}, scenario: null };
  try {
    // real scenario over the live machine (no production file edited)
    const sc = await page.evaluate(() => {
      const s = document.createElement('script');
      return new Promise((res) => {
        import('engine/flow.js').then((F) => import('engine/tree/scenarios.js').then((S) => {
          window.__scenarioFlows = new F.FlowSystem(window.__machine.scene, { timeScale: 1.4, qualityScale: 1 });
          window.__scenarioRunner = S.runScenario('ldg-miss', {
            machine: window.__machine, flows: window.__scenarioFlows, director: null,
            hud: null, cycleSink: () => {},
          });
          res(true);
        })).catch((e) => res(String(e)));
      });
    });
    if (sc !== true) { out.scenario = 'FAILED: ' + sc; await context.close(); await browser.close(); return out; }
    out.scenario = 'ldg-miss running';
    // drive flows.update in our own rAF so traces animate at the page's cadence
    await page.evaluate(() => {
      let last = 0;
      const loop = (now) => {
        const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60; last = now;
        try { window.__scenarioFlows.update(dt); } catch (e) {}
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    });

    for (const level of LEVELS) {
      await page.evaluate((id) => window.__jump(id), level);
      await page.waitForTimeout(900); // camera flight settle
      const info = await page.evaluate(() => {
        const i = window.__stack.info();
        const m = window.__stack.renderer.info.memory;
        return { drawCalls: i.drawCalls, triangles: i.triangles, programs: i.programs,
          geometries: m.geometries, textures: m.textures, memPrograms: m.programs, bloom: i.bloom, pr: i.pixelRatio };
      });
      await page.evaluate(() => window.__frameProbe.start());
      await page.waitForTimeout(8000); // ≈480 frames at 60fps
      const probe = await page.evaluate(() => window.__frameProbe.stop());
      out.levels[level] = {
        info, summary: frameSummary(probe.frames),
        samples: probe.samples.slice(0, 3).concat(probe.samples.slice(-1)),
      };
      console.log(`  ${level}: ${out.levels[level].summary.meanMs}ms mean, p95 ${out.levels[level].summary.p95Ms}ms, max ${out.levels[level].summary.maxMs}ms, draws ${info.drawCalls}, tris ${info.triangles}, progs ${info.programs}`);
    }
    // sharing stats at the SM level (deepest useful inventory)
    out.sharing = await page.evaluate(SHARING_STATS_EVAL);
  } finally {
    await context.close();
    await browser.close();
  }
  return out;
}

/** Hitch detection: fresh browser (cold shader cache), measure the frame-time
 *  spike + program-count delta + longtask after each drill transition. */
async function runHitchTrial(server, trial) {
  const { browser, context, page, errors } = await bootLab(server);
  const out = { errors, drills: [] };
  try {
    for (let i = 1; i < LEVELS.length; i++) {
      const from = LEVELS[i - 1], to = LEVELS[i];
      const before = await page.evaluate(() => window.__stack.renderer.info.programs.length);
      await page.evaluate(() => window.__frameProbe.start());
      await page.evaluate((id) => window.__jump(id), to);
      await page.waitForTimeout(1200);
      const probe = await page.evaluate(() => window.__frameProbe.stop());
      const after = await page.evaluate(() => window.__stack.renderer.info.programs.length);
      const frames = probe.frames;
      const maxDt = Math.max(...frames);
      const maxIdx = frames.indexOf(maxDt);
      const lt = await page.evaluate(() => (window.__perf.longTasks || []).slice(-4));
      out.drills.push({
        from, to, programsBefore: before, programsAfter: after, programsDelta: after - before,
        maxFrameMs: +maxDt.toFixed(1), maxFrameAtMs: +(maxIdx * 16.7).toFixed(0),
        medianMs: +median(frames).toFixed(1),
        longTasksInWindow: lt.map((t) => ({ start: +t.start.toFixed(0), dur: +t.dur.toFixed(0) })),
      });
      console.log(`  drill ${from}→${to}: maxFrame ${maxDt.toFixed(1)}ms (median ${median(frames).toFixed(1)}), programs ${before}→${after} (+${after - before})`);
    }
  } finally {
    await context.close();
    await browser.close();
  }
  return out;
}

(async () => {
  const server = await startStaticServer(WORKTREE, 8179);
  console.log(`[frame-audit] server ${server.origin}`);
  const frameRuns = [], hitchRuns = [];
  try {
    for (let t = 1; t <= TRIALS; t++) {
      console.log(`frame trial ${t}`);
      frameRuns.push(await runScenarioTrial(server));
    }
    for (let t = 1; t <= 2; t++) {
      console.log(`hitch trial ${t}`);
      hitchRuns.push(await runHitchTrial(server, t));
    }
  } finally {
    await server.close();
  }

  // median across trials per level
  const levels = {};
  for (const level of LEVELS) {
    const ms = frameRuns.map((r) => r.levels[level]).filter(Boolean);
    levels[level] = {
      meanMs: +median(ms.map((l) => l.summary.meanMs)).toFixed(2),
      medianMs: +median(ms.map((l) => l.summary.medianMs)).toFixed(2),
      p95Ms: +median(ms.map((l) => l.summary.p95Ms)).toFixed(2),
      p99Ms: +median(ms.map((l) => l.summary.p99Ms)).toFixed(2),
      maxMs: +median(ms.map((l) => l.summary.maxMs)).toFixed(2),
      stallMs: +median(ms.map((l) => l.summary.stallMs)).toFixed(2),
      fpsMean: +median(ms.map((l) => l.summary.fpsMean)).toFixed(1),
      draws: median(ms.map((l) => l.info.drawCalls)),
      triangles: median(ms.map((l) => l.info.triangles)),
      programs: median(ms.map((l) => l.info.programs)),
      geometries: median(ms.map((l) => l.info.geometries)),
      textures: median(ms.map((l) => l.info.textures)),
    };
  }
  const hitchMed = {};
  for (let i = 1; i < LEVELS.length; i++) {
    const to = LEVELS[i];
    const ds = hitchRuns.map((r) => r.drills.find((d) => d.to === to)).filter(Boolean);
    hitchMed[to] = {
      maxFrameMs: +median(ds.map((d) => d.maxFrameMs)).toFixed(1),
      medianFrameMs: +median(ds.map((d) => d.medianMs)).toFixed(1),
      programsDelta: median(ds.map((d) => d.programsDelta)),
      programsBefore: median(ds.map((d) => d.programsBefore)),
      longTasks: ds.flatMap((d) => d.longTasksInWindow).slice(0, 6),
    };
  }
  const result = {
    generated: new Date().toISOString(),
    machine: 'Apple M4 Pro / 24GB / headful Chrome (channel chrome) / DPR 1',
    scenario: 'ldg-miss (FlowSystem traces over the live machine, camera suppressed)',
    trials: TRIALS,
    levelsMedian: levels,
    sharing: frameRuns[0].sharing,
    hitchMedian: hitchMed,
    rawFrameTrials: frameRuns.map((r) => ({ levels: r.levels, errors: r.errors, scenario: r.scenario })),
    rawHitchTrials: hitchRuns,
  };
  writeFileSync(resolve(OUT, 'frame-audit.json'), JSON.stringify(result, null, 2));
  console.log(`[frame-audit] wrote ${resolve(OUT, 'frame-audit.json')}`);
})();
