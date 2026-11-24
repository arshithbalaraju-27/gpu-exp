/**
 * fx-bloom-strict.mjs — CORRECTED bloom/DPR measurement.
 *
 * The first fx-heap-audit run had two measurement artifacts:
 *   1. stack.setSize() recomputes pixelRatio from construction-time dprCap, so
 *      calling renderer.setPixelRatio(2) after boot was clamped back to 1.
 *      → fix: launch Chrome with deviceScaleFactor: 2 so devicePixelRatio IS 2
 *      when createStack captures dprCap.
 *   2. lab-tree.html does not expose the quality governor, so manual
 *      setBloom(false) was overridden by the governor's auto-stepping
 *      (it re-applies tier.bloom every step-up). → fix: route-intercept
 *      engine/quality.js at measurement time (NO production file edited) and
 *      append `window.__governor = governor;` in attach(); then freeze the
 *      ladder with setTierIndex() (manual mode) before toggling bloom.
 *
 * Measures at SM level (sm.2.3), 3 trials, median, headful Chrome M4 Pro:
 *   - bloom ON  (composer chain: RenderPass→UnrealBloom→FXAA→Output)
 *     vs bloom OFF (direct renderer.render, MSAA path) — at DPR 1 and DPR 2
 *   - first bloom-toggle compile hitch (max frame + program delta)
 *
 * Output: docs/perf-qa/fx-bloom-strict.json
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  WORKTREE, launchChrome, startStaticServer, BOOT_INIT_SCRIPT,
  FRAME_PROBE_INSTALL, frameSummary, median,
} from './lib.mjs';

const OUT = resolve(WORKTREE, 'docs/perf-qa');
mkdirSync(OUT, { recursive: true });
const TRIALS = 3;

async function bootStrict(server, dpr) {
  const { browser, context } = await launchChrome({ headful: true, dpr });
  // Route-intercept engine/quality.js: append governor exposure (measurement-time
  // network shim — the production file on disk is untouched).
  await context.route('**/engine/quality.js', async (route) => {
    const body = await readFile(resolve(WORKTREE, 'engine/quality.js'), 'utf8');
    const patched = body.replace(
      'apply(TIERS[tierIndex], \'init\');\n  return governor;',
      'apply(TIERS[tierIndex], \'init\');\n  window.__governor = governor;\n  return governor;'
    );
    await route.fulfill({ body: patched, contentType: 'text/javascript; charset=utf-8' });
  });
  const page = await context.newPage();
  await page.addInitScript(BOOT_INIT_SCRIPT);
  await page.addInitScript(FRAME_PROBE_INSTALL);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  await page.goto(server.origin + '/engine/dev/lab-tree.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
  for (let i = 0; i < 200; i++) {
    if (await page.evaluate(() => !!(window.__stager && window.__stager._built && window.__governor))) break;
    await page.waitForTimeout(60);
  }
  const ok = await page.evaluate(() => !!window.__governor);
  if (!ok) throw new Error('governor hook failed to install');
  return { browser, context, page, errors };
}

async function measure(page, { bloom, tier = 4, seconds = 6 }) {
  await page.evaluate((id) => window.__jump(id), 'sm.2.3');
  await page.waitForTimeout(900);
  // freeze the ladder at the given tier (manual mode — no auto re-apply)
  await page.evaluate((t) => window.__governor.setTierIndex(t), tier);
  await page.waitForTimeout(1500); // let the tier settle + warm its shaders
  await page.evaluate((b) => window.__stack.setBloom(b), bloom);
  await page.waitForTimeout(400);
  const info0 = await page.evaluate(() => window.__stack.info());
  await page.evaluate(() => window.__frameProbe.start());
  await page.waitForTimeout(seconds * 1000);
  const probe = await page.evaluate(() => window.__frameProbe.stop());
  const info1 = await page.evaluate(() => window.__stack.info());
  return { summary: frameSummary(probe.frames), info: info1, info0 };
}

async function toggleHitch(page) {
  // measure the FIRST bloom toggle: programs compiled + max frame in the window
  await page.evaluate((id) => window.__jump(id), 'sm.2.3');
  await page.waitForTimeout(900);
  await page.evaluate(() => window.__governor.setTierIndex(4)); // tier high: bloom on
  await page.waitForTimeout(1500);
  const before = await page.evaluate(() => window.__stack.renderer.info.programs.length);
  await page.evaluate(() => window.__frameProbe.start());
  await page.evaluate(() => window.__stack.setBloom(false));
  await page.waitForTimeout(1500);
  const probe = await page.evaluate(() => window.__frameProbe.stop());
  const after = await page.evaluate(() => window.__stack.renderer.info.programs.length);
  const frames = probe.frames;
  return {
    programsBefore: before, programsAfter: after, programsDelta: after - before,
    maxFrameMs: +Math.max(...frames).toFixed(1),
    medianMs: +median(frames).toFixed(1),
    drawsAfterOff: (await page.evaluate(() => window.__stack.info())).drawCalls,
  };
}

