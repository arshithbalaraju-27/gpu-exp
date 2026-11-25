// ============================================================================
// execution-content.js — mechanical port of the educational content of
// execution.html ("Execution — What happens when you press Enter on <<<>>>")
// into reusable ES-module data.
//
// SOURCE PAGES
//   execution.html — all content except one cross-page note (see NOTES below).
//   software.html  — only the "SPMD ≠ SIMD" callout (software.html section 6,
//                    float-note .note-key). That note was requested in NOTES
//                    but does NOT exist on execution.html (execution.html only
//                    mentions SIMD inside the "SIMT — one instruction, 32
//                    lanes" recap card). Copied verbatim from software.html.
// Source pages were not modified.
//
// TEXT FIDELITY CONVENTIONS
//   - Narration strings that originate in <script> JS (scheduler events/strip,
//     barrier phases, divergence phases) keep their literal text exactly,
//     including embedded HTML tags such as <b>...</b> and
//     <code>__syncthreads()</code> (those tags are part of the JS strings).
//   - Text originating in HTML markup (prose, experiments, notes, recap cards,
//     table) is ported as rendered plain text: inline tags dropped, HTML
//     entities decoded to glyphs (— – × → · … ≈ ≠ “ ” ’ ✓ ▶ etc.).
//     &nbsp; in source is decoded to the U+00A0 character (runtime value identical).
//   - Multi-line original source strings are joined with one space, exactly
//     matching visible rendered text.
//   - Dynamic concatenation is captured using {placeholders} (see each export
//     comment); static fragments surrounding placeholders are verbatim.
//
// COUNTS
//   SCHEDULER_NARRATION: 10 event templates, 4 strip templates, 4 issue-label
//     templates, 6 constants, 4 instruction names, 1 util-threshold record.
//   EXPERIMENTS: 3. BARRIER_PHASES: 9 (incl. mall-analogy section intro).
//   DIVERGENCE_PHASES: 5. RECAP_CARDS: 4. ENTITY_TABLE: 4 rows.
//   NOTES: 11 strings (heading + 2 handoffs, 6 float-note callouts,
//     GT200/H100 scale note, SPMD ≠ SIMD note from software.html).
//   EXTRA: hero/section prose, legends, code samples, term tooltips (8),
//     templated UI labels, footer — so no page prose/narration is lost.
// ============================================================================

