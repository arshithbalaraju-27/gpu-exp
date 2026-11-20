# narrative-sources.md — S4 (tree-narrative) source ledger

Companion to `engine/data/tree-narrative.js`. Records (A) how every accepted
correction from `docs/content-fixes.json` was applied to `engine/data/**`,
(B) the one place S4 overrode the audit with book evidence, (C) per-role
sources for the WHY narrative, and (D) the honest spot-checks against
`cudabook-fulltext.txt` (Kirk & Hwu, *Programming Massively Parallel
Processors*, 1st ed. — line anchors cite that file).

Convention in `tree-narrative.js` sources: `Kirk&Hwu Ch.N Lxxxx–yyyy` =
book line anchors; `site: …` = the corrected data modules / HTML pages;
`modern (post-book)` = facts the 1st edition predates (tensor cores, NVLink,
HBM, L2, Fermi+ limits), never invented numbers.

---

## A. Correction mapping (fix id → status)

All 44 entries of `docs/content-fixes.json` were mapped onto the data modules
(the `engine/data/**` mirrors of page content). None targeted page-only DOM
without a data counterpart — every fix had a home here.

| # | Page / claim | Where applied | Status |
|---|---|---|---|
| 1 | glossary GT200: 960 GB/s → ~150 GB/s vs 8 GB/s | glossary-data.js (GT200 x) | applied |
| 2 | glossary HBM/DRAM: 960 → ~150 GB/s (~10× CPU) | glossary-data.js (HBM/DRAM x) | applied |
| 3 | glossary PCIe: ~86 vs ~8 GB/s (G80); ~150 vs 8 (~19×, GT200) | glossary-data.js (PCIe x) | applied |
| 4 | glossary L1/L2: Fermi+ share SRAM; GT200 dedicated 16 KB, no L1 | glossary-data.js (L1/L2 x) | applied |
| 5 | glossary FMA: N³ FMAs (2N³ FLOPs) | glossary-data.js (FMA x) | applied |
| 6 | glossary register file: hundreds of KB/SM (256 KB H100, 32 KB G80) | glossary-data.js (register file d) | applied |
| 7 | glossary Volta/H100: fifteen → fourteen years | glossary-data.js (Volta/H100 x) | applied |
| 8 | glossary halo cells: 8³=216 useful / 11³=729 (Ch.12.2) | glossary-data.js (halo cells x) | applied |
| 9 | glossary dispatch unit: 4-stage pipeline = site's modern gloss | glossary-data.js (dispatch unit x) | applied |
| 10 | glossary QUIZ[9] "2N³/T": T = tile width (+ data-port a:0→a:2 bug) | glossary-data.js (QUIZ[9]) | applied (port bug fixed: a now 2) |
| 11 | hardware NVLink: 14× PCIe Gen5 x16 (64 GB/s/dir) | encyclopedia.js (nvlink f[0]) | applied |
| 12 | hardware memctrl: 7/8 of a 32-byte sector (31/32 of the line) | encyclopedia.js (memctrl f[2]) | applied |
| 13 | hardware regfile latency: ~1 cycle | encyclopedia.js (regfile lat) | applied |
| 14 | hardware evolution GT200: book credits >1 TFLOPS (~933 GFLOPS by its spec math) | evolution.js (GT200 bigNewThing) | applied |
| 15 | hardware HBM: drop "six stacks" claim (keep 3.35 TB/s, 24×) | encyclopedia.js (hbm f[0]) | applied |
| 16 | hardware HBM: 30,000 → ~270,000 resident threads on H100 | encyclopedia.js (hbm f[2]) | applied |
| 17 | hardware SFU: era-split 1/4 (G80/GT200, Fig 4.10 2:8 SP) vs 1/8 (H100-class) | encyclopedia.js (sfu f[1]) + index #44 | applied |
| 18 | software SSTEPS[2]: host enqueues, async | software-content.js (MEMORY_SEQUENCE[2]) | applied |
| 19 | software bus-tax: Ch.5 CGMA analogy, not "opens with this problem" | software-content.js (NOTES[5]) | applied |
| 20 | software gridDim: CC 3.0+ vs book-era 65,535² 2-D | software-content.js (LIMITS[1]) | applied |
| 21 | software SPMD quote: threadIdx.x then .y; quote keeps ".x and .y" | software-content.js (EXTRA SPMD) | applied |
| 22 | software streams: pinned-host-memory caveat | software-content.js (EXTRA streams) | applied |
| 23 | software .cu = ANSI C + CUDA extensions | software-content.js (SOFTWARE_REGIONS.incl) | applied |
| 24 | software PTX: SASS of any GPU at least as new as target arch | software-content.js (NOTES[2] data-tip) | applied |
| 25 | software .lead: Ch.3 running example is matmul | software-content.js (EXTRA anatomy lead) | applied |
| 26 | execution Block row: 512 threads (1st ed); 1024 = Fermi | execution-content.js (ENTITY_TABLE) | applied |
| 27 | execution mall analogy "fabricated" | execution-content.js (BARRIER_PHASES intro) | **OVERRIDDEN — kept** (see §B) |
| 28 | execution zero-overhead flip side (fewer resident blocks; rejected only if one block cannot fit) | execution-content.js (RECAP_CARDS) | applied |
| 29 | execution LAT=20: keep as animation scale, annotate real 200–600 | execution-content.js (EXPERIMENTS ×2) | applied (annotation added) |
| 30 | execution issue rate: 4 clk/warp instr on GT200, 1/clk Fermi+ | execution-content.js (heroFlow + 2× issue sentence) | applied |
| 31 | memory registers: 8192 (32 KB) G80; 16384 (64 KB) GT200 | memory-content.js (LEVELS.reg.capC) | applied |
| 32 | memory coalescing footnote: G80-only strict rule; GT200 (1.3) relaxed | memory-content.js (NOTES historical footnote) | applied |
| 33 | memory G80 year: 2006 | memory-content.js (TRAFFIC_CALC.g80) | applied |
| 34 | memory banks: 32 banks Fermi+; 16 banks + half-warp on G80/GT200 (Table B.1) | memory-content.js (BANK_CONFLICT.conflictNarration) | applied (era note on the narration string) |
| 35 | memory VMD padding: row length multiple of 128 (8×16) → 128×112 | memory-content.js (VMD body) | applied |
| 36 | memory VMD result: energygrid[] read moved to end, saving 8 registers | memory-content.js (VMD body) | applied |
| 37 | memory journey: ~19,400 → ~19,500 cycles | memory-content.js (modelNote) | applied |
| 38 | memory pyramid: capacity tens of millions ×, trip ~600× | memory-content.js (NOTES pyramid) | applied |
| 39 | memory texture = site's modern addition; constant = book Ch.5 | memory-content.js (hierarchy lead + LEVELS.texture.desc) | applied |
| 40 | memory 128-byte-segment rule dated Fermi+ (G80 rule stricter) | memory-content.js (coalescing lead) | applied |
| 41 | memory local memory: uncached G80/GT200; cached Fermi+ | memory-content.js (SCOPE_TABLE Local row + LEVELS.reg.desc spill note) | applied |
| 42 | memory constant: ≈ register speed; load still issues | memory-content.js (LEVELS.constant latN + desc) | applied |
| 43 | matmul shared latency: ~20 → ~30 cycles; ~10× → ~16× vs DRAM | matmul-content.js (5 sites: 2× phase why/hw, trafficRows, 2× tooltip) | applied (matmul arithmetic untouched) |
| 44 | index SFU: era-qualify 1/4 vs 1/8; keep MRI sentence | blueprint.js (sfu blurb + fact + TOUR say) | applied (MRI sentence kept) |

