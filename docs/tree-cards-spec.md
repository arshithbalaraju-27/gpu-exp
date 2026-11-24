# Tree Cards Spec — Inspector composition during zoom (S8)

**Stream:** `tree-cards` (S8) · **Base:** `29d016a` (main)
**Directive (verbatim):** *"when zooming in on a component take into consideration where the floating cards of information are going."*

The inspector card is part of the zoom choreography, not an overlay that happens after it.
The card must never (a) occlude the component the user zoomed into, (b) land somewhere
different every drill, (c) lag the camera, or (d) shrink to nothing at depth ≥ 3.

---

## 1. Ownership & integration surface

| File | Own / read | Role |
|---|---|---|
| `engine/tree/inspector.js` | **S8 owns (new)** | pure layout math + browser card controller |
| `assets/hud.css` | **S8 owns § "inspector-v2"** (appended, namespaced) | card visuals |
| `engine/dev/lab-cards.html` | **S8 owns (new)** | proving lab (mirrors lab-tree.html, swaps view→inspector) |
| `docs/tree-qa-cards/` | **S8 owns (new)** | screenshot evidence |
| `tests/tree-cards.test.js` | **S8 owns (new)** | pure-math tests, no DOM |
| `engine/tree/view.js`, `staging.js`, `manifest.js` | read-only | data + events |
| `engine/camera-director.js` | read-only (public API) | the camera bias adapter |
| `engine/hud.js` | read-only | status chip conventions, `--hud-*` vars |

**Bridge (no `window.__treeDev` exists on main; none needed):** the stager already exposes
everything the card requires through public page-level surfaces:

