/*
 * Verbatim educational content from matmul.html (Everything You Learned, In One Kernel).
 * This module contains data only; inline HTML and entities are preserved from the source.
 *
 * REGIONS legend: key = source data-r attribute, code = literal code text from the
 * <pre> block, t = popup title, what = what-it-does, why = rationale, hw = hardware
 * mapping. The eleven source keys are shared, idx, rowcol, accum, phase, loadA,
 * loadB, bar1, mac, bar2, write.
 *
 * PHASES legend: each entry has a template string with {placeholder} tokens for
 * dynamic values. bar2 has mid/last variants; done has single/heat variants.
 *
 * SETUP_CARDS legend: title = card heading, body = HTML content strings.
 *
 * BADGES legend: key = badge id, label = displayed text, color = CSS class suffix.
 *
 * WHY_CARDS legend: 3 grid3 cards + 3 float-note callouts, each with title + body.
 *
 * TRAFFIC_TABLE legend: per-thread counters, whole-matrix totals, formula labels.
 *
 * Counts: 11 regions; 6 main phases (loadA, loadB, bar1, mac, bar2, write)
 * + entry + done = 8 states; 3 setup cards; 5 badges; 6 why-cards;
 * 4 traffic-table rows; 3 tips; 6 hwmap flow nodes.
 */

/* ================================================================
   1. REGIONS — 11 clickable kernel-region explainers
   ================================================================ */

