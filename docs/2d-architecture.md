# GPU Explorer — 2D Chapter Architecture Spec

> **LEGACY — v0 reference only.** This spec governed the v0 site's five 2D chapter pages
> (`software.html`, `execution.html`, `memory.html`, `matmul.html`, `glossary.html`) and
> its `engine/two-d/` component system. Those pages were removed from the `v2` branch
> (they remain on `main`); the `engine/` tree and the `tests/two-d-*.test.js` parity
> suite are kept in this branch for reference. Several documents this spec cites
> (`docs/2d-visual-playbook.md`, `docs/content-bloat-audit.md`, `docs/rebuild-prompt-v3.md`,
> `docs/content-audit.md` + `content-fixes.json`, `docs/tree-experience-spec.md`) were
> deleted from `main` in the repo-cleanup commit (`1c90ee5`) — recover them from git
> history if needed. **Nothing on the v2 site builds against this file.** The current
> site contract is [`v2-architecture.md`](v2-architecture.md).

**Status:** v1.1, SP2-authored. This is the contract every 2D chapter stream builds against.
Interfaces pinned in §4 and §5 are frozen; streams build to them. Re-read after any compaction.
The required visual-design source is now committed: **`docs/2d-visual-playbook.md`
at `df500fe` (v1)**. §6 also incorporates **`docs/content-bloat-audit.md` (`7a9c7fb`)**.

Honors `docs/rebuild-prompt-v3.md` (content, determinism, colors, offline rules),
`docs/engine-api.md` (existing engine), `docs/content-audit.md` + `docs/content-fixes.json`
(the 43 corrections are law), and `docs/tree-experience-spec.md` (deep-link format,
manifest node IDs, motion vocabulary discipline).

**Required companion:** `docs/2d-visual-playbook.md` is the required, source-cited design
input. §3.8 records the concrete rendering reconciliation; its seven dispatch principles are
included verbatim in every chapter-worker brief. **Never fabricate citations** — the playbook
notes that Ciechanowski's verified reference for this work is "Moon", not CPU/oscilloscope/rocket.

---

## 1. Vision — "3D where it explains, 2D where it teaches"

The tree experience (index/hardware, owned by the parallel tree manager) is where 3D lives:
you fly through a translucent GPU hierarchy, see flows on real geometry traces, and drill
into silicon. The five chapter pages are where **teaching** lives — Ciechanowski-grade
interactive essays that build a mental model step by step, in 2D, with the learner in control.

The principle is division of labor:

| Dimension | Tree (3D) | Chapters (2D) |
|---|---|---|
| **Purpose** | Show the machine — navigate it, see flows on real paths | Teach the concepts — build understanding step by step |
| **Interaction** | Scroll-as-depth, drill, orbit siblings | Read, click to play/step, scrub a phase, reveal on scroll |
| **Rendering** | WebGL, three.js, one canvas | HTML/CSS/SVG, zero WebGL, zero scroll-hijack |
| **Motion** | Camera flight, glass shells, flow waves | Entry-focus reveals, packet streams, state morphs, layout transitions |
| **Numbers** | Same engine/sim engines | Same engine/sim engines — single source of truth |
| **Deep links** | `hardware.html#node=<manifestId>` | `software.html#<section>`, bidirectional with tree |

**The golden rule:** if it cannot be explained, it does not render. Every visual element on
a chapter page must serve a pedagogical purpose — no decorative animation, no lag for its own
sake. A learner should finish a section understanding *why* the concept works the way it does,
not just *that* it was shown to them.

---

## 2. Ownership boundaries

### 2.1 SP2 owns (create/modify freely)

| Path | Description |
|---|---|
| `software.html` | Chapter: the CUDA programming model |
| `execution.html` | Chapter: warps, scheduling, barriers, divergence |
| `memory.html` | Chapter: the memory hierarchy, coalescing, tiling |
| `matmul.html` | Chapter: tiled matrix multiplication (flagship) |
| `glossary.html` | Chapter: term reference + quiz |
| `engine/two-d/**` | Core 2D engine: `core.js`, `motion.js`, `svg.js`, `deeplink.js` |
| `assets/two-d/**` | Shared 2D styles: `styles.css` base + per-page CSS |
| `docs/2d-*` / `docs/two-d/**` | This spec + future 2D docs |
| `tests/two-d-*.test.js` | Deterministic test coverage for 2D components + parity guards |

### 2.2 SP2 must NOT touch (parallel tree manager / shared)

| Path | Owner | Why |
|---|---|---|
| `index.html` | tree S5 | Flagship page, 3D tree experience |
| `hardware.html` | tree S5 | Deep spec reference, 3D tree embedded |
| `engine/tree/**` | tree S1–S4 | Manifest, staging, navigation, scenarios, narrative |
| `engine/machine/**` | tree S1/S3 | 3D geometry, parts, layout, flow system |
| `engine/hud.js` | tree S5 | HUD panels for 3D pages |
| `engine/tree-cards/**` | tree S5 | Tree card components |
| `assets/hud.css` | tree S5 | HUD styling |
| `assets/nav.js` | shared | Page nav injector — semantics must not change |
| `docs/visual-qa/` | user | Untracked user work — never include in merges |

### 2.3 SP2 reads but does NOT edit

| Path | Why read-only |
|---|---|
| `engine/sim/**` (10 modules) | Single source of truth for every number. Import freely; never edit. |
| `engine/data/**` | Corrected verbatim content modules — source all prose from these, not stale page text. |
| `engine/palette.js` | PALETTE/SEM — import colors from here, never hardcode hex. |
| `engine/boot.js` | `prefersReducedMotion()` / `onReducedMotionChange()` — import for reduced-motion gate. |
| `docs/tree-experience-spec.md` | Deep-link format `hardware.html#node=…`, manifest node IDs. |
| `docs/rebuild-prompt-v3.md` | Content/determinism/color/offline law. |
| `docs/content-audit.md` + `content-fixes.json` | The 43 corrections are law — never reintroduce. |

### 2.4 Shared `assets/style.css` — additive only

Only the S-f (core/styles) stream appends a single `/* ===== two-d namespace ===== */` block
at the end of `assets/style.css`, containing all `two-d-*` prefixed classes. No page stream
edits `assets/style.css`. Page-specific CSS goes in `assets/two-d/<page>.css` or the page's
own `<style>` block. This guarantees zero merge conflicts with the tree manager or between
chapter streams.

---

## 3. Global 2D design language

### 3.1 Layout grid

- **Content column:** `max-width: 760px` (prose reading width), centered.
- **Wide interactive zone:** `max-width: 1080px` for diagrams, code, simulators — the page
  widens locally where a visual needs room, then returns to reading width.
- **Full-bleed hero:** 100% width, `min-height: 58vh` on desktop, `42vh` mobile.
- **Section rhythm:** each section is a `<section data-td-section>` with a display-type
  header (Barlow Condensed 800, `2.2rem` desktop / `1.6rem` mobile), a lead paragraph
  (system prose, `1.125rem`, `line-height: 1.7`), then the interactive/content body.
