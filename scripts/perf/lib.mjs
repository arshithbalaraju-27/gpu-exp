/**
 * lib.mjs — shared harness for the GPU Explorer perf audit.
 *
 * - Resolves playwright-core from the verified harness
 *   (/Users/arshith.balaraju/Desktop/gpu-exp-verify) so the perf runners stay
 *   puppeteer-free and reproducible. Override with $PLAYWRIGHT_CORE.
 * - Serves the worktree over HTTP (no external server dependency).
 * - Provides the in-page init script that records long tasks, paint timing,
 *   a main-thread busy-gap detector (independent of PerformanceObserver),
 *   and the boot→first-frame→first-interactive-frame timeline — all WITHOUT
 *   editing any production file (injected via page.addInitScript).
 * - Provides a frame-probe installer and a scenario installer (runs the
 *   ldg-miss flow scenario over the live lab-tree machine via dynamic import
 *   against the page's own import map).
 *
 * All numbers come from real Chrome/CDP reads. Nothing is invented.
 */
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const WORKTREE = process.env.GPU_EXP_WORKTREE ||
  '/Users/arshith.balaraju/Desktop/gpu-exp-tree-perf-audit';
export const PW_PATH = process.env.PLAYWRIGHT_CORE ||
  '/Users/arshith.balaraju/Desktop/gpu-exp-verify/node_modules/playwright-core/index.mjs';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2',
  '.ico': 'image/x-icon', '.wasm': 'application/wasm', '.map': 'application/json',
};

/** Tiny static file server rooted at `root`. Returns {close, origin, port}. */
export function startStaticServer(root = WORKTREE, port = 8179) {
  const server = http.createServer(async (req, res) => {
    try {
      let p = decodeURIComponent(req.url.split('?')[0]);
      if (p === '/') p = '/index.html';
      const fp = normalize(join(root, p));
      if (!fp.startsWith(root)) { res.statusCode = 403; return res.end('403'); }
      const s = await stat(fp);
      if (s.isDirectory()) { res.statusCode = 404; return res.end('404'); }
      const buf = await readFile(fp);
      res.setHeader('Content-Type', MIME[extname(fp).toLowerCase()] || 'application/octet-stream');
      res.setHeader('Content-Length', buf.length);
      res.setHeader('Cache-Control', 'no-store');
      res.end(buf);
    } catch (e) {
      res.statusCode = 404; res.end('404 ' + (e.code || e.message));
    }
  });
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ close: () => server.close(), origin: `http://127.0.0.1:${addr.port}`, port: addr.port });
    });
  });
}

/** Launch real (headful) Chrome via channel 'chrome' — uses the real Apple GPU. */
export async function launchChrome({ headful = true, dpr = 1, width = 1600, height = 1000 } = {}) {
  const { chromium } = await import(PW_PATH);
  const browser = await chromium.launch({ channel: 'chrome', headless: !headful,
    args: ['--disable-features=Translate,MediaRouter', '--no-default-browser-check'] });
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr });
  return { browser, context };
}

/* ---------------------------------------------------------------------------
 * In-page init script — injected BEFORE any page script. Records everything we
 * can measure without touching production files.
 * ------------------------------------------------------------------------- */