Cross-page latency ladder was also standardized where the mission requires it:
shared memory now reads **~30 cycles** in `memory-content.js` (model, scope
table, pyramid caption) and `matmul-content.js`; registers stay **~1 cycle**
(`memory-content.js`, `encyclopedia.js` regfile card).

Sanity greps after the pass (`engine/data/*.js`, all zero matches):
`960 GB/s`, `31/32 of a sector`, `up to 1024 threads (1st-ed`, `megabytes per
SM`, `fifteen years`, `2N³ of them`, `across six stacks`, `~20-cycle loads`,
`Fast (~20 cycles)`.

---

## B. Override: the mall/barrier analogy is genuine book content

`docs/content-audit.md` finding #2 claims the barrier "mall analogy" (four
friends, one car) is fabricated because a grep found "no mall/friends/shopping/
car passage". **The audit is wrong** — its grep failed on a line-break split
(`four friends\ngo to a shopping mall`). Direct reading of
`cudabook-fulltext.txt` **L3029–3039** (Ch. 4.3, Synchronization and Transparent
Scalability) finds the analogy verbatim:

> "assume that four friends go to a shopping mall in a car. They can all go to
> different stores to buy their own clothes... barrier synchronization is needed
> before they leave the mall. They have to wait until all four friends have
> returned to the car before they can leave."

