/**
 * manifest.js — the tree experience's node catalog (spec §1.3–§1.5).
 *
 * The manifest is the single source of truth for WHAT exists in the drill-down
 * tree: every renderable thing on screen must map to a node here ("every mesh
 * carries meaning"). It is pure data — no three.js import — so tests can load
 * it in bare Node.
 *
 * Structure (spec §1.5):
 *   MANIFEST = { roles, nodes, template }
 *   node = { id, parentId, role, anchor | anchorPlan, hint:{dir,dist,fov},
 *            meshes?, bind?, children, template?, meta }
 *
 *   roles[roleId] = { name, tag, sem, hint }
 *
 * IDs are stable and dotted: gpc.2, sm.2.3, sm.2.3.sched.0, sm.2.3.part.1.fp32,
 * l2.3.line … Machine component ids differ only where history made them differ
 * (gpc2 vs gpc.2); `meshes` / `anchor` bridge the two vocabularies.
 *
 * SM interiors are NOT pre-enumerated: each SM node carries `template:true` and
 * childrenOf(smId) lazily expands MANIFEST.template(smNode) — 19 structural
 * nodes + 4 partitions × 7 (6 units + warp) = 47/SM, plus 5 teaching strips
 * (4 register-bank rows + 1 shared-mem bank row) = 52 fully expanded.
 *
 * Interior geometry is the x-ray bay's layout (layout.js `bay`) rescaled by a
 * plan-fit factor into each SM's true 5.2 × 2.6 die tile — the same teaching
 * arrangement, at true footprint, instanced across all 48 SMs.
 */

import { L, HINTS } from '../machine/layout.js';

/* ============================================================================
 * 1. SM interior layout — bay proportions at true tile footprint
 * ========================================================================== */

const F  = 0.105;                        // plan fit: bay board 42×24 → tile 5.2×2.6
const FY = 0.22;                         // schematic vertical scale (parts read inside the 0.85-tall glass block)
const FLOOR = -L.gpc.sm.h / 2;           // tile floor (GPC tray top) vs the SM mesh's center
const PX = L.bay.partX.map((x) => x * F); // partition centers, SM-local x

