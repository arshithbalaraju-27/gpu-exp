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
// This file is OWNED by stream S4 (tree-narrative). S4's first task: apply the 43
// audited corrections from docs/content-fixes.json to engine/data/**, then write
// the full prose for every role below against the corrected data + cudabook-fulltext.txt.
// Until then these entries are stubs (what filled, why empty) — the detail panel
// renders a graceful "narrative in progress" state.

export const NARRATIVE = {
  'gpu-package':            { what: 'The GPU package: interposer + silicon die + stacked memory, one part.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'host-interface':         { what: 'The host boundary: PCIe/NVLink, copy engines, command processor.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'pcie-bridge':            { what: 'The PCIe link between host and GPU.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'nvlink-ports':           { what: 'NVLink ports: GPU-native high-bandwidth interconnect.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'copy-engine':            { what: 'DMA engines that move data host↔device asynchronously.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'command-processor':      { what: 'The GigaThread engine: distributes blocks to SMs in hardware.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'gpc':                    { what: 'General Processing Cluster: a repeatable tile of SMs + a raster engine.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'raster-engine':          { what: 'Turns triangles into pixels — the GPU\'s graphics heritage.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'sm':                     { what: 'Streaming Multiprocessor: the latency-hiding machine at the heart of CUDA.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'warp-scheduler':         { what: 'Picks one ready warp, issues one instruction per cycle to its 32 lanes.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'dispatch-unit':          { what: 'Drives the execution units for the scheduler\'s pick.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'register-file-segment':  { what: 'One processing block\'s slice of the SM\'s register file.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'register-banks':         { what: 'The register file\'s banks: one word per bank per cycle.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'shared-mem-l1':          { what: 'The SM\'s programmer-managed scratchpad + L1 band.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'shared-mem-banks':       { what: '32 banks: one warp reads one word per bank per cycle.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'instruction-cache':      { what: 'Cache for the SM\'s instruction stream (shared by all warps).', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'constant-cache':         { what: 'Read-only cache for __constant__ memory with broadcast.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'partition':              { what: 'One processing block: own scheduler, dispatch, registers, units.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'fp32-row':               { what: 'The partition\'s FP32 CUDA-core lane row.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'warp':                   { what: '32 lanes, one instruction, one clock — SIMT\'s unit of work.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'int32-row':              { what: 'The partition\'s INT32 unit row.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'tensor-core':            { what: 'Matrix-in, matrix-out engine: D = A×B + C on small tiles.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'sfu':                    { what: 'Special-function units: transcendentals at a fraction of FMA rate.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'ld-st':                  { what: 'Load/store units: decouple memory ops from compute.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'fp64':                   { what: 'Double-precision units (Fermi+; absent book-era).', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'crossbar-noc':           { what: 'The full crossbar: any SM to any L2 slice.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'noc-sm-ports':           { what: 'The 48 SM request ports into the NoC.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'noc-l2-ports':           { what: 'The 6 L2 endpoints of the NoC.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'l2-slice':               { what: 'One slice of the shared L2 cache.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'cache-line':             { what: '128 B line = 4×32 B sectors — DRAM granularity vs coalescing.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'memory-controller':      { what: 'PHY + scheduler for one HBM stack\'s traffic.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'dram-channel':           { what: 'A 1024-bit wide HBM channel.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'hbm-stack':              { what: 'One HBM stack on the interposer beside the die.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'hbm-dram-dies':          { what: 'Stacked DRAM dies joined by TSVs.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
  'hbm-interface':          { what: 'The wide, short bus between die edge and stack.', why: [], numbers: [], scenarios: [], links: [], sources: [] },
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
