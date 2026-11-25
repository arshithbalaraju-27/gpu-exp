// engine/data/blueprint.js
//
// Home/hub content — ported VERBATIM from index.html:
//   - the `var COMPONENTS = {...}` blueprint card object (lines ~545–658, 14 entries)
//   - the `var TOUR = [...]` guided data-path tour (lines ~661–677, 15 stops)
//   - the 10-stage journey strip (lines ~482–493)
//   - the "Five facts that rewire your intuition" stat strip (lines ~503–509)
//   - the 6 chapter cards + the "New here?" + "Sources" float-notes (lines ~519–526)
// Nothing rewritten; nothing dropped.
//
// COMPONENTS shape (faithful to source keys):
//   BLUEPRINT[key] = { name, cat, cls, blurb, fact, sw, link, lnk }
//   - cls: semantic color token ('violet'|'green'|'magenta'|'amber'|'' for default cyan)
//   - sw:  "Runs your:" label text
//   - link/lnk: cross-page href + label

export const BLUEPRINT = {
  host: {
    name: "Host — the CPU", cat: "Host", cls: "violet",
    blurb: "The conductor. It runs main(), allocates device buffers with cudaMalloc, copies data with cudaMemcpy, and fires off kernel<<<grid, block>>>() launches. Launches are asynchronous — the CPU keeps going while the GPU works.",
    fact: "One launch = one grid; the host never does thread math",
    sw: "main(), cudaMalloc, cudaMemcpy, the launch line",
    link: "software.html", lnk: "How the code side works"
  },
  sysmem: {
    name: "System DRAM", cat: "Memory", cls: "",
    blurb: "Where your matrices start life. The GPU cannot reach it directly — every input byte must cross the bus, and every result must cross back.",
    fact: "100×100 floats = 40 KB each way, for each of A, B, C",
    sw: "your host arrays a[], b[], c[]",
    link: "software.html", lnk: "See the host/device split"
  },
  bus: {
    name: "PCIe / NVLink", cat: "Memory", cls: "",
    blurb: "The bridge between two computers. PCIe gives ~32–64 GB/s; NVLink up to ~900 GB/s. Either way it is the slowest hop in the system — data should cross once, not per-thread.",
    fact: "~50× slower than HBM3, ~10,000× slower than registers",
    sw: "every cudaMemcpy H2D / D2H",
    link: "memory.html", lnk: "Why the hierarchy exists"
  },
  cmd: {
    name: "Command processor & copy engines", cat: "Control", cls: "magenta",
    blurb: "The GPU's front door. It decodes launch commands, configures the grid, and its DMA copy engines move bytes while the SMs keep computing.",
    fact: "A launch just enqueues work — this is the door, not the muscle",
    sw: "kernel<<<grid, block>>>() lands here",
    link: "execution.html", lnk: "What happens at launch"
  },
  gpc: {
    name: "GPC — Graphics Processing Cluster", cat: "Compute", cls: "green",
    blurb: "A neighborhood of SMs plus a raster engine. A pure hardware partition — completely invisible to CUDA code. More GPCs simply means more SMs, so more blocks run at once.",
    fact: "Flagship dies tile 7–8 GPCs",
    sw: "none — CUDA never sees GPCs",
    link: "hardware.html", lnk: "Explore the die"
  },
  sm: {
    name: "SM — Streaming Multiprocessor", cat: "Compute", cls: "green",
    blurb: "The fortress. Schedulers, cores, register file and shared memory all live here, so a block never has to leave. One SM hosts many blocks at once — that is transparent scalability.",
    fact: "An H100 SM: 128 CUDA cores, 4 schedulers, 2,048 resident threads",
    sw: "home of one or more thread BLOCKS",
    link: "hardware.html", lnk: "Step inside the SM"
  },
  scheduler: {
    name: "Warp scheduler + dispatch", cat: "Control", cls: "magenta",
    blurb: "Each cycle: pick a warp that is ready, issue ONE instruction to its 32 lanes in lockstep (SIMT). If the chosen warp stalls on memory, the scheduler switches to another instantly — registers are pre-partitioned, so there is nothing to save.",
    fact: "~0-cycle context switches = latency hiding",
    sw: "runs your WARPS — hardware-carved from blocks",
    link: "execution.html", lnk: "Play with the scheduler"
  },
  regfile: {
    name: "Register file", cat: "Memory", cls: "",
    blurb: "A huge on-chip bank, statically partitioned among all resident threads. Each thread's private variables live here — the fastest storage in the machine, and the reason warp switches are free.",
    fact: "256 KB per SM on an H100 — equal to the whole 256 KB L1/shared pool",
    sw: "thread-private variables (the default in CUDA C)",
    link: "memory.html", lnk: "The hierarchy, bottom floor"
  },
  cudacores: {
    name: "CUDA cores (SPs)", cat: "Compute", cls: "green",
    blurb: "The integer and floating-point ALUs. One core executes one thread-lane's instruction per issue — cores are time-shared by thousands of threads, never owned by one.",
    fact: "A thread ≠ a core; a core serves many threads",
    sw: "the arithmetic your THREADS execute",
    link: "hardware.html", lnk: "Meet the cores"
  },
  tensorcores: {
    name: "Tensor cores", cat: "Special", cls: "amber",
    blurb: "Matrix-in, matrix-out engines: one instruction performs a whole small multiply-accumulate. The engine behind modern AI training — and absent from the 2010 book; they arrived with Volta in 2017.",
    fact: "Several× a CUDA core's FLOPs — but only for matrix math",
    sw: "no plain CUDA-C; exposed via wmma / mma APIs",
    link: "hardware.html", lnk: "The AI accelerators"
  },
  sfu: {
    name: "SFUs — special-function units", cat: "Special", cls: "amber",
    blurb: "Hardware for the expensive transcendentals: sin, cos, rsqrt, interpolation — at 1/4 the ALU rate on the book's G80/GT200 (2 SFUs per 8-core SM — the book's own Fig. 4.10) and 1/8 on the H100-class SM this site diagrams (4 SFU lanes per 32-lane partition). The star of the book's MRI case study, where hand-tuned trig beat the compiler.",
    fact: "~1 SFU result per 4 ALU results (G80/GT200); 1 per 8 on the H100-class SM",
    sw: "sinf(), __sinf(), rsqrtf() fast paths",
    link: "hardware.html", lnk: "The specialists"
  },
  ldst: {
    name: "LD/ST units", cat: "Memory", cls: "",
    blurb: "Address generation and the load/store pipelines. Every global access your kernel makes funnels through here — and coalescing decides whether 32 lanes cost 1 transaction or 32.",
    fact: "Coalesced warp load = 1–4 transactions; scattered = 32",
    sw: "every load/store in your kernel",
    link: "memory.html", lnk: "See coalescing in action"
  },
  sharedl1: {
    name: "Shared memory / L1", cat: "Memory", cls: "",
    blurb: "On-chip, per-SM, visible to the whole block — the cooperation layer. Load a tile once, reuse it N times: that is how tiling turns 2N³ global traffic into 2N³/T.",
    fact: "~228 KB per SM, ~20–30 cycle latency",
    sw: "__shared__ arrays + __syncthreads()",
    link: "memory.html", lnk: "Where tiling lives"
  },
  l2: {
    name: "L2 cache", cat: "Memory", cls: "",
    blurb: "The chip-wide backstop, shared by every SM. A hit here avoids DRAM; a miss costs hundreds of cycles. All global traffic flows through it.",
    fact: "~50 MB on an H100",
    sw: "caches your global memory accesses",
    link: "memory.html", lnk: "The middle floors"
  },
  hbm: {
    name: "HBM — device DRAM", cat: "Memory", cls: "",
    blurb: "The big, slow reservoir: tens of gigabytes at ~3 TB/s, but hundreds of cycles away. This is where global memory actually lives — and why tiling exists.",
    fact: "400–800 cycles of latency (model uses 600) vs ~1 for registers",
    sw: "backing store of __device__ globals",
    link: "memory.html", lnk: "The top of the pyramid"
  },
  raster: {
    name: "Raster engine", cat: "Special", cls: "amber",
    blurb: "Graphics heritage: turns triangles into pixels. Irrelevant to CUDA math — but it explains the GPU's shape: why the chip is thousands of small cores rather than four big ones.",
    fact: "Each GPC keeps one; CUDA never touches it",
    sw: "none — graphics pipeline only",
    link: "hardware.html", lnk: "Why GPUs look like this"
  }
};

