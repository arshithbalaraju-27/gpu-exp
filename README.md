# GPU Explorer — v2 ("Lab Notebook")

An interactive field guide to **how a GPU is designed, why it's designed that way, and how
CUDA lets you use it** — for curious developers with zero CUDA experience.

Static multi-page site. No build step, no dependencies, fully offline.

## The idea

**One kernel, nine lenses.** A ~20-line tiled matmul appears on the home page with every CUDA
keyword blacked out. Reading the acts un-redacts the tokens — the launch keywords in Act 02,
`__syncthreads()` in Act 03, `__shared__` in Act 05 — until every line reads as plain CUDA.
Every act is structured as **The Trade**: Constraint (physical why) → Design
(hardware answer) → Tax (programmer cost) → Trick (CUDA payoff).

## The path

| Act | File | Question it answers |
|-----|------|---------------------|
| 00 · Hardware, Software & the Words Between | `acts/00-architecture.html` | CPU, GPU, SM, SP, warp — the words and the hierarchy before the logic. |
| 01 · Latency vs. Throughput | `acts/01-two-machines.html` | Why does a second machine exist inside your computer? |
| 02 · Grids, Blocks & Threads | `acts/02-launch.html` | One line of C, and a million workers show up — who are they? |
| 03 · SMs, Warps & Latency Hiding | `acts/03-machine-room.html` | You launched 1,024 threads — where are they actually standing? |
| 04 · The Memory Hierarchy | `acts/04-ladder.html` | One shelf is 800× more expensive — a naive kernel visits it 2N³ times. |
| 05 · Shared-Memory Tiling | `acts/05-tile.html` | The block already brought the data — the 2N³→2N³/16 trick. |
| 06 · Warp Divergence | `acts/06-fork.html` | 32 lanes, one instruction — what happens when they disagree? |
| 07 · Memory Coalescing | `acts/07-ruler.html` | Same 32 lanes, same instruction — one version costs 32× more. |
| 08 · Registers & Occupancy | `acts/08-cliff.html` | One extra register per thread made the kernel a third slower. |
| 09 · Floating-Point Precision | `acts/09-bit.html` | 2.0 + 0.25 + 0.25 can equal 2.0 on a GPU. Both answers are right. |
| 10 · The DCS Case Study | `acts/10-capstone.html` | The same problem climbing 186 → 863 GFLOPS, rung by rung. |

Around the prologue and ten acts sit three companions:

| Page | Role |
|------|------|
| `map.html` — *The Machine* | One die, every layer: an interactive drill-down from the whole GPU to its CUDA cores — the silicon behind Act 03's SMs and warps. |
| `lab.html` — *The Lab* | Six cumulative Colab notebooks (first light → tiles → divergence & coalescing → occupancy → the capstone) plus the local-run path. |
| `atlas.html` — *The Atlas* | Searchable reference: vocabulary, the four tables worth pinning up, formula cards, and a thread's life from launch to retire. |

## Where it comes from — the book

Every act distills real chapters of *Programming Massively Parallel Processors*
(Kirk & Hwu, 1st ed., Morgan Kaufmann 2010) — the site's act headers carry the citations
(`PMPP Ch. N`). The full mapping:

| Site page | Book chapters | What it distills |
|-----------|---------------|------------------|
| Home — the premise | Ch. 1 §1.1–1.2 | Why a second machine exists: GPUs as parallel computers; architecture of a modern GPU |
| 01 · Latency vs. Throughput | Ch. 1–2 | The CPU/GPU silicon-budget argument; heterogeneous computing; from GPGPU hacks to CUDA |
| 02 · Grids, Blocks & Threads | Ch. 3 | Data parallelism, CUDA program structure, device memories & data transfer, kernel functions and threading |
| 03 · SMs, Warps & Latency Hiding | Ch. 4 | Thread organization (grid → block → warp), `blockIdx`/`threadIdx`, `__syncthreads()` and transparent scalability, scheduling & latency tolerance |
| 04 · The Memory Hierarchy | Ch. 5 §5.1–5.2, §5.4 | CUDA device memory types and their costs; memory as a limiting factor to parallelism |
| 05 · Shared-Memory Tiling | Ch. 5 §5.3 | The tiling strategy for reducing global memory traffic; boundary conditions and zero-padding |
| 06 · Warp Divergence | Ch. 6 §6.1 | More on thread execution: warp divergence, and the reduction kernel that fixes it |
| 07 · Memory Coalescing | Ch. 6 §6.2 | Global memory bandwidth: DRAM bursts and memory coalescing |
| 08 · Registers & Occupancy | Ch. 6 §6.3–6.6 | Dynamic partitioning of SM resources (occupancy), data prefetching, instruction mix, thread granularity |
| 09 · Floating-Point Precision | Ch. 7 | IEEE 754 format, representable numbers, special bit patterns, arithmetic accuracy & rounding, algorithm considerations |
| 10 · The DCS Case Study | Ch. 9 | Case study: molecular visualization — Direct Coulomb Summation climbing 186 → 259 → 291 GFLOPS, then multi-GPU (§9.6) to 863 |
| `map.html` | Ch. 1 §1.2, Ch. 4 | The hardware view: device → SMs → lanes, the machine the acts keep referring to |
| `lab.html` | Ch. 1–9 | The notebooks track the acts one stage behind |
| `atlas.html` | Ch. 3–7 | Vocabulary (Ch. 3–7), tables (Ch. 5 & 7), formula cards and a thread's life (Ch. 3–6) |

