/* ============================================================
   index.js — barrel for the seven deterministic simulation
   engines extracted from the site's inline page JS.

   Each module is a verbatim port; see the per-module headers for
   the source page and line ranges, and tests/ for the parity
   proofs against the originals.

   engine/sim/scheduler-engine.js — execution.html warp scheduler
   engine/sim/matmul-engine.js     — matmul.html tiled matrix walk
   engine/sim/coalescing-model.js  — memory.html coalescing demo
   engine/sim/memory-cost-model.js — memory.html one-load journey
   engine/sim/traffic-math.js      — memory.html tiling calculator
   engine/sim/grid-math.js         — software.html grid configurator
   engine/sim/instruction-tracer.js— hardware.html datapath tracer
   ============================================================ */

/* NOTE on `fmt`: the two pages define it differently — matmul.html's
   fmt(n) is n.toLocaleString('en-US') (no rounding), memory.html's is
   Math.round(n).toLocaleString('en-US'). Both are exported below under
   unambiguous aliases; the bare name `fmt` is intentionally absent from
   this barrel (star exports drop it as ambiguous). Import it from the
   specific module when you need it. */
export { fmt as matmulFmt } from './matmul-engine.js';
export { fmt as trafficFmt } from './traffic-math.js';

/* NOTE on `NARRATION`: the barrier and divergence demos each export a
   NARRATION table of their page's strings. Aliased below for the same
   star-export reason as `fmt`. */
export { NARRATION as BARRIER_NARRATION } from './barrier-engine.js';
export { NARRATION as DIVERGENCE_NARRATION } from './divergence-model.js';

export * from './scheduler-engine.js';
export * from './matmul-engine.js';
export * from './coalescing-model.js';
export * from './memory-cost-model.js';
export * from './traffic-math.js';
export * from './grid-math.js';
export * from './instruction-tracer.js';
export * from './barrier-engine.js';
export * from './divergence-model.js';
export * from './bank-conflict-model.js';