// --------------------------------------------------------------------------
// 1. SCHEDULER_NARRATION — JS-built narration of #wsim-narr plus per-SM issue
//    labels from wsRender in execution.html.
//
//    Placeholders: si=SM index; b=block id; w=warp id within block;
//    ins=instruction name (FADD|FMUL|FMAD|LD.GLOBAL); lat=LAT(20);
//    n=count (idle resident-warps count); blocks=total grid blocks;
//    resident=blocks grabbed at launch (min(blocks, NSM*NSLOT)); nsm=NSM(2);
//    cycle=cycle counter; events=messages joined by `joiner`.
//    `p` preserves the priority of the original event object {p, m}:
//    events are sorted ascending by p, then only the first 3 are shown.
//
//    Additional placeholders in strip: g=grid side length;
//    blockDim=WARP*wpb; wpb=warps per block (1|2|4);
//    warpsSuffix=" warps" when wpb>1, otherwise " warp";
//    residentWarps=NSLOT*wpb (upper bound of resident warps per SM).
//
//    utilThreshold is a faithful DATA record of the red-gauge rule, not a
//    narration string: wsRender adds class "low" when tot > 0 && pct < 35;
//    CSS `.ubar-fill.low` is red while the default fill is green.
// --------------------------------------------------------------------------
export const SCHEDULER_NARRATION = {
  constants: { WARP: 32, LAT: 20, NSM: 2, NSLOT: 4, ISSUE_WINDOW: 4, ISSUE_LAT: 4 },
  instructionNames: ["FADD", "FMUL", "FMAD", "LD.GLOBAL"],
  joiner: " · ",
  events: [
    {
      id: "kernel-launch",
      p: 0,
      template: "kernel launched — {blocks} blocks queued; the hardware grabs {resident} for {nsm} SMs in arbitrary order (blocks are independent: any block may go to any SM that has room for it).",
    },
    {
      id: "load-data-arrived",
      p: 2,
      template: "SM{si}: load data arrived for B{b}/W{w} — READY again",
    },
    {
      id: "warp-done",
      p: 3,
      template: "SM{si}: B{b}/W{w} finished its last instruction — warp DONE",
    },
    {
      id: "load-stall-begin",
      p: 1,
      template: "SM{si}: B{b}/W{w} waits on GLOBAL memory — STALLED for {lat} cycles (red)",
    },
    {
      id: "block-retires-slot-freed",
      p: 0,
      template: "SM{si}: block B{b} retires — slot freed",
    },
    {
      id: "queued-block-takes-slot",
      p: 0,
      template: "SM{si}: queued block B{b} takes the slot — any SM, any order (transparent scalability)",
    },
    {
      id: "no-ready-warp",
      p: 4,
      template: "SM{si}: no READY warp at this dispatch window — lanes IDLE; more resident warps would hide this",
    },
    {
      id: "all-resident-warps-stalled",
      p: 4,
      template: "SM{si}: ALL {n} resident warps are stalled — lanes IDLE; more resident warps would hide this",
    },
    {
      id: "warp-issue",
      p: 3,
      template: "SM{si}: scheduler picks B{b}/W{w} — issues {ins} ×32 lanes (SIMT)",
    },
    {
      id: "kernel-complete",
      p: 0,
      template: "kernel complete — all {blocks} blocks retired at cycle {cycle}",
    },
  ],
  strip: [
    {
      id: "cycle-prefix",
      template: "<b>cycle {cycle}:</b> {events}",
    },
    {
      id: "ready-before-launch",
      template: "<b>Ready.</b> Press LAUNCH — the hardware will grab blocks for both SMs in arbitrary order.",
    },
    {
      id: "config-changed-grid",
      template: "<b>Config changed:</b> grid {g}×{g} = {blocks} blocks · blockDim {blockDim}. Press LAUNCH.",
    },
    {
      id: "config-changed-warps-per-block",
      template: "<b>Config changed:</b> blockDim {blockDim} = {wpb}{warpsSuffix} per block → up to {residentWarps} resident warps per SM. Launch and watch the utilization gauges — this is occupancy in action.",
    },
  ],
  issueLabels: [
    {
      id: "issue-load",
      template: "issue: {ins} ×32 · B{b}/W{w} → off to memory (cyan)",
    },
    {
      id: "issue-alu",
      template: "issue: {ins} ×32 · B{b}/W{w} (green)",
    },
    {
      id: "idle-live",
      template: "idle — no ready warp this cycle",
    },
    {
      id: "idle",
      template: "idle",
    },
  ],
  utilThreshold: {
    thresholdPct: 35,
    gaugeClass: "low",
    conditionSource: "tot > 0 && pct < 35",
    cssClassRule: ".ubar-fill.low { background: var(--red); }",
  },
};

// --------------------------------------------------------------------------
// 2. EXPERIMENTS — the three guided experiments from "Experiments to run"
//    (execution.html section #scheduler, <details class="fold">).
//    title = leading <strong> sentence; body = remaining item text verbatim.
// --------------------------------------------------------------------------
export const EXPERIMENTS = [
  {
    title: "Collapse the occupancy.",
    body: "Set warps/block = 1 and relaunch: each SM now holds only 4 resident warps, so when they stall on memory at roughly the same time the utilization gauge dips — the 4-cycle dispatch window leaves the SM with no one else to issue. More resident warps = more ways to hide a memory wait (this simulator animates a 20-cycle wait as a stand-in — real book-era global loads stall for hundreds of cycles: the book's worked example uses 200 (Ch. 6.4), and this site's memory page models DRAM at ~600).",
  },
  {
    title: "Watch a LOAD become a stall.",
    body: "Step slowly. A cyan LD.GLOBAL lights the lanes for one cycle — then that warp’s chip turns red and counts down from 20 (an animation scale — real stalls run to hundreds of cycles) while the scheduler instantly moves on.",
  },
  {
    title: "Watch the queue.",
    body: "When a block retires, the next queued block takes the freed slot — often on the other SM. Blocks flow in any order because no block ever depends on another.",
  },
];

