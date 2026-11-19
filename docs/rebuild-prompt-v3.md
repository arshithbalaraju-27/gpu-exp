# PROMPT — Rebuild GPU Explorer as a cinematic, 3D, data-flow-first experience

## Mission

GPU Explorer (this repo) is already a complete, accurate, offline static site that teaches GPU architecture from CUDA code down to silicon, grounded in Kirk & Hwu's *Programming Massively Parallel Processors* (1st ed.) with modern H100-era facts layered on. **The content is right. The experience is flat.** Today everything is 2D SVG/DOM: static blueprints, CSS-grid thread cells, divs that change color. It reads like an excellent textbook with widgets.

Rebuild it so the GPU feels like a **physical machine you fly through**: a real 3D die, literal data packets streaming through buses and caches, warps that visibly stall and get switched, blocks that fly to SMs, barriers that pulse and lock, and state changes that animate as physical transitions — not class swaps. The guiding fantasy: **you are a drone camera inside a working GPU, and every byte, warp, and stall is a visible object.**

You are rebuilding the *presentation layer*. The pedagogy, curriculum order, all data tables, all numbers, the deterministic checkable simulations, and the writing are the source of truth — port them, do not rewrite or invent facts.

---

## Inspiration DNA — the quality bar, and what to steal from each reference

The target is Awwwards Site-of-the-Day craft. Three references define the moves; each contributes a different organ to this rebuild.

### 1. storytelling.noomoagency.com (Awwwards SOTD, 7.87) — the primary structural model

- **Scroll = a cinematic timeline.** Their camera journey is authored as one master timeline; scroll position maps to a moment on it, and every bound value — camera, lights, scene state, copy — updates from that mapping (GSAP ScrollTrigger). Adopt this exactly: the hero journey is *scroll-scrubbed*, reversible, and only auto-plays on request.
- **Motion with purpose.** Large camera moves happen ONLY at chapter transitions; within a scene, object animation stays subtle and ambient. Pacing accelerates across transitions, stays calm within scenes. Every movement has one role; nothing competes for attention. Write this into every scene spec.
- **Two moods mark the narrative.** Their world shifts light→dark to mark "feeling" vs "knowledge" halves — the regrade itself tells you a new chapter began, without explicit navigation.
- **Adaptive quality ladder.** ~8 quality levels; starts mid-tier, measures actual device performance, then steps up/down live (glass detail, AA, render resolution, reflections) without rebuilding the renderer.
- Craft details worth porting: handcrafted draw-order for transparent meshes; separate mobile timeline with its own pacing (not a scaled-down desktop); graceful "WebGL context failed — don't feel lost" fallback page; opt-in hover sounds (subtle glass tones per crystal).
- And the discipline note: they *cut* features that didn't serve the story (interactive fire broke depth perception). Removing is part of the process — if an effect doesn't teach, it goes.

### 2. mosbyfiles.com (Awwwards SOTD, 7.23) — the conceptual model

- **One committed metaphor, executed everywhere.** The whole site is a physical dossier: navigation IS the concept. Color-coded folder tabs are the categories; the full taxonomy is readable before you click anything.
- Translation for GPU Explorer: **the site IS the machine.** Navigation is not a menu bar — it's a labeled schematic of the die (the minimap becomes the nav). The chapter taxonomy (Software → Hardware → Execution → Memory → MatMul) reads as stations on the machine, visible before you enter any of them.
- **Three typefaces, three jobs:** condensed grotesque = loud display; book-face = reading prose; monospace = metadata/stamps/captions. Nothing overlaps. This discipline is hard to fake and instantly readable.
- The archive stays visible behind what you're reading — a live index pinned at the edge. You always feel the whole cabinet.
- Their craft = restraint + commitment + *writing with a point of view*. Your writing already has a voice — protect it.

### 3. bleibtgleich.dev (Awwwards SOTD 7.46 + Developer Award) — the motion-craft model