- `stager.on('change', ev => ev.node)` — focus changes (fires after the stager's `_flyToNode`).
- `machine.anchorWorld(id, out)` / `machine.anchor(id)` — world positions.
- `manifest` node fields — `anchor`, `anchorPlan{sm,local|base,offset}`, `bind{size,part,from,to}`, `hint{dir,dist,fov}`, `meta.depth`.
- `camera`, `stack.canvas` (aspect + canvas rect), `director` — projection + bias.
- `runScenario(id, ctx)` with `ctx.cycleSink(n)` — the runner's *documented* live-value surface.

### 1.1 The focus-bbox adapter (what S7 would own, and what S8 does today)

**Requested API (for the framing owner, S7):**

```js
// view/staging side (S7):
view.signalInspectorRect(w, h)   // px. Called whenever the reserved rail resizes.
// → the framing owner composes entry poses so the focus node's projected bbox
//   center lands at the rail-free centroid: cx = (V.w − w)/2  (right dock)
//                                                          or (V.w + w)/2  (left dock)
//   i.e. the flight target/position shift laterally by ±w/2 px in screen space.
```

**S8's implementation (inside `engine/tree/inspector.js`, no view.js edit):**

`inspector.signalInspectorRect(w, h)` records the reservation and **returns the lateral NDC
shift** the framing owner should apply. Because that owner does not exist yet, the inspector
also applies the bias itself as a *local fallback*:

1. On every stager `change` event the inspector computes the **settled pose projection** of the
   focus bbox (deterministic: `entryPoseFor(node)` mirrors `stager._flyToNode`'s math —
   `hint.dir·max(hint.dist, r·1.2)`, `fov = hint.fov − 4` — plus `director`-style lateral shift,
   see §4.2) and decides dock side + whether docking alone can satisfy the ≤ 5 % rule.
2. If not, it **supersedes the stager's flight with a corrected one** via the public
   `director.flyTo({position,target,fov}, {duration: sameAsStager})`. The stager's flight was
   issued in the same tick (its `change` fires after `_flyToNode`), so the supersede happens
   within one frame of flight start: the user sees **one seamless flight** to a biased pose —
   the same result S7's native bias would produce. Tag (`director.fly`) ownership is respected
   (the director kills prior flights of its own tag).
3. Guardrails: never supersedes when `director.mode === 'free'` (user is orbiting; the card
   re-docks per-frame instead), never during `setFocusPath`-only changes while a flight is
   mid-air, and it cuts (no flight) under reduced motion.
4. When S7 lands `signalInspectorRect`, the fallback is disabled by passing
   `{ framingBiasOwner: true }` to `createTreeInspector` — a one-line integrator switch.

The lateral world shift for a rail of `w` px at distance `d` with vertical fov `φ` and aspect `a`:

```
worldShift = (w / V.w) · tan(φ/2) · a · d        // translate BOTH position and target
```

(pure export `lateralWorldShiftForRail` — unit-tested; see `tests/tree-cards.test.js`).

---

## 2. Layout rules matrix — depths 0–4

Depths: 0 root (gpu) · 1 GPC/host-cluster/L2/… · 2 SM/child-of-GPC · 3 SMSP partition /
structural SM child · 4 unit (fp32 row, tensor, warp…). All depths use the same card
(width never scales with depth — complaint (d) is dead by construction).

| Depth | Focus bbox on screen (settled pose) | Dock behaviour | Camera bias |
|---|---|---|---|
| 0 root | ~65–100 % of viewport width | rail on the side with the larger free strip; card vertically centered on the die | **yes** — the die is wider than `V.w − rail`; the entry pose is biased so the die centroid lands at the rail-free centroid |
| 1 GPC | ~25–45 % | side with the larger free strip; hysteresis prevents flip-flop | rarely; only if the child sits at a viewport edge (e.g. `hbm.5`) |
| 2 SM | ~15–30 % | largest unoccluded side; card centered on the SM's projected centroid | no |
| 3 partition | ~8–18 % | same rule | no |
| 4 unit | ~3–10 % | same rule; card stays 336 px min-width | no |

**Rule 1 — safe rect per depth.** Every rendered frame, project the focus node's world AABB
(8 corners, cached per node id — the world is static) and:

- free strip (px) on a side = distance from that viewport edge to the focus rect's near edge;
- the card docks on the side whose strip fully contains the card (+16 px breathing);
- if both sides fit → the larger strip wins, **but** a side swap requires the new side to have
  been continuously preferred for **≥ 800 ms** (hysteresis — no flip-flop on camera drift);
- if the focus rect's center projects into the card's docked region (the card would sit *on*
  the focus), the other side is preferred — this falls out of the strip metric;
- **mobile (≤ 820 px or coarse pointer):** no side rails — bottom sheet (§7). The sheet never
  covers the focus: the card's default snap (`peek`) leaves the upper 65 % of the canvas clear,
  and the connector anchors through the remaining gap.

**Rule 2 — no-stacking on focus.** `overlap(card, focus) / area(focus) ≤ 5 %` — *always*.
If neither side satisfies it (focus wider than the free space), the camera bias (§1.1) is
requested/applied. While the camera is in free orbit the bias is never applied; the rule
degrades to "smallest overlap side" and the connector keeps the association legible.

**Rule 3 — composition choreography** (see timings, §6): exit → flight → arrival at ~70 % of
camera travel. Ascend = same choreography (the reversal is the camera's business).

**Rules 4–8** — card content, live values, connector, keyboard, performance: §5–§8.

---

## 3. Pure layout core (exports of `engine/tree/inspector.js`)

No DOM, no THREE types in signatures — plain `{x,y,w,h}` rects. Node-testable.

| Export | Purpose |
|---|---|
| `overlapFraction(a, b)` | `|a∩b| / |b|` (0 for disjoint) |
| `freeStrips(viewport, focus)` | `{left, right}` px free per side |
| `chooseDockSide({viewport, focus, cardSize, currentSide, prefSince, prefSide, now, hysteresisMs=800})` | → `{side, prefSide, prefSince, fits, needsBias}`; picks the larger strip, applies hysteresis for swaps, flags `needsBias` when neither side fits without > 5 % overlap |
| `dockRect(side, viewport, focus, cardSize, safeInsets)` | the card's px rect: vertically centered on the focus rect (clamped to safe insets), flush to the chosen side's margin |
| `lateralWorldShiftForRail(viewportW, railW, fovDeg, aspect, dist)` | world-space lateral shift (§1.1) |
| `arrivalDelayMs(travelMs, reducedMotion)` | `reducedMotion ? 0 : 0.7·travelMs` |
| `nearestSnap / flingSnap(offsetPx, viewportH, velocityPxPerS, snaps)` | bottom-sheet snap math (§7) |
| `connectorLegal(cardRect, titleRect, anchorPt, minTitleDist=16)` | segment-to-rect distance ≥ 16 px test |
| `cardModelFor(node, manifest, narr, scenarios)` | the pure content model (§5) — tested against real MANIFEST data |

Determinism: `chooseDockSide` is a pure function of its args (no wall clock inside; the
caller supplies `now`), so tests are deterministic.

---

## 4. Browser controller — `createTreeInspector(opts)`

```js
const inspector = createTreeInspector({
  parent,            // hud root (pointer-events:none host)
  stager,            // TreeStager (change events + drillIn)
  manifest,          // MANIFEST
  camera,            // THREE.PerspectiveCamera
  canvas,            // the renderer canvas (viewport rect + aspect)
  director,          // CameraDirector (bias fallback)
  machine,           // for anchorWorld + mesh bbox
  reducedMotion,      // boolean (from boot gate)
  mobileQuery,       // matchMedia string, default '(max-width: 820px), (pointer: coarse)'
  scenarioCtx,       // base ctx for runScenario ({machine, flows, states, hud, director})
  framingBiasOwner,  // true → disable local bias fallback (S7 landed)
});
/* API */ // { el, show(nodeId), clear(), dispose(), update(dt),
           //   signalInspectorRect(w,h), setSheetMode(force?),
           //   setLiveValue(key, v), liveState(), side(), metrics() }
```

`metrics()` (QA surface, also exposed as `window.__cardsQA.metrics()` in the lab) returns
`{side, focusRect, cardRect, overlapPct, connector: {visible, from, to}, cameraSpeed,
docked: bool, sheet: bool}` — the non-occlusion evidence is measurable, not eyeballed.

### 4.1 Per-frame loop (rAF, zero allocations)

1. project the cached focus world-AABB corners → focus rect (preallocated `Vector3[8]`);
2. compute camera speed (px-equivalent world units/s, squared distance vs previous pose);
3. re-side with hysteresis (skip while camera speed > threshold — the bbox is mid-flight);
4. write the card's `translate3d` (only when it moved > 0.5 px);
5. update the connector (single SVG path + anchor dot, `d` only when endpoint moved > 0.5 px);
6. flush live values queued via `setLiveValue` (text swaps only, one per frame max).

DOM is written only when content changes (node change, side swap, live value) — never
re-built per frame. The card's glass blur is on the card only (no scene-wide filter layers).

### 4.2 Settled-pose prediction (the bias decision input)

`entryPoseFor(node)` reproduces the stager's flight math read-only:

```
world  = anchorWorld(node.anchor)  or  anchorPlan base+offset / sm+local   (stager §_nodeWorldPos)
r      = bounding radius  (node meshes' Box3 — cached; bind.size; interior type size; fallback 2.0)
dist   = max(hint.dist, 1.2·r)         fov  = hint.fov − 4
pos    = world + normalize(hint.dir)·dist      target = world
```

`predictFocusRect(node)` projects the bbox corners through that pose (no camera mutation).
Drill decisions (side + bias) are made from the **settled** rect — so the card docks where the
camera will be, not where it was (complaint (b)). The live rect still updates per-frame for
drift/orbit.

---

## 5. Card content (state-aware; hidden fields never leave blanks)

Order (directive #4), rendered by `cardModelFor` + one `innerHTML` pass per node:

1. **Role title + instance id** — `roles[node.role].name` (upper-cased eyebrow) +
   instance label (`SM 2.3 · P1`, `GPC 2`, `HBM 2` — derived from the dotted id).
2. **Latency / spec chips** — `narr.numbers` chips (era-qualified, real specs only).
   No numbers → section hidden.
3. **WHY narrative** — `narr.why` paragraphs in an `aria-live=polite` region; the
   in-progress fallback chip when absent (same contract as view.js).
4. **3 factual bullets** — from `ENCYCLOPEDIA` facts for the matching component
   (role→component map), padded from `narr.what`/role tag; hard-capped at 3; hidden when empty.
5. **Scenario buttons** — `narr.scenarios ∩ SCENARIOS`, else catalog entries whose `nodes`
   include the role (real data only — same rule as view.js). Clicking runs
   `runScenario(id, ctx+cycleSink)`; the button reflects active state.
6. **Sibling / next-drill chips** — siblings (roving tabindex, `aria-current` on self) +
   children ("drill ↓" chips). One combined row, `role=group`.
7. **Deep-link** — `narr.links` chapter links.

**Live strip (rule 5)** — pinned section (sticky inside the card, fixed `min-height`,
`font-variant-numeric: tabular-nums`, monospace) so numeric churn can't reflow the card:

```
● warp-issue · CY 512 · 2.0× · [■ stop]
```

- `CY` = the runner's documented `cycleSink(n)` value. For `coalesce-32` / `tiling-traffic`
  that number **is** the transaction count (their defs accumulate transactions into
  `cycle()` — documented in scenarios.js); the label swaps to `TX` there. Label per scenario
  is data-driven (`LIVE_LABEL` map), never invented.
- `active warps` is **not** synthesized: the runner's public handle exposes no warp count, so
  the strip shows what the surface actually provides (cycle/tx + playback state). Honest
  absence beats invented numbers — noted as an S3 follow-up (`runner.onStat`).
- Updates queue through `setLiveValue` and flush at most once per frame (rAF-throttled).

**Depth ≥ 3:** identical sizes — the card never scales with depth (complaint (d)).
Long content scrolls inside `max-height: calc(100vh − 180px)`.

---

## 6. Motion choreography (timings table)

| Phase | Motion | Duration | Easing |
|---|---|---|---|
| drill/ascend `change` | previous card exits: fade + 12 px slide toward its dock edge | **100 ms** | ease-in |
| camera flight | stager's flight (superseded by biased flight when needed) | 1.2 s (0.3 s reduced) | cubicInOut |
| card arrival | content renders + card enters (fade + slide from dock edge) at **70 % of travel** | at `0.7·travel` (840 ms), enter 240 ms | ease-out |
| side swap (steady state) | slide across (transform only) after 800 ms hysteresis | 240 ms | ease |
| connector | hidden while `cameraSpeed > 5 u/s`; fades with card | 160 ms | — |
| reduced motion | **all of the above → instant** (CSS global kill in hud.css does the visual part; JS swaps immediately, arrival delay 0) | 0 | — |

Arrival scheduling uses a **generation token** per drill: a stale timer (user drilled again
before arrival) cancels cleanly; the newer drill owns the choreography.

---

## 7. Mobile bottom sheet (≤ 820 px or coarse pointer)

- The card becomes a bottom sheet: `role=dialog`-style panel anchored to the viewport bottom,
  width 100 %, border-radius top, drag handle centered.
- **Three snap points: peek 35 %, half 65 %, full 95 %** of viewport height
  (`snaps = [0.35, 0.65, 0.95]`, fraction of `viewportH` → px offset).
- Drag: pointer events on the handle; on release, `flingSnap` picks the next snap in the
  velocity's direction when `|v| > 500 px/s`, else `nearestSnap`.
- Keyboard: the handle is a focusable slider-role control — `↑/↓` (or PageUp/PageDown)
  move one snap; Home/End go peek/full. Focus rings visible.
- "Doesn't obscure the canvas where focus is": the default peek keeps the focus centroid
  (projected in the top 65 % at every depth — the stager centers nodes vertically at
  ~45–55 % of the viewport) clear; the connector is disabled in sheet mode when the anchor
  would fall behind the sheet.

## 8. Keyboard map & ARIA

| Key | Context | Action |
|---|---|---|
| `Tab` | page | card is reachable (root `tabindex=0`, `role=complementary`, `aria-label="Component inspector"`) |
| `←`/`→` | sibling chip row | roving-tabindex cycle (focus moves, no drill) |
| `Enter` / `e` | chip or scenario button | drill / run (native buttons; `e` handled on the row) |
| `Tab` | within card | natural order: header → live controls → scenarios → chips → links |
| `↑`/`↓`, PgUp/PgDn, Home/End | sheet handle | snap up/down/ends |
| `Esc` | page (existing binding) | drillOut — the card follows; not stolen by the card |

ARIA decisions: `role=complementary` on the root (not `dialog` on desktop — it never blocks);
`aria-live=polite` on the WHY region only (the card body re-rendering would be too chatty);
live metrics `aria-live=off` (fast churn — the label carries the semantics);
`aria-current=true` on the current sibling chip; chips are real `<button>`s (Enter free);
roving tabindex on the chip group (arrow-key contract above); reduced-motion respected from
the boot gate **and** `matchMedia` (live toggle).

---

## 9. Verification (evidence, not vibes)

- **Node:** `node --import ./engine/dev/register.mjs engine/dev/smoke.mjs` green; `npm test`
  green including new `tests/tree-cards.test.js` (pure math + real-data content model).
- **Playwright-class evidence** (shot-cdp, headless Chrome/SwiftShader) in `docs/tree-qa-cards/`:
  - depths 0→4, inspector present, debug overlay draws the projected focus rect → occlusion
    visible in-pixel; `__cardsQA.metrics()` overlap numbers logged per shot (target ≤ 5 %);
  - connector legal/hidden cases; side-flip (left-dock node: `hbm.5` / `sm.5.0`);
  - reduced-motion instant swap;
  - mobile 390×844: three snaps + keyboard;
  - fps at SM depth + running scenario (selftest) — target ≥ 50 fps on this Mac, regression
    flagged explicitly;
  - honest failures kept alongside successes, plain names.
- **Selftest:** `lab-cards.html?selftest=1` drills 0→4 and back, printing per-depth overlap %,
  side, draw calls, fps — `CARDS SELFTEST PASSED/FAILED …` in console.

---

## 10. Review round R2 — absolute viewport bounds & composed framing (Nov 24 2026)

Manager image-review rejected the first evidence round: *a relative-overlap test cannot
certify camera/HUD frame quality without an absolute viewport-bounds invariant.* This
section is the binding addendum — where it overlaps older text, R2 wins.

### 10.1 Absolute viewport-bounds invariants (mandatory, tested)

The card's **outer bbox** (`getBoundingClientRect` — border-box) must satisfy, at depths 0–4,
at **both 1280×800 and 1600×1000**:

- `left ≥ 16`, `right ≤ viewportW − 16`, `top ≥ 16`, `bottom ≤ viewportH − 16`
- when content needs scroll, the clip area is the card itself (inside the bounds above) and
  the scrollbar is attainable (`overflow-y: auto`; the card is focusable/scrollable)
- **no horizontal content overflow**: `scrollWidth ≤ clientWidth + 1` — long chips must wrap,
  never crop (the R1 rejection showed a 555 px nowrap chip inside a 338 px card → `scrollWidth 571`)
- `.inspector-v2` declares `box-sizing: border-box` explicitly in its own namespace: the
  modeled px rect IS the rendered border box regardless of global rules.

Pure guarantees live in `inspector.js` (`viewportBounds`, `clampCardHeight`,
`focusFreeColumn`); the selftest asserts the live outer rect per depth and prints every
absolute pixel. Overflow is never disguised by cropping tests.

### 10.2 Composed framing (purposeful share, not tiny-in-empty-space)

R2 baselines measured live (pre-fix): depth 1 GPC span **17 %** of the free column, depth 3
partition **21 %** (focus floats tiny in a large empty safe area); depths 0/2 spill off the
left viewport edge (`x = −12.6 / −3.4`) because the bias only cleared the card edge instead
of composing. At 1600×1000 an **unclipped corner projection** produced garbage focus rects
(up to 97× the column) once the camera flew close — corners behind the near plane explode in
NDC and the bias consumers compound the garbage.

The adapter composes the pose itself (S7's authored hint stays the base):

- **Free column** (per dock side, pure `focusFreeColumn`): right dock x ∈ [16, cardLeft − 16],
  left dock x ∈ [cardRight + 16, vw − 16]; y ∈ [SAFE_TOP, vh − SAFE_BOTTOM].
- **Fit (fitting/padding)**: `spanShare = max(w/freeW, h/freeH)` must land in
  **[MIN_SPAN 0.35, 1.0]**. Too big → pull back (≤ 3×); too small → fly closer (floor: never
  nearer than 1.35× the box's max half-extent). Two refinement iterations.
- **Center**: the composed focus centroid lands at the free-column centroid
  (`centroidBiasPx`; dead-zone 24 px applies only when the focus already sits fully inside
  the column) — never at the column's card-adjacent edge.
- **One flight, no tug-of-war**: the composed-pose flight fires **after** the stager's own
  flight (drill 1.2 s + 60 ms, generation-guarded); the stager is never fought mid-air.
  Reduced motion → instant.
- **Frustum-safe projection**: box corners project with near-plane clipping; frames where a
  corner crosses the near plane are flagged `degenerate`, and bias consumers (steady-state
  side swap, tier-2 nudge) refuse to act on them.
- **focusRect semantics** (documented for reviewers): `focusRect` is the screen-space
  silhouette (projected AABB) of the focused node itself — never ancestors, never the parent
  wash. It may visually coexist with other HUD panes; the ≤ 5 % rule governs only the card.
- **HUD collision margins** (asserted in selftest): card bbox vs live-status chip (top),
  narration strip and fps meter (bottom) — no intersection, ≥ 4 px gap. Measured R2 margins:
  25.6 px (status), 7.5 px (fps), 117 px (narration, horizontal) at 1280×800.

### 10.3 WHY text budget (docs/content-bloat-audit.md integration)

`whyFoldFor(paragraphs)` (pure) enforces the audit's progressive-disclosure budgets without
touching S4's data files:

- default body: **≤ 40-word summary** — greedy whole sentences; a word-boundary cut + `…`
  only when a single sentence itself exceeds 40 w (two roles: warp-scheduler 42 w, fp64 46 w)
- optional fold “Why it's built this way”: **≤ 120 words of whole sentences** (greedy,
  original order)
- when the fold excerpts, a nested “full design story” disclosure inside the fold carries the
  **complete original text** — disclosure only, nothing lost, data files untouched
- short WHYs (≤ 120 w): fold == full text, no nested level
- no WHY → pending badge (unchanged); numbers / tradeoffs / facts / links unchanged.

### 10.4 P1 log (for other streams — S8 does NOT fix these)

- **P1 → S7 (staging/materials)**: at depth ≥ 2 the parent GPC's green emissive wash floods
  the frame around the focused SM, reads as “empty bbox” around the focus and muddies the
  composed shot (see rejected `03-depth2-sm23.png`). Materials / emissive scale are
  S7-owned; S8 only logs it.
- **P1 → S4 (narrative)**: roles whose WHY exceeds the audit's 120 w fold budget
  (sm = 230 w, warp-scheduler = 216 w, …) are carried verbatim behind the nested full-story
  disclosure; S8 flags them here rather than editing data.

### 10.5 R2 evidence contract

- Captures `r2-*` in `docs/tree-qa-cards/`: depths 0–4 at **both** 1280×800 and 1600×1000,
  mobile 390×844 snaps, reduced motion — each judged visually, not only asserted.
- Selftest prints per depth: absolute card bbox px, bounds-violation count, spanShare,
  HUD collision gaps, overlap %, live value — plus fps (reported separately: ≥ 50 fps needs
  a real GPU; headless SwiftShader ≈ 30 is recorded, never hidden).
