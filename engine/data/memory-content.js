/*
 * Verbatim educational content from memory.html (The Data Journey — Memory Hierarchy).
 * This module contains data only; inline HTML and entities are preserved from the source.
 *
 * LEVELS legend: life = lifetime, mgr = managed by, lat = short latency,
 * latN = displayed latency, capC = classic G80/GT200 capacity, capM = modern
 * H100 capacity, desc = description. Its six source keys are reg, shared, l2,
 * global, constant, and texture.
 *
 * COALESCING legend: key = source data-mode, narration = source narr,
 * culpritText = the explicitly labelled culprit sentence (empty when none),
 * transactions = source tx, utilizationPct = displayed utilization, and
 * addressLabels = generated aligned-segment labels (empty for the zoomed-out
 * scattered view).
 *
 * Counts: 6 levels; 4 coalescing patterns; 1 VMD case-study paragraph;
 * 2 full traffic-verdict templates; 7 scope rows; 11 notes.
 */

export const LEVELS = {
  reg: {
    name: "Registers",
    scope: "single thread (private)",
    life: "kernel launch",
    mgr: "the compiler — from your automatic variables",
    lat: "≈ 1 cycle",
    latN: "≈ 1 cycle — effectively free",
    capC: "8,192 × 32-bit registers per SM (32 KB) on the G80; 16,384 (64 KB) on the GT200 (compute 1.2+)",
    capM: "65,536 registers per SM (256 KB) — H100; a single thread can use at most 255",
    desc: "Every automatic scalar variable — <code>tx</code>, <code>ty</code>, <code>Pvalue</code> — lives in a register, one private copy per thread. The register file sits inside each SM and feeds the arithmetic units at full speed. Nothing to manage: the compiler allocates. The only danger is running out — exceed the budget and the compiler spills to local memory, which lives in DRAM (uncached in the book's G80/GT200 era; cached in L1/L2 on Fermi and later — still slow). The fastest memory silently becomes the slowest."
  },
  shared: {
    name: "Shared memory / L1",
    scope: "all threads of one block",
    life: "kernel launch (per block)",
    mgr: "you — declare it with __shared__",
    lat: "~30 cycles",
    latN: "≈ 30 cycles — on-chip (20–40 range)",
    capC: "16 KB per SM — GT200",
    capM: "up to 228 KB per SM, split configurable with L1 — H100",
    desc: "Declared with <code>__shared__</code>; every thread in the block sees the same variables, and each resident block gets its own private copy. Contents vanish when the kernel ends. It is the programmer-managed scratchpad where tiles land — and it needs no coalescing to be fast, being “intrinsically high-speed, on-chip memory” (Ch 6)."
  },
  l2: {
    name: "L2 cache",
    scope: "whole device — every SM",
    life: "hardware-managed, spans kernels",
    mgr: "hardware only",
    lat: "~200–300 cycles",
    latN: "≈ 200–300 cycles",
    capC: "no general-purpose L2 for global data in the classic model — G80/GT200",
    capM: "50 MB — H100",
    desc: "One cache shared by every SM on the die. In the classic model of the book there is no L2 for global data — you assume every global load goes to DRAM. Fermi (2010) changed that: today a real L2 backs loads, stores, and atomics, and absorbs part of the cost of a scatter."
  },
  global: {
    name: "Global memory (DRAM / HBM)",
    scope: "all threads of all grids, plus the host",
    life: "application — from cudaMalloc to cudaFree",
    mgr: "you — cudaMalloc, cudaMemcpy, __device__",
    lat: "400–800 cycles",
    latN: "≈ 400–800 cycles",
    capC: "up to 4 GB DRAM; the book's G80 delivers 86.4 GB/s",
    capM: "80 GB HBM3 at 3.35 TB/s — H100 SXM (H200: 141 GB HBM3e at 4.8 TB/s)",
    desc: "The big one: every <code>cudaMalloc</code>'d array. “Global memory is large but slow, whereas the shared memory is small but fast” (Ch 5). All accesses travel via L2 to reach DRAM/HBM — hundreds of cycles away. In the classic model there is no caching guarantee for global data: what you fetch is what you asked for. Coalescing and tiling are not optional extras; they are the only way this floor pays its rent."
  },
  constant: {
    name: "Constant memory",
    scope: "all threads (read-only)",
    life: "application",
    mgr: "you — __constant__ + cudaMemcpyToSymbol",
    lat: "special",
    latN: "≈ register speed on a broadcast — a load instruction still issues; accesses serialize when addresses diverge",
    capC: "65,536 bytes total — the book's hard limit",
    capM: "still 64 KB per module, plus a per-SM constant cache",
    desc: "A 64 KB read-only space with a broadcast-optimized cache: when every thread in a warp reads the same address, one access serves all 32 — ≈ register speed. When threads read different addresses, accesses serialize. The molecular-visualization case (Ch 9) parked atom coordinates here because all threads stream the same atoms — and Chapter 10 shows exactly when that stops working."
  },
  texture: {
    name: "Texture memory",
    scope: "all threads (read-only)",
    life: "application",
    mgr: "you — texture objects + the texture pipeline",
    lat: "special",
    latN: "cached; depends on spatial locality — no single number",
    capC: "part of the fixed-function graphics heritage",
    capM: "still present; rarely the answer in pure compute code",
    desc: "A read-only path inherited from graphics, with its own cache and filtering hardware optimized for spatial locality: nearby addresses hit together. Handy for image-like data and irregular gathers that would defeat coalescing. This site's modern-era addition — the 1st edition never covers texture as CUDA memory (it appears only in the pre-CUDA history of Ch.2 and Appendix B hardware tables)."
  }
};

