/**
 * layout.js — every physical constant of the Machine, in one place.
 *
 * Units are arbitrary but *proportions are real*: the die is ~64×52 units
 * (H100-ish square), each GPC holds 6 SMs + 1 raster engine, L2 is a
 * 6-slice strip behind the full-width crossbar, 6 HBM stacks flank the
 * die on the interposer, the host board floats far left with DRAM beside
 * it, one cyan bridge spans host→die.
 *
 * Axis convention: +X right, +Y up, +Z toward the default camera.
 * The die's top surface is y = 0; blocks sit ON it.
 */

export const L = {
  // ---- die / package -----------------------------------------------------
  silicon:      { w: 64, h: 2, d: 52, y: -1 },              // slab, top at y=0
  package:      { w: 104, h: 1.2, d: 66, y: -2.6 },         // interposer under die + HBM

  // ---- GPCs: 2 rows x 4 cols ----------------------------------------------
  gpc: {
    size:   { w: 15.4, h: 0.5, d: 10.6 },                   // dark tray
    rowsZ:  [-16.5, -4.5],
    colsX:  [-23.5, -7.9, 7.7, 23.3],
    sm:     { w: 5.6, h: 1.5, d: 2.2, colX: [-3.2, 3.2], rowZ: [-2.7, 0, 2.7] },
    raster: { w: 13.6, h: 0.8, d: 1.0, z: 4.2 },            // strip at GPC front edge
  },

  // ---- crossbar / NoC ------------------------------------------------------
  xbar: { w: 66, h: 1.0, d: 5.5, y: 0.5, z: 3.2 },

  // ---- L2: 6 slices behind the crossbar ------------------------------------
  l2: {
    size:   { w: 9, h: 1.2, d: 4.8 },
    centersX: [-27, -16.2, -5.4, 5.4, 16.2, 27],
    z: 10.2,
  },

  // ---- memory controllers: on the die's left/right edges facing the HBM ------
  memctrl: {
    size: { w: 2.6, h: 1.2, d: 3.6 },
    x:    [-29.5, 29.5],
    zs:   [-16, 0, 16],
  },

  // ---- HBM stacks: 3 left + 3 right, on the interposer ----------------------
  hbm: {
    x:  [-42, 42],
    zs: [-16, 0, 16],
    base:   { w: 5.5, h: 0.7, d: 12 },
    layer:  { w: 5.0, h: 0.42, d: 11.4, n: 4 },              // stacked DRAM dies
  },

  // ---- host board (far left) + system DRAM ----------------------------------
  host: {
    pcb:   { w: 24, h: 1.0, d: 34, x: -130, y: -0.5, z: 0 },
    cpu:   { w: 8, h: 1.6, d: 8, dx: 0, dz: -5 },
    dram:  { w: 11, h: 0.6, d: 2.2, zs: [8, 11.4, 14.8, 18.2], x: -130, y: 0.3 },
    chip:  { w: 4.5, h: 0.8, d: 4.5, dx: 6, dz: 10 },
  },

  // ---- PCIe / NVLink bridge ---------------------------------------------------
  bridge: {
    from: [-117, 1.4, 0],
    via:  [-84.5, 6.5, 0],
    to:   [-52, 1.4, 0],
    radius: 0.85,
    coreRadius: 0.22,
  },

  // ---- exploded-SM x-ray bay (behind + above the die) --------------------------
  bay: {
    pos: [0, 20, -84],
    tilt: -0.20,                     // radians about X — faces the default camera
    board: { w: 42, h: 1.0, d: 24 }, // matte baseboard
    // 4 partitions across the board
    partX: [-13.5, -4.5, 4.5, 13.5],
    part:  { w: 8.4, h: 0.6, d: 15 },// partition slab
    sched: { w: 1.7, h: 1.1, d: 2.0, dx: -2.9, dz: 5.4 },
    disp:  { w: 1.2, h: 0.9, d: 1.6, dx: -1.0, dz: 5.4 },
    fp32:  { w: 0.72, h: 0.5, d: 0.72, cols: 8, rows: 2, x0: -3.4, dx: 0.92, z: 2.2, dz: 1.0 },  // 16/partition
    int32: { w: 0.72, h: 0.5, d: 0.72, cols: 8, rows: 2, x0: -3.4, dx: 0.92, z: -0.6, dz: 1.0 }, // 16/partition
    tensor:{ w: 2.6, h: 1.4, d: 2.6, dx: 2.6, dz: 1.6 },
    sfu:   { w: 0.8, h: 0.7, d: 0.8, n: 4, x0: 1.1, dx: 1.1, z: 4.4 },
    ldst:  { w: 0.8, h: 0.6, d: 0.8, n: 4, x0: 1.1, dx: 1.1, z: -4.6 },
    reg:   { w: 7.4, h: 0.9, d: 2.6, dz: -5.6 },             // register-file segment (glass)
    smem:  { w: 40, h: 1.1, d: 2.8, z: 7.2 },                // shared-mem / L1 band
    icache:{ w: 4.2, h: 1.0, d: 2.4, dx: -17, dz: -9.2 },
    constc:{ w: 4.2, h: 1.0, d: 2.4, dx: -11.6, dz: -9.2 },
  },

  // ---- stage ---------------------------------------------------------------------
  floor: { y: -16, size: 420, divisions: 64 },
};

/** Camera hint defaults per component class: [dirX,dirY,dirZ] * dist, fov. */
export const HINTS = {
  system:  { dir: [0.42, 0.34, 1], dist: 150, fov: 42 },
  host:    { dir: [0.30, 0.55, 1], dist: 42, fov: 40 },
  dram:    { dir: [0.5, 0.7, 1], dist: 22, fov: 40 },
  bridge:  { dir: [0.0, 0.55, 1], dist: 34, fov: 45 },
  cpu:     { dir: [0.35, 0.75, 1], dist: 18, fov: 38 },
  die:     { dir: [0.30, 0.85, 0.9], dist: 95, fov: 42 },
  gpc:     { dir: [0.25, 0.7, 1], dist: 26, fov: 40 },
  sm:      { dir: [0.3, 0.6, 1], dist: 11, fov: 42 },
  raster:  { dir: [0.2, 0.7, 1], dist: 13, fov: 42 },
  xbar:    { dir: [0.1, 0.8, 1], dist: 22, fov: 42 },
  l2:      { dir: [0.15, 0.7, 1], dist: 13, fov: 40 },
  memctrl: { dir: [0.3, 0.6, 1], dist: 10, fov: 40 },
  hbm:     { dir: [0.45, 0.5, 1], dist: 17, fov: 42 },
  bay:     { dir: [0.0, 0.35, 1], dist: 52, fov: 44 },
  partition: { dir: [0.15, 0.5, 1], dist: 15, fov: 42 },
  lanes:   { dir: [0.15, 0.55, 1], dist: 9, fov: 42 },
  unit:    { dir: [0.2, 0.55, 1], dist: 7, fov: 40 },
  smem:    { dir: [0.1, 0.5, 1], dist: 15, fov: 42 },
};

export default L;
