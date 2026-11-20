# GPU Explorer — Tree Experience Spec (authoritative)

**Status:** v1, manager-authored. This is the contract every implementation stream builds
against. Interfaces pinned in §11 are frozen; streams build to them. Re-read after any
compaction. Honors `docs/rebuild-prompt-v3.md` (content, determinism, colors, offline rules),
`docs/engine-api.md` (existing engine), `docs/content-audit.md` + `docs/content-fixes.json`
(the 43 corrections are law), and Kirk & Hwu 1st ed. (`cudabook-fulltext.txt`, on disk).

---

## 0. What changed and why — the user's four complaints, each dead

The user rejected the current interaction design. Their four complaints, and how this spec
kills each (evidence criteria in §10):

| # | Complaint | The fix in this spec | Evidence of death (§10) |
|---|---|---|---|
| 1 | "3d structure and how the data flow are actually being shown" — hierarchy not legible | **Tree model**: the GPU is one translucent nested hierarchy you navigate like a tree (root→GPC→SM→partition→execution units). Glass shells literally contain their children; depth cueing makes nesting read as nesting, not soup. | Root + per-level drill screenshots show parent ghost + sibling dim + child solidify; the visible-children test passes at every level. |
| 2 | "the data flow dots or lights … is weird" — floating meaningless particles | **Flow language rework**: flows travel ALONG real geometry traces (bus lanes, NoC, L1→L2→HBM vertical route, PCIe bridge), as coherent lane-pulse waves; coalescing merges/splits 32 lane-requests into 1–32 transactions; stalls grow queues backward; instruction issue lights a 32-lane row in one clock. No free-floating dots. | Every scenario screenshot shows flow ON a trace; numbers displayed equal engine/sim outputs exactly (parity tests). |
| 3 | "the 3d boxes serve no purpose other than lagging" — decorative meshes + poor perf | **Purpose mandate**: every mesh maps to a manifest node with a narrative; meshes without a node are removed. Perf: draw calls <300, instancing mandatory, geometry built once, adaptive quality ladder attached. | Mesh↔node audit (S6) lists 0 orphan meshes; draw-call + fps measured on heaviest level via selftest. |
| 4 | "the scroll is not smooth and nothing is intuitive" | **Smooth scroll-as-depth**: a damped spring on a tree-depth accumulator (no overshoot, never fights input); vertical scroll = descend/ascend, horizontal = orbit siblings; <400ms eased staging transitions, reversible; a first-timer understands "this is a GPU, click to go inside" in ≤10s. | Playwright scrub-both-ways at depth boundaries shows eased staging (no jumps); 10-second comprehension hero present; keyboard-only full traversal passes. |

The vision: **a dark, glowing, precise GPU you fly through like a tree** — translucent shells
revealing what is underneath, physical data flows along real paths, and a brilliant engineer
explaining *why every part was designed that way* at every node.

---

## 1. The tree manifest — the node catalog (THE core)

The experience is a hierarchy, not a tour of shots. The manifest is **data** with stable IDs,
parent→children links, per-node anchor positions, and a **role** (the narrative key, since 48
SMs share one warp-scheduler narrative). Geometry is built **once** from the manifest; the tree
is navigated, never rebuilt.

### 1.1 Design principles
- **Single parent, pure tree.** Every node has exactly one parent (except `gpu`, the root).
  Cross-references (e.g. "this scheduler lives in partition 0") live in narrative text, not in
  the tree graph.
- **Role-keyed narrative.** `NARRATIVE[role]` carries the WHY; instances inherit it. A node's
  facts that vary per instance (position, sibling index) are generated from the manifest.
- **Templates for repeated subtrees.** SM internals are a template instantiated per SM
  *lazily on drill* (rendering) but present in the manifest as a reusable spec. Per-instance
  node IDs are generated: `sm.{g}.{s}.sched.{p}` etc.
- **Nested shells at root.** `gpu` renders translucent nested shells (package → interposer →
  die → subsystems) so the root *visibly contains* its children. The shells themselves are
  anchor surfaces (`die.package`, `die.silicon`, already built by the machine) — they are not
  separate tree nodes, they are the root's translucent skin.
- **True scale.** Geometry is physically proportioned (per `engine/machine/layout.js`): the die
  is 64×52 units, an SM is 5.2×2.6, a partition ~1.3 wide, a lane cell ~0.06. The camera flies
  through ~4 orders of magnitude of scale. **No scale fakery** for levels 0–4; only the deepest
  teaching levels (a single lane's pipeline, register-file banks) may use a scale-stage
  magnification, clearly labelled "zoomed for visibility" (the existing memory.html discipline).

### 1.2 Node ID scheme
Dotted, stable, deep-linkable. Components map to existing machine anchors (§13 of engine-api)
where they exist; new anchors are added by S1's `manifest.js` (registered into the machine via
the existing `addPart`/`addInstanced` in `engine/machine/parts.js` — **S1 owns the manifest
data; S1 does NOT edit `engine/machine/parts.js`**; instead the manifest declares anchor plans
and `staging.js` resolves them against the machine at runtime).

### 1.3 The catalog — levels, roles, counts

