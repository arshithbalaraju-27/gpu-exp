// engine/data/tree-narrative.js
//
// The "why it was designed like this" narrative, keyed by ROLE (the manifest's
// roles, since all 48 SMs share one warp-scheduler story). SCHEMA (frozen — see
// docs/tree-experience-spec.md §11.5):
//
//   NARRATIVE[role] = {
//     what: string,                 // 1–2 sentences: WHAT it is
//     why: string[],                // 2–4 short paragraphs: the design decision + tradeoffs
//     tradeoffs?: string[],         // chips: 'area → throughput', ...
//     numbers: { label, value, era? }[],   // era-qualified real specs (never invented)
//     scenarios: string[],          // scenario ids from engine/tree/scenarios.js
//     links: [href, label][],       // chapter deep-links
//     sources: string[],            // Kirk&Hwu anchors / corrected site pages / public specs
//   }
//
// Written by stream S4 against the corrected engine/data modules +
// cudabook-fulltext.txt (Kirk & Hwu, Programming Massively Parallel Processors
// 1st ed.). "modern (post-book)" marks facts the 1st edition predates (tensor
// cores, NVLink, HBM, H100-era numbers). Every #anchor cited here was verified
// to exist in the target HTML page.

export const NARRATIVE = {
  'gpu-package': {
    what: 'The GPU package: interposer + silicon die + stacked memory, one part.',
    why: [
      'The decision at the heart of the package: put the memory ON the package, millimetres from the die, instead of on the circuit board. The book\'s GT200 got ~150 GB/s from GDDR chips soldered a few centimetres away on the PCB; H100 gets 3.35 TB/s from HBM stacks sitting on a silicon interposer beside the die. Same DRAM cells — the win is the wires between them.',
      'The rejected alternative is the one the book actually shipped: wide GDDR interfaces across a board. Board traces are long, lossy, and expensive per pin, so bandwidth-per-watt flatlines; the interposer is passive silicon, so thousands of short, wide traces are cheap. The trade: co-packaging raises assembly cost and fixes the memory capacity at purchase time — you cannot upgrade it.',
      'One package also means one thermal and electrical boundary to design and validate, which is why the whole machine — die, stacks, interposer — is specified as one part number.'
    ],
    tradeoffs: ['packaging cost → bandwidth-per-watt', 'fixed capacity → 3.35 TB/s', 'board traces → interposer traces'],
    numbers: [
      { label: 'device DRAM bandwidth, GT200', value: '~150 GB/s', era: 'GT200 (2008)' },
      { label: 'device DRAM bandwidth, G80', value: '86.4 GB/s', era: 'G80 (2006)' },
      { label: 'HBM3 bandwidth, H100 SXM', value: '3.35 TB/s', era: 'modern (post-book)' },
      { label: 'H100 vs book-era GT200 bandwidth', value: '~24×', era: 'modern (post-book)' }
    ],
    scenarios: ['hbm-l2-bw', 'host-launch'],
    links: [['hardware.html#die', 'the die tour'], ['hardware.html#evolution', 'chip evolution']],
    sources: [
      'Kirk&Hwu Ch.1 L855–863 (frame-buffer memory as very-high-bandwidth off-chip memory; G80 86.4 GB/s)',
      'Kirk&Hwu Ch.1 L731 (GT200 ~150 GB/s)',
      'site: hardware.html (HBM3 stacks on interposer — corrected data: no stack-count claim)',
      'modern (post-book): HBM co-packaging, 3.35 TB/s H100 figure'
    ]
  },
  'host-interface': {
    what: 'The host boundary: PCIe/NVLink, copy engines, command processor.',
    why: [
      'The CPU is terrible at bulk parallel math and excellent at orchestration, so the boundary is drawn as a work queue: the host submits kernels and copies and immediately goes back to its own life. The alternative — the host driving every operation synchronously — wastes the CPU on babysitting and is exactly what the book\'s async launch model avoids.',
      'Every byte crossing this boundary is a tax, which is why the design pushes work the other way: move data once, compute many times. The book is blunt about the ratio: 86.4 GB/s of device DRAM bandwidth versus 8 GB/s of PCIe in the G80 era (L861–867). That ~10× gap is the entire reason "keep the data on the GPU" is the first rule of CUDA performance.'
    ],
    tradeoffs: ['CPU orchestration → async queue', 'portability → PCIe tax', 'copies → recomputation'],
    numbers: [
      { label: 'host link, G80', value: '8 GB/s PCIe (4 up + 4 down)', era: 'G80 (2006)' },
      { label: 'device DRAM vs host link', value: '~10× (86.4 vs 8 GB/s)', era: "book's G80" },
      { label: 'NVLink 5, H100', value: '900 GB/s total ≈ 14× PCIe Gen5 x16', era: 'modern (post-book)' }
    ],
    scenarios: ['host-launch', 'copy-engine'],
    links: [['software.html#sequence', 'the H2D/D2H sequence'], ['execution.html#launch', 'what a launch does']],
    sources: [
      'Kirk&Hwu Ch.1 L861–867 (86.4 GB/s + 8 GB/s CPU link; 4 GB/s each way)',
      'site: software-content.js (async launch; pinned-memory caveat for overlap)',
      'modern (post-book): NVLink figures'
    ]
  },
  'pcie-bridge': {
    what: 'The PCIe link between host and GPU.',
    why: [
      'PCIe is the boring, universal, cheap answer to "how does a card talk to a motherboard", and boring-and-universal is the point: any GPU fits any host. The decision is to accept a narrow pipe (~8 GB/s in the book\'s era) rather than a proprietary fat one, and instead make the protocol async so latency hides behind queued work.',
      'The cost of that decision shows up in every transfer: PCIe bandwidth is an order of magnitude below device DRAM (L861–867), so kernels that re-fetch host data every launch are bus-bound, not compute-bound. The rejected alternative — keeping working sets host-side and streaming them — is precisely the trap the two-memory model (software page) exists to prevent.'
    ],
    tradeoffs: ['universality → bandwidth ceiling', 'async queues → explicit copies'],
    numbers: [
      { label: 'bandwidth, book-era PCIe', value: '~8 GB/s (4 GB/s each direction)', era: "book's G80" },
      { label: 'vs device DRAM, G80', value: '~10× slower (8 vs 86.4 GB/s)', era: "book's G80" }
    ],
    scenarios: ['host-launch', 'copy-engine'],
    links: [['software.html#sequence', 'copies across the bus'], ['memory.html', 'why the bus is the tax']],
    sources: [
      'Kirk&Hwu Ch.1 L861–867',
      'site: glossary-data.js (PCIe entry, corrected: ~86 vs ~8 GB/s on G80; ~150 vs 8, ~19×, on GT200)'
    ]
  },
  'nvlink-ports': {
    what: 'NVLink ports: GPU-native high-bandwidth interconnect.',
    why: [
      'When one GPU\'s DRAM is not enough, the inter-GPU link becomes the new memory wall — and PCIe is far too narrow for that job. NVLink is the decision to route GPU-to-GPU (and GPU-to-CPU) traffic over dedicated wires with coherent access, so a rack of GPUs can behave like one accelerator.',
      'The alternative was PCIe clustering with staged copies, and it capped scaling at the bus. NVLink trades motherboard standardization for bandwidth: H100 carries 900 GB/s across 18 links, about 14× its own PCIe Gen5 x16 link (64 GB/s per direction). The book predates NVLink entirely (pre-2016) — this is modern engineering answering the same bandwidth hunger the book identified in Ch.1.'
    ],
    tradeoffs: ['standardization → bandwidth', 'socket pins → coherence'],
    numbers: [
      { label: 'H100 NVLink aggregate', value: '900 GB/s (18 links)', era: 'modern (post-book)' },
      { label: 'vs own PCIe Gen5 x16', value: '~14× (64 GB/s per direction)', era: 'modern (post-book)' }
    ],
    scenarios: ['host-launch', 'hbm-l2-bw'],
    links: [['hardware.html#die', 'interconnect on the die tour'], ['memory.html', 'bandwidth vs latency']],
    sources: [
      'site: hardware.html (NVLink card, corrected 14× figure)',
      'modern (post-book): NVLink 5 / NVSwitch; the book is silent'
    ]
  },
  'copy-engine': {
    what: 'DMA engines that move data host↔device asynchronously.',
    why: [
      'Without a copy engine, every transfer steals SM cycles or stalls the whole device — the compute units would moonlight as memory movers. A dedicated DMA engine is the decision to pay a little die area so copies overlap computation: the SMs keep issuing while the engine walks the PCIe lanes.',
      'The rejected alternative (copy on the SMs) is what naive code accidentally does anyway, and it shows up as "GPU idle" in a profile while data moves. The subtle constraint the copy engine cannot fix: overlap only works with pinned (page-locked) host memory — pageable memory degrades to synchronous copies, a caveat the site\'s streams sidebar now carries.'
    ],
    tradeoffs: ['die area → copy/compute overlap', 'pinned memory → true async'],
    numbers: [
      { label: 'overlappable transfer', value: 'H2D + D2H concurrently with kernels', era: 'all eras' },
      { label: 'book-era transfer rate', value: '4 GB/s each direction', era: "book's G80" }
    ],
    scenarios: ['copy-engine', 'host-launch'],
    links: [['software.html#sequence', 'the five-beat sequence'], ['execution.html#launch', 'launch is async']],
    sources: [
      'Kirk&Hwu Ch.1 L863–864 (4 GB/s each way simultaneously)',
      'site: hardware.html copy-engine card; software-content.js streams sidebar (pinned-memory caveat)'
    ]
  },
  'command-processor': {
    what: 'The GigaThread engine: distributes blocks to SMs in hardware.',
    why: [
      'This block is the physical embodiment of transparent scalability. Blocks are declared independent, so the hardware is free to hand any block to any SM in any order — the same kernel binary runs untouched on 2 SMs or 132, and correctness never changes (book §4.3, L3085–3100). The alternative — a software scheduler assigning blocks to cores — would make every program aware of the machine, exactly what CUDA refuses to do.',
      'The price of that freedom is written into the programming model: blocks cannot synchronize with each other, so grid-wide ordering costs you a kernel boundary (or a cooperative launch on modern hardware). The command processor also enforces the resource budget as blocks arrive: a launch that asks for too many registers per thread simply gets fewer resident slots — and is rejected only if not even one block fits.',
      'Because assignment is dynamic and order-free, load balancing is free too: a slow block on one SM never blocks a fast block on another from starting as slots drain.'
    ],
    tradeoffs: ['programmer ignorance of topology → no inter-block sync', 'hardware scheduling → dynamic load balance'],
    numbers: [
      { label: 'blocks a GT200 SM can hold', value: 'up to 8 blocks / 1024 threads', era: 'GT200 (2008)' },
      { label: 'residency configurations', value: '4×256 or 8×128 threads per SM', era: 'GT200 (2008)' },
      { label: 'same binary spans', value: '2-SM laptop chip → 132-SM H100', era: 'modern (post-book)' }
    ],
    scenarios: ['host-launch', 'stall-backpressure'],
    links: [['execution.html#recap', 'transparent scalability card'], ['execution.html#scheduler', 'watch blocks land anywhere']],
    sources: [
      'Kirk&Hwu §4.3 L3085–3100 (transparent scalability)',
      'Kirk&Hwu §4.2 L3109–3128 (up to 8 blocks per SM; 1024 threads per SM on GT200)',
      'site: execution-content.js (zero-overhead flip side, corrected per book §6.3)',
      'modern (post-book): "GigaThread engine" name — NVIDIA marketing; the book describes the behavior'
    ]
  },
  'gpc': {
    what: 'General Processing Cluster: a repeatable tile of SMs + a raster engine.',
    why: [
      'A 132-SM chip cannot be one flat bag of schedulers and memories — wires that span the whole die get slow and hot. The GPC is the decision to cluster SMs around shared local fabric and a raster engine, then replicate that tile: physical locality for the traffic that matters (scheduling, raster work, L1/L2 access), repeatability for verification and yield.',
      'The alternative — a monolithic global interconnect to every SM — is exactly what the crossbar at the top level tries NOT to be. Clustering means most traffic stays inside a GPC; only global-memory traffic pays the trip to the L2 slices. The trade: a block lives on one SM inside one GPC, so cross-GPC traffic is always off the fast path.',
      'The raster engine in each GPC is the heritage tell: this structure was designed to rasterize triangles through the same SM fabric, and compute workloads inherited the topology.'
    ],
    tradeoffs: ['global wires → replicated local fabric', 'yield/verification → cross-GPC latency'],
    numbers: [
      { label: 'site diagram', value: '8 GPCs × (6 SMs + 1 raster engine)', era: 'H100-class (site diagram)' },
      { label: 'SMs in the book\'s GT200', value: '30 SMs (no GPC concept in the text)', era: 'GT200 (2008)' }
    ],
    scenarios: ['warp-issue', 'host-launch'],
    links: [['hardware.html#die', 'GPCs on the die'], ['hardware.html#evolution', 'how the fabric grew']],
    sources: [
      'site: hardware.html die tour + docs/tree-experience-spec.md §1.3 node catalog',
      'Kirk&Hwu Ch.4 L3109–3113 (SMs as the repeating unit; book predates the GPC name)',
      'modern (post-book): GPC taxonomy'
    ]
  },
  'raster-engine': {
    what: 'Turns triangles into pixels — the GPU\'s graphics heritage.',
    why: [
      'This is the load-bearing fossil in the design: before CUDA, this silicon turned vertices into fragments, and the fixed-function front end for that work never left. Keeping raster engines on the die means one chip serves both markets — the decision that made GPU compute economically possible at all.',
      'The tradeoff is dead area for pure-compute buyers, and NVIDIA\'s answer has been to keep the unit small relative to the SM arrays. For a CUDA programmer the raster engine is mostly a neighbor you never call — but its existence explains why the memory hierarchy, the warps, and the SIMT lanes look the way they do: they were built for pixels first.'
    ],
    tradeoffs: ['fixed-function area → dual-market chip', 'graphics speed → compute-programmer irrelevance'],
    numbers: [
      { label: 'per GPC (site diagram)', value: '1 raster engine per 6 SMs', era: 'H100-class (site diagram)' }
    ],
    scenarios: ['warp-issue'],
    links: [['hardware.html#die', 'find the raster engines'], ['hardware.html#evolution', 'graphics → compute']],
    sources: [
      'site: hardware.html die tour',
      'Kirk&Hwu Ch.2 (GPU graphics background; pre-CUDA history)',
      'modern (post-book): per-GPC raster placement'
    ]
  },
  'sm': {
    what: 'Streaming Multiprocessor: the latency-hiding machine at the heart of CUDA.',
    why: [
      'The single most important design decision on this whole die: the SM hides latency with occupancy, not with caches and speculation. A CPU spends its transistors on big caches, out-of-order windows, and branch predictors so one thread never waits; the SM spends them on arithmetic and a giant register file, then simply switches to another warp whenever one stalls (Ch.4 L3194–3206: "this is how CUDA processors efficiently execute long-latency operations"). The alternative — a CPU-style core — was rejected because for throughput workloads, a stalled thread is only fatal if it is the only thread.',
      'That is why the SM can afford 24 resident warps on G80 and 64 on an H100-class SM: dozens of independent contexts, all live in hardware simultaneously. The book\'s own worked example makes the arithmetic concrete: with 200-cycle memory latency and 4-cycle instructions, you need at least 14 resident warps to keep the lanes busy (Ch.6.4 L4685–4695). More warps = more chances someone\'s data has already arrived.',
      'The cost of this philosophy shows up everywhere else on the die: the register file is enormous by CPU standards (hundreds of KB per SM), there is no branch predictor worth the name — area goes to throughput — and performance becomes the programmer\'s problem as occupancy. When your kernel is slow on a GPU, it is usually because this machine ran out of warps to hide behind.'
    ],
    tradeoffs: ['caches/OoO → occupancy & ALUs', 'single-thread latency → aggregate throughput', 'hardware contexts → register-file area'],
    numbers: [
      { label: 'resident warps per SM', value: '24 (G80) → 32 (GT200) → 64 (H100-class)', era: 'era-split' },
      { label: 'warps needed to hide 200-cycle loads', value: '14 (200/(4×4))', era: "book's G80 math" },
      { label: 'threads per SM', value: '768 (G80) · 1024 (GT200) · 2048 (H100-class)', era: 'era-split' },
      { label: 'latency-hiding budget', value: 'one extra register/thread can cost ⅓ of residency', era: "book's G80" }
    ],
    scenarios: ['stall-backpressure', 'warp-issue', 'ldg-miss'],
    links: [['execution.html#scheduler', 'watch occupancy work'], ['hardware.html#sm-deep', 'inside an SM'], ['execution.html#recap', 'latency hiding, not caches']],
    sources: [
      'Kirk&Hwu Ch.4 L3194–3206 (many warps hide long-latency accesses; "latency hiding")',
      'Kirk&Hwu Ch.6.4 L4685–4695 (200-cycle latency → 14 warps; G80 4-cycle instructions)',
      'Kirk&Hwu Ch.6.4 L4620–4671 (register partitioning; 1 extra automatic variable → 1/3 fewer resident threads)',
      'site: execution.html recap + corrected execution-content.js',
      'modern (post-book): H100 64 warps/SM, 2048 threads/SM'
    ]
  },
  'warp-scheduler': {
    what: 'Picks one ready warp, issues one instruction per cycle to its 32 lanes.',
    why: [
      'The unit of scheduling is the warp because the unit of issue is one instruction to 32 lanes: in one scheduler decision, one instruction covers an entire lane row (Ch.4 L3142–3163 — "a warp consists of 32 threads of consecutive threadIdx values"). The alternative — scheduling individual threads — would need 32 separate decisions and 32 separate instruction streams per issue, and the book is blunt that warps are not even part of the CUDA specification: they exist purely because this is the cheapest way to fill a 32-lane datapath.',
      'On the book\'s G80 the choice was even starker: 8 SPs per SM, so one warp instruction took 4 clock cycles — one pass per SP pair (Ch.6.4 L4685). The site\'s simulator animates exactly that: one dispatch window per warp instruction, 4 cycles wide on GT200-class hardware, one cycle on Fermi-class and later SMs with a full 32-lane partition. Same idea, denser lanes.',
      'Zero-overhead switching falls out of this structure: a warp is just a row pointer into the register file, so "switching" is the scheduler pointing somewhere else — nothing saved, nothing flushed (Ch.4 L3213). The rejected alternative — a hardware thread with a saved context, like a CPU or an Itanium SMT — costs register ports and pipeline flushes the SM refuses to pay.'
    ],
    tradeoffs: ['per-thread scheduling → one issue per 32 lanes', 'context save → zero-overhead warp switch', 'branch prediction → more schedulers'],
    numbers: [
      { label: 'warp size', value: '32 consecutive threads', era: 'all eras' },
      { label: 'warp instruction time, G80', value: '4 clock cycles (8 SPs)', era: 'G80 (2006)' },
      { label: 'issue rate, Fermi+', value: '1 warp instruction per clock per scheduler', era: 'Fermi (2010)+' },
      { label: 'switch cost', value: '0 — zero-overhead thread scheduling', era: 'all eras' }
    ],
    scenarios: ['warp-issue', 'stall-backpressure'],
    links: [['execution.html#scheduler', 'the issue port, live'], ['execution.html#recap', 'SIMT recap card']],
    sources: [
      'Kirk&Hwu Ch.4 L3142–3163 (warp = unit of scheduling; 32 consecutive threads)',
      'Kirk&Hwu Ch.4 L3213 (zero-overhead thread scheduling)',
      'Kirk&Hwu Ch.6.4 L4685 (G80: each instruction takes 4 clock cycles)',
      'site: execution-content.js scheduler (4-cycle GT200 issue, corrected era-split)'
    ]
  },
  'dispatch-unit': {
    what: 'Drives the execution units for the scheduler\'s pick.',
    why: [
      'Deciding who runs and driving the datapath are different jobs, and splitting them lets the scheduler think one instruction ahead while dispatch steers operands to whichever unit is free — FP32 row, SFU, or LD/ST. The alternative (a fused scheduler-dispatch stage) is simpler but couples issue rate to the slowest operand-steering path.',
      'Book honesty note: the 1st edition\'s Fig. 4.10 (L3175–3185) draws only "instruction fetch/dispatch" feeding the SPs and SFUs — the finer fetch → decode → issue → dispatch pipeline this site teaches is a modern gloss, not book text. The takeaway the book does insist on: one instruction per warp flows through these stages per issue slot, and the dispatch stage exists so that memory ops and ALU ops never fight over one steering path.'
    ],
    tradeoffs: ['stage split → decoupled issue and execute', 'pipeline depth → per-stage simplicity'],
    numbers: [
      { label: 'book Fig. 4.10 stages', value: 'Instruction L1 → fetch/dispatch → 8 SP + 2 SFU', era: 'G80 (2006)' },
      { label: 'modern gloss stages', value: 'fetch → decode → issue → dispatch', era: 'modern (post-book gloss)' }
    ],
    scenarios: ['warp-issue'],
    links: [['execution.html#scheduler', 'watch instructions flow'], ['hardware.html#sm-deep', 'SM pipeline']],
    sources: [
      'Kirk&Hwu Fig. 4.10 ~L3175–3185 (fetch/dispatch, 8 SPs, 2 SFUs)',
      'site: glossary-data.js dispatch-unit entry (corrected: 4-stage pipeline marked as site gloss)'
    ]
  },
  'register-file-segment': {
    what: 'One processing block\'s slice of the SM\'s register file.',
    why: [
      'The huge register file is not a luxury — it IS the latency-hiding buffer. Each resident warp owns a permanent, pre-partitioned slice of it, so all 24–64 warp contexts stay live simultaneously and switching warps is just repointing the scheduler (Ch.4 L3213). The rejected alternative — a small register file with context save/restore to memory on every switch — would turn the zero-overhead switch into a DRAM round trip, which is exactly the cost the design refuses to pay.',
      'That is why capacity, not speed, is the constraint: registers answer in ~1 cycle whether there are 8K or 64K of them, but how many you have decides how many warps live on the SM. The book\'s arithmetic punishes greed immediately: one extra automatic variable per thread cut resident threads by a third in its G80 example (Ch.6.4 L4661–4671).',
      'Registers are statically partitioned the moment blocks are assigned — which is the flip side of transparency: a launch whose blocks ask for too many registers gets fewer resident blocks, and is rejected outright only if a single block cannot fit (book §6.3).'
    ],
    tradeoffs: ['context memory → always-live warps', 'per-thread registers → resident-block budget', '~1 cycle access → hundreds of KB of area'],
    numbers: [
      { label: 'register file per SM, G80', value: '8,192 registers (32 KB)', era: 'G80 (2006)' },
      { label: 'register file per SM, GT200', value: '16,384 registers (64 KB)', era: 'GT200 (2008)' },
      { label: 'register file per SM, H100', value: '65,536 registers (256 KB)', era: 'modern (post-book)' },
      { label: 'access latency', value: '~1 cycle — capacity is the constraint', era: 'all eras' }
    ],
    scenarios: ['stall-backpressure', 'warp-issue'],
    links: [['execution.html#recap', 'zero-overhead switching'], ['memory.html', 'registers and occupancy']],
    sources: [
      'Kirk&Hwu Ch.4 L3213 (zero-overhead thread scheduling)',
      'Kirk&Hwu Ch.5 L3898 (G80: 8K registers per SM, 32 KB)',
      'Kirk&Hwu Ch.6.4 L4620–4671 (dynamic partitioning; 8192 limit; 1/3 residency loss)',
      'Kirk&Hwu Table B.1 L9404 (Registers per SM 8192)',
      'site: memory-content.js (corrected 8192 G80 / 16384 GT200 era-split); modern H100 256 KB'
    ]
  },
  'register-banks': {
    what: 'The register file\'s banks: one word per bank per cycle.',
    why: [
      'A warp reads up to 32 registers per cycle — 32 lanes times their operands — and one monolithic SRAM cannot serve 32 addresses at once. Banking it is the only way to make "one instruction, 32 lanes" actually mean 32 values per cycle; the alternative (fewer, wider banks with arbitration) serializes operand fetch and throttles the exact throughput the warp was designed for.',
      'The compiler owns this layer — unlike shared memory, you cannot pad or rearrange register banks yourself — which is why register bank conflicts are a hardware-compiler problem, not a CUDA-kernel one. The instruction format is built so one warp instruction names 32 registers and the banks serve them together.'
    ],
    tradeoffs: ['monolithic SRAM → multi-bank throughput', 'compiler-managed → no programmer knob'],
    numbers: [
      { label: 'reads per warp issue', value: 'up to 32 register words per cycle', era: 'all eras' }
    ],
    scenarios: ['warp-issue'],
    links: [['hardware.html#sm-deep', 'inside the SM'], ['execution.html#scheduler', 'one issue, 32 lanes']],
    sources: [
      'Kirk&Hwu Ch.4 L3162 (warp = 32 threads, one instruction) — banking follows from the 32-lane issue',
      'site: hardware.html SM deep-dive (register file / partition structure)'
    ]
  },
  'shared-mem-l1': {
    what: 'The SM\'s programmer-managed scratchpad + L1 band.',
    why: [
      'The book\'s Ch.5 argument is the CGMA ratio: an arithmetic instruction per global-memory word is hopeless (21.6 GFLOPS max on G80\'s 86.4 GB/s), so data must be loaded once and reused many times — and reuse needs fast, on-chip, block-visible storage. Shared memory is the decision to give the PROGRAMMER that storage explicitly instead of hoping a cache guesses right (Ch.5 L3348–3371; tiling buys the 16× traffic cut that turns 21.6 into 345.6 GFLOPS).',
      'The rejected alternative is a transparent L1 cache like a CPU\'s. Caches are automatic but guess wrong for irregular GPU access; a scratchpad is deterministic, and every matmul on this site pays for exactly one load per tile phase. The cost: you write the tiling, and you must barrier between load and use — the #1 student bug is forgetting the second __syncthreads() and letting a fast warp overwrite the tile a slow warp is still reading.',
      'Modern SMs share the SRAM between scratchpad and L1 (Fermi+); the book\'s GT200 had a dedicated 16 KB shared memory and no L1 for global traffic at all. Either way, the deal is the same: you decide what lives on-chip, the hardware makes it ~30 cycles fast, and everything else pays DRAM.'
    ],
    tradeoffs: ['cache automation → deterministic scratchpad', 'programmer effort → 10×+ traffic cut', 'on-chip SRAM → occupancy (tile size budgets residency)'],
    numbers: [
      { label: 'shared memory per SM', value: '16 KB (G80/GT200) · 228 KB (H100)', era: 'era-split' },
      { label: 'on-chip hit latency', value: '~30 cycles (20–40 range)', era: 'all eras' },
      { label: 'CGMA ceiling, G80', value: '21.6 GFLOPS at 1:1 arithmetic intensity', era: 'G80 (2006)' },
      { label: 'tiled matmul, G80', value: '345.6 GFLOPS — 16× traffic cut', era: 'G80 (2006)' }
    ],
    scenarios: ['tiling-traffic', 'bank-conflict'],
    links: [['memory.html', 'the memory hierarchy'], ['matmul.html#kernel', 'tiling in real code'], ['execution.html#barrier', 'the barrier that protects tiles']],
    sources: [
      'Kirk&Hwu Ch.5 L3348–3371 (CGMA ratio; 21.6 of 367 GFLOPS)',
      'Kirk&Hwu Ch.5 L3879–3882 (16× traffic reduction → 345.6 GFLOPS)',
      'site: matmul-content.js (corrected ~30-cycle shared latency); memory-content.js'
    ]
  },
  'shared-mem-banks': {
    what: '32 banks: one warp reads one word per bank per cycle.',
    why: [
      'Shared memory has to serve a whole warp per cycle, and 32 words per cycle means 32 banks — one word per bank, addressed simultaneously (Fermi+; the book\'s G80/GT200 had 16 banks and counted conflicts per 16-thread half-warp, Table B.1). The alternative — fewer banks with wider words — halves or quarters the bandwidth exactly when a warp wants 32 floats at once.',
      'Bank conflicts are the tax when your access pattern maps two lanes onto one bank: the requests serialize into multiple cycles. The design decision that makes this a PROGRAMMER problem: the layout of your tile is visible to you, so you can fix it — the classic pad (tile[T][T+1]) breaks the stride-2 conflict pattern for one wasted word per row.',
      'Broadcast is the free lunch for the common case: when all 32 lanes read the SAME word, one bank serves everyone at once, no conflict. That is exactly how a tile element gets shared across a warp.'
    ],
    tradeoffs: ['32 banks → stride conflicts', 'padding → wasted shared words', 'conflict-free patterns → one word/bank/cycle'],
    numbers: [
      { label: 'banks, Fermi+', value: '32 banks × 4 B', era: 'Fermi (2010)+' },
      { label: 'banks, book-era', value: '16 banks; conflicts per half-warp', era: 'G80/GT200' },
      { label: 'conflict-free warp read', value: '32 words in 1 cycle', era: 'all eras' }
    ],
    scenarios: ['bank-conflict', 'coalesce-32'],
    links: [['memory.html', 'bank conflict simulator'], ['matmul.html#why', 'padding the tile']],
    sources: [
      'Kirk&Hwu Table B.1 L9405 (Shared memory per SM 16 K) + L9406 (Banks in shared memory 16)',
      'site: memory-content.js BANK_CONFLICT (corrected era note: 32 banks Fermi+, 16 book-era)',
      'modern (post-book): 32-bank organization, H100 included'
    ]
  },
  'instruction-cache': {
    what: 'Cache for the SM\'s instruction stream (shared by all warps).',
    why: [
      'Every warp on the SM runs the same kernel, so one instruction fetch stream feeds all of them — which makes the instruction fetch bandwidth tiny compared to the operand traffic, and perfect for caching. A small instruction L1 (the one structure the book\'s Fig. 4.10 actually labels, L3177) is the decision to fetch each kernel instruction once per SM rather than once per warp.',
      'The alternative — per-warp instruction memories — would multiply fetch bandwidth by 24–64× for zero benefit in SIMT, where warps are lockstep-interchangeable. The trade appears only in pathological kernels with huge, divergent code footprints that thrash the cache; for everything else instruction fetch is invisible, which is the point.'
    ],
    tradeoffs: ['per-warp fetch → shared I-cache', 'tiny area → hides instruction bandwidth'],
    numbers: [
      { label: 'book Fig. 4.10', value: 'Instruction L1 feeding fetch/dispatch', era: 'G80 (2006)' }
    ],
    scenarios: ['warp-issue', 'ldg-miss'],
    links: [['hardware.html#sm-deep', 'the SM front end'], ['execution.html#scheduler', 'instructions flowing']],
    sources: [
      'Kirk&Hwu Fig. 4.10 ~L3177–3185 (Instruction L1 label)',
      'site: hardware.html icache card'
    ]
  },
  'constant-cache': {
    what: 'Read-only cache for __constant__ memory with broadcast.',
    why: [
      'Some data — atom positions, filter coefficients, loop bounds — is read by every thread and never written. Constant memory exists because broadcasting one read to 32 lanes is nearly free: the book measures it as "almost as efficient as registers" when all threads in a warp hit the same address (Ch.8 L6176), and the footnote (L6197) admits the gap: a load instruction still issues.',
      'The rejected alternative is just reading the same values from global memory, where 32 identical reads are 32 reads. The design trade is the serialization trap: when threads of a warp read DIFFERENT constant addresses, the accesses serialize — so constant memory is for broadcast data, not for tables every thread wanders independently. Hard limit from the book: 64 KB per application (Table B.1 L9407).'
    ],
    tradeoffs: ['global reads → broadcast to 32 lanes', 'divergent addresses → serialization', '64 KB limit → staging bigger tables'],
    numbers: [
      { label: 'total constant memory', value: '65,536 B (64 KB)', era: "book's limit" },
      { label: 'constant cache working set per SM', value: '8,192 B (8 KB)', era: 'G80 (2006)' },
      { label: 'same-address warp read', value: '≈ register speed (load still issues)', era: 'all eras' }
    ],
    scenarios: ['ldg-miss'],
    links: [['memory.html', 'constant memory floor'], ['software.html#qualifiers', '__constant__ qualifier']],
    sources: [
      'Kirk&Hwu Ch.8 L6157–6176 ("almost as efficient as registers") + L6197 footnote',
      'Kirk&Hwu Ch.5 L3505–3510 (constant memory cached; 65,536-byte limit)',
      'site: memory-content.js LEVELS.constant (corrected: ≈ register speed, load still issues)'
    ]
  },
  'partition': {
    what: 'One processing block: own scheduler, dispatch, registers, units.',
    why: [
      'Inside the SM the design repeats again: partitions each with their own scheduler and slice of the register file, sharing the shared memory and L1. This is how a 32-lane partition gets one instruction per clock on Fermi+ while the G80\'s 8-SP block needed 4 clocks for the same warp — the SM scaled by replication, not by widening one datapath.',
      'The alternative — one wide scheduler for the whole SM — makes the issue and register-read paths physically long on a big die. Partitioning keeps each scheduler\'s fan-out small and local. The trade: partition-level resources are partitioned, so a warp lives on one partition\'s register slice, while shared memory and L1 remain SM-wide.'
    ],
    tradeoffs: ['one wide unit → replicated partitions', 'locality → cross-partition sharing only via shared mem'],
    numbers: [
      { label: 'site diagram', value: '4 partitions per SM', era: 'H100-class (site diagram)' },
      { label: 'G80 SM', value: '8 SPs total (one partition, 4-cycle issue)', era: 'G80 (2006)' }
    ],
    scenarios: ['warp-issue'],
    links: [['hardware.html#sm-deep', 'partition structure'], ['execution.html#scheduler', 'issue ports']],
    sources: [
      'Kirk&Hwu Fig. 4.10 ~L3177–3185 (8 SP + 2 SFU SM organization)',
      'Kirk&Hwu Ch.6.4 L4685 (4 clock cycles per instruction in G80)',
      'site: docs/tree-experience-spec.md §1.3 (4 partitions × fp32/int32/tensor/sfu/ldst/fp64)'
    ]
  },
  'fp32-row': {
    what: 'The partition\'s FP32 CUDA-core lane row.',
    why: [
      'These 32 lanes (one full warp\'s worth, on the site\'s H100-class diagram) are the point of the entire machine: single-precision multiply-add, one per lane per clock, for every lane of the warp. The decision is to make each lane minimal — an FMA pipe and nothing else — and buy more lanes instead of smarter ones. A CPU core with deep speculation and a big cache might dedicate its area to one brilliant thread; this row dedicates it to 32 dumb ones.',
      'That is also why there is no branch prediction here: a predictor, a reorder buffer, a big cache — every one of those transistors is a lane you did not buy. Divergence is handled by serializing masked paths (SIMT), not by guessing which path wins; the bet is that throughput code mostly agrees with itself.',
      'The cost of the minimal lane shows up as programmer-visible regularity: coalesced accesses, uniform branches, tile-shaped reuse. The hardware optimizes for the case where all 32 lanes do the same thing to 32 adjacent data items — and punishes the case where they do not.'
    ],
    tradeoffs: ['smarter core → more FMA lanes', 'branch prediction → nothing (area buys lanes)', 'per-lane flexibility → SIMT regularity tax'],
    numbers: [
      { label: 'lanes per partition (site diagram)', value: '32 FP32 lanes (128 per SM)', era: 'H100-class (site diagram)' },
      { label: 'G80 SP', value: '8 SPs per SM, 1 MAD + 1 MUL each', era: 'G80 (2006)' },
      { label: 'G80 chip peak', value: '>500 GFLOPS (128 SPs)', era: 'G80 (2006)' }
    ],
    scenarios: ['warp-issue', 'tiling-traffic'],
    links: [['hardware.html#sm-deep', 'CUDA cores'], ['execution.html#divergence', 'what divergence costs']],
    sources: [
      'Kirk&Hwu Ch.1 L870–876 (128 SPs, MAD + MUL units, >500 GFLOPS)',
      'site: hardware.html fp32 card; docs/tree-experience-spec.md §1.3',
      'modern (post-book): 32-lane partition layout; "no branch prediction" is design inference the book never states'
    ]
  },
  'warp': {
    what: '32 lanes, one instruction, one clock — SIMT\'s unit of work.',
    why: [
      '32 is not a round number picked for marketing — it is one instruction covering one lane row per scheduler decision (Ch.4 L3142–3163: "a warp consists of 32 threads of consecutive threadIdx values"). The alternative the model rejected is SIMD-with-visible-vectors (you write vector code); SIMT hides the vector so you write scalar per-thread code and hardware folds it into warp-wide issues. Threads 0–31 are warp 0 because CONSECUTIVE threadIdx values sharing one instruction is what makes memory access patterns regular enough to coalesce.',
      'The warp is also why divergence is a throughput tax rather than a correctness problem: one instruction stream means the warp walks both branches of an if/else serially, lanes masked off on each pass (execution page). One warp cannot do two things at once — that is the price of one PC per warp.',
      'And the warp is the atom the scheduler manages: latency hiding, occupancy, coalescing, bank conflicts — every performance question is a question about warps. You never declare one; the hardware cuts your block into warps the instant it lands on an SM (Ch.4.5: "warps are not part of the CUDA specification… the warp is the unit of thread scheduling in SMs", L3142–3145).'
    ],
    tradeoffs: ['scalar source → vector hardware', 'one PC per warp → divergence serialization', 'consecutive threads → coalescing regularity'],
    numbers: [
      { label: 'warp size', value: '32 consecutive threads', era: 'all eras' },
      { label: 'G80 max resident warps', value: '24 per SM (768 threads)', era: 'G80 (2006)' },
      { label: 'GT200 max resident warps', value: '32 per SM (1024 threads)', era: 'GT200 (2008)' },
      { label: 'H100-class max resident warps', value: '64 per SM (2048 threads)', era: 'modern (post-book)' }
    ],
    scenarios: ['warp-issue', 'divergence', 'coalesce-32'],
    links: [['execution.html#divergence', 'one warp, two camps'], ['execution.html#recap', 'SIMT recap'], ['software.html#spmd', 'SPMD ≠ SIMD']],
    sources: [
      'Kirk&Hwu Ch.4 L3142–3163 (warp definition; 32 consecutive threads)',
      'Kirk&Hwu Ch.4 L4063–4076 (G80/GT200 warp implementation; padding to 32)',
      'Kirk&Hwu Table B.1 L9401–9413 (warp 32; 24 max warps G80)',
      'site: execution-content.js ENTITY_TABLE (Warp row)'
    ]
  },
  'int32-row': {
    what: 'The partition\'s INT32 unit row.',
    why: [
      'Address arithmetic is half of what a GPU does — every A[row*N+col] is an integer computation feeding a load. Giving integer work its own row means index math never queues behind the FP32 FMAs for issue slots; the alternative (integer ops on the FP32 pipes) would slow down exactly the addressing that feeds the memory system.',
      'On book-era hardware integer work shared the SP; the dedicated INT32 row is a modern split. Either way the design principle is the same: the units a warp actually mixes in one instruction stream get dedicated silicon so one instruction class never starves the other.'
    ],
    tradeoffs: ['shared SP → dedicated INT32', 'die area → address throughput'],
    numbers: [
      { label: 'site diagram', value: '1 INT32 row per partition', era: 'H100-class (site diagram)' }
    ],
    scenarios: ['warp-issue'],
    links: [['hardware.html#sm-deep', 'the unit rows'], ['matmul.html#setup', 'index math in action']],
    sources: [
      'site: hardware.html int32 card; docs/tree-experience-spec.md §1.3',
      'modern (post-book): dedicated INT32 datapath; book-era SPs were FP-only-MAD'
    ]
  },
  'tensor-core': {
    what: 'Matrix-in, matrix-out engine: D = A×B + C on small tiles.',
    why: [
      'The design decision is a response to arithmetic intensity: matmul is the kernel with the highest reuse known to computing, and by 2017 general ALUs could no longer justify the die area feeding them operands one FMA at a time. A tensor core swallows a whole small tile — 4×4×4-class matrices per instruction — and does the N³ FMAs on dedicated, hardwired multiplier arrays (modern, post-book; the 1st edition predates them entirely).',
      'The rejected alternative is the one the book spent Ch.5 teaching: tiled matmul on FP32 CUDA cores with shared memory. That software tiling is exactly the dataflow the tensor core freezes into silicon — same reuse, bigger tiles, fused into one instruction. General ALUs still win for anything that is not dense matrix math, which is why the tensor core is an EXTRA row of units, not a replacement.',
      'The trade: your data must arrive in the core\'s small tile shape and numeric format (mixed precision is the norm), so the programmer\'s job moves up a level — get tiles into shared memory in the right layout, then feed the array. That is the matmul page\'s phase player with a different engine bolted under it.'
    ],
    tradeoffs: ['general FMA flexibility → tile-shaped throughput', 'FP32 simplicity → format/layout constraints', 'extra silicon → 10×+ matmul roofline'],
    numbers: [
      { label: 'unit', value: 'matrix-multiply-accumulate on small tiles', era: 'modern (post-book)' },
      { label: 'first shipped', value: 'Volta (2017)', era: 'modern (post-book)' },
      { label: 'software equivalent', value: 'tiled matmul, 10× traffic cut (book Ch.5)', era: 'G80 (2006)' }
    ],
    scenarios: ['tiling-traffic', 'hbm-l2-bw'],
    links: [['matmul.html#kernel', 'the kernel tensor cores replace'], ['hardware.html#evolution', 'Volta\'s new thing'], ['hardware.html#sm-deep', 'tensor rows in the SM']],
    sources: [
      'site: hardware.html tensor card; evolution.js (VOLTA_TENSOR_TOOLTIP)',
      'Kirk&Hwu Ch.5 L3879–3882 (tiling math the hardware froze in)',
      'modern (post-book): tensor cores — book is silent'
    ]
  },
  'sfu': {
    what: 'Special-function units: transcendentals at a fraction of FMA rate.',
    why: [
      'sin, cos, rsqrt, exp — the functions that need table lookup or polynomial approximation — would stall a general FMA pipe for dozens of cycles. The decision: give them a slow-but-specialized lane of their own so they never block the FMAs, at deliberately reduced rate and precision. The alternative (microcode on the main ALU) turns every transcendental into a throughput cliff for the whole warp.',
      'The rate is era-split and worth memorizing: 1/4 of the ALU rate on the book\'s G80/GT200 (2 SFUs per 8-core SM — the book\'s own Fig. 4.10, L3182) and 1/8 on the H100-class SM this site diagrams (4 SFU lanes per a 32-lane partition). Either way the lesson is the same: sin() in an inner loop is a silent throughput killer — the book\'s MRI case study literally wins by swapping sin/cos for SFU __sin/__cos (Ch.8).',
      'The trade is accuracy: the fast intrinsics (__sinf, __cosf) trade a few ULPs for rate. For rendering that is invisible; for scientific sums it needs checking — which is why the site keeps both numbers, era-tagged, instead of one confident wrong rate.'
    ],
    tradeoffs: ['general-ALU microcode → specialized slow lanes', 'full precision → few ULPs for rate', 'area → FMAs stay fed'],
    numbers: [
      { label: 'SFU:ALU rate, G80/GT200', value: '1/4 (2 SFUs per 8 SPs)', era: 'G80/GT200' },
      { label: 'SFU:ALU rate, H100-class', value: '1/8 (4 lanes per 32-lane partition)', era: 'modern (post-book)' },
      { label: 'warp through SFU, H100-class', value: '≈8 clocks per warp', era: 'modern (post-book)' }
    ],
    scenarios: ['warp-issue'],
    links: [['hardware.html#sm-deep', 'the SFU row'], ['hardware.html#evolution', 'era changes']],
    sources: [
      'Kirk&Hwu Ch.1 L875–876 (SFUs perform sqrt and transcendentals)',
      'Kirk&Hwu Fig. 4.10 L3182 (2 SFUs alongside 8 SPs)',
      'Kirk&Hwu Ch.8 L6314–6318 (SFU instructions; __sin/__cos in the MRI case study)',
      'site: encyclopedia.js sfu + blueprint.js (corrected era-split rates)'
    ]
  },
  'ld-st': {
    what: 'Load/store units: decouple memory ops from compute.',
    why: [
      'Memory is hundreds of cycles away; if loads occupied the ALU pipes, the FMAs would starve. Dedicated LD/ST units let a warp fire its load and move on — the unit holds the request, coalesces the 32 lane addresses, and the warp goes to do other work until data lands. The alternative (loads on the main pipeline) is exactly the design that makes a GPU look like a slow CPU.',
      'This is also where coalescing is decided: the unit inspects the warp\'s addresses and merges them into as few 128-byte transactions as it can (Ch.6 L4363–4384, "the hardware combines, or coalesces, all of these accesses"). Scattered addresses multiply transactions — the traffic bill the memory page models at 30 vs ~19,500 cycles for the same 32 floats.',
      'The trade is that the merge is only as good as your index math: thread i reading word base+i is beautiful; thread i reading word i*WIDTH is 32 transactions wearing a trench coat.'
    ],
    tradeoffs: ['ALU occupancy → memory pipelining', 'coalescing hardware → your index discipline'],
    numbers: [
      { label: 'DRAM transaction', value: '128-byte line (4×32 B sectors)', era: 'all eras' },
      { label: 'coalesced warp load', value: '1 transaction; scattered: up to 32', era: 'all eras' },
      { label: 'best vs worst, 32 floats', value: '30 vs ~19,500 cycles', era: 'site model (DRAM ~600 cy)' }
    ],
    scenarios: ['coalesce-32', 'ldg-miss'],
    links: [['memory.html', 'coalescing simulator'], ['execution.html#scheduler', 'watch a load stall a warp']],
    sources: [
      'Kirk&Hwu Ch.6 L4363–4384 (hardware coalesces accesses)',
      'site: memory-content.js journey model (corrected ~19,500 cycles)'
    ]
  },
  'fp64': {
    what: 'Double-precision units (Fermi+; absent book-era).',
    why: [
      'Scientific computing needed real FP64, and by Fermi NVIDIA chose to spend serious die area on full-rate double precision — the book\'s 1st edition sits exactly at the transition (Ch.1 L811–812: double precision "was not suitable for GPU execution; however, this has changed with recent GPUs"). The book\'s GT200 shipped a token FP64 unit; modern chips dedicate a row per partition.',
      'The design decision is a ratio: FP64 units are physically larger (more mantissa, more pipeline), so they get fewer lanes per area than FP32 — FP64 throughput is a fraction of FP32 on every architecture. The alternative (full-rate parity) would mean half the FP32 lanes on the same die; NVIDIA\'s consistent bet is that the throughput market is bigger.',
      'For CUDA programmers nothing changes in the model — same warps, same memory — only the arithmetic rate, which is why the numbers chips keep both eras honest instead of quoting one peak.'
    ],
    tradeoffs: ['FP32 lanes → FP64 precision', 'die area → science market'],
    numbers: [
      { label: 'book-era GT200', value: 'tiny first FP64 (book Ch.1 calls it "recent GPUs")', era: 'GT200 (2008)' },
      { label: 'modern ratio', value: 'FP64 a fraction of FP32 rate', era: 'modern (post-book)' }
    ],
    scenarios: ['warp-issue'],
    links: [['hardware.html#evolution', 'precision over the eras'], ['hardware.html#sm-deep', 'the FP64 row']],
    sources: [
      'Kirk&Hwu Ch.1 L811–812 + L1806 (arrival of double precision)',
      'site: evolution.js (GT200 "first (tiny) FP64")',
      'modern (post-book): full FP64 rows, H100-class ratios'
    ]
  },
  'crossbar-noc': {
    what: 'The full crossbar: any SM to any L2 slice.',
    why: [
      'A warp on SM 47 can touch any address, including one living in the L2 slice on the far side of the die — so the interconnect must give every SM a path to every L2 slice and memory controller. The decision is a full crossbar (any-to-any), because the alternative — routing through shared rings or trees — serializes exactly the traffic that a 48-SM machine generates at once.',
      'The cost of any-to-any is quadratic wiring: a crossbar\'s area and power grow with (ports)², which is why the design keeps the port count finite (48 SM ports, 6 L2 endpoints on the site diagram) and why the GPC clusters traffic locally before it ever reaches this fabric. That combination — local fabric for the common case, crossbar for the necessary case — is the actual topology decision.',
      'For the programmer this structure is invisible except in one number: every uncoalesced, uncached access pays the trip across this fabric to L2 and then to DRAM. The crossbar is why "any thread can read any word" is TRUE — and why that truth is expensive when abused.'
    ],
    tradeoffs: ['rings/trees → any-to-any crossbar', 'wiring area → full connectivity', 'local GPC fabric → finite global ports'],
    numbers: [
      { label: 'site diagram', value: '48 SM request ports → 6 L2 endpoints', era: 'H100-class (site diagram)' },
      { label: 'growth', value: 'area ~ ports² — the reason ports are finite', era: 'design invariant' }
    ],
    scenarios: ['hbm-l2-bw', 'ldg-miss'],
    links: [['hardware.html#die', 'the fabric on the die'], ['memory.html', 'what an L2 miss costs']],
    sources: [
      'site: hardware.html crossbar card; docs/tree-experience-spec.md §1.3',
      'modern (post-book): die-wide crossbar topology; book discusses bandwidth, not the NoC name'
    ]
  },
  'noc-sm-ports': {
    what: 'The 48 SM request ports into the NoC.',
    why: [
      'Each SM needs a guaranteed injection point into the fabric — a port with its own virtual channels and queues — so one hungry SM cannot monopolize the crossbar. The alternative (a shared bus per cluster) is cheaper but turns the fabric into the bottleneck exactly when all SMs miss L2 together.',
      'Port count is a sizing decision, not a protocol one: 48 ports matches the 48 SMs of the site\'s H100-class diagram, and every added port multiplies crossbar cost. When traffic exceeds what the ports can inject, the backpressure surfaces as your warps stalling at the LD/ST unit — the stall-backpressure scenario.'
    ],
    tradeoffs: ['shared bus → per-SM ports', 'port count → crossbar area'],
    numbers: [
      { label: 'site diagram', value: 'one request port per SM (48 total)', era: 'H100-class (site diagram)' }
    ],
    scenarios: ['hbm-l2-bw', 'stall-backpressure'],
    links: [['hardware.html#die', 'SM ports on the fabric'], ['execution.html#scheduler', 'what backpressure looks like']],
    sources: ['site: hardware.html die tour; docs/tree-experience-spec.md §1.3', 'modern (post-book)']
  },
  'noc-l2-ports': {
    what: 'The 6 L2 endpoints of the NoC.',
    why: [
      'The L2 is sliced — 6 slices on the site diagram — and each slice needs its own endpoint so that 48 requesters do not queue on one door. Slicing the cache is the same locality decision as the GPC: addresses hash or map onto slices, so different data streams use different endpoints and the fabric stays balanced.',
      'The alternative (one monolithic L2 port) concentrates every miss on one queue. The trade of slicing: cross-slice traffic (one slice serving an address another holds) costs an extra fabric hop, which is why the mapping from address to slice is part of the memory-model contract performance programmers learn to respect.'
    ],
    tradeoffs: ['one cache port → 6 slice endpoints', 'slice count → cross-slice hops'],
    numbers: [
      { label: 'site diagram', value: '6 L2 slices / 6 endpoints', era: 'H100-class (site diagram)' }
    ],
    scenarios: ['hbm-l2-bw'],
    links: [['hardware.html#die', 'L2 slices'], ['memory.html', 'the L2 floor']],
    sources: ['site: hardware.html l2 card; docs/tree-experience-spec.md §1.3', 'modern (post-book)']
  },
  'l2-slice': {
    what: 'One slice of the shared L2 cache.',
    why: [
      'L2 is the last on-chip stop before DRAM and the place the whole SM array shares data implicitly — the hardware answer to the CGMA problem when you cannot use shared memory (irregular access, cross-block data). The decision to cache at all here (the book\'s GT200 had NO L2; this arrives with Fermi) is a concession that not all reuse is tile-shaped enough for a scratchpad.',
      'A slice is sized so its latency stays ~200 cycles — one order below DRAM, one above shared memory — and so a miss costs ~600 cycles of patience you must have warps to hide. The alternative to caching (pure scratchpad-or-DRAM) punishes irregular kernels; the alternative to slicing (one giant L2) is physically slow on a big die.',
      'The trade: L2 hits still cost ~10× shared memory, and coherence-ish sharing through L2 is the slow road compared to __shared__. L2 is the safety net, not the performance plan.'
    ],
    tradeoffs: ['no cache (GT200) → Fermi+ L2', 'one big L2 → slices', 'hits ~200 cy → shared ~30 cy'],
    numbers: [
      { label: 'L2 hit latency', value: '~200–250 cycles', era: 'site model / Fermi+' },
      { label: 'DRAM round trip', value: '~500–600 cycles', era: 'site model' },
      { label: 'GT200', value: 'no L2 cache at all', era: 'GT200 (2008)' }
    ],
    scenarios: ['ldg-miss', 'hbm-l2-bw'],
    links: [['memory.html', 'the whole ladder'], ['matmul.html#why', 'why tiling beats relying on L2']],
    sources: [
      'site: memory-content.js LEVELS.l2 (latency model); hardware.html l2 card',
      'Kirk&Hwu Ch.5 L3326 (global memory "long access latencies (hundreds of clock cycles)")',
      'modern (post-book): L2 arrives Fermi (2010), after the 1st edition'
    ]
  },
  'cache-line': {
    what: '128 B line = 4×32 B sectors — DRAM granularity vs coalescing.',
    why: [
      'DRAM serves bursts, not words — the book opens its DRAM discussion with exactly this (Ch.5–6: memory serves bursts to keep the queues full). So the cache line is 128 bytes, split into four 32-byte sectors that the hardware can fetch and evict independently. The alternative (word-granular fetching) would make the DRAM row-buffer economics impossible.',
      'The coalescing rule follows from the granularity: one strided lane asking for 4 bytes uses 4 bytes of a 32-byte sector — 7/8 of the sector (or 31/32 of the full line) is hauled out of DRAM and thrown away. Multiply by 32 lanes and you have the 128-bytes-per-4-wanted disaster the traffic calculator prices.',
      'Sectors are the compromise between granularity and burst efficiency: finer than a 128-byte line (so partly-used lines do not all cost full fetches), coarser than a word (so DRAM stays happy). Every coalescing rule on the memory page is downstream of this one hardware fact.'
    ],
    tradeoffs: ['word fetch → 128 B bursts', 'full lines → 32 B sectors', 'granularity → the coalescing tax'],
    numbers: [
      { label: 'line / sector', value: '128 B line = 4 × 32 B sectors', era: 'modern (post-book granularity)' },
      { label: 'strided lane waste', value: '7/8 of a 32-byte sector per access', era: 'all eras' },
      { label: 'scattered warp cost', value: 'up to 32 transactions for 32 words', era: 'all eras' }
    ],
    scenarios: ['coalesce-32', 'ldg-miss'],
    links: [['memory.html', 'coalescing + traffic calculator']],
    sources: [
      'Kirk&Hwu Ch.5–6 (DRAM burst behavior; coalescing, L4363–4384)',
      'site: hardware.html memctrl card (corrected: 7/8 of a 32-byte sector; 31/32 of the 128-byte line)',
      'modern (post-book): 32-byte sector accounting (book-era G80 description was word/segment based)'
    ]
  },
  'memory-controller': {
    what: 'PHY + scheduler for one HBM stack\'s traffic.',
    why: [
      'One controller per stack keeps the electrical problem local: a 1024-bit-wide interface cannot run across the die to a central memory brain, so scheduling lives next to the pins. The alternative — one global memory scheduler — is the CPU-chipset design and it dies at GPU bandwidths.',
      'The scheduler\'s real job is reordering: DRAM serves row-buffer hits cheaply and row conflicts expensively, so the controller resequences the queue of warp requests to keep the row buffers busy. Under load this adds the ~50–100 cycles of queueing the hardware page quotes — the difference between a round trip and a wait-for-your-turn.',
      'The decision also explains why bandwidth aggregates: 5 controllers on the site diagram feed 5 HBM3 stacks in parallel (three on one edge, two on the other), summing to 3.35 TB/s. Parallelism at every level — warps, lanes, banks, channels — is the one idea this machine repeats.'
    ],
    tradeoffs: ['central scheduler → per-stack PHY+sched', 'fairness → row-buffer efficiency', 'queueing delay → sustained bandwidth'],
    numbers: [
      { label: 'interface width', value: '1024-bit per stack (site diagram)', era: 'modern (post-book)' },
      { label: 'queueing under load', value: '~50–100 cycles', era: 'site model' },
      { label: 'controllers (site diagram)', value: '5, one per HBM3 stack', era: 'H100-class (site diagram)' }
    ],
    scenarios: ['coalesce-32', 'hbm-l2-bw'],
    links: [['memory.html', 'the DRAM floor'], ['hardware.html#die', 'controllers on the die']],
    sources: [
      'site: hardware.html memctrl card (corrected sector-waste wording)',
      'Kirk&Hwu Ch.5–6 (DRAM burst organization)',
      'modern (post-book): HBM controller organization'
    ]
  },
  'dram-channel': {
    what: 'A 1024-bit wide HBM channel.',
    why: [
      'The channel is the bandwidth unit: wide and short, because long wide buses eat power and short ones do not. 1024 bits per stack is the modern expression of the book\'s own motto — "for massively parallel applications, the higher bandwidth makes up for the longer latency" (Ch.1 L859–860) — the same bet the GT200 made at 512-bit GDDR widths.',
      'Wide channels also serve bursts best: a coalesced warp read is 128 contiguous bytes that one burst can deliver, so the channel width is matched to line-sized traffic, not word traffic. The alternative (narrow fast channels) raises per-word latency and breaks the burst economics coalescing is built on.'
    ],
    tradeoffs: ['narrow+fast → wide+short', 'pins/power → aggregate bandwidth'],
    numbers: [
      { label: 'channel width', value: '1024-bit per stack', era: 'modern (post-book)' },
      { label: 'GT200 GDDR bandwidth', value: '~150 GB/s aggregate', era: 'GT200 (2008)' },
      { label: 'H100 aggregate', value: '3.35 TB/s', era: 'modern (post-book)' }
    ],
    scenarios: ['hbm-l2-bw', 'coalesce-32'],
    links: [['memory.html', 'bandwidth vs latency'], ['hardware.html#die', 'the channels']],
    sources: [
      'Kirk&Hwu Ch.1 L855–863 (higher bandwidth makes up for longer latency)',
      'Kirk&Hwu Ch.1 L731 (GT200 ~150 GB/s)',
      'modern (post-book): 1024-bit HBM channels'
    ]
  },
  'hbm-stack': {
    what: 'One HBM stack on the interposer beside the die.',
    why: [
      'The stack exists because bandwidth-per-watt wants short, wide wires: vertical DRAM dies joined by through-silicon vias, sitting millimetres from the GPU on a silicon interposer. The rejected alternative is the book\'s own GT200 layout — DRAM packages on a circuit board, ~150 GB/s and rising losses with every millimetre. HBM turns the distance problem into a packaging problem, and packaging scales better than board wires.',
      'Height is the trick: instead of spreading DRAM out sideways (board area), the dies stack upward and speak through TSVs — thousands of tiny vertical wires with tiny capacitance. The result on H100: 3.35 TB/s aggregate, ~24× the book\'s chip, from five stacks flanking the die — three along one long edge, two along the other — so the memory sits as close to the silicon as packaging allows.',
      'The trade: capacity is fixed at assembly (you buy 80 GB and keep 80 GB), heat from the stacks joins the die thermal budget, and the interposer is a costly extra part. For a machine whose entire reason to exist is feeding thousands of lanes, that is the correct trade — the memory page\'s pyramid exists because the trip to DRAM is the only trip that matters.'
    ],
    tradeoffs: ['board DRAM → on-interposer stacks', 'capacity upgradability → bandwidth-per-watt', 'assembly cost → 24× bandwidth'],
    numbers: [
      { label: 'H100 SXM HBM3', value: '80 GB at 3.35 TB/s aggregate', era: 'modern (post-book)' },
      { label: 'vs book-era GT200', value: '~24× bandwidth', era: 'modern vs GT200' },
      { label: 'stack count', value: '5 stacks (5120-bit total) on H100 SXM', era: 'modern (post-book)' }
    ],
    scenarios: ['hbm-l2-bw', 'tiling-traffic'],
    links: [['hardware.html#die', 'the stacks around the die'], ['memory.html', 'why DRAM latency rules']],
    sources: [
      'site: hardware.html hbm card (corrected: stack-count claim dropped)',
      'Kirk&Hwu Ch.1 L859–860 (bandwidth vs latency motto)',
      'modern (post-book): HBM stacks on interposer — the book predates HBM'
    ]
  },
  'hbm-dram-dies': {
    what: 'Stacked DRAM dies joined by TSVs.',
    why: [
      'DRAM wants area; packages want to be small; the resolution is vertical. Stacking 8–16 DRAM dies and connecting them with through-silicon vias multiplies capacity without multiplying board footprint, and the TSV wires are short enough that the wide interface stays cheap in power.',
      'The alternative — many side-by-side DRAM packages — is what the book\'s era did, and it caps bandwidth at board-trace economics. The trade of the stack: heat has to escape through the same vertical path, and a failed die can take the stack with it, so testing happens before stacking. Only the bottom logic die talks to the GPU; the rest are pure memory planes.'
    ],
    tradeoffs: ['side-by-side packages → vertical stack', 'area → thermal path', 'wire length → TSV density'],
    numbers: [
      { label: 'structure', value: 'DRAM dies + logic die, TSV-connected', era: 'modern (post-book)' }
    ],
    scenarios: ['hbm-l2-bw'],
    links: [['hardware.html#die', 'inside the stacks']],
    sources: ['site: hardware.html hbm card; modern (post-book): HBM stack construction']
  },
  'hbm-interface': {
    what: 'The wide, short bus between die edge and stack.',
    why: [
      'This interface is the whole point of the package: thousands of microbumps across millimetres of interposer, versus hundreds of pins across centimetres of board. Width beats length — signal integrity and power both collapse gracefully with distance, so the design buys bandwidth by making the bus fat and the trip short.',
      'The alternative (a narrow, fast, longer interface) is what PCIe and older GDDR do, and it is why the host link is ~14× narrower than what HBM gives the SMs. The trade is assembly: the interposer plus microbump alignment is precision manufacturing, and every bit of width is a bit of yield risk — but bandwidth-per-watt, the metric the beast actually consumes, wins decisively.'
    ],
    tradeoffs: ['long pins → short wide interposer bus', 'assembly precision → bandwidth-per-watt'],
    numbers: [
      { label: 'bus character', value: '1024-bit-class, millimetre reach', era: 'modern (post-book)' },
      { label: 'vs host link', value: 'device memory ~14× PCIe-class width', era: 'modern (post-book)' }
    ],
    scenarios: ['hbm-l2-bw', 'coalesce-32'],
    links: [['hardware.html#die', 'the interposer bus'], ['memory.html', 'the bandwidth floor']],
    sources: ['site: hardware.html hbm-interface card; modern (post-book): interposer wiring']
  }
};

/** Resolve the narrative for a node id (via the manifest's role). */
export function nodeNarrative(node, manifest) {
  if (!node) return null;
  const role = typeof node === 'string' ? roleForId(node, manifest) : node.role;
  return NARRATIVE[role] || null;
}

function roleForId(id, manifest) {
  if (!manifest || typeof manifest.nodeById !== 'function') return null;
  const n = manifest.nodeById(id);
  return n ? n.role : null;
}