function buildInteriorTypes() {
  const B = L.bay;
  const sx = (v) => v * F;
  const sy = (v) => v * FY;
  const slabTop = FLOOR + sy(B.part.h);           // top of the partition slabs
  const onSlab = (h) => slabTop + sy(h) / 2;      // center-y of a part sitting on a slab

  const T = {};
  const def = (name, sem, size, places, hint) => { T[name] = { sem, size, places, hint }; };

  def('part', 'compute',
    [sx(B.part.w), sy(B.part.h), sx(B.part.d)],
    PX.map((px) => [px, FLOOR + sy(B.part.h) / 2, 0]),
    { dir: [0.12, 1.0, 0.5], dist: 3.0, fov: 42 });

  def('sched', 'control',
    [sx(B.sched.w), sy(B.sched.h), sx(B.sched.d)],
    PX.map((px) => [px + sx(B.sched.dx), onSlab(B.sched.h), sx(B.sched.dz)]),
    { dir: [0.2, 0.85, 0.95], dist: 1.8, fov: 38 });

  def('disp', 'control',
    [sx(B.disp.w), sy(B.disp.h), sx(B.disp.d)],
    PX.map((px) => [px + sx(B.disp.dx), onSlab(B.disp.h), sx(B.disp.dz)]),
    { dir: [0.2, 0.85, 0.95], dist: 1.8, fov: 38 });

  def('reg', 'data',
    [sx(B.reg.w), sy(B.reg.h), sx(B.reg.d)],
    PX.map((px) => [px, onSlab(B.reg.h), sx(B.reg.dz)]),
    { dir: [0.2, 0.9, 0.95], dist: 2.6, fov: 38 });

  def('smem', 'data',
    [sx(B.smem.w), sy(B.smem.h), sx(B.smem.d)],
    [[0, onSlab(B.smem.h), sx(B.smem.z)]],
    { dir: [0.15, 0.9, 1], dist: 3.4, fov: 40 });

  def('icache', 'control',
    [sx(B.icache.w), sy(B.icache.h), sx(B.icache.d)],
    [[sx(B.icache.dx), FLOOR + sy(B.icache.h) / 2, sx(B.icache.dz)]],
    { dir: [0.2, 0.85, 0.95], dist: 2.0, fov: 38 });

  def('constc', 'data',
    [sx(B.constc.w), sy(B.constc.h), sx(B.constc.d)],
    [[sx(B.constc.dx), FLOOR + sy(B.constc.h) / 2, sx(B.constc.dz)]],
    { dir: [0.2, 0.85, 0.95], dist: 2.0, fov: 38 });

  const laneRows = (spec) => {
    const places = [];
    for (let p = 0; p < 4; p++) {
      for (let row = 0; row < spec.rows; row++) {
        for (let col = 0; col < spec.cols; col++) {
          places.push([PX[p] + sx(spec.x0 + col * spec.dx), onSlab(spec.h), sx(spec.z + row * spec.dz)]);
        }
      }
    }
    return places; // partition-major: indices [16p .. 16p+16)
  };

  def('fp32', 'compute',
    [sx(B.fp32.w), sy(B.fp32.h), sx(B.fp32.d)], laneRows(B.fp32),
    { dir: [0.08, 0.92, 0.4], dist: 1.45, fov: 40 });

  def('int32', 'compute',
    [sx(B.int32.w), sy(B.int32.h), sx(B.int32.d)], laneRows(B.int32),
    { dir: [0.08, 0.92, 0.4], dist: 1.45, fov: 40 });

  def('tensor', 'special',
    [sx(B.tensor.w), sy(B.tensor.h), sx(B.tensor.d)],
    PX.map((px) => [px + sx(B.tensor.dx), onSlab(B.tensor.h), sx(B.tensor.dz)]),
    { dir: [0.2, 0.9, 0.95], dist: 2.4, fov: 38 });

  def('sfu', 'special',
    [sx(B.sfu.w), sy(B.sfu.h), sx(B.sfu.d)],
    (() => {
      const places = [];
      for (let p = 0; p < 4; p++) {
        for (let k = 0; k < B.sfu.n; k++) {
          places.push([PX[p] + sx(B.sfu.x0 + k * B.sfu.dx), onSlab(B.sfu.h), sx(B.sfu.z)]);
        }
      }
      return places; // partition-major: [4p .. 4p+4)
    })(),
    { dir: [0.2, 0.9, 0.95], dist: 1.8, fov: 38 });

  def('ldst', 'data',
    [sx(B.ldst.w), sy(B.ldst.h), sx(B.ldst.d)],
    (() => {
      const places = [];
      for (let p = 0; p < 4; p++) {
        for (let k = 0; k < B.ldst.n; k++) {
          places.push([PX[p] + sx(B.ldst.x0 + k * B.ldst.dx), onSlab(B.ldst.h), sx(B.ldst.z)]);
        }
      }
      return places; // partition-major: [4p .. 4p+4)
    })(),
    { dir: [0.2, 0.9, 0.95], dist: 1.8, fov: 38 });

  // FP64: absent from the book-era bay — a slim unit per partition, placed from
  // proportions beside/below the tensor core (era note rides on the node meta).
  def('fp64', 'compute',
    [0.18, sy(0.9), 0.24],
    PX.map((px) => [px + 0.3, onSlab(0.9), -0.3]),
    { dir: [0.2, 0.9, 0.95], dist: 2.0, fov: 38 });

  return T;
}

/** Interior part types (the stager instances exactly these, per SM). */
export const SM_INTERIOR = { types: buildInteriorTypes() };

// Teaching anchor heights (SM-local, floating just above the parent part).
const slabTopY = FLOOR + L.bay.part.h * FY;

/* ============================================================================
 * 2. Roles (display metadata — names are the pedagogy's vocabulary)
 * ========================================================================== */