// --------------------------------------------------------------------------
// 3. BARRIER_PHASES — narration of the barrier simulator (#bar-narr).
//    phase "intro" is the section's mall-analogy prose ((execution.html
//    section #barrier): "four friends drive to a mall, shop separately
//    (parallel!), but nobody leaves until all four are back at the car".
//    phase "ready-static" is the initial HTML text before barInit replaces it.
//    All subsequent entries are exact JS narration strings.
//    Placeholders: w = arriving warp index; n = number waiting at barrier.
// --------------------------------------------------------------------------
export const BARRIER_PHASES = [
  {
    phase: "intro",
    text: "Warps inside a block run at different speeds — the scheduler picks them at will, and memory answers some warps faster than others. But many kernels need a rendezvous: warp 3 must not read shared memory that warp 0 hasn’t written yet. That’s what the block-wide barrier is for. The book’s analogy: four friends drive to a mall, shop separately (parallel!), but nobody leaves until all four are back at the car.",
  },
  {
    phase: "ready-static",
    text: "<b>Ready.</b> Press Start — four warps of ONE block race toward the barrier.",
  },
  {
    phase: "ready",
    text: "<b>Ready.</b> Press Start — four warps of ONE block race toward <code>__syncthreads()</code>. They arrive at different times; the barrier makes them leave together.",
  },
  {
    phase: "phase-1",
    text: "<b>Phase 1.</b> Each warp loads its slice of the tile into shared memory — warps hit memory differently, so they arrive at the barrier at different times.",
  },
  {
    phase: "first-arrival",
    text: "<b>W{w} arrived first — and is HELD.</b> A barrier is a rendezvous: it cannot pass until every warp of the block arrives. Early warps simply wait (dimmed).",
  },
  {
    phase: "arrival",
    text: "<b>W{w} arrives — {n}/4 warps now at the barrier.</b> The early birds stay held; the barrier has not released.",
  },
  {
    phase: "release",
    text: "<b>Barrier released!</b> All 4 warps arrived, so they all leave together — every warp’s shared-memory writes are now visible to the whole block. Phase 2 begins.",
  },
  {
    phase: "done",
    text: "<b>Done — and notice what never happened:</b> no OTHER block was involved. <code>__syncthreads()</code> is block-scope ONLY. The hardware never synchronizes across blocks; grid-wide ordering comes from kernel boundaries (or cooperative launches).",
  },
  {
    phase: "paused",
    text: "<b>Paused.</b> Press Start to resume.",
  },
];

// --------------------------------------------------------------------------
// 4. DIVERGENCE_PHASES — narration of the divergence demo (#div-narr).
//    Order follows DIV.ph: -1 ready, 0 evaluate, 1 path A, 2 path B,
//    3 reconverge. Verbatim JS strings (masked lanes are grey; both paths
//    execute serially before reconvergence).
// --------------------------------------------------------------------------
export const DIVERGENCE_PHASES = [
  {
    phase: "ready",
    text: "<b>Ready.</b> Step through the warp’s execution one scheduler decision at a time.",
  },
  {
    phase: "evaluate",
    text: "<b>evaluate:</b> every lane runs the condition on its own thread ID. t0–t15 take the A path (green), t16–t31 take B (amber). One warp, two camps — but only ONE instruction stream.",
  },
  {
    phase: "path-a",
    text: "<b>path A:</b> the scheduler issues A() for the whole warp. Lanes 16–31 are masked off (grey) — they idle through the issue slot. In the pre-Volta SIMT model this demo follows, inactive lanes cannot skip ahead — one program counter per warp.",
  },
  {
    phase: "path-b",
    text: "<b>path B:</b> now the else path executes, lanes 0–15 masked. The warp walked BOTH branches serially — divergence means paying for both.",
  },
  {
    phase: "reconverge",
    text: "<b>reconverge:</b> in this classic pre-Volta model all 32 lanes come together again (typical, not guaranteed on Volta+). Score: 2 issue slots burned for one if/else. Had every thread chosen the same path, it would have been 1 — that is the throughput cost of divergence.",
  },
];