export const COALESCING = [
  {
    key: "consecutive",
    name: "consecutive (coalesced)",
    narration: "Threads 0–31 read <b>consecutive</b> floats — all 32 requests fall inside one aligned 128-B segment → <b>1 transaction</b>. Every fetched byte is used. This is what <code>x = input[threadIdx.x]</code> does.",
    culpritText: "",
    transactions: 1,
    bytesFetched: 128,
    bytesWanted: 128,
    utilizationPct: 100,
    addressLabels: ["0x1000", "0x1080", "0x1100", "0x1180"]
  },
  {
    key: "stride2",
    name: "stride 2",
    narration: "Every other float is read: requests spread across 256 B → <b>2 transactions</b>, and half of each fetched segment is thrown away. Culprits: a <code>float2</code> array read as floats, or one wasted field per struct.",
    culpritText: "Culprits: a <code>float2</code> array read as floats, or one wasted field per struct.",
    transactions: 2,
    bytesFetched: 256,
    bytesWanted: 128,
    utilizationPct: 50,
    addressLabels: ["0x1000", "0x1080", "0x1100", "0x1180"]
  },
  {
    key: "stride4",
    name: "stride 4",
    narration: "One float in every four: 512 B touched → <b>4 transactions</b>, 25% utilization. Culprit: <code>float4</code> structures read element-wise, or a 2-D array walked with a stride-4 row.",
    culpritText: "Culprit: <code>float4</code> structures read element-wise, or a 2-D array walked with a stride-4 row.",
    transactions: 4,
    bytesFetched: 512,
    bytesWanted: 128,
    utilizationPct: 25,
    addressLabels: ["0x1000", "0x1080", "0x1100", "0x1180"]
  },
  {
    key: "scattered",
    name: "scattered (random)",
    narration: "Random indices — a hash table, a particle lookup, indirect addressing: each request lands in its own 128-B line → <b>32 transactions</b>, 12.5% utilization. Chapter 9 shows how even reasonable-looking code lands here.",
    culpritText: "",
    transactions: 32,
    bytesFetched: 1024,
    bytesWanted: 128,
    utilizationPct: 12.5,
    addressLabels: []
  }
];

export const VMD_CASE_STUDY = {
  title: "Ground truth: the book's molecular-visualization case study (Ch 9)",
  body: "In the electrostatic-potential kernel for VMD (Direct Coulomb Summation), <strong>Kernel Version 2</strong> looked reasonable — each thread computed four <em>adjacent</em> grid points. But that made adjacent threads write <code>energygrid[]</code> locations <strong>three elements apart</strong>: the 16 half-warp writes were spread out and every write was uncoalesced. The fix in <strong>Version 3</strong>: assign 16 <em>consecutive</em> grid points to the 16 threads of a half-warp (8 grid points per thread on G80), and pad each row so its length is a multiple of 128 elements (8 grid points per thread × the 16-thread half-warp stride), which also keeps every row start on a 16-element boundary. Result: <strong>291 GFLOPS — 39.5 billion atom evaluations per second</strong> on the G80, with coalesced writes and the energygrid[] read moved from the top of the kernel to the end — saving eight registers. The padding itself cost real memory: a 100×100 slice padded to 128×112 — a 43% overhead — a classic engineering trade."
};

