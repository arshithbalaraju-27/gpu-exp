/*
 * Reusable educational content ported verbatim from software.html.
 * Source: /Users/arshith.balaraju/Desktop/gpu-exp-w1-data/software.html
 *
 * Export legend and counts:
 * - SOFTWARE_REGIONS (11): keyed by data-k. Annotation keys intentionally match
 *   ANN: tag = badge text, cls = badge colour class, t = title, d = description;
 *   code = the corresponding visible source-code region from the page.
 * - NVCC_STEPS (7): t = title, d = description, n = pipeline node IDs lit.
 * - MEMORY_SEQUENCE (5): t = code line, d = explanation narration.
 * - QUALIFIERS (4): qualifier, runsOn, callableFrom, rules; descriptive cells
 *   retain the source's inline HTML.
 * - BUILTINS (4): name, type, description; type retains the source table's
 *   otherwise-unrequested Type column so no table content is lost.
 * - LIMITS (5): limits/constraints statements; the first two join each stat's
 *   adjacent value and label without changing their wording.
 * - NOTES (6): note/callout inner prose, retaining source HTML and entities.
 * - EXTRA (105): remaining static prose, diagram/table support text, formulas,
 *   and complete fixed interaction-narration strings, in page order.
 *
 * HTML-bearing strings are data only. Plain code fields contain the visible
 * code text (for example < and &), while HTML source entities in HTML-bearing
 * strings remain literal (for example &lt; and &amp;).
 */

export const SOFTWARE_REGIONS = {
  incl: {
    tag: "HOST",
    cls: "violet",
    t: "Plain C — nothing GPU yet",
    d: "A .cu file is ANSI C plus a small set of CUDA extensions. The plain C parts (these includes, main(), malloc) go straight to the host compiler; nvcc just passes them through. CUDA is C plus extensions, not a new language.",
    code: `#include <stdlib.h>
#include <stdio.h>`
  },
  gq: {
    tag: "KERNEL",
    cls: "green",
    t: "__global__ — the kernel declaration",
    d: "This marks the function as a kernel: it executes on the device, is launched from the host, and must return void. One launch runs thousands of copies of this function — one per thread — each with its own blockIdx and threadIdx.",
    code: `__global__ void
VecAddKernel(float* Ad, float* Bd, float* Pd, int n)`
  },
  idx: {
    tag: "KERNEL",
    cls: "green",
    t: "The indexing heart of CUDA",
    d: "Every thread computes its own global element index from built-in variables — this single line replaces the outer loop of the sequential version. The guard (i < n) protects against the grid rounding up past the end of the array.",
    code: `{
    int i = blockIdx.x * blockDim.x + threadIdx.x;
    if (i < n) Pd[i] = Ad[i] + Bd[i];
}`
  },
  hdecl: {
    tag: "HOST",
    cls: "violet",
    t: "Host-side declarations",
    d: "Ordinary C so far: n elements, three host arrays (A, B, P) and three device pointers (Ad, Bd, Pd). The trailing d is the book’s convention for pointers into device memory.",
    code: `int main(int argc, char** argv)
{
    int n = 64;
    float *A, *B, *P;      // host arrays
    float *Ad, *Bd, *Pd;   // device arrays
    int size = n * sizeof(float);`
  },
  mm: {
    tag: "HOST",
    cls: "violet",
    t: "Standard malloc on the host",
    d: "Allocate and fill input arrays exactly as in any C program. The GPU has not been touched yet.",
    code: `    A = (float*)malloc(size);
    B = (float*)malloc(size);
    P = (float*)malloc(size);
    // ... fill A and B on the host ...`
  },
  cm: {
    tag: "MEMORY",
    cls: "cyan",
    t: "cudaMalloc — allocate on the device",
    d: "Reserves size bytes in the device’s global memory (VRAM). Unlike C malloc it takes the address of your pointer and writes the device address into it, freeing its return value to report errors.",
    code: `    cudaMalloc((void**)&Ad, size);
    cudaMalloc((void**)&Bd, size);
    cudaMalloc((void**)&Pd, size);`
  },
  h2d: {
    tag: "MEMORY",
    cls: "cyan",
    t: "cudaMemcpy — host to device",
    d: "Inputs ride the bus: host DRAM into device global memory, direction given by cudaMemcpyHostToDevice. The GPU cannot reach into host memory (in the classic model) — the copy is explicit.",
    code: `    cudaMemcpy(Ad, A, size, cudaMemcpyHostToDevice);
    cudaMemcpy(Bd, B, size, cudaMemcpyHostToDevice);`
  },
  cfg: {
    tag: "CONTROL",
    cls: "magenta",
    t: "dim3 — describing the grid",
    d: "dimBlock says 8 threads per block; dimGrid says how many blocks. The (n + x - 1) / x form rounds up so the grid always covers every element — which is why the kernel needs the i < n guard.",
    code: `    dim3 dimBlock(8);
    dim3 dimGrid((n + dimBlock.x - 1) / dimBlock.x);`
  },
  launch: {
    tag: "CONTROL",
    cls: "magenta",
    t: "The launch — <<<grid, block>>>",
    d: "The strangest line in the file: between the function name and its arguments, the execution configuration tells the runtime to create dimGrid blocks of dimBlock threads each. Control returns immediately; the kernel runs asynchronously on the device.",
    code: `    VecAddKernel<<<dimGrid, dimBlock>>>(Ad, Bd, Pd, n);`
  },
  d2h: {
    tag: "MEMORY",
    cls: "cyan",
    t: "cudaMemcpy — device to host",
    d: "Bring the results home before reading them. If you forget this and read P right after the launch, P is uninitialised — host memory the kernel never wrote (nothing is stale; there was never a fresh value). The copy is also the point where host code waits for the device.",
    code: `    cudaMemcpy(P, Pd, size, cudaMemcpyDeviceToHost);`
  },
  free: {
    tag: "MEMORY",
    cls: "cyan",
    t: "Free both worlds",
    d: "cudaFree returns VRAM to the device — plain free() cannot do that. Forgetting it leaks device memory for the life of the process.",
    code: `    cudaFree(Ad); cudaFree(Bd); cudaFree(Pd);
    free(A); free(B); free(P);
    return 0;
}`
  }
};