// --------------------------------------------------------------------------
// 5. RECAP_CARDS — four summary cards under "Why it’s built this way"
//    (execution.html section #recap).
//    title = badge text; text = card body.  preserves source &nbsp;.
// --------------------------------------------------------------------------
export const RECAP_CARDS = [
  {
    title: "transparent scalability",
    text: "Blocks never depend on each other, so the hardware runs them in any order, on any number of SMs. The same binary executes correctly on a 2-SM laptop chip or a 132-SM H100 — just faster. The price of that freedom: blocks cannot synchronize with each other. (Ch. 4.3)",
  },
  {
    title: "latency hiding, not caches",
    text: "A CPU hides a slow memory system with huge caches and branch prediction. A GPU simply finds another warp whose data is already in registers. That’s why GPUs spend their silicon on arithmetic instead of cache — and why occupancy (enough resident warps) is a performance lever a CPU programmer never thinks about. (Ch. 4.5)",
  },
  {
    title: "zero-overhead switching",
    text: "Registers are statically partitioned among all resident warps the moment blocks are assigned. A warp switch repoints the scheduler — nothing is saved, restored or flushed. But registers are only one ceiling: shared memory, warp slots and block slots bound occupancy too (and the 2048-thread/SM cap); for tiled kernels, shared memory is usually the killer. A launch is rejected outright only when even a single block cannot fit.",
  },
  {
    title: "SIMT — one instruction, 32 lanes",
    text: "You write scalar per-thread code; hardware executes it warp-wide on parallel lanes. SIMT is what makes GPU code feel like scalar C while running like SIMD. Its tax is divergence: when threads disagree, the warp pays for every path.",
  },
];

// --------------------------------------------------------------------------
// 6. ENTITY_TABLE — "Thread · warp · block · grid — who owns what".
//    Keys preserve all six source columns:
//      entity=Entity, whoCreates=Who creates it, size=Size,
//      canSyncWith=Can synchronize with, livesIn=Where it lives,
//      meaning=Role (what the entity means / does).
// --------------------------------------------------------------------------
export const ENTITY_TABLE = [
  {
    entity: "Thread",
    whoCreates: "you — one per element of your data, indexed by threadIdx",
    size: "1 scalar worker",
    canSyncWith: "all other threads of its block (barrier, shared memory, atomics)",
    livesIn: "inside one warp, on one SM",
    meaning: "does your math",
  },
  {
    entity: "Warp",
    whoCreates: "the HARDWARE — sliced from a block",
    size: "32 consecutive threads (implementation detail)",
    canSyncWith: "only itself — __syncwarp(), votes and shuffles",
    livesIn: "in the warp scheduler of one SM",
    meaning: "unit of scheduling and execution: one instruction, 32 lanes",
  },
  {
    entity: "Block",
    whoCreates: "you — 2nd launch parameter of <<<grid, block>>>",
    size: "up to 512 threads (1st-ed era) — the 1024-thread limit arrived with Fermi (compute 2.0, 2010)",
    canSyncWith: "only threads inside the block — nobody else, ever",
    livesIn: "entirely on ONE SM (resources allocated as a unit)",
    meaning: "unit of assignment and cooperation",
  },
  {
    entity: "Grid",
    whoCreates: "you — 1st launch parameter",
    size: "all blocks of one launch",
    canSyncWith: "only via a cooperative launch (or a kernel boundary)",
    livesIn: "spread across all SMs of the device",
    meaning: "one kernel launch",
  },
];

