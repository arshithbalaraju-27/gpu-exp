# Two-D Software Chapter Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild `software.html` as a responsive, accessible 2D interactive CUDA essay whose content and arithmetic come from the shared engine.

**Architecture:** A semantic HTML shell declares stable sections and `data-td` components. `software-model.js` is the Node-safe adapter over corrected content and grid math; `software-page.js` registers thin DOM components and connects only the four landed motion primitives. Page-local CSS handles layout and state while shared `assets/two-d/styles.css` supplies tokens and primitives.

**Tech Stack:** HTML5, CSS, SVG, native ES modules, Node `node:test`; zero runtime dependencies.

**Spec:** `docs/2d-architecture.md` (especially §§3, 4, 5, 6.1, 9.5, 10.4), binding §6.5 from commit `527c161`, and the autonomous S-a worker brief supplied with this task.

## Global Constraints

- Keep `#anatomy`, `#pipeline`, `#qualifiers`, `#grid`, `#spmd`, `#sequence` stable.
- Never modify the protected legacy engine/page/CSS paths listed in the S-a brief.
- Import all educational prose from `engine/data/software-content.js`; import all grid results from `engine/sim/grid-math.js`.
- Use `engine/two-d/core.js`, `motion.js`, `svg.js`, and `deeplink.js`; do not duplicate lifecycle, motion, or component scanning.
- Use only M1 entry-focus, M2 packet-stream, M3 state-morph, and M4 layout-transition. No WebGL, GSAP, or scroll hijacking.
- Honor reduced motion through `engine/boot.js`/`initPage`; Step and all controls remain usable.
- Preserve the reverse-lookup challenge and provide click/tap equivalents for hover explanations.
- §6.5 ownership: this page owns host/device memories, five-beat flow, PCIe tax, and 512-era/1024-modern grid limits. Keep only the existing forward pointer for warps; do not teach occupancy/register files, 2N³/T, or coalescing.
- §6.5 ceilings: hero lead ≤60w; section leads ≤50w; primary card bodies ≤40w; stat captions ≤15w; tooltips ≤25w; annotation/flow click-throughs ≤80w; progressive folds ≤120w. Test each section ID against the actual engine strings it renders.
- Do not copy narrative into HTML/JS wrappers or add prose restating a panel. Longer verbatim engine passages belong in explicitly tested click-through/fold roles, never relabeled as short leads.
- Archive the original page at `archive/software-v1.html` before replacing it.
- Default grid remains 8 blocks × 8 threads = 64; C[5] maps to block 0/thread 5 and C[42] to block 5/thread 2; 64 floats occupy 256 bytes.

---

### Task 1: DOM-Free Software Model

**Files:**
- Create: `engine/two-d/software-model.js`
- Create: `tests/two-d-software.test.js`
- Create: `archive/software-v1.html` (copy of original)
- Create: this plan

**Interfaces:**
- Consumes: `SOFTWARE_REGIONS`, `NVCC_STEPS`, `MEMORY_SEQUENCE`, `QUALIFIERS`, `BUILTINS`, `LIMITS`, `NOTES`, `EXTRA`; all grid-math exports needed by the chapter.
- Produces: `ANN`, `chapterContent()`, `computeGrid(state)`, `reverseLocation(state, target)`, `vectorStorageBytes(state)`, `createFlowState(length)`, `flowStep(state, direction)`, `siliconTopics()`.

- [ ] **Step 1: Archive the original and write failing model tests**

Run `mkdir -p archive && cp software.html archive/software-v1.html`. Tests must import `computeGrid`, assert 64 default threads, C[5]/C[42] reverse locations, 256 bytes, all 11 annotation keys with nonempty fields, seven nvcc steps, five memory beats, and bounded flow navigation.

```js
const grid = computeGrid({ ...GRID_DEFAULTS });
assert.equal(grid.panel.totalText, '64');
assert.deepEqual(reverseLocation({ ...GRID_DEFAULTS }, { i: 42 }), { bx: 5, tx: 2 });
assert.equal(vectorStorageBytes({ ...GRID_DEFAULTS }), 256);
assert.deepEqual(Object.keys(ANN), ['incl','gq','idx','hdecl','mm','cm','h2d','cfg','launch','d2h','free']);
```

- [ ] **Step 2: Run the focused test and confirm the import fails**

Run `node --test tests/two-d-software.test.js`; expected failure: `ERR_MODULE_NOT_FOUND` for `software-model.js`.

- [ ] **Step 3: Implement the minimal model**

