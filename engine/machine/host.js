/**
 * host.js — the host side: CPU board + system DRAM (violet) and the
 * cyan PCIe/NVLink bridge to the GPU. The host is the *caller*:
 * violet light, calm, far left of the stage.
 */

import * as THREE from 'three';
import { L } from './layout.js';
import { addPart, addInstanced, addAnchor } from './parts.js';
import { SEM } from '../palette.js';

export function buildHost(ctx) {
  const { M } = ctx;
  const g = new THREE.Group();
  g.name = 'host';
  ctx.root.add(g);

  const h = L.host;

  // PCB
  addPart(ctx, {
    id: 'host.board', name: 'Host CPU board', tag: 'Host', sem: 'host', hint: 'host',
    size: [h.pcb.w, h.pcb.h, h.pcb.d], pos: [h.pcb.x, h.pcb.y, h.pcb.z], mat: M.pcb, group: g,
  });

  // CPU chip (violet emissive) + faint socket rim
  addPart(ctx, {
    id: 'host.cpu', name: 'Host CPU', tag: 'Host', sem: 'host', hint: 'cpu',
    size: [h.cpu.w, h.cpu.h, h.cpu.d], pos: [h.pcb.x + h.cpu.dx, h.cpu.h / 2, h.cpu.dz], mat: M.host, group: g,
  });
  addPart(ctx, {
    id: 'host.socket', name: 'CPU socket', tag: 'Host', sem: 'host', hint: 'cpu',
    size: [h.cpu.w + 1.6, 0.5, h.cpu.d + 1.6], pos: [h.pcb.x + h.cpu.dx, 0.25, h.cpu.dz], mat: M.structure, group: g,
    pickable: false, anchored: false,
  });

  // System DRAM: 4 sticks, one InstancedMesh (glass violet — data passes INTO it)
  const dramPlaces = h.dram.zs.map((z) => [h.dram.x, h.dram.y, z]);
  addInstanced(ctx, {
    id: 'host.dram', name: 'System DRAM (host memory)', tag: 'Host', sem: 'host', hint: 'dram',
    size: [h.dram.w, h.dram.h, h.dram.d], places: dramPlaces, mat: M.glassHost, group: g,
    anchorPos: [h.dram.x, h.dram.y, (h.dram.zs[0] + h.dram.zs[h.dram.zs.length - 1]) / 2],
  });

  // Chipset / I/O (structural, not inspectable)
  addPart(ctx, {
    id: 'host.chipset', name: 'Chipset / I/O', tag: 'Host', sem: 'host', hint: 'host',
    size: [h.chip.w, h.chip.h, h.chip.d], pos: [h.pcb.x + h.chip.dx, h.chip.h / 2, h.chip.dz], mat: M.structure, group: g,
    pickable: false, anchored: false,
  });

  addAnchor(ctx, 'host.over', [h.pcb.x, 6, 0], 'host', g);

  // ---- bridge: host -> die --------------------------------------------------
  const b = L.bridge;
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(...b.from),
    new THREE.Vector3(...b.via),
    new THREE.Vector3(...b.to),
  ]);
  const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, b.radius, 10, false), M.ribbon);
  tube.name = 'bridge.pcie';
  tube.matrixAutoUpdate = false;
  tube.updateMatrix();
  g.add(tube);

  const core = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, b.coreRadius, 6, false), M.bridgeCore);
  core.name = 'bridge.core';
  core.matrixAutoUpdate = false;
  core.updateMatrix();
  core.renderOrder = 3;
  g.add(core);

  ctx.meshes.set('bridge.pcie', tube);
  ctx.describe.set('bridge.pcie', {
    id: 'bridge.pcie', name: 'PCIe / NVLink bridge', tag: 'Host ↔ GPU', sem: 'data',
    hint: { dir: [0, 0.5, 1], dist: 34, fov: 45 },
  });
  tube.userData.componentId = 'bridge.pcie';
  ctx.pickables.push(tube);

  addAnchor(ctx, 'bridge.start', b.from, 'bridge', g);
  addAnchor(ctx, 'bridge.mid', b.via, 'bridge', g);
  addAnchor(ctx, 'bridge.end', b.to, 'bridge', g);
  // same-ID anchor for the pickable itself (flyToAnchor(click target) needs it)
  addAnchor(ctx, 'bridge.pcie', b.via, 'bridge', g);

  return g;
}

/** The bridge curve (flow endpoints reuse the exact same geometry). */
export function bridgeCurve() {
  const b = L.bridge;
  return new THREE.CatmullRomCurve3([
    new THREE.Vector3(...b.from),
    new THREE.Vector3(...b.via),
    new THREE.Vector3(...b.to),
  ]);
}