// Stable key order (array form). 14 blueprint components.
export const BLUEPRINT_KEYS = [
  'host', 'sysmem', 'bus', 'cmd', 'gpc', 'sm', 'scheduler', 'regfile',
  'cudacores', 'tensorcores', 'sfu', 'ldst', 'sharedl1', 'l2'
];
// Note: 'hbm' and 'raster' are also valid BLUEPRINT keys (present in the source
// COMPONENTS object and reachable via SVG groups), but they are NOT tour stops.
// Kept in the object; listed here for completeness.
export const BLUEPRINT_EXTRA_KEYS = ['hbm', 'raster'];

// ---------------- guided tour (data-flow order) — 15 stops ----------------
export const TOUR = [
  { id: "host",       say: "Everything starts on the CPU: main() allocates buffers and queues the kernel launch." },
  { id: "sysmem",     say: "Matrices A and B begin life in system DRAM — the GPU can't reach them directly." },
  { id: "bus",        say: "cudaMemcpy hauls them across PCIe/NVLink. Rule of thumb: cross the bridge once, not per-thread." },
  { id: "cmd",        say: "The command processor decodes kernel<<<grid, block>>> and sets up the grid — no SMs involved yet." },
  { id: "gpc",        say: "Blocks scatter across GPCs — any GPC, any order. Transparent scalability: your code doesn't know or care." },
  { id: "sm",         say: "Each block lands whole inside ONE SM. Many blocks share an SM at the same time." },
  { id: "scheduler",  say: "Hardware carves each block into 32-thread warps. Schedulers pick a ready warp every cycle — SIMT lockstep." },
  { id: "regfile",    say: "Every thread's private variables live in the pre-partitioned register file — which is why switching warps is free." },
  { id: "cudacores",  say: "A ready warp issues ONE instruction across 32 lanes. The ALUs are time-shared by thousands of threads." },
  { id: "tensorcores",say: "Matrix math can skip the ALUs: tensor cores swallow whole MAC tiles per instruction." },
  { id: "sfu",        say: "sin(), rsqrt()? The special-function units handle those — a quarter of the ALU rate on the book's G80/GT200, 1/8 on this page's H100-class SM." },
  { id: "ldst",       say: "Loads and stores flow through LD/ST units — coalescing decides whether they're cheap or brutal." },
  { id: "sharedl1",   say: "Shared memory: load a tile once, __syncthreads(), reuse it on-chip. Cooperation lives here." },
  { id: "l2",         say: "L2 backstops every SM on the chip. Miss here, and the request goes to DRAM." },
  { id: "hbm",        say: "DRAM: huge but ~500 cycles away. Tiling exists to dodge it — that's the whole game. Tour complete" }
];