export const TRAFFIC_CALC = {
  labels: {
    title: "Tiling economics: 2N³ loads → 2N³/T",
    simulatorTitle: "Global-memory traffic for N×N × N×N matrix multiply",
    matrixSize: "matrix size N:",
    tileWidth: "tile width T:",
    hardware: "hardware:",
    hardwareOptions: {
      g80: "G80 · 2006 · 86.4 GB/s · 367 GFLOPS (the book)",
      mid: "illustrative · 1 TB/s · 10 TFLOPS",
      h100: "H100 · 2022 · 3.35 TB/s · 67 TFLOPS"
    },
    globalFloatLoadsNaive: "global float loads — naive",
    globalFloatLoadsTiled: "global float loads — tiled",
    trafficReduction: "traffic reduction (factor T)",
    perThreadReads: "per-thread reads: 2N → 2N/T",
    cgmaRatio: "CGMA ratio: 1.0 →",
    sharedMemoryPerBlock: "shared memory per block (2 tiles of T×T floats)",
    dramTimeNaive: "DRAM time — naive kernel",
    dramTimeTiled: "DRAM time — tiled kernel",
    pureComputeTime: "pure compute time (peak)",
    logScaleNote: "log scale — a bar twice as long ≈ 10× slower. The red bar is why \"just add more cores\" never fixed matmul.",
    formulas: {
      naiveLoads: "2N³",
      tiledLoads: "2N³/T",
      perThreadReads: "2N → 2N/T",
      sharedBytes: "2·T²·4 bytes"
    },
    valueTemplates: {
      trafficReduction: "{tileWidth}×",
      perThreadReads: "{naivePerThreadReads} → {tiledPerThreadReads}",
      cgmaRatio: "{tileWidth} flop per load",
      sharedMemoryTooBig: "{sharedMemoryBytes} B — too big for a 16 KB SM!",
      sharedMemoryFits: "{sharedMemoryBytes} B — fits even a 16 KB SM (GT200)"
    },
    timeUnits: ["ns", "µs", "ms"],
    matmulLink: "Watch the tiled kernel earn this win step by step on the <a href=\"matmul.html\">MatMul page →</a>"
  },
  verdictTemplates: [
    "Naive: hauling input data alone takes <b>{naiveMemoryTime}</b> — <b>{naiveToComputeRatio}×</b> the pure compute time ({computeTime}). With T = 1 there is no reuse — every single load still goes to DRAM. Raise the tile width.",
    "Naive: hauling input data alone takes <b>{naiveMemoryTime}</b> — <b>{naiveToComputeRatio}×</b> the pure compute time ({computeTime}). Tiling at T = {tileWidth} cuts DRAM time to <b>{tiledMemoryTime}</b> ({tiledToComputeRatio}× compute) — the kernel stops drowning in memory traffic. <a href='matmul.html'>See the kernel →</a>"
  ]
};

export const BANK_CONFLICT = {
  conflictNarration: "Shared memory is 32 banks wide, 4 bytes per bank. (32 banks on Fermi (2010) and later, H100 included; the book's G80/GT200 had 16 banks — Table B.1 — with conflicts counted per 16-thread half-warp. The 32-way worst case below is the Fermi+ case.) A warp's 32 requests are served in one cycle <em>if</em> they hit 32 distinct banks. Two requests to the same bank = a 2-way conflict = serialized into 2 cycles.",
  conflictFreeResult: "Thread i reads word i → every bank gets exactly one request → <b class='green'>all 32 words served in 1 cycle</b>. Conflict-free.",
  conflictResult: "Thread i reads word 2·i → every even bank gets two requests → <b class='red'>2-way bank conflict — serialized into 2 cycles</b>. Odd banks idle, so half the bandwidth is wasted. Padding cannot fix this one — see the note below.",
  paddingFixTitle: "Padding, the classic fix",
  paddingFix: "Column-major access through a T×T float tile gives stride T. If T is 32, every warp request lands in the <em>same bank</em> — a 32-way conflict, the worst case. Declaring <code>float tile[T][T+1]</code> shifts each row by one word and scatters requests across banks. One wasted column of memory buys back the entire bandwidth."
};

