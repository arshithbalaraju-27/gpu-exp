# GPU Explorer — Performance Fixes (measured-first, from `perf-audit.md`)

**Date:** 2026-11-24 · **Branch:** `perf-fixes` (commit `dd23387`, off main `e76d9c4`)
**Scope:** `engine/fx.js`, `engine/quality.js`, new `engine/perf-bootstrap.js`, new
`tests/perf-fixes.test.js`, `docs/engine-api.md`. **No page files touched** — every
consumer (labs, `engine-demo.html`, and the in-flight tree experience) inherits the
fixes through the shared modules. No 3D/geometry rewrites.

Baseline: `docs/perf-audit.md` (merged `e76d9c4`) — 3-trial medians, headful Chrome,
Apple M4 Pro. Post-fix verification: same scripts, same machine, same 3-trial method
(`scripts/perf/fx-bloom-strict.mjs`, `scripts/perf/frame-audit.mjs`), run against this
worktree with `GPU_EXP_ALLOW_HEADFUL=1` in one controlled session.

## What was fixed and why

### 1. Retina bloom/internal-resolution cap + a DPR² sizing bug the audit missed

The audit measured bloom at DPR 2 = **50.37 ms/frame (19.9 fps)** vs bloom-off
**8.33 ms (120 fps)** and recommended capping bloom-internal resolution at 1× device
pixels. Source tracing found the real allocation was *worse* than the audit's model:
`fx.js` passed device-pixel dimensions (`w*pr, h*pr`) into `EffectComposer.setSize()`,
which multiplies by its own internal `_pixelRatio` again — at DPR 2 the composer RT
was **6400×4000** (DPR²), not 3200×2000.

Fix (`fx.js` + `perf-bootstrap.resolveStackSizing`):
- The renderer still draws at device DPR (≤2) — output sharpness is preserved.
- The composer gets **CSS dimensions + its own pixel ratio capped at 1×** on
  high-DPR displays: internal postprocessing = one internal pixel per CSS pixel,
  exactly the audit's recommended end state. Bloom mip chain sizes to `CSS×1`.
- FXAA's resolution uniform now follows the composer's internal size.

Because the internal pipeline at DPR 2 is now *identical* to the measured-fine DPR 1
pipeline (same internal RT, same bloom chain) with only a final 2× upscale of that
same image, the DPR 1 evidence screenshots in `docs/perf-qa/` represent the new
Retina internal look.

### 2. DPR-aware starting tier

`quality.attach` now starts at **tier 2 (medium, bloom off)** when DPR ≥ 1.5, before
the ladder has measured anything — Retina no longer boots into the measured 50 ms
full-DPR bloom config and recovers from it in front of the user. Explicit
`startTier` still overrides; DPR 1 behavior is unchanged (balanced start).

### 3. Live-DPR footgun (`dprCap`) + renderScale compounding

`stack.setSize` no longer silently clamps `pixelRatio` to the construction-time
`dprCap`: a direct `renderer.setPixelRatio(2)` between resizes is now detected and
honored as a live base-DPR override (this footgun corrupted the audit's first FX
run). Tier `renderScale` changes can no longer compound the base DPR, and a
deterministic `stack.setPixelRatio(dpr)` API was added.

### 4. Idle shader prewarm (no page edits)

New `engine/perf-bootstrap.js::prewarmStack`, scheduled once via
`requestIdleCallback` from the **first `governor.frame()`** — every existing page
already calls `stack.render(dt); governor.frame(dt)`, so no page needed editing and
the in-flight S5/S8 streams are unaffected. It:

- compiles **both `transparent` states** of the stager material clones (the audit's
  first-drill +2 programs) — identified by the `userData.baseEmissive` marker;