- **Vertical spacing:** `4rem` between sections desktop, `2.5rem` mobile.

### 3.2 Typography

| Role | Family | Weights | Usage |
|---|---|---|---|
| **Display** | Barlow Condensed (vendored woff2 in `assets/fonts/`) | 600, 800 | Section headers, stat numbers, hero title |
| **Prose** | system-ui, -apple-system, sans-serif | 400, 600 | Body text, captions, annotations |
| **Mono** | ui-monospace, SF Mono, Menlo, monospace | 400, 600 | Code, formulas, sim values, labels |

CSS custom properties (set in the `two-d` namespace block):
```css
:root {
  --td-font-display: 'Barlow Condensed', system-ui, sans-serif;
  --td-font-prose: system-ui, -apple-system, sans-serif;
  --td-font-mono: ui-monospace, SF Mono, Menlo, monospace;
}
```

### 3.3 Palette law (from `engine/palette.js` — never hardcode)

| Token | Hex | Semantic |
|---|---|---|
| `--td-green` / `SEM.compute` | `#76b900` | compute / CUDA cores |
| `--td-cyan` / `SEM.data` | `#35d0ff` | data / memory paths |
| `--td-amber` / `SEM.special` | `#ffb454` | special units (tensor cores, SFU) |
| `--td-magenta` / `SEM.control` | `#ff4d9e` | control (schedulers, dispatch, barriers) |
| `--td-violet` / `SEM.host` | `#a78bfa` | host / CPU side |
| `--td-red` / `SEM.stall` | `#ff5d5d` | stalls, hazards, bad patterns |
| `--td-ink` | `#e8eef7` | primary text |
| `--td-bg` | `#07090d` | page base |
| `--td-bg2` | `#0b1017` | panel base |
| `--td-line` | `#1b2735` | hairline borders |

All colors in chapter pages come from `engine/palette.js` (imported in JS) or the
`--td-*` CSS custom properties (which mirror `PALETTE` exactly). **Never introduce a
hex literal not in this table.** The `dim()` helper from palette.js produces desaturated
variants for inactive/desaturated states.

### 3.4 Motion primitives (exactly four — no others)

Every animation on a chapter page is recognizably one of these four primitives. This
discipline mirrors the tree spec's "motion vocabulary" rule (§4.2 of tree-experience-spec).

| # | Primitive | What it does | When |
|---|---|---|---|
| **M1** | **entry-focus** | A section or element fades + slides up into view when it enters the viewport (IntersectionObserver), then settles. Other elements dim slightly while one is in focus. | Scroll-driven reveals — the primary reading rhythm |
| **M2** | **packet-stream** | A colored pulse (SVG circle or CSS-animated element) travels along a path/trace, representing data flow. Speed = proportional to a real cycle count from engine/sim. Color = semantic. | Memory journey, coalescing, host→device transfer, tiling traffic |
| **M3** | **state-morph** | A visual element transitions between states (e.g. a warp row lights up lane-by-lane, a barrier sweeps across threads, a bank conflict serializes). CSS transition or SVG attribute tween, 200–400ms eased. | Scheduler issue, barrier sweep, divergence lanes, bank conflicts |
| **M4** | **layout-transition** | A layout restructures (e.g. grid→block→thread zoom, matrix tiling reorganizes, pyramid layers expand). CSS grid/transform transition, 300–500ms eased. | Grid configurator, matmul tiling, memory pyramid |

**No other motion forms.** No scroll-hijack, no GSAP, no parallax, no free-floating particles.
Transport controls (Play/Step/Reset) drive M2–M4; scrolling drives M1 only.

### 3.5 Scroll-scrub policy

- **Scroll = reveal only (M1).** Scrolling down the page reveals sections via IntersectionObserver
  + CSS transitions. Scrolling up re-conceals (optional) or leaves them visible.
- **Scroll NEVER hijacks the page.** No `scrollTo`, no `overflow: hidden` on body, no
  scroll-linked animations that fight the user's scroll position. The user's scroll position
  is always theirs.
- **Interactives are click-driven.** Play/Step/Reset buttons advance M2–M4. A scrubber
  (range input) may exist for phase-players (matmul), but it is a UI control, not scroll-linked.

### 3.6 Reduced-motion contract

Import `prefersReducedMotion` from `engine/boot.js` (DOM-guarded, importable in Node).

| Primitive | Default | Reduced-motion |
|---|---|---|
| M1 entry-focus | fade + slide up, 400ms | instant appear (no slide, no fade delay) |
| M2 packet-stream | animated pulse traveling | show start + end state statically; a static arrow indicates direction |
| M3 state-morph | tweened 200–400ms | instant state swap (crossfade ≤150ms only) |
| M4 layout-transition | tweened 300–500ms | instant layout swap (crossfade ≤150ms only) |

Transport controls (Play/Step/Reset) always work under reduced-motion — **Step is the primary
mode**. `onReducedMotionChange(cb)` re-checks live; if the user toggles reduced-motion mid-session,
running animations cut to their end state immediately.

### 3.7 Mobile contract (≤720px)

- Content column stays `760px → 100% - 2×16px padding`.
- Wide interactive zones collapse to single column; multi-column grids stack.
- SVG diagrams scale to `width: 100%; height: auto` with `viewBox` preserving aspect ratio.
- Captions never clip: `font-size: 0.8rem` minimum, `word-wrap: break-word`.
- Touch targets ≥44×44px. Transport buttons enlarge to `48px` height.
- No hover-dependent interactions — every hover state has a tap equivalent.
- Tested at 390px width (iPhone 14 Pro) and 1280px width (desktop).

### 3.8 Playbook reconciliation (`df500fe`, binding)

The committed `docs/2d-visual-playbook.md` confirms and refines the defaults in this spec:

- **No load-time motion:** the hero is static on load; only a scroll-triggered M1 reveal (fade
  plus at most 24px of travel) may run. Play/Step/scrub state must never inject a running
  animation before the learner asks for it.
- **One play-loop per idea, then compare tallies:** `transaction-merge` uses grey ghost bars
  for fetched-but-unused bytes plus the live 1/2/4/32 + util% tally; `warp-strip` and
  `cycle-counter` pair live state with totals; `matrix-phase-player` retains phase tallies
  and persistent chips. The scrubber is the matmul flagship's primary control; Step remains
  one engine tick and every Play-reachable state is Step-reachable.
- **Small movers retain evidence:** arrows and persistent end markers mark travel; ghost
  bars/lanes record completed states. No packet may vanish past a viewBox with no trace.
- **Local containment at ≤720px:** wrap, scale, or locally scroll dense grids before permitting
  `overflow:auto` on a segment/code fallback. Never hide whole-page overflow with a global
  `overflow-x:hidden` rule. Document `scrollWidth > innerWidth` is a rendering defect.