```js
export const ANN = SOFTWARE_REGIONS;
export function computeGrid(state = GRID_DEFAULTS) {
  return { grid: gridModel(state), panel: panelModel(state), total: totalThreads(state) };
}
export function reverseLocation(state, target) {
  return state.mode === '2d' ? locate2D(state, target.r, target.c) : locate1D(state, target.i);
}
export function vectorStorageBytes(state) { return totalThreads(state) * 4; }
export function flowStep(state, direction) {
  return { index: Math.max(0, Math.min(state.length - 1, state.index + direction)), length: state.length };
}
```

`chapterContent()` returns the imported arrays/objects without copying their prose; `siliconTopics()` returns the two `siliconLink` records.

- [ ] **Step 4: Run focused and complete tests**

Run `node --test tests/two-d-software.test.js && npm test`; all tests must pass.

- [ ] **Step 5: Commit the tested model checkpoint**

```bash
git add archive/software-v1.html docs/superpowers/plans/2026-11-24-two-d-software.md engine/two-d/software-model.js tests/two-d-software.test.js
git commit -m "two-d-software (S-a): add DOM-free chapter model"
```

---

### Task 2: Semantic Essay And Content Components

**Files:**
- Replace: `software.html`
- Create: `assets/two-d/software.css`
- Create: `engine/two-d/software-page.js`
- Modify: `tests/source-parity.test.js:75-82`
- Modify: `tests/two-d-software.test.js`

**Interfaces:**
- Consumes: Task 1 model and `initPage({ root: document.body })`.
- Produces: registered `chapter-progress`, `annotated-code`, `flow-diagram`, `stat-panel`, `code-fragment`, and `grid-configurator` components; semantic static section shell.

- [ ] **Step 1: Add failing source-structure, per-section word-ceiling, and banned-copy tests**

Assert the six required IDs, `assets/two-d/styles.css`, `assets/two-d/software.css`, module entrypoint, and no prohibited phrases. A section manifest maps every required ID to its exact rendered engine strings and role ceilings: hero 60, anatomy lead `EXTRA[19]` 50 plus source fold `EXTRA[18]` 120, pipeline lead `EXTRA[34]` 50, qualifiers lead `EXTRA[65]` 50, grid lead `EXTRA[85]` 50 plus hierarchy fold `EXTRA[77]` 120, SPMD display fold `EXTRA[94] + EXTRA[95]` 120, and sequence lead `EXTRA[100]` 50. Test all annotation/NVCC/memory details as ≤80w click-throughs, qualifier cards as ≤40w, and folds (including unified memory + streams) as ≤120w. Update only the obsolete software source-parity test to assert delegation through `engine/two-d/software-page.js` and `data-td="grid-configurator"`; defaults remain directly tested against `GRID_DEFAULTS` in the new suite.

- [ ] **Step 2: Run tests and observe the old page fail the new contract**

Run `node --test tests/two-d-software.test.js tests/source-parity.test.js`; expected missing stylesheet/module/component assertions.

- [ ] **Step 3: Replace the page shell and implement content rendering**

Use display hero copy plus a host/device/PCIe SVG launch figure; render all annotations from `ANN`, qualifier cards from `QUALIFIERS`, SPMD built-ins and code fragments from imported content, and both required silicon chips from `siliconLink`. Code uses `<pre><code>`/`textContent`, never string-executed code. Content-bearing HTML fields come only from the trusted data module.

- [ ] **Step 4: Add page-only responsive styling**

Style the essay, wide code/figure zones, annotation detail, qualifier disclosure, flow nodes, stats, grid, narration, and focus/hover states with `--td-*` variables. At ≤720px collapse wide zones, retain 48px transport targets, and avoid fixed heights that clip captions.

- [ ] **Step 5: Run tests and commit**

Run `node --test tests/two-d-software.test.js tests/source-parity.test.js && npm test`, then commit the semantic chapter checkpoint.

```bash
git add software.html assets/two-d/software.css engine/two-d/software-page.js tests/two-d-software.test.js tests/source-parity.test.js
git commit -m "two-d-software (S-a): build semantic 2D essay shell"
```

---

### Task 3: Interactive Grid And Reverse Challenge

**Files:**
- Modify: `engine/two-d/software-page.js`
- Modify: `assets/two-d/software.css`
- Modify: `tests/two-d-software.test.js`

**Interfaces:**
- Consumes: `gridModel`, `panelModel`, `applyMode`, `setModeEffects`, `newGame`, `startGame`, `clickBlock`, `clickThread`, `gameBoxTexts`, `onConfigChange`, tooltip functions, and `layoutShift`.
- Produces: accessible 1D/2D buttons, four sliders, live stats/formula, clickable blocks/threads, focus readout, and complete reverse challenge.

- [ ] **Step 1: Extend model tests for mode normalization and deterministic C[42] challenge**