```
gpu                                   ROLE: gpu-package           anchor: die.center + die.over (system shell)
├─ hostif                             ROLE: host-interface        (PCIe+NVLink+copy+cmdproc cluster)
│  ├─ hostif.pcie                     ROLE: pcie-bridge           anchor: bridge.pcie / bridge.curve
│  ├─ hostif.nvlink                   ROLE: nvlink-ports          (concept node; geometry: edge ports)
│  ├─ hostif.copy                     ROLE: copy-engine           (DMA engines — new small geometry near bridge)
│  └─ hostif.cmd                      ROLE: command-processor     (GigaThread engine — new geometry near xbar)
├─ gpc.{0..7}                         ROLE: gpc                   anchor: gpcN (8 nodes)
│  ├─ gpc.{g}.raster                  ROLE: raster-engine         anchor: raster.g        (8)
│  └─ gpc.{g}.sm.{0..5}               ROLE: sm                    anchor: sm.g.s          (48)
│     │   ── SM-internal TEMPLATE (instantiated per SM) ──
│     ├─ sm.{g}.{s}.sched.{0..3}      ROLE: warp-scheduler        (4 per SM, 192 total)
│     ├─ sm.{g}.{s}.disp.{0..3}       ROLE: dispatch-unit         (4 per SM)
│     ├─ sm.{g}.{s}.reg.{0..3}        ROLE: register-file-segment (4 per SM)
│     │  └─ sm.{g}.{s}.reg.{p}.banks  ROLE: register-banks        (teaching: 64KB/blk era-split, 32-bit banks)
│     ├─ sm.{g}.{s}.smem              ROLE: shared-mem-l1         (the 228KB shared/L1 band)
│     │  └─ sm.{g}.{s}.smem.banks     ROLE: shared-mem-banks      (teaching: 32 banks, conflict wall)
│     ├─ sm.{g}.{s}.icache            ROLE: instruction-cache
│     ├─ sm.{g}.{s}.constc            ROLE: constant-cache
│     └─ sm.{g}.{s}.part.{0..3}       ROLE: partition             (processing block, 4 per SM)
│        ├─ part.{p}.fp32             ROLE: fp32-row              (16 CUDA-core lanes)
│        │  └─ part.{p}.fp32.warp     ROLE: warp                  (teaching: 32 lanes = 1 warp = 1 issue/cycle)
│        ├─ part.{p}.int32            ROLE: int32-row             (16 INT32 units)
│        ├─ part.{p}.tensor           ROLE: tensor-core
│        ├─ part.{p}.sfu              ROLE: sfu                   (4 special-function units)
│        ├─ part.{p}.ldst             ROLE: ld-st                 (4 load/store units)
│        └─ part.{p}.fp64             ROLE: fp64                  (era note: absent book-era; Fermi+)
├─ xbar                                ROLE: crossbar-noc          anchor: xbar
│  ├─ xbar.smports                    ROLE: noc-sm-ports          (48 SM request ports)
│  └─ xbar.l2ports                    ROLE: noc-l2-ports          (6 L2 endpoints)
├─ l2.{0..5}                           ROLE: l2-slice              anchor: l2.N (6)
│  └─ l2.{i}.line                     ROLE: cache-line            (teaching: 128B line = 4×32B sectors)
├─ memctrl.{0..5}                      ROLE: memory-controller     anchor: memctrl.N (6)
│  └─ memctrl.{i}.ch                  ROLE: dram-channel          (HBM channel — wide bus)
└─ hbm.{0..5}                          ROLE: hbm-stack             anchor: hbm.N (6)
   ├─ hbm.{i}.dies                     ROLE: hbm-dram-dies         (stacked layers + TSVs)
   └─ hbm.{i}.if                       ROLE: hbm-interface         (1024-bit wide bus — why short+wide traces)
```

### 1.4 Counts
- **Die-visible pickable tree nodes (always built):** 1 (gpu) + 1 (hostif) + 4 (hostif children)
  + 8 (gpc) + 8 (raster) + 48 (sm) + 1 (xbar) + 2 (xbar ports) + 6 (l2) + 6 (memctrl) + 6 (hbm)
  = **91 nodes** on the die surface.
- **SM-internal template (lazily instantiated per drilled SM):** 4 sched + 4 disp + 4 reg +
  1 smem + 1 icache + 1 constc + 4 part = **19 template nodes/SM**; partition adds 6 units
  + 1 warp = **7/partition** → **47 nodes/SM** when fully expanded. Only the drilled SM (and
  optionally its GPC siblings at low detail) is expanded.
- **Teaching deep nodes:** register-banks, shared-mem-banks, cache-line, warp, dram-channel,
  hbm-dram-dies, hbm-interface — 7 teaching roles, scale-staged when entered.
- **Total unique roles for narrative:** ~36 (listed in §5.1).

### 1.5 Manifest schema (pinned — S1 builds, S2/S4/S5 consume read-only)

```js
// engine/tree/manifest.js
export const MANIFEST = {
  roles: { /* [roleId]: { name, tag, sem, hint, parentRole? } */ },
  nodes: [ /* flat list, generated; see below */ ],
  template: { /* SM-internal + partition-internal template specs */ },
};
// A node:
{
  id: 'sm.2.3', parentId: 'gpc.2', role: 'sm',
  anchor: 'sm.2.3',         // resolves via machine.anchor(id)
  hint: { dir:[x,y,z], dist, fov },  // camera framing for this node
  children: ['sm.2.3.sched.0', /* ... */],   // IDs; lazy template expansion for SM internals
  template?: 'sm-internals',   // present on SM nodes → expand on drill
  meta: { indexInParent: 3, siblingCount: 6, depth: 2 },
}
```
`roles` carries display metadata (name, tag, semantic color, camera hint class) reused across
instances. `nodes` is generated at module load from the die layout constants. The SM-internal
template is a function `(smNode) => node[]` so IDs/anchors are correct per instance.

---

## 2. X-ray / drill rendering — nested shells (S1 owns)

### 2.1 The three states of a node during navigation
At any moment the tree is in one **focus path**: `root → … → focused node`. For every node
relative to that path, one of three render states applies:

| State | When | Visual |
|---|---|---|
| **solid** | the focused node | full opacity, crisp edges, labels-on-hover, interactive children |
| **ghost** | an ancestor on the focus path (e.g. parent, grandparent) | **x-ray**: glass shell translucent (opacity ~0.10), depth-write off, its contained children still faintly visible so nesting reads; serves as the "you are inside X" frame |
| **dim** | a sibling or cousin off the focus path | opacity ~0.25, emissive scaled down ~0.4, non-interactive (raycast excluded) until re-focused |

Transitions between states are **eased on the shared tween clock** (`engine/tween.js`, advanced
by `machine.update`), 300–380ms `cubicInOut`. Reduced-motion: instant state swap (crossfade
200ms only, no scale/position flight).

