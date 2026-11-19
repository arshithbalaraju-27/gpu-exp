# GPU Explorer — Content Accuracy & Quality Audit

**Branch:** `wave1-audit` · **Date:** 2026-11-20 · **Scope:** all 7 site pages (`index.html`, `hardware.html`, `software.html`, `execution.html`, `memory.html`, `matmul.html`, `glossary.html`)

**Ground truth:** Kirk & Hwu, *Programming Massively Parallel Processors*, 1st ed. (2010) — verified against the full text dump at `/Users/arshith.balaraju/Desktop/gpu-exp/cudabook-fulltext.txt` (~10,300 lines). Public NVIDIA specs (G80 / GT200 / Fermi / Volta / A100 / H100) for modern claims. All arithmetic recomputed with `node -e`.

**Verdict legend:** ✅ verified correct · ⚠️ imprecise (right idea, wrong/undated/oversimplified detail) · ❌ wrong (false as stated) · 🟡 unclear / questionable (needs rewrite or unresolvable without a better source)

---

## Summary verdict

**≈420 distinct checkable claims were examined; 44 actionable issues were found.** The site is pedagogically strong and mostly faithful to the book — the matmul page's arithmetic engine is *fully correct* and most book quotes are verbatim-accurate — but there is a systematic **era-mixing problem** (book-era GT200 facts presented as modern, and vice versa), a handful of **fabricated numbers and fabricated book attributions**, and several **internal arithmetic contradictions** where one page disagrees with another.

| Severity | Count | Meaning |
|---|---|---|
| ❌ wrong | **14** | False as stated (fabricated numbers, backwards era tags, misattributed quotes) |
| ⚠️ imprecise | **28** | Right idea; wrong fraction, missing era/date qualifier, or contradicts another page |
| 🟡 unclear | **2** | Self-contradictory explanation; misleading as written |

By page: glossary 10 · hardware 7 · software 8 · execution 5 · memory 12 · matmul 1 · index 1.

One further item (H100 HBM3 stack count) is flagged 🟡 inside a ⚠️ entry — public sources conflict and it should be confirmed against NVIDIA's whitepaper before stating a number.

### The 5 most important findings

1. **The site's most-repeated bandwidth number is fabricated.** The glossary claims three times that book-era GT200 DRAM bandwidth was **"960 GB/s"** (vs "8 GB/s over PCIe", "two orders of magnitude"). The book says GT200 supports **~150 GB/s** (Ch.1) and the G80 **86.4 GB/s**; "960" appears nowhere in the text (it resembles a garbled V100 figure, 900 GB/s HBM2). The "two orders of magnitude" ratio claim only follows from the fabricated number. *(glossary.html ×3 — all ❌)*

2. **A fabricated book attribution on a core concept.** execution.html introduces `__syncthreads()` with "The book's analogy: four friends drive to a mall, shop separately… nobody leaves until all four are back at the car." A grep of the full book text finds **no mall/friends/shopping/car passage anywhere** — the book's §4.3 barrier discussion is about time-proximity of a block's threads. The analogy itself is fine; attributing it to the book is not. *(execution.html — ❌; one child session mis-verified this as faithful — direct grep disproves it.)*

3. **The book-era block-size limit is stated backwards.** execution.html's Block row says "up to **1024** threads *(1st-ed era)*" — but the 1st-edition book says twice that blocks are "limited to **512** threads"; 1024 is the Fermi (2010+) limit. The era tag is attached to exactly the wrong number. *(execution.html — ❌)*

4. **Three arithmetic self-contradictions on hardware.html.** NVLink "900 GB/s — about **9×** its own PCIe Gen5 connection" (900/64 ≈ **14×**; no pairing yields 9); "a single strided lane wastes **31/32 of a sector**" (4 bytes of a 32-byte sector = **7/8**; 31/32 corresponds to a 128-byte *line*); and the Register File entry's "~**20 cycles**" latency (registers are ~1 cycle — the number is copy-pasted from the shared-memory entry and contradicts the page's own fp32 entry and memory.html's model). *(hardware.html — 3× ❌)*