export const NVCC_STEPS = [
  {
    t: "One file, two worlds",
    d: "hello.cu is ordinary C with a few extensions. Host code (main, malloc, printf) and device code (__global__ / __device__ functions) sit side by side in the same source.",
    n: ["pn-src"]
  },
  {
    t: "nvcc splits it by qualifier",
    d: "The CUDA compiler driver reads the whole file and routes each function by its declaration: kernels and device functions head down the device path; everything else goes to the host path.",
    n: ["pn-nvcc"]
  },
  {
    t: "Host path: your own C compiler",
    d: "main() and friends are handed to the system compiler (gcc / clang / cl). The output is plain CPU object code — nothing GPU about it.",
    n: ["pn-hcode", "pn-hcc", "pn-hobj"]
  },
  {
    t: "Device path: C → PTX",
    d: "Kernel code is first compiled to PTX, a virtual instruction set for an idealized GPU. PTX reads like assembly but is portable across GPU generations.",
    n: ["pn-dcode", "pn-ptx"]
  },
  {
    t: "PTX → SASS → cubin",
    d: "The PTX assembler (PTXAS) lowers PTX to SASS — real machine code for one concrete GPU architecture (like sm_70) — and packs it into a cubin binary.",
    n: ["pn-sass", "pn-cubin"]
  },
  {
    t: "Link everything",
    d: "The cubin plus a copy of the PTX are bundled into a fatbin. The host linker stitches CPU object code and the fatbin into a single executable.",
    n: ["pn-fatbin", "pn-link", "pn-exe"]
  },
  {
    t: "Run — and maybe JIT",
    d: "At load time, if the embedded cubin matches the installed GPU it runs directly; otherwise the driver just-in-time compiles the embedded PTX. Your program uses the friendly runtime API (cudaMalloc…) which sits on top of the lower-level driver API (cuModuleLoad…).",
    n: ["pn-exe"]
  }
];