- **Content before component labels:** chapter labels use a local teal role accent and reduced
  letterspacing, not a distracting gradient. Display/prose/mono follows the existing §3.2
  pairing (Barlow Condensed 600/800, system-ui, mono data/numerals).
- **Real verification:** any changed pattern receives a 1280px and 390px before/after read;
  interactions require reduced-motion and keyboard evidence too. This is not satisfied by a
  headless HTTP 200 or a test count alone.

### 3.9 Annotation channels, unresolved channel bindings

The §5 component names remain `annotated-code` and `code-fragment`. That binding is not an
invitation to mint a thirteenth component: **LMB** (a lift/morph border treatment around the
active pointer target) and **RevealMorph** (a shaped crossfade grouping source and explanation)
are permitted implementations of M3 state-morph inside `annotated-code`, never additional
motion verbs or mandatory chrome. They are appropriate only when the selected source span and
explanation have a genuine grouping relationship; the default remains simultaneous
source+explanation ink with no surrounding presentation-cost animation.

The `code-fragment` active-focus mode is **`stage:border`**: use a border to communicate a real
selected/scale-confidence state, with text and `aria-pressed`/equivalent state, not a border
just to make a token look clickable. Color never carries a category alone.

Annotation color roles are distinct: **memory/data = cyan; compute/FMA = green;
indexing/identity = amber**. `c-idx` is the indexing annotation class (not a black-ink default);
`c-mem` is cyan; `c-fma` is green. Reuse these existing role classes in `annotated-code`
without filling the background. The active source outline is `1px`; inactive text in the local
annotation family has `300` weight; selected source remains visibly semantic ink, never
transparent to ink below `.25` opacity or `.35` ink mix. White/bright ink must not sit on more
than ~20% accent fill. The outline may not shift the code layout. The explanation appears
simultaneously; color is provisional grouping until architecture, not an invitation to replace
a correct data trace with unrelated emphasis. Tree/SVG semantic classes follow this discipline
too, but sibling-visible data flows retain their existing trace colors rather than adopting
annotation emphasis.

---

## 4. Core engine API — `engine/two-d/` (pinned, S-f builds)

These four modules are the foundation every chapter page imports. **Frozen interfaces.**

### 4.1 `engine/two-d/core.js`

```js
// DOM-free model logic + thin wiring, same discipline as engine/sim.
// Importable in Node for tests.

/** Initialize a 2D chapter page: scan components, wire observers, apply motion prefs. */
export function initPage(opts?: {
  root?: HTMLElement,       // default document.body
  reducedMotion?: boolean,  // default boot.prefersReducedMotion()
}): PageHandle;

export interface PageHandle {
  reveal(el: HTMLElement): void;              // manually trigger entry-focus on an element
  registerComponent(name: string, init: (el: HTMLElement, ctx: ComponentCtx) => void): void;
  scanComponents(root?: HTMLElement): void;   // find all [data-td] elements and init them
  reducedMotion: boolean;
  onMotionPref(cb: (reduced: boolean) => void): () => void;  // unsubscribe
  dispose(): void;
}

/** Register a named component initializer (called before scanComponents). */
export function registerComponent(name: string, init: ComponentInit): void;

/** Component initializer receives the element and a shared context. */
export interface ComponentCtx {
  reducedMotion: boolean;
  onMotionPref(cb: (reduced: boolean) => void): () => void;
  palette: typeof import('../palette.js').PALETTE;
  sem: typeof import('../palette.js').SEM;
  dim: typeof import('../palette.js').dim;
}
```

**DOM contract:** every interactive element carries `data-td="<componentName>"`. On `initPage`
→ `scanComponents`, the core finds each `[data-td]` element and calls the registered initializer
for that component name. The initializer reads additional `data-td-*` attributes for configuration
(e.g. `data-td-source="engine/sim/scheduler-engine#step"`, `data-td-step="3"`).

### 4.2 `engine/two-d/motion.js`

```js
/** M2: animate a packet along an SVG path or between two points. */
export function packetStream(opts: {
  path: SVGPathElement | { from: {x,y}, to: {x,y} },
  color: string,              // from palette
  duration?: number,          // ms; default proportional to a cycle count
  reducedMotion?: boolean,    // default false
  onComplete?: () => void,
}): StreamHandle;

export interface StreamHandle {
  play(): void;
  pause(): void;
  step(n?: number): void;     // advance n packets (default 1)
  reset(): void;
  dispose(): void;
}

/** M3: morph an element between states via CSS class toggling + transition. */
export function morph(el: HTMLElement, toState: string, opts?: {
  duration?: number,          // ms, default 300
  reducedMotion?: boolean,
}): void;

/** M1: entry-focus reveal on an element (IntersectionObserver-driven). */
export function focusIn(el: HTMLElement, opts?: {
  threshold?: number,         // default 0.15
  once?: boolean,             // default true (reveal once)
  reducedMotion?: boolean,
}): () => void;  // returns unsubscribe

/** M4: layout transition between two grid/flex configs. */
export function layoutShift(el: HTMLElement, toClass: string, opts?: {
  duration?: number,          // default 400
  reducedMotion?: boolean,
}): void;
```

### 4.3 `engine/two-d/svg.js`

```js
/** Get the total length of an SVG path (for packet-stream positioning). */
export function pathLength(path: SVGPathElement): number;

/** Get the {x, y} point at fraction t (0..1) along an SVG path. */
export function pathPointAt(path: SVGPathElement, t: number): { x: number, y: number };

/** Trace a path with a moving dot (M2 helper for SVG-based diagrams). */
export function tracePath(path: SVGPathElement, opts: {
  color: string,
  duration?: number,
  reducedMotion?: boolean,
  onTick?: (t: number, point: {x,y}) => void,
  onComplete?: () => void,
}): StreamHandle;
```

### 4.4 `engine/two-d/deeplink.js`

```js
/** Map of chapter topic keys → tree manifest node IDs (≤2 per topic). */
export const SILICON_LINKS: Record<string, string[]> = {
  // software.html
  'hostif.cmd':           ['hostif.cmd'],
  'hostif.copy':          ['hostif.copy'],
  // execution.html
  'sm.scheduler':         ['sm.2.3.sched.0'],
  'sm.warp-divergence':   ['sm.2.3.part.1.fp32.warp'],
  'sm.barrier':           ['sm.2.3.smem'],
  // memory.html
  'hbm.stack':            ['hbm.2'],
  'l2.slice':             ['l2.0'],
  'sm.shared-mem-banks':  ['sm.2.3.smem.banks'],
  // matmul.html
  'sm.fma':               ['sm.2.3.part.1.fp32'],
  'sm.tiles':             ['sm.2.3.smem'],
  // glossary.html — optional, no deep links required
};

/** Generate a "see it on silicon" link to the 3D tree. */
export function siliconLink(topicKey: string): {
  href: string,       // 'hardware.html#node=sm.2.3.sched.0'
  label: string,      // 'See it on silicon →'
} | null;
```

