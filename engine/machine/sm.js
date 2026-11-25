/**
 * sm.js — the exploded-SM "x-ray bay": one full SM floating behind/above
 * the die, tilted to face the default camera. Four partitions, each with
 * warp scheduler + dispatch, 32 FP32 lanes, 16 INT32 lanes, a tensor core,
 * 4 SFUs, 4 LD/ST units and a register-file segment; shared memory/L1 band
 * across the front; instruction + constant caches at the rear.
 *
 * Lane arrays are INSTANCED (one InstancedMesh for all 4 partitions:
 * 128 FP32, 64 INT32, 16 SFU, 16 LD/ST) — spec constraint.
 */

import * as THREE from 'three';
import { L } from './layout.js';
import { addPart, addInstanced, addAnchor } from './parts.js';

export function buildSMBay(ctx) {
  const { M } = ctx;
  const B = L.bay;

  const bay = new THREE.Group();
  bay.name = 'xsm.bay';
  bay.position.set(B.pos[0], B.pos[1], B.pos[2]);
  bay.rotation.x = B.tilt;
  ctx.root.add(bay);

  // baseboard
  addPart(ctx, {
    id: 'xsm.board', name: 'SM — exploded view (x-ray bay)', tag: 'Compute', sem: 'compute', hint: 'bay',
    size: [B.board.w, B.board.h, B.board.d], pos: [0, -B.board.h / 2, 0], mat: M.structureDark, group: bay,
    anchorPos: [0, 4, 0],
  });

  // ---- 4 partitions ---------------------------------------------------------
  const fp32Places = [], int32Places = [], sfuPlaces = [], ldstPlaces = [];
  for (let p = 0; p < 4; p++) {
    const px = B.partX[p];

    // partition slab
    addPart(ctx, {
      id: `xsm.partition${p}`, name: `SM partition ${p}`, tag: 'Compute', sem: 'compute', hint: 'partition',
      size: [B.part.w, B.part.h, B.part.d], pos: [px, B.part.h / 2, 0], mat: M.tray, group: bay,
      anchorPos: [px, 2.4, 0],
    });

    // warp scheduler + dispatch unit (magenta = control)
    addPart(ctx, {
      id: `xsm.sched${p}`, name: `Warp scheduler ${p}`, tag: 'Control', sem: 'control', hint: 'unit',
      size: [B.sched.w, B.sched.h, B.sched.d], pos: [px + B.sched.dx, B.part.h + B.sched.h / 2, B.sched.dz], mat: M.control, group: bay,
    });
    addPart(ctx, {
      id: `xsm.disp${p}`, name: `Dispatch unit ${p}`, tag: 'Control', sem: 'control', hint: 'unit',
      size: [B.disp.w, B.disp.h, B.disp.d], pos: [px + B.disp.dx, B.part.h + B.disp.h / 2, B.disp.dz], mat: M.control, group: bay,
    });

    // 32 FP32 + 16 INT32 lanes (filled below into shared instanced meshes)
    for (let row = 0; row < B.fp32.rows; row++) {
      for (let col = 0; col < B.fp32.cols; col++) {
        fp32Places.push([px + B.fp32.x0 + col * B.fp32.dx, B.part.h + B.fp32.h / 2, B.fp32.z + row * B.fp32.dz]);
      }
    }
    for (let row = 0; row < B.int32.rows; row++) {
      for (let col = 0; col < B.int32.cols; col++) {
        int32Places.push([px + B.int32.x0 + col * B.int32.dx, B.part.h + B.int32.h / 2, B.int32.z + row * B.int32.dz]);
      }
    }

    // tensor core (amber = special)
    addPart(ctx, {
      id: `xsm.tensor${p}`, name: `Tensor core ${p}`, tag: 'Special', sem: 'special', hint: 'unit',
      size: [B.tensor.w, B.tensor.h, B.tensor.d], pos: [px + B.tensor.dx, B.part.h + B.tensor.h / 2, B.tensor.dz], mat: M.special, group: bay,
    });

    // 4 SFUs (amber)
    for (let k = 0; k < B.sfu.n; k++) {
      sfuPlaces.push([px + B.sfu.x0 + k * B.sfu.dx, B.part.h + B.sfu.h / 2, B.sfu.z]);
    }

    // 4 LD/ST units (cyan = data path)
    for (let k = 0; k < B.ldst.n; k++) {
      ldstPlaces.push([px + B.ldst.x0 + k * B.ldst.dx, B.part.h + B.ldst.h / 2, B.ldst.z]);
    }

    // register-file segment (glass — operands flow INTO it)
    addPart(ctx, {
      id: `xsm.reg${p}`, name: `Register file segment ${p}`, tag: 'Data', sem: 'data', hint: 'unit',
      size: [B.reg.w, B.reg.h, B.reg.d], pos: [px, B.part.h + B.reg.h / 2, B.reg.dz], mat: M.glass, group: bay,
    });
  }

  // shared instanced lane arrays (spec: mandatory instancing)
  addInstanced(ctx, {
    id: 'xsm.fp32', name: 'FP32 CUDA cores — 32 lanes × 4 partitions (128/SM)', tag: 'Compute', sem: 'compute', hint: 'lanes',
    size: [B.fp32.w, B.fp32.h, B.fp32.d], places: fp32Places, mat: M.computeCore, group: bay,
    anchorPos: [B.partX[1] + B.fp32.x0 + 7.5 * B.fp32.dx, 1.2, B.fp32.z + 0.5],
  });
  addInstanced(ctx, {
    id: 'xsm.int32', name: 'INT32 cores — 16 lanes × 4 partitions', tag: 'Compute', sem: 'compute', hint: 'lanes',
    size: [B.int32.w, B.int32.h, B.int32.d], places: int32Places, mat: M.computeAlt, group: bay,
    anchorPos: [B.partX[1] + B.int32.x0 + 3.5 * B.int32.dx, 1.2, B.int32.z + 0.5],
  });
  addInstanced(ctx, {
    id: 'xsm.sfu', name: 'SFUs — 4 per partition', tag: 'Special', sem: 'special', hint: 'lanes',
    size: [B.sfu.w, B.sfu.h, B.sfu.d], places: sfuPlaces, mat: M.special, group: bay,
    anchorPos: [B.partX[2] + B.sfu.x0 + 1.5 * B.sfu.dx, 1.2, B.sfu.z],
  });
  addInstanced(ctx, {
    id: 'xsm.ldst', name: 'LD/ST units — 4 per partition', tag: 'Data path', sem: 'data', hint: 'lanes',
    size: [B.ldst.w, B.ldst.h, B.ldst.d], places: ldstPlaces, mat: M.data, group: bay,
    anchorPos: [B.partX[2] + B.ldst.x0 + 1.5 * B.ldst.dx, 1.2, B.ldst.z],
  });

  // ---- shared units across all partitions -----------------------------------------
  // shared memory / L1 band (glass, at the front — the block's scratchpad)
  addPart(ctx, {
    id: 'xsm.smem', name: 'Shared memory / L1 cache', tag: 'Memory', sem: 'data', hint: 'smem',
    size: [B.smem.w, B.smem.h, B.smem.d], pos: [0, B.part.h + B.smem.h / 2, B.smem.z], mat: M.glass, group: bay,
  });
  // instruction cache (control-tinted glass) + constant cache (cyan glass)
  addPart(ctx, {
    id: 'xsm.icache', name: 'L1 instruction cache', tag: 'Control', sem: 'control', hint: 'unit',
    size: [B.icache.w, B.icache.h, B.icache.d], pos: [B.icache.dx, B.icache.h / 2, B.icache.dz], mat: M.glassControl, group: bay,
  });
  addPart(ctx, {
    id: 'xsm.constc', name: 'Constant cache', tag: 'Memory', sem: 'data', hint: 'unit',
    size: [B.constc.w, B.constc.h, B.constc.d], pos: [B.constc.dx, B.constc.h / 2, B.constc.dz], mat: M.glass, group: bay,
  });

  // bay-level anchors
  addAnchor(ctx, 'xsm.overview', [0, 6, 0], 'bay', bay);
  addAnchor(ctx, 'xsm.front', [0, 2, 10], 'bay', bay);

  return bay;
}
