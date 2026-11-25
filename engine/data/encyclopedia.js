// engine/data/encyclopedia.js
//
// Hardware component encyclopedia — ported VERBATIM from hardware.html
// (the `var INFO = {...}` object, lines ~467–693 of the source page).
//
// Shape (faithful to the source object — consumers may rely on these keys):
//   ENCYCLOPEDIA[key] = {
//     n:    name (string)
//     tag:  short tag label (string)
//     b:    semantic badge color token ('violet'|'cyan'|'green'|'magenta'|'amber')
//     r:    role paragraph (string)
//     f:    [fact1, fact2, fact3] — three bullet facts
//     lat:  latency chip text (string)
//     link: [href, linkLabel] — cross-page link
//   }
//
// 25 entries (the source's INFO has 25 keys). Nothing dropped, nothing rewritten.

export const ENCYCLOPEDIA = {
  pcie: {
    n: 'PCIe Host Interface', tag: 'Host', b: 'violet',
    r: "The GPU's only doorway to the CPU host. Kernel launches, kernel parameters, and bulk host↔device transfers all funnel through this interface — asynchronously: the host writes commands and moves on.",
    f: ['Gen4 ×16 ≈ 32 GB/s, Gen5 ×16 ≈ 64 GB/s — an order of magnitude slower than the GPU’s own HBM.',
        'This is why CUDA style is “move data to the GPU once, compute there, bring one result back.”',
        'Book (Ch.1, G80): ~8 GB/s total host bandwidth vs 86 GB/s device memory — the gap that shaped the whole programming model.'],
    lat: 'µs-scale round trips — never touch it inside a hot kernel',
    link: ['software.html', 'How a kernel launch actually works']
  },
  nvlink: {
    n: 'NVLink', tag: 'Host · GPU↔GPU', b: 'violet',
    r: 'Direct, high-bandwidth wires between GPUs (and to IBM POWER / Grace CPUs), bypassing PCIe. It lets a rack of GPUs behave like one big accelerator with a shared address space.',
    f: ['H100: 18 links, 900 GB/s — about 14× its own PCIe Gen5 x16 link (64 GB/s per direction).',
        'GPUs on the same NVLink fabric can read each other’s memory directly (peer access) — no staging copies.',
        'NVSwitch (2018+) made the all-to-all topology: up to 72 GPUs in one NVL72 rack (2024); DGX pods are 8–32 nodes.'],
    lat: 'link latency: hundreds of nanoseconds',
    link: ['index.html', 'The big picture: multi-GPU systems']
  },
  copy: {
    n: 'Copy Engines (DMA)', tag: 'Data movement', b: 'cyan',
    r: 'Asynchronous DMA engines that stream data host↔device (and GPU↔GPU) without occupying a single CUDA core. While the SMs compute on batch N, the copy engines fetch batch N+1.',
    f: ['cudaMemcpyAsync + CUDA streams = full compute/transfer overlap (Memory page).',
        'Multiple engines: simultaneous bidirectional transfers, peer copies, and pinned-memory fast paths.',
        'Their ceiling is PCIe/NVLink bandwidth — you feel it the moment your kernel is I/O-bound.'],
    lat: 'bandwidth-bound at link speed; “free” when overlapped with compute',
    link: ['memory.html', 'Streams and overlap']
  },
  vidout: {
    n: 'Display & Video Engines', tag: 'Fixed-function', b: 'violet',
    r: 'Scan-out hardware, NVDEC/NVENC video codecs, image signal processors. Pure fixed-function silicon — a reminder that this chip family was born a graphics card.',
    f: ['A CUDA kernel never touches these; on data-center boards (A100/H100) display output is often absent entirely.',
        'Video encode/decode frees SMs from codec work in media pipelines.',
        'Fixed-function = less flexible but 10-100× more efficient at its one job.'],
    lat: 'irrelevant to kernels — but it is why “GPU” means graphics processing unit',
    link: ['index.html', 'Where GPUs came from']
  },
  gpc: {
    n: 'General Processing Cluster (GPC)', tag: 'Compute', b: 'green',
    r: 'A hardware province of the die: one raster engine plus a band of SMs (six in this diagram; up to ~18 on H100) sharing routing into the crossbar. It is the granularity of “where your block landed.”',
    f: ['Modern GPUs have 7–8 GPCs; cheaper SKUs of the same architecture simply disable some.',
        'Thread blocks never migrate between SMs — so a GPC’s SMs share nothing with other GPCs except L2 and the die-wide NoC/crossbar.',
        'In graphics workloads the GPC’s raster engine owns triangle setup; in CUDA it idles. On compute parts (A100/H100 as configured) the raster engines are fused off entirely.'],
    lat: 'not a latency-relevant unit — a routing and floorplan unit',
    link: ['execution.html', 'Block → SM assignment']
  },
  raster: {
    n: 'Raster Engine', tag: 'Graphics', b: 'green',
    r: 'Pure graphics machinery: triangle setup, rasterization, z-culling — the fixed-function pixel pipeline. It is why this is still called a graphics processing unit. A CUDA kernel never touches it.',
    f: ['On compute-only boards (Tesla/A100/H100 as configured) it is absent or dark silicon.',
        'Fixed-function rasterizers outperform programmable versions at their one job by orders of magnitude.',
        'Great example of the GPU’s design language: specialize ruthlessly when the workload is predictable.'],
    lat: 'idle in GEMM-only workloads',
    link: ['index.html', 'Graphics origins']
  },
  sm: {
    n: 'Streaming Multiprocessor (SM)', tag: 'Compute', b: 'green',
    r: 'The GPU’s core building block — a miniature many-core computer. Each SM owns thread-block slots, a 256 KB register file, shared memory, and four warp schedulers. Blocks are assigned to SMs wholesale and execute there to completion.',
    f: ['Click any SM tile to zoom inside — every sub-block is inspectable.',
        'Book (Ch.4): a GT200 had 30 SMs, each holding up to 8 blocks / 1024 threads / 32 warps.',
        'An H100 has 132 of them. The whole GPU is just N copies of this box plus memory wiring.'],
    lat: 'the unit of transparent scalability — same code runs on any N',
    link: ['execution.html', 'Blocks, warps, and scheduling']
  },
  smzoom: {
    n: 'Streaming Multiprocessor (SM) — exploded', tag: 'Compute', b: 'green',
    r: 'You are inside one now. Four partitions, each with its own warp scheduler + dispatch pair, its slice of the register file, and its banks of execution units. Shared memory and the instruction front end serve all four.',
    f: ['Count the green: 4 partitions × 32 lanes = 128 FP32 cores — one warp instruction fits a partition exactly.',
        'The register file segments (cyan) sit between control and compute: operands flow scheduler → registers → cores every clock.',
        'Click any block — schedulers, cores, tensor cores, SFUs, LD/ST, caches — to inspect it.'],
    lat: 'one SM sustains up to 4 warp-instructions per clock (one per scheduler)',
    link: ['execution.html', 'How warps issue from these schedulers']
  },
  xbar: {
    n: 'Interconnect / Crossbar (NoC)', tag: 'Data path', b: 'cyan',
    r: 'The die’s internal switchboard: every SM can reach every L2 slice, the copy engines, and the host interface. This is what makes global memory uniform — no SM sees “near” or “far” addresses.',
    f: ['A network-on-chip carrying terabytes per second between SMs and L2 slices.',
        'Uniform access means no NUMA-style data pinning — any block can touch any address. Programmer-friendly, wire-expensive.',
        'Under uncoalesced traffic these queues back up — a classic profiler hotspot.'],
    lat: 'tens of cycles SM→L2 — cheap, but not free',
    link: ['memory.html', 'The data journey']
  },
  l2: {
    n: 'L2 Cache (slices)', tag: 'Memory', b: 'cyan',
    r: 'One device-wide cache, cut into address-interleaved slices. Every load and store from every SM lands here before touching DRAM — and it is the coherence point between SMs, copy engines, and peers.',
    f: ['A100: 40 MB. H100: 50 MB. GT200 (the book’s GPU): zero — Fermi introduced the L2 in 2010.',
        'A hit saves ~200–400 cycles of DRAM latency; effective reuse is what makes or breaks kernels.',
        'Atomic units live here — which is why atomics scale when contended addresses are spread across slices.'],
    lat: '~200–300 cycles; the DRAM behind it ~400–800',
    link: ['memory.html', 'L2 and locality']
  },
  memctrl: {
    n: 'Memory Controllers (PHY)', tag: 'Memory', b: 'cyan',
    r: 'The dispatch dock between on-chip L2 and off-chip DRAM: request scheduling, refresh, ECC, and the physical signaling that pushes many GB/s through each pin.',
    f: ['H100: a 5120-bit HBM3 interface split across five controllers, one per stack.',
        'Book (Ch.5–6, DRAM organization): memory serves bursts, not single words — coalescing exists to keep these queues full.',
        'Access granularity: 32-byte sectors packed into 128-byte lines — a single strided lane uses 4 bytes of a 32-byte sector: 7/8 of the sector (or 31/32 of the 128-byte line) is wasted per transaction.'],
    lat: 'adds ~50–100 cycles of queueing under load',
    link: ['memory.html', 'DRAM in bursts']
  },
  hbm: {
    n: 'HBM3 Stacks', tag: 'Memory', b: 'cyan',
    r: 'High-Bandwidth Memory: stacks of DRAM dies sitting millimetres from the GPU die on a silicon interposer, wired by thousands of tiny through-silicon vias. The GPU’s biggest weapon: feed-the-beast bandwidth.',
    f: ['H100 SXM: 80 GB HBM3 at 3.35 TB/s aggregate across five stacks and a 5120-bit interface — 24× the book’s GT200.',
        'Book (Ch.1) already had the motto: “for massively parallel applications, the higher bandwidth makes up for the longer latency.” HBM is that idea, industrialized.',
        'Latency is still hundreds of cycles: bandwidth ≠ speed for a single thread — it’s speed for the ~270,000 threads resident on an H100 (132 SMs × 2048).'],
    lat: '400–800 cycles round trip (model uses 600); 3.35 TB/s in aggregate',
    link: ['memory.html', 'Bandwidth vs latency']
  },
  wsc: {
    n: 'Warp Scheduler', tag: 'Control', b: 'magenta',
    r: 'A tiny state machine per SM partition. Each clock it scans its resident warps, checks the scoreboard for ready operands, and picks one warp instruction to issue. No reorder buffers, no speculation — picking a different warp is the entire mechanism.',
    f: ['One instruction issue per clock per scheduler; four per SM.',
        'The warp is the unit of scheduling (book, Ch.4) — 32 lanes issued together or not at all.',
        'When a warp stalls on memory, the scheduler simply issues another warp that same cycle. This is latency hiding.'],
    lat: 'issue decision: 0 cycles — that is the whole trick',
    link: ['execution.html', 'Scheduling & latency hiding']
  },
  disp: {
    n: 'Dispatch Unit', tag: 'Control', b: 'magenta',
    r: 'The scheduler’s hands: decodes the picked instruction and routes it to the correct execution pipe — FP32, INT32, tensor, SFU, or LD/ST — then broadcasts it to that pipe’s lanes.',
    f: ['One dispatch per scheduler per clock (the old dual-issue era ended with Maxwell, 2014).',
        'It is pure steering: no data ever flows through the scheduler or dispatch unit.',
        'In-order per warp: the scoreboard blocks consumers until producers write back.'],
    lat: 'part of the same clock as issue — no extra cost',
    link: ['execution.html', 'Issue and scoreboarding']
  },
  regfile: {
    n: 'Register File', tag: 'Data', b: 'cyan',
    r: 'The SM’s fastest and largest on-chip storage: 64K × 32-bit registers (256 KB) per SM. Every thread owns a private slice — thread 100’s R7 can never collide with thread 101’s — and the file is dynamically partitioned among resident blocks.',
    f: ['Book §6.3 (G80): an 8192-entry register file, dynamically partitioned — more registers per thread ⇒ fewer resident blocks.',
        'One extra register per thread can visibly cut occupancy — see the fold in the deep-dive section.',
        '256 KB per SM. A big CPU core: a few hundred physical rename registers for 2 threads. GPUs are register-rich by design.'],
    lat: '~1 cycle, fully pipelined — capacity, not speed, is the constraint',
    link: ['memory.html', 'Registers and occupancy']
  },
  fp32: {
    n: 'FP32 CUDA Cores', tag: 'Compute', b: 'green',
    r: 'The workhorse: simple fused multiply-add (FMA) pipelines, 32 lanes per partition, 128 per SM. One FFMA instruction maps a 32-lane warp onto 32 lanes — a perfect fit, one warp per clock per partition.',
    f: ['Each lane: one a×b+c per clock with a single rounding step (book, numerics chapter) — this is the atom of GPU math.',
        'GT200 (2008): 8 of these per SM. H100: 128. Your FMA loop got 16× more lanes, not 16× smarter.',
        'No branch prediction, no out-of-order machinery — transistors the CPU spends guessing, the GPU spends multiplying.'],
    lat: '1 clock per warp per partition; ~4-cycle pipeline before the result is readable',
    link: ['execution.html', 'What a core actually executes']
  },
  int32: {
    n: 'INT32 Cores', tag: 'Compute', b: 'green',
    r: 'A separate integer pipe beside the FP32 lanes since Volta (2017). Address arithmetic, loop counters, and predicates execute here without stealing FMA issue slots.',
    f: ['Ampere: 64 INT32 lanes per SM — an INT and an FP instruction can issue to a partition in the same clock.',
        'This is why address-math-heavy kernels suddenly got faster on Turing without touching the FP32 path.',
        'Book-era GPUs had no separate INT pipe — integer work competed with floating point for the same silicon.'],
    lat: 'same 1-warp-per-clock cadence as FP32',
    link: ['execution.html', 'Issue slots and ILP']
  },
  fp64: {
    n: 'FP64 Units', tag: 'Compute', b: 'green',
    r: 'Double-precision hardware. On data-center chips (V100: 32/SM, A100: 32/SM) it is a first-class citizen for HPC; on gaming chips it is nearly absent (1/64th throughput) because games don’t do FP64.',
    f: ['Book (Ch.1): GT200 introduced FP64 at a heavily reduced rate — double precision was an afterthought in 2008.',
        'A100: 9.7 FP64 TFLOPS — still how most supercomputers earn their FLOPS.',
        'Choosing FP64 when FP32 suffices costs several× the energy per operation. Precision is a budget.'],
    lat: 'massively slower than FP32 on consumer parts — profile before you blame the GPU',
    link: ['matmul.html', 'Why precision matters in matmul']
  },
  tensor: {
    n: 'Tensor Core', tag: 'Special', b: 'amber',
    r: 'A matrix-multiply-in-one-instruction unit: D = A×B + C over small tiles, at FP16/BF16/TF32/FP8 precision. Where an FFMA does one multiply-add, a tensor core does hundreds per issue — that is the entire AI-boom speedup in one sentence.',
    f: ['Introduced with Volta V100 (2017): 640 per GPU, 8 per SM — the book’s era had none.',
        'H100 SXM: 528 4th-gen cores, ~989 dense FP16 TFLOPS (1979 with sparsity).',
        'Before tensor cores, matrix multiply ran on the green cores — the classic tiled algorithm the MatMul page teaches.'],
    lat: '~16–32 clocks per MMA instruction — enormous work per issue slot',
    link: ['matmul.html', 'The full tiled-matmul walkthrough']
  },
  sfu: {
    n: 'Special Function Unit (SFU)', tag: 'Special', b: 'amber',
    r: 'The transcendental shortcut unit: sinf, cosf, rsqrtf, rcp, exp — computed by polynomial/table approximation at slightly reduced precision.',
    f: ['Book (Ch.1): “SFUs perform floating-point functions such as square root, as well as transcendental functions.”',
        '1/8th the FMA rate on the H100-class SM this site diagrams (4 lanes per 32-lane partition); a quarter of the ALU rate on the book’s G80/GT200 (2 SFUs per 8-core SM, Fig. 4.10). sin() in an inner loop is a silent killer.',
        'The fast intrinsics (__sinf) trade a few ULPs of accuracy for that speed — validate for your math.'],
    lat: '≈8 clocks per warp — throughput-limited, not latency-limited',
    link: ['execution.html', 'Arithmetic throughput budgets']
  },
  ldst: {
    n: 'LD/ST Units', tag: 'Data path', b: 'cyan',
    r: 'The SM’s memory interface: compute 32 effective addresses, coalesce them into as few 32-byte-sector transactions as possible, and fire requests at L1 → L2 → DRAM. On the way back, data is scattered per-lane into registers.',
    f: ['Coalescing happens here: 32 consecutive floats = 1–4 transactions; a 32-stride = 32 (Memory page).',
        'Address arithmetic can ride the INT32 pipe in parallel with FP math.',
        'Book (Ch.5–6): the entire coalescing chapter is about keeping this unit efficient.'],
    lat: '1 issue; then L1 ~30 cycles, L2 ~200–300 cycles, DRAM 400–800 (model uses 600)',
    link: ['memory.html', 'Coalescing in full']
  },
  smem: {
    n: 'Shared Memory / L1 Cache', tag: 'Memory', b: 'cyan',
    r: '228–256 KB of fast SRAM that is physically the same hardware as the L1 cache — the programmer chooses the carve-out. Threads in a block use it as a shared scratchpad: load a tile once from DRAM, then reuse it at ~30-cycle latency.',
    f: ['32 banks of 4 bytes each; a bank conflict serializes the access (classic silent slowdown).',
        'Book, tiled matmul: “Mds is in shared memory, which does not require coalescing” — the whole tiling trick in one sentence.',
        '~128 B/clock of bandwidth — dozens of times DRAM, right next to the cores.'],
    lat: '~30 cycles — ~16× faster than DRAM',
    link: ['memory.html', 'Tiling and shared memory']
  },
  icache: {
    n: 'L1 Instruction Cache', tag: 'Control', b: 'magenta',
    r: 'Caches the kernel’s machine code at SM level, feeding tiny per-partition L0 buffers (since Volta). Instruction fetch is almost never a bottleneck — because thousands of threads run the same code.',
    f: ['One code path amortized over millions of threads is the GPU’s favorite shape.',
        'Branch divergence multiplies fetch/issue work: both sides of an if/else must be fetched and issued.',
        'Warps from all resident blocks share it — a GEMM kernel’s entire hot loop is a few hundred bytes.'],
    lat: 'fetch is pipelined and effectively hidden',
    link: ['execution.html', 'Divergence and its cost']
  },
  constc: {
    n: 'Constant Cache', tag: 'Memory', b: 'cyan',
    r: 'A small read-only cache for __constant__ memory with one superpower and one trap: if all 32 lanes read the SAME address, it broadcasts in one access. If they read different addresses, it serializes — up to 32×.',
    f: ['64 KB of __constant__ space — perfect for filter coefficients and transform matrices.',
        'Book (Ch.5): the broadcast model is the performance contract — index it with constants, not per-thread data.',
        'Writable only by the host (cudaMemcpyToSymbol) — hence “constant.”'],
    lat: 'broadcast: like a register read; scattered: up to 32 serialized accesses',
    link: ['memory.html', 'Memory spaces compared']
  },
  nolink: {
    n: 'SM ↔ L2 Port (via NoC)', tag: 'Data path', b: 'cyan',
    r: 'Where this SM plugs into the die-wide interconnect. All of its L2 and DRAM traffic funnels through here — and every other SM has an identical port, which is why global memory behaves uniformly everywhere.',
    f: ['Aggregate SM→L2 bandwidth is sized to roughly match L2→DRAM bandwidth — balance is the design goal.',
        'Uncoalesced traffic shows up here first: queues back up while lanes wait.',
        'Go back to the die view and click the crossbar to see the other end of this wire.'],
    lat: 'tens of cycles each way — the price of uniformity',
    link: ['memory.html', 'From SM to DRAM']
  }
};

// Stable key order (array form for consumers that need ordering).
export const ENCYCLOPEDIA_KEYS = [
  'pcie', 'nvlink', 'copy', 'vidout', 'gpc', 'raster', 'sm', 'smzoom', 'xbar',
  'l2', 'memctrl', 'hbm', 'wsc', 'disp', 'regfile', 'fp32', 'int32', 'fp64',
  'tensor', 'sfu', 'ldst', 'smem', 'icache', 'constc', 'nolink'
];