- An almost all-type site that never sits still, because **every motion derives from a consistent vocabulary** — rectangles, masks, blurs. By the third appearance of an effect you recognize it as the site's signature.
- **The loader that becomes the logo**: counter climbs 0→100 bottom-left; a thin rule splits the screen; elements arrive diagonally, staggered; a simple rectangle is revealed and then *morphs* into the identity; text lines emerge like ink coming into focus (blur → sharp).
- **Two laws to obey everywhere**: (1) a morph must start from a simple shape so the transformation reads; (2) an entrance can be a *material* (ink focusing) rather than a direction.
- Their stacking-certificates hover (papers landing on a desk, slightly askew, clip-path reveal, 0.9→1 scale) is the model for our spec-sheet hovers.

### The translation layer — what each becomes in GPU Explorer

- **Scroll = timeline** (Noomo): the hero journey and every guided sequence is scroll-bound and scrubbable both directions; auto-play is the accessibility alternative, never the only path.
- **One metaphor** (Mosby): the interface IS the machine — nav-as-die-map, chapters-as-stations, the whole taxonomy visible up front.
- **Motion vocabulary** (bleibtgleich): pick ~4 primitives and derive *everything* from them — (a) ink-focus text reveals, (b) packet streams along curves for data, (c) physical morphs for state changes, (d) camera flights/cuts for chapter shifts. Document them; every animation in the site must be recognizably one of the four.
- **Materials mean something** (Noomo): glass = memory/caches (data visibly passes *into* and *through* them), matte dark metal = structure, emissive glow = active compute, magenta emissive = control logic.
- **Mood regrades as chapter marker** (Noomo): each chapter regrades the world's ambient light/fog/hue to its semantic color — software = violet host light, hardware = green compute light, execution = magenta control light, memory = cyan data light, matmul = all four converging. The regrade *is* the chapter transition.

---

## Non-negotiables

1. **Content parity.** Every concept, analogy, callout, spec table, code sample, glossary term, quiz question, and concrete number on the current site must survive. The current pages are the canonical content inventory — read them fully before writing a line of new code.
2. **Accuracy.** Stay grounded in Kirk & Hwu 1st ed. framing plus the modern facts already on the site. If you need a new fact, mark it clearly; never silently invent specs.
3. **Determinism and checkability.** The current site's superpower is that every simulation is deterministic and hand-checkable (LCG-seeded block shuffles; A[i][j]=i+j, B[i][j]=2i−j; the Thread(2,3)/Block(2,3)→C[32][23] protagonist; the cycle-stepped scheduler engine). Keep every one of these engines and their exact numbers. 3D is the new *skin*, not a new physics.
4. **Controls everywhere.** Every scene keeps Play / Pause / Step / Reset / speed, and parameters a user can tweak to *break* the machine (occupancy collapse, coalescing off, divergence on). "Play, step, and break" is the site's soul.
5. **Color semantics stay exactly:** green = compute/CUDA cores, cyan = data/memory paths, amber = special units (tensor/SFU), magenta = control (schedulers/barriers), violet = host/CPU, red = stalls/bad patterns. Every particle, glow, material, and legend obeys this.
6. **Performance.** 60 fps at 1080p on Apple Silicon / any modern discrete GPU. See the performance budget below.
7. **Accessibility.** `prefers-reduced-motion` gets a fully functional low-motion mode (cuts instead of camera flights, state crossfades instead of particle storms). Full keyboard access to every interactive component. WebGL-unsupported browsers get a graceful fallback to the current 2D pages (keep them working as the fallback tier).
8. **Still a static, offline site.** A build step (Vite) is fine, but the final output must be a static bundle that runs from `python3 -m http.server` or even `file://` with zero network calls. Vendor all libraries locally.

---

## What exists today (read all of this first)