const H = (key) => ({ ...HINTS[key] });

export const ROLES = {
  'gpu-package':        { name: 'GPU package',                    tag: 'Package',    sem: 'compute', hint: H('die') },
  'host-interface':     { name: 'Host interface cluster',         tag: 'Host ↔ GPU', sem: 'host',    hint: H('host') },
  'pcie-bridge':        { name: 'PCIe / NVLink bridge',           tag: 'Host ↔ GPU', sem: 'data',    hint: H('bridge') },
  'nvlink-ports':       { name: 'NVLink ports',                   tag: 'Interconnect', sem: 'data',  hint: H('bridge') },
  'copy-engine':        { name: 'Copy engines (DMA)',             tag: 'Data path',  sem: 'data',    hint: H('memctrl') },
  'command-processor':  { name: 'Command processor (GigaThread)', tag: 'Control',    sem: 'control', hint: H('xbar') },
  'gpc':                { name: 'GPC — Graphics Processing Cluster', tag: 'Compute', sem: 'compute', hint: H('gpc') },
  'raster-engine':      { name: 'Raster engine',                  tag: 'Graphics',   sem: 'compute', hint: H('raster') },
  'sm':                 { name: 'SM — Streaming Multiprocessor',  tag: 'Compute',    sem: 'compute', hint: H('sm') },
  'warp-scheduler':     { name: 'Warp scheduler',                 tag: 'Control',    sem: 'control', hint: SM_INTERIOR.types.sched.hint },
  'dispatch-unit':      { name: 'Dispatch unit',                  tag: 'Control',    sem: 'control', hint: SM_INTERIOR.types.disp.hint },
  'register-file-segment': { name: 'Register file segment',       tag: 'Memory',     sem: 'data',    hint: SM_INTERIOR.types.reg.hint },
  'register-banks':     { name: 'Register banks',                 tag: 'Memory',     sem: 'data',    hint: { dir: [0.2, 0.9, 0.95], dist: 2.6, fov: 38 } },
  'shared-mem-l1':      { name: 'Shared memory / L1',             tag: 'Memory',     sem: 'data',    hint: SM_INTERIOR.types.smem.hint },
  'shared-mem-banks':   { name: 'Shared memory banks',            tag: 'Memory',     sem: 'data',    hint: { dir: [0.15, 0.9, 1], dist: 3.0, fov: 40 } },
  'instruction-cache':  { name: 'L1 instruction cache',           tag: 'Control',    sem: 'control', hint: SM_INTERIOR.types.icache.hint },
  'constant-cache':     { name: 'Constant cache',                 tag: 'Memory',     sem: 'data',    hint: SM_INTERIOR.types.constc.hint },
  'partition':          { name: 'SM sub-partition (SMSP)',        tag: 'Compute',    sem: 'compute', hint: SM_INTERIOR.types.part.hint },
  'fp32-row':           { name: 'FP32 core row',                  tag: 'Compute',    sem: 'compute', hint: SM_INTERIOR.types.fp32.hint },
  'warp':               { name: 'Warp — 32 threads',              tag: 'Control',    sem: 'control', hint: { dir: [0.2, 0.9, 0.95], dist: 2.4, fov: 38 } },
  'int32-row':          { name: 'INT32 core row',                 tag: 'Compute',    sem: 'compute', hint: SM_INTERIOR.types.int32.hint },
  'tensor-core':        { name: 'Tensor core',                    tag: 'Special',    sem: 'special', hint: SM_INTERIOR.types.tensor.hint },
  'sfu':                { name: 'SFU — special function unit',    tag: 'Special',    sem: 'special', hint: SM_INTERIOR.types.sfu.hint },
  'ld-st':              { name: 'LD/ST unit',                     tag: 'Data path',  sem: 'data',    hint: SM_INTERIOR.types.ldst.hint },
  'fp64':               { name: 'FP64 unit',                      tag: 'Compute',    sem: 'compute', hint: SM_INTERIOR.types.fp64.hint },
  'crossbar-noc':       { name: 'Interconnect / Crossbar (NoC)',  tag: 'Data path',  sem: 'data',    hint: H('xbar') },
  'noc-sm-ports':       { name: 'SM ↔ NoC ports',                 tag: 'Data path',  sem: 'data',    hint: H('xbar') },
  'noc-l2-ports':       { name: 'L2 ↔ NoC ports',                 tag: 'Data path',  sem: 'data',    hint: H('xbar') },
  'l2-slice':           { name: 'L2 cache slice',                 tag: 'Memory',     sem: 'data',    hint: H('l2') },
  'cache-line':         { name: 'L2 cache line',                  tag: 'Memory',     sem: 'data',    hint: { dir: [0, 0.55, 1], dist: 6, fov: 38 } },
  'memory-controller':  { name: 'Memory controller / PHY',        tag: 'Memory',     sem: 'data',    hint: H('memctrl') },
  'dram-channel':       { name: 'DRAM channel',                   tag: 'Memory',     sem: 'data',    hint: { dir: [0.1, 0.5, 1], dist: 7, fov: 38 } },
  'hbm-stack':          { name: 'HBM3 stack',                     tag: 'Memory',     sem: 'data',    hint: H('hbm') },
  'hbm-dram-dies':      { name: 'Stacked DRAM dies',              tag: 'Memory',     sem: 'data',    hint: { dir: [0.2, 0.6, 1], dist: 8, fov: 38 } },
  'hbm-interface':      { name: 'HBM interface (TSV)',            tag: 'Memory',     sem: 'data',    hint: { dir: [0.1, 0.5, 1], dist: 6, fov: 38 } },
};