### 2.2 The drill transition (descending)
On `drillIn(childId)`:
1. The parent goes **ghost** (glass opacity →0.10, children stay faintly visible).
2. Siblings of `child` go **dim** (and, if the screen is crowded, gently translate outward
   along their radial direction by ~15% of spacing — a "make room" drift, never a hard move).
3. The child **solidifies** (opacity→1) and the camera flies **into** it (dolly through its
   bounding volume; the world stays true-scale, so entering an SM is literally flying into a
   5.2-unit tile). Use `CameraDirector.flyTo` with a pose computed from the child's `hint`
   anchored at its world position; if the child is small, lower `dist` and tighten `fov`.
4. The child's own children (if a template, expand now) **resolve in** — fade from 0 to their
   resting emissive over the last 60% of the flight, so by arrival the interior is legible.

### 2.3 The ascend transition (reverses 2.2)
On `drillOut()`: camera dollies back out of the child, child goes solid→dim (or collapses its
expanded template), parent ghost→solid, siblings dim→solid. Fully reversible; scrubbing depth
across a boundary mid-flight cleanly reclaims (the camera director already does this for
timeline scrub — `setProgress` reclaims in-flight `flyTo`).

### 2.4 Depth cueing (so nesting reads, not soup)
- **Fog** is depth-aware: `FogExp2` density is recomputed per tree depth so the current level
  is crisp and deeper/farther levels fall into haze. Ancestor ghost shells get a fresnel rim
  (back-side additive, the existing `setHover` glow shell technique) so the "container" is felt.
- **Emissive attenuation by depth**: nodes off the focus path have emissive scaled by
  `machine.setEmissiveScale` per-stream (the quality ladder already exposes this).
- **Label LOD**: labels appear on hover only (existing behavior), and the focused node's
  immediate children show faint persistent micro-labels at close range.
- **No white hover frames** (already fixed — V1 subtle glow). Hover = the existing subtle
  rim glow + label sprite, nothing more.

### 2.5 Geometry build & performance
- **Built once** at module load from the manifest + `engine/machine/layout.js`. Never rebuilt
  during interaction — only show/hide/refocus/state-tween.
- **Instancing mandatory** for repeated arrays: the 48 SM interiors are instanced part types
  (one `InstancedMesh` per part type: fp32 rows, int32 rows, tensor cores, sfu, ldst, sched,
  disp, reg, smem) — a handful of draw calls for ALL SM interiors. At root distance these read
  as sub-pixel "what's underneath" density; they resolve as you zoom. Use the existing
  `engine/machine/parts.js` `addInstanced` pattern (S1 calls it; does not edit it).