5. **A cluster of era-mixing errors that breaks the site's otherwise-careful "then vs now" discipline.** "On G80/GT200 (compute 1.0–1.1)" coalescing rules — but GT200 is **CC 1.3** and already had the relaxed rules; the G80 credited with "**16,384** registers/SM" (it's 8,192; 16,384 is GT200); "G80 · **2008**" (it shipped late 2006); GT200's "shared memory and L1 physically shared the same 16 KB, split by configuration" (that's **Fermi**; GT200 has dedicated 16 KB shared and no L1); SFU rate "a quarter of the ALU rate" (index) vs "1/8 the FMA rate" (hardware) — both true for different chips, stated without era notes as if one number. Where the site *does* flag the era (software's 512-thread note, hardware's "book era vs now" box) it is exemplary; these six slipped through. *(memory.html ×3 ❌, glossary ❌, hardware ⚠️, index ⚠️)*

---

## Per-page findings

### glossary.html — 10 issues (5 ❌, 4 ⚠️, 1 🟡)

~50 claims checked in the main session (40 term cards × definition + detail, plus all 15 quiz answers). Definitions are otherwise solid; the fabricated "960 GB/s" is the dominant defect.

| Location | Current claim (quote) | Verdict | Evidence | Suggested fix |
|---|---|---|---|---|
| `GT200` entry detail (~L272) | "…512 threads per block, 16 KB shared memory per SM, 32-thread warps, **960 GB/s to DRAM** versus 8 GB/s over PCIe — is GT200's spec sheet" | ❌ | Book Ch.1: GT200 "supports about **150 GB/s**"; G80 = 86.4 GB/s. "960" nowhere in text | Replace with "~150 GB/s to DRAM versus 8 GB/s over PCIe" |
| `HBM / DRAM` entry detail (~L280) | "Book-era GT200 reached **960 GB/s** to DRAM — roughly ten times a contemporary CPU's memory bandwidth" | ❌ | GT200 = ~150 GB/s (book). The "ten times" framing *is* book-faithful (Ch.1: "approximately 10 times the bandwidth of contemporaneously available CPU chips") | "Book-era GT200 reached ~150 GB/s — roughly ten times a contemporary CPU's (book, Ch.1)" |
| `PCIe` entry detail (~L284) | "The ratio worth memorizing: ~**960 GB/s** from SMs to device DRAM versus ~8 GB/s to the host — **two orders of magnitude**" | ❌ | Book: G80 86.4 GB/s vs 8 GB/s combined host link → ~11×, *one* order of magnitude | "~86 GB/s vs ~8 GB/s on the book's G80 — about one order of magnitude" |
| `L1 / L2 cache` entry detail (~L306) | "On **GT200**, shared memory and L1 physically shared the same 16 KB, split by configuration" | ❌ | GT200 has dedicated 16 KB shared, no global L1; configurable L1/shared split is **Fermi** (book Ch.12.2 describes it as the Fermi future) | "On Fermi (2010)+ shared memory and L1 share the same SRAM; the book's GT200 had dedicated 16 KB shared and no L1" |
| `FMA` entry detail (~L396) | "FMA artillery — **2N³ of them** for an N×N multiply" | ❌ | FMAs = N³ (N² outputs × N each); 2N³ is the FLOP count (site's own matmul page) | "N³ of them (each FMA = 2 FLOPs, hence 2N³ operations)" |
| `register file` definition (~L255) | "**megabytes per SM**, far bigger than a CPU's register file" | ⚠️ | H100 = 256 KB/SM (site's own hardware page); book G80 = 32 KB. "Megabytes" overstates 4–32× | "hundreds of kilobytes per SM (256 KB on H100, 32 KB on the book's G80)" |
| `Volta / H100` entry detail (~L276) | "written against GT200, **fifteen** years earlier" | ⚠️ | GT200 2008 → H100 2022 = 14 years; book 2010 → 2022 = 12 | "fourteen years earlier" |
| `halo cells` entry detail (~L418) | "the book's **9³-block** example beats 6³ on exactly this ratio" | ⚠️ | Book Ch.12.2: an **8³** loaded block holds only 6³ = 216 useful cells; an **11³** loaded block holds 9³ = 729 useful ("more than half"). 9³ is the interior size, not a block size | "the book's 8³-block (6³ useful) vs 11³-block (9³ useful) example" |
| `dispatch unit` entry detail (~L364) | "The book describes the SM pipeline as fetch, decode, issue (warp scheduler), then dispatch" | ⚠️ | Book Fig. 4.10 labels only "Instruction fetch/dispatch" + Instruction L1; no decode/scheduler stages named | Attribute the 4-stage pipeline to the site; credit the book only with fetch/dispatch |
| Quiz Q9 `why` text (~L590) | "2N³ is the number of floating-point operations…; **dividing by time** gives achieved throughput in FLOP/s" — attached to the correct answer "**The tile width**" | 🟡 | The question tests the traffic formula 2N³/T (T = tile width); the why-text explains a different formula (2N³/time) | Explain T as the tile width in the traffic model; mention the throughput reading as a separate aside |

**Verified correct (selection):** GT200 = 2008 / 30 SMs / 240 SPs / CC 1.3 / 16 KB shared / 512-thread blocks; 128 registers/thread book era; G80 8 SPs/SM; tensor cores = Volta 2017; H100 = Hopper 2022; "ten times a contemporary CPU" framing (book-faithful); ~8 GB/s PCIe GT200-era; local memory uncached book-era; SIMT ≈ "SIMD made human-friendly" (fair paraphrase of the book's Ch.6 footnote); zero-overhead switching; warp = "unit of thread scheduling in SMs" quote; bank-conflict broadcast/padding fix; transparent scalability; TILE_WIDTH 10 → 10×10 tile / 100-thread block; traffic 2N³ → 2N³/T; quiz answers 1–8 and 10–15 all mark the right option.

### hardware.html — 7 issues (3 ❌, 4 ⚠️ incl. 1 🟡-flagged)

~35 claims checked in the main session (evolution table, encyclopedia entries, stat cards, era note, sim labels).

| Location | Current claim (quote) | Verdict | Evidence | Suggested fix |
|---|---|---|---|---|
| Encyclopedia `nvlink` facts[0] (~L480) | "900 GB/s — about **9×** its own PCIe Gen5 connection" | ❌ | 900/64 (Gen5 ×16 per-direction) = **14.1×**; bidirectional 128 → 7.0×; Gen4 32 → 28.1×. No pairing gives 9 | "about 14× its own PCIe Gen5 ×16 link (64 GB/s per direction)" |
| Encyclopedia `memctrl` facts[2] (~L563) | "a single strided lane wastes **31/32 of a sector**" | ❌ | 4 bytes used of a 32-byte sector → **28/32 = 7/8** waste. 31/32 = 4 bytes of a 128-byte **line** | "uses 4 bytes of a 32-byte sector: 7/8 of the sector (31/32 of the 128-byte line) is wasted" |
| Encyclopedia `regfile` lat (~L600) | "~**20 cycles**, fully pipelined — capacity, not speed, is the constraint" | ❌ | Registers ≈ 1 cycle: page's own fp32 entry ("1 clock per warp; ~4-cycle pipeline") and memory.html agree; ~20–30 is shared-memory latency | "~1 cycle — capacity, not speed, is the constraint" |
| Evolution table, GT200 row (~L348) | "**First >1 TFLOPS chip**" | ⚠️ | Book Ch.1: "With 240 SPs, the GT200 exceeds 1 teraflops" — the book's own generous rounding; strict count 240×3×1.296 GHz = **933 GFLOPS**; AMD RV770 (2008) also claimed >1 TFLOPS | "First chip the book credits with >1 TFLOPS (its own count peaks at ~933 GFLOPS)" |
| Encyclopedia `hbm` facts[0] (~L570) | "80 GB across **six stacks**, 3.35 TB/s" | ⚠️🟡 | 5120-bit interface = 5 × 1024-bit stacks; 80 GB = 5 × 16 GB fits cleanly. Some sources show 6 physical stack sites (~13.3 GB each — implausible density). Public data conflicts | Verify vs NVIDIA H100 whitepaper, or omit the count. The 3.35 TB/s and "24× the GT200" figures are correct |
| Encyclopedia `hbm` facts[2] (~L571) | "bandwidth ≠ speed for a single thread — it's speed for **30,000** threads" | ⚠️ | H100: 132 SMs × 2048 = **270,336** resident threads; 30,000 matches the book's GT200 (30 × 1024 = 30,720) | "…for the ~270,000 threads resident on an H100" |
| Specialists card / SFU (~L264) *(cross-page)* | "4 lanes per partition, a warp drains over 8 clocks: **1/8 the FMA rate**" | ⚠️ | Correct for the H100-class SM this page models (16 SFU : 128 FP32) and internally consistent — but index.html says "a quarter of the ALU rate" (correct for the book's G80/GT200: 2 SFU : 8 SP, Fig. 4.10) with no era note → the two pages contradict | Era-qualify both pages: 1/4 on G80/GT200 (book Fig. 4.10), 1/8 on the H100-class SM |

**Verified correct (selection):** evolution table rows (G80 2006/16 SMs/128 SPs/768 MB/86 GB/s/8,192 regs; GT200 2008/30/240/1 GB/141 GB/s; Fermi 2010/480 SPs/768 KB L2/½-rate FP64; H100 2022/132 of 144 SMs/16,896 FP32/528 tensor cores); the "Book era vs now" note (GT200 8 cores/1024 threads/32 warps vs H100 128 FP32+64 INT32/2048 threads/32 blocks — all correct); "Book (Ch.1, G80): ~8 GB/s total host vs 86 GB/s device" (faithful to Ch.1, including "total" for the 4+4 combined link); shared memory 228 KB / 32 banks (modern); L2 ~250 / DRAM ~500 model; fp32 "16× more lanes" (128/8).

### software.html — 8 issues (1 ❌, 6 ⚠️, 1 🟡) — audited by child session `audit-sw` (kimi-k3), 42 claims checked

| Location | Current claim (quote) | Verdict | Evidence | Suggested fix |
|---|---|---|---|---|
| `#sequence` note-warn 'The bus is the tax' | "The book's Chapter 5 opens with exactly this problem" | ❌ | Ch.5 opens with **global-memory (DRAM)** access efficiency ("long access latencies… finite access bandwidth"), not PCIe host transfer; §5.1's CGMA ratio is against the G80's 86.4 GB/s device bandwidth | "Ch.5 makes the analogous argument one level down — limited global-memory bandwidth forces reuse (the CGMA ratio)" |
| `#sequence` SSTEPS[2] narration | "The launch. **Control jumps to the device**…" | ⚠️ | Contradicts the page's own annotation: "Control returns immediately; the kernel runs asynchronously" | "The host enqueues the grid… and continues immediately (the kernel runs asynchronously)" |
| `#qualifiers` Limits stat card | "**2³¹−1** blocks in gridDim.x (y/z: 65,535)" — no version note | ⚠️ | 2³¹−1 is CC 3.0+; book: "gridDim.x and gridDim.y can range from 1 to 65,535", 2D grids only | Add "modern CC 3.0+; book-era: 65,535 in every dimension, 2D grids only" |
| `#spmd` closing paragraph "In the book's words" | "…'the CUDA threading hardware generates all of the **threadIdx values** for each thread.'" | ⚠️ | Book: "…generates all of the **threadIdx.x and threadIdx.y values**" — a misquote inside a passage framed as the book's words | Restore ".x and .y" |
| `#spmd` sidebar 'unified memory & streams' | "cudaMemcpyAsync… letting copies overlap computation" | ⚠️ | True overlap requires **pinned** host memory; pageable copies degrade to synchronous | Add the cudaMallocHost/cudaHostAlloc caveat |
| `#anatomy` ANN.incl | "A .cu file is a **legal C program**" | ⚠️ | `__global__`/`<<<…>>>` are "CUDA extensions to ANSI C" (book); a .cu with launch syntax is not legal C | "A .cu file is ANSI C plus a small set of CUDA extensions" |
| `#pipeline` PTX data-tip | "can be compiled to **any GPU's** real instruction set" | ⚠️ | PTX is forward-compatible only (driver JIT targets equal-or-newer architectures) | "…any GPU at least as new as its target architecture" |
| `#anatomy` .lead | "in the style of Kirk & Hwu's Chapter 3 examples — **vector addition**" | 🟡 | Ch.3's running example is **matrix multiplication**; vector addition appears only in the OpenCL chapter | "in the style of Ch.3 (whose running example is matmul) — vector addition, one thread per element" |

**Verified correct (selection):** "ANSI C with notable extensions"; the trailing-`d` device-pointer convention (book-verbatim); cudaMalloc two-parameter error-reporting rationale (book footnote); Fig. 3.12 three keywords; dim3 defaults z=1; "1024 threads per block (512 in the book's 2008-era hardware)" — correctly flagged; all-blocks-same-size; no recursion/indirect calls in device functions; `__host__ __device__` dual compilation; PTX/fatbin/JIT pipeline; launch-async annotation; index formula; grid-configurator arithmetic (all recomputed: (64+8−1)/8 = 8 blocks × 8 threads = 64 = n, 256 bytes, C[5]→block 0 thread 5, C[42]→block 5 thread 2).

### execution.html — 5 issues (2 ❌, 3 ⚠️) — audited by child `audit-ex-2` (glm-latest, 40 claims) + main-session grep verification

| Location | Current claim (quote) | Verdict | Evidence | Suggested fix |
|---|---|---|---|---|
| `#levels` Block row, Size cell (~L478) | "up to **1024 threads (1st-ed era)**" | ❌ | Book: "the total number of threads in a block is **limited to 512 threads**" (Ch.3); "The 32×32 blocks exceed the limitation of up to 512 threads per block" (Ch.4.5). 1024 = Fermi+ | "up to 512 threads (1st-ed era) — 1024 since Fermi (2010)" |
| `#barrier` opening paragraph (~L287-289) | "**The book's analogy**: four friends drive to a mall, shop separately… nobody leaves until all four are back at the car" | ❌ | Grep of the full book text: no mall/friends/shopping/car passage exists (every 'mall' hit is the substring in 'small'). Book §4.3 discusses barriers via resource assignment and the cross-block tradeoff — no analogy | Drop "The book's" — present it as the site's own picture (the analogy itself is good) |
| `#recap` zero-overhead card | "A launch can be **rejected or serialized** if it asks for more registers per thread than an SM can partition" | ⚠️ | Book §6.3: the SM "reduc[es] the number of blocks by 1" (fewer resident blocks, not serialization); rejection only when a single block doesn't fit ("not executable in the G80!") | "fewer resident blocks per SM…; rejected outright only when even one block cannot fit" |
| `#scheduler` sim (LAT=20) | "waits on GLOBAL memory — STALLED for **20 cycles**" | ⚠️ | Book: global memory has "long access latencies (**hundreds** of clock cycles)"; Ch.6.4's worked example uses a **200**-cycle latency; the site's own memory page models DRAM at ~600 | Keep 20 as an animation scale but annotate the real magnitude (200–600) |
| Hero flow card + `#launch` prose | "**each cycle**: pick a READY warp, issue one instruction" | ⚠️ | Book Ch.6.4: "In the G80, each instruction takes **4 clock cycles** to process" a warp's 32 threads; 1-issue-per-clock-per-scheduler is Fermi+ (G80/GT200 have 1 scheduler/SM) | "each dispatch window… 4 clocks per warp instruction on the GT200 this page models; 1 per clock per scheduler on Fermi+" |

**Verified correct (selection):** the Ch.4.5 warp quote ("warps are not part of the CUDA specification… the warp is the unit of thread scheduling in SMs") verbatim-faithful; warp slicing (0–31 = warp 0); 64-thread block = 2 warps; zero-overhead scheduling quote; registers statically partitioned so no state save/restore; GT200 8 blocks/1024 threads/32 warps per SM; G80 16 SMs/768 threads/24 warps; 240 resident blocks book-wide; blocks assigned in arbitrary order; transparent scalability (Ch.4.3, correctly attributed); barrier block-scope; divergent `__syncthreads` deadlock; cross-block sync needs cooperative launch (`cudaLaunchCooperativeKernel`, `grid.sync()`, CUDA 9+); divergence masking/serial passes (Ch.6.1); SIMT; Volta ITS + `__syncwarp()`; "An H100 SM holds 64 warps" (2048/32).

### memory.html — 12 issues (3 ❌, 9 ⚠️) — audited by child `audit-mem` (glm-latest, 191 claims checked)

| Location | Current claim (quote) | Verdict | Evidence | Suggested fix |
|---|---|---|---|---|
| JS `LEVELS.reg.capC` ("then · G80/GT200") | "**16,384** × 32-bit registers per SM (64 KB) — G80/GT200 era" | ❌ | Book Table B.1 (CC 1.0): "Registers per SM **8192**"; CC 1.2 "increased to 16,384" (GT200). The site's own hardware page says G80 = "8,192-entry register file" | Split the era: 8,192 (32 KB) on G80; 16,384 (64 KB) on GT200 |
| `#coal` historical footnote | "On **G80/GT200 (compute 1.0–1.1)** coalescing demanded consecutive and 16-word-aligned accesses" | ❌ | GT200 is **CC 1.3** (book Table B.2); relaxed segment rules since CC 1.2 ("In Compute 1.2 and above, the global memory transactions are issued in 32-, 64-, or 128-byte segments") | "On the G80 (compute 1.0–1.1)…; the GT200 (1.3) already had the relaxed rules" |
| Traffic calculator `ERAS.g80` | "G80 · **2008** · 86.4 GB/s · 367 GFLOPS (the book)" | ❌ | Book: "In late 2006, the GeForce 8800 GTX" — 2008 is GT200's year; 86.4 GB/s / 367 GFLOPS are correctly the book's G80 numbers | "G80 · 2006 · …" |
| `#banks` section + simulator | "Shared memory is **32 banks** wide… " (no era qualifier) | ⚠️ | Book Table B.1: "**16** banks" on G80/GT200 (conflicts per half-warp); 32 banks from Fermi (2010) | Add era note: 16 banks book-era / 32 banks Fermi+ (H100 included) |
| VMD fold (Ch.9) — padding | "pad each row so it starts on a **16-element boundary** … 100×100 padded to 128×112" | ⚠️ | Book §9.4: x-dimension "needs to be a multiple of **8×16 = 128**" (8 points/thread × 16-thread half-warp); a 16-element boundary alone gives 112, not 128 — internally inconsistent as written | "multiple of 128 elements… which also keeps row starts on 16-element boundaries" |
| VMD fold — Version 3 result | "with coalesced writes and reads **hoisted out of the inner loop**" | ⚠️ | Book: the energygrid[] read was **moved from the beginning of the kernel to the end** ("saves the consumption of eight registers") — not hoisted; constant-memory reads stay in the loop | "the energygrid[] read moved to the end of the kernel — saving eight registers" |
| Journey model note | "30 vs **~19,400** cycles" | ⚠️ | The page's own model: 30 + 31×2 + 200 + 600×32 = 19,492 ≈ **19,500** | "30 vs ~19,500 cycles" |
| 'Why the pyramid shape' note | "capacity grows **~1000×** but so does the trip time (**~20×**)" | ⚠️ | Contradicts the page's own figures: 1× (reg→shared), ~220× (shared→L2), ~1600× (L2→DRAM); latency steps ×30, ×6.7, ×3 | "registers→DRAM: capacity grows tens of millions of times, trip time ~600×" |
| Section 01 lead + `LEVELS.texture` | "Chapter 5 … constant + **texture** memory are special read-only wings" | ⚠️ | Book Ch.5 model (Fig 5.2/Table 5.1): registers, local, shared, global, **constant only** — "we have omitted the texture memory… for simplicity" and the 1st ed never adds it | Attribute constant to the book; mark texture as the site's modern addition |
| Section 03 lead | "**Chapter 6**: … same **aligned 128-byte segment**" as the book's rule | ⚠️ | Ch.6 gives the G80 rule (consecutive + 16-word aligned); the warp-wide aligned-128-B-segment rule is **Fermi+** (Appendix B.2: CC 1.2+ issues 32/64/128-B segments) | Keep Ch.6 attribution for the idea; date the segment rule as Fermi+ |
| Section 06 Local row + `LEVELS.reg.desc` | "Local memory: **DRAM speed**" (unconditional) | ⚠️ | Uncached only in the book era ("Automatic array variables… stored into the global memory and incur long access delays"); local is L1/L2-cached from Fermi (CC 2.0) | "DRAM speed in the book era (uncached); cached in L1/L2 on Fermi+" |
| JS `LEVELS.constant` latN | "**register speed** on a broadcast" (no ≈) | ⚠️ | Book Ch.8: "almost as efficient as registers" — "a memory load instruction is still needed"; the HTML table's "≈ register speed" is the correct wording | Match the HTML: "≈ register speed — a load instruction still issues" |

**Verified correct (selection):** CGMA 1.0 → 21.6 GFLOPS of 367 peak (book §5.1, exact); constant memory 64 KB + scope/lifetime (Table 5.1 exact); "Global memory is large but slow…" (verbatim); shared memory "does not require coalescing" (verbatim Ch.6); automatic arrays → global memory ("one seldom needs…", verbatim); 2N³ → 2N³/T; 39× = 3.35 TB/s ÷ 86.4; T=10 → 10× less traffic; GT200 16 KB shared; H100 228 KB configurable / 65,536 regs / 50 MB L2 / 80 GB @ 3.35 TB/s; H200 141 GB @ 4.8 TB/s; Fermi 2010 caches; coalescing pattern table (1/2/4/32 transactions, 100/50/25/3.1%); VMD Version 2 "three elements apart" (verbatim), 8 grid points/thread on G80, 291 GFLOPS = 39.5 billion evals/s, padding 128×112 = 43% overhead (all exact); bank math (stride-2 → 2-way; column access → one bank; padding fix); constant-cache broadcast; "Chapter 10 shows when that stops" (book-verified); journey model internally consistent.

### matmul.html — 1 issue (1 ⚠️, cross-page) — audited in the main session (child `audit-mm` stalled; arithmetic fully recomputed)

| Location | Current claim (quote) | Verdict | Evidence | Suggested fix |
|---|---|---|---|---|
| Shared-memory latency claims (~L231 tooltip, ~L477 table, ~L744 JS) | "Fast (**~20 cycles**)… latency **~10×**" | ⚠️ | hardware.html says shared = **~30 cycles** (×4 places) and "~16× faster than DRAM" (30/500); memory.html's model uses ~30 (table: 20–40). Three pages, three values for the same quantity | Standardize (~30, or 20–40 with models using 30; ~16–20× vs DRAM) — or adopt one sitewide latency ladder |

**Verified correct — the page's arithmetic engine is exemplary.** Every number recomputed and confirmed: the `aVal = r+c`, `bVal = 2r−c` data generator; Thread(ty=2, tx=3)/Block(bx=2, by=3) → Row = by·T+ty = 32, Col = bx·T+tx = 23; A[32][3] = 35, B[2][23] = −19, product −665; final C[32][23] = 786,050; 20 global loads vs 100 FMAs vs 200 shared reads; 2,000,000 vs 200,000 word traffic; 100 threads = 3 full warps + 4-thread tail; the 2N³/T traffic model; TILE_WIDTH=10 reuse count. **Do not "fix" any of this arithmetic — it is all internally consistent and correct.**

### index.html — 1 issue (1 ⚠️, cross-page) — audited in the main session (both idx-glo children stalled)

| Location | Current claim (quote) | Verdict | Evidence | Suggested fix |
|---|---|---|---|---|
| `COMPONENTS.sfu` blurb/fact (~L618-619) + TOUR line (~L672) | "at roughly **a quarter of the ALU rate**" / "~1 SFU result per 4 ALU results" | ⚠️ | True for the book's G80/GT200 (2 SFU : 8 SP — the book's own Fig. 4.10) but contradicts hardware.html's "1/8 the FMA rate" for the H100-class SM the same diagram models (16 : 128) | Era-qualify both pages: 1/4 book-era, 1/8 on the modeled H100 SM |

**Verified correct (selection):** "array of highly threaded streaming multiprocessors" (book-verbatim); SPMD ≠ SIMT framing; transparent scalability; tensor cores = Volta 2017; "PCIe gives ~32–64 GB/s; NVLink up to ~900 GB/s" (valid modern range); DRAM "tens of gigabytes at ~3 TB/s, hundreds of cycles away"; the **MRI case-study attribution for SFUs is correct** — book Ch.8's "Step 3. Using Hardware Trigonometry Functions" swaps sin/cos for the SFU `__sin`/`__cos` intrinsics (the earlier suspicion that this belonged to the VMD/rsqrtf chapter was checked and refuted; Ch.9 VMD *also* uses SFU `rsqrtf`).

---

## Cross-page consistency issues

1. **Shared-memory latency:** ~20 cycles (matmul ×3) vs ~30 cycles (hardware ×4, memory model) vs 20–40 (memory table). Pick one ladder (recommend: registers ~1, shared/L1 ~30, L2 ~200–250, DRAM ~500–600) and reference it sitewide.
2. **SFU rate:** index 1/4 vs hardware 1/8 — both right for different eras, neither era-qualified. (Also: the book's own Fig. 4.10 shows 2 SFUs per 8-SP SM, confirming 1/4 as the book-era ratio.)
3. **Register file:** hardware's regfile "~20 cycles" is the same family of error — it contradicts every other page's ~1-cycle register latency.
4. **G80 register count:** memory.html says 16,384 (wrong) while hardware.html correctly says 8,192 — one of them must change (memory's is the error).
5. **Latency of DRAM:** "~10×" (matmul) vs "~16×" (hardware) for the shared-vs-DRAM ratio — flows from issue 1.

---

## Pedagogical quality notes

**Strengths (keep and protect during the 3D rebuild):**
- The **matmul page's live arithmetic** is a model of correctness — every derived number is internally consistent and checkable. This page needs no numeric corrections at all.
- The **then-vs-now framing** (era notes, "(the book)" tags, evolution table, "1st-ed era" flags) is the site's best teaching device — where it's used, it's accurate (e.g., software's "512 in the book's 2008-era hardware", hardware's "Book era vs now" box).
- Simulators with narration (barrier, scheduler, journey, banks) are the right way to teach this material; the color-coding system (violet host, magenta control, cyan memory, amber special) is used consistently.
- Book quotes, where present as quotes, are nearly always verbatim-accurate (warp definition, zero-overhead, Table 5.1, VMD numbers) — the failures are attributions of *analogies/framings* the book never wrote, not misquoted text.

**Systemic risks to fix in the rebuild:**
1. **Fabricated attributions poison trust.** "The book's analogy: four friends…" and "The book's Chapter 5 opens with exactly this problem" are both false. The site's tagline is "grounded in Kirk & Hwu" — every "the book says/analogy/opens with" claim must be greppable in the source text. Rule: *attribute to the book only what can be quoted from it; everything else is the site's own voice.* (This applies doubly to the planned 3D rebuild, where narration text will likely be rewritten fresh.)
2. **Era-mixing is the dominant error mode** (12 of 44 findings). The rebuild should carry the era as **data** (each numeric claim tagged `book-era` / `modern` / `range`), not prose, so the renderer can stamp every number with its chip.
3. **Numeric self-contradictions between pages** (latency ladder, SFU rate, register counts) suggest per-page hand-tuned numbers. The rebuild should define a single **spec sheet object** (G80, GT200, Fermi, Volta, A100, H100) that every page renders from — contradictions then become structurally impossible.
4. **The quiz's `why` text deserves the same rigor as the answers.** Q9 marks the right option but its explanation teaches a different formula. Quiz explanations are the site's last word with the learner — audit them as claims, not as decoration.
5. **"First >1 TFLOPS chip"** and similar sweeping history claims should either cite the book explicitly ("the book calls it…") or be softened; several are generous-with-the-book's-own-rounding.
6. **One number remains unverifiable** (H100 HBM3 physical stack count: 5120-bit interface math says five active stacks; some public sources picture six sites). Either cite NVIDIA's whitepaper precisely or drop the count — never present a contested number as fact.

---

## Child audit sessions (max depth 1, per wave1 rules)

| Session | Model | Scope | Status | Result |
|---|---|---|---|---|
| `audit-sw` | kimi-k3 | software.html | ✅ completed | 42 claims checked; 8 findings (1 wrong, 6 imprecise, 1 unclear) — all merged above |
| `audit-mem` | glm-latest | memory.html | ✅ completed | 191 claims checked; 12 findings (3 wrong, 9 imprecise) — all merged above |
| `audit-ex-2` | glm-latest | execution.html | ✅ completed | 40 claims checked; 4 findings (1 wrong, 3 imprecise) merged. **Note:** its META entry mis-verified the "mall analogy" as book-faithful; direct grep of the fulltext disproves this — the fabrication finding stands |
| `audit-hw`, `audit-mm`, `audit-idx-glo` (wave 1) | mixed | hardware / matmul / index+glossary | ⛔ stalled on empty `step_start` loops (API rate contention), killed — no output | covered by main-session direct audit instead |
| `audit-idx-glo-2` | kimi-k3 | index+glossary retry | ⛔ stalled identically after 2 events, killed | covered by main-session direct audit instead |

Cross-page issues were deduplicated and merged by the main session (SFU rate, latency ladder, register counts each appear once with cross-references).

## Output files

- `docs/content-audit.md` — this report
- `docs/content-fixes.json` — 44 machine-readable fixes: `{page, section, severity (wrong|imprecise|unclear), current, suggested, evidence}`
