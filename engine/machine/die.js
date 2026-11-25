/**
 * die.js — the GPU die: 8 GPCs (each = raster engine + 6 SM blocks),
 * the full-width crossbar/NoC with 48 instanced SM ports, 6 L2 slices,
 * 5 memory controllers on the edges facing 5 HBM3 stacks (3 west + 2 east,
 * on the interposer around the die edge — H100 SXM has 5 × 1024-bit = 5120-bit).
 */

import * as THREE from 'three';
import { L } from './layout.js';
import { addPart, addInstanced, addAnchor } from './parts.js';

export function buildDie(ctx) {
  const { M } = ctx;
  const g = new THREE.Group();
  g.name = 'die';
  ctx.root.add(g);

  // ---- package + silicon ------------------------------------------------------
  addPart(ctx, {
    id: 'die.package', name: 'Package substrate / interposer', tag: 'Structure', sem: 'data', hint: 'die',
    size: [L.package.w, L.package.h, L.package.d], pos: [0, L.package.y, 0], mat: M.structureDark, group: g,
  });
  addPart(ctx, {
    id: 'die.silicon', name: 'GPU die (silicon)', tag: 'Compute', sem: 'compute', hint: 'die',
    size: [L.silicon.w, L.silicon.h, L.silicon.d], pos: [0, L.silicon.y, 0], mat: M.silicon, group: g,
  });

  // ---- 8 GPCs: 2 rows x 4 cols, 6 SMs + raster each ------------------------------
  const { gpc } = L;
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 4; c++) {
      const gi = r * 4 + c;
      const gx = gpc.colsX[c], gz = gpc.rowsZ[r];

      // tray
      addPart(ctx, {
        id: `gpc${gi}`, name: `GPC ${gi} — General Processing Cluster`, tag: 'Compute', sem: 'compute', hint: 'gpc',
        size: [gpc.size.w, gpc.size.h, gpc.size.d], pos: [gx, gpc.size.h / 2, gz], mat: M.tray, group: g,
        anchorPos: [gx, 1.9, gz],
      });

      // 6 SMs (individual meshes: hover needs per-SM identity)
      let si = 0;
      for (const dz of gpc.sm.rowZ) {
        for (const dx of gpc.sm.colX) {
          addPart(ctx, {
            id: `sm.${gi}.${si}`, name: `SM ${gi}.${si} — Streaming Multiprocessor`, tag: 'Compute', sem: 'compute', hint: 'sm',
            size: [gpc.sm.w, gpc.sm.h, gpc.sm.d],
            pos: [gx + dx, gpc.size.h + gpc.sm.h / 2, gz + dz],
            mat: M.compute, group: g,
          });
          si++;
        }
      }

      // raster engine strip
      addPart(ctx, {
        id: `raster.${gi}`, name: `Raster engine (GPC ${gi})`, tag: 'Graphics', sem: 'compute', hint: 'raster',
        size: [gpc.raster.w, gpc.raster.h, gpc.raster.d], pos: [gx, gpc.size.h + gpc.raster.h / 2, gz + gpc.raster.z], mat: M.raster, group: g,
      });
    }
  }

  // ---- crossbar / NoC: full-width glass band + 48 instanced SM ports ---------------
  const x = L.xbar;
  addPart(ctx, {
    id: 'xbar', name: 'Interconnect / Crossbar (NoC)', tag: 'Data path', sem: 'data', hint: 'xbar',
    size: [x.w, x.h, x.d], pos: [0, x.y, x.z], mat: M.ribbon, group: g,
    anchorPos: [0, x.y + 1.2, x.z],
  });
  // 6 contact pads per GPC along the band's rear edge (48 total, one InstancedMesh)
  const portPlaces = [];
  for (let gi = 0; gi < 8; gi++) {
    const gx = gpc.colsX[gi % 4];
    for (let s = 0; s < 6; s++) {
      portPlaces.push([gx - 5.5 + s * 2.2, x.y + x.h / 2 + 0.07, x.z - x.d / 2 + 0.5]);
    }
  }
  addInstanced(ctx, {
    id: 'xbar.ports', name: 'SM ↔ crossbar ports (48)', tag: 'Data path', sem: 'data', hint: 'xbar',
    size: [0.62, 0.14, 0.42], places: portPlaces, mat: M.data, group: g,
    pickable: false, anchored: false,
  });

  // ---- 6 L2 slices (glass — data visibly passes INTO them) ---------------------------
  for (let i = 0; i < 6; i++) {
    addPart(ctx, {
      id: `l2.${i}`, name: `L2 cache — slice ${i}`, tag: 'Memory', sem: 'data', hint: 'l2',
      size: [L.l2.size.w, L.l2.size.h, L.l2.size.d],
      pos: [L.l2.centersX[i], L.l2.size.h / 2, L.l2.z], mat: M.glass, group: g,
    });
  }

  // ---- memory controllers on the left/right edges (one per HBM stack) ----------------
  let mci = 0;
  for (let side = 0; side < 2; side++) {
    for (const mcz of L.memctrl.zs[side]) {
      addPart(ctx, {
        id: `memctrl.${mci}`, name: `Memory controller / PHY ${mci}`, tag: 'Memory', sem: 'data', hint: 'memctrl',
        size: [L.memctrl.size.w, L.memctrl.size.h, L.memctrl.size.d],
        pos: [L.memctrl.x[side], L.memctrl.size.h / 2, mcz], mat: M.data, group: g,
      });
      mci++;
    }
  }

  // ---- 5 HBM3 stacks around the die edge (3 west + 2 east, 5120-bit total): dark base + ONE instanced layer set ----
  const packageTop = L.package.y + L.package.h / 2;   // -2.0, the interposer surface
  const layerPlaces = [];
  let hi = 0;
  for (let side = 0; side < 2; side++) {
    for (const hz of L.hbm.zs[side]) {
      const hx = L.hbm.x[side];
      const baseY = packageTop + L.hbm.base.h / 2;      // seated ON the interposer
      const stackTop = baseY + L.hbm.base.h / 2;        // first DRAM layer sits on the base
      addPart(ctx, {
        id: `hbm.${hi}`, name: `HBM3 stack ${hi}`, tag: 'Memory', sem: 'data', hint: 'hbm',
        size: [L.hbm.base.w, L.hbm.base.h, L.hbm.base.d], pos: [hx, baseY, hz], mat: M.tray, group: g,
        anchorPos: [hx, stackTop + 2.0, hz],
      });
      for (let k = 0; k < L.hbm.layer.n; k++) {
        layerPlaces.push([hx, stackTop + L.hbm.layer.h / 2 + k * (L.hbm.layer.h + L.hbm.layer.gap), hz]);
      }
      hi++;
    }
  }
  addInstanced(ctx, {
    id: 'hbm.layers', name: 'HBM stacked DRAM dies', tag: 'Memory', sem: 'data', hint: 'hbm',
    size: [L.hbm.layer.w, L.hbm.layer.h, L.hbm.layer.d], places: layerPlaces, mat: M.glass, group: g,
    pickable: false, anchored: false,
  });

  // ---- die-level anchors --------------------------------------------------------------
  addAnchor(ctx, 'die.center', [0, 1, 0], 'die', g);
  addAnchor(ctx, 'die.over', [0, 26, 0], 'die', g);

  return g;
}
