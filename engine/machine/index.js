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
 *     crossbar/NoC with 48 instanced SM ports, 6 L2 slices, 5 memory
 *     controllers, 5 HBM3 stacks around the die edge (3 west + 2 east)
 *   one exploded-SM x-ray bay: 4 partitions (scheduler+dispatch, 16 FP32,
 *     16 INT32, tensor core, 4 SFUs, 4 LD/ST, register-file segment) plus
 *     shared-mem/L1 band, instruction cache, constant cache. The bay is an
 *     X-RAY, not part of the machine silhouette: hidden by default, revealed
 *     when the camera approaches it, when an xsm.* part is hovered, or via
 *     machine.setXray(true). Hidden parts are also removed from raycasting
 *     (layer 0 off) so the empty bay volume cannot be clicked by accident.
 *   stage: fog, hemisphere + key lights, reference floor grid, and a soft
 *     horizon/ground-haze atmosphere (atmosphere.js) that gives the machine
 *     depth; mood regrades retint it with the chapter hue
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
import { buildAtmosphere } from './atmosphere.js';

export { MOODS, applyMood };
export { L as LAYOUT } from './layout.js';
export { bridgeCurve };

/** Lights, fog, floor, atmosphere — the stage the machine sits on. */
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

  const atmo = buildAtmosphere(scene, L.floor.y);
  scene.add(hemi, key, fill, grid);
  return { hemi, key, fill, grid, atmo };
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
  const bay = buildSMBay(ctx);

  const labels = new Labels(ctx);
  const hover = new Hover(ctx);

  /* ---- V8: the exploded-SM bay is an optional x-ray ------------------------
   * Hidden by default so wide/tour frames show one solid machine, never an
   * orphan assembly floating in the background. Revealed by:
   *   - camera proximity (the bay shot / a close orbit),
   *   - hovering any xsm.* component (keyboard nav, inspector links),
   *   - machine.setXray(true) (explicit page mode).
   * While hidden its meshes are also dropped from layer 0, so the page's
   * raycaster (which uses the default layer) cannot pick empty space; the
   * public pickables array is unchanged (dev/pickable assertions keep full
   * coverage). All checks are zero-allocation and run once per frame.
   * ------------------------------------------------------------------------- */
  const bayMeshes = [];
  bay.traverse((o) => { if (o.isMesh || o.isInstancedMesh) bayMeshes.push(o); });
  const bayCenter = new THREE.Vector3();
  bay.getWorldPosition(bayCenter);
  const REVEAL_D2 = 96 * 96;    // start showing well before the bay shot
  const HIDE_D2 = 118 * 118;    // hysteresis: no flicker at the boundary
  const xray = { manual: false, hover: false, near: false };
  let bayVisible = false;
  const syncXray = () => {
    const on = xray.manual || xray.hover || xray.near;
    if (on === bayVisible) return;
    bayVisible = on;
    bay.visible = on;
    for (const m of bayMeshes) {
      if (on) m.layers.enable(0); else m.layers.disable(0);
    }
    if (!on && hover.current && hover.current.startsWith('xsm.')) {
      xray.hover = false;
      hover.set(null);
      labels.hide();
    }
  };
  // Start as an x-ray: not in the silhouette, not pickable, not rendered.
  bay.visible = false;
  for (const m of bayMeshes) m.layers.disable(0);
  // Proximity probe: Scene.onBeforeRender runs once per frame with the camera
  // (no extra draw call, no allocation). The bay is static, so its world
  // centre is cached above.
  const prevSceneBefore = scene.onBeforeRender;
  const sceneProbe = function (renderer, sc, camera, renderTarget) {
    if (prevSceneBefore) prevSceneBefore.call(this, renderer, sc, camera, renderTarget);
    if (!camera || !camera.isCamera) return;
    const limit = xray.near ? HIDE_D2 : REVEAL_D2;
    const near = camera.position.distanceToSquared(bayCenter) < limit;
    if (near !== xray.near) { xray.near = near; syncXray(); }
  };
  scene.onBeforeRender = sceneProbe;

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
      // Hovering part of the exploded SM reveals the x-ray bay (keyboard nav /
      // inspector links can reach it even while it is hidden).
      const wantsBay = !!(id && id.startsWith('xsm.'));
      if (wantsBay !== xray.hover) { xray.hover = wantsBay; syncXray(); }
      hover.set(id);
      if (id) labels.show(id); else labels.hide();
    },

    /** Currently hovered id (or null). */
    hovered() { return hover.current; },

    /**
     * Force the exploded-SM x-ray bay on/off (otherwise proximity + hover
     * decide). Returns nothing; read machine.xrayOn() for the current state.
     */
    setXray(on) { xray.manual = !!on; syncXray(); },

    /** Is the x-ray bay currently visible? */
    xrayOn() { return bayVisible; },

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
      if (scene.onBeforeRender === sceneProbe) scene.onBeforeRender = prevSceneBefore;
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