- `index.html` — hub: clickable SVG die blueprint, 15-stop guided data-path tour, component card system, 10-stage journey strip.
- `hardware.html` — SVG die explorer (die view + exploded SM view, ~24-entry component encyclopedia) + "follow one instruction through an SM" pulse simulator (FFMA / SIN / LDG with cycle counts).
- `software.html` — annotated vector-add `.cu`, nvcc pipeline stepper, grid configurator with reverse-lookup challenge, memory sequence diagram.
- `execution.html` — **warp scheduler playground** (cycle-stepped deterministic engine, 2 SMs × 4 slots, utilization bars), barrier simulator (mall analogy), divergence lane demo.
- `memory.html` — hierarchy explorer (then/now dual specs), one-load journey, coalescing demo (4 patterns, 128 B segments), tiling traffic calculator, bank conflict sim.
- `matmul.html` — the finale: 10×10 grid of 10×10 blocks, N=100, TILE_WIDTH=10, 141-step phase player with flying packets, barriers, per-phase product chips, traffic meters (2N³=2,000,000 vs 2N³/T=200,000).
- `glossary.html` — ~55 searchable terms + 15-question reshuffling quiz.
- `assets/style.css` — full design system (dark theme, semantic palette, `.sim` framework, float-notes, folds).
- `docs/superpowers/specs/…` — existing design spec, worth reading.

**Treat the inline JS engines (scheduler state machine, matmul phase state machine, coalescing cost model, traffic math) as portable logic.** Extract them into shared ES modules and drive the new 3D scenes from them.

---

## The new architecture

### Stack

- **Three.js** (latest stable, vendored as `three.module.js`) + vanilla ES modules. No React, no framework — the current codebase is dependency-free vanilla; keep that spirit.
- **GSAP + ScrollTrigger** (vendored) — the scroll-as-timeline system (the Noomo model) and all state-transition tweens.
- **Vite** for dev + a static `dist/` build (no server, no runtime network).
- Optional: subtle **bloom postprocessing** (UnrealBloomPass) for the glow aesthetic — must have a quality toggle and be off in low-power mode.
- 2D HUD is HTML/CSS layered over the canvas — reuse and evolve the current design system (`assets/style.css` tokens: `--green #76b900`, `--cyan #35d0ff`, `--amber #ffb454`, `--magenta #ff4d9e`, `--violet #a78bfa`, `--red #ff5d5d`, dark `#07090d` base).

### Art direction, typography & signature moments