export const REGIONS = {
  shared: {
    code: '__shared__ float As[TILE_WIDTH][TILE_WIDTH];\n    __shared__ float Bs[TILE_WIDTH][TILE_WIDTH];',
    t: '__shared__ tiles \u2014 the block\u2019s staging area',
    what: 'Two 10\u00d710 float arrays declared <code>__shared__</code>: one copy per <em>block</em>, visible to all 100 of its threads, alive as long as the block lives on its SM.',
    why: 'This is where the whole trick lives: DRAM values are copied here once per phase, then read ~10\u00d7 each by different threads at near-register speed. Without it, every FMA would cost a DRAM round-trip.',
    hw: '<span class="badge">SM shared memory</span> On-chip SRAM inside the SM \u2014 16 KB/SM on the book\u2019s G80, up to 228 KB (H100). ~30-cycle loads vs hundreds for DRAM. Block-scoped: two blocks never see each other\u2019s tiles.'
  },
  idx: {
    code: 'int tx = threadIdx.x;  int ty = threadIdx.y;\n    int bx = blockIdx.x;    int by = blockIdx.y;',
    t: 'thread & block IDs \u2192 registers',
    what: 'Each thread copies its built-in coordinates (<code>threadIdx</code>, <code>blockIdx</code>) into private scalars \u2014 one copy per thread.',
    why: 'They are used in every address computation; registers make those free after the first read.',
    hw: '<span class="badge green">register file</span> A couple of registers per thread, loaded by the thread dispatcher at launch.'
  },
  rowcol: {
    code: 'int Row = by*TILE_WIDTH + ty;\n    int Col = bx*TILE_WIDTH + tx;',
    t: 'which output element do I own?',
    what: '<code>Row = by\u00b7TILE_WIDTH + ty</code>, <code>Col = bx\u00b7TILE_WIDTH + tx</code>. Thread(tx,ty) of Block(bx,by) computes exactly one element: C[Row][Col].',
    why: 'This index math replaces the two outer loops of a sequential matmul \u2014 the grid of threads <em>is</em> the loop nest.',
    hw: '<span class="badge magenta">integer ALU</span> One integer multiply-add each. For our focus thread: Row = 3\u00b710+2 = 32, Col = 2\u00b710+3 = 23.'
  },
  accum: {
    code: 'float Cval = 0;',
    t: 'Cval \u2014 the private accumulator',
    what: 'A per-thread register that will absorb 100 multiply-adds (10 phases \u00d7 10 MACs).',
    why: 'Accumulating in a register means the inner loop touches no global memory at all \u2014 the only traffic left is the tile loads.',
    hw: '<span class="badge green">register file</span> Updated by FMA instructions; one register for the thread\u2019s whole life.'
  },
  phase: {
    code: 'for (int p = 0; p < Width/TILE_WIDTH; ++p) {',
    t: 'the phase loop \u2014 10 slices of the dot product',
    what: 'The 100-term dot product of A-row 32 and B-column 23 is cut into 10 phases. Phase p stages a 10\u00d710 tile of A (columns 10p\u202610p+9) and a matching tile of B (rows 10p\u202610p+9) into shared memory.',
    why: 'A tile is small enough to fit in shared memory; the ten phases together cover the whole row/column. This loop is why traffic drops 10\u00d7.',
    hw: '<span class="badge magenta">warp schedulers</span> Loop = control flow; every thread runs the same loop at its own pace. The schedulers keep the SM busy when some warps are stalled on loads.'
  },
  loadA: {
    code: 'As[ty][tx] = A[Row*Width + p*TILE_WIDTH + tx];',
    t: 'cooperative load \u2014 one A element per thread',
    what: '<code>As[ty][tx] = A[Row\u00b7Width + p\u00b7TILE_WIDTH + tx]</code> \u2014 Thread(2,3) loads A[32][p\u00b710+3] into As[2][3]. 100 threads load 100 elements \u2192 the entire A-tile arrives in one shot.',
    why: 'Each element is loaded ONCE for the whole block, then reused by 10 threads. This is the amortization that pays for everything else.',
    hw: '<span class="badge">global load, coalesced</span> DRAM \u2192 L2 \u2192 SM. Threads of a warp differ only in tx \u2192 consecutive addresses \u2192 one coalesced transaction. <a href="memory.html">memory.html</a>'
  },
  loadB: {
    code: 'Bs[ty][tx] = B[(p*TILE_WIDTH + ty)*Width + Col];',
    t: 'cooperative load \u2014 one B element per thread',
    what: '<code>Bs[ty][tx] = B[(p\u00b7TILE_WIDTH + ty)\u00b7Width + Col]</code> \u2014 Thread(2,3) loads B[p\u00b710+2][23] into Bs[2][3]. Mirror image of the A load: ty walks rows here, tx walked columns there.',
    why: 'Same amortization: one load, ten readers.',
    hw: '<span class="badge">global load, coalesced</span> Consecutive ty within a warp \u2192 consecutive rows of B \u2014 still coalescing-friendly. <a href="memory.html">memory.html</a>'
  },
  bar1: {
    code: '__syncthreads();',
    t: 'barrier #1 \u2014 don\u2019t multiply garbage',
    what: '<code>__syncthreads()</code>: no thread proceeds to the MAC loop until all 100 threads have stored their element into As and Bs.',
    why: 'Thread(2,3) reads As[2][k] for all k \u2014 cells loaded by 9 <em>other</em> threads. Without the barrier those may not have arrived yet (read-after-write hazard).',
    hw: '<span class="badge magenta">SM barrier unit</span> Block-scope sync: the SM tracks which of the block\u2019s ~4 warps have arrived and stalls them until all have. <a href="execution.html">execution.html</a>'
  },
  mac: {
    code: 'for (int k = 0; k < TILE_WIDTH; ++k)\n            Cval += As[ty][k] * Bs[k][tx];',
    t: 'the inner product \u2014 from shared memory',
    what: '<code>for k: Cval += As[ty][k] * Bs[k][tx]</code>. Thread(2,3) walks row 2 of As and column 3 of Bs \u2014 10 FMAs per phase.',
    why: 'Both operands come from shared memory: ~30-cycle loads, zero DRAM traffic. Every tile element is read by exactly TILE_WIDTH = 10 threads \u2014 the reuse that pays for the loads.',
    hw: '<span class="badge green">FMA on CUDA cores</span> Fused multiply-add: one instruction, one rounding, operands fetched shared\u2192register. <a href="hardware.html">hardware.html</a>'
  },
  bar2: {
    code: '__syncthreads();',
    t: 'barrier #2 \u2014 the one everyone forgets',
    what: '<code>__syncthreads()</code> after the MAC loop: all threads must finish READING phase p\u2019s tiles before any thread loops back and OVERWRITES As/Bs for phase p+1.',
    why: 'Without it, a fast warp starts writing phase p+1\u2019s As while a slow warp is still multiplying with phase p\u2019s values \u2192 silent corruption. The #1 student bug in tiled kernels.',
    hw: '<span class="badge magenta">SM barrier unit</span> Same block-scope barrier \u2014 but its job here is write-after-read safety, not read-after-write.'
  },
  write: {
    code: 'C[Row*Width + Col] = Cval;',
    t: 'write the answer, retire',
    what: '<code>C[Row\u00b7Width + Col] = Cval</code> \u2014 Thread(2,3)\u2019s single global store, after all 10 phases.',
    why: 'The only output traffic: 20 loads + 100 FMAs + 1 store per thread, per element of C.',
    hw: '<span class="badge green">store \u2192 L2 \u2192 DRAM</span> Then the block retires: the SM reclaims its threads, registers and 800 B of shared memory for a new block.'
  }
};

