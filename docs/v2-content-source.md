# v2 Content Source — distilled from the book

**Source of truth:** *Programming Massively Parallel Processors: A Hands-on Approach*,
David B. Kirk & Wen-mei W. Hwu — 1st edition (© 2010, Morgan Kaufmann/Elsevier,
ISBN 978-0-12-381472-2). The owner's copy of the full text is extracted, uncommitted, at
`cudabook-fulltext.txt` (gitignored — copyrighted, never committed). Everything below was
distilled from that text and from the owner's chapter notes. Facts in §1–§10 are the
approved content basis for every act page. Do not contradict them.

Hardware numbers reflect the book's era (early architectures: 512-thread blocks, 8,192
registers/SM examples) — present them as the book's teaching examples, not as modern specs.

## The book's chapters, and where this site uses them

The book has twelve chapters. Line references below point into `cudabook-fulltext.txt`
(the Contents pages); they are the evidence that the mapping is real, not aspirational.

| Ch. | Title (as printed) | Fulltext lines | Used by this site |
|-----|--------------------|----------------|-------------------|
| 1 | Introduction | 133–139 | Act 01 (§1.1 GPUs as parallel computers, §1.2 architecture of a modern GPU); the home-page premise |
| 2 | History of GPU Computing | 140–149 | Act 01 (GPGPU → CUDA/Tesla) |
| 3 | Introduction to CUDA | 150–160 | Act 02 (§3.1–3.5: data parallelism, program structure, the matmul example, device memories, kernel functions and threading) |
| 4 | CUDA Threads | 161–171 | Act 03 (§4.1–4.5: thread organization, `blockIdx`/`threadIdx`, synchronization & transparent scalability, thread assignment, scheduling & latency tolerance) |
| 5 | CUDA Memories | 172–178 | Act 04 (§5.1–5.2 memory types, §5.4 memory as a limiting factor); Act 05 (§5.3 the tiling strategy) |
| 6 | Performance Considerations | 179–187 | Act 06 (§6.1 thread execution/divergence), Act 07 (§6.2 global memory bandwidth/coalescing), Act 08 (§6.3–6.6 resources, prefetching, instruction mix, thread granularity) |
| 7 | Floating Point Considerations | 188–197 | Act 09 (§7.1–7.5) |
| 8 | Application Case Study: Advanced MRI Reconstruction | 198–211 | not covered |
| 9 | Application Case Study: Molecular Visualization and Analysis | 212–220 | Act 10 (§9.1–9.6, the Direct Coulomb Summation replay) |
| 10 | Parallel Programming and Computational Thinking | 221–227 | not covered (its themes surface informally in Act 10's lessons) |
| 11 | A Brief Introduction to OpenCL | 228–236 | not covered |
| 12 | Conclusion and Future Outlook | 237–257 | not covered |

Anchor evidence for the site's headline numbers and claims (grep the fulltext):

- Warp = 32 consecutive `threadIdx` values — Ch. 4, line 3162.
- Tiling cuts global-memory traffic by TILE_WIDTH (16 for 16×16 tiles); 86.4 GB/s then
  sustains ~345.6 GFLOPS on G80 — Ch. 5 §5.3, lines 3877–3884.
- G80 SM: 8,192 registers, ≤768 threads; 10 regs/thread fills it, 11 regs/thread drops
  residency 256 threads at a time (768 → 512, a ⅓ cut) — Ch. 5 §5.4, lines 3898–3907.
- Parallel sum reduction (Fig. 6.2) has thread divergence; the rearranged version avoids
  it — Ch. 6 §6.1, lines 4201–4235 and 4256–4294.
- Memory coalescing (consecutive accesses merge into one transaction) — Ch. 6 §6.2,
  lines 4320–4377; revisited in Ch. 9 §9.4 (contents line 217).
- CUDA Occupancy Calculator for resource limits — Ch. 6 §6.3, line 4675.
- The 5-bit format: addition forces right-shifting, 0.5 ULP best case; sequential vs
  tree summation order changes the answer — Ch. 7 §7.4–7.5, pages 156–158 (lines
  5486–5518).
- DCS case study: 186 GFLOPS (line 6916) → 259 (lines 7004–7005) → 291 (line 7180) →
  863 gigaflops / 131× speedup on three GPUs (line 7259) — Ch. 9.

The site cites these chapters in its own chrome: each act header carries a
`PMPP Ch. N` kicker, the Lab tracks "PMPP Ch. 1–9", and the Atlas sections cite
Ch. 3–7 (vocabulary), Ch. 5 & 7 (tables), Ch. 3–6 (formula cards, a thread's life).

## §1 Latency vs. Throughput (Ch 1–2)
- CPU: sequential, control-heavy, big caches + branch prediction, minimizes single-thread latency.
- GPU: array of SMs, each with many SPs (streaming processors / CUDA cores) sharing instruction
  cache & control logic; high-bandwidth off-chip GDDR DRAM.
- Heterogeneous computing: sequential/control parts on host (CPU), data-parallel kernels on device (GPU).
- History: early GPGPU forced general computation into graphics concepts (textures, triangles,
  pixel shaders); CUDA + Tesla architecture brought C extensions, random memory load/store,
  hardware-managed thread scheduling.

## §2 Grids, Blocks & Threads (Ch 3)
- CUDA = ANSI C + small parallel extensions; `.cu` files compiled by `nvcc`, which splits into
  host code (compiled by GCC/MSVC) and device code (compiled by nvcc).
- Qualifiers: `__global__` (kernel, device, callable from host), `__device__` (device-only,
  callable from device), `__host__` (host, default).
- Host/device have separate memory spaces: `cudaMalloc()`, `cudaMemcpy(...,
  cudaMemcpyHostToDevice / DeviceToHost)`, `cudaFree()`.
- Kernel launch: `kernel<<<gridDim, blockDim>>>(args)` — execution configuration is
  developer-defined via `dim3`.
- Hierarchy: grid (all blocks of one launch) → block (1D/2D/3D group, ≤512 threads early, ≤1024
  modern) → thread.
- Built-ins: `threadIdx.{x,y,z}`, `blockIdx.{x,y}`, `blockDim.{x,y,z}`, `gridDim.{x,y}`.
- 1D global id: `blockIdx.x * blockDim.x + threadIdx.x`.
- 2D: `Row = blockIdx.y*blockDim.y + threadIdx.y; Col = blockIdx.x*blockDim.x + threadIdx.x`.
- SPMD: one kernel function, thousands–millions of lightweight threads.

## §3 SMs, Warps & Latency Hiding (Ch 4)
- Blocks are distributed to SMs automatically by the runtime; an SM hosts multiple blocks
  concurrently while resources allow.
- Block → warps of 32 consecutive threads; warp = execution unit; SIMT lockstep.
- Zero-overhead warp scheduling: on a stall (global memory, multi-cycle op) the SM switches to a
  ready warp → latency hiding.
- Block size limits: 512 (early) / 1024 (modern). SM caps: max blocks/SM (e.g. 8), max
  threads/SM (e.g. 768 or 1024 early), registers, shared memory.
- Thread linearization: x fastest, then y, then z; warps split the linear order.
- Warp padding: block sizes not multiples of 32 waste lanes (48 threads → 2 warps, 16 idle slots).
- `__syncthreads()` = barrier within a block only. Threads in different blocks CANNOT
  synchronize during kernel execution → transparent scalability: blocks run in any order, same
  code scales from cheap to high-end GPUs.
- Mental model: software grid/block/thread ↔ hardware device/SM/SP; SM has CUDA cores, tensor
  cores, registers, warp schedulers, shared memory.

## §4 The Memory Hierarchy (Ch 5)
- Memory hierarchy: registers (on-chip, thread scope, ~1 cycle) · shared (on-chip, block scope,
  ~1–2 cyc, 48–96KB/SM) · global (off-chip DRAM, all grids, app lifetime, 100–800 cyc) ·
  constant/texture (off-chip, cached, read-only, fast when cached).
- Qualifiers → storage: automatic scalar = register; automatic array = **local memory (DRAM!)**
  on spill/dynamic indexing; `__shared__`; `__device__` (global); `__constant__`.
- Arithmetic intensity problem: naive matmul does 2N³ global reads for N² outputs; global memory
  is the bottleneck (memory-bound).
- Tiling: partition into TILE_WIDTH×TILE_WIDTH tiles (e.g. 16); block cooperatively loads tile to
  shared, `__syncthreads()`, compute partial dot products from shared, repeat.
- Result: each loaded element reused TILE_WIDTH times → global traffic 2N³ → 2N³/16 (16× less).
- Static shared: `__shared__ float tile[16][16];` Dynamic: `extern __shared__ float tile[];` +
  third launch parameter `<<<grid, block, bytes>>>`.
- Shared memory is a finite SM resource: 32KB/block on a 64KB SM → max 2 blocks resident →
  occupancy impact.

## §5 Shared-Memory Tiling — boundary conditions (Ch 5 §5.3, used in the Act 05 page)
- 100×100 matrix with 16×16 tiles → ceil = 7×7 blocks = 112×112 threads; indices 100–111 overhang.
- Three guards: (1) bounds-check global reads (`row < Height && col < Width`); (2) out-of-bounds
  threads write **0.0f** to the shared tile (zero-padding is invisible to dot products: x·0=0);
  (3) bounds-check the final write to C.
- Grids launch as full rectangles — you cannot launch "half a block."

## §6 Warp Divergence (Ch 6)
- Warp = 32 lanes, one instruction at a time; divergence = lanes in the SAME warp taking
  different branch paths → hardware serializes: then-pass (idle lanes masked), else-pass.
  Warp time = sum of both paths. Divergence is per-warp; different warps taking different paths
  is NOT divergence.
- Reduction example (512 threads = 16 warps): bad `if (threadIdx.x % (2*stride) == 0)` mixes
  active/inactive lanes inside every warp → every warp pays both passes. Good
  `if (threadIdx.x < stride)` packs active threads into contiguous whole warps (warps 0–7 active,
  8–15 skip entirely).

## §7 Memory Coalescing (Ch 6)
- DRAM fetches contiguous 64–128B bursts; coalescing = 32 lanes accessing consecutive aligned
  addresses → hardware merges into 1 (or few) transactions.
- Row-major `M[row*Width + col]`: iterating down a column → consecutive threads `Width` floats
  apart → 32 separate DRAM reads per warp instruction. Iterating across a row → consecutive
  addresses → 1 burst.
- Pattern: coalesced global load (threadIdx.x along the row) → `__syncthreads()` → read shared
  in ANY order (columns, transposes) at no DRAM penalty. Used by transpose & tiled matmul.
- Rule of thumb: make `threadIdx.x` vary along the fastest-changing (column) dimension.

## §8 Registers & Occupancy (Ch 6 — resources & advanced tuning)
- SM resources (registers, shared, thread slots, block slots) dynamically partitioned among
  resident blocks. Book example: SM with 8,192 registers, 16×16=256-thread blocks:
  10 regs/thread → 2,560/block → 3 blocks (7,680 ≤ 8,192) fit; 11 regs/thread → 2,816/block →
  3 blocks = 8,448 > 8,192 → drops to 2 blocks → 33% parallelism loss (the "performance cliff").
  NVIDIA Occupancy Calculator helps inspect this.
- Prefetching: load NEXT tile into registers while computing current tile from shared — inserts
  arithmetic between request & use, hides latency.
- Loop unrolling: naive loop ≈ 2/3 overhead instructions (increments, branches, address math);
  `#pragma unroll` raises the floating-point instruction fraction.
- Thread granularity: 1 thread computes multiple outputs (1×2, 1×4 rectangular tiles) reusing
  loaded rows, cutting traffic & address math further.

## §9 Floating-Point Precision (Ch 7)
- IEEE 754: value = (−1)^S × M × 2^E; S=1 bit sign; M normalized 1.0₂ ≤ M < 2.0₂ with hidden
  leading 1 → n stored mantissa bits = n+1 effective (float: 8 exp + 23 mantissa = 24-bit;
  double: 11 exp + 52 mantissa = 53-bit; double error 2^29 ≈ 500M× smaller than float).
- Exponent uses excess/biased encoding → unsigned comparators work on exponents.
- Representable numbers: exponent defines major intervals (between powers of 2); mantissa bits
  give 2^N values per interval; denser near zero.
- Zero gap: normalized numbers can't represent 0 or underflow gap; abrupt underflow (old) vs
  denormals (E=0 → 0.xx₂ leading bit) fill the gap evenly.
- Special patterns: exp all-1s + mantissa≠0 = NaN (quiet NaN propagates; GPUs omit signaling
  NaNs — too costly across thousands of threads); exp all-1s + mantissa=0 = ±∞; exp 0 + mantissa
  ≠0 = denormal; exp 0 + mantissa 0 = 0.0.
- Accuracy: ULP = gap between adjacent representables; ideal max error 0.5 ULP; fast intrinsics
  (`__sinf`) trade accuracy (≥2 ULP) for speed.
- Addition is NOT associative: 5-bit model example — sequential ((2.0 + 0.25) + 0.25) → small
  values right-shifted away → 2.0; tree reduction (2.0 + (0.25+0.25=0.5)) → 2.5 (verified: 2.25
  is not representable in the 1+2+2 format — needs 3 mantissa bits; 2.5 = 1.01₂×2¹ is). Parallel tree
  reductions are often MORE accurate; presorting data ascending helps parallel sum stability.

## §10 The DCS Case Study (Ch 9)
- Problem: electrostatic potential maps for molecular docking; Direct Coulomb Summation
  Potential_j = Σ_i Charge_i / r_ij; M atoms × N grid points = O(M·N); realistic biomolecules =
  hundreds of billions of FLOPs.
- V1 (~186 GFLOPS): grid-centric gather (1 thread = 1 grid point, accumulate in private
  registers — avoids scatter + atomics); atom coords/charges in `__constant__` memory (64KB
  chunks) — all threads in a warp read the same atom → broadcast + cache reuse.
- V2 (~259 GFLOPS): each thread computes 4 adjacent row points; shared per-thread terms
  (dy²+dz², charge) hoisted to registers; instructions per 4 points 48 → 25.
- V3 (~291 GFLOPS): half-warp coalescing (16 consecutive threads per row segment, stride 16),
  grid padding so rows align to 16-word boundaries, deferred global reads/writes to end of kernel
  (register relief → occupancy).
- Multi-GPU: CPU p-threads manage a task pool of 2D grid slices across 3 GPUs → 863 GFLOPS,
  131× single-core speedup; month-long batch → 2-hour interactive.
- Lessons: prefer gather over scatter; fuse & reuse per-thread constants; pad arrays for
  coalescing; pipeline independent tiles across GPUs.