The mission directive settles it: *"the mall analogy is GENUINE book content …
do not remove it."* So fix #27 is **not applied**: `execution-content.js`
(BARRIER_PHASES, phase "intro") keeps the mall analogy and its "The book's
analogy" attribution. The corresponding test asserts both the analogy and this
documentation (`tests/tree-narrative.test.js`).

---

## C. Per-role sources (what each WHY is grounded in)

| Role | Book anchors (cudabook-fulltext.txt) | Site / modern facts used |
|---|---|---|
| gpu-package | Ch.1 L707, L731, L855–863 | hardware.html die; HBM 3.35 TB/s (modern) |
| host-interface | Ch.1 L861–867 | software.html#sequence; NVLink (modern) |
| pcie-bridge | Ch.1 L861–867 | glossary PCIe (corrected) |
| nvlink-ports | — (book predates NVLink) | hardware.html NVLink card (14× figure); modern |
| copy-engine | Ch.1 L863–864 | hardware.html copy card; streams pinned-memory caveat |
| command-processor | §4.3 L3085–3100; §4.2 L3109–3128 | execution-content zero-overhead flip side; GigaThread name = modern |
| gpc | Ch.4 L3109–3113 (SM repeat) | spec §1.3; GPC taxonomy modern |
| raster-engine | Ch.2 (graphics history) | hardware.html die tour |
| sm | Ch.4 L3194–3206; Ch.6.4 L4685–4695, L4620–4671 | execution.html#recap; H100 64 warps modern |
| warp-scheduler | Ch.4 L3142–3163, L3213; Ch.6.4 L4685 | execution-content scheduler (4-clk GT200 issue) |
| dispatch-unit | Fig 4.10 ~L3175–3185 | glossary dispatch (marked site gloss) |
| register-file-segment | Ch.4 L3213; Ch.5 L3898; Ch.6.4 L4620–4671; Table B.1 L9404 | memory-content registers (8192/16384 era-split); H100 256 KB modern |
| register-banks | Ch.4 L3162 (32-lane issue implies banking) | hardware.html SM deep-dive |
| shared-mem-l1 | Ch.5 L3348–3371 (CGMA 21.6 of 367); L3879–3882 (345.6 GFLOPS) | matmul-content (~30-cycle latency); memory-content |
| shared-mem-banks | Table B.1 L9405–9406 (16 KB shared, 16 banks) | memory-content BANK_CONFLICT (32 banks Fermi+ note) |
| instruction-cache | Fig 4.10 ~L3177 (Instruction L1) | hardware.html icache card |
| constant-cache | Ch.8 L6157–6176 ("almost as efficient as registers"), L6197 footnote; Ch.5 L3505–3510; Table B.1 L9407 | memory-content LEVELS.constant (corrected) |
| partition | Fig 4.10; Ch.6.4 L4685 | spec §1.3; modern partition layout |
| fp32-row | Ch.1 L870–876 (128 SPs, MAD+MUL, >500 GFLOPS) | "no branch prediction" = design inference (book silent), marked |
| warp | Ch.4 L3142–3163, L4063–4076; Table B.1 L9401–9413 | execution-content ENTITY_TABLE |
| int32-row | — | hardware.html int32 card; modern dedicated row |
| tensor-core | Ch.5 L3879–3882 (software tiling the hardware froze) | modern (post-book): Volta 2017+ |
| sfu | Ch.1 L875–876; Fig 4.10 L3182 (2 SFU); Ch.8 L6314–6318 (MRI __sin/__cos) | encyclopedia/blueprint era-split rates (1/4 vs 1/8) |
| ld-st | Ch.6 L4363–4384 (coalescing) | memory-content journey (30 vs ~19,500 cycles) |
| fp64 | Ch.1 L811–812, L1806 | evolution.js "first (tiny) FP64"; modern FP64 rows |
| crossbar-noc | — | hardware.html crossbar; modern NoC (book silent on topology) |
| noc-sm-ports | — | spec §1.3; modern |
| noc-l2-ports | — | spec §1.3; modern |
| l2-slice | Ch.5 L3326 (hundreds of cycles global latency) | memory-content LEVELS.l2 (~200–250); L2 = Fermi+, post-book |
| cache-line | Ch.5–6 (DRAM bursts; L4363–4384) | hardware.html memctrl (7/8 sector, corrected); sector granularity modern |
| memory-controller | Ch.5–6 (burst/row-buffer behavior) | hardware.html memctrl; modern HBM controllers |
| dram-channel | Ch.1 L855–863 (bandwidth vs latency motto), L731 | 1024-bit channels modern |
| hbm-stack | Ch.1 L859–860 (motto) | hardware.html hbm (stack-count claim dropped); HBM post-book |
| hbm-dram-dies | — | hardware.html hbm card; modern HBM construction |
| hbm-interface | — | hardware.html hbm-interface; modern interposer wiring |

