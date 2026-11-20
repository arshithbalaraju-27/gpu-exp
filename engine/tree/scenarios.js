// engine/tree/scenarios.js
//
// Scenario catalog + runner (frozen interface — docs/tree-experience-spec.md §11.4).
// OWNED by stream S3 (tree-flows). This stub carries the catalog (ids, titles,
// node contexts, cycle sources) so S1's detail panel can render scenario buttons
// before S3's implementation lands; S3 replaces runScenario with the real engine.
//
// Numbers ALWAYS come from engine/sim/** (deterministic engines) — never invented.

export const SCENARIOS = new Map([
  ['ldg-miss',          { id: 'ldg-miss',          title: 'One load\'s 506-cycle journey',                 nodes: ['sm', 'ld-st', 'l2-slice', 'hbm-stack', 'memory-controller'], cycleSource: 'sim:instruction-tracer+memory-cost-model' }],
  ['hbm-l2-bw',         { id: 'hbm-l2-bw',         title: 'HBM → L2 bandwidth',                             nodes: ['hbm-stack', 'l2-slice', 'crossbar-noc'],                      cycleSource: 'sim:memory-cost-model' }],
  ['host-launch',       { id: 'host-launch',       title: 'Host → GPU kernel launch',                       nodes: ['pcie-bridge', 'command-processor', 'sm'],                     cycleSource: 'sim:grid-math+scheduler-engine' }],
  ['coalesce-32',       { id: 'coalesce-32',       title: 'Coalescing: 32 requests → 1–32 transactions',    nodes: ['ld-st', 'l2-slice', 'hbm-stack'],                             cycleSource: 'sim:coalescing-model' }],
  ['warp-issue',        { id: 'warp-issue',        title: 'One instruction, 32 lanes, one clock',            nodes: ['warp-scheduler', 'warp'],                                     cycleSource: 'sim:scheduler-engine' }],
  ['stall-backpressure',{ id: 'stall-backpressure',title: 'The stall: queue grows backward, warp switches',  nodes: ['warp-scheduler', 'l2-slice', 'hbm-stack'],                     cycleSource: 'sim:scheduler-engine+memory-cost-model' }],
  ['bank-conflict',     { id: 'bank-conflict',     title: 'Shared memory: 32 banks, broadcast vs stride-2',  nodes: ['shared-mem-banks'],                                            cycleSource: 'sim:bank-conflict-model' }],
  ['barrier',           { id: 'barrier',           title: '__syncthreads(): the barrier sweep',             nodes: ['shared-mem-l1', 'sm'],                                         cycleSource: 'sim:barrier-engine' }],
  ['divergence',        { id: 'divergence',        title: 'Divergence: split, serialize, reconverge',       nodes: ['warp'],                                                        cycleSource: 'sim:divergence-model' }],
  ['tiling-traffic',    { id: 'tiling-traffic',    title: 'Tiling: 2,000,000 → 200,000 transactions',       nodes: ['hbm-stack', 'l2-slice', 'memory-controller'],                  cycleSource: 'sim:traffic-math' }],
  ['copy-engine',       { id: 'copy-engine',       title: 'Async copy: the PCIe trickle',                   nodes: ['copy-engine', 'pcie-bridge', 'hbm-stack'],                     cycleSource: 'sim:memory-cost-model' }],
]);

/**
 * Run a scenario. ctx = { machine, flows, states, hud, director, cycleSink? }.
 * Returns { stop() }. STUB — implemented by S3.
 */
export function runScenario(id, ctx) {
  const s = SCENARIOS.get(id);
  if (!s) throw new Error(`unknown scenario: ${id}`);
  if (ctx && ctx.hud) ctx.hud.log?.(`scenario ${id} not implemented yet (S3 pending)`);
  return {
    stop() {},
    get pending() { return true; },
  };
}

export default SCENARIOS;