(async () => {
  const server = await startStaticServer(WORKTREE, 8179);
  console.log(`[fx-bloom-strict] server ${server.origin}`);
  const result = { generated: new Date().toISOString(),
    machine: 'Apple M4 Pro / 24GB / headful Chrome (channel chrome)',
    method: 'governor exposed via route-intercept of engine/quality.js (measurement-only shim), ladder frozen manual, DPR set via deviceScaleFactor at launch',
    trials: TRIALS, dpr1: {}, dpr2: {}, toggleHitch: {} };
  try {
    for (const dpr of [1, 2]) {
      for (const bloom of [true, false]) {
        const key = bloom ? 'bloomOn' : 'bloomOff';
        const trials = [];
        for (let t = 1; t <= TRIALS; t++) {
          const { browser, context, page, errors } = await bootStrict(server, dpr);
          if (errors.length) trials.push({ errors });
          try {
            const r = await measure(page, { bloom });
            trials.push(r);
            console.log(`  dpr${dpr} ${key} t${t}: ${r.summary.meanMs}ms mean, p95 ${r.summary.p95Ms}ms, draws ${r.info.drawCalls}, pr ${r.info.pixelRatio}, bloom ${r.info.bloom}`);
          } finally { await context.close(); await browser.close(); }
        }
        const clean = trials.filter((t) => t.summary);
        const target = dpr === 1 ? result.dpr1 : result.dpr2;
        target[key] = {
          meanMs: +median(clean.map((t) => t.summary.meanMs)).toFixed(2),
          medianMs: +median(clean.map((t) => t.summary.medianMs)).toFixed(2),
          p95Ms: +median(clean.map((t) => t.summary.p95Ms)).toFixed(2),
          maxMs: +median(clean.map((t) => t.summary.maxMs)).toFixed(2),
          fpsMean: +median(clean.map((t) => t.summary.fpsMean)).toFixed(1),
          drawCalls: median(clean.map((t) => t.info.drawCalls)),
          triangles: median(clean.map((t) => t.info.triangles)),
          pixelRatio: median(clean.map((t) => t.info.pixelRatio)),
          bloomEffective: clean.every((t) => t.info.bloom === bloom),
          n: clean.length,
        };
      }
    }
    // first-toggle compile hitch (DPR 1)
    const hitches = [];
    for (let t = 1; t <= 3; t++) {
      const { browser, context, page } = await bootStrict(server, 1);
      try { hitches.push(await toggleHitch(page)); } finally { await context.close(); await browser.close(); }
    }
    result.toggleHitch = {
      programsDelta: median(hitches.map((h) => h.programsDelta)),
      maxFrameMs: +median(hitches.map((h) => h.maxFrameMs)).toFixed(1),
      medianFrameMs: +median(hitches.map((h) => h.medianMs)).toFixed(1),
      drawsAfterOff: median(hitches.map((h) => h.drawsAfterOff)),
      raw: hitches,
    };
    // derived deltas
    const c = (o, k) => o[k] ? o[k].meanMs : null;
    if (result.dpr1.bloomOn && result.dpr1.bloomOff) result.bloomCostDpr1Ms = +(result.dpr1.bloomOn.meanMs - result.dpr1.bloomOff.meanMs).toFixed(2);
    if (result.dpr2.bloomOn && result.dpr2.bloomOff) result.bloomCostDpr2Ms = +(result.dpr2.bloomOn.meanMs - result.dpr2.bloomOff.meanMs).toFixed(2);
    if (result.dpr1.bloomOn && result.dpr2.bloomOn) result.dprCostRatio = +(result.dpr2.bloomOn.meanMs / result.dpr1.bloomOn.meanMs).toFixed(3);
  } finally {
    await server.close();
  }
  writeFileSync(resolve(OUT, 'fx-bloom-strict.json'), JSON.stringify(result, null, 2));
  console.log(`[fx-bloom-strict] wrote ${resolve(OUT, 'fx-bloom-strict.json')}`);
})();