/* ================================================================
   2. SETUP_CARDS — 3 setup cards + SVG geometry labels
   ================================================================ */

export const SETUP_CARDS = [
  {
    title: "The launch",
    subtitle: "One line of host code creates all the parallelism:",
    code: "TiledMatrixMul<<<dim3(10,10),\n                dim3(10,10)>>>(A, B, C, 100);",
    note: "100 blocks \u00d7 100 threads = 10,000 threads \u2014 one per element of C."
  },
  {
    title: "Who computes what",
    body: "Thread <span class=\"mono\">(ty,tx)</span> \u2014 row, col \u2014 of Block <span class=\"mono\">(bx,by)</span> computes <span class=\"mono\">C[Row][Col]</span> where <span class=\"mono green\">Row = by\u00b710+ty</span> and <span class=\"mono green\">Col = bx\u00b710+tx</span>.",
    protagonist: "Our protagonist: Thread(2,3) of Block(2,3) \u2192 <span class=\"mono\">C[32][23]</span>."
  },
  {
    title: "The data (checkable by hand)",
    subtitle: "Deterministic matrices so <em>you</em> can verify every number on this page:",
    formulas: "A[i][j] = i + j<br>B[i][j] = 2i \u2212 j",
    example: "e.g. Thread(2,3) will need A[32][3] = 35 and B[2][23] = \u221219 in phase 0."
  }
];

export const SVG_LABELS = {
  ariaLabel: "Grid geometry: Block(2,3) of a 10 by 10 grid contains 100 threads; Thread(2,3) of the block computes C[32][23].",
  cTitle: "C \u2014 100\u00d7100 outputs, carved into 10\u00d710 blocks",
  blockLabel: "Block(2,3)",
  colsLabel: "cols 20\u201329 \u2193",
  rowsLabel: "rows 30\u201339 \u2192",
  blockArrow: "one block \u2192 one SM slot",
  blockTitle: "Block(2,3) \u2014 100 threads = 4 warps",
  threadLabel: "Thread(2,3)",
  rowFormula: "Row = by\u00b7T + ty = 3\u00b710 + 2 = 32",
  colFormula: "Col = bx\u00b7T + tx = 2\u00b710 + 3 = 23",
  bottomNote: "\u2192 Thread(2,3) computes C[32][23]: the dot product of A-row 32 with B-column 23 (each 100 long)."
};

/* ================================================================
   3. PHASES — 8 phase/state narration templates
   ================================================================ */