Assert `applyMode(GRID_DEFAULTS, '2d')` yields `gy=4/by=8`, a fresh game started with `prefer42=true` targets C[42], block 5 advances to thread phase, and thread 2 solves it.

- [ ] **Step 2: Run focused tests before implementing any extra wrapper behavior**

Run `node --test tests/two-d-software.test.js`; any failure identifies a model adapter issue, not a DOM issue.

- [ ] **Step 3: Implement grid DOM rendering and events**

Render from `computeGrid(state)` on every state change. Each block/thread is a native button with an engine-generated accessible label. Hover/focus/click updates the same narration; game clicks call the pure adjudicators. Sliders use `DIM_MIN`/`DIM_MAX`, mode changes call `applyMode`, and M4 `layoutShift` marks grid layout changes.

- [ ] **Step 4: Test arithmetic in Node at least three independent ways**

Run separate `node --input-type=module` snippets for default totals, C[5]/C[42] reverse lookup, and storage/2D indexing. Run `npm test`.

- [ ] **Step 5: Commit the interactive-grid checkpoint**

```bash
git add engine/two-d/software-page.js assets/two-d/software.css tests/two-d-software.test.js
git commit -m "two-d-software (S-a): wire interactive grid and reverse challenge"
```

---

### Task 4: Motion, Transports, And Accessibility

**Files:**
- Modify: `engine/two-d/software-page.js`
- Modify: `assets/two-d/software.css`
- Modify: `tests/two-d-software.test.js`

**Interfaces:**
- Consumes: `focusIn`, `tracePath`/`packetStream`, `morph`, `layoutShift`, and live `ctx.onMotionPref`.
- Produces: M1 section reveals, M2 host/device and sequence packets, M3 annotation/pipeline states, M4 grid changes, Play/Prev/Next/Reset/Step transports.

- [ ] **Step 1: Add flow-state edge tests**

Test Prev at step 0, Next at the final step, Reset to 0, and monotonic Play progression through the model. Confirm nvcc and memory lengths are seven and five respectively.

- [ ] **Step 2: Implement flow and motion adapters**

Previous/Next/Reset synchronously update the active node and narration. Play starts M2 on the active SVG path; Step advances one deterministic beat without autoplay. Annotation selection calls `morph`; visible sections call `focusIn`. A live reduced-motion callback pauses/disposes and rebuilds streams so no old rAF continues after a preference change.

- [ ] **Step 3: Verify accessibility/static constraints**

Every button has an accessible name and visible focus state; live narration uses `aria-live="polite"`; all SVGs have titles/descriptions or are decorative. No extra motion libraries, wheel handlers, or hardcoded JS colors.

- [ ] **Step 4: Run tests and engine smoke**

Run `npm test && node --import ./engine/dev/register.mjs engine/dev/smoke.mjs`; all must pass.

- [ ] **Step 5: Commit the interaction checkpoint**

```bash
git add engine/two-d/software-page.js assets/two-d/software.css tests/two-d-software.test.js
git commit -m "two-d-software (S-a): add four-primitive motion and transports"
```

---

### Task 5: Browser Verification, Screenshots, And Delivery

**Files:**
- Create: `docs/2d-qa/software-desktop.png`
- Create: `docs/2d-qa/software-play-mid.png`
- Create: `docs/2d-qa/software-grid-step3.png`
- Create: `docs/2d-qa/software-reduced.png`
- Create: `docs/2d-qa/software-mobile.png`
- Modify only if a verified defect requires it: chapter-owned HTML/CSS/JS/tests

- [ ] **Step 1: Start the required server and inspect the page**

Run `python3 -m http.server 8211` in the repository. Use `/Users/arshith.balaraju/Desktop/gpu-exp-verify/shot.mjs` when executable; otherwise use browser tooling and record the fallback.

- [ ] **Step 2: Exercise and capture all required states**

At 1280px capture the default page and Play mid-animation. Exercise grid Step three times and capture. Capture reduced-motion static start/end/direction state and 390px mobile. Verify no console errors, horizontal overflow, clipped captions, invisible controls, or duplicate silicon arrows.

- [ ] **Step 3: Run final source and behavior checks**

Run the banned-string grep against `software.html`, confirm both deep links, run `npm test` and engine smoke again, and inspect `git diff --check` plus the changed-file list against the protected-path constraints.

- [ ] **Step 4: Fix only reproduced defects and rerun affected checks**

Any UI fix gets another browser capture and full test run; no claim is based on an earlier screenshot.

- [ ] **Step 5: Create the requested final descriptive commit**

Commit screenshots and any verified fixes with the exact S-a subject/body template from the brief, replacing N with the actual passing test count and noting the `gridModel` adapter and local archive defaults. Leave unrelated legacy files untouched.
