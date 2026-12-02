# GPU Explorer v2 — Site Architecture & Design Contract

**Status:** v1.0 — the binding contract the v2 site was built against; the shipped site
follows it. The v2 revamp of GPU Explorer: an interactive, visual-first course on **how a
GPU is designed, why it is designed that way, and how CUDA lets you use it**. Audience:
curious developers who know how to program but have zero CUDA/GPU experience. Tone: a
warm, well-illustrated field guide — not a marketing site, not a dark hacker dashboard.

**Non-negotiable conventions (inherited from v0):** static multi-page site, vanilla
HTML/CSS/JS only, **no build step, fully offline** (local fonts only, no CDN), every
simulation runs locally in the page.

---

## 1. Design language — "Lab Notebook" (Scientific Paper × Playful Pastel)

The blend chosen from the 10-option design lab: **the structure and credibility of a
scientific paper with the warmth and color of a playful pastel sketchbook.**

### Voice
- Serif display type with figure captions ("Fig. 3 —"), numbered sections, disciplined
  margins. Paper is the ground; pastel ink is the annotation.
- Friendly microcopy inside that structure ("a tile's little journey") — warmth lives in
  words and curves, never in losing rigor.

### Tokens (defined in `assets/tokens.css` — the single source of truth)
```css
:root {
  /* paper grounds */
  --paper:      #FBF7EF;   /* page ground — warm cream */
  --paper-2:    #F5EFE3;   /* raised panel ground */
  --paper-3:    #EEE6D6;   /* sunken/inset ground */
  --card:       #FFFDF8;   /* card surface */

  --ink:        #2B2620;   /* primary text — warm near-black */
  --ink-2:      #5C544A;   /* secondary text */
  --ink-3:      #8A8073;   /* captions, labels */

  /* pastel annotation inks (functional, not decorative) */
  --coral:      #E8604C;   /* COST — slow paths, DRAM, stalls, "bad" patterns */
  --coral-soft: #FFD9CF;
  --gold:       #D9A441;   /* ON-CHIP — shared memory, tiles, cache */
  --gold-soft:  #F7E8C8;
  --teal:       #2E8C7F;   /* FAST — registers, compute, "good" patterns */
  --teal-soft:  #CFEDE6;
  --blue:       #3E6FB0;   /* CONTROL — warps, schedulers, instruction flow */
  --blue-soft:  #D6E4F7;
  --pink:       #D96A9B;   /* HIGHLIGHT — annotations, callouts, "aha" moments */
  --pink-soft:  #F9DCE9;

  --line:       #E2D8C6;   /* hairline borders */
  --line-2:     #CFC3AC;   /* stronger borders */

  --font-display: "Fraunces", Georgia, serif;
  --font-body:    "Karla", "Helvetica Neue", sans-serif;
  --font-mono:    "JetBrains Mono", "SF Mono", monospace;

  --radius:    14px;
  --radius-sm:  9px;
  --radius-lg: 22px;
  --wrap:     1120px;
}
```

**Color semantics are LAW across every page and diagram** (adapted from v0, warmed):
`coral = expensive/slow · gold = on-chip/reuse · teal = fast/good · blue = control/flow ·
pink = human annotation/highlight`. If a diagram uses a color, it uses one of these, for
one of these meanings. Never violet/lavender anywhere. No purple/cyan gradients, no
gradient orbs.

(The values above are the light "paper" theme — the default. A dark "Night Lab" theme,
added after this contract, re-maps the same token names in `[data-theme="dark"]` within
`tokens.css`; the semantics are unchanged, only the ink values move.)

### Type
- **Fraunces** (display serif, variable woff2, weight axis 400–700) — h1–h3, figure
  titles; pages use weights 500–700.
- **Karla** — body, UI labels, diagram labels.
- **JetBrains Mono** — code, memory addresses, cycle counts.
- Local `@font-face` only (woff2 in `assets/fonts/`). System fonts are fallbacks only.

### Layout grammar
- One `.wrap` (1120px) — **equal left/right edges** everywhere.
- Asymmetric compositions encouraged: wide figure + narrow margin note is the default
  reading unit ("figure-and-marginalia"). Deliberately break grid symmetry between
  sections; vary section density (a dense diagram wall follows an airy statement break).
- Sections read like numbered paper sections: mono-caps kickers. As built, acts name
  their beats ("The Trade", "The Poke", "Trap & Fix") while `lab.html`/`atlas.html`
  number theirs ("§ 1 — THE LADDER", "§ 2 — VOCABULARY").

---

## 2. Diagram & animation system — the heart of v2

The user's #1 ask: **data-flow animations, fetch/write cycles, live paths.** All diagrams
are inline SVG (no canvas, no three.js in v2) driven by one shared engine.

### Shared engine: `assets/diagrams.js`
- `GPUFlow` helper: builds SVG paths with `stroke-dasharray` "pulse" animation, direction
  control, speed, and pause. Every animated path uses class `flow` + CSS var `--flow-dur`.
- **One scrubber component** (`GPUScrubber`): play/pause, step, 0.5×–4× speed, timeline.
  Every animated diagram on every page is a consumer of the same scrubber. `prefers-reduced-motion` freezes all pulses.
- `GPUStep` helper: cycle-stepped simulations (fetch → issue → execute → writeback;
  load → sync → compute) expose `step(n)` so checkpoints can ask "what happens on cycle 7?"

### The recurring scene grammar
- **Memory is shelves**: global memory drawn as tall distant shelves (coral), shared
  memory as a small box near the SM (gold), registers as lane slots (teal).
- **Data moves as pulses** along paths: coral pulses = expensive global traffic, gold =
  tile data on-chip, teal = register/local, blue = instruction fetch/control.