export const BOOT_INIT_SCRIPT = /* js */`
(() => {
  if (window.__perf) return;
  const P = window.__perf = {
    navStart: performance.timeOrigin,
    initAt: performance.now(),       // init-script time (≈ module graph not yet evaluated)
    longTasks: [],
    paints: {},
    lcp: null,
    busyGaps: [],                    // independent main-thread block detector
    marks: {},
    res: [],
  };
  P.mark = (k) => { P.marks[k] = performance.now(); };

  // Method 1: PerformanceObserver long-task entries (browser-reported).
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        P.longTasks.push({ start: e.startTime, dur: e.duration, name: e.name });
      }
    }).observe({ type: 'longtask', buffered: true });
  } catch (_) {}
  // Paint timing (first-paint, first-contentful-paint).
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) P.paints[e.name] = e.startTime;
    }).observe({ type: 'paint', buffered: true });
  } catch (_) {}
  // Largest contentful paint.
  try {
    new PerformanceObserver((list) => {
      const e = list.getEntries().pop(); if (e) P.lcp = e.startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
  } catch (_) {}

  // Method 2 (independent): a setInterval busy-gap detector. If the gap between
  // two ticks is > 20ms, the main thread was blocked somewhere in that window.
  // Records {gapStart, gapEnd, ms}. This does NOT use PerformanceObserver.
  let last = performance.now();
  setInterval(() => {
    const now = performance.now();
    const gap = now - last - 8; // 8ms expected interval
    if (gap > 20) P.busyGaps.push({ gapStart: last, gapEnd: now, ms: gap });
    last = now;
  }, 8);

  // rAF poller: detect boot-done (stager built) and first interactive frame.
  // Runs every animation frame; records timestamps the instant conditions hold.
  let rafPrev = performance.now();
  function poll() {
    const now = performance.now();
    if (!P.marks.bootDone && window.__stager && window.__stager._built) P.mark('bootDone');
    if (!P.marks.firstFrame && window.__engineStats && window.__engineStats.frames >= 1) P.mark('firstFrame');
    if (!P.marks.firstRaf) P.mark('firstRaf');
    if (P.marks.firstFrame && !P.marks.firstInteractiveFrame &&
        window.__engineStats && window.__engineStats.frames >= 30) P.mark('firstInteractiveFrame');
    rafPrev = now;
    requestAnimationFrame(poll);
  }
  requestAnimationFrame(poll);
})();
`;

/* ---------------------------------------------------------------------------
 * Frame probe — installs window.__frameProbe to sample per-frame dt + GPU stats
 * over a window. dt is measured between our own rAF callbacks (the real
 * inter-frame interval: if the page's frame work blocks, our next rAF is late).
 * ------------------------------------------------------------------------- */
export const FRAME_PROBE_INSTALL = /* js */`
(() => {
  if (window.__frameProbe) return;
  window.__frameProbe = {
    running: false, frames: [], samples: [], _raf: 0, _last: 0, _n: 0,
    start() {
      if (this.running) return; this.running = true;
      this.frames = []; this.samples = []; this._n = 0; this._last = performance.now();
      const loop = (now) => {
        if (!this.running) return;
        const dt = now - this._last; this._last = now;
        this.frames.push(dt); this._n++;
        if (this._n % 30 === 0 && window.__stack) {
          const info = window.__stack.info();
          const mem = window.__stack.renderer.info.memory;
          const perfmem = (performance.memory) ? performance.memory.usedJSHeapSize : -1;
          this.samples.push({ at: this._n, dtMs: dt, drawCalls: info.drawCalls,
            triangles: info.triangles, programs: info.programs,
            geometries: mem.geometries, textures: mem.textures, memPrograms: mem.programs,
            jsHeap: perfmem, bloom: info.bloom, pixelRatio: info.pixelRatio });
        }
        this._raf = requestAnimationFrame(loop);
      };
      this._raf = requestAnimationFrame(loop);
    },
    stop() {
      this.running = false;
      if (this._raf) cancelAnimationFrame(this._raf);
      return { frames: this.frames.slice(), samples: this.samples.slice() };
    },
  };
})();
`;

/* ---------------------------------------------------------------------------
 * Scenario installer — runs the ldg-miss flow scenario over the live
 * lab-tree machine by dynamic-importing engine modules against the page's own
 * import map (no production file edited). director:null so the scenario does
 * NOT hijack the camera (we drive levels via window.__jump instead).
 * ------------------------------------------------------------------------- */
export const SCENARIO_INSTALL = /* js */`
(async () => {
  if (window.__scenario) return;
  const { FlowSystem } = await import('engine/flow.js');
  const { runScenario } = await import('engine/tree/scenarios.js');
  const flows = new FlowSystem(window.__machine.scene, { timeScale: 1.4, qualityScale: 1 });
  let runner = null, raf = 0, last = 0;
  window.__scenario = {
    flows,
    start(id = 'ldg-miss') {
      if (runner) this.stop();
      runner = runScenario(id, {
        machine: window.__machine, flows, director: null,
        hud: null, cycleSink: () => {},
      });
      last = 0;
      const loop = (now) => {
        const dt = last ? Math.min(0.05, (now - last) / 1000) : 1/60; last = now;
        try { flows.update(dt); } catch (e) {}
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
      return runner;
    },
    stop() { if (raf) cancelAnimationFrame(raf); raf = 0; if (runner) { try { runner.stop(); } catch(e){} } runner = null; },
  };
})();
`;