// --------------------------------------------------------------------------
// 7. NOTES — all note/callout strings from execution.html.
//    Entries 0–2 cover "The two silent handoffs": the section heading plus
//    its two named handoffs (the full section prose also survives in EXTRA).
//    Entries 3–8 are the six .float-note callouts in page order.
//    Entry 9 is the small GT200/H100 "Real numbers for scale" footnote.
//    Entry 10 is the SPMD ≠ SIMD callout copied VERBATIM from software.html
//    (section 6), not from execution.html — see file header.
// --------------------------------------------------------------------------
export const NOTES = [
  "The two silent handoffs",
  "1 — Blocks are assigned to SMs. The runtime maintains a list of blocks and hands whole blocks to streaming multiprocessors (SMs) (tour one here), any block to any SM that has room for it, in any order. As resident blocks finish, the runtime feeds new ones in (the GT200 design could hold up to 8 blocks and 1024 threads per SM). No block ever waits for another — that’s the whole point.",
  "2 — Blocks are sliced into warps. The instant a block lands on an SM, the SM’s hardware cuts it into warps: groups of 32 consecutive threads. Threads 0–31 form warp 0, threads 32–63 form warp 1, and so on. From this moment the warp — not the thread — is the atom of GPU life: the SM’s warp scheduler issues one instruction to one ready warp at a time — one dispatch every 4 clock cycles on the GT200 this page models (one pass of 8 lanes through 8 SPs; 32 lanes ÷ 8 = 4 passes), one per clock per scheduler on Fermi-class and later SMs — and all 32 threads execute it together.",
  "You never declare warps. The hardware does. Your CUDA code creates threads, blocks and grids — warps appear silently when a block is assigned to an SM. The book is blunt about it: “warps are not part of the CUDA specification… The warp is the unit of thread scheduling in SMs” (Ch. 4.5). You can write correct CUDA without knowing warps exist. You cannot write fast CUDA without them.",
  "Why switching warps costs nothing here. Every resident warp owns a pre-partitioned, permanent slice of the SM’s register file. “Switching” is just the scheduler pointing at a different warp — there is no state to save, no context to restore, no pipeline to flush. The book calls this zero-overhead thread scheduling.",
  "A barrier inside divergent code is undefined behaviour. Every thread of the block must reach the same __syncthreads(). Put one in each branch of an if/else and the two camps wait at different barrier points — the result is undefined: it may hang, or silently corrupt what follows. Never rely on it. (On Volta+ the hardware often completes it anyway, which is worse: the bug can hide.)",
  "The barrier ends at the block’s edge. The hardware never synchronizes across blocks — that’s exactly what lets it run blocks in any order on any number of SMs. If you need grid-wide sync, the classic answer is a kernel boundary (finish the kernel, launch the next); on modern GPUs, a cooperative launch can do it in one kernel.",
  "Modern nuance — Volta’s independent thread scheduling (2017). Since Volta, every thread in a warp has its own program counter and can be scheduled independently, so diverged threads interleave more finely and things like producer–consumer patterns inside one warp became possible. But the cost didn’t vanish: one warp still can’t do two things at once — divergence still trades throughput, and reconvergence is no longer guaranteed at a fixed point (use __syncwarp() where you relied on it).",
  "Look at the warp row again — it’s the only one you never write. Threads, blocks and grids appear in your code and your brain. Warps exist only in the hardware’s: “warps are not part of the CUDA specification”, but they are the unit the SM schedules (Ch. 4.5). Every performance question on this page — latency hiding, occupancy, divergence — is really a question about warps.",
  "Real numbers for scale (GT200, 2008): 30 SMs × up to 8 block slots each = 240 block slots — not 240 concurrent full blocks, because the thread cap binds first (512-thread blocks ⇒ only 2 per SM); 1024 threads per SM = 32 warps per SM. An H100 SM holds 64 warps. The ratios grew — the machinery didn’t.",
  "SPMD ≠ SIMD In SPMD (single program, multiple data), every processing unit runs the same program but not necessarily the same instruction at the same instant — threads can take different branches. In SIMD, all units execute the identical instruction at every clock. CUDA's programming model is SPMD; the SIMD-ness happens later, hidden inside warps.",
];