// ---------------- 10-stage journey strip ----------------
// Each: { n (number), t (title), d (description), page (chapter label), href }
export const JOURNEY = [
  { n: "01", t: "Write .cu",            d: "ANSI C + CUDA extensions, host & device code in one file",                page: "Software",  href: "software.html" },
  { n: "02", t: "nvcc compiles",        d: "splits host code → CPU binary; device code → PTX → SASS",                  page: "Software",  href: "software.html" },
  { n: "03", t: "Driver loads",         d: "kernel binary lands in GPU memory, ready to launch",                       page: "Software",  href: "software.html" },
  { n: "04", t: "Launch <<<>>>",        d: "cudaMemcpy H2D, then grid & block dims fly to the GPU",                    page: "Software",  href: "software.html" },
  { n: "05", t: "Blocks → SMs",         d: "blocks distributed to streaming multiprocessors, any order",              page: "Execution", href: "execution.html" },
  { n: "06", t: "Warps born",           d: "hardware chops each block into 32-thread warps",                           page: "Execution", href: "execution.html" },
  { n: "07", t: "Scheduler issues",     d: "warp schedulers feed instructions, stall-free switching",                  page: "Execution", href: "execution.html" },
  { n: "08", t: "Cores compute",        d: "CUDA cores, tensor cores, SFUs execute in lockstep lanes",                 page: "Hardware",  href: "hardware.html" },
  { n: "09", t: "Memory feeds",         d: "registers → shared → L2 → DRAM; coalescing decides speed",                 page: "Memory",    href: "memory.html" },
  { n: "10", t: "Results return",       d: "kernel retires, cudaMemcpy D2H brings C home",                             page: "MatMul",    href: "matmul.html" }
];