/** Pull renderer.info.memory + scene-graph sharing stats from the live page. */
export const SHARING_STATS_EVAL = /* js */`
(() => {
  const stack = window.__stack, machine = window.__machine, stager = window.__stager;
  if (!stack || !machine) return { error: 'no stack/machine' };
  const mem = stack.renderer.info.memory;
  // traverse the whole scene graph, count meshes and unique geometries/materials
  const geoUuids = new Set(), matUuids = new Set();
  let meshCount = 0, instancedCount = 0;
  const all = [machine.root];
  if (stager && stager.interiorMeshes) for (const m of stager.interiorMeshes) all.push(m);
  if (stager && stager.rimShells) for (const m of stager.rimShells.values()) all.push(m);
  if (stager && stager.stagerMeshes) for (const m of stager.stagerMeshes.values()) all.push(m);
  if (stager && stager.teachingScenes) for (const m of stager.teachingScenes.values()) all.push(m);
  function walk(o) {
    if (o.isMesh || o.isInstancedMesh) {
      meshCount++;
      if (o.isInstancedMesh) instancedCount++;
      if (o.geometry) geoUuids.add(o.geometry.uuid);
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) if (m) matUuids.add(m.uuid);
    }
    if (o.children) for (const c of o.children) walk(c);
  }
  for (const root of all) walk(root);
  // SM sharing check: do all 48 sm.*.* meshes share ONE geometry?
  const smGeos = new Set();
  for (let g=0; g<8; g++) for (let s=0; s<6; s++) {
    const m = machine._ctx.meshes.get('sm.'+g+'.'+s);
    if (m && m.geometry) smGeos.add(m.geometry.uuid);
  }
  // material clones per node (stager.nodeMats)
  const nodeMatCount = stager ? stager.nodeMats.size : 0;
  let clonedMaterials = 0;
  if (stager) for (const v of stager.nodeMats.values()) clonedMaterials += v.materials.length;
  return {
    memory: { geometries: mem.geometries, textures: mem.textures, programs: mem.programs },
    sceneGraph: { meshCount, instancedCount, uniqueGeometries: geoUuids.size,
      uniqueMaterials: matUuids.size, ratio_meshPerGeo: +(meshCount / Math.max(1, geoUuids.size)).toFixed(2) },
    smGeometry: { distinctUuids: smGeos.size, shared: smGeos.size === 1 },
    stager: { nodeMatEntries: nodeMatCount, clonedMaterials },
    info: stack.info(),
  };
})()`;

/** Percentile (0..100) of a numeric array. */
export function pct(arr, p) {
  if (!arr.length) return NaN;
  const s = [...arr].sort((a, b) => a - b);
  const i = (p / 100) * (s.length - 1);
  const lo = Math.floor(i), hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
}
export const median = (a) => pct(a, 50);
export const mean = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN;

/** Summarise a frame dt array (ms): mean, median, p95, p99, max, min, and the
 *  worst single stall (max - median). */
export function frameSummary(frames) {
  if (!frames.length) return null;
  const m = mean(frames), md = median(frames);
  return {
    n: frames.length,
    meanMs: +m.toFixed(2), medianMs: +md.toFixed(2),
    p95Ms: +pct(frames, 95).toFixed(2), p99Ms: +pct(frames, 99).toFixed(2),
    p1Ms: +pct(frames, 1).toFixed(2), // 1st percentile = fastest frames
    maxMs: +Math.max(...frames).toFixed(2), minMs: +Math.min(...frames).toFixed(2),
    stallMs: +(Math.max(...frames) - md).toFixed(2), // worst stall over median
    fpsMean: +(1000 / m).toFixed(1),
  };
}

/** Median across trials for an array of numbers. */
export const med = (a) => median(a);

export function nowStamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}