export const PHASES = {
  entry: {
    key: "entry",
    narration: "<b>Kernel entry.</b> 10,000 threads as a 10\u00d710 grid of 10\u00d710 blocks, all running this one function \u2014 <span class=\"term\" data-tip=\"Single Program, Multiple Data: one kernel, each thread picks its own data via its IDs.\">SPMD</span>. Thread({ty},{tx}) of Block({bx},{by}) owns C[{r}][{c}]. Press <b>Play</b> or step through.",
    formula: "float Cval = 0;   // accumulator lives in a register",
    spmdTooltip: "Single Program, Multiple Data: one kernel, each thread picks its own data via its IDs."
  },
  loadA: {
    key: "loadA",
    narration: "<code>As[ty][tx] = A[Row*Width + p*TILE_WIDTH + tx];</code> \u2014 <b>LOAD</b> (phase {pPlus1}/10). Thread({ty},{tx}) copies A[{r}][{aCol}] = <b>{aVal}</b> into shared As[{ty}][{tx}]. All 100 threads do the same \u2192 the whole A-tile lands in the SM\u2019s shared memory. One of just 2 global loads this phase \u2014 the naive kernel would need 20 for the same math.",
    formula: "As[{ty}][{tx}] = A[{r}][{aCol}]  // = {aVal} \u2190 global \u2192 shared"
  },
  loadB: {
    key: "loadB",
    narration: "<code>Bs[ty][tx] = B[(p*TILE_WIDTH + ty)*Width + Col];</code> \u2014 Thread({ty},{tx}) copies B[{bRow}][{c}] = <b>{bVal}</b> into Bs[{ty}][{tx}]. Both tiles staged: 200 loads this phase serve 100 threads \u2014 each element will be read 10\u00d7.",
    formula: "Bs[{ty}][{tx}] = B[{bRow}][{c}]  // = {bVal} \u2190 global \u2192 shared"
  },
  bar1: {
    key: "bar1",
    narration: "<code>__syncthreads();</code> \u2014 <b>BARRIER</b> (magenta wave). Thread({ty},{tx}) is about to read As[{ty}][k] and Bs[k][{tx}] \u2014 cells filled by other threads. Nobody multiplies until all 200 stores are visible.",
    formula: "__syncthreads();  // tiles fully staged \u2014 safe to read"
  },
  mac: {
    key: "mac",
    narration: "<code>Cval += As[ty][k] * Bs[k][tx];</code> \u2014 k={k}: As[{ty}][{k}] \u00d7 Bs[{k}][{tx}] = {aVal} \u00d7 {bVal} = <b>{product}</b> \u2192 Cval = <b>{cval}</b>. Both operands are in shared memory \u2014 zero DRAM traffic in this loop.",
    formula: "Cval += As[{ty}][{k}] * Bs[{k}][{tx}]  // {aVal} \u00d7 {bVal} = {product}"
  },
  bar2: {
    key: "bar2",
    narrationMid: "<code>__syncthreads();</code> \u2014 <b>BARRIER #2</b>. Everyone finished reading phase {pPlus1}\u2019s tiles before anyone overwrites them in phase {pPlus2}. Skip this and fast warps corrupt slow warps\u2019 math \u2014 the #1 student bug.",
    narrationLast: "<code>__syncthreads();</code> \u2014 <b>BARRIER #2</b> (last phase: no overwrite follows, so it costs ~nothing here). In every earlier phase it stopped a fast thread from clobbering tiles a slow thread was still reading.",
    formula: "__syncthreads();  // done reading \u2014 safe to overwrite"
  },
  write: {
    key: "write",
    narration: "<code>C[Row*Width + Col] = Cval;</code> \u2014 Thread({ty},{tx}) writes C[{r}][{c}] = <b>{cval}</b> (green flash). 20 global loads \u00b7 100 FMAs \u00b7 1 store. Block({bx},{by}) retires \u2014 watch the grid map.",
    formula: "C[{r}][{c}] = Cval;  // {cval}"
  },
  done: {
    key: "done",
    narrationHeat: "<b>All 100 blocks retired.</b> 10,000 threads \u00d7 100 FMAs = <b>1,000,000</b> multiply-adds; DRAM reads: <span class=\"red\">2,000,000 naive</span> vs <span class=\"green\">200,000 tiled</span>. One loop nest, every page of this site.",
    narrationSingle: "<b>Block({bx},{by}) retired.</b> Thread({ty},{tx}) tally: 20 global loads (naive: 200), 100 FMAs, 200 shared reads, 1 store. Pick another block on the map, or hit <b>Run all 100 blocks</b>.",
    formula: "C[{r}][{c}] = Cval;  // {cval}"
  }
};

/* ================================================================
   4. BADGES — 5 hero badge-row labels
   ================================================================ */

export const BADGES = [
  { key: "n", label: "N = 100", color: "" },
  { key: "tile", label: "TILE_WIDTH = 10", color: "green" },
  { key: "blocks", label: "100 blocks \u00b7 100 threads each", color: "magenta" },
  { key: "phases", label: "10 phases \u00d7 10 FMAs", color: "amber" },
  { key: "source", label: "kernel after Kirk & Hwu", color: "violet" }
];

/* ================================================================
   5. WHY_CARDS — 6 cards (3 grid3 + 3 float-notes)
   ================================================================ */