**Deep-link contract (§7 of tree-experience-spec):** the link navigates to
`hardware.html#node=<manifestNodeId>`. The tree manager's `engine/pages/tree-experience.js`
reads the `#node=` fragment and focuses that node. Chapter pages render this as a small
navigation chip (border, semantic color, `→` glyph), NOT an inline mini-tree. Max 1–2 per
chapter topic. The chip says "See it on silicon →" — minimal, purposeful.

---

## 5. Component catalogue

Each component is a reusable `<data-td="name">` element with a DOM contract, CSS classes
(`two-d-<name>`), a JS initializer (registered in `engine/two-d/core.js`), and a data source
(from `engine/sim/**` or `engine/data/**`). Components are DOM-free in their model logic
(Node-testable) with thin DOM wiring, same discipline as engine/sim.

### 5.1 `<annotated-code>` (M1 + click)

**Purpose:** A code listing where clicking a highlighted token reveals an annotation card
explaining what it means. The software.html `.ann`/`.anno-card` pattern, upgraded.

**DOM contract:**
```html
<div data-td="annotated-code" data-td-source="engine/data/software-content.js#ANN">
  <pre><code>
    <span class="two-d-ann" data-td-ann="0">__global__</span> void vecAdd(...) {
      ...
    }
  </code></pre>
  <aside class="two-d-anno-card" data-td-anno-target></aside>
</div>
```

**Data:** annotations array from `engine/data/software-content.js` (corrected prose).

**Behavior:** click `.two-d-ann` → annotation card updates with that entry's text + era tag.
First annotation open by default. Keyboard: Tab to token, Enter to select.

### 5.2 `<flow-diagram>` (M2)

**Purpose:** An SVG diagram with animated packets traveling along paths, representing data flow.
Replaces the software.html sequence diagram and memory.html journey.

**DOM contract:**
```html
<div data-td="flow-diagram" data-td-source="engine/sim/memory-cost-model#journey">
  <svg viewBox="0 0 800 300">
    <path class="two-d-trace" data-td-trace="host-to-device" d="M50,150 L350,150" />
    <path class="two-d-trace" data-td-trace="l2-to-hbm" d="M350,150 L600,150 L600,250" />
  </svg>
  <div class="two-d-controls">
    <button data-td-action="play">▶</button>
    <button data-td-action="step">▶|</button>
    <button data-td-action="reset">↺</button>
  </div>
</div>
```

**Data:** path metadata (latency, color, label) from the sim engine. Packet speed proportional
to real cycle count. Numbers displayed = engine output exactly (parity).

### 5.3 `<cycle-counter>` (M3)

**Purpose:** A digital cycle counter that ticks as a scenario plays, showing the real cycle count
from the sim engine. Replaces the execution.html scheduler cycle display.

**DOM contract:**
```html
<div data-td="cycle-counter" data-td-source="engine/sim/scheduler-engine#step">
  <span class="two-d-cycle-value" data-td-cycle>0</span>
  <span class="two-d-cycle-label">cycles</span>
</div>
```

**Behavior:** binds to a sim engine's step function. On play, increments. On step, +1. On reset, 0.
The displayed number is the engine's real cycle count — never invented.

### 5.4 `<warp-strip>` (M3)

**Purpose:** A 32-lane row that lights up lane-by-lane when an instruction issues. Replaces
execution.html's warp bar. Shows warp=32, one instruction per clock.

**DOM contract:**
```html
<div data-td="warp-strip" data-td-source="engine/sim/scheduler-engine">
  <div class="two-d-warp-lanes">
    <!-- 32 lane divs generated by JS -->
  </div>
  <div class="two-d-warp-state" data-td-warp-state>READY</div>
</div>
```

**Behavior:** Play → lanes light green (SEM.compute) in sequence (state-morph). Step → one lane.
Divergence mode → lanes split into path-A/path-B colors. Reset → all dim.

### 5.5 `<transaction-merge>` (M2 + M3)

**Purpose:** Shows 32 lane-requests merging into 1–32 transaction bars at a memory boundary.
Replaces memory.html's coalescing demo. The merge is the visual heart of the coalescing lesson.

**DOM contract:**
```html
<div data-td="transaction-merge" data-td-source="engine/sim/coalescing-model">
  <svg class="two-d-merge-svg" viewBox="0 0 600 300">
    <!-- 32 request rays, merging into transaction bars -->
  </svg>
  <div class="two-d-pattern-selector">
    <button data-td-pattern="0">Consecutive</button>
    <button data-td-pattern="1">Stride-2</button>
    <button data-td-pattern="2">Stride-4</button>
    <button data-td-pattern="3">Scattered</button>
  </div>
  <div class="two-d-stat" data-td-stat="transactions">1</div>
  <div class="two-d-stat" data-td-stat="util">100%</div>
</div>
```

**Data:** 4 patterns from `coalescing-model.js`: transactions 1/2/4/32, util 100/50/25/3.1%.
Parity-pinned. Grey ghost bars for fetched-but-unused bytes in scattered pattern.

### 5.6 `<memory-pyramid>` (M4)

**Purpose:** The memory hierarchy as an expandable pyramid: registers → shared → L2 → DRAM.
Each layer shows capacity, latency, and scope. Replaces memory.html's hierarchy table.

**DOM contract:**
```html
<div data-td="memory-pyramid" data-td-source="engine/data/memory-content.js#LEVELS">
  <div class="two-d-pyramid-layer" data-td-layer="reg">...</div>
  <div class="two-d-pyramid-layer" data-td-layer="shared">...</div>
  <div class="two-d-pyramid-layer" data-td-layer="l2">...</div>
  <div class="two-d-pyramid-layer" data-td-layer="dram">...</div>
</div>
```

**Behavior:** click a layer → it expands (layout-transition M4) to show detail. A packet-stream
(M2) can animate a load traveling down the pyramid and back. Latency numbers from the corrected
ladder: registers ~1, shared/L1 ~30, L2 ~200–250, DRAM ~500–600.

### 5.7 `<barrier-sweep>` (M3)

**Purpose:** `__syncthreads()` visualized: threads arrive at a barrier, the barrier sweeps
across, and release happens at t69 (deterministic sine jitter from `barrier-engine.js`).

**DOM contract:**
```html
<div data-td="barrier-sweep" data-td-source="engine/sim/barrier-engine">
  <svg class="two-d-barrier-svg"><!-- thread dots + sweep line --></svg>
  <div class="two-d-controls">...</div>
</div>
```

**Data:** arrival pattern + release at t69 from `BARRIER_NARRATION` / barrier-engine. Parity-pinned.

### 5.8 `<divergence-lanes>` (M3)

**Purpose:** A warp splitting into path-A/path-B branches, executing serially, then reconverging.
Shows the cost of branch divergence (burn 0/0/1/2/2 from `divergence-model.js`).

