// engine/data/evolution.js
//
// "Sixteen years of silicon" — ported VERBATIM from hardware.html
// (the <section id="evolution"> table, lines ~319–401 of the source page).
//
// Shape:
//   EVOLUTION = [ { gpu, product, sub, year, sms, cudaCores, tensorCores,
//                   memoryBandwidth, tdp, bigNewThing }, ... ]   // 7 eras
//   - gpu/product: split from the first <td> ("<strong>G80</strong> · GeForce 8800 GTX").
//   - sub: the faint second line under the GPU name (only G80 & GT200 have one; else '').
//   - sms/cudaCores/tensorCores: the cell's full visible text, including the
//     faint parenthetical hint that lived inside the same <td> (e.g. "128 (8/SM)").
//   - memoryBandwidth: the "Memory · bandwidth" cell, verbatim.
//   - tdp: the TDP cell, verbatim (e.g. "≈155 W").
//   - bigNewThing: the "The big new thing" cell, verbatim.
//
// Column headers (verbatim), the TDP tooltip, and the two float-notes are also
// exported so no content is lost.

export const EVOLUTION_HEADERS = [
  'GPU', 'Year', 'SMs', 'CUDA cores', 'Tensor cores',
  'Memory · bandwidth', 'TDP', 'The big new thing'
];

export const TDP_TOOLTIP =
  'Thermal design power — how much heat the chip must dissipate. The ~2.3× jump from V100 to H100 (300 W → 700 W) is why data-center cooling became the bottleneck.';

export const EVOLUTION_INTRO =
  'Watch the recipe stay constant while the ingredients balloon: every generation is still SMs + schedulers + registers + a fat memory system. The step changes are where the memory hierarchy (Fermi), the lane count (Kepler), and the matrix hardware (Volta) were invented.';

export const EVOLUTION = [
  {
    gpu: 'G80',
    product: 'GeForce 8800 GTX',
    sub: "the book's Ch.1 architecture",
    year: '2006',
    sms: '16',
    cudaCores: '128 (8/SM)',
    tensorCores: '—',
    memoryBandwidth: '768 MB GDDR3 · 86 GB/s',
    tdp: '≈155 W',
    bigNewThing: 'CUDA is born: unified, programmable pipelines; 768 threads/SM; 8,192-entry register file'
  },
  {
    gpu: 'GT200',
    product: 'GeForce GTX 280',
    sub: "the book's reference GPU",
    year: '2008',
    sms: '30',
    cudaCores: '240 (8/SM)',
    tensorCores: '—',
    memoryBandwidth: '1 GB GDDR3 · 141 GB/s',
    tdp: '236 W',
    bigNewThing: 'First chip NVIDIA credits with >1 TFLOPS in the book\'s 3-FLOP/SP count (~933 GFLOPS); standard FP32 peak ~622 GFLOPS; 1024 threads/SM, 8 block slots, 32 warps/SM (book Ch.4); first (tiny) FP64'
  },
  {
    gpu: 'Fermi',
    product: 'GF100 / GTX 480',
    sub: '',
    year: '2010',
    sms: '15 (of 16)',
    cudaCores: '480 (32/SM)',
    tensorCores: '—',
    memoryBandwidth: '1.5 GB GDDR5 · 177 GB/s',
    tdp: '250 W',
    bigNewThing: 'First real cache hierarchy: L1 per SM + unified 768 KB L2; ECC; FP64 at ½ rate'
  },
  {
    gpu: 'Kepler',
    product: 'GK104 / GTX 680',
    sub: '',
    year: '2012',
    sms: '8 SMX',
    cudaCores: '1536 (192/SM)',
    tensorCores: '—',
    memoryBandwidth: '2 GB GDDR5 · 192 GB/s',
    tdp: '195 W',
    bigNewThing: 'The wide "SMX" (192 cores); efficiency focus; the HPC part (Tesla K20) uses the bigger GK110 die, not this GK104'
  },
  {
    gpu: 'Volta',
    product: 'GV100 / Tesla V100',
    sub: '',
    year: '2017',
    sms: '80',
    cudaCores: '5120 (64/SM)',
    tensorCores: '640 (8/SM) — first',
    memoryBandwidth: '16 GB HBM2 · 900 GB/s',
    tdp: '300 W',
    bigNewThing: 'Tensor cores arrive; independent thread scheduling; HBM2'
  },
  {
    gpu: 'Ampere',
    product: 'GA100 / A100',
    sub: '',
    year: '2020',
    sms: '108',
    cudaCores: '6912 (64/SM)',
    tensorCores: '432 (4/SM, 3rd gen)',
    memoryBandwidth: '40/80 GB HBM2e · 1.55–2.0 TB/s',
    tdp: '400 W',
    bigNewThing: 'TF32 tensor mode (transparent speedup for FP32 code); structured sparsity; 192 KB L1/shared'
  },
  {
    gpu: 'Hopper',
    product: 'GH100 / H100 SXM',
    sub: '',
    year: '2022',
    sms: '132 (of 144)',
    cudaCores: '16,896 (128/SM)',
    tensorCores: '528 (4/SM, 4th gen)',
    memoryBandwidth: '80 GB HBM3 · 3.35 TB/s',
    tdp: '700 W',
    bigNewThing: 'FP8 tensor cores; thread-block clusters; TMA (hardware bulk copies); 900 GB/s NVLink'
  }
];
// The Volta "Tensor cores" cell carried an inline tooltip in the source:
export const VOLTA_TENSOR_TOOLTIP =
  'A matrix-multiply unit: executes D = A×B + C over small tiles in one instruction, at FP16/BF16 precision first.';

export const EVOLUTION_NOTES = {
  // float-note (warn): "Tensor cores post-date the book"
  tensorPostDateBook:
    'Kirk & Hwu 1st ed. (2010) describes the GT200: 30 SMs, 240 streaming processors, GDDR3 at 141 GB/s (the book rounds to ~150) — no tensor cores, no L2, no HBM. Everything from Volta onward was verified against NVIDIA\'s datasheets and whitepapers. But note what didn\'t change: an H100 is still "an array of highly threaded streaming multiprocessors" plus the fattest memory system the era allows.',
  // float-note (tip): "The growth engine is replication"
  growthEngine:
    'From GT200\'s 240 cores to H100\'s 16,896: a ~70× compute increase, at roughly the same architecture per core. The blueprint you explored above is the reason GPUs scaled when CPUs hit the power wall: when your recipe is "stamp down another SM," scaling is a floorplan problem, not an invention problem.'
};
