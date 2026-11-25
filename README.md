# GPU Explorer — v2 ("Lab Notebook")

An interactive field guide to **how a GPU is designed, why it's designed that way, and how
CUDA lets you use it** — for curious developers with zero CUDA experience.

Static multi-page site. No build step, no dependencies, fully offline.

## The idea

**One kernel, nine lenses.** A ~20-line tiled matmul appears on the home page with every CUDA
keyword blacked out. Each act of the course un-redacts its tokens; by the capstone you can read
every line. Every act is structured as **The Trade**: Constraint (physical why) → Design
(hardware answer) → Tax (programmer cost) → Trick (CUDA payoff).

## The path

| Act | File | Question it answers |
|-----|------|---------------------|
| 01 · Two Machines | `acts/01-two-machines.html` | Why does a second machine exist inside your computer? |
| 02 · The Launch | `acts/02-launch.html` | One line of C, and a million workers show up — who are they? |
| 03 · The Machine Room | `acts/03-machine-room.html` | You launched 1,024 threads — where are they actually standing? |
| 04 · The Ladder | `acts/04-ladder.html` | One shelf is 800× more expensive — a naive kernel visits it 2N³ times. |
| 05 · The Tile | `acts/05-tile.html` | The block already brought the data — the 2N³→2N³/16 trick. |
| 06 · The Fork | `acts/06-fork.html` | 32 lanes, one instruction — what happens when they disagree? |
| 07 · The Ruler | `acts/07-ruler.html` | Same 32 lanes, same instruction — one version costs 32× more. |
| 08 · The Cliff | `acts/08-cliff.html` | One extra register per thread made the kernel a third slower. |
| 09 · The Bit | `acts/09-bit.html` | 2.0 + 0.25 + 0.25 can equal 2.0 on a GPU. Both answers are right. |
| 10 · The Replay | `acts/10-capstone.html` | The same problem climbing 186 → 863 GFLOPS, rung by rung. |

Plus **`lab.html`** (six cumulative Colab notebooks + the local-run path) and **`atlas.html`**
(searchable reference: vocabulary, tables, formulas).

## Reading

Open `index.html` in a browser, or serve it:

```bash
cd gpu-exp
python3 -m http.server 8123
# → http://localhost:8123
```

Progress (acts read, un-redacted kernel tokens, die map) is stored in `localStorage`.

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

## Sources & grounding

Concepts grounded in *Programming Massively Parallel Processors* (Kirk & Hwu) — used privately
for accuracy; no book text is included. Content facts are distilled in
`docs/v2-content-source.md`. The v0 site (dark three.js engine) remains on `main` for reference.