Deliberately out of scope: Ch. 8 (MRI reconstruction case study), Ch. 10 (parallel
programming & computational thinking as methodology), Ch. 11 (OpenCL), Ch. 12 (future
outlook). The site teaches the machine and the programming model, not the survey.

Per-fact sourcing, with chapter-and-section evidence from the book text, lives in
[`docs/v2-content-source.md`](docs/v2-content-source.md).

## Reading

Open `index.html` in a browser, or serve it:

```bash
cd gpu-exp
python3 -m http.server 8123
# → http://localhost:8123
```

Everything works from `file://` too — the pages make zero network requests.

Progress (acts read, un-redacted kernel tokens, the die map) and the light/dark theme are
stored in `localStorage` (`gpux2-progress`, `gpux2-theme`).

The repo also carries the v0 engine's regression suite (`npm test` → `node --test
'tests/**/*.test.js'`, zero dependencies). It pins the deterministic sim engines under
`engine/sim/` that the v0 pages used; the v2 site itself has no build step and no test
dependency.

## Design system

The "Lab Notebook" language: scientific-paper structure (serif display, numbered sections,
Fig. N captions) with pastel annotation warmth. Defined in `assets/tokens.css`; the contract
is `docs/v2-architecture.md`. Color semantics across every page and diagram:

**coral** = expensive/slow · **gold** = on-chip/reuse · **teal** = fast/good ·
**blue** = control/flow · **pink** = human annotation

Fonts (Fraunces / Karla / JetBrains Mono) are vendored locally in `assets/fonts/` — the site
makes zero network requests.

Diagrams are inline SVG driven by a shared pulse/scrubber engine (`assets/diagrams.js`):
`GPUFlow` (data pulses, code↔diagram hover binding), `GPUScrubber` (play/step/speed/seek
transport shared by every animated figure), `GPUStep` (cycle state machines).

## Publishing to GitHub Pages

The site is fully static — no build step, no dependencies, all paths relative — so it
publishes straight from the `v2` branch:

1. Repo **Settings → Pages → Build and deployment → Source: Deploy from a branch**
2. Branch: **`v2`**, folder: **`/ (root)`**
3. Save. The site goes live at `https://<user>.github.io/gpu-exp/` in a minute or two.

Notes:
- `.nojekyll` is committed so Pages serves files exactly as-is.
- All links/asset refs are relative, so the `/gpu-exp/` subpath works unchanged.
- Progress (read/checkpoint state) persists in `localStorage` per browser — it keys on
  `gpux2-*`, independent of the hosting origin.
- Lighthouse (post-publish): Accessibility 100 · Best Practices 100 · SEO 100.
- To preview locally: `python3 -m http.server 8123` from the repo root, then open
  `http://localhost:8123`.

## Sources & grounding

Concepts grounded in *Programming Massively Parallel Processors* (Kirk & Hwu, 1st ed.) —
used privately for accuracy; no book text is included. The owner's copy of the full text
lives uncommitted at `cudabook-fulltext.txt` (gitignored — copyrighted, never committed).
Content facts, with their book chapters and sections, are distilled in
[`docs/v2-content-source.md`](docs/v2-content-source.md); the site's design contract is
[`docs/v2-architecture.md`](docs/v2-architecture.md).

Two legacy documents describe the v0 site (dark, three.js, WebGL engine): 
[`docs/engine-api.md`](docs/engine-api.md) (the 3D engine API) and
[`docs/2d-architecture.md`](docs/2d-architecture.md) (the v0 2D chapter spec). The v0 pages
themselves remain reachable on the `main` branch; the `engine/` tree and its tests are kept
in this branch for reference.