export const MEMORY_SEQUENCE = [
  {
    t: "cudaMalloc((void**)&Ad, size)",
    d: "The host asks the device to reserve room in its global memory (VRAM). The pointer Ad lives in host code but points into device memory — the host must never dereference it."
  },
  {
    t: "cudaMemcpy(Ad, A, size, cudaMemcpyHostToDevice)",
    d: "Input data rides the bus: host DRAM → device global memory over PCIe / NVLink. This is the bandwidth tax you pay for every byte the GPU needs."
  },
  {
    t: "VecAddKernel<<<dimGrid, dimBlock>>>(Ad, Bd, Pd, n)",
    d: "The launch. The host enqueues the grid of blocks and threads on the device and continues immediately (the kernel runs asynchronously) — every thread runs the kernel on data already sitting in global memory."
  },
  {
    t: "cudaMemcpy(P, Pd, size, cudaMemcpyDeviceToHost)",
    d: "Results come home: device → host. In the classic model the GPU cannot write into host memory by itself — the copy back is explicit."
  },
  {
    t: "cudaFree(Ad); cudaFree(Bd); cudaFree(Pd);",
    d: "Give the VRAM back. Forgetting this leaks device memory — the host’s free() won’t touch it."
  }
];

export const QUALIFIERS = [
  {
    qualifier: "__global__",
    runsOn: `<span class="green">device</span>`,
    callableFrom: `<span class="violet">host</span> (the launch)`,
    rules: `The <strong>kernel</strong>. Must return <code>void</code>. One call generates a whole grid of threads, each executing the function.`
  },
  {
    qualifier: "__device__",
    runsOn: `<span class="green">device</span>`,
    callableFrom: `<span class="green">device</span> (kernels &amp; other device functions)`,
    rules: `Helper code for kernels. The 2008 model forbade recursion and indirect calls through pointers here; since Fermi they work with relocatable device code (<code>-rdc=true</code>), at a cost.`
  },
  {
    qualifier: "__host__",
    runsOn: `<span class="violet">host</span>`,
    callableFrom: `<span class="violet">host</span>`,
    rules: `Plain old C — and the <strong>default</strong> when you write no qualifier, so ported CPU code just works.`
  },
  {
    qualifier: "__host__ __device__",
    runsOn: `<span class="violet">host</span> <em>and</em> <span class="green">device</span>`,
    callableFrom: "both sides",
    rules: `Compiles <strong>two versions</strong> of the same source — handy for shared math helpers.`
  }
];

export const BUILTINS = [
  {
    name: "threadIdx",
    type: "uint3",
    description: `“My coordinates inside my block” — <code>.x .y .z</code>, each in <code>[0, blockDim)</code>.`
  },
  {
    name: "blockIdx",
    type: "uint3",
    description: `“My block's coordinates in the grid” — each in <code>[0, gridDim)</code>.`
  },
  {
    name: "blockDim",
    type: "dim3",
    description: `“How many threads my block holds” — identical for every block in the grid.`
  },
  {
    name: "gridDim",
    type: "dim3",
    description: `“How many blocks the whole grid holds.”`
  }
];

export const LIMITS = [
  "1024 threads per block (512 in the book's 2008-era hardware)",
  "2³¹−1 blocks in gridDim.x (y/z: 65,535) — modern compute capability 3.0+; book-era GPUs: 65,535 in every dimension, 2D grids only",
  `Big grids are normal: the book notes a grid typically has <em>thousands to millions</em> of lightweight threads per launch.`,
  "All blocks in a grid are the same size — the hardware depends on it.",
  "demo caps grids at 8×8 blocks and blocks at 8×8 threads (64 blocks, 64 threads/block) — real blocks hold up to 1024"
];