/* ============================================================================
 * 3. The static catalog (91 die-visible + 24 teaching = 115 nodes)
 * ========================================================================== */

const NODES = [];
const byId = new Map();

function node(n) {
  NODES.push(n);
  byId.set(n.id, n);
  return n;
}

/* ---- root ----------------------------------------------------------------- */

node({
  id: 'gpu', parentId: null, role: 'gpu-package',
  anchor: 'die.center',
  meshes: ['die.package', 'die.silicon'],
  // root framing: whole package + HBM margin, read as a board from above
  hint: { dir: [0.34, 0.98, 0.8], dist: 122, fov: 42 },
});

/* ---- host interface cluster (west edge of the die + the bridge) ------------ */

node({
  id: 'hostif', parentId: 'gpu', role: 'host-interface',
  anchor: 'bridge.end',
  hint: { dir: [0.55, 0.5, 0.85], dist: 34, fov: 46 },
});

node({
  id: 'hostif.pcie', parentId: 'hostif', role: 'pcie-bridge',
  anchor: 'bridge.pcie',
  meshes: ['bridge.pcie', 'bridge.core'],
  hint: H('bridge'),
});

node({
  id: 'hostif.nvlink', parentId: 'hostif', role: 'nvlink-ports',
  // concept node: 4 edge pads on the package's west margin
  bind: { type: 'pads', size: [1.1, 0.3, 1.6], places: [[-42.5, -1.85, -14], [-42.5, -1.85, -4.7], [-42.5, -1.85, 4.7], [-42.5, -1.85, 14]] },
  anchorPlan: { base: 'die.center', offset: [-42.5, -2.9, 0] },
  hint: { dir: [-0.2, 0.5, 1], dist: 26, fov: 44 },
});

node({
  id: 'hostif.copy', parentId: 'hostif', role: 'copy-engine',
  // 2 DMA slabs in the die's west margin (clear of GPCs, xbar, L2, memctrl)
  bind: { type: 'pads', size: [1.4, 0.4, 2.2], places: [[-30, 0.2, -5], [-30, 0.2, 4]] },
  anchorPlan: { base: 'die.center', offset: [-30, -0.8, -0.5] },
  hint: { dir: [0.1, 0.5, 1], dist: 12, fov: 40 },
});