export const SCOPE_TABLE = [
  {
    level: "<strong>Registers</strong>",
    scope: "single thread (private)",
    lifetime: "kernel launch",
    latency: "≈ 1 cycle",
    managedBy: "compiler — from automatic variables"
  },
  {
    level: "<strong>Shared / L1</strong> <span class=\"badge cyan\">on-chip</span>",
    scope: "all threads of one block",
    lifetime: "kernel launch",
    latency: "~30 cycles",
    managedBy: "you — <code>__shared__</code>"
  },
  {
    level: "<strong>L2 cache</strong>",
    scope: "whole device",
    lifetime: "hardware-managed, spans kernels",
    latency: "~200–300 cycles",
    managedBy: "hardware only"
  },
  {
    level: "<strong>Global</strong> (DRAM/HBM)",
    scope: "all threads of all grids + host",
    lifetime: "application — <code>cudaMalloc</code> → <code>cudaFree</code>",
    latency: "400–800 cycles",
    managedBy: "you — <code>cudaMalloc</code>, <code>__device__</code>"
  },
  {
    level: "<strong>Constant</strong>",
    scope: "all threads, read-only",
    lifetime: "application",
    latency: "≈ register speed on a broadcast; serialized when addresses diverge",
    managedBy: "you — <code>__constant__</code> (64 KB limit)"
  },
  {
    level: "<strong>Texture</strong>",
    scope: "all threads, read-only",
    lifetime: "application",
    latency: "cached — depends on spatial locality",
    managedBy: "you — texture objects"
  },
  {
    level: "<strong>Local</strong> <span class=\"badge\" style=\"color:var(--red);border-color:rgba(255,93,93,.3);background:rgba(255,93,93,.08)\">spilled</span>",
    scope: "single thread (private)",
    lifetime: "kernel launch",
    latency: "DRAM speed in the book's G80/GT200 era (uncached); cached in L1/L2 on Fermi and later — still the slowest home for a \"private\" variable.",
    managedBy: "compiler — register spills &amp; automatic arrays"
  }
];