export const NOTES = [
  `<strong>The two memories are separate</strong> In the classic model (Kirk &amp; Hwu, Ch. 3), the host cannot dereference a device pointer and vice versa. Every byte the GPU works on must be explicitly copied over the bus, and every result explicitly copied back. The arrows in this diagram <em>are</em> the programming model.`,
  `<strong>cudaMalloc is not malloc</strong> C's <code>malloc()</code> returns the pointer; CUDA's <code>cudaMalloc()</code> takes the <em>address of</em> your pointer (<code>(void**)&amp;Ad</code>) and writes the device address into it — so its return value is free to report errors instead. And <code>free()</code> will not release VRAM: forgetting <code>cudaFree()</code> leaks device memory.`,
  `<strong>PTX is insurance; SASS is the real thing</strong> <span class="term" data-tip="PTX — Parallel Thread Execution: NVIDIA's virtual instruction set. A hardware-independent assembly-like format that can be compiled to the real instruction set (SASS) of any GPU at least as new as its target architecture — this is what lets one binary survive GPU generations you never compiled for.">PTX</span> lets one binary survive GPU generations you never compiled for: at load time, if the embedded <span class="term" data-tip="cubin — compiled SASS for one compute capability (e.g. sm_70). Forward-compatible within that major version (sm_70 runs on sm_75), not across majors.">cubin</span> doesn't match the installed GPU, the driver <strong>just-in-time compiles the PTX</strong> for you. Your code talks to the friendly <em>runtime API</em> (<code>cudaMalloc…</code>); underneath sits the lower-level <em>driver API</em> (<code>cuModuleLoad…</code>) that actually loads cubins.`,
  `<strong>SPMD ≠ SIMD</strong> In <em>SPMD</em> (single program, multiple data), every processing unit runs the same <em>program</em> but not necessarily the same <em>instruction</em> at the same instant — threads can take different branches. In <em>SIMD</em>, all units execute the identical instruction at every clock. CUDA's programming model is SPMD; the SIMD-ness happens later, hidden inside warps.`,
  `<strong>Threads are software</strong> The hardware never sees “thread 5007”. It sees <em>warps</em> — groups of 32 threads it schedules and executes together. How blockIdx/threadIdx become warps, and what that costs you, is the whole story of the next page: <a href="execution.html">how a kernel actually runs →</a>`,
  `<strong>The bus is the tax</strong> Every H2D/D2H arrow crosses PCIe or NVLink. A kernel that moves 8&nbsp;MB to add 8&nbsp;MB of numbers spends most of its time waiting on the bus, not computing. The book's Chapter 5 makes the analogous argument one level down — limited global-memory bandwidth forces reuse strategies (the CGMA ratio) — and GPU programming performance is largely the art of amortizing data movement.`
];

