# GPU Explorer — Performance Audit (tree redesign, S1)

**Date:** 2026-11-24 · **Branch:** `tree-perf-audit` (off `main` 29d016a)
**Machine:** Apple M4 Pro / 24 GB / macOS · **GPU:** integrated Apple GPU (Metal)
**Browser:** headful Google Chrome (channel `chrome`), Playwright `playwright-core@1.49.1`, Node v22.19.0
**Method:** every number below is a measured median of **3 trials** (frame/hitch where noted), fresh-browser-per-trial (cold HTTP cache), unless marked `ESTIMATE` or `UNMEASURED`. No production file was edited — all instrumentation was injected via `page.addInitScript`, a CDP Profiler session, and (for the governor) a measurement-only route-intercept of `engine/quality.js` that appends `window.__governor = governor` (the on-disk file is untouched).

Raw data + detection scripts: `docs/perf-qa/*.json`, `scripts/perf/*.mjs`.

---

## Methodology (reproducibility)

- **Server:** a tiny Node static server rooted at the worktree (`scripts/perf/lib.mjs::startStaticServer`), `Cache-Control: no-store`, port 8179.
- **Browser launch:** `chromium.launch({ channel: 'chrome', headless: false })` — real Apple GPU, not SwiftShader. Viewport 1600×1000. DPR is `deviceScaleFactor` at launch (1 unless a DPR-2 trial).
- **Init script (injected before any page script):** records `PerformanceObserver` `longtask` entries (Method 1) **and** an independent `setInterval(8ms)` busy-gap detector (Method 2) — two independent sources for the same main-thread stall. Also records paint timing, LCP, and a `requestAnimationFrame` poller that stamps `bootDone` (stager built), `firstFrame` (engine frame counter ≥1), and `firstInteractiveFrame` (≥30 frames).
- **Frame probe (`window.__frameProbe`):** samples the **real inter-frame interval** via its own `requestAnimationFrame` (if the page's frame work blocks, our next rAF is late). Every 30 frames it also snapshots `stack.info()` + `renderer.info.memory` + `performance.memory.usedJSHeapSize`.
- **CDP CPU profiler:** `Profiler.start`/`setSamplingInterval(100µs)` around the boot of `lab-tree.html`; profile parsed into per-function self-time (`scripts/perf/boot-audit.mjs::parseProfile`) — gives attribution the two observer methods can't.
- **Scenario:** the `ldg-miss` flow scenario is installed over the live lab-tree machine via dynamic `import('engine/flow.js')` + `import('engine/tree/scenarios.js')` against the page's own import map (no production file edited); the scenario's camera flights are suppressed (`director: null`) so the probe owns the camera via `window.__jump(id)` for deterministic per-level framing.
- **Levels measured:** `gpu` (root) → `gpc.2` → `sm.2.3` → `sm.2.3.part.1` → `sm.2.3.part.1.fp32` (root → GPC → SM → partition → unit).
- **Hitch detection:** fresh browser (cold shader cache) per trial; jump root→GPC→SM→partition→unit and record the max single-frame dt in the 1.2 s window after each drill, plus `renderer.info.programs.length` delta (new compilations) and longtask entries in the same window.
- **FX (corrected):** the first FX run had two measurement artifacts (documented in `docs/perf-audit.md` §"Measurement corrections") — `stack.setSize()` silently clamps `pixelRatio` to its construction-time `dprCap`, and `lab-tree.html` doesn't expose the governor so `setBloom(false)` was overridden by auto-tier stepping. The corrected run (`scripts/perf/fx-bloom-strict.mjs`) launches Chrome with `deviceScaleFactor: 2` for real DPR-2, route-intercepts `engine/quality.js` to expose `window.__governor`, freezes the ladder with `setTierIndex()` (manual mode), then toggles bloom. All bloom numbers below are from the corrected run.
- **Cross-validation:** the boot main-thread stall is seen by **both** `PerformanceObserver` longtask (92 ms median) **and** the independent `setInterval` busy-gap detector (140.5 ms median) — same stall, two methods, `crossValidated: true` in `boot-audit.json`. The first-drill hitch is seen by **both** the rAF frame-probe (max 45.4 ms) **and** longtask entries (53–93 ms) in the same window.

### Measurement corrections (honesty log)
1. **First FX run invalid for DPR-2 / bloom-off:** `fx-heap-audit.json` shows uniform ~8.3 ms across all configs because (a) `renderer.setPixelRatio(2)` was clamped back to 1 by `stack.setSize`'s `dprCap`, and (b) the auto-stepping governor re-enabled bloom over my `setBloom(false)`. That run is retained only for the heap samples (which are valid). All bloom/DPR conclusions use `fx-bloom-strict.json`.
2. **`window.__governor` not exposed on `lab-tree.html`:** the governor is returned from `main()` but never assigned to `window`. A one-line addition (`window.__governor = governor;`) would unblock perf tooling; this audit used a measurement-only route-intercept shim rather than editing the page.
3. **`firstInteractiveFrame` only captured on trial 1** (503 ms) — the rAF poller stamps it once and the value was stable, but I report it as a single-trial value, not a median.

---

## Baseline table (measured, median of 3 unless noted)

### 1. Cold-load / boot timing
| Metric | lab-tree.html | engine-demo.html |
|---|---:|---:|
| Document TTFB (ms) | 1.6 | 2.1 |
| `three.module.min.js` TTFB (ms) | 2.5 | 2.0 |
| Module fetch count | 44 | 34 |
| HTTP request count (incl. CSS) | 45 | 34 |
| Total transferred (bytes) | 1,178,214 (1.15 MB) | 1,080,522 (1.06 MB) |
| Biggest asset | `three.module.min.js` 692 KB (59%) | `three.module.min.js` 692 KB (64%) |
| First-contentful-paint (ms) | 76 | 64 |
| LCP (ms, trial 1) | 300 | — |
| `boot.js` cost — `detectWebGL` (ms, CDP self-time) | 12.2 | — |
| Boot main-thread block — longtask (ms) | **92** | 74 |
| Boot main-thread block — busy-gap (ms, independent) | **140.5** | 108.8 |
| Cross-validated (longtask ∧ busy-gap agree) | ✅ | ✅ |
| Stager built / boot done (ms) | 79.1 | — |
| First engine frame (ms) | 172.3 | 162.3 |
| First interactive frame (≥30 frames, ms, trial 1) | 503 | — |
| Draw calls at root | 112 | — |

**CDP CPU profile attribution of the lab-tree boot block** (total profiled 1440 ms, 77% idle; active 23%):
| self-ms | % | function |
|---:|---:|---|
| 78.3 | 5.4% | `b` — three.js r170 module top-level evaluation (`three.module.min.js`) |
| 66.2 | 4.6% | `(program)` — WebGL shader/program compilation |
| 12.2 | 0.8% | `detectWebGL` (`boot.js`) |
| 10.9 | 0.8% | garbage collector |
| 7.4 | 0.5% | `renderBufferDirect` (three.js) |
| 6.6 | 0.5% | `setSize` (three.js) |

### 2. Frame time at each tree level (ldg-miss scenario running, DPR 1)
| level | mean (ms) | p95 (ms) | p99 (ms) | max (ms) | stall¹ (ms) | fps | draws | tris | progs | geo | tex |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| gpu (root) | 8.22 | 9.60 | 11.03 | 16.3 | 8.0 | 121.6 | 120 | 13,721 | 25 | 30 | 17 |
| gpc.2 | 8.22 | 10.20 | 12.49 | 17.5 | 9.2 | 121.6 | 66 | 39,665 | 27 | 42 | 17 |
| sm.2.3 | 8.20 | 9.70 | 15.70 | 17.4 | 9.1 | 121.9 | 60 | 43,145 | 27 | 43 | 17 |
| sm.2.3.part.1 | 8.21 | 10.20 | 12.23 | 20.3 | 12.0 | 121.8 | 59 | 45,521 | 27 | 44 | 17 |
| sm.2.3.part.1.fp32 | 8.32 | 9.20 | 9.40 | 17.4 | 9.1 | 120.1 | 56 | 43,723 | 27 | 44 | 17 |

¹ `stall` = max − median (worst single-frame overshoot over the typical frame). A 91.7 ms one-off was seen at `part.1` in trial 1 (first shader warm-up) — included in that trial's max but not in the 3-trial median.

### 3. Shader/program hitches on first drill (2 trials, median)
| drill | max frame (ms) | median frame (ms) | programs Δ | longtasks in window (ms) |
|---|---:|---:|---:|---|
| gpu → gpc.2 | **45.4** | 8.3 | **+2** (22→24) | 53, 91, 93 |
| gpc.2 → sm.2.3 | 9.4 | 8.3 | 0 | — |
| sm.2.3 → part.1 | 9.4 | 8.3 | 0 | — |
| part.1 → fp32 | 9.4 | 8.3 | 0 | — |

**Bloom-toggle hitch** (first `setBloom(false)` at the SM level, DPR 1): **+11 programs** (24→35), max frame **49.5 ms**, draws 52→37.

### 4. Sharing stats (at the SM level)
| metric | value |
|---|---:|
| `renderer.info.memory.geometries` | 43 |
| `renderer.info.memory.textures` | 16 (root: 15) |
| `renderer.info.memory.programs` | 27 (root: 22) |
| Scene-graph meshes | 143 |
| Instanced meshes | 24 |
| Unique geometries (by UUID) | 47 |
| Unique materials (by UUID) | 122 |
| Meshes-per-unique-geometry ratio | 3.04 |
| SM geometry: distinct UUIDs across all 48 `sm.*.*` meshes | **1 (shared)** |
| Stager cloned-material entries | 90 nodes / 91 materials |

**Per-SM geometry NOT shared?** None found — all 48 SM meshes share one `BoxGeometry` (via the `boxGeo` cache in `parts.js`).

### 5. FX cost (SM level, corrected method, 3 trials median)
| config | mean (ms) | p95 (ms) | draws | pixelRatio | bloom effective |
|---|---:|---:|---:|---:|:---:|
| DPR 1, bloom ON | 8.32 | 9.30 | 51 | 1 | ✅ |
| DPR 1, bloom OFF (direct) | 8.33 | 9.20 | 36 | 1 | ✅ |
| **DPR 2, bloom ON** | **50.37** | **58.40** | 52 | 2 | ✅ |
| DPR 2, bloom OFF (direct) | 8.33 | 9.10 | 37 | 2 | ✅ |

- **Bloom cost @ DPR 1:** −0.01 ms (free)
- **Bloom cost @ DPR 2:** **+42.04 ms** (6.05× the bloom-off time → 20 fps vs 120 fps)
- **DPR cost ratio (bloom on, DPR2/DPR1):** **6.054×**
- **Composer chain vs direct render @ DPR 1:** −0.04 ms (indistinguishable)

### 6. Heap behavior (30 s, ldg-miss scenario running, sampled every 2 s)
| | start (MB) | end (MB) | Δ (MB) | band (max−min) | unbounded? |
|---|---:|---:|---:|---:|:---:|
| median of 2 trials | 9.5 | 11.8 | +2.3 | 4.5 | **no** |

Samples oscillate 9.5 → 14.9 → 11.0 MB (GC reclaiming). Frame count advances linearly (166 → 3801 over 30 s = ~121 fps sustained). **No leak.**

### 7. HTTP inventory (cold load, lab-tree)
- 45 requests, 1.15 MB transferred.
- Top assets: `three.module.min.js` 692 KB (59%), `data/tree-narrative.js` 64.8 KB, `tree/staging.js` 41.6 KB, `assets/hud.css` 35.0 KB, `tree/scenarios.js` 32.9 KB, `controls/OrbitControls.js` 32.4 KB.
- All fetches are localhost (RTT ≈ 0); `three` TTFB 2.5 ms, duration 9.4 ms.

---

## Top 3 root causes (ranked by measured impact)

### #1 — Bloom compositing at full DPR 2 dominates every frame on Retina
**Measured impact:** +42.04 ms/frame (6.05×) at the SM level — 50.37 ms (20 fps) vs 8.33 ms (120 fps) with bloom off, at `devicePixelRatio=2`. `p95 = 58.4 ms`. Source: `fx-bloom-strict.json`.
**Why:** the shipped `createStack` builds the `EffectComposer` RT at `size.x * dprCap` × `size.y * dprCap` with `HalfFloatType` + `samples: 4` (WebGL2 MSAA). At DPR 2 that's a 3200×2000 HalfFloat target with 4× MSAA, plus the `UnrealBloomPass` mip chain, every frame. `quality.js` tier 3 ("balanced", the `START_TIER`) applies `renderScale: 1.0` regardless of DPR, so on every Retina/hi-DPI display the default tier runs the full-DPR bloom path. The auto-down ladder recovers in ~1–2 s (`DOWN_STREAK 0.5 s` + `STEP_COOLDOWN 1.4 s`) but users see the jank first.
**Recommended fix:** cap the bloom-internal resolution when `devicePixelRatio ≥ 1.5` — either render the bloom RT at ≤ 1× device pixels (e.g. `composer.setSize(w, h)` instead of `w*pr, h*pr` for the bloom pass), or set the tier's `renderScale` to ≤ 0.75 for DPR ≥ 1.5, or use `UnrealBloomPass` at half resolution. One-line guard in `fx.js::createStack`/`quality.js` is enough. [Files owned by the FX/quality owner — coordinate.]
**Estimated after:** ≤ 10 ms/frame at DPR 2 (the bloom-off @ DPR 2 measurement is 8.33 ms; expected within noise) — a **~5× improvement** on Retina. *Estimate, citing the measured bloom-off baseline.*

### #2 — Shader compilation at first use causes boot + first-drill + bloom-toggle hitches
**Measured impact:** boot longtask **92 ms** (busy-gap 140 ms; CDP attributes 66 ms to `(program)` compile + 78 ms to three.js module eval); first drill gpu→gpc.2 stalls **45.4 ms** (+2 programs); first bloom-off toggle stalls **49.5 ms** (+11 programs); one-off 91.7 ms at partition (trial 1). Source: `boot-audit.json`, `frame-audit.json`, `fx-bloom-strict.json`.
**Why:** three.js lazily compiles GLSL programs on first render of each material variant. The GPC "glass" container material, the ghost/x-ray/dim states, and the bloom-off direct path each first appear at a transition — so the compile cost lands on the first interaction, not at boot. No `renderer.compile()` / warm-up render is done after `stager.build()`.
**Recommended fix:** after `stager.build()` (and after the first `stack.render`), run a hidden warm-up: `renderer.compile(scene, camera)` once per material state (solid/glass/ghost/dim) and one frame of the bloom-off direct path. Pre-warming the 2 GPC-glass programs kills the first-drill hitch; pre-warming the 11 direct-path programs kills the bloom-toggle hitch. [Lab-tree boilerplate — small.]
**Estimated after:** first-drill hitch < 17 ms (one 60 fps frame); bloom-toggle hitch < 17 ms; boot first-frame ~110–130 ms (three.js module eval ~78 ms remains; program compile moves into the warm-up overlap). *Estimate.*

### #3 — Module-graph fetch + synchronous boot path (44 modules, 1.15 MB, 92 ms block)
**Measured impact:** 44 ES-module fetches / 1.15 MB for lab-tree; first-contentful-paint 76 ms, first frame 172 ms, first interactive frame 503 ms; a 92 ms main-thread longtask covers three.js module eval (78 ms) + WebGL probe (12 ms). Source: `boot-audit.json`, `boot-profile-lab-tree-t1.json`.
**Why:** every `engine/*` module is a separate unminified ES module fetched over HTTP; `three.module.min.js` alone is 692 KB (59% of bytes). On localhost the fetch streak is cheap (TTFB 2.5 ms, 44 modules in parallel) but the **evaluation** is synchronous and blocks the main thread. `stager.build()` runs all material clones (91) + instanced-interior construction synchronously before the first frame. The `view`/`breadcrumb`/`scenarios` modules are eagerly imported but not needed for first paint.
**Recommended fix:** (a) defer `view`/`breadcrumb`/`scenarios` past the first frame (dynamic `import()` after `requestAnimationFrame`); (b) optionally chunk the stager's die-edge geometry (`_buildStagerGeometry`) onto `requestIdleCallback`; (c) for production, bundle+minify the graph (a single ~250–350 KB minified bundle is realistic; `three` dominates at ~676 KB minified). [Bundle step is a build-tooling task; deferral is a small lab-tree edit — coordinate with the page owner.]
**Estimated after:** first frame ~110–130 ms on this hardware; first interactive frame ~250–300 ms. **UNMEASURED on real networks** — on a 20–80 ms RTT connection the 44-fetch graph could add 0.5–2 s; bundling is the bigger win there.

### Estimated before/after if all 3 fixes are applied (M4 Pro, Retina DPR 2)
| metric | before (measured) | after (estimate) | delta |
|---|---:|---:|---:|
| SM frame time, DPR 2 | 50.37 ms (20 fps) | ~8.4 ms (~120 fps) | −42 ms (5×) |
| First-drill hitch (gpu→gpc) | 45.4 ms | < 17 ms | −28 ms |
| Bloom-toggle hitch | 49.5 ms | < 17 ms | −32 ms |
| Boot first frame | 172.3 ms | ~110–130 ms | −45 ms |
| Boot first interactive frame (trial 1) | 503 ms | ~250–300 ms | −200 ms |

*After values are estimates citing the measured components (e.g. bloom-off @ DPR 2 = 8.33 ms bounds the post-fix-#1 frame time).*

---

## Hypotheses — CONFIRMED or REJECTED with data

| # | Hypothesis | Verdict | Evidence |
|---|---|---|---|
| A | Instantiating SM template × 48 + anchors × 125 synchronously blocks boot | **REJECTED as stated** | The boot block (92 ms) is real, but CDP attributes it to three.js module eval (78 ms) + program compile (66 ms) + WebGL probe (12 ms) — **not** template work. The stager's interiors are **13 `InstancedMesh`es with `SLOTS=6` capacity**, not ×48; `expandSM` is lazy/cached per SM (only the focused SM's template is expanded). "Anchors × 125" doesn't match the architecture. |
| B | No geometry sharing across the 48 SMs (per-SM buffer duplication) | **REJECTED** | All 48 `sm.*.*` meshes share **1 distinct geometry UUID** (`boxGeo` cache); 143 meshes / 47 unique geometries = 3.04 ratio; `renderer.info.memory.geometries = 43` at the SM level. No per-SM geometry is unshared. (91 materials ARE cloned — by design, for per-node tweening — but materials are cheap to clone; the duplication concern was about GPU buffers.) |
| C | Bloom at full DPR every frame dominates at SM level | **CONFIRMED** (at DPR 2) | +42.04 ms/frame, 6.05× ratio, 20 fps. At DPR 1 it's free (−0.01 ms). The cliff is the full-DPR HalfFloat+4×MSAA composer RT at 3200×2000. |
| D | Shader compilation on first appearance of variants causes hitches | **CONFIRMED (narrow)** | First drill gpu→gpc.2: 45.4 ms, +2 programs. First bloom-off toggle: 49.5 ms, +11 programs. One-off 91.7 ms at partition (trial 1). But **deeper drills show NO hitch** (+0 programs, 9.4 ms) — so it's first-appearance-only, not staircasing at every depth. |
| E | Many small ES-module fetches streak boot latency | **PARTIAL** | 44 modules / 1.15 MB is real, but on localhost all fetches are parallel (TTFB 2.5 ms, three duration 9.4 ms); the bottleneck is **synchronous evaluation** (78 ms three.js eval), not fetch latency. **UNMEASURED on real networks** — 44 round-trips at 20–80 ms RTT would matter; bundling recommended for production. |
| F | Quality governor starts too high | **CONFIRMED as a risk** | `START_TIER = 3` ("balanced") applies `renderScale: 1.0` + bloom ON at a DPR capped at 2 — on Retina this is the 50 ms/frame config from hypothesis C. The ladder auto-down-steps, but with ~1–2 s of visible jank first. The ladder has no DPR-aware tier. |

---

## What is already good

- **Geometry sharing & instancing:** `boxGeo` cache → 1 geometry across 48 SMs; 13 instanced interior meshes (`SLOTS=6`); 24 instanced meshes in the graph; 3.04 meshes/unique-geo. Draw calls 51–120 across all levels — well under the 300 budget.
- **Frame time at DPR 1:** 8.0–8.3 ms mean (~121 fps) at every level with the ldg-miss scenario running; p95 ≤ 10.2 ms; the engine is comfortably budget-positive on non-Retina.
- **Heap discipline:** bounded (9.5 → 11.8 MB over 30 s, band 4.5 MB, GC reclaiming), no leak, ~121 fps sustained. The "zero per-frame allocations" claim in `staging.js` is borne out.
- **Quality ladder exists** with hidden-tab pause, manual presets, and auto-stepping; `renderer.info.autoReset = false` so draw-call counts aggregate the whole composer frame (good instrumentation).
- **Draw-call efficiency at depth:** draw calls *decrease* as you drill in (120 → 56), the intended culling behaviour.

## Surprises

- **Bloom is free at DPR 1 but 6× at DPR 2** — the cliff is the composite path at 4× pixels + 4× MSAA HalfFloat RT, not bloom itself.
- **The first bloom-OFF toggle compiles 11 NEW programs** — the direct (`renderer.render`) path has its own program set, distinct from the composer path. Toggling bloom off mid-session causes a 49.5 ms hitch.
- **`window.__governor` is not exposed on `lab-tree.html`** — it's returned from `main()` but never assigned to `window`, so external perf tooling can't control the ladder without a shim.
- **`stack.setSize()` silently clamps `pixelRatio` to the construction-time `dprCap`** — calling `renderer.setPixelRatio(2)` after boot is overridden. API footgun for live DPR changes.
- **The "×48 SM template" framing in hypothesis A doesn't match the architecture** — interiors are 13 `InstancedMesh`es with `SLOTS=6`, and SM templates are lazily expanded one at a time. The hypothesis was written against a mental model of 48× synchronous template builds that doesn't exist in the code.

## Explicitly UNMEASURED

- **Real-network cold load:** all fetch numbers are localhost (RTT ≈ 0). On 20–80 ms RTT the 44-fetch graph is the dominant cost; bundling impact is not measured here.
- **Mobile / low-end / integrated-non-Apple GPUs:** no such hardware available. The M4 Pro is a high-end part; the DPR-2 bloom cost would be worse on weaker GPUs.
- **Battery / thermal sustained performance:** 30 s heap run is too short to reveal throttling.
- **LCP of the canvas specifically:** LCP 300 ms is page-level (the HUD text); the canvas's first paint is captured as `firstFrame` (172 ms), not as an LCP element.
- **`engine-demo.html` boot.js / stager attribution:** CDP profile was only run for lab-tree; engine-demo's 74 ms block is measured (longtask) but not attributed.
- **Headless/SwiftShader frame times:** not representative; headful Chrome on the real Apple GPU used throughout (stated as the intended measurement target).

---

## Manager-facing action list (ROI-ranked)

1. **Cap bloom-internal resolution at DPR ≥ 1.5** (or set `renderScale ≤ 0.75` for bloom tiers when `devicePixelRatio ≥ 1.5`). Recovers **42 ms/frame (6×) on Retina** at the default tier. *[fx.js / quality.js — small; coordinate with FX owner]*
2. **Pre-warm shaders after `stager.build()`** — `renderer.compile(scene, camera)` per state variant (solid/glass/ghost/dim) + one bloom-off direct frame. Kills the 45 ms first-drill hitch and the 49.5 ms bloom-toggle hitch. *[lab-tree.html boilerplate — small]*
3. **Expose `window.__governor`** on dev pages (one line in `lab-tree.html` after `quality.attach`). Unblocks all perf/QA tooling without shims. *[lab-tree.html — trivial; coordinate with page owner]*
4. **Defer non-critical boot imports** (`view`, `breadcrumb`, `scenarios`) past the first frame via dynamic `import()`; idle-chunk `_buildStagerGeometry`. Targets the 92 ms boot longtask and the 503 ms first-interactive-frame. *[lab-tree.html — small]*
5. **Bundle + minify the module graph for production** (44 fetches, 1.15 MB; `three` = 59%). Biggest win on real networks; **UNMEASURED here** but high-confidence. *[build tooling — medium]*
6. **Fix the `setPixelRatio`/`setSize` footgun** — either honor live `setPixelRatio` in `stack.setSize` or document that DPR is fixed at construction. Prevents silent measurement/config errors. *[fx.js — small]*
7. **Add a DPR-aware `START_TIER`** (start at tier 2 when `devicePixelRatio ≥ 1.5`) — hypothesis-F mitigation so users never see the 20 fps tier-3 default on Retina. *[quality.js — small]*
8. **(Optional) Pre-compile the GPC-glass material variant at boot** even without a full warm-up — it's the single variant that causes the first-drill hitch (+2 programs). Low effort, targeted. *[lab-tree.html or stager — small]*

---

## Deliverable index

| path | what |
|---|---|
| `docs/perf-audit.md` | this document |
| `docs/perf-qa/boot-audit.json` | boot timing raw (3 trials, median, CDP profile) |
| `docs/perf-qa/boot-profile-lab-tree-t1.json` | CDP CPU profile attribution (top 25 fns) |
| `docs/perf-qa/frame-audit.json` | per-level frame times + hitch + sharing (3 trials median) |
| `docs/perf-qa/fx-heap-audit.json` | heap 30 s + first (artifact-affected) FX run — retained for heap |
| `docs/perf-qa/fx-bloom-strict.json` | corrected bloom/DPR measurement (governor exposed, real DPR) |
| `docs/perf-qa/sm-level-evidence.png` | screenshot: SM level (largest-root-cause scene) |
| `docs/perf-qa/boot-root-evidence.png` | screenshot: root boot state |
| `scripts/perf/lib.mjs` | shared harness (server, Chrome launch, init scripts, stats) |
| `scripts/perf/boot-audit.mjs` | boot timing runner |
| `scripts/perf/frame-audit.mjs` | per-level frame + hitch + scenario runner |
| `scripts/perf/fx-heap-audit.mjs` | FX (first run) + heap runner |
| `scripts/perf/fx-bloom-strict.mjs` | corrected bloom/DPR runner (governor route-intercept) |

Reproduce: `cd <worktree> && node scripts/perf/boot-audit.mjs && node scripts/perf/frame-audit.mjs && node scripts/perf/fx-bloom-strict.mjs` (each starts its own static server on :8179; headful Chrome must be available at `/Applications/Google Chrome.app`).