export const NOTES = [
  "A GPU hides latency with massive parallelism — while one <span class=\"term\" data-tip=\"A warp is the 32 threads that execute together, instruction by instruction, on one SM.\">warp</span> waits on memory, dozens of others keep the cores busy. But the <strong>memory wall</strong> still rules performance: the machine is only as fast as the data pipeline feeding it. The core principle of this page: <strong>bring data as close to the cores as possible, and reuse it there.</strong>",
  "<strong>One idea in disguise</strong>Every technique below — tiling, coalescing, <code>__shared__</code>, padding — is the same move: <em>shorten the trip, share the fare.</em> A GPU is a fleet of tiny cores attached, by a very long rope, to an enormous warehouse of data.",
  "<strong>Why the pyramid shape</strong>From a thread's registers to device DRAM, capacity grows millions of times (~10⁵–10⁶: 80 GB of HBM against 32 KB of registers) while the trip time grows ~600× (≈1 → ≈600 cycles). Fast memory is small because it is expensive silicon placed right next to the arithmetic — you cannot afford much of it, so <em>what</em> you put there is a decision. That decision is yours.",
  "Constant and texture memory have special-purpose caches — they do not sit on this ladder.",
  "<strong>Rule of thumb</strong>For coalescing, the threads of a warp must map to <strong>consecutive, aligned addresses</strong>: thread <em>i</em> reads word <code>base&nbsp;+&nbsp;i</code>. The moment adjacent threads read strided or random locations, you pay per segment touched. This is why <code>output[threadIdx.x]</code> is beautiful and <code>output[threadIdx.x * WIDTH]</code> is a trap.",
  "<strong>Historical footnote</strong>On the G80 (compute 1.0–1.1) coalescing demanded consecutive <em>and</em> 16-word-aligned accesses; the GT200 (compute 1.3) already had the relaxed rules. Since compute 1.2, accesses inside one line can be out of order and still merge (Appendix B.2), and Fermi+ caches absorb some scatter. But the arithmetic above never lies: scattered traffic still pays 32 bytes per 4 wanted — one 32-B sector out of a 128-B line.",
  "<strong>Where the formula comes from</strong>N² threads each read 2N floats → 2N³ loads. With T×T tiles, a whole tile is loaded once per block position and every element is reused T times → 2·T²·ceil(N/T)³ loads (exactly 2N³/T when T divides N). The book's own words: with N×N blocks, \"the potential reduction of global memory traffic would be N.\" The catch: shared memory must hold two tiles — 2·T·(T+1)·4 bytes with the padding the page prescribes — so T is bounded by the 16 KB (GT200) to 228 KB (H100) on-chip budget.",
  "<strong>Broadcast is free</strong>If all threads of a warp read the <em>same</em> shared-memory word, the hardware broadcasts it to everyone in one cycle — no conflict, no penalty. That is exactly how a tile value gets shared by a whole warp.",
  "<strong>Padding, the classic fix</strong>Column-major access through a T×T float tile gives stride T. If T is 32, every warp request lands in the <em>same bank</em> — a 32-way conflict, the worst case. Declaring <code>float tile[T][T+1]</code> shifts each row by one word and scatters requests across banks. One wasted column of memory buys back the entire bandwidth.",
  "<strong>The classic gotcha</strong>Global memory resides in DRAM, reached via L2, with <strong>no caching guarantees in the classic model</strong> — in the G80/GT200 world of the book you must assume every global load travels to DRAM. (Fermi, 2010, added real caches; H100 has 50 MB of L2 — helpful, but the traffic math on this page still decides who wins.) And note the last row: run out of registers and the compiler silently parks your variables in <em>local</em> memory — which is DRAM wearing a trench coat. The fastest memory in the machine becomes the slowest, with no line of code changed.",
  "\"Automatic array variables are not stored in registers. Instead, they are stored into the global memory and incur long access delays and potential access congestions.\" A private array per thread sounds harmless in C, but 1024 threads × one private array = 1024 scattered copies in DRAM. The book's advice: \"one seldom needs to use automatic array variables in kernel functions\" — put them in <code>__shared__</code> or restructure, and keep register pressure low enough not to spill."
];