export const EXTRA = [
  // Document title, hero, and host/device diagram.
  "The Code — CUDA Programming Model · GPU Explorer",
  "One program, two worlds",
  `CUDA is <strong>ANSI C plus a small set of extensions</strong>. One program lives in two places at once: the <span class="violet"><strong>host</strong></span> — your CPU — allocates memory, moves data, and launches work; the <span class="green"><strong>device</strong></span> — the GPU — executes a single <em>kernel</em> function across thousands of lightweight threads. This page walks that idea from source code down to the launch itself.`,
  "HOST — CPU",
  "runs main() · orchestrates",
  "host memory (DRAM)",
  "malloc · free",
  "cudaMalloc · cudaMemcpy · launch",
  "DEVICE — GPU",
  "executes kernels · massively parallel",
  "device global memory (VRAM)",
  "cudaMalloc · cudaFree",
  "grid of thread blocks × threads",
  "cudaMemcpy H2D",
  "cudaMemcpy D2H",
  "PCIe ×16 / NVLink",
  "kernel launch — VecAddKernel&lt;&lt;&lt;grid, block&gt;&gt;&gt;(args)",

  // Annotated .cu file and API legend.
  "Anatomy of a <code>.cu</code> file",
  `A complete CUDA program, in the style of Kirk &amp; Hwu's Chapter 3 (whose running example is matrix multiplication) — vector addition, one thread per element. The trailing <code>d</code> on <code>Ad</code>, <code>Bd</code>, <code>Pd</code> is the book's convention: these pointers live in host code but point into <em>device</em> memory. <strong>Hover or click any highlighted region</strong> to dissect it.`,
  "Hover or click a highlighted region in the code — or a role in the legend below.",
  "API legend — who does what",
  `<b>cudaMalloc((void**)&amp;d, size)</b>`,
  "allocate on the device (VRAM)",
  `<b>cudaMemcpy(d, h, sz, HostToDevice)</b>`,
  "copy host → device",
  `<b>Kernel&lt;&lt;&lt;grid, block&gt;&gt;&gt;(…)</b>`,
  "launch — create the grid of threads",
  `<b>cudaMemcpy(h, d, sz, DeviceToHost)</b>`,
  "copy device → host",
  `<b>cudaFree(d)</b>`,
  "free device memory",
  `<b>__global__ void Kernel(…)</b>`,
  "the code that runs on the GPU",

  // Pipeline lead and diagram nodes.
  "From <code>.cu</code> to executable — the nvcc pipeline",
  `You compile with <code>nvcc hello.cu -o hello</code>, but a lot happens inside. The CUDA compiler driver <strong>splits your file by function qualifier</strong>, compiles each half with the right tools, and glues everything into one binary. Step through it.`,
  "nvcc compilation pipeline",
  "hello.cu",
  "one file: host + device code mixed",
  "nvcc",
  "CUDA compiler driver — splits by qualifier",
  "host path",
  "host code",
  "main(), plain C, __host__ functions",
  "system C compiler",
  "gcc / clang / cl, already on your machine",
  "CPU object code",
  "ordinary .o — nothing GPU about it",
  "device path",
  "device code",
  "__global__ and __device__ functions",
  "PTX",
  "virtual GPU instruction set — portable assembly",
  "SASS",
  "real machine code, via the PTX assembler (PTXAS)",
  "cubin",
  "SASS for one compute capability (sm_70 — runs on sm_75)",
  "fatbin",
  "cubin + a copy of the PTX, embedded",
  ".o",
  "host objects",
  "host linker",
  "ties it all together",
  "hello",
  "executable: CPU code + GPU binary inside",

  // Qualifiers, launch anatomy, dim3, and limits supporting prose.
  "Three qualifiers and a launch",
  `CUDA extends C function declarations with three keywords (Kirk &amp; Hwu, Fig. 3.12). They tell <code>nvcc</code> — and you — <strong>where a function runs and who may call it</strong>.`,
  "The launch: anatomy of <code>&lt;&lt;&lt;grid, block&gt;&gt;&gt;</code>",
  `Between the kernel's name and its normal C arguments sits CUDA's strangest-looking syntax — the <strong>execution configuration</strong>. It says how many blocks to create, and how many threads each block gets.`,
  `VecAddKernel<span class="magenta">&lt;&lt;&lt;</span> <span class="magenta">dimGrid</span>, <span class="magenta">dimBlock</span> <span class="magenta">&gt;&gt;&gt;</span>(<span class="cyan">Ad, Bd, Pd, n</span>);`,
  `<b>VecAddKernel</b> — kernel name: the <code>__global__</code> function that runs on the device.`,
  `<b>dimGrid</b> — how many blocks in the grid (first config argument).`,
  `<b>dimBlock</b> — how many threads per block (second config argument).`,
  `<b>(Ad, Bd, Pd, n)</b> — normal C arguments, identical for every thread.`,
  `<span class="badge magenta">dim3</span> Dimensions as values`,
  `dim3 dimGrid(bx, by);    // blocks:   bx × by   (z = 1 by default)
dim3 dimBlock(tx, ty);   // threads:  tx × ty per block

MatrixMulKernel&lt;&lt;&lt;dim3(bx, by), dim3(tx, ty)&gt;&gt;&gt;(Md, Nd, Pd, Width);
// raw ints work too — the runtime converts:
VecAddKernel&lt;&lt;&lt;nBlocks, 256&gt;&gt;&gt;(Ad, Bd, Pd, n);`,
  `<code>dim3</code> is a tiny struct with <code>.x .y .z</code> (unsigned). The book's Fig. 3.14 declares <code>dim3 dimGrid(128, 1, 1)</code> and <code>dim3 dimBlock(32, 1, 1)</code> — a 1D grid — then launches <code>MatrixMulKernel&lt;&lt;&lt;dimGrid, dimBlock&gt;&gt;&gt;(…)</code>; the 16×16 block is the Ch. 5 tiling (<code>TILE_WIDTH</code>), not Ch. 3.`,

  // Grid configurator, formulas, and fixed interaction narration.
  "The grid configurator",
  `Threads live in a <strong>two-level hierarchy</strong>: a grid of blocks, each block a batch of threads. Pick a problem shape, dial in <code>gridDim</code> and <code>blockDim</code>, and watch the machine you just described. Hover a block to see its <code>blockIdx</code>; hover a thread to see its <code>threadIdx</code> and the element it computes.`,
  "1 thread = 1 element",
  "1D · vector add",
  "2D · image",
  "i&nbsp;= blockIdx.x * blockDim.x<br>&nbsp;&nbsp;&nbsp;&nbsp;+ threadIdx.x",
  "col = blockIdx.x * blockDim.x<br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; + threadIdx.x<br>row = blockIdx.y * blockDim.y<br>&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; + threadIdx.y",
  "1D: <b>i = blockIdx.x * blockDim.x + threadIdx.x</b> — hover blocks and threads, then try the challenge.",
  "2D: separate formulas for <b>col</b> and <b>row</b> — hover a thread to see which element it computes.",
  "Hover a <b>block</b> to see its blockIdx; hover a <b>thread</b> to see its threadIdx and the element it computes. Then try the reverse-lookup challenge →",
  "idle — press start, then find who computes the target element",
  "1) click the block that computes it",
  "2) now click the exact thread inside the highlighted block",
  "solved ✓ — press for a new target",
  "Pick the thread inside the <b>highlighted block</b>.",
  " Hint: threadIdx = element index % blockDim.",
  "✗ Not that thread — it computes a different element. Try again.",

  // SPMD, built-ins supporting prose, and modern CUDA fold.
  "SPMD — one program, many data",
  `Every thread in the grid runs <strong>the same kernel</strong>. There is no per-thread code, no scheduler in your program. What differs between threads is only the values they read from four built-in variables — their coordinates in the hierarchy. From those coordinates, each thread works out which piece of the data is <em>its</em> problem.`,
  `In the book's words: the outer two loop levels are now replaced with the grid of threads — the loop counters <code>i</code> and <code>j</code> are replaced by <code>threadIdx.x</code> and <code>threadIdx.y</code> (the book's own Thread(2,3) example maps x to columns and y to rows), and “the CUDA threading hardware generates all of the threadIdx.x and threadIdx.y values for each thread.”`,
  "Beyond the 2010 book: unified memory &amp; streams (modern CUDA in two minutes)",
  `<strong>Unified memory</strong> — <code>cudaMallocManaged(&amp;ptr, size)</code> gives you one pointer valid on <em>both</em> host and device; pages migrate automatically (and can be hinted ahead with <code>cudaMemPrefetchAsync</code>). The mental model on this page (two separate memories, explicit copies) is still what happens under the hood — unified memory just does the copying for you.`,
  `<strong>Streams</strong> — the classic sequence below is strictly serial. <code>cudaMemcpyAsync</code> requires a stream argument (pass <code>0</code> for the default stream), and kernel launches take an optional one (<code>Kernel&lt;&lt;&lt;grid, block, 0, stream&gt;&gt;&gt;(…)</code>), letting copies overlap computation across multiple streams — essential for keeping the PCIe bus busy while the GPU computes. One caveat: overlap needs pinned (page-locked) host memory (<code>cudaMallocHost</code>/<code>cudaHostAlloc</code>); copies from ordinary pageable memory degrade to synchronous.`,

  // Five-beat memory sequence supporting prose and diagram caption.
  "The five-beat rhythm of every CUDA program",
  `Strip away the details and classic CUDA host code is always the same song: <strong>allocate → copy in → launch → copy out → free</strong>. Step through it and watch the data move between the two memories.`,
  "Memory API sequence",
  "global memory (VRAM)",
  "every thread runs the kernel",

  // Source attribution and next-page footer.
  `Built for learning · concepts grounded in Kirk &amp; Hwu, PPMP 1st ed. · next: <a href="execution.html">how a kernel actually runs →</a>`
];