---

## D. Spot-checks of narrative claims against the book (honest, 10 claims)

Each claim below was re-verified by reading `cudabook-fulltext.txt` directly:

1. *"warp consists of 32 threads of consecutive threadIdx values"* — **verbatim at L3162**. ✔
2. *"warps are not part of the CUDA specification… the warp is the unit of thread scheduling in SMs"* — **L3142–3145**. ✔ (cited in `warp`)
3. *Zero-overhead thread scheduling* — term coined **L3213**. ✔ (cited in `sm`, `warp-scheduler`, `register-file-segment`)
4. *"In the G80, each instruction takes 4 clock cycles"* + 200-cycle latency → 14 warps — **L4685–4688** (200/(4×4)=14). ✔ (cited in `sm`, `warp-scheduler`)
5. *G80: 8K registers / SM (128 KB)* — **L3898**, Table B.1 **L9404** (8192). ✔ (cited in `register-file-segment`)
6. *Block limited to 512 threads on 1st-ed hardware* — **L2802** ("limited to 512 threads"), Table B.1 **L9400**. ✔ (fix 26 basis)
7. *G80 86.4 GB/s + 8 GB/s host link (4 GB/s each way)* — **L861–865**. ✔ (cited in `host-interface`, `pcie-bridge`)
8. *GT200 ~150 GB/s; "10 times the bandwidth"* — **L731**, **L707**. ✔ (cited in `gpu-package`, `dram-channel`)
9. *Constant memory "almost as efficient as registers"* + footnote that a load still issues — **L6176**, **L6197**. ✔ (cited in `constant-cache`)
10. *VMD case: 291 GFLOPS / 39.5 billion atom evals/s; 100×100 padded to 128×112* — **L7131**, **L7141**. ✔ (basis of fixes 35–36)

Bonus (the override): *four-friends mall barrier analogy* — **L3029–3039**. ✔

One claim was softened after checking: `fp32-row`'s "no branch prediction"
has **no book support** — it is design inference from the area budget, and the
role's sources say so explicitly (`modern (post-book)` marker + "book silent").
