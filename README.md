# GPU Explorer

An interactive, simulative deep-dive into **GPU architecture — from CUDA code down to the silicon that runs it.**

Built as a static multi-page site. No build step, no dependencies, fully offline.

## Pages

| Page | What it covers |
|------|----------------|
| `index.html` | Overview hub — the big picture, from CUDA to the runner, plus the full-GPU map |
| `hardware.html` | The silicon: GPC → SM → CUDA cores, tensor cores, SFUs, schedulers, caches, DRAM |
| `software.html` | The CUDA programming model: `.cu` files, `nvcc`, kernels, grids/blocks/threads, indexing |
| `execution.html` | The engine room: block→SM assignment, warp partitioning, scheduling, latency hiding, barriers, divergence |
| `memory.html` | The data journey: registers → shared → L2 → global, coalescing, traffic & tiling math |
| `matmul.html` | The grand finale: a fully interactive tiled 100×100 matrix multiplication walkthrough |
| `glossary.html` | Searchable glossary + self-check quiz |

## Viewing

Just open `index.html` in a browser, or serve it:

```bash
cd gpu-exp
python3 -m http.server 8000
# → http://localhost:8000
```

Developer-only pages (`engine-demo.html`, `hud-demo.html`, `engine/dev/*`) are not part of the reader-facing curriculum and are not linked from the nav. The Node test suite runs with `npm test` (no installed dependencies).

## Sources & grounding

Concepts are grounded in *Programming Massively Parallel Processors: A Hands-on Approach* (Kirk & Hwu, 1st ed.) — used privately for accuracy; no book text is included in this repository. Modern hardware facts (tensor cores, HBM, recent GPU specs) were added from public documentation.

## Design notes

- Vanilla HTML/CSS/JS only — every simulation runs locally in the page.
- Shared design system in `assets/style.css`, navigation injected by `assets/nav.js`.
- Color semantics across all pages: **green** = compute (CUDA cores), **cyan** = data/memory paths, **amber** = special units (tensor cores/SFU), **magenta** = control (schedulers), **violet** = host/CPU side, **red** = stalls/bad patterns.