node({
  id: 'hostif.cmd', parentId: 'hostif', role: 'command-processor',
  // GigaThread slab by the crossbar's west end
  bind: { type: 'pads', size: [1.8, 0.5, 1.2], places: [[-28.2, 0.25, 10.4]] },
  anchorPlan: { base: 'die.center', offset: [-28.2, -0.75, 10.4] },
  hint: { dir: [0.1, 0.6, 1], dist: 12, fov: 40 },
});

/* ---- 8 GPCs: raster + 6 SMs each ------------------------------------------ */

for (let g = 0; g < 8; g++) {
  node({
    id: `gpc.${g}`, parentId: 'gpu', role: 'gpc',
    anchor: `gpc${g}`, meshes: [`gpc${g}`],
    hint: { ...H('gpc'), dist: 16 },
  });
  node({
    id: `gpc.${g}.raster`, parentId: `gpc.${g}`, role: 'raster-engine',
    anchor: `raster.${g}`, meshes: [`raster.${g}`],
    hint: H('raster'),
  });
  for (let s = 0; s < 6; s++) {
    node({
      id: `sm.${g}.${s}`, parentId: `gpc.${g}`, role: 'sm',
      anchor: `sm.${g}.${s}`, meshes: [`sm.${g}.${s}`],
      hint: { ...H('sm'), dir: [0.25, 0.9, 0.95], dist: 7.5, fov: 40 },
      template: true,
    });
  }
}

/* ---- crossbar + ports ------------------------------------------------------ */

node({
  id: 'xbar', parentId: 'gpu', role: 'crossbar-noc',
  anchor: 'xbar', meshes: ['xbar'],
  hint: H('xbar'),
});

node({
  id: 'xbar.smports', parentId: 'xbar', role: 'noc-sm-ports',
  meshes: ['xbar.ports'],                       // the machine's 48-port instanced strip
  anchorPlan: { base: 'xbar', offset: [0, -1.0, -1.2] },
  hint: { dir: [0.1, 0.5, 1], dist: 14, fov: 40 },
});

node({
  id: 'xbar.l2ports', parentId: 'xbar', role: 'noc-l2-ports',
  bind: { type: 'pads', size: [0.9, 0.14, 0.5], places: L.l2.centersX.map((x) => [x, 0.62, 9.4]) },
  anchorPlan: { base: 'xbar', offset: [0, -0.85, 1.4] },
  hint: { dir: [0.1, 0.5, 1], dist: 14, fov: 40 },
});

/* ---- memory system: L2 / controllers / HBM (+ teaching children) ------------ */

for (let i = 0; i < 6; i++) {
  node({
    id: `l2.${i}`, parentId: 'gpu', role: 'l2-slice',
    anchor: `l2.${i}`, meshes: [`l2.${i}`],
    hint: H('l2'),
  });
  node({
    id: `l2.${i}.line`, parentId: `l2.${i}`, role: 'cache-line',
    bind: { type: 'teaching', kind: 'line' },
    anchorPlan: { base: `l2.${i}`, offset: [0, 2.4, -1.2] },
    hint: { dir: [0, 0.55, 1], dist: 6, fov: 38 },
    meta: { teaching: true, scaleStaged: true },
  });
}