- **Cycles are a ruler**: any temporal diagram has a cycle axis with tick marks; stall
  regions are hatched coral.
- **Machines are round**: SMs, warps, blocks are rounded/blobs (pastel softness), never
  hard-edged "server racks."
- Every figure gets a caption: `Fig. N — one sentence.` in `--ink-3` Karla italic.
- **Code ↔ diagram binding**: hovering a highlighted token in a code snippet highlights
  the corresponding diagram element (class `data-bind="token-id"`).

### Page anatomy (the canonical act-page skeleton, in order)
1. **Hook** — one counterintuitive question, set large in Fraunces.
2. **The Trade** — 4-row ledger card: *Constraint → Design → Tax → Trick*. (Persistent,
   collapsible margin version on subsequent sections.)
3. **Poke** — the canonical interactive diagram with scrubber.
4. **Numbers** — the arithmetic, mono, with a worked example.
5. **Trap → Fix** — paired card: the wrong pattern (coral) vs the right one (teal).
6. **Checkpoint** — 2–3 predict-then-reveal cards (click to flip).
7. **Run it** — one card linking to the matching Colab notebook (external, marked).
8. **Next** — footer prev/next act navigation.

Acts extend this skeleton with extra teaching sections as their topic demands (Act 05 adds
"The Kernel" and "Boundary Conditions"; Act 08 adds a "Deep Dive") — the eight beats above
are the through-line every act keeps, not a ceiling.

### The redacted kernel (site-wide progress mechanic)
A ~20-line tiled matmul kernel appears on the home page with every CUDA keyword
blacked-out (`<span class="redacted">`). Reading an act "un-redacts" its tokens
(localStorage: `gpux2-progress`): Act 02 releases the launch/indexing keywords, Act 03
the two `__syncthreads()` calls, Act 05 the `__shared__` tiles — after Act 05 the
kernel is fully legible, and the remaining acts teach you to make it fast. A readout
("N of 13 tokens still classified") and a "your GPU" die-shot map on home fill in per
completed act; `map.html` (added after this contract) is the standalone deep-dive
companion to that die map.

---

## 3. Site map (v2 scope)

| File | Section | Content |
|---|---|---|
| `index.html` | Home | Hook hero (the redacted kernel), the Latency vs. Throughput story, the 10-act path map, the die-shot progress map |
| `acts/01-two-machines.html` | §1 Latency vs. Throughput | latency vs throughput, the silicon budget argument |
| `acts/02-launch.html` | §2 Grids, Blocks & Threads | grid/block/thread, SPMD, `<<<>>>`, index math, bounds guards |
| `acts/03-machine-room.html` | §3 SMs, Warps & Latency Hiding | blocks→SMs, warps, SIMT, scheduler, `__syncthreads()` scope |
| `acts/04-ladder.html` | §4 The Memory Hierarchy | memory hierarchy, arithmetic intensity, scope/lifetime table |
| `acts/05-tile.html` | §5 Shared-Memory Tiling | shared memory tiling, edge guards, traffic math 2N³→2N³/16 |
| `acts/06-fork.html` | §6 Warp Divergence | warp divergence, lane masks, reduction example |
| `acts/07-ruler.html` | §7 Memory Coalescing | coalescing, DRAM bursts, transpose, shared-mem staging |
| `acts/08-cliff.html` | §8 Registers & Occupancy | registers/shared limits, occupancy cliff, granularity/unroll |
| `acts/09-bit.html` | §9 Floating-Point Precision | IEEE 754, denormals, ULP, non-associativity, reduction order |
| `acts/10-capstone.html` | §10 The DCS Case Study | DCS case study: 186→259→291 GFLOPS (+863 multi-GPU), the optimization replay |
| `map.html` | The Machine | standalone drill-down: one die, every layer — whole GPU → SMs → CUDA cores, with breadcrumbs |
| `lab.html` | Lab | 6 cumulative Colab notebooks index + local run instructions |
| `atlas.html` | Atlas | searchable reference: vocabulary, tables, formula cards, a thread's life |

Shared: `assets/tokens.css`, `assets/base.css`, `assets/components.css`,
`assets/diagrams.js`, `assets/nav.js` (injected site nav + prev/next act chips),
`assets/progress.js` (localStorage reading progress).

Which book chapter each act distills is tabulated in the
[README](../README.md#where-it-comes-from--the-book) and in
[`v2-content-source.md`](v2-content-source.md).

v2 branch starts clean: old v0 pages are deleted on this branch (they remain on `main`).
`assets/fonts/` is replaced with the new font set. `engine/`, `tests/`, `docs/` v0 specs
are left untouched (reference only; new tests may be added later).

---

## 4. Worker rules (every subagent follows this)

1. **Design-in-head first.** Before writing a page: sketch the section list, what each
   figure shows, what the reader does at each point. Confirm the figure actually conveys
   the concept before coding it. No decoration without meaning.
2. **The contract is law:** tokens, color semantics, type, page anatomy, caption style.
3. **No AI slop:** no 3-column icon grids, no centered two-button heroes, no gradient
   orbs, no marketing buzzwords, no emoji as icons, no lorem ipsum. Real content only.
4. **Everything works offline.** No external requests, ever. Fonts local.
5. **Accessibility:** alt/aria on interactive SVGs, keyboard-operable scrubbers/checkpoints,
   focus states, contrast ≥ 4.5:1 for body text (pastel inks are for shapes, not body copy).
6. **Facts come from the content source** (`docs/v2-content-source.md`). Do not invent
   hardware numbers; when unsure, mark `<!-- VERIFY -->` for the integrator.
7. **Mobile matters:** every page must read and every diagram must remain legible at 390px.
