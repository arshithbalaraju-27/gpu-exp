# GPU Explorer v2 — "CUDA Field Guide" Design

**Date:** 2026-11-19
**Status:** Approved
**Reference:** Kirk & Hwu, *Programming Massively Parallel Processors*, 1st ed. (`cudabook-fulltext.txt`)
**Original site:** `/Users/arshith.balaraju/Desktop/gpu-exp` (untouched)
**New worktree:** `/Users/arshith.balaraju/Desktop/gpu-exp-fieldguide`, branch `field-guide-redesign`

---

## 1. Goal

Upgrade the existing GPU Explorer educational site on two axes simultaneously:

1. **Visual & information-design system** — replace the monotonous dark-gradient `.card`/`.float-note` grammar with a warm-paper "field guide" aesthetic using typed, visually-distinct information blocks.
2. **Content coverage** — add the CUDA concepts the book covers but the current site omits (numerics, reduction, scan, stencil/convolution, MRI case study, computational thinking patterns).

Core directive from the user: **make it as interactive as possible.** Every new concept page must include at least one hands-on interactive piece, and existing sims should gain richer interactivity where feasible.

## 2. Constraints

- Static, dependency-free, fully offline. Vanilla HTML/CSS/JS only. No build step, no npm, no CDN.
- Shared design tokens live in `assets/style.css`; page-specific CSS stays in each page.
- Original `gpu-exp` directory must remain untouched; all work happens in the `gpu-exp-fieldguide` worktree on branch `field-guide-redesign`.
- Git commits use `--no-verify`.
- Reference text in `cudabook-fulltext.txt` (gitignored) is the source of truth for accuracy.

## 3. Visual System — "CUDA Field Guide"

### 3.1 Color tokens

| Token | Value | Use |
|---|---|---|
| `--paper` | `#f1eee5` | Page background |
| `--surface` | `#fbf9f3` | Card / panel background |
| `--ink` | `#182019` | Primary text |
| `--ink-muted` | `#5a6358` | Secondary text |
| `--rule` | `#c9c3b4` | Hairline borders, dividers |
| `--rule-strong` | `#d8d2c2` | Card borders |
| `--compute` | `#3d6b4f` | Forest green — compute/thread concepts |
| `--memory` | `#2f5d8a` | Slate blue — memory/hierarchy |
| `--control` | `#8a5a2f` | Ochre — control flow / scheduling |
| `--stall` | `#9a3d3d` | Brick — pitfalls / bad patterns |
| `--host` | `#5a4b8a` | Dusty violet — host-side |
| `--special` | `#8a6b2f` | Bronze — special units / numerics |

### 3.2 Typography

- **Headlines:** Georgia, serif. H1 2.2rem, H2 1.6rem, H3 1.25rem.
- **Body:** `system-ui, -apple-system, sans-serif`, 16px base, 1.6 line-height.
- **Code / mono:** `ui-monospace, "SF Mono", Menlo, monospace`, 14px.
- **Labels (stamps):** uppercase, letter-spacing 0.08em, 11px, `--ink-muted`.

### 3.3 Cards & surfaces

- Background `--surface`, 1px `--rule-strong` border, `0 1px 2px rgba(0,0,0,.06)` shadow, **6px radius** (sharper, notebook-like — not the old 14px).
- No gradient fills on cards. Solid surfaces only.

### 3.4 Layout

- Max content width 1080px, 32px padding.
- Topnav: 48px, sticky, paper-toned, hairline bottom border. Serif wordmark.
- Grid helpers retained (`.grid2/.grid3/.grid4`) but with wider gaps (24px) and no inner borders.

## 4. Information Blocks

The single generic `.card` / `.float-note` is replaced by **six typed blocks**, each with a distinct visual job and a stamped label:

| Block class | Job | Visual cue |
|---|---|---|
| `.blk-model` | **Mental Model** — build intuition before details | `--compute` 3px left rule; diagram-led |
| `.blk-insight` | **Key Insight** — the one thing to remember | `--memory` 3px left rule; larger serif lead paragraph |
| `.blk-perf` | **Performance Note** — speed/occupancy tradeoffs | `--special` 3px left rule; mono metric chips |
| `.blk-trap` | **Common Trap** — pitfall / divergence / bug | `--stall` 3px left rule; ⚠ mark |
| `.blk-lab` | **Lab Result** — output of the interactive sim above | `--control` tinted panel; "observed:" label |
| `.blk-note` | **Field Note** — tangential aside | dashed `--rule` left rule; italic body |