// 5 HBM3 stacks / 5 controllers on H100 SXM (3 west + 2 east = 5120-bit)
for (let i = 0; i < 5; i++) {
  const side = i < 3 ? -1 : 1; // memctrl/hbm 0-2 sit west, 3-4 east

  node({
    id: `memctrl.${i}`, parentId: 'gpu', role: 'memory-controller',
    anchor: `memctrl.${i}`, meshes: [`memctrl.${i}`],
    hint: H('memctrl'),
  });
  node({
    id: `memctrl.${i}.ch`, parentId: `memctrl.${i}`, role: 'dram-channel',
    bind: { type: 'teaching', kind: 'channel' },
    anchorPlan: { base: `memctrl.${i}`, offset: [side * 4.5, 1.4, 0] },
    hint: { dir: [0.1, 0.5, 1], dist: 7, fov: 38 },
    meta: { teaching: true, scaleStaged: true },
  });

  node({
    id: `hbm.${i}`, parentId: 'gpu', role: 'hbm-stack',
    anchor: `hbm.${i}`, meshes: [`hbm.${i}`],
    hint: H('hbm'),
  });
  node({
    id: `hbm.${i}.dies`, parentId: `hbm.${i}`, role: 'hbm-dram-dies',
    bind: { type: 'teaching', kind: 'dies' },
    anchorPlan: { base: `hbm.${i}`, offset: [0, 3.4, 0] },
    hint: { dir: [0.2, 0.6, 1], dist: 8, fov: 38 },
    meta: { teaching: true, scaleStaged: true },
  });
  node({
    id: `hbm.${i}.if`, parentId: `hbm.${i}`, role: 'hbm-interface',
    bind: { type: 'teaching', kind: 'if' },
    anchorPlan: { base: `hbm.${i}`, offset: [-side * 3.0, 0.8, 0] }, // faces the die
    hint: { dir: [0.1, 0.5, 1], dist: 6, fov: 38 },
    meta: { teaching: true, scaleStaged: true },
  });
}

/* ============================================================================
 * 4. SM template (spec §1.3) — lazily expanded per SM
 * ========================================================================== */

const T = SM_INTERIOR.types;

/** Centroid of an instance range — the node's anchor local. */
function centroid(typeName, from, to) {
  const places = T[typeName].places;
  let x = 0, y = 0, z = 0;
  const n = to - from;
  for (let i = from; i < to; i++) { x += places[i][0]; y += places[i][1]; z += places[i][2]; }
  return [x / n, y / n, z / n];
}

/**
 * MANIFEST.template(smNode) → the SM's interior nodes (spec §1.5).
 * 19 structural + 4 partitions × 7 (6 units + warp) = 47, plus 5 teaching
 * strips = 52. Ids are fully qualified: sm.{g}.{s}.part.{p}.fp32 …
 */
