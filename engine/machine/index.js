/**
 * machine/index.js — the Machine: one procedural 3D model of the whole
 * GPU system used by every chapter.
 *
 *   import { buildMachine, MOODS, applyMood } from './engine/machine/index.js';
 *   const machine = buildMachine(scene, { mood: 'boot' });
 *   scene.add is handled internally; machine.root is the graph.
 *
 * What it builds (see layout.js for proportions):
 *   host CPU board + system DRAM (violet) at far left
 *   PCIe/NVLink bridge (cyan glass tube) to the die
 *   the die: 8 GPCs (raster engine + 6 SM blocks each), full-width
 *     crossbar/NoC with 48 instanced SM ports, 6 L2 slices, 6 memory
 *     controllers, 6 HBM stacks around the die edge (3 left + 3 right)
 *   one exploded-SM x-ray bay: 4 partitions (scheduler+dispatch, 16 FP32,
 *     16 INT32, tensor core, 4 SFUs, 4 LD/ST, register-file segment) plus
 *     shared-mem/L1 band, instruction cache, constant cache
 *   stage: fog, hemisphere + key lights, reference floor grid
 *
 * Behavior:
 *   - unlabeled by default; hover via machine.setHover(id) (page raycasts
 *     machine.pickables, reads object.userData.componentId)
 *   - named anchors for every component (machine.anchors / machine.anchorWorld)
 *     with camera hints in userData.hint {dir,dist,fov}
 *   - geometry built once; labels/shells built lazily once per component
 *   - machine.update(dt) advances hover/label animation AND the shared
 *     engine tween clock (engine/tween.js) — pages never call tweens.update
 */

import * as THREE from 'three';
import { createMaterials } from './materials.js';
import { makeCtx } from './parts.js';
import { buildHost, bridgeCurve } from './host.js';
import { buildDie } from './die.js';
import { buildSMBay } from './sm.js';
import { Labels, Hover } from './labels.js';
import { L } from './layout.js';
import { tweens } from '../tween.js';
import { PALETTE, SEM } from '../palette.js';
import { MOODS, applyMood } from './mood.js';

export { MOODS, applyMood };
export { L as LAYOUT } from './layout.js';
export { bridgeCurve };

/** Lights, fog, floor — the stage the machine sits on. */
function buildStage(scene) {
  scene.fog = new THREE.FogExp2(0x07090d, 0.0026);
  scene.background = new THREE.Color(0x07090d);

  const hemi = new THREE.HemisphereLight(0x26364a, 0x05070a, 0.55);
  const key = new THREE.DirectionalLight(0xcfe6ff, 1.15);
  key.position.set(60, 110, 70);
  const fill = new THREE.DirectionalLight(0x40536e, 0.5);
  fill.position.set(-90, 50, -60);

  const grid = new THREE.GridHelper(L.floor.size, L.floor.divisions, 0x1a2533, 0x0c1119);
  grid.position.y = L.floor.y;
  const gridMat = grid.material;
  gridMat.transparent = true;
  gridMat.opacity = 0.5;
  gridMat.depthWrite = false;

  scene.add(hemi, key, fill, grid);
  return { hemi, key, fill, grid };
}

/**
 * Build the whole machine into `scene`.
 * @param {THREE.Scene} scene
 * @param {object} [opts]  { mood='boot' } initial regrade
 * @returns {object} machine handle (see file header)
 */
export function buildMachine(scene, opts = {}) {
  const root = new THREE.Group();
  root.name = 'machine';
  scene.add(root);

  const M = createMaterials();
  const ctx = makeCtx(root, M);
  const stage = buildStage(scene);

  buildHost(ctx);
  buildDie(ctx);
  buildSMBay(ctx);

  const labels = new Labels(ctx);
  const hover = new Hover(ctx);

  const machine = {
    root,
    scene,
    stage,
    materials: M,
    lights: stage,
    anchors: ctx.anchors,
    pickables: ctx.pickables,
    _ctx: ctx,
    _labels: labels,
    _hover: hover,

    /** Named anchor by id (Object3D with userData.hint {dir,dist,fov}). */
    anchor(id) {
      const a = ctx.anchors.get(id);
      if (!a) console.warn('[machine] unknown anchor: ' + id);
      return a;
    },

    /** Zero-allocation world position of an anchor (writes into `out`). */
    anchorWorld(id, out) {
      const a = ctx.anchors.get(id);
      if (!a) { console.warn('[machine] unknown anchor: ' + id); out.set(0, 0, 0); return out; }
      return a.getWorldPosition(out);
    },

    /** Component metadata by id: { id, name, tag, sem, hint }. */
    describe(id) { return ctx.describe.get(id) || null; },

    /** All component metadata (for keyboard nav / inspector wiring). */
    describeAll() { return Array.from(ctx.describe.values()); },

    /** All anchor ids (for shot lists, minimaps). */
    anchorIds() { return Array.from(ctx.anchors.keys()); },

    /**
     * Hover a component id (label sprite + outline glow), or null to clear.
     * Pages get ids from raycasting machine.pickables → object.userData.componentId.
     */
    setHover(id) {
      hover.set(id);
      if (id) labels.show(id); else labels.hide();
    },

    /** Currently hovered id (or null). */
    hovered() { return hover.current; },

    /** Quality-ladder hook: dim/boost every emissive material (1 = neutral). */
    setEmissiveScale(v) { M.setEmissiveScale(v); },

    /** X-ray hook: global glass opacity (0.05..1). */
    setGlassOpacity(o) { M.setGlassOpacity(o); },

    /**
     * Per-frame update. Advances the shared tween clock (engine/tween.js)
     * plus hover/label animation. Call once per rendered frame.
     */
    update(dt) {
      tweens.update(dt);
      hover.update(dt);
      labels.update(dt);
    },

    dispose() {
      tweens.clear();
      scene.remove(root);
      root.traverse((o) => {
        if (o.isMesh || o.isInstancedMesh || o.isSprite) {
          // shared geometries/materials are NOT disposed here (module caches);
          // only instance/sprite-specific resources.
          if (o.isInstancedMesh) o.dispose();
          if (o.isSprite && o.material.map) o.material.map.dispose();
        }
      });
    },
  };

  // initial mood regrade (instant — boot state)
  if (opts.mood) applyMood(machine, opts.mood, { duration: 0 });

  return machine;
}

export { PALETTE, SEM };
export default buildMachine;