Each block: stamped caps label in top-left, padding 16px 20px, `--surface` bg (except `.blk-lab` which gets a faint `--control` tint).

## 5. Content Architecture

### 5.1 New & ported pages

| Page | Status | Interactive piece(s) |
|---|---|---|
| `index.html` | Ported + restyled | GPU blueprint SVG (restyled to paper), guided tour, journey strip |
| `hardware.html` | Ported + restyled | Die/SM explorer, instruction trace |
| `software.html` | Ported + restyled | `.cu` anatomy, nvcc pipeline, grid configurator, host-device sequence |
| `execution.html` | Ported + restyled | Block assignment, warp scheduler, barriers, divergence |
| `memory.html` | Ported + restyled | Hierarchy, coalescing, tiling, banks |
| `matmul.html` | Ported + restyled | Tiled 100×100 matmul |
| **`patterns.html`** | **New hub** | Links to reduction, scan, stencil sub-pages |
| **`reduction.html`** | **New** (Ch6/10) | Interactive parallel sum-reduction tree; toggle divergent vs non-divergent warp; step-through |
| **`scan.html`** | **New** (Ch10) | Blelloch up-sweep/down-sweep animation; step + play; input editor |
| **`stencil.html`** | **New** (Ch10) | Halo cells on a grid; shared-memory tiling; stencil radius slider; step kernel |
| **`numerics.html`** | **New** (Ch7) | FP bit viewer (sign/exp/mantissa); precision loss demonstrator; FMA vs MAD comparison |
| **`mri.html`** | **New** (Ch8) | Walk through reconstruction kernel; thread-to-voxel mapping; interactive slice |
| **`thinking.html`** | **New** (Ch10) | Patterns overview: reduction / scan / stencil / map; when-to-use decision tree (clickable) |
| `glossary.html` | Ported + expanded | Search, quiz; new terms: FMA, occupancy, scan, reduction, stencil, halo, precision, FLOPS |

### 5.2 Navigation

```
Overview · Hardware · Software · Execution · Memory · Patterns · Numerics · MatMul · Case Studies · Glossary
```

"Patterns" is a hub linking to reduction, scan, stencil. "Case Studies" links to MRI (and matmul, retained). Nav injected by `assets/nav.js` (updated list).

### 5.3 Interactivity mandate

Every new page has ≥1 interactive element. Existing sims are restyled and, where low-effort, gain step controls, play/pause, or input editors. No static-only new pages.

## 6. Technical Approach

### 6.1 Worktree setup
- `git worktree add ../gpu-exp-fieldguide -b field-guide-redesign` from `gpu-exp`
- Implement there; original dir untouched.

### 6.2 File structure (unchanged shape)
```
assets/
  style.css      ← full rewrite (tokens, blocks, layout)
  nav.js         ← updated nav list
*.html           ← ported + new pages
```

### 6.3 Port strategy
1. Rewrite `assets/style.css` first (tokens, blocks, nav, layout).
2. Port each existing page: swap old classes → new blocks, restyle inline SVG/CSS, verify sim still works.
3. Build new pages one at a time, each with its interactive piece.

### 6.4 Accuracy
- Pull definitions and kernel logic from `cudabook-fulltext.txt`.
- Reduction kernel: Ch6 tree reduction with thread indexing.
- Scan: Ch10 Blelloch up-sweep/down-sweep.
- Stencil: Ch10 convolution with halo/shared memory.
- MRI: Ch8 `kSenFuld()`-style reconstruction kernel.
- Numerics: Ch7 IEEE 754, precision, FMA.

## 7. Testing & Verification

- **Visual:** open each page via local server, screenshot, check against block/color checklist.
- **Functional:** every interactive sim computes correctly; nav injects on all pages; glossary search + quiz works; no console errors.
- **Accuracy:** spot-check kernel logic against book text.
- **Offline:** no network requests; works with `file://` or local server.

## 8. Out of Scope

- No OpenCL (Ch11) — could be a future addition.
- No build tooling, no frameworks, no package manager.
- No redesign of the `gpu-exp` original.