export const WHY_CARDS = [
  {
    key: "tiling",
    title: "Tiling = staged reuse",
    body: "Thread(2,3) needs 100 values of A-row 32 and 100 of B-column 23. Its 99 block-neighbors need <em>almost the same ones</em>: all ten threads with ty=2 share the As[2][\u00b7] row, and the whole block shares both tiles. So instead of 100 private round-trips to DRAM, the block makes <strong>one cooperative trip per tile</strong> into shared memory, and every loaded element gets read by exactly <strong>TILE_WIDTH = 10 threads</strong>. One load, ten readers."
  },
  {
    key: "barriers",
    title: "Two barriers, two jobs",
    body: "Barrier 1 is <span class=\"term\" data-tip=\"Read-after-write hazard: reading data that a peer thread has not stored yet.\">read-after-write</span>: don't multiply until the tiles are fully loaded. Barrier 2 is <span class=\"term\" data-tip=\"Write-after-read hazard: overwriting data that a peer thread is still reading.\">write-after-read</span>: don't overwrite the tiles until everyone has finished reading them. Same instruction, opposite hazards \u2014 both are load-bearing.",
    readAfterWriteTip: "Read-after-write hazard: reading data that a peer thread has not stored yet.",
    writeAfterReadTip: "Write-after-read hazard: overwriting data that a peer thread is still reading."
  },
  {
    key: "cost",
    title: "Cost of discipline",
    body: "A barrier costs the difference between the fastest and slowest warp in the block \u2014 and the SM's <a href=\"execution.html\">warp schedulers</a> hide much of that by switching to other warps. Shared-memory tile storage for T=10 is just 2\u00d710\u00d710\u00d74 = <strong>800 bytes per block</strong> \u2014 tiny against the 10\u00d7 DRAM traffic it saves."
  },
  {
    key: "student-bug",
    title: "The second __syncthreads() is not optional \u2014 the #1 student bug",
    body: "After the MAC loop, a thread immediately loops back and executes <code>As[ty][tx] = A[...]</code> for phase p+1 \u2014 <em>overwriting</em> the shared tile. Without the second barrier, a fast warp can start writing phase p+1's As while a slow warp is still mid-multiply with phase p's As. The result silently corrupts. The barrier turns \"everyone is done reading\" into a block-wide fact before a single write begins. Worse: small tests often pass anyway, because 100 threads frequently finish in lockstep by luck. It fails at scale, where it matters.",
    silentBug: "silent bug"
  },
  {
    key: "occupancy",
    title: "Shared memory is small \u2014 tiles size the block's residency",
    body: "Bigger tiles save more traffic, but tiles live in the SM's limited SRAM (16 KB per SM on the book's G80). T=16 needs 2 KB per block \u2014 fine. A student who tries T=64 needs 2\u00b764\u00b2\u00b74 = 32,768 B per block: that exceeds the 16 KB/SM shared-memory limit on G80-era parts, so <strong>the launch fails</strong> \u2014 no block fits, the kernel errors out before a single thread runs. On parts with more SRAM it fits but <a href=\"execution.html\">fewer warps are resident</a>, and the SM loses its ability to hide DRAM latency. Tiling trades DRAM traffic for occupancy; the sweet spot depends on the chip (Kirk & Hwu, \u00a75.4)."
  },
  {
    key: "hpc-pattern",
    title: "This pattern is all of high-performance computing",
    body: "CPU caches do tiling in hardware; GPUs make you do it by hand \u2014 and once you see it, you see it everywhere: register tiling, cuBLAS kernels, and even <a href=\"hardware.html\">tensor cores</a> are this same loop with bigger tiles and fused matrix-multiply hardware. The compiler can't invent it for you: <em>locality is an algorithmic property</em>, and the programmer owns the algorithm."
  }
];

/* ================================================================
   6. TRAFFIC_TABLE — per-thread counters & whole-matrix totals
   ================================================================ */