function smTemplate(sm) {
  const out = [];
  const mk = (id, parentId, role, bind, local, hint, extra) => {
    out.push(Object.assign({
      id, parentId, role, bind,
      anchorPlan: { sm: sm.id, local },
      hint,
    }, extra || {}));
  };

  for (let p = 0; p < 4; p++) {
    mk(`${sm.id}.sched.${p}`, sm.id, 'warp-scheduler',   { part: 'sched', from: p, to: p + 1 }, T.sched.places[p], T.sched.hint);
    mk(`${sm.id}.disp.${p}`,  sm.id, 'dispatch-unit',    { part: 'disp',  from: p, to: p + 1 }, T.disp.places[p],  T.disp.hint);
    mk(`${sm.id}.reg.${p}`,   sm.id, 'register-file-segment', { part: 'reg', from: p, to: p + 1 }, T.reg.places[p], T.reg.hint);
    mk(`${sm.id}.part.${p}`,  sm.id, 'partition',        { part: 'part',  from: p, to: p + 1 }, T.part.places[p],  T.part.hint);

    const P = `${sm.id}.part.${p}`;
    mk(`${P}.fp32`,   P, 'fp32-row',     { part: 'fp32',   from: 16 * p, to: 16 * (p + 1) }, centroid('fp32', 16 * p, 16 * (p + 1)), T.fp32.hint);
    mk(`${P}.int32`,  P, 'int32-row',    { part: 'int32',  from: 16 * p, to: 16 * (p + 1) }, centroid('int32', 16 * p, 16 * (p + 1)), T.int32.hint);
    mk(`${P}.tensor`, P, 'tensor-core',  { part: 'tensor', from: p, to: p + 1 }, T.tensor.places[p], T.tensor.hint);
    mk(`${P}.sfu`,    P, 'sfu',          { part: 'sfu',    from: 4 * p, to: 4 * (p + 1) }, centroid('sfu', 4 * p, 4 * (p + 1)), T.sfu.hint);
    mk(`${P}.ldst`,   P, 'ld-st',        { part: 'ldst',   from: 4 * p, to: 4 * (p + 1) }, centroid('ldst', 4 * p, 4 * (p + 1)), T.ldst.hint);
    mk(`${P}.fp64`,   P, 'fp64',         { part: 'fp64',   from: p, to: p + 1 }, T.fp64.places[p], T.fp64.hint,
      { meta: { era: 'fermi+' } }); // absent in the book era — the note rides with the node
    mk(`${P}.warp`,   P, 'warp',         { type: 'teaching', kind: 'warp', partition: p },
      [PX[p], slabTopY + L.bay.fp32.h * FY + 0.1, (L.bay.fp32.z + 0.5) * F],
      { dir: [0.15, 0.55, 1], dist: 1.0, fov: 36 },
      { meta: { teaching: true, scaleStaged: true } });
  }

  mk(`${sm.id}.smem`, sm.id, 'shared-mem-l1',    { part: 'smem',   from: 0, to: 1 }, T.smem.places[0],   T.smem.hint);
  mk(`${sm.id}.icache`, sm.id, 'instruction-cache', { part: 'icache', from: 0, to: 1 }, T.icache.places[0], T.icache.hint);
  mk(`${sm.id}.constc`, sm.id, 'constant-cache', { part: 'constc', from: 0, to: 1 }, T.constc.places[0], T.constc.hint);

  // teaching strips (scale-staged, lazily built by the stager)
  for (let p = 0; p < 4; p++) {
    mk(`${sm.id}.reg.${p}.banks`, `${sm.id}.reg.${p}`, 'register-banks',
      { type: 'teaching', kind: 'banks', over: 'reg', partition: p },
      [PX[p], slabTopY + L.bay.reg.h * FY + 0.12, L.bay.reg.dz * F],
      { dir: [0.1, 0.5, 1], dist: 1.2, fov: 36 },
      { meta: { teaching: true, scaleStaged: true } });
  }
  mk(`${sm.id}.smem.banks`, `${sm.id}.smem`, 'shared-mem-banks',
    { type: 'teaching', kind: 'banks', over: 'smem' },
    [0, slabTopY + L.bay.smem.h * FY + 0.12, L.bay.smem.z * F],
    { dir: [0.1, 0.5, 1], dist: 1.8, fov: 38 },
    { meta: { teaching: true, scaleStaged: true } });

  return out;
}

/* ============================================================================
 * 5. Resolution: childrenOf / nodeById / pathTo / siblingsOf
 * ========================================================================== */

const tplCache = new Map(); // smId → generated node[]

function expandSM(smId) {
  let list = tplCache.get(smId);
  if (!list) {
    const sm = byId.get(smId);
    if (!sm || !sm.template) return null;
    list = smTemplate(sm);
    // template nodes carry meta too: depth, sibling index, teaching flags
    const smDepth = sm.meta.depth;
    for (const t of list) {
      // depth: walk the parent chain up to the SM (structural children get
      // smDepth+1, partition units get smDepth+2, bank strips +2 as well)
      let d = smDepth + 1;
      let pid = t.parentId;
      while (pid !== sm.id) {
        const parent = list.find((c) => c.id === pid);
        if (!parent) break;
        d++;
        pid = parent.parentId;
      }
      const own = Object.assign(
        { dieVisible: false, teaching: false, depth: d, indexInParent: 0, siblingCount: 1 },
        t.meta
      );
      own.dieVisible = false; // interiors live inside SMs — never die-visible
      own.depth = d;
      const sibs = list.filter((c) => c.parentId === t.parentId);
      own.indexInParent = sibs.indexOf(t);
      own.siblingCount = sibs.length;
      t.meta = own;
    }
    tplCache.set(smId, list);
  }
  return list;
}

const SM_ID_RE = /^(sm\.\d+\.\d+)\./;