- **Visibility culling by level**: at deep focus, hide sub-pixel geometry beyond a radius
  (e.g. when inside an SM, hide other GPCs' SM interiors — keep their glass shells). This keeps
  the heaviest level (SM depth + a running scenario) under the draw-call budget.
- **Logarithmic depth buffer** ON (`fx.js` renderer option) to span root→lane scale without
  z-fighting. Verify additive materials still render correctly (bloom threshold raised if needed).

---

## 3. Navigation model — scroll-as-depth, sibling orbit, breadcrumb (S2 owns)

### 3.1 The depth axis (scroll = tree depth)
A single continuous accumulator `d ∈ [0, maxDepth]` (integer = on a node; fractional = in
flight between levels). Vertical wheel/trackpad-scroll feeds `d`:
- **Smoothed, never fights the user**: `d` is driven through a **critically-damped spring**
  (response ~110ms, no overshoot). The user's input is never delayed beyond one frame; the
  spring only eases the *visual* staging, and a fresh input in the opposite direction
  immediately reverses (the staging transition is reversible mid-flight, §2.3).
- **Descend rule**: scroll-down past the +0.5 threshold of the current node's primary child
  → `drillIn(primaryChild)`. The primary child = the one nearest the screen center (or the
  last selected, if the user clicked one). On a leaf, scroll-down is a no-op (or orbits).
- **Ascend rule**: scroll-up past the −0.5 threshold → `drillOut()`.
- **Within-node scroll**: once settled on a node (|d − round(d)| < 0.1), further scroll-down
  with no primary child triggers an **orbit/pan across siblings** instead (see 3.2) — so the
  gesture always does something useful and never feels dead.

### 3.2 Sibling orbit (horizontal axis)
- Trackpad horizontal / `Shift+wheel` / `←` `→` → camera arcs along the **sibling rail**: a
  gentle arc passing over each sibling's anchor, snapping to the nearest sibling center on
  release (eased 280ms). The currently-centered sibling becomes the **primary child** for the
  next descend.
- This is the "pan across siblings" the user asked for. It replaces free-floating lateral
  camera drift with a purposeful rail.

### 3.3 Free orbit + rejoin
- Mouse/touch **drag** → `director.enterFreeFlight()` (OrbitControls aimed at the focused
  node's anchor). A "Rejoin the tree" pill appears (the existing `onModeChange('free')` hook);
  clicking it `director.rejoin()` (one eased flight back to the scripted pose at current depth).
- **Scroll never hijacks orbit**: wheel always feeds the depth axis; the demo's existing
  drag-threshold→free-flight pattern is preserved.

### 3.4 Breadcrumb + tree rail (always-on "where am I")
- **Top breadcrumb strip**: `gpu / gpc.2 / sm.2.3 / part.1` — clickable segments; clicking an
  ancestor flies up to it (ascend n times). Shows the **full path** so the user always knows
  parent + ancestry.
- **Left-edge tree rail**: a vertical mini-tree of the focus path with sibling ticks at each
  level (the focused sibling highlighted, others as small dots). Collapsible; keyboard
  focusable. This is the "you are here in the tree, here are your siblings" at a glance.
- **Sibling strip** in the detail panel: horizontal chips of the current node's siblings, click
  to orbit-to.

### 3.5 Keyboard (full access — non-negotiable)
| Key | Action |
|---|---|
| `↓` / `Enter` | drill into primary child (or focused child) |
| `↑` / `Esc` / `Backspace` | ascend |
| `←` / `→` | sibling orbit (prev/next sibling) |
| `Tab` | move focus across interactive elements (children, breadcrumb, scenario buttons) |
| `Space` / `P` | play/pause the active scenario |
| `.` (period) | step the active scenario one tick |
| `R` | reset the active scenario |
| `?` | toggle a keyboard-shortcut cheat sheet |
| `H` | toggle the HUD panels |
All `aria-live` narration; visible focus rings (existing HUD style).

### 3.6 Touch
Vertical swipe = depth; horizontal swipe = sibling orbit; tap a translucent child = drill;
two-finger drag = free orbit; pinch = zoom within free orbit. Native touch momentum, **no
scroll-hijack on touch** (the spring reads pointer deltas, not synthetic wheel).

### 3.7 The 10-second comprehension test (intuitive UX)
On `index.html` load: boot loader → hero. The hero shows the root GPU package slowly orbiting
with one line of display type: **"This is a GPU. Click anything to go inside."** A subtle
reticle sharpens over each translucent child. No instructions beyond that. Acceptance: a
first-time user, given 10 seconds, can state "it's a GPU and I click to drill in."

---

## 4. The flow language — physical flows along real geometry (S3 owns)

### 4.1 Principles — replace "weird dots" with a physical language
- **Flows travel ON traces**, never free-floating. A trace is a real path: a bus lane on the
  die, a NoC route across the crossbar, the vertical L1→L2→HBM route through the die stack,
  the PCIe bridge curve, an HBM channel. Traces are `FlowPath`s whose `via` points hug the
  machine geometry (the existing `FlowSystem.createPath` supports `from`/`via`/`to` against
  anchors — S3 rewrites the *packet rendering* to be trace-hugging waves, not scattered dots).
- **Bandwidth = lane density/width** (not random particle count): a wide HBM channel renders
  as a broad bright wavefront; the PCIe trickle renders as a thin sparse pulse. Lane count is
  visible as the wave's vertical extent across the trace.
- **Latency = travel time on a real cycle counter**: pulse travel time = `latencyCycles *
  timeScale / 100` (existing formula). The HUD shows the **true cycle count** ticking (from the
  deterministic sim engine driving the scenario). No invented numbers.
- **Coalescing = merge/split at the memory boundary**: 32 lane-requests render as 32 thin rays
  leaving a warp row; at the L2/HBM boundary they **visibly merge** into 1–32 transaction bars
  (the count comes from `engine/sim/coalescing-model.js` for the 4 patterns). Scattered access
  shows rays that *don't* merge — 32 separate transactions, visibly wasteful (grey ghost bars
  for fetched-but-unused bytes, the existing memory.html idiom).
- **Stalls = queue backpressure that grows backward**: a stalled path's pulses pile up, spacing
  compresses, the queue **grows backward along the trace** (away from the bottleneck), and
  red-shifts + a ⏱ glyph. This is the existing `FlowPath.setCongestion` behavior, kept and made
  more legible (clearer queue geometry, calmer color shift — no bloom smear).
- **Warp execution = one issue lights a 32-lane row in one clock**: an instruction issued from
  a scheduler sends a **green pulse wave** sweeping across its partition's 32-lane row (the
  existing `WarpBar` `'issuing'` state's lane wave). One clock, one row — the warp=32 lesson
  made physical.

### 4.2 Flow forms (the vocabulary — every flow is recognizably one of these)
| Form | Renders as | Encodes |
|---|---|---|
| **lane-pulse** | a coherent wavefront of light sweeping along a trace | bandwidth (wave width/density), latency (travel time) |
| **merge/split** | N rays converging into M transaction bars at a boundary | coalescing (M = transaction count from sim) |
| **issue-wave** | a green sweep across a 32-lane row | one warp instruction per clock |
| **queue-backpressure** | pulses piling + queue growing backward + red-shift + ⏱ | a stall / oversubscription |
| **scatter-ghost** | grey ghost bars for fetched-but-unused bytes | wasted bandwidth (strided/scattered access) |
No other flow forms. Every animation in a flow scenario is recognizably one of these five
(the rebuild-prompt's "motion vocabulary" discipline applied to flows).

### 4.3 Aesthetic (calm, glass-and-light)
- Palette is law (`engine/palette.js`): compute #76b900, data #35d0ff, special #ffb454,
  control #ff4d9e, host #a78bfa, stall #ff5d5d.
- Glow is restrained: bloom strength ≤0.55 (the quality ladder's balanced tier default),
  threshold high so only the pulse cores bloom, not whole traces. No bloom smears, no giant
  white hover frames (already gone).
- One `InstancedMesh` per trace for the pulse heads + one for the fading trail (existing
  FlowSystem architecture — S3 keeps the struct-of-arrays zero-allocation `update`).
- Packets carry a **shape glyph** paired with color (accessibility: color is never the only
  signal — non-negotiable #7 of rebuild-prompt): data = small ring, compute = small triangle,
  host = small square, stall = ⏱, control = small diamond.

### 4.4 The scenario catalog (contextual, calm — 1–3 per node, numbers from engine/sim)
Each scenario is bound to a set of nodes (the detail panel shows "Show traffic through this"
buttons from the node's `narrative.scenarios`). Scenarios run on the **deterministic sim
engines** (`engine/sim/**`); cycle numbers and counts are read from those engines, never
invented. Transport controls (Play/Pause/Step/Reset/speed) per non-negotiable #4.

| id | Scenario | Source sim engine | Numbers (parity-pinned) | Node contexts |
|---|---|---|---|---|
| `ldg-miss` | one LDG.E's 506-cycle journey: issue → addr gen → L1 miss → L2 miss → HBM → return → writeback | `instruction-tracer` + `memory-cost-model` | ~506 cy total, with the per-leg cycle breakdown | sm / part.ldst / l2 / hbm / memctrl |
| `hbm-l2-bw` | HBM→L2 aggregate bandwidth flow | `memory-cost-model` | 3.35 TB/s aggregate, ~200–300 cy | hbm / l2 / xbar |
| `host-launch` | host→GPU kernel launch: commands over PCIe, blocks scatter to SMs | `grid-math` + `scheduler-engine` | PCIe ~32–64 GB/s (trickle vs HBM 3.35 TB/s); block→SM LCG order | hostif.pcie / hostif.cmd / sm |
| `coalesce-32` | 32 lane-requests merge into 1–32 transactions; 4 patterns | `coalescing-model` | the 4 patterns' transaction counts/bytes/util% (parity test) | part.ldst / l2 / hbm |
| `warp-issue` | one instruction issued to a 32-lane row in one clock | `scheduler-engine` | issue rate, 32 lanes light | sm.sched / part.fp32.warp |
| `stall-backpressure` | a LOAD miss → queue grows backward, scheduler rotates (zero-overhead) | `scheduler-engine` + `memory-cost-model` | LAT=20, stall timer, warp-switch at 0 cost | sm.sched / l2 / hbm |
| `bank-conflict` | shared-mem 32 banks: broadcast vs stride-2 collision | `bank-conflict-model` | broadcast 1 wave vs k-way conflicts | sm.smem.banks |
| `barrier` | `__syncthreads()` sweep + release | `barrier-engine` | release at t69 (deterministic sine jitter) | sm.smem / sm (block scope) |
| `divergence` | warp split into path-A/path-B, serial exec, reconverge | `divergence-model` | burn 0/0/1/2/2 | part.fp32.warp |
| `tiling-traffic` | naive 2,000,000 vs tiled 200,000 transactions | `traffic-math` | 2N³ vs 2N³/T at N=100 T=10 | hbm / l2 / memctrl |
| `copy-engine` | async H2D copy over PCIe (trickle vs HBM) | `memory-cost-model` | PCIe ~32–64 GB/s vs HBM 3.35 TB/s | hostif.copy / hostif.pcie / hbm |

If a source's number is uncertain or era-dependent, the scenario HUD shows it **era-qualified**
and marks conflicts (the audit discipline — never silently invent).

### 4.5 Flow API (pinned — S3 builds; S1/S5 consume)
```js
// engine/flow.js (ADDITIVE rewrite — existing FlowSystem/FlowPath signatures preserved
// so engine-demo.html and smoke.mjs keep passing; new capabilities added)
import { FlowSystem } from 'engine/flow.js';
const flows = new FlowSystem(scene, { timeScale: 1.4, qualityScale: 1 });
const trace = flows.createTrace({           // NEW — trace-hugging wave path
  id, name, color, form: 'lane-pulse'|'merge-split'|'issue-wave'|'queue-backpressure'|'scatter-ghost',
  from, via, to,                            // anchors/Vectors (existing resolution)
  bandwidth, latencyCycles, capacity,       // existing encoding (kept)
  laneCount,                                // NEW — wave vertical extent (bandwidth width)
});
trace.setCongestion(k);                     // existing — kept, made more legible
trace.burst(n);                             // existing
// engine/tree/scenarios.js (NEW — S3)
import { SCENARIOS, runScenario } from 'engine/tree/scenarios.js';
const handle = runScenario('ldg-miss', { machine, flows, states, hud, director });
handle.stop();                              // tear down the scenario's traces + sim subscription
SCENARIOS.get('ldg-miss').nodes;            // ['sm','part.ldst','l2','hbm','memctrl']
```

---

## 5. The narrative — "why it was designed like this" (S4 owns)

### 5.1 The tone and the law
Every node's detail panel answers **WHY**, not just WHAT — a brilliant engineer explaining
decisions to a curious peer: direct, concrete, tied to tradeoffs (area, power, latency,
bandwidth, yield). Grounded in Kirk & Hwu 1st ed. (`cudabook-fulltext.txt`, on disk) + the
corrected site content + public specs. **Never invent numbers.** If sources conflict, mark it
(era-qualify or flag with a ⚠). The 43 audited corrections are law — never reintroduce them.

### 5.2 Per-role narrative schema (pinned — S4 builds `engine/data/tree-narrative.js`)
```js
export const NARRATIVE = {
  'warp-scheduler': {
    what: 'Picks one ready warp and issues one instruction per cycle to its 32 lanes.',
    why: [ /* 2–4 short paragraphs: the design decision + tradeoffs */ ],
    tradeoffs: [ 'area → throughput', /* ... */ ],          // optional, surfaced as chips
    numbers: [ { label:'issue rate', value:'1 instr/cycle' },
               { label:'warps/SM (book G80/GT200)', value:'24 / 32', era:'1st-ed' },
               { label:'warps/SM (H100)', value:'64', era:'modern' } ],
    scenarios: [ 'warp-issue', 'stall-backpressure' ],
    links: [ ['execution.html#scheduler', 'The scheduler playground →'] ],
    sources: [ 'Kirk&Hwu Ch.4 §4.3 (L3141, L3206, L3213)', 'site execution.html' ],
  },
  // ... one entry per role (~36 roles, see §1.3)
};
```

### 5.3 The ~36 roles and the WHY each must deliver (outline — S4 writes full prose)
- **gpu-package** — why a discrete GPU at all: specialize silicon for throughput; the package
  nests package→interposer→die→GPC so yield, power delivery, and signal integrity each get a
  layer. (sources: book Ch.1 device-bandwidth framing; H100 whitepaper)
- **host-interface** — why a distinct host boundary: the CPU is a latency machine, the GPU is a
  bandwidth machine; the bridge (PCIe/NVLink) + copy engines + command processor mediate the
  two clock domains. (Ch.1 host↔device bandwidth gap)
- **pcie-bridge** — why PCIe is "the tax": ~8 GB/s book-era / ~32–64 GB/s Gen4-5 vs device
  3.35 TB/s — the bottleneck *should* look like a bottleneck (coalescing transfers, async copy).
- **nvlink-ports** — why NVLink exists: PCIe was the ceiling for multi-GPU; NVLink is
  GPU-native, ~900 GB/s (H100), ~14× a Gen5×16 link. (site hardware.html, corrected)
- **copy-engine** — why async DMA: overlap host↔device transfer with compute; the copy engine
  runs independently of SMs so the 5-beat sequence doesn't serialize.
- **command-processor** — why a GigaThread engine: distribute blocks to SMs in hardware
  (transparent scalability — the same kernel runs on 8 or 132 SMs).
- **gpc** — why GPCs: physically partition raster+SM fabric for graphics heritage and yield;
  a GPC is a repeatable tile (6 SMs + a raster engine). (site hardware.html)
- **raster-engine** — why it's there: graphics heritage (triangles→pixels); explains the GPU's
  shape (thousands of small cores, not four big ones). (site)
- **sm** — the centerpiece: why an SM is built for **occupancy, not caches/OoO** — huge register
  file + many warps hide latency by switching; this is the single most important GPU idea.
  (Ch.4 §4.3 latency hiding L3206, zero-overhead scheduling L3213)
- **warp-scheduler** — why one instruction per cycle to 32 lanes: warp=32 because one issue
  covers one lane row per scheduler cycle; zero-overhead switching is the latency-hiding engine.
  (Ch.4 L3141–3163, L3213)
- **dispatch-unit** — why a separate dispatch stage: decouple "pick a warp" from "drive the
  execution units"; enables the dual-issue of an FP + a non-FP op. (site; book Fig.4.10)
- **register-file-segment** — why a giant register file: 64KB/block (book G80 8192 regs) to
  256KB/SM (H100); capacity, not speed (~1 cycle), is the constraint — registers ARE the
  latency-hiding buffer. (Ch.6 register arithmetic; audit correction: registers ~1 cy not 20)
- **register-banks** — why banked: one word per bank per cycle; allocation is per-thread so a
  warp's 32 threads read 32 banks in parallel. (Ch.6)
- **shared-mem-l1** — why programmer-managed scratch: bandwidth-amplifier + cooperation surface;
  ~30 cy, ~16× vs DRAM. The CGMA ratio forces reuse. (Ch.5 CGMA; audit: ~30 cy standardized)
- **shared-mem-banks** — why 32 banks: one warp reads one word per bank per cycle; stride-2 →
  2-way conflict serializes; padding fixes it. (Ch.5/9; site memory.html bank sim)
- **instruction-cache / constant-cache** — why read-mostly caches: instruction stream is shared
  (broadcast), constants broadcast if all lanes read the same address, else serialize to 32×.
- **partition** — why 4 processing blocks: parallel issue from 4 schedulers doubles/quad-ruples
  per-SM throughput; each block is self-sufficient (own scheduler, dispatch, regfile, units).
- **fp32-row / cuda-core** — why so many simple cores: throughput via width, not depth; no
  branch prediction because area goes to lanes. 1 clock per warp (site hardware.html).
- **warp** — the keystone teaching node: 32 lanes, one instruction, one clock — SIMT made
  human-friendly. (Ch.4 footnote; site glossary)
- **int32-row** — why dedicated INT: address arithmetic and loop counters don't compete with FP;
  dual-issue FP+INT keeps both pipes fed.
- **tensor-core** — why dedicated matmul silicon: matmul is arithmetic-intensity-bound; a
  matrix-in-matrix-out unit (D=A×B+C) beats general ALUs by orders of magnitude on the AI
  workload. Absent book-era; arrived Volta 2017. (site; modern spec)
- **sfu** — why special-function units: transcendental ops at 1/4 (book G80/GT200) to 1/8
  (H100-class) the FMA rate — era-qualified. (audit correction: era-split both rates)
- **ld-st** — why dedicated load/store units: decouple memory ops from compute so a miss doesn't
  stall the ALU pipe — the scheduler rotates instead.
- **fp64** — why ½-rate (Fermi+) / full (H100): HPC demand; absent book-era G80/GT200.
  (site evolution table; audit: era notes)
- **crossbar-noc** — why a full crossbar: any SM to any L2 slice (non-blocking); the cost is
  area² but it removes a bandwidth bottleneck inside the die.
- **noc-sm-ports / noc-l2-ports** — the 48↔6 fan: many SMs, few L2 slices; the crossbar
  arbitrates the many-to-few convergence.
- **l2-slice** — why a shared L2: coherence + bandwidth amplification before DRAM; ~250 cy.
- **cache-line** — why 128B lines / 32B sectors: DRAM granularity vs coalescing granularity;
  the coalescing lesson lives here (a strided lane wastes 7/8 of a sector — audit correction).
- **memory-controller** — why PHYs at the die edge facing HBM: short, wide traces for
  bandwidth-per-watt. (site hardware.html)
- **dram-channel** — why a 1024-bit wide bus: HBM trades depth for width — many slow dies in
  parallel beat one fast die. (HBM design rationale)
- **hbm-stack** — why HBM on an interposer around the die: bandwidth-per-watt wants short wide
  traces; the interposer brings HBM within mm of the die. (site; audit: 6 sites stylized, no
  per-stack byte claim)
- **hbm-dram-dies** — why stacked dies + TSVs: vertical integration multiplies capacity per
  footprint and keeps the wide bus short.
- **hbm-interface** — the wide+short philosophy in one node.

S4 must grep `cudabook-fulltext.txt` for each role's chapter anchors and cite them in `sources`.
Where the book is silent (tensor cores, NVLink, HBM, FP64 full-rate), cite the corrected site
content + mark "modern (post-book)".

### 5.4 Corrections pass (S4's first task, before writing narrative)
Apply the 43 accepted fixes from `docs/content-fixes.json` to `engine/data/**` (the data port
predates the corrections — e.g. `glossary-data.js` still has "960 GB/s" ×3). Then write
`tree-narrative.js` against the corrected data. Add `tests/tree-narrative.test.js` asserting 0
occurrences of the audited-out strings (the wave15 sanity greps: 0× "960 GB/s", 0× "1024
threads (1st-ed era)", "four friends"/mall analogy intact where the book confirms it, etc.).

---

## 6. HUD integration (S1 builds the panels in `engine/tree/view.js`; S2 wires state)

The HUD is HTML/CSS over the canvas (existing `engine/hud.js` glassmorphism + `assets/hud.css`).
The tree experience adds:

- **Tree rail** (left edge, `engine/tree/breadcrumb.js` → S2 owns the file): vertical mini-tree
  of the focus path + sibling ticks. Collapsible; keyboard focusable.
- **Breadcrumb strip** (top): clickable path segments (also S2's `breadcrumb.js`).
- **Detail panel** (right, built by S1's `view.js` from `NARRATIVE[role]`): WHAT (1–2 lines) →
  **WHY** (the paragraphs, the pedagogical heart) → numbers chips (era-qualified) → tradeoff
  chips → scenario buttons → deep-links. `aria-live` for the WHY on node change.
- **Status chip** (bottom corner, existing `hud.createStatus`): `node · depth · cycle` (cycle
  ticks when a scenario runs).
- **Scenario controls** (bottom, existing `hud.createControls`): Play/Pause/Step/Reset/speed —
  bound to the active scenario.
- **Legend** (existing `hud.createLegend`): the 6 semantic pairs, always visible.
- **Quality + minimap**: quality controls (existing); minimap only at root/system depth (it
  becomes the tree rail's job deeper).

---

## 7. index.html flagship + hardware.html + chapter deep-links (S5 owns)

### 7.1 index.html — the flagship
Rebuild as: **boot loader → hero (root orbit, "This is a GPU. Click to go inside.") → tree
explorer (the main experience, scroll-driven depth + breadcrumb + detail panel + scenarios) →
"the full curriculum" section (deep-links to all chapter pages + the 5 rewire-facts from the
current index) → footer.** The corrected current index content (the 15-stop tour text, the 5
facts, the where-to-next) is ported as the narrative/scenario source and as the 2D fallback
beneath. On WebGL failure (`boot.webglGate`), the current 2D index renders as fallback (keep it
in the DOM, hidden when 3D is active). One renderer, one canvas, fully offline.

### 7.2 hardware.html — the deep spec reference
Shares the same engine (`engine/pages/tree-experience.js` shared wiring). The tree explorer is
embedded (deep-linkable to any node, e.g. `hardware.html#node=sm.2.3`); the existing
encyclopedia + evolution table + instruction-tracer stay as 2D HUD sections that *sync* with
the tree focus (selecting an evolution row morphs the die to that era's proportions — the
existing wave1 plan; selecting an encyclopedia entry focuses the same node in the tree).

### 7.3 Chapter deep-links
Every narrative `links` entry deep-links into the corrected 2D chapter pages
(`execution.html#scheduler`, `memory.html#coalescing`, etc.). The chapter pages stay corrected
2D curriculum — **no stream touches them** (they are the fallback tier + the deep curriculum).
The tree node's "see the full story →" button opens the right anchor.

### 7.4 engine-demo.html — the internal proving ground (S5 owns; keeps working)
S5 updates `engine-demo.html` to exercise the new tree + flow + scenario APIs (a "labs" menu:
drill the tree, run each scenario, toggle quality). Must stay green: `?selftest=1` prints
`SELFTEST PASSED {fps, drawCalls, scrubOk, ...}` with drawCalls <300 and fps ≥55. This is the
manager's primary integration smoke.

---

## 8. Camera & scroll rules (smooth, reversible, reduced-motion) — S2

- Every staging transition ≤400ms, `cubicInOut` (S1's `staging.js` and S2's camera flight share
  the tween clock via `machine.update`). Reduced-motion: cut (no flight), state crossfade ≤200ms.
- Scroll smoothing is a **critically-damped spring on the depth accumulator** — fast attack
  (~110ms), zero overshoot, instantly reversible. It must never fight the user: a reverse input
  immediately flips direction. Test: scrub forward through a drill, then immediately scrub back
  mid-flight — the staging reverses cleanly (the camera director's existing scrub-reclaim
  guarantees this for camera; S1's staging must do the same for node states).
- Ambient drift is time-only, added on top of the pure pose, never accumulates (existing
  director discipline) — disabled under reduced-motion.
- `prefers-reduced-motion`: cuts not flights, instant state morphs, scenario transport still
  works (Step is the primary mode). Full keyboard walkthrough must be understandable.
- Mobile: shorter camera distances, slower pacing, larger HUD targets, native touch momentum.

---

## 9. Performance budget

- **60 fps @1080p** on Apple Silicon / modern discrete GPU; degrade gracefully (not a cliff).
- **Draw calls <300** per scene on the heaviest tree level (SM depth + a running scenario).
  Current full-machine scene is ~190; the tree adds instanced interiors (~20–30 draws) + flow
  traces (~10). Stay under 300 via visibility culling by level (§2.5).
- **Instancing mandatory** for all repeated arrays (SM interiors, lanes, packets, HBM layers).
- **Geometry built once**, never rebuilt during interaction.
- **Zero per-frame allocations** in render/scenario loops (existing engine discipline).
- `devicePixelRatio` capped at 2 (existing); adaptive quality ladder attached (`quality.attach`),
  starting mid-tier (balanced), measuring real frame times, stepping live.
- Tab hidden → no rendering (`governor.shouldRender()` gate).
- Logarithmic depth buffer ON to span root→lane scale.

---

## 10. Acceptance criteria (evidence-based, per the 4 complaints)

S6 (QA) produces the evidence; manager verifies before merge.

**Complaint 1 — hierarchy/translucency legible:**
- [ ] Root screenshot: nested shells (package/die/GPCs/SMs) read as nested glass, not soup.
- [ ] Per-level drill screenshots (root→gpc→sm→part→unit): parent ghost + sibling dim + child
  solidify all visible in the same frame.
- [ ] Breadcrumb + tree rail always reflect the correct focus path; a reviewer can state the
  current node, parent, and siblings from the screenshot alone.
- [ ] `tests/tree-core.test.js`: the manifest resolves every node's anchor; every node has a
  role in `NARRATIVE`; the focus-path state machine produces correct ghost/dim/solid sets.

**Complaint 2 — flows meaningful and beautiful:**
- [ ] Each of the 11 scenarios: a screenshot showing flow ON a trace (not floating dots); the
  displayed cycle/transaction numbers match `engine/sim` parity tests exactly.
- [ ] Coalescing merge/split is visible (32 rays → 1–32 bars per pattern).
- [ ] Stall backpressure visibly grows a queue backward + red-shifts + ⏱.
- [ ] Issue wave lights a 32-lane row in one clock.
- [ ] `tests/tree-flows.test.js`: scenario parity numbers (ldg 506 cy, coalescing 4 patterns,
  traffic 2M vs 200K, barrier t69, divergence burn 0/0/1/2/2) match sim engines.

**Complaint 3 — geometry purposeful + perf:**
- [ ] Mesh↔node audit (S6): every visible mesh maps to a manifest node; 0 orphan decorative
  meshes.
- [ ] Selftest on heaviest level: `drawCalls < 300` and `fps ≥ 55` (Playwright measurement).
- [ ] `npm test` green (existing 180 + new tree-* tests).

**Complaint 4 — smooth scroll + intuitive UX:**
- [ ] Playwright scrub both directions across depth boundaries: mid-transition frames show
  eased staging (no jumps); reverse input flips direction within one frame.
- [ ] Hero present: "This is a GPU. Click to go inside." + a reticle; 10-second comprehension.
- [ ] Keyboard-only full traversal (root→leaf→root) passes.
- [ ] Reduced-motion walkthrough: cuts not flights, fully understandable.

---

## 11. Interface contracts (FROZEN — every stream builds to these)

### 11.1 `engine/tree/manifest.js` (S1) — consumed by S2, S4, S5
Exports `MANIFEST = { roles, nodes, template }` per §1.5. `nodes` is a flat array; each node
has `{ id, parentId, role, anchor, hint, children, template?, meta }`. `roles[roleId] =
{ name, tag, sem, hint }`. A `nodeById(id)` and `childrenOf(id)` helper exported.

### 11.2 `engine/tree/staging.js` (S1) — consumed by S2, S5
```js
import { TreeStager } from 'engine/tree/staging.js';
const stager = new TreeStager({ machine, scene });
stager.build();                      // build all geometry once
stager.setFocusPath([pathIds]);      // sets ghost/dim/solid for the path (tweened)
stager.drillIn(nodeId);              // descend (tweened; reversible)
stager.drillOut();                   // ascend
stager.expandTemplate(smNodeId);     // SM-internal lazy build
stager.on('change', ({ path, node, states }) => {});  // S2 listens → breadcrumb/camera
stager.dispose();
```
`states` = `{ ghost:[ids], dim:[ids], solid:[ids] }` so S2/HUD can mirror.

### 11.3 `engine/tree/navigation.js` (S2) — consumed by S5
```js
import { TreeNavigator } from 'engine/tree/navigation.js';
const nav = new TreeNavigator({ stager, director, machine, hud, reducedMotion });
nav.attach(el);                      // wheel/touch/keyboard listeners (scroll-as-depth)
nav.focusNode(nodeId);               // programmatic (breadcrumb click, scenario context)
nav.on('focus', ({ node, path }) => {});  // S5 updates hero/detail
nav.dispose();
```

### 11.4 `engine/tree/scenarios.js` (S3) — consumed by S1 (detail panel), S5
```js
import { SCENARIOS, runScenario } from 'engine/tree/scenarios.js';
const h = runScenario(id, { machine, flows, states, hud, director, cycleSink });
h.stop();
SCENARIOS.get(id) === { id, title, nodes:[roleIds], cycleSource:'sim:<engine>' };
```

### 11.5 `engine/data/tree-narrative.js` (S4) — consumed by S1 (detail panel)
```js
import { NARRATIVE, nodeNarrative } from 'engine/data/tree-narrative.js';
NARRATIVE[role];                     // { what, why[], tradeoffs?, numbers[], scenarios[], links[], sources[] }
nodeNarrative(nodeId);               // resolves role from manifest, returns NARRATIVE[role]
```

### 11.6 Shared wiring `engine/pages/tree-experience.js` (S5)
The one function each page calls: `mountTreeExperience({ mount, pageMood, startNode })` → boots
renderer + machine + stager + nav + flows + HUD + breadcrumb, returns a handle with
`{focusNode, runScenario, dispose}`. `index.html` and `hardware.html` both use it.

---

## 12. Stream ownership & order

| Stream | Scope | Model | Depends on | Status |
|---|---|---|---|---|
| S1 | tree-core (manifest + staging + view) | glm-latest | spec only | — |
| S2 | tree-nav (navigation + scroll + breadcrumb) | glm-latest | S1 §11.2 (pinned) — may stub to start, integrate when S1 lands | — |
| S3 | flows (flow.js additive rewrite + scenarios) | glm-latest | spec only | — |
| S4 | narrative (corrections + tree-narrative) | kimi-k3 | spec only | — |
| S5 | pages (index + hardware + tree-experience + engine-demo) | glm-latest | S1–S4 §11 (pinned) | — |
| S6 | QA (screenshots + report) | open-fast | S5 merged | — |

**Order:** S1–S4 dispatched in parallel (disjoint ownership; build to pinned interfaces).
S2 may begin against the pinned `TreeStager` interface with a stub, integrating when S1 lands.
S5 dispatched after S1+S2 merge (the explorer shell), building against S3/S4's pinned
interfaces (stubbed if not yet landed, integrated on their merge). S6 after S5. Manager merges
+ verifies each, iterating polish until screenshots make a designer nod.

---

*The bar: a dark, glowing, precise GPU you fly through like a tree — every shell translucent
and legible, every flow a fact on a real path, every node a design decision explained. Not "it
works" — amazing.*