// ---------------- "Five facts that rewire your intuition" ----------------
export const FACTS = [
  { num: "32",   lbl: "threads in every warp",       note: "consecutive threadIdx, hardware-carved" },
  { num: "~0",   lbl: "cycles to switch warps",      note: "registers pre-partitioned — nothing to save" },
  { num: "400×", lbl: "DRAM latency vs registers",   note: "why the hierarchy exists at all" },
  { num: "10×",  lbl: "less traffic with tiling",    note: "2N³ → 2N³/T with T = 10" },
  { num: "100+", lbl: "SMs on a flagship GPU",       note: "your grid scales to all of them, unchanged" }
];

// ---------------- chapter cards (6) ----------------
export const CHAPTER_CARDS = [
  { badge: "hardware",   badgeCls: "green",   title: "▦ The Silicon",       desc: "GPC → SM → CUDA cores, tensor cores, SFUs, schedulers, caches, DRAM. Clickable exploded die + real GPU specs from GT200 to H100.",                          href: "hardware.html",  go: "explore the chip →" },
  { badge: "software",   badgeCls: "violet",  title: "{ } The Code",        desc: ".cu anatomy, the nvcc pipeline, function qualifiers, built-in variables — and a grid configurator you can drive yourself.",                            href: "software.html",  go: "write the launch →" },
  { badge: "execution",  badgeCls: "magenta", title: "▶ The Engine Room",   desc: "Blocks land on SMs, warps are born, schedulers juggle stalls. A full warp-scheduler playground with barriers and divergence.",                         href: "execution.html", go: "run the machine →" },
  { badge: "memory",     badgeCls: "",        title: "▤ The Data Journey",  desc: "Registers → shared → L2 → DRAM. Coalescing demos, latency trips, and the traffic calculator that proves tiling pays.",                                 href: "memory.html",    go: "follow the bytes →" },
  { badge: "case study", badgeCls: "amber",   title: "× The Grand Finale",  desc: "Tiled 100×100 matrix multiplication, phase by phase: shared tiles, barriers, MAC loops, live traffic counters. Everything, together.",                href: "matmul.html",    go: "watch it all click →" },
  { badge: "reference",  badgeCls: "green",   title: "Aa Glossary & Quiz",  desc: "60+ searchable terms and a self-check quiz across every chapter. Prove the wiring stuck.",                                                             href: "glossary.html",  go: "test yourself →" }
];

// ---------------- float-notes ----------------
export const NOTES = {
  // journey strip note (tip)
  newHere: "New here? Read in order: Software → Hardware → Execution → Memory → MatMul. Or dive anywhere — every page is self-contained and cross-linked.",
  // chapter cards note
  sources: "Sources. Concepts, terminology and the matmul case study follow Kirk & Hwu, Programming Massively Parallel Processors (1st ed.); modern hardware facts (tensor cores, HBM, H100 specs) from public documentation."
};