**DOM contract:**
```html
<div data-td="divergence-lanes" data-td-source="engine/sim/divergence-model">
  <div class="two-d-divergence-grid"><!-- 32 lanes, colored by path --></div>
</div>
```

**Data:** burn sequence 0/0/1/2/2 from `DIVERGENCE_NARRATION` / divergence-model. Parity-pinned.

### 5.9 `<matrix-phase-player>` (M2 + M3 + M4) — flagship component

**Purpose:** The matmul tiling walkthrough as a phase-player: the learner scrubs through phases
(naive → tiled → compute), watching the matrix fill in, tile loads, and FMAs execute. This is
the centerpiece of the flagship matmul page.

**DOM contract:**
```html
<div data-td="matrix-phase-player" data-td-source="engine/sim/matmul-engine">
  <div class="two-d-matrix-grid"><!-- A, B, C matrix cells --></div>
  <input type="range" class="two-d-phase-scrubber" min="0" max="4" value="0" />
  <div class="two-d-phase-label" data-td-phase-label></div>
  <div class="two-d-stats">
    <span data-td-stat="loads">0</span> loads
    <span data-td-stat="fmas">0</span> FMAs
    <span data-td-stat="shared-reads">0</span> shared reads
  </div>
</div>
```

**Data:** A[32][3]=35, B[2][23]=−19, product −665, C[32][23]=786,050. 20 loads / 100 FMAs /
200 shared reads. 2,000,000 vs 200,000 traffic. All from `matmul-engine.js`. **Do not "fix"
any of this arithmetic — it is all correct** (content-audit verification).

### 5.10 `<code-fragment>` (M1)

**Purpose:** A syntax-highlighted code snippet with inline annotations and an optional
"what changed" diff view. Lighter than `<annotated-code>` — for short snippets, not full listings.

**DOM contract:**
```html
<div data-td="code-fragment" data-td-source="engine/data/software-content.js#SNIPPETS">
  <pre><code>...</code></pre>
</div>
```

### 5.11 `<stat-panel>` (static + M3)

**Purpose:** A row of stat cards showing key numbers (grid dims, block size, warps, etc.).
Numbers update live when a connected interactive plays.

**DOM contract:**
```html
<div data-td="stat-panel" data-td-source="engine/sim/grid-math#computeGrid">
  <div class="two-d-stat-card">
    <span class="two-d-stat-label">Blocks</span>
    <span class="two-d-stat-value" data-td-stat="blocks">8</span>
  </div>
  ...
</div>
```

**Data:** every stat carries `data-source="engine/sim/<module>#<export>"` for QA traceability.

### 5.12 `<chapter-progress>` (M1)

**Purpose:** A top-of-page progress bar showing reading position through the chapter. Not a
scroll-hijack — it reflects scroll position, it does not control it.

**DOM contract:**
```html
<div data-td="chapter-progress" class="two-d-progress-bar">
  <div class="two-d-progress-fill"></div>
</div>
```

**Behavior:** `scroll` listener updates fill width = `% of page scrolled`. Reduced-motion: no
transition on the fill, instant update.

### 5.13 `<chapter-quiz>` (static + M3)

**Purpose:** End-of-chapter quiz with question cards, selectable answers, and immediate
feedback (correct/incorrect with why-text). Replaces glossary.html's quiz.

**DOM contract:**
```html
<div data-td="chapter-quiz" data-td-source="engine/data/glossary-data.js#QUIZ">
  <div class="two-d-quiz-card" data-td-question="0">
    <p class="two-d-quiz-q">...</p>
    <button class="two-d-quiz-opt" data-td-answer="0">...</button>
    ...
    <div class="two-d-quiz-feedback" data-td-feedback></div>
  </div>
</div>
```