- **Typography — three faces, three jobs** (Mosby discipline): a heavy condensed grotesque for display/section titles (the loud layer); the current clean sans for all reading prose; the existing mono for code, addresses, cycle counters, and metadata "stamps". Never swap duties; the mono counter is what makes numbers feel like instrument readouts.
- **The boot loader** (bleibtgleich's loader-that-becomes-the-logo, GPU-ified): first visit opens grey/empty; a cycle counter climbs 0→100% bottom-left in mono; a thin rule splits the screen; then a single rectangle is revealed — a chip — which morphs into the die as the camera pulls back to reveal the whole machine, while the title lines come into focus like ink (blur→sharp). Skippable after 1.5s, shown once per session, pure cut in reduced-motion mode.
- **Custom cursor**: a small reticle that sharpens to a "+" over interactive components with a soft magnetic pull toward targets; off entirely on touch devices.
- **Chapter transitions**: no reloads — a choreography where the current machinery recedes (dolly back + fade), a huge condensed-type title card of the next chapter passes through, the world regrades to the chapter's mood hue, then the new scene resolves. ~800 ms, eased; straight cut in reduced-motion.
- **Pinned machine-status corners** (bleibtgleich's pinned identity): a live status chip pinned to the bottom corners — current chapter · current cycle · active flows — tightening to center at the footer.
- **Spec-sheet hovers** (bleibtgleich's stacking certificates): in the evolution table and component lists, hovering a row slides its spec card up from the bottom edge with a clip-path reveal, scaling 0.9→1, stacking above previously opened ones with a slight askew — papers landing on a desk.
- **Optional sound** (Noomo's crystal tones): off by default, one opt-in toggle persisted; hovering components plays subtle tones, stepping plays soft ticks, a barrier release resolves one chord. Never auto-plays, degrades silently.

### Site shape: keep the multi-page structure, share one 3D module

Stay multi-page exactly as today (`index.html`, `hardware.html`, `software.html`, `execution.html`, `memory.html`, `matmul.html`, `glossary.html`) — same URLs, same nav, deep links untouched. Each page owns **one WebGL canvas and one 3D scene** focused on its chapter's machinery. What's shared is the **code, not the runtime**: one `engine/` ES-module library (die builder, Camera Director, Flow Engine, State-Shift Choreographer, HUD helpers, simulation engines) imported by every page, so the die looks and behaves identically everywhere and each page instantiates only the machinery it needs. The hero journey lives on `index.html` as one uninterrupted camera flight; its chapter stops deep-link into the other pages as they do today.

### Global systems to build first (the engine layer)

1. **The Machine (scene graph).** One procedurally-built 3D model of the whole system, used by every chapter:
   - A host **CPU board** floating at the left (violet accent), with system DRAM beside it.
   - A **PCIe/NVLink bridge** (cyan) connecting to the GPU.
   - The **GPU die**: 8 GPCs (each = 6 SM blocks + a raster engine), a full-width **crossbar/NoC**, 6 **L2 slices**, memory controllers, and 6 **HBM stacks** physically arranged around the die edge (like H100). Everything to real relative proportions.
   - One **exploded SM** in a designated GPC (or a dedicated "x-ray bay" off to the side): 4 partitions, each with warp scheduler + dispatch unit, 16 FP32 lanes, 16 INT32 lanes, tensor core block, 4 SFUs, 4 LD/ST units, register file segment; plus shared memory/L1 band, instruction cache, constant cache.
   - Labeling: 3D is unlabeled by default; **hover** shows a label sprite + outline glow; labels fade in by zoom level (LOD labels).
2. **The Camera Director.** Two drive modes: (a) **scroll-scrubbed** — a master timeline where scroll progress maps to a moment, and camera, packets, states, and narration are all bound to it (scrub both directions, reversible, no state corruption); (b) **free orbit** — users grab control at any time (OrbitControls), and a "Rejoin the tour" button flies back to the current scripted shot. Motion-with-purpose rules apply everywhere: large camera moves ONLY at chapter/scene transitions, calm ambient drift within scenes; pacing accelerates across transitions and rests within scenes. Respect reduced-motion (cut, don't fly).
3. **The Flow Engine (literal data flows — the heart of the rebuild).** A reusable particle/packet system:
   - `FlowPath`: a curve (CatmullRom / TubeGeometry) between any two components.
   - `FlowEmitter`: spawns **packets** (instanced glowing quads with short trails) along a path at a rate and density that encode real numbers — bandwidth → density/speed, transaction count → packet count, latency → travel time (scaled, with the true cycle count shown in HUD).
   - Packets are colored by semantics (cyan = data, green = compute results, violet = host-side, red = stalled/conflicted).
   - **Congestion is visual**: a stalled or oversubscribed path visibly backs up — packets slow, cluster, and shift red; the backed-up queue physically grows. This is how "memory wall" becomes visceral.
   - Hovering a flow shows a tooltip with the real numbers (e.g. "HBM → L2: 3.35 TB/s aggregate, ~200–300 cy").
   - Implementation constraint: thousands of packets must be **one InstancedMesh or Points cloud** per path group — never individual meshes.
4. **The State-Shift Choreographer.** Every state change is an animated physical transition, never a class swap:
   - Warp states (READY / ISSUING / STALLED-ON-MEMORY / DONE) are distinct visual forms: e.g. READY = compact glowing bar, ISSUING = stretched bar with pulsing leading edge crossing 32 lanes, STALLED = desaturates to amber with a visible "waiting" tether stretching toward memory, DONE = collapses into a small checkmark tick.
   - Transitions between forms are tweened (scale/color/position morphs, 200–400 ms).
   - Barrier = a **magenta ring/plane** that sweeps across the block; warps arriving early visibly dim and dock at it; when all arrive, the ring flashes green and releases everyone together.
   - Divergence = a warp bar **physically splits** into two masked half-bars that execute serially, with grey ghost lanes for the masked side, then visibly re-fuses (reconvergence).
5. **The HUD layer (2D, HTML).** Evolves the current `.sim` framework:
   - Glassmorphism panels (blurred, translucent, thin borders) that slide in from edges.
   - **Narration strip** at the bottom of each scene — keep the current voice: concrete numbers, second-person, e.g. "SM0: block B5 retires — slot freed", "35 × −19 = −665". This text is a feature; port the wording.
   - **Inspector card** on the right — port the component encyclopedia cards verbatim (name, role, 3 facts, latency chip, cross-link).
   - **Minimap**: a 2D schematic of the die with a dot showing where the camera currently is, and chapter waypoints — click to fly.
   - **Controls bar**: Play/Pause/Step/Reset/speed + scene-specific params (sliders/chips, ported from current pages).
   - Legend strip with the semantic color swatches on every scene.
6. **The Simulation Engines (logic layer).** Extract the current inline JS engines into modules: `scheduler-engine.js` (cycle-stepped, LCG-seeded), `matmul-engine.js` (141-step state machine + trace generation), `memory-cost-model.js` (latency/transaction math), `coalescing-model.js`, `traffic-math.js` (2N³ vs 2N³/T). The 3D layer subscribes to engine events and renders them. **The engines stay deterministic and unit-testable.**

---

## Chapter-by-chapter specification

### `index.html` — The Hero Journey (new centerpiece)

One continuous **scroll-driven** camera journey following a single kernel launch end-to-end — the Noomo model: scroll position maps to a master timeline; camera, packet streams, warp states, and narration are all bound to it. Scrub forward and backward freely; an auto-play toggle runs the same timeline hands-free (and becomes the default in reduced-motion mode). The Flow Engine carries the story. Stops (narrated, and each deep-links into its chapter):

1. **Host** — main() runs, cudaMalloc allocates (violet memory slots materialize in system DRAM).
2. **H2D** — a stream of cyan packets crosses the PCIe bridge into HBM (packet density shows ~32–64 GB/s vs HBM's 3.35 TB/s — the bottleneck should *look* like a bottleneck).
3. **Command processor** — the launch command decodes (magenta pulse).
4. **Blocks scatter** — the grid appears as a lattice of glowing tiles above the die; blocks peel off and fly down into SM docking bays across all GPCs, any order.
5. **Warp birth** — camera dives into one SM; a 128-thread block gets sliced by hardware into 4 warp bars of 32 lanes.
6. **Schedule & issue** — a warp bar slides to the scheduler, issues one instruction across 32 lanes (green pulse wave sweeps the lane array).
7. **The stall** — a load misses: a packet flies out to L2 → DRAM (long cyan trip, red-tinted stall timer), and *in the same cycle* the scheduler rotates to another ready warp — zero-overhead switching shown as an instant snap.
8. **Cooperation** — shared memory tiles load; barrier ring sweeps and locks.
9. **Retire & return** — block collapses to a green tick, D2H packets fly home, C lands in system DRAM.

Include chapter-select chips so users can jump into any stop's chapter. The current index.html 15-stop tour text is the narration source — port and tighten it.

### `hardware.html` — The Die

- The 3D Machine is the stage. **Zoom levels** driven by camera shots: L0 system view (CPU+bridge+die) → L1 die → L2 one GPC → L3 the exploded SM bay → L4 one partition (scheduler, dispatch, cores, register segment) → optional L5 a single CUDA core's pipeline.
- **Hover** = raycast highlight + label; **click** = camera tween to the component's shot + inspector card (port the entire ~24-entry encyclopedia verbatim: role, 3 facts, latency chip, cross-link).
- **X-ray mode**: per-layer opacity sliders (silicon → blocks → SMs → sub-SM parts).
- **"Follow one instruction through an SM"** — port the pulse simulator: FFMA / SIN.F / LDG.E chips, Play/Step/Reset, cycle counter. Now as 3D: a glowing instruction orb travels warp pool → scheduler → dispatch → correct execution unit → register file writeback; the LDG.E run shows the full stall + warp-switch drama with the cycle badge going red.
- The **18-year evolution table** (G80 → Hopper) stays as a 2D HUD table, but selecting a row **morphs the 3D die** to that era's rough proportions (SM count, HBM vs GDDR, tensor cores appearing in Volta) — a physical "watch the GPU evolve" moment.
- Port the occupancy fold (10 vs 11 registers → 3 vs 2 resident blocks) as an interactive: drag a "registers per thread" slider and watch SM docking bays physically empty.

### `software.html` — The Code

The code is inherently 2D — keep the annotated `.cu` as a beautiful HUD code panel (port the 11-region annotation system and sticky annotation card), but make the machine-side parts physical:

- **nvcc pipeline as a 3D conveyor**: the `.cu` file splits into host (violet) and device (green) streams that travel down two physical conveyor lines; PTX → SASS → cubin → fatbin as stations the file passes through; JIT detour shown when the cubin doesn't match. Port the 7 steps + narrations.
- **Grid configurator in 3D space**: the grid materializes as a 3D lattice of blocks floating above the die (thread cells inside each block); sliders for gridDim/blockDim update the lattice live; the index-formula panel and focus-element derivation (port the math and the red "outside this grid" state) stay in HUD. The reverse-lookup challenge game ports as-is: target element announced → user clicks the right block, then the right thread cell inside it, with attempt-counted hints.
- **Five-beat memory sequence** (cudaMalloc → H2D → launch → D2H → cudaFree) becomes a camera-shot sequence through the host/device boxes with the packet stream — port the moving-packet behavior and the "every thread runs the kernel" burst.

### `execution.html` — The Engine Room

The flagship 3D scene. Port the scheduler engine exactly (WARP=32, LAT=20, 2 SMs × 4 block slots, LCG block order, same per-warp synthetic programs, same utilization thresholds).

- Each SM is a **glass tower** with 4 docking bays. The block queue is a floating chip strip; blocks fly in and dock as they're assigned (deterministic order preserved).
- Inside an SM, each resident warp is a **32-lane bar** whose *form* encodes state via the State-Shift Choreographer (READY / ▶ issuing / @mem countdown / ✓ done). The scheduler's current pick gets a magenta cursor glow.
- The two **issue lanes** (ALU green / LOAD cyan) physically light per issue — 8 lane boxes as in the current version.
- A **LOAD stall** fires a packet to the L2/DRAM towers; the warp's tether to the outstanding packet stays visible until data returns; the tower's utilization bar dims toward red < 35% (port thresholds), and the narration strip keeps the top-3 events per cycle.
- Controls: LAUNCH, Play, Step·1 cycle, Reset, speed 1–10, grid size chips (3×3/4×4/5×5), warps/block chips (1/2/4). Port the 3 guided experiments foldout (collapse occupancy; watch a LOAD become a stall; watch the queue refill) — now as one-click scenario buttons that configure and run the sim.
- **Barrier simulator**: 3D warp bars racing along tracks to a magenta barrier plane; early arrivals dim and dock; release flashes green together. Port the mall-analogy narration and the paired code pane.
- **Divergence demo**: the 32-lane bar physically splits into path-A (green lanes) and path-B (amber lanes) ghost halves, executes serially with masked grey lanes, then re-fuses; two issue-slot cards burn in sync. Port the phase pills and the Volta independent-thread-scheduling note.

### `memory.html` — The Data Journey

- **The hierarchy as a real tower**: HBM at the base → L2 floor → L1/shared floor → register file at the top, sized to relative capacity (each floor ~1000× the one above is the *teaching point — show both true capacities and a "zoomed for visibility" note*). A load's journey is a packet climbing the tower with a live cycle counter; travel time scaled to latency (1 / ~30 / ~200–300 / ~400–800 cy) so the DRAM trip *feels* eternal. Port the "then · G80" vs "now · H100" dual capacity chips per floor and the log-scale latency bar chart in HUD.
- **Coalescing in 3D**: global memory as a wall of 128 B segment blocks; 32 threads' requests render as rays from a warp bar; coalesced = rays converge into 1–4 segment blocks that light and travel; stride/scattered modes show 8+ segments lighting with grey **ghost cubes** for fetched-but-wasted bytes. Port all 4 patterns, the hex-address labels, the transaction/bytes stats strip, and the bandwidth-utilization bar (100% → ~3%). Keep the VMD case-study foldout.
- **Tiling traffic calculator**: keep the sliders (N, T, hardware select) and the math verbatim (2N³ → 2N³/T, CGMA, shared-bytes budget with the "too big for a 16 KB SM!" warning) in HUD — but visualize the two traffic regimes side-by-side as **two flow lanes into the die**: naive = a dense red flood of packets, tiled = a thin cyan stream, literally 10× fewer particles at T=10.
- **Bank conflict sim**: 32 bank columns; "thread i → word i" = 32 balls landing in 32 banks, one wave; "thread i → word 2i" = collisions that visibly queue and serialize in red. Port the padding-fix prescription.

### `matmul.html` — The Grand Finale

The full 3D production, driven by the existing 141-step phase engine (same state machine: loadA → loadB → bar1 → mac k=0..9 → bar2 → … → write; same deterministic data: A[i][j]=i+j, B[i][j]=2i−j, N=100, TILE_WIDTH=10, protagonist Thread(2,3) of Block(2,3) → C[32][23]).

- **The C matrix as a glowing 10×10 block lattice** floating above the die. "Run all 100 blocks" sends blocks flying into SM towers across the die; retired blocks turn green ✓; afterwards the lattice becomes a cyan→amber **heat map** of final C values (same normalization as current).
- **Focus mode (default)**: camera locked on Block(2,3)'s SM bay. The six mini-grids become 3D: two big translucent global-memory slabs (A and B) hovering off-die, and two **shared-memory tile racks** inside the SM. Per phase: packets fly from the A/B slabs to the tile racks (3 flying packets per load — port this), the magenta barrier ring sweeps and locks between loads and MAC, then the focus thread's MAC step fires **green operand pulses** (As[2][k] × Bs[k][3]) across its lane with the live arithmetic in HUD ("35 × −19 = −665"), Cval readout big and central.
- Warp-membership tinting on the 100-thread block (3 full warps + 4-thread tail) ports to the 3D thread grid; clicking any thread refocuses.
- Port *everything* from the current player: phase ribbon p0–p9, product chips per phase, per-thread counters (20 loads / 100 FMAs / 200 shared reads), traffic meters (red 2N vs green 2N/T bars; whole-matrix 2,000,000 vs 200,000), the code-region auto-highlight sync with the kernel source panel, the hand-check trace foldout for phases 0–1, and the "why it works" cards (two barriers two jobs; barrier 2 = the #1 silent bug; tiling trades traffic for occupancy).
- The kernel source stays a 2D annotated code panel (port the 11 clickable regions with their what/why/which-silicon explainers).

### `glossary.html`

Keep as a light 2D page (search, filters, expandable cards, the 15-question reshuffling quiz with retry-missed). Give it the new visual skin only. It's reference material — don't force 3D here. `/` shortcut to focus search stays.

---

## Performance budget

- 60 fps at 1080p on Apple Silicon; degrade gracefully (not a cliff) on integrated GPUs.
- **Draw calls**: < 300 per scene. **Instancing is mandatory** for: CUDA-core lane arrays (InstancedMesh), data packets (single Points/InstancedMesh per flow), thread/warp cells, matrix lattices.
- Cap `devicePixelRatio` at 2. **Adaptive quality ladder** (Noomo model): ~6–8 tiers; start mid-tier, measure real frame times over the first seconds, then step up/down live — particle counts, bloom, AA, render resolution, reflection detail — without rebuilding the renderer. Plus a manual High/Medium/Low/Auto override.
- Reuse one renderer/one canvas per page; build scene geometry once on load and never rebuild it during interaction — only show/hide/refocus. Shared modules mean zero duplicated scene-construction code across pages.
- No per-frame allocations in the render loop (pre-allocate vectors/quaternions; object pools for packets).
- Pause rendering entirely when the tab is hidden.
- **Mobile is its own choreography, not a scaled-down desktop** (Noomo lesson): shorter camera distances, slower pacing, larger HUD targets, reduced particle budgets, native touch momentum (no smooth-scroll hijack on touch).

## Accessibility & fallbacks

- `prefers-reduced-motion: reduce` → camera *cuts* between shots (no flights), particle storms become static count badges + crossfades, ambient animation stops. Everything must remain fully understandable in this mode.
- Keyboard: every component reachable via focus + Enter to inspect; tour advances with arrow keys; visible focus states. Keep `aria-live` narration.
- WebGL detection: if unsupported/failed, serve the current 2D pages as fallback (keep them in the bundle as the `legacy` tier) with a small banner.
- All narration text also rendered as text (screen-reader readable), never audio-only.
- Color semantics must never be the *only* signal — pair color with icon/shape (e.g. stalls get a "⏱" glyph, packets get distinct shapes per type).

## Data fidelity checklist (acceptance test)

Before declaring done, verify — programmatically where possible:

- [ ] Matmul protagonist computes C[32][23] identical to the current site; phase-0/1 trace tables match; traffic counters read 20/100/200 and 2,000,000 vs 200,000.
- [ ] Scheduler engine: same block→SM assignment order (LCG seed), same utilization thresholds (red < 35%), same narration events at the same cycles.
- [ ] Coalescing: 4 patterns produce the same transaction counts, bytes fetched/wanted, utilization percentages as the current demo.
- [ ] Traffic calculator: same formulas and the same verdict text for the same inputs (e.g. naive 2N vs compute time ratio).
- [ ] Component encyclopedia: all ~24 hardware entries + 14 blueprint entries ported with identical facts and latency chips.
- [ ] Glossary: all ~55 terms, all 15 quiz questions, retry-missed flow intact.
- [ ] Evolution table: all 7 eras' specs unchanged.
- [ ] No concept lost: the #1 misconception (thread ≠ core), the mall analogy, SPMD ≠ SIMD, two silent handoffs, VMD case study, book §6.3 register arithmetic, barrier-2 bug, DRAM-wearing-a-trench-coat local memory — all present.
- [ ] Reduced-motion mode passes a full walkthrough of every scene.
- [ ] Offline check: build output runs with zero network requests.
- [ ] 60fps measured on the heaviest scene (matmul "Run all 100 blocks"); no GC stutter over a 60s run.
- [ ] Motion vocabulary: every animation on the site is recognizably one of the 4 documented primitives (ink-focus / packet stream / state morph / camera move) — audit and prune anything that isn't.
- [ ] Scroll journeys scrub backward and forward flawlessly — no state corruption, no orphaned packets, no stuck camera.
- [ ] Loader: shown once per session, skippable after 1.5s, never blocks content for more than 2s; reduced-motion gets a static title card.
- [ ] WebGL failure produces Noomo-style graceful messaging ("WebGL unavailable — don't feel lost") that routes to the 2D fallback pages.

## Working style & milestones

Work in this order, keeping the site green at every milestone:

1. **M1 — Engine layer**: renderer + scene graph + Camera Director + Flow Engine + State-Shift Choreographer + HUD framework, with the die built and hover/click/inspect working. (Nothing else proceeds until this is solid and fast.)
2. **M2 — Hero journey** (`index.html` tour) narrated end-to-end.
3. **M3 — Hardware** (die explorer + instruction tracer + evolution morph).
4. **M4 — Execution** (scheduler playground, barrier, divergence — engines extracted to modules with unit tests proving parity with current behavior).
5. **M5 — Memory** (tower, coalescing wall, calculator lanes, banks).
6. **M6 — Matmul finale** + glossary reskin + polish pass (legend consistency, empty states, focus states, performance tiers).
7. **M7 — QA**: run the full data fidelity checklist; fix everything; only then is it done.

Do not delete the current 2D pages until the fallback tier is wired and the fidelity checklist passes. Commit per milestone.

---

## The bar

The result should move like **bleibtgleich** (a small consistent motion vocabulary used with total discipline), commit like **Mosby's Files** (one metaphor — the interface IS the machine — executed everywhere, down to the nav), and flow like **Noomo's storytelling site** (scroll as a cinematic timeline, motion with purpose, materials that mean something). Layer that over Bartosz Ciechanowski-grade pedagogy and an NVIDIA die shot: a dark, glowing, precise machine you can orbit, fly through, and interrogate — where every animation is a fact, every particle count is a number from the spec sheet, and a learner can pause anywhere and check the arithmetic by hand.