// --------------------------------------------------------------------------
// 8. EXTRA — remaining page prose, legends, code samples and status/UI
//    strings so no narration/text is lost.
//    heroFlow items are {node, text} from the six hero pipeline nodes.
//    uiLabels contains JS string-concatenated status labels with placeholders:
//      g=grid side length, blocks=total grid blocks, blockDim=WARP*wpb,
//      si=SM index, b=block id, warps=warps per block,
//      warpsSuffix=" warps" if >1 else " warp", n=resident warp count,
//      cycle/current cycle, done=retired blocks, sm=SM index,
//      ins=current instruction, cd=memory countdown.
//    Tooltip texts are literal data-tip attributes; their visible linked terms
//    are retained as `term`. No icon glyphs ("⚙️💡⚠️🔒🌱🔍") ported — those are
//    decorative CSS/icon spans, not prose.
// --------------------------------------------------------------------------
export const EXTRA = {
  meta: {
    eyebrow: "Execution",
    title: "What happens when you press Enter on <<<>>>",
    description: "From kernel launch to retired blocks: block assignment, warp scheduling, latency hiding, __syncthreads and divergence — live, step by step.",
    lead: "A kernel launch is just the start. Your kernel<<<grid, block>>>() call (born on the Software page) hands the GPU a work order — and the CPU walks away. From that moment, pure hardware must turn your grid of blocks into scheduled work: assign, slice, schedule, execute, retire. This page watches it happen, cycle by cycle.",
  },
  heroFlow: [
    { node: "kernel launch", text: "host queues the launch; the CPU does not wait" },
    { node: "blocks → SMs", text: "whole blocks assigned — any SM with room, any order" },
    { node: "blocks → warps", text: "hardware slices 32 consecutive threads" },
    { node: "warp scheduler", text: "each dispatch window: pick a READY warp and walk it through the execution units — 4 clock cycles per warp instruction on the GT200 this page models (one pass of 8 lanes through 8 SPs; 32 lanes ÷ 8 = 4 passes), 1 per clock per scheduler on Fermi-class and later SMs" },
    { node: "cores execute", text: "32 lanes, one instruction — SIMT" },
    { node: "block retires", text: "slot frees → next block flows in; repeat until the grid is done" },
  ],
  launchSection: {
    heading: "The two silent handoffs",
    paragraphs: [
      "The host side is boring: the runtime packages your kernel, its arguments and the launch dimensions into a work descriptor and pushes it onto the device queue. Kernel launch is asynchronous — after that, your program never touches the hardware again.",
      "The device side is where the magic lives, and it happens in two steps nobody’s code asks for:",
      "1 — Blocks are assigned to SMs. The runtime maintains a list of blocks and hands whole blocks to streaming multiprocessors (SMs) (tour one here), any block to any SM that has room for it, in any order. As resident blocks finish, the runtime feeds new ones in (the GT200 design could hold up to 8 blocks and 1024 threads per SM). No block ever waits for another — that’s the whole point.",
      "2 — Blocks are sliced into warps. The instant a block lands on an SM, the SM’s hardware cuts it into warps: groups of 32 consecutive threads. Threads 0–31 form warp 0, threads 32–63 form warp 1, and so on. From this moment the warp — not the thread — is the atom of GPU life: the SM’s warp scheduler issues one instruction to one ready warp at a time — one dispatch every 4 clock cycles on the GT200 this page models (one pass of 8 lanes through 8 SPs; 32 lanes ÷ 8 = 4 passes), one per clock per scheduler on Fermi-class and later SMs — and all 32 threads execute it together.",
    ],
    sliceDemo: {
      caption: "A block of 64 threads (blockDim.x = 64) is sliced by hardware into two warps:",
      labels: ["warp 0 · threads t0–t31", "warp 1 · threads t32–t63"],
    },
  },
  schedulerSection: {
    heading: "The engine room, live",
    lead: "Two SMs side by side, four resident block slots each, eight core lanes behind every issue port — one warp starts every 4 clocks. Press LAUNCH and watch the hardware work your queue: blocks land in arbitrary slots, warps flash green on the lanes, turn red when memory makes them wait — and the magenta scheduler cursor keeps finding someone else to keep the lanes fed.",
    simTitle: "Warp scheduler playground",
    simBadge: "live simulator",
    legend: [
      "warp 0",
      "warp 1",
      "warp 2",
      "warp 3",
      "ALU issue",
      "global LOAD issue",
      "stalled @mem",
      "scheduler cursor",
    ],
    legendNote: "each stripe = one warp = 32 consecutive threads · chip states: READY / ▶ RUNNING / @mem countdown / ✓ done · 4 slots = scaled-down stand-in for the GT200's 8 · one dispatch window = 4 clocks, so the SM starts one warp instruction every 4 cycles (8 lanes × 4 passes; modern SMs do it in 1) · the gauge = windows that issued a warp",
    experimentsFoldoutLabel: "Experiments to run",
  },
  barrierSection: {
    heading: "__syncthreads(): herding one block",
    simTitle: "Barrier simulator — one block, four warps",
    simBadge: "block scope only",
    barrierTrackCaption: "__syncthreads() — all warps wait here",
    warpTags: ["W0", "W1", "W2", "W3"],
    codeLines: [
      "__shared__ float tile[16][8];",
      "",
      "// 16×8 = 128 threads = 4 warps",
      "__global__ void stage(const float* A,",
      "                    float* out, int N) {",
      "  int tx = threadIdx.x, ty = threadIdx.y;",
      "  int row = blockIdx.y * 16 + ty;",
      "  int col = blockIdx.x * 8 + tx;",
      "",
      "  // phase 1 — each warp loads its slice",
      "  tile[ty][tx] = A[row*N + col];",
      "",
      "  __syncthreads();  // the barrier",
      "",
      "  // phase 2 — the block reads the tile",
      "  out[row*N + col] = tile[ty][tx];",
      "}",
    ],
  },
  divergenceSection: {
    heading: "When 32 lanes disagree: warp divergence",
    intro: "In the pre-Volta SIMT model this demo follows (before 2017), a warp has one instruction stream for 32 threads. So what happens when if (threadIdx.x % 32 < 16) sends half the warp one way and half the other? The warp executes both paths, serially: first A() with the B-lanes masked off, then B() with the A-lanes masked off. Throughput on that stretch is halved — and it’s why divergence is colored red site-wide. Volta+ gives each thread its own program counter, so this is the classic behaviour, not a law.",
    simTitle: "One warp meets an if/else",
    simBadge: "SIMT",
    phasePills: [
      "1 · evaluate condition",
      "2 · execute A()",
      "3 · execute B()",
      "4 · reconverge",
    ],
    issueSlots: [
      {
        title: "issue slot #1 — A()",
        who: "active lanes t0–t15 · t16–t31 masked (grey)",
      },
      {
        title: "issue slot #2 — B()",
        who: "active lanes t16–t31 · t0–t15 masked (grey)",
      },
    ],
    issueSlotsNote: "Same warp, two passes. A warp where every thread took the same path would have needed one slot.",
    codeLines: [
      "__device__ float A(int t) { /* … */ }",
      "__device__ float B(int t) { /* … */ }",
      "",
      "__global__ void split(float* x) {",
      "  int t = threadIdx.x;",
      "  if (t % 32 < 16)",
      "    x[t] = A(t);   // lanes t0..t15",
      "  else",
      "    x[t] = B(t);   // lanes t16..t31",
      "  // the WARP runs A() then B(),",
      "  // serially — both paths paid",
      "}",
    ],
    legend: [
      "path A active",
      "path B active",
      "masked lane (idle)",
      "one cell = one thread of the warp (t0…t31)",
    ],
  },
  recapHeading: "Why it’s built this way",
  tableHeading: "Thread · warp · block · grid — who owns what",
  tableColumns: ["Entity", "Who creates it", "Size", "Can synchronize with", "Where it lives", "Role"],
  termTips: [
    {
      term: "asynchronous",
      tip: "Asynchronous execution: the launch call returns immediately; the CPU keeps running your program while the GPU works. cudaDeviceSynchronize() is how you make the CPU wait.",
    },
    {
      term: "blocks",
      tip: "A thread block: the 2nd launch parameter. All its threads live together on ONE SM, share shared memory, and can synchronize with __syncthreads().",
    },
    {
      term: "streaming multiprocessors (SMs)",
      tip: "Streaming multiprocessor: the GPU's repeating core unit — schedulers, execution units, registers, shared memory and L1. A GPU is an array of SMs.",
    },
    {
      term: "warps",
      tip: "32 consecutive threads of a block — the unit of scheduling AND execution. Threads 0–31 form warp 0, threads 32–63 warp 1, and so on.",
    },
    {
      term: "zero-overhead thread scheduling",
      tip: "Zero-overhead thread scheduling: selecting a new warp introduces no idle time into the execution timeline (Ch. 4.5).",
    },
    {
      term: "cooperative launch",
      tip: "cudaLaunchCooperativeKernel with cooperative_groups::grid_group::sync() — a modern, opt-in way to synchronize an entire grid while it is resident.",
    },
    {
      term: "masked off",
      tip: "Masked / predicated off: the lane carries the instruction but writes nothing. Pre-Volta: one PC per warp, so no skipping ahead; Volta+ schedules threads independently.",
    },
    {
      term: "SIMT",
      tip: "Single Instruction, Multiple Threads — NVIDIA's term for executing one instruction for a whole warp of threads, each with its own registers and data.",
    },
  ],
  uiLabels: {
    gridQueueTemplate: "grid queue — {blocks} blocks ({g}×{g}) · blockDim {blockDim}",
    smNameTemplate: "SM {si}",
    residentWarpsTemplate: "{n} resident warps",
    cycleBadgeTemplate: "cycle {cycle}",
    blocksDoneBadgeTemplate: "blocks {done}/{blocks}",
    gridOptions: ["3×3 · 9 blocks", "4×4 · 16 blocks", "5×5 · 25 blocks"],
    warpsPerBlockLabel: "warps/block:",
    warpsPerBlockChips: ["1 (32 th)", "2 (64 th)", "4 (128 th)"],
    speedLabel: "speed",
    gridLabel: "grid",
    buttons: ["▶ LAUNCH kernel", "▶ Play", "⏸ Pause", "Step · 1 cycle", "Reset", "▶ Start", "Step"],
    issuePortLabel: "issue port",
    simtLaneTag: "SIMT · ×32",
    emptySlot: "empty slot",
    blockHeaderNameTemplate: "Block {b}",
    blockHeaderThreadsTemplate: "{blockDim} threads · {warps}{warpsSuffix}",
    residentQueueChipTemplate: "·SM{sm}",
    doneQueueChip: "✓",
    warpChipStates: ["READY", "▶ {ins}", "@mem {cd}", "✓ done"],
  },
  footer: "Built for learning · grounded in Kirk & Hwu, PPMP 1st ed. Ch4 · next: why memory is the real boss →",
};