export const TRAFFIC_TABLE = {
  perThreadCounters: [
    { label: "global loads", total: 20 },
    { label: "FMAs", total: 100 },
    { label: "shared reads", total: 200 }
  ],
  blockCounters: [
    { label: "block loads", dynamic: true },
    { label: "block shared reads", dynamic: true },
    { label: "tile reuse", display: "10\u00d7 per element" }
  ],
  trafficRows: [
    {
      metric: "global reads per thread",
      naive: "2N = 200",
      tiled: "2N/T = 20",
      saved: "10\u00d7"
    },
    {
      metric: "global reads, whole matrix",
      naive: "2N\u00b3 = 2,000,000",
      tiled: "2N\u00b3/T = 200,000",
      saved: "10\u00d7"
    },
    {
      metric: "where MAC operands come from",
      naive: "DRAM (hundreds of cycles)",
      tiled: "shared SRAM (~30 cycles)",
      saved: "latency ~16\u00d7"
    },
    {
      metric: "per-tile storage needed",
      naive: "\u2014",
      tiled: "2\u00d7T\u00b2\u00d74 B = 800 B/block",
      saved: "\u2014"
    }
  ],
  trafficBars: {
    threadNaive: "200 naive 2N",
    threadTiled: "20 tiled 2N/T",
    matrixNaive: "2,000,000 naive 2N\u00b3",
    matrixTiled: "200,000 tiled 2N\u00b3/T"
  },
  caption: "Red bar = DRAM reads the naive kernel would do; green = what the tiled kernel actually does. The green sliver maxing out at 10% of the red bar <em>is</em> the entire point of this page.",
  arithmeticLead: "Naive kernel: each thread reads 2N floats (N from its A row, N from its B column) \u2192 N\u00b2 threads \u00d7 2N = <strong>2N\u00b3</strong> global reads. Tiled: 2 loads per phase \u00d7 N/T phases = 2N/T per thread \u2192 <strong>2N\u00b3/T</strong> total. At N=100, T=10:",
  bookPunchline: "The book's punchline (Kirk & Hwu, \u00a75.3): on the G80's 86.4 GB/s of DRAM bandwidth, 16\u00d716 tiling let that bandwidth feed \u2248345.6 GFLOPS \u2014 right up against the chip's peak, removing global memory as the bottleneck. The <a href=\"memory.html\">memory page</a> derives the same 2N\u00b3 \u2192 2N\u00b3/T math step by step."
};

/* ================================================================
   7. TIPS — float-note callout strings
   ================================================================ */

export const TIPS = {
  studentBug: {
    icon: "!",
    style: "note-key",
    title: "The second __syncthreads() is not optional \u2014 the #1 student bug",
    body: "After the MAC loop, a thread immediately loops back and executes <code>As[ty][tx] = A[...]</code> for phase p+1 \u2014 <em>overwriting</em> the shared tile. Without the second barrier, a fast warp can start writing phase p+1's As while a slow warp is still mid-multiply with phase p's As. The result silently corrupts. The barrier turns \"everyone is done reading\" into a block-wide fact before a single write begins. Worse: small tests often pass anyway, because 100 threads frequently finish in lockstep by luck. It fails at scale, where it matters."
  },
  occupancy: {
    icon: "!",
    style: "note-warn",
    title: "Shared memory is small \u2014 tiles size the block's residency",
    body: "Bigger tiles save more traffic, but tiles live in the SM's limited SRAM (16 KB per SM on the book's G80). T=16 needs 2 KB per block \u2014 fine. A student who tries T=64 needs 2\u00b764\u00b2\u00b74 = 32,768 B per block: that exceeds the 16 KB/SM shared-memory limit on G80-era parts, so <strong>the launch fails</strong> \u2014 no block fits, the kernel errors out before a single thread runs. On parts with more SRAM it fits but <a href=\"execution.html\">fewer warps are resident</a>, and the SM loses its ability to hide DRAM latency. Tiling trades DRAM traffic for occupancy; the sweet spot depends on the chip (Kirk & Hwu, \u00a75.4)."
  },
  hpcPattern: {
    icon: "i",
    style: "note-tip",
    title: "This pattern is all of high-performance computing",
    body: "CPU caches do tiling in hardware; GPUs make you do it by hand \u2014 and once you see it, you see it everywhere: register tiling, cuBLAS kernels, and even <a href=\"hardware.html\">tensor cores</a> are this same loop with bigger tiles and fused matrix-multiply hardware. The compiler can't invent it for you: <em>locality is an algorithmic property</em>, and the programmer owns the algorithm."
  }
};

/* ================================================================
   8. EXTRA — prose, leads, legends, captions, tooltips, formula
   templates, hwmap flow, hand-check fold, footer
   ================================================================ */