**Data:** quiz Q&A from `engine/data/glossary-data.js` (corrected). Why-text must teach the right
formula (audit finding: Q9's why-text explained a different formula — must be fixed).

---

## 6. Content law — the non-negotiables

### 6.1 The 43 corrections are law

`docs/content-audit.md` documents 44 findings (14 wrong, 28 imprecise, 2 unclear); 43 are
accepted corrections in `docs/content-fixes.json`. **Never reintroduce any corrected string.**
Page streams must:

1. Source all prose from `engine/data/**` content modules (which have corrections applied by
   the tree manager's S4 stream), NOT from stale page text.
2. Add `tests/two-d-*.test.js` guards asserting 0 occurrences of audited-out strings.

**Banned strings (non-exhaustive — see content-fixes.json for the full list):**
- `"960 GB/s"` (fabricated; book says GT200 ~150 GB/s, G80 86.4 GB/s)
- `"The book's analogy"` for the mall/friends barrier analogy (fabricated attribution)
- `"1024 threads (1st-ed era)"` (backwards — book says 512; 1024 is Fermi+)
- `"31/32 of a sector"` (wrong — 7/8 of a 32B sector; 31/32 of a 128B line)
- `"~20 cycles"` for register latency (wrong — registers ~1 cycle)
- `"16,384 registers"` attributed to G80 (wrong — G80 has 8,192; 16,384 is GT200)
- `"G80/GT200 (compute 1.0–1.1)"` for coalescing rules (wrong — GT200 is CC 1.3)
- `"G80 · 2008"` (wrong — G80 shipped late 2006)
- `"2N³ of them"` for FMA count (wrong — FMAs = N³; 2N³ is FLOPs)

### 6.2 Engine/sim parity — every number ties to a sim module

Every number displayed on a chapter page must come from an `engine/sim/**` module or an
`engine/data/**` content module. **No hand-tuned numbers.** Each page stream must spot-check
≥3 parity numbers against engine modules in node snippets (e.g.
`node -e "import('./engine/sim/matmul-engine.js').then(m => console.log(m.computeTile(10,10,10))"`).

**Key parity numbers (already verified — do not "fix"):**
- matmul: C[32][23]=786,050; A[32][3]=35, B[2][23]=−19, product −665; 20 loads/100 FMAs/200
  shared reads; 2,000,000 vs 200,000 traffic
- barrier: release at t69 (deterministic sine jitter)
- divergence: burn 0/0/1/2/2
- scheduler: LAT=20, LCG seed 1234, red util <35%
- coalescing: 1/2/4/32 transactions (100/50/25/3.1% util)
- memory journey: best 30 vs worst 19,492 cycles
- bank conflict: stride-2 → 2-way conflict
- traffic: CGMA 1.0 → 21.6 of 367 GFLOPS (book §5.1)

### 6.3 The `fmt` gotcha

Two `fmt` functions differ across sim modules:
- `matmul-engine.js`: `fmt(n) = n.toLocaleString('en-US')` (no rounding)
- `traffic-math.js`: `fmt(n) = Math.round(n).toLocaleString('en-US')`

The barrel (`engine/sim/index.js`) exports them as `matmulFmt` and `trafficFmt`. **Bare `fmt`
is intentionally absent** from the barrel (ambiguous star-export). Import from the specific
module when needed. Similarly, `NARRATION` is aliased as `BARRIER_NARRATION` /
`DIVERGENCE_NARRATION` in the barrel.

### 6.4 Latency ladder (standardized per audit cross-page issue #1)

Registers ~1 cycle → shared/L1 ~30 → L2 ~200–250 → DRAM ~500–600. Every chapter page references
this ladder consistently. Shared-memory latency is ~30 (not ~20 or ~10×); the shared-vs-DRAM
ratio is ~16–20×.

### 6.5 Content bloat budgets and concept ownership (BINDING — audit ses_df3844cd3ffem6NUjseBDgtJVM)

See `docs/content-bloat-audit.md`. The site carries ~22k words of page content; 15–20% is
cuttable cross-page restatement. These budgets are design requirements, not optional polish.

#### 6.5.1 Word budgets (per element)

| Element | Budget |
|---|---|
| Hero lead | ≤60 words, on-task (not marketing) |
| Section lead | ≤50 words |
| Annotation/card primary body | ≤40 words |
| Stat caption | ≤15 words |
| Tooltip | ≤25 words |
| Click-through secondary (term x-detail, encyclopedia entry) | ≤80 words, sourced verbatim from engine/data |
| Progressive "go deeper"/"why designed this way" fold | ≤120 words |

Enforce via **per-section-ID word-ceiling guard tests** in `tests/two-d-*.test.js` — measured
at build/test time, not by eyeballing. Where prose is injected from `engine/data` at runtime,
the test asserts against the content-module strings the page renders.

#### 6.5.2 Concept ownership (one canonical home; others callback + deep link)

| Concept | Canonical owner | Other pages |
|---|---|---|
| **Warp=32 + hardware slicing** | execution.html | chip/label + link (software's forward-pointer is the model; index/memory/glossary reduce to callback) |
| **Register file / occupancy / latency hiding** | hardware.html (tree side) | execution keeps ONE linking card (not two restatements); matmul keeps only the tiling-residency consequence; memory spills local only |
| **Host/device two memories + five-beat + PCIe tax** | software.html | index journey + tree narration keep visual/role; matmul's launch setup links back |
| **2N³→2N³/T derivation** | memory.html | matmul owns payoff TABLE only (callback ≤80w: "Tiling buys a factor of T… derivation: memory page →"); pinned numbers stay verbatim |
| **Coalescing** | memory.html#coalescing | hardware/matmul/index use chip labels + deep link; keep the simulators |
| **Grid limits (512 era / 1024 modern)** | software.html configurator | execution/hardware/glossary crosslink rather than restate |

Rules:
1. Only ONE narrative owns the deep WHY for a concept; elsewhere: one-sentence callback + deep link.
2. The deep silicon WHY lives in the tree narrative — 2D chapters link to it ("See it on silicon →")
   rather than retelling silicon tradeoffs.
3. Source all narrative from `engine/data` verbatim; **DELETE inline prose copies** during the
   rebuild; do NOT add new wrapper-prose restating panel content.
4. Do not thin essential teaching blindly — cut restatement, not instruction.

---

## 7. Deep-link contract with the tree

### 7.1 Direction: chapter → tree ("See it on silicon")

Each chapter topic may include ≤1–2 "See it on silicon →" chips linking to the 3D tree.
The chip navigates to `hardware.html#node=<manifestNodeId>`, where the tree focuses that node.

**Deep-link map (tree spec §1.3 node IDs, ≤2 per topic):**

| Chapter | Topic key | Manifest node ID(s) | What the learner sees in 3D |
|---|---|---|---|
| software | `hostif.cmd` | `hostif.cmd` | Command processor (GigaThread engine) |
| software | `hostif.copy` | `hostif.copy` | Copy engine (DMA) |
| execution | `sm.scheduler` | `sm.2.3.sched.0` | Warp scheduler in SM 2.3 |
| execution | `sm.warp-divergence` | `sm.2.3.part.1.fp32.warp` | 32-lane warp row |
| execution | `sm.barrier` | `sm.2.3.smem` | Shared memory / L1 where barrier synchronizes |
| memory | `hbm.stack` | `hbm.2` | HBM stack with stacked dies + TSVs |
| memory | `l2.slice` | `l2.0` | L2 cache slice |
| memory | `sm.shared-mem-banks` | `sm.2.3.smem.banks` | 32 shared-memory banks |
| matmul | `sm.fma` | `sm.2.3.part.1.fp32` | FP32 CUDA core row (FMA) |
| matmul | `sm.tiles` | `sm.2.3.smem` | Shared memory where tiles live |
| glossary | (optional) | — | No required deep links |

### 7.2 Direction: tree → chapter

The tree's narrative `links` entries deep-link into chapter pages at section anchors
(e.g. `execution.html#scheduler`, `memory.html#coalescing`). Chapter pages must preserve
existing `#<section-id>` anchors and add new ones for redesigned sections. The tree manager
owns this direction; chapter pages just need stable section IDs.

### 7.3 Chip rendering

```html
<a class="two-d-silicon-chip" href="hardware.html#node=sm.2.3.sched.0"
   data-td-silicon="sm.scheduler">
  See it on silicon →
</a>
```

Minimal: border, semantic color matching the topic, `→` glyph, hover glow. No inline mini-tree,
no WebGL. The chip is generated by `siliconLink(topicKey)` from `engine/two-d/deeplink.js`.

---

## 8. Per-page design

### 8.1 software.html — "The Code: CUDA Programming Model"

**Sections (existing → redesigned):**

| # | Section ID | Existing | Redesigned as |
|---|---|---|---|
| 1 | hero | SVG hero diagram | `<chapter-progress>` + display hero with a `<flow-diagram>` showing host→device launch |
| 2 | anatomy | Annotated .cu file + nvcc pipeline | `<annotated-code>` (corrected prose from `software-content.js`) + `<code-fragment>` for nvcc pipeline |
| 3 | spmd | SPMD explanation + grid diagram | `<flow-diagram>` showing kernel launch + `<stat-panel>` with grid dims from `grid-math.js` |
| 4 | qualifiers | `__device__`/`__global__`/`__host__` table | `<annotated-code>` with click-to-reveal qualifiers |
| 5 | sequence | 5-step host-device sequence SVG | `<flow-diagram>` with M2 packet-stream (PCIe trickle, async launch) |
| 6 | grid-config | Interactive grid configurator | `<stat-panel>` + grid configurator using `grid-math.js` (all arithmetic: (64+8−1)/8=8 blocks × 8 threads = 64; C[5]→block 0 thread 5; C[42]→block 5 thread 2) |
| 7 | pipeline | nvcc→PTX→JIT pipeline | `<flow-diagram>` showing compilation stages |

**Silicon chips:** `hostif.cmd` (command processor), `hostif.copy` (copy engine).
**Parity spot-checks:** grid-math computeGrid, index formula, block/thread count.
**Acceptance:** grid configurator arithmetic matches `grid-math.js` exactly; annotated code
prose sourced from `software-content.js` (no stale page text); nvcc pipeline corrected
(".cu = ANSI C plus CUDA extensions", not "legal C program").

### 8.2 execution.html — "The Machine: Warps, Scheduling, Barriers, Divergence"

**Sections:**

| # | Section ID | Existing | Redesigned as |
|---|---|---|---|
| 1 | hero | Flow card with scheduler cycle | Display hero + `<cycle-counter>` + `<warp-strip>` |
| 2 | levels | Thread/block/grid hierarchy table | `<stat-panel>` (corrected: 512 threads 1st-ed, 1024 Fermi+) |
| 3 | scheduler | Warp scheduler sim (LAT=20) | `<cycle-counter>` + `<warp-strip>` bound to `scheduler-engine.js`; "each dispatch window… 4 clocks per warp on GT200; 1 per clock per scheduler on Fermi+" |
| 4 | barrier | `__syncthreads` sim | `<barrier-sweep>` bound to `barrier-engine.js` (release t69). Mall analogy presented as site's own, NOT "the book's" |
| 5 | divergence | Branch divergence sim | `<divergence-lanes>` bound to `divergence-model.js` (burn 0/0/1/2/2) |
| 6 | recap | Zero-overhead scheduling card | `<stat-panel>` + corrected prose (fewer resident blocks, not serialization) |

**Silicon chips:** `sm.scheduler`, `sm.warp-divergence`, `sm.barrier`.
**Parity spot-checks:** LAT=20, LCG seed 1234, red util <35%; barrier t69; divergence burn.
**Acceptance:** scheduler sim matches `scheduler-engine.js`; barrier release at t69; divergence
burn 0/0/1/2/2; no "the book's analogy" for the mall; block size corrected to 512 (1st-ed) /
1024 (Fermi+).

### 8.3 memory.html — "The Hierarchy: Coalescing, Tiling, Banks"

**Sections:**

| # | Section ID | Existing | Redesigned as |
|---|---|---|---|
| 1 | hero | Memory pyramid intro | `<memory-pyramid>` (registers→shared→L2→DRAM, corrected latency ladder) |
| 2 | hierarchy | Level table | `<memory-pyramid>` expandable layers + `<flow-diagram>` showing a load's journey (30 vs 19,492 cycles) |
| 3 | coalescing | 4-pattern coalescing sim | `<transaction-merge>` (1/2/4/32 transactions, 100/50/25/3.1%) |
| 4 | banks | Bank conflict sim | `<transaction-merge>` bank-conflict mode (stride-2 → 2-way) |
| 5 | tiling | Traffic calculator | `<stat-panel>` + `<flow-diagram>` (2,000,000 vs 200,000 transactions; CGMA 1.0 → 21.6 GFLOPS) |
| 6 | journey | One-load journey | `<flow-diagram>` with M2 packet-stream traveling the full hierarchy |

**Silicon chips:** `hbm.stack`, `l2.slice`, `sm.shared-mem-banks`.
**Parity spot-checks:** journey 30 vs 19,492; coalescing 4 patterns; bank stride-2 → 2-way;
traffic 2M vs 200K; CGMA 1.0 → 21.6.
**Acceptance:** all numbers match sim engines; latency ladder standardized (~1/~30/~250/~600);
G80 register count corrected to 8,192 (not 16,384); G80 year corrected to 2006 (not 2008);
coalescing era corrected (G80 CC 1.0–1.1, GT200 CC 1.3).

### 8.4 matmul.html — "The Flagship: Tiled Matrix Multiplication"

**Sections:**

| # | Section ID | Existing | Redesigned as |
|---|---|---|---|
| 1 | hero | Matmul intro | Display hero + `<stat-panel>` (C[32][23]=786,050) |
| 2 | naive | Naive matmul walk | `<matrix-phase-player>` phase 0 (every element loads from global memory) |
| 3 | tiling | Tiled matmul walk | `<matrix-phase-player>` phase 1–3 (tile loads, FMA execution, shared reads) |
| 4 | arithmetic | Live arithmetic | `<stat-panel>` (20 loads / 100 FMAs / 200 shared reads; A[32][3]=35, B[2][23]=−19, product −665) |
| 5 | traffic | Traffic comparison | `<flow-diagram>` (2,000,000 vs 200,000; 2N³/T model) |
| 6 | phases | Phase-by-phase scrubber | `<matrix-phase-player>` full scrub (range input, 5 phases) |

**Silicon chips:** `sm.fma`, `sm.tiles`.
**Parity spot-checks:** C[32][23]=786,050; A[32][3]=35, B[2][23]=−19, product −665; 20 loads/
100 FMAs/200 shared reads; 2M vs 200K traffic.
**Acceptance:** every arithmetic number matches `matmul-engine.js` exactly (do not "fix" — it's
all correct); phase player scrubs through all 5 phases; shared-memory latency ~30 (not ~20).

### 8.5 glossary.html — "The Reference: Terms + Quiz"

**Sections:**

| # | Section ID | Existing | Redesigned as |
|---|---|---|---|
| 1 | hero | Glossary intro | Display hero |
| 2 | terms | 40 term cards | Grid of `<stat-panel>`-style cards (corrected prose from `glossary-data.js`: no "960 GB/s", corrected FMA "N³ not 2N³", register file "hundreds of KB not megabytes") |
| 3 | quiz | 15-question quiz | `<chapter-quiz>` (corrected: Q9 why-text explains tile width T, not throughput formula) |

**Silicon chips:** optional (none required).
**Parity spot-checks:** no "960 GB/s" ×3; FMA = N³; register file "hundreds of KB"; GT200
~150 GB/s not 960.
**Acceptance:** 0 occurrences of "960 GB/s"; quiz Q9 why-text corrected; all term definitions
sourced from corrected `glossary-data.js`.

---

## 9. Verification protocol

### 9.1 Test suite

`npm test` (= `node --test 'tests/**/*.test.js'`) must stay ≥319 passing (current baseline).
New deterministic surface adds `tests/two-d-*.test.js`:

| Test file | Covers |
|---|---|
| `tests/two-d-core.test.js` | core.js initPage/scanComponents/registerComponent, motion.js primitives, svg.js path math, deeplink.js link generation |
| `tests/two-d-software.test.js` | grid-math parity, annotated code data, banned-string guards |
| `tests/two-d-execution.test.js` | scheduler LAT=20/seed 1234, barrier t69, divergence burn 0/0/1/2/2, banned-string guards |
| `tests/two-d-memory.test.js` | journey 30 vs 19,492, coalescing 4 patterns, bank stride-2, traffic 2M/200K, G80 8192 regs, banned-string guards |
| `tests/two-d-matmul.test.js` | C[32][23]=786,050, A[32][3]=35/B[2][23]=−19/−665, 20/100/200, 2M/200K, banned-string guards |
| `tests/two-d-glossary.test.js` | 0× "960 GB/s", FMA=N³, banned-string guards |

### 9.2 Engine smoke

```sh
node --import ./engine/dev/register.mjs engine/dev/smoke.mjs
```
Must be green on the merge result. This runs in plain Node, maps `three` onto `assets/vendor`.

### 9.3 Screenshot verification

Local HTTP server on unique port (NEVER kill shared port 8000):
- S-f core: 8210
- S-a software: 8211
- S-b execution: 8212
- S-c memory: 8213
- S-d matmul: 8214
- S-e glossary: 8215

Playwright headful Chrome via verified harness `/Users/arshith.balaraju/Desktop/gpu-exp-verify/shot.mjs`
(playwright-core 1.49.1, channel chrome at that dir). Capture per page:
- Default (1280px, no interaction)
- Play (click ▶, capture mid-animation)
- Step-3 (click step 3 times, capture)
- Reduced-motion (emulate `prefers-reduced-motion: reduce`)
- Mobile (390px width)

Each screenshot must show: no clipped captions, no overflow, transport controls visible and
functional, numbers matching engine/sim outputs.

### 9.4 Responsive

- 1280px desktop: full layout, multi-column grids, wide interactive zones.
- 390px mobile: single column, stacked grids, no clipped captions, touch targets ≥44px.

### 9.5 End-to-end flows (all must work)

nvcc pipeline → grid reverse-lookup → scheduler → barrier → divergence → coalescing →
memory hierarchy → tiling → matmul phase player.

---

## 10. Stream dispatch plan

### 10.1 Sequencing (mirrors tree manager's successful wave pattern)

**Wave 0 (S-f, solo, FIRST):** engine/two-d core foundation + assets/two-d shared styles.
Verify + merge to main BEFORE dispatching page streams. This avoids stub drift across 5 pages.

**Wave 1 (S-a…S-e, parallel, 5 streams):** the 5 chapter pages, each building against the
landed core.

### 10.2 Streams

| Stream | Page/Scope | Model | Worktree | Branch | Port | Depends on |
|---|---|---|---|---|---|---|
| S-f | engine/two-d core + assets/two-d styles + tests/two-d-core.test.js | glm-latest | `gpu-exp-two-d-core` | `two-d-core` | 8210 | spec only |
| S-a | software.html | kimi-k3 | `gpu-exp-two-d-software` | `two-d-software` | 8211 | S-f merged |
| S-b | execution.html | glm-latest | `gpu-exp-two-d-execution` | `two-d-execution` | 8212 | S-f merged |
| S-c | memory.html | glm-latest | `gpu-exp-two-d-memory` | `two-d-memory` | 8213 | S-f merged |
| S-d | matmul.html (flagship) | glm-latest | `gpu-exp-two-d-matmul` | `two-d-matmul` | 8214 | S-f merged |
| S-e | glossary.html | kimi-k3 | `gpu-exp-two-d-glossary` | `two-d-glossary` | 8215 | S-f merged |

### 10.3 Dispatch method

Workers spawn via `opencode run --model <id> --format json` (background). Brief includes:
- This architecture spec (read `docs/2d-architecture.md` first)
- The source page to redesign
- The relevant `engine/data/**` content module (corrected prose source)
- The relevant `engine/sim/**` modules (number source)
- Pinned core API from §4
- Component catalogue from §5
- Per-page design from §8
- Content law from §6
- Verification protocol from §9
- Own port number

### 10.4 Merge order

1. S-f (core/styles) → main. Rerun `npm test`, engine smoke.
2. S-a…S-e in any order (disjoint page ownership). Rerun `npm test` after each merge.
3. Archive originals: `cp <page>.html /archive/<page>-v1.html` before merging the redesign.

### 10.5 Constraints

- ≤8 concurrent streams, max spawn depth 3.
- Failed stream retried once on a different authorized model (glm-latest ↔ kimi-k3).
- open-fast reserved for bounded work only (prior perf failure on full pages).
- Every dispatch logged in the ledger with sessionID/model/depth/status.
- Do NOT push origin. All work stays local.

---

## 11. "If it cannot be explained, it does not render" — the quality gate

Before any component renders on a page, the stream must answer:

1. **What concept does this teach?** (one sentence)
2. **What number does it display, and which engine/sim module is the source?** (parity)
3. **What does the learner do?** (click play, scrub, click a token — the interaction)
4. **What does the learner understand after?** (the insight)
5. **Is the motion one of the four primitives?** (M1–M4)
6. **Does it work under reduced-motion?** (Step mode, static end state)
7. **Does it work at 390px?** (no clipped captions, stacked layout)

If any answer is "I don't know" or "it's decorative," the component does not render.

---

## 12. Reconciliation and resolved defaults

### 12.1 Playbook implementation follow-through (open: W-P rendering queue)

`docs/2d-visual-playbook.md` is committed (`df500fe`). §3.8–3.9 are the implementation
contract. W-P is a bounded renderer-repair stream for manager-discovered defects in merged
pages; it owns `docs/visual-repair-w-p.md` plus narrowly scoped CSS and must provide real
browser/click/overflow evidence. Identity-for-category styling (amber `c-idx`, active border
state, 300-weight annotation family, ≥50% inactive outline) still needs a measured pass across
chapter implementations; it must not be used to replace or recolor semantically correct SVG
data flows. Remaining unfinished work is recorded by section selectors, not an empty "playbook
pending" blocker.

### 12.2 Resolved defaults (proceeding with these)

| Decision | Default | Rationale |
|---|---|---|
| Scroll behavior | IntersectionObserver + CSS transitions (M1 entry-focus), no scroll-hijack | Keeps pages light, offline, non-laggy; respects user scroll |
| Animation library | None (CSS transitions + SVG) | Chapter pages must be lightweight; GSAP not needed |
| 3D on chapters | None | 3D stays in tree/hardware flagship; chapters are 2D-only |
| Deep-link rendering | Navigation chip to `hardware.html#node=…` | Avoids WebGL + tree-module ownership collision |
| Shared CSS | S-f appends `two-d-*` namespace block to `assets/style.css`; pages use own CSS files | Zero merge conflicts |
| Component init | `data-td="<name>"` attribute + `scanComponents` | Consistent, declarative, DOM-free model logic |
| Reduced motion | `boot.prefersReducedMotion()` + `onReducedMotionChange()` | Already importable in Node, DOM-guarded |
| Test guards | `tests/two-d-*.test.js` asserts 0× banned strings + parity numbers | Prevents regression of audit corrections |

---

*The bar: five Ciechanowski-grade interactive essays that teach GPU architecture step by step —
every number a fact from the engine, every motion purposeful, every concept buildable in the
learner's mind. Not "it works" — it teaches.*