- compiles for **both the composer render target and the screen target** (different
  program variants — the audit's bloom-toggle +11 programs);
- renders **one direct bloom-off frame**, then repaints with the original bloom state
  in the same task (no visible flash);
- restores every material flag and the render target in a `finally` block — a
  compile failure cannot corrupt scene state. Opt out with `prewarm: false`.

## Mechanism verification (A/B, headless, load-independent)

One-off probe (`deviceScaleFactor: 2`, `lab-tree.html`, 1.5 s after boot), run against
both worktrees via the harness's `GPU_EXP_WORKTREE` override:

| @ DPR 2 | old code (audit worktree) | fixed code (this branch) |
|---|---|---|
| renderer pixel ratio (output) | 2 | 2 — sharpness preserved |
| composer internal ratio | 2 | **1** |
| composer render target | **6400×4000** (DPR² bug, live-confirmed) | **1600×1000** (1× cap) |
| programs after 1.5 s | 22 | **44** (prewarm paid the variant surface at idle) |

The 22→44 program delta is exactly the variant set that previously compiled at
first-drill (+2) and first-bloom-toggle (+11), across both render-target families and
both `transparent` states. No page errors in either boot.

## Measurement trail

- **Run 1 (INVALID):** the first post-fix `fx-bloom-strict` invocation silently served
  the **audit worktree** — `scripts/perf/lib.mjs` hardcodes `WORKTREE` to
  `gpu-exp-tree-perf-audit` (line 23) — so it re-measured the *old* code. Its numbers
  reproduced the baseline (DPR2 bloom 49–52 ms) and are preserved as
  `docs/perf-qa/fx-bloom-strict-invalid-run1.json` for the trail; the audit worktree's
  committed baseline JSON was restored (invalid output stashed there with an
  explanatory message). Footgun noted for S6: always set `GPU_EXP_WORKTREE` when
  reusing the shared perf harness from another worktree.
- Run 1 also re-baselelines the old code under today's machine load (user Chrome +
  Acrobat active): DPR1 bloomOn drifted 8.3→~11 ms while bloomOff stayed pinned at
  8.32 ms (vsync). Absolute times therefore shift with load; the robust signal is the
  **bloomOn − bloomOff delta at DPR 2** (baseline: **42.04 ms**), which load shifts
  equally in both configs.
- **Run 2 (valid):** same script, same 3-trial method, with
  `GPU_EXP_WORKTREE=/Users/arshith.balaraju/Desktop/gpu-exp-perf-fixes`.

## Measured results (post-fix, run 2 — verified)

Same machine/scripts/3-trial method as the baseline; **context classification:** the
merged baseline was captured on a quieter machine; run 1 (old code, today's load)
established that absolute ms drift with background load, so the primary criterion is
the DPR-2 bloomOn − bloomOff delta (baseline **42.04 ms**). Run 2 was itself captured
on a quiet machine and reaches vsync parity in every config, so both absolute and
delta comparisons hold.

| Metric (median, headful Chrome) | baseline (audit) | post-fix (run 2) |
|---|---|---|
| DPR 2 bloom ON, SM level | 50.37 ms / **19.9 fps** | **8.33 ms / 120.1 fps** |
| DPR 2 bloom OFF, SM level | 8.33 ms / 120 fps | 8.32 ms / 120.1 fps |
| **DPR 2 bloom cost (ON − OFF)** | **42.04 ms** | **0.01 ms** |
| DPR 1 bloom ON / OFF | 8.32 / 8.33 ms | 8.32 / 8.32 ms (parity, unchanged) |
| DPR 2 : DPR 1 bloom-ON cost ratio | 6.05× | **1.001×** |
| First bloom toggle: max frame | 49.5 ms | **9.4 ms** |
| First bloom toggle: programs compiled | +11 | **+1** (3/3 identical trials) |
| First drill gpu→gpc.2: max frame | 45.4 ms | **10.3 ms** |
| First drill gpu→gpc.2: programs compiled | +2 | **+1** |
| Deeper drills gpc→sm→part→fp32 | +0 programs, occasional +91.7 ms stall | **+0 programs, max 10.3–10.4 ms, all 5 levels, both trials** |
| DPR 1 ldg-miss scenario, 5 levels × 3 trials | 8.2 ms mean | 8.33 ms mean — no normal-path regression |

Draw calls stay 36–120, inside the 300 budget. Programs sit at 44–46 across all
depths/flips instead of growing at first interaction — the best-practices #4
"program-count QA check" is partially satisfied by inspection here; S6 should pin it.

Evidence: `docs/perf-qa/fx-bloom-strict.json` (12 config trials + 3 toggle trials),
`docs/perf-qa/frame-audit.json` (3 scenario trials × 5 levels + 2 hitch trials),
A/B mechanism probe above, invalid run-1 JSON retained for the trail.

## Tests

`tests/perf-fixes.test.js` — 9 node tests (red-first): Retina start tier, DPR1
unchanged, explicit override, sizing matrix (DPR2/DPR1 × renderScale), live-DPR
reconciliation (override honored, renderScale can't compound, hard cap respected),
prewarm variant/target coverage + state restoration, no-composer path, single-run
cancellation, and the first-frame quality hook. Full suite **452/452** + engine smoke
green on the branch.

## Follow-ups (out of this branch's ownership, not root cause)

- **Boot deferral** (`perf-best-practices.md` #3, 92 ms boot longtask): page-level
  dynamic imports + idle geometry chunking — owned by the pages stream (S5).
- **Program-count QA check** (#4): add a program-count budget assertion to the final
  tree QA mission (S6) so material×state variant growth is caught early.