export const EXTRA = {
  heroEyebrow: "Case study",
  heroTitle: "Everything you learned, in one kernel",
  heroLead: "The grand finale: <strong>C = A\u00d7B</strong> for 100\u00d7100 matrices \u2014 this site's running example, one last time, from CUDA source down to silicon. The kernel is launched as a <strong>10\u00d710 grid of blocks</strong>; every block holds <strong>10\u00d710 = 100 threads</strong> and owns a 10\u00d710 tile of C, so <strong>TILE_WIDTH = 10</strong> and each thread computes exactly <strong>ONE</strong> output element C[row][col]. Ten phases of <span class=\"term\" data-tip=\"Cooperative loading: all 100 threads move one 10x10 tile of A and one of B from global memory into fast on-chip shared memory, then multiply through it.\">tiling</span>, two <span class=\"term\" data-tip=\"__syncthreads(): a block-wide barrier. No thread in the block passes it until all 100 have arrived.\">barriers</span> per phase, and a 10\u00d7 cut in DRAM traffic. Play with all of it below.",
  tilingTooltip: "Cooperative loading: all 100 threads move one 10x10 tile of A and one of B from global memory into fast on-chip shared memory, then multiply through it.",
  barriersTooltip: "__syncthreads(): a block-wide barrier. No thread in the block passes it until all 100 have arrived.",

  setupLead: "Host code (violet, <a href=\"software.html\">software page</a>) allocates A, B, C on the device and launches one kernel. The device then runs <strong>10,000 threads</strong> \u2014 a 10\u00d710 grid of 10\u00d710 blocks. Who computes what? Pure index math:",

  kernelSectionLead: "Ten lines of CUDA that use <em>everything</em>: threads and blocks, registers, <span class=\"term\" data-tip=\"Per-block on-chip SRAM inside an SM. Fast (~30 cycles) and visible to all threads of the block, but only to that block.\">shared memory</span>, barriers, and <span class=\"term\" data-tip=\"Fused Multiply-Add: one instruction computes a*b+c with a single rounding. The workhorse of every CUDA core.\">FMA</span>. <strong>Click any highlighted fragment</strong> to see what it does and which silicon it runs on.",
  sharedMemTooltip: "Per-block on-chip SRAM inside an SM. Fast (~30 cycles) and visible to all threads of the block, but only to that block.",
  fmaTooltip: "Fused Multiply-Add: one instruction computes a*b+c with a single rounding. The workhorse of every CUDA core.",

  kernelPanelTitle: "Click a fragment \u2191",
  kernelPanelBody: "Every colored region of the kernel is clickable. The panel explains what the fragment does, why it exists, and which piece of the GPU executes it. The <strong>phase player below</strong> highlights the matching fragment as it runs.",

  kernelComment: "// Tiled matrix multiplication \u2014 after Kirk & Hwu,\n// \"Programming Massively Parallel Processors\", 1st ed. (Ch. 5)",

  playerSectionTitle: "The phase player \u2014 one element of C, end to end",
  playerSectionLead: "Watch Block(2,3) \u2014 highlighted on the grid map \u2014 execute the kernel, with <strong>Thread(2,3)</strong> as our camera into the block. Load \u2192 barrier \u2192 multiply \u2192 barrier, ten times, then one store. Every number is real: the matrices are the simple formulas above, so pause anywhere and check the arithmetic by hand.",

  simHead: "Phase Player \u00b7 TiledMatrixMul",
  simBlockBadge: "Block(2,3)",
  simThreadBadge: "Thread(2,3) \u2192 C[32][23]",

  btnPlay: "\u25b6 Play",
  btnStep: "Step",
  btnStepPhase: "Step phase",
  btnReset: "Reset",
  btnRunAll: "Run all 100 blocks",
  speedLabel: "speed",
  heatLabel: "heat-map C",

  blockThreadsTitle: "Block threads \u2014 100 = 4 warps",
  blockThreadsCap: "Faint tint = warp membership (4 warps: 32+32+32+4 threads). Click a thread to focus it; cyan ring = current focus.",
  focusCountersTitle: "Focus-thread counters",

  viewATitle: "A \u00b7 global",
  viewAsTitle: "As \u00b7 shared",
  viewBsTitle: "Bs \u00b7 shared",
  viewBTitle: "B \u00b7 global",
  loadArrowTooltip: "As[ty][tx] = A[...] \u2014 100 threads, one element each",
  macArrowTooltip: "Cval += As[ty][k] * Bs[k][tx]",
  loadBArrowTooltip: "Bs[ty][tx] = B[...] \u2014 100 threads, one element each",

  liveArithTitle: "Live arithmetic \u2014 Thread(ty,tx) of Block(bx,by)",
  phasesLabel: "phases",
  productsLabel: "products",
  chipLabelTemplate: "As[{ty}][k]\u00b7Bs[k][{tx}] (phase {p})",

  cPanelTitle: "C \u2014 block region",
  cNotWritten: "not written yet",
  cWrittenTemplate: "C[{r}][{c}] = <b class=\"green\">{cval}</b> \u2713 written",
  cHeatTemplate: "all 10,000 elements computed \u00b7 C[{r}][{c}] = {fullCval}",

  varsStripTemplate: "p=<b>{p}</b> \u00b7 k=<b>{k}</b> \u00b7 ty=<b>{ty}</b> \u00b7 tx=<b>{tx}</b> \u00b7 Row=<b>{r}</b> \u00b7 Col=<b>{c}</b> \u00b7 Cval=<b>{cv}</b> \u00b7 step <b>{step}/141</b>",

  simLegend: [
    { swatch: "cyan", label: "global \u2192 shared load" },
    { swatch: "cyan-25", label: "shared tile cell" },
    { swatch: "magenta", label: "barrier \u2014 all 100 threads" },
    { swatch: "green", label: "FMA from shared / write C" },
    { swatch: "red", label: "naive-kernel DRAM traffic" }
  ],

  handCheckFold: {
    summary: "Hand-check: trace phases 0 and 1 for Thread(2,3) of Block(2,3) \u2014 computed live",
    body: "Thread(ty=2,tx=3) of Block(bx=2,by=3) computes C[32][23]. With A[i][j]=i+j and B[i][j]=2i\u2212j: phase 0 loads As[2][3] = A[32][3] = <b>35</b> and Bs[2][3] = B[2][23] = <b>\u221219</b>; every product below is As[2][k]\u00b7Bs[k][3]. These tables are generated by the same JavaScript the player uses \u2014 verify a few by hand."
  },

  hwmapTitle: "Where each line runs on the silicon",
  hwmapLead: "The whole site, mapped onto one kernel:",
  hwmapFlow: [
    {
      color: "violet",
      title: "Host launch",
      desc: "<code>&lt;&lt;&lt;dim3(10,10), dim3(10,10)&gt;&gt;&gt;</code> \u2014 grid &amp; block shape, cudaMemcpy in/out. <a href=\"software.html\">software.html</a>"
    },
    {
      color: "cyan",
      title: "Global loads \u2192 L2/DRAM",
      desc: "2 per thread per phase. Warp threads differ only in tx \u2192 consecutive addresses \u2192 <a href=\"memory.html\">coalesced</a> transactions."
    },
    {
      color: "cyan",
      title: "As/Bs tiles \u2192 SM SRAM",
      desc: "~KBs of on-chip shared memory, block-scoped. 800 B for our tiles; 16 KB/SM on the G80 \u2192 many blocks resident. <a href=\"memory.html\">memory.html</a>"
    },
    {
      color: "magenta",
      title: "Barriers \u2192 SM sync",
      desc: "100 threads = 3 full warps + a 4-thread tail; arriving warps stall, <a href=\"execution.html\">schedulers</a> fill the gap with other warps. <a href=\"execution.html\">execution.html</a>"
    },
    {
      color: "green",
      title: "MAC \u2192 FMA on CUDA cores",
      desc: "Shared\u2192register operands feed fused multiply-add; Cval lives in the register file. <a href=\"hardware.html\">hardware.html</a>"
    },
    {
      color: "green",
      title: "Write \u2192 L2 \u2192 DRAM, retire",
      desc: "One store per thread. The block retires and the SM frees threads, registers and shared memory for the next block."
    }
  ],
  hwmapFooter: "Revisit any stage: <a href=\"hardware.html\">the silicon</a> \u00b7 <a href=\"software.html\">the programming model</a> \u00b7 <a href=\"execution.html\">the engine room</a> \u00b7 <a href=\"memory.html\">the data journey</a> \u00b7 <a href=\"glossary.html\">the glossary</a>.",

  whySectionTitle: "Why this works \u2014 reuse, discipline, arithmetic",
  trafficArithTitle: "The traffic arithmetic",

  footerText: "Built for learning \u00b7 kernel after Kirk & Hwu, PPMP 1st ed. (App. A) \u00b7 revisit the <a href=\"glossary.html\">glossary</a> or <a href=\"index.html\">start over</a>",

  setupExampleProduct: "35 \u00d7 \u221217 = \u2212595",

  config: {
    T: 10,
    N: 100,
    PH: 10,
    TOTAL_STEPS: 141,
    aValFormula: "r + c",
    bValFormula: "2 * r - c"
  }
};