export const EXTRA = {
  pageTitle: "The Data Journey — Memory Hierarchy · GPU Explorer",
  hero: {
    eyebrow: "Memory",
    title: "Memory is the real boss",
    stats: [
      { value: "≈1", label: "cycle — a register read" },
      { value: "400–800", label: "cycles — a DRAM round trip" },
      { value: "39×", label: "H100 vs G80 bandwidth (3.35 TB/s ÷ 86.4 GB/s)" },
      { value: "10×", label: "less DRAM traffic with a T=10 tile" }
    ]
  },
  hierarchy: {
    eyebrow: "01 · The map",
    title: "Four floors of memory — and two side wings",
    lead: "Chapter 5 of Kirk&nbsp;&amp;&nbsp;Hwu draws the device memory model: registers and shared memory are <em>on-chip</em> (small, blazing), global memory is <em>off-chip</em> DRAM (huge, slow), and constant memory is a read-only wing with its own cache (Ch.5) — texture memory, a graphics-heritage read-only path with its own cache, is this site's modern-era addition. Click any floor to inspect it — scope, lifetime, who manages it, and what it costs.",
    pyramidLabels: [
      { name: "Registers", caption: "per-thread · ≈1 cycle" },
      { name: "Shared memory / L1", caption: "per-block · ~30 cycles" },
      { name: "L2 cache", caption: "whole device · ~200–300 cycles" },
      { name: "Global — DRAM / HBM", caption: "everything · 400–800 cycles" },
      { name: "Constant memory", caption: "read-only · broadcast cache · 64 KB" },
      { name: "Texture memory", caption: "read-only · spatial-locality cache" }
    ],
    axes: ["▲ faster · smaller · closer", "slower · bigger · farther ▼"],
    fieldLabels: ["Scope", "Lifetime", "Managed by", "Latency"],
    latencyCaption: "relative latency — log scale",
    capacityChipLabels: ["then · G80/GT200", "now · H100"]
  },
  journey: {
    eyebrow: "02 · The journey",
    title: "One load's journey: LDG vs the world",
    lead: "A warp executes <code>LDG</code> — a global load. Each of the 32 threads wants one float. Where is the data? On-chip, in L2, or all the way out in <span class=\"term\" data-tip=\"Dynamic Random Access Memory — the physical storage backing global memory. Modern GPUs use HBM (High Bandwidth Memory), stacked DRAM sitting right next to the die.\">DRAM</span>? And did the threads ask for it in a sane pattern? Run the journey and watch the cycle counter.",
    simulatorBadge: "Simulator",
    simulatorTitle: "Follow one warp-wide load through the hierarchy",
    locationLabel: "the data is in",
    locationOptions: ["L1 / shared — hit", "L2 — hit", "DRAM — cold miss"],
    coalescedLabels: ["coalesced: on", "coalesced: off (scattered)"],
    estimatedTemplate: "estimated: ≈ {total} cycles",
    runLabels: ["run the load", "running…", "replay the journey"],
    stalledLabel: "cycles stalled",
    transactionBadges: ["1 × 128 B transaction", "32 × 128 B transactions"],
    ariaLabel: "Path of a global load: SM to L1 to L2 to DRAM",
    nodes: [
      { title: "warp in SM", caption: "32 threads · LDG" },
      { title: "L1 / shared", caption: "on-chip · ~30 cyc" },
      { title: "L2 cache", caption: "device-wide · ~200–300" },
      { title: "DRAM / HBM", caption: "400–800 cyc" }
    ],
    initialNarration: "Pick a location and a pattern, then run the load.",
    narrationTemplates: {
      coalescedStart: "Warp executes <b>LDG</b> — 32 threads, one float each. Coalescer: 32 consecutive addresses → merged into <b>one 128-B transaction</b>. Checking L1…",
      scatteredStart: "Warp executes <b>LDG</b> — 32 threads, one float each. Coalescer: addresses scattered → <b>32 separate transactions</b>. Checking L1…",
      l1Hit: "L1 hit — the data was already on chip: <b>total ≈ {total} cycles</b>. This is what a tiled inner loop feels like.",
      l1Miss: "L1 miss — the transaction leaves the SM…",
      crossingToL2Hit: "Crossing the chip to the shared L2…",
      l2Hit: "L2 hit: <b>total ≈ {total} cycles</b> — the device cache saved the day. This time.",
      crossingToL2Miss: "Off the SM, across the chip to L2…",
      l2Miss: "L2 miss — now the long haul to DRAM/HBM. Watch the counter…",
      dramWaitCoalesced: "Hundreds of cycles of pure waiting…",
      dramWaitScattered: "Hundreds of cycles of pure waiting — <b>times 32 transactions</b>…",
      dramArriveCoalesced: "DRAM delivers one 128-B burst with all 32 floats: <b>total ≈ {total} cycles</b> — about {registerMultiple}× a register read.",
      dramArriveScattered: "DRAM answers — but the scatter made this warp pay ≈32× the toll: <b>total ≈ {total} cycles</b>."
    },
    modelNote: "Model: ~30 cycles for an on-chip hit; ~200–300 of L2 latency paid <em>once</em>, then the 32-B sectors of the line stream in behind it (~12 cycles each); ~600 for DRAM (400–800 in the real world) — and a DRAM miss returns no bytes, so a scattered warp pays the full latency <em>per transaction</em>. Real hardware overlaps some of the waiting; the traffic bill does not shrink. Best case vs worst case here: <strong>30 vs ~19,500 cycles for the same 32 floats.</strong>"
  },
  coalescing: {
    eyebrow: "03 · The star of the show",
    title: "Coalescing: 32 requests, 1–32 transactions",
    lead: "Chapter 6: when all threads of a warp execute a load, the <strong>coalescing hardware</strong> inspects their addresses. On Fermi-class and later GPUs, if they fall inside the same aligned 128-byte segment, the accesses merge into <strong>one</strong> memory transaction. (The book's G80 rule was stricter — consecutive, in-sequence, 16-word aligned — see the footnote below.) If they are scattered, every segment touched becomes its own transaction — and every transaction drags a full 128 bytes out of DRAM, wanted or not.",
    simulatorBadge: "Simulator",
    simulatorTitle: "A warp reads 32 floats — switch the access pattern",
    patternLabel: "pattern:",
    statLabels: ["128-B memory transactions", "bytes fetched from DRAM", "bytes actually wanted", "bandwidth utilization", "of paid-for bandwidth:"],
    legend: ["requested &amp; used", "fetched but wasted", "untouched", "base 0x1000 · 4-byte floats · one row = one aligned 128-B segment"],
    stageLabels: {
      scatteredZoom: "Zoomed out — every request lands in a different 128-B segment (8 of 32 shown):",
      scatteredSegment: "segment {segmentNumber}",
      scatteredRequest: "thread T{threadNumber} wants 1 word — one 32-B sector fetched",
      scatteredRemainder: "…and 24 more lines exactly like these. The hardware must fetch <b>32 × 32-B sectors</b> to deliver 128 useful bytes.",
      requestTransactionSingular: "{requestCount} request → 1 transaction",
      requestTransactionPlural: "{requestCount} requests → 1 transaction",
      untouched: "untouched — never fetched",
      requestedTooltip: "thread {threadNumber} reads this word",
      scatteredRequestedTooltip: "thread {threadNumber} wants this word — only its 32-B sector is fetched",
      fetchedWasted: "fetched, wasted",
      neverFetched: "never fetched",
      fetchedFromDramUnused: "fetched from DRAM, never used"
    }
  },
  traffic: {
    eyebrow: "04 · The economics",
    lead: "Chapter 5's headline: in naive matrix multiplication, each floating-point operation is fed by one global-memory access — a <span class=\"term\" data-tip=\"Compute-to-Global-Memory-Access ratio: floating-point calculations per global memory access. The book shows a CGMA of 1.0 limits the G80 to 21.6 GFLOPS of its 367 GFLOPS peak.\">CGMA ratio</span> of 1.0. On the G80 that caps the kernel at 21.6 GFLOPS out of a 367 GFLOPS peak — starved by bandwidth, not arithmetic. Tiling through shared memory raises the ratio: every value hauled into shared memory gets reused T times. Play with the numbers.",
    calculatorBadge: "Calculator"
  },
  sharedMemory: {
    eyebrow: "05 · The workhorse",
    title: "Shared memory up close: __shared__ and the 32 banks",
    lead: "Shared memory is the deal you make with the hardware: <em>you</em> decide what lives on-chip, and the hardware makes it screaming fast — if you respect its structure. It is declared with <code>__shared__</code>, visible to every thread in the block, replicated per resident block, and it vanishes when the kernel ends (Table 5.1 in the book).",
    codeTitle: "The deal, in code",
    code: `__shared__ float Mds[T][T];    // one copy per resident block:
                               // every thread in the block sees it
__shared__ float Nds[T][T+1];  // +1 pads the row stride —
                               // kills bank conflicts for free

// Phase 1: threads cooperatively haul tiles in (coalesced!)
Mds[ty][tx] = Md[ty + phase*T][tx];
__syncthreads();               // block-wide barrier: wait for it
// Phase 2: everyone reads from on-chip memory, T times each`,
    chapter6Note: "Chapter 6's gift: once data is in shared memory you can read it by row, column, or any pattern — \"it does not require coalescing to achieve high data access rate.\"",
    simulatorBadge: "Simulator",
    simulatorTitle: "Bank conflicts — 32 banks, one word each per cycle",
    bankButtons: ["thread i → word i", "thread i → word 2·i"],
    bankTooltip: "bank {bankNumber}: {requestCount} simultaneous request(s)"
  },
  scopeLifetime: {
    eyebrow: "06 · The fine print",
    title: "Scope, lifetime, and who is the boss of each memory",
    lead: "The book's Table 5.1, extended to the modern era. \"Scope\" answers <em>who can see it</em>; \"lifetime\" answers <em>how long it exists</em>; \"managed by\" answers <em>who you argue with</em> — the compiler, the hardware, or yourself.",
    tableHeaders: ["Memory type", "Scope", "Lifetime", "Typical latency", "Managed by"],
    localMemoryFoldTitle: "Why \"local memory\" exists at all — the book's own warning (Ch 5)"
  },
  footer: "Built for learning · grounded in Kirk &amp; Hwu, PPMP 1st ed. Ch5/6/9 · next: <a href=\"matmul.html\">watch tiling win the matmul →</a>"
};