/** All children of a node (static + lazily expanded SM template). */
export function childrenOf(id) {
  const n = nodeById(id);
  if (!n) return [];
  const out = [];
  for (const cid of (n.children || [])) out.push(byId.get(cid));
  // template descendants: the owning SM is this node (if it's an SM) or the
  // SM named at the front of this id; its expansion holds every interior node.
  const smId = n.template ? n.id : (SM_ID_RE.exec(n.id) || [])[1];
  if (smId) {
    const list = expandSM(smId);
    if (list) for (const t of list) if (t.parentId === n.id) out.push(t);
  }
  return out;
}

/** A node by id — static catalog or any expanded SM interior id. */
export function nodeById(id) {
  const n = byId.get(id);
  if (n) return n;
  const m = SM_ID_RE.exec(id);
  if (m) {
    const list = expandSM(m[1]);
    if (list) for (const t of list) if (t.id === id) return t;
  }
  return null;
}

/** The parent node, or null for the root. */
export function parentOf(id) {
  const n = nodeById(id);
  return n && n.parentId ? nodeById(n.parentId) : null;
}

/** The full ancestor chain [gpu, …, node] (inclusive of the node itself). */
export function pathTo(id) {
  const path = [];
  let n = nodeById(id);
  while (n) { path.unshift(n); n = n.parentId ? nodeById(n.parentId) : null; }
  return path;
}

/** Siblings (including the node itself) — the sibling strip's data. */
export function siblingsOf(id) {
  const n = nodeById(id);
  if (!n || !n.parentId) return n ? [n] : [];
  return childrenOf(n.parentId);
}

/* ---- static children lists + meta ------------------------------------------ */

for (const n of NODES) {
  n.children = NODES.filter((c) => c.parentId === n.id).map((c) => c.id);
  const isTeaching = !!(n.meta && n.meta.teaching);
  n.meta = Object.assign(
    { dieVisible: !isTeaching, teaching: isTeaching, depth: 0, indexInParent: 0, siblingCount: 1 },
    n.meta
  );
  n.meta.dieVisible = !isTeaching; // teaching nodes are scale-staged, never die-visible
  const sibs = n.parentId ? NODES.filter((c) => c.parentId === n.parentId) : [n];
  n.meta.indexInParent = sibs.indexOf(n);
  n.meta.siblingCount = sibs.length;
}

// depth for static nodes (template nodes get theirs at expansion, in expandSM)
for (const n of NODES) {
  let d = 0, cur = n;
  while (cur.parentId) { d++; cur = byId.get(cur.parentId); }
  n.meta.depth = d;
}

/* ============================================================================
 * 6. The manifest object (spec §1.5 shape + resolution helpers)
 * ========================================================================== */

const dieVisible = NODES.filter((n) => n.meta.dieVisible).length;
const teaching = NODES.length - dieVisible;

export const MANIFEST = {
  roles: ROLES,
  nodes: NODES,
  template: smTemplate,

  nodeById,
  childrenOf,
  parentOf,
  pathTo,
  siblingsOf,

  /** machine component id → manifest node id (pick translation) */
  nodeForComponent(componentId) {
    if (componentId === 'die.package' || componentId === 'die.silicon') return 'gpu';
    if (componentId === 'bridge.pcie' || componentId === 'bridge.core') return 'hostif.pcie';
    if (componentId === 'xbar.ports') return 'xbar.smports';
    if (/^gpc\d+$/.test(componentId)) return 'gpc.' + componentId.slice(3);
    // sm.*, raster.*, l2.*, memctrl.*, hbm.*, xbar map 1:1
    return byId.has(componentId) ? componentId : null;
  },

  count: {
    nodes: NODES.length,
    dieVisible,
    teaching,
    templateStructural: 19,       // 4 sched + 4 disp + 4 reg + 4 part + smem + icache + constc
    perPartition: 7,              // fp32, int32, tensor, sfu, ldst, fp64 + warp (teaching)
    perSM: 47,                    // structural + partitions × 7
    teachingPerSM: 5,             // 4 register-bank strips + 1 shared-mem bank strip
    totalPerSM: 52,
  },
};

export default MANIFEST;
