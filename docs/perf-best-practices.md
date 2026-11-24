# GPU Explorer — 3D Performance Best Practices (industry-sourced, engine-mapped)

Synthesis of how leading interactive/WebGL sites (Ciechanowski, Bruno Simon, Noomo, Lusion) avoid heavy
3D loads and stutter, mapped to our measured baseline (`perf-audit.md`).

## 1. What the leaders do

**Ciechanowski** ([ciechanow.ski](https://ciechanow.ski/)) hand-builds his essays without frameworks or libraries — as the *Mechanical Watch* Hacker News thread noted. Two habits matter for us: demos exist only to serve the explanation, and he picks the lightest medium that explains — 2D canvas for *Color Spaces*, *Alpha Compositing*, *Exposing Floating Point*; 3D only for spatial subjects (*Moon*, *Mechanical Watch*).

**three.js docs** name the exact failure we measured: "shader compilation stutter, which occurs when rendering an object with a new shader for the first time." The fix ships in the renderer: `compile()` / `compileAsync()` precompile all materials in a scene, with `compileAsync` resolving only when every program reports ready (via `KHR_parallel_shader_compile` where available).

**Bruno Simon** (drivable portfolio, Awwwards Site of the Year 2019) treated payload as a design constraint: all models exported to glTF with Draco compression plus gzip — "all models weighted less than 2Mo… considering the quantity of models" — with invisible low-poly primitives driving physics.

**Noomo** (storytelling case study) built "an automatic ladder of roughly eight quality levels" that "deliberately does not start at maximum quality… it begins somewhere in the middle, measures how the device is actually performing, and then moves up or down," changing "render resolution, anti-aliasing, reflections… in real time." On Noomo Labs they skipped post-processing on the main page and disabled glass geometry the visitor can't see.

**Lusion** (Awwwards case study): "You don't need to do everything real-time" — pre-bake normals, ambient occlusion and illumination into textures; compress baked vertex animation to 16-bit with 11 keyframes instead of 66; ship smaller mobile variants (1,024 vertices vs 4,096).

**Common thread:** pay costs at load or idle, never at first interaction; degrade resolution before dropping content; bake instead of recomputing; choose the cheapest medium that explains.

## 2. Source list (all fetched 2026-11-24)
- three.js docs — `Renderer.compile()` / `compileAsync()` ("shader compilation stutter"): https://threejs.org/docs/
- Bartosz Ciechanowski — interactive essays + archives: https://ciechanow.ski/
- Bruno Simon portfolio write-up (Awwwards Site of the Month, Nov 2019): https://www.awwwards.com/bruno-simon-portfolio-wins-site-of-the-month-november.html
- Noomo — "The Power of Digital Storytelling: Behind the Scenes": https://noomoagency.com/insights/the-power-of-digital-storytelling-website
- Lusion case study (Awwwards Site of the Month May): https://www.awwwards.com/case-study-for-lusion-by-lusion-winner-of-site-of-the-month-may.html

## 3. Ranked top-5 changes for THIS engine (mapped to `perf-audit.md`)

Owners: `engine/fx.js`, `engine/quality.js`, `engine/dev/lab-tree.html` (+ `index.html`), `engine/tree/staging.js`. Measured numbers only, or marked hypothesis.

**#1 — Cap bloom-internal resolution at `devicePixelRatio ≥ 1.5`.** *fx.js (`createStack`: bloom RT sized `size.x*dprCap` with `HalfFloatType` + `samples:4`) + quality.js (tier `renderScale` / DPR-aware `START_TIER`).* **Measured:** +42.04 ms/frame at DPR 2 — 50.37 ms (20 fps) vs 8.33 ms (120 fps) bloom-off, 6.05×, p95 58.4 ms (`fx-bloom-strict.json`). **Expected after:** ~8–10 ms/frame at DPR 2 — *estimate*, bounded by the measured bloom-off @ DPR 2.

**#2 — Pre-warm shaders after `stager.build()`.** *lab-tree.html (+ `index.html`) after the first `stack.render`.* Call `renderer.compile(scene, camera)` once per material state (solid / glass / ghost / dim, incl. all xray variants) and render **one bloom-off direct frame**. **Measured:** first-drill gpu→gpc.2 hitch **45.4 ms** (+2 programs), first bloom-toggle hitch **49.5 ms** (+11 programs), boot longtask **92 ms** with **66 ms** attributed to program compilation (`frame-audit.json`, `boot-profile-lab-tree-t1.json`). **Expected:** both hitches < 17 ms — *hypothesis*; this is exactly what three.js `compile()`/`compileAsync()` exist to prevent.

**#3 — Defer non-critical boot + idle hydration; keep the page-visibility pause.** *lab-tree.html + staging.js.* Dynamic `import()` for `view` / `breadcrumb` / `scenarios` after the first frame; idle-chunk `_buildStagerGeometry` onto `requestIdleCallback`. The existing hidden-tab pause in `quality.js` already matches Noomo/industry practice — keep it. **Measured:** 92 ms boot longtask, first-interactive frame 503 ms (trial 1). **Expected:** first interactive ~250–300 ms — *hypothesis*. *Note on bundling:* 44 modules / 1.15 MB is pleasant, not necessary, for the offline first frame — TTFB 2.5 ms, all fetches parallel, and the measured bottleneck is synchronous **evaluation** (78 ms three.js module eval), not fetch. Don't re-litigate bundling on these localhost numbers; it's a production/real-network task (**UNMEASURED**).

**#4 — Defend geometry/material sharing; budget material variants.** *staging.js + machine/parts.js.* **Measured:** all 48 `sm.*.*` meshes share **1** geometry (`boxGeo` cache); 143 meshes / 47 unique geometries (3.04×); **24 instanced meshes**; draws **51–120**, under a 300 budget; 8.2 ms mean/frame at DPR 1. The 91 cloned materials are by design (per-node tweening), but each material×state combo risks a new program — the bloom-off toggle alone added 11. **Action:** no re-architecture; add a program-count check to QA so variant growth is caught early (Lusion bakes per-variant data once rather than recomputing per frame).

**#5 — Fix the `dprCap` footgun + DPR-aware start tier.** *fx.js (`stack.setSize` silently clamps `pixelRatio` to the construction-time `dprCap` — it reset `renderer.setPixelRatio(2)` to 1, corrupting the first FX run) + quality.js (`START_TIER=3` "balanced" applies `renderScale:1.0` regardless of DPR → on Retina that *is* the measured 50 ms/frame config; ladder recovers in ~1–2 s but users see the jank first).* Also expose `window.__governor` (one line in lab-tree.html). **Expected:** mainly a correctness win (unblocks tuning + tooling); jank avoidance is *hypothesis*.

## 4. Medium hierarchy (when 3D is not explanatory)

Ciechanowski reserves 3D for spatial subjects and uses 2D canvas where the concept is planar. This engine already ships `engine/two-d/` (SVG + 2D canvas). Prefer those for diagrammatic content (memory layout, matmul); reserve the WebGL tree for genuinely spatial structure. Cheapest medium that explains wins.
