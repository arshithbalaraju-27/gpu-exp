/**
 * staging.js — TreeStager (spec §2 + frozen interface §11.2).
 *
 * The stager owns the scene's render-state for the drill-down tree. It does
 * NOT build geometry from scratch — the machine already built the die, GPCs,
 * SMs, crossbar, L2, memory. Instead the stager:
 *
 *   • clones a material per die-visible node (so each can be tweened
 *     independently: opacity, emissive, depthWrite);
 *   • re-skins GPC trays + SM blocks as translucent glass (a glass GPC must
 *     visibly contain its SMs; a glass SM must contain its schedulers/cores);
 *   • builds ONE InstancedMesh per SM-interior part type (13 types) — the
 *     focused SM's interiors resolve in over the last 60% of the camera flight;
 *   • builds the handful of new die-edge geometry the manifest declares
 *     (copy engines, command processor, NVLink pads, L2 ports) — every mesh
 *     carries a manifest node, nothing decorative;
 *   • defuses the machine's floating x-ray bay probe (the bay is an orphan
 *     assembly at tree depth — the stager pages own the scene);
 *   • tweens three render states — solid (focus + children), ghost (ancestor
 *     x-ray glass), dim (everything else) — on the shared engine tween clock;
 *   • flies the camera INTO the focused child via CameraDirector (headless-
 *     safe: no director → states change + events fire, camera untouched);
 *   • builds lazy fresnel-rim shells on ancestors + lazy teaching mini-scenes.
 *
 * Performance bar: geometry built once, instancing mandatory, zero per-frame
 * allocations (drift/fog write via onUpdate into preallocated matrices),
 * draw calls < 300 at the heaviest level.
 */

import * as THREE from 'three';
import { MANIFEST, SM_INTERIOR, nodeById, childrenOf, pathTo, parentOf, siblingsOf } from './manifest.js';
import { tweens } from '../tween.js';
import { boxGeo } from '../machine/parts.js';
import { PALETTE, SEM } from '../palette.js';

/* ============================================================================
 * Constants
 * ========================================================================== */

const STATE = {
  // colorScale attenuates lit/diffuse color per state. A brightly lit surface
  // (the silver wafer) at 10% alpha still reads mid-gray in linear-space
  // blending — ghosts must darken their color, not just their opacity.
  solid:   { opacity: 1.0,  emissive: 1.0,  depthWrite: true,  colorScale: 1.0 },
  glass:   { opacity: 0.52, emissive: 0.85, depthWrite: false, colorScale: 1.0 }, // live container (units)
  shell:   { opacity: 0.17, emissive: 0.55, depthWrite: false, colorScale: 1.0 }, // spatial grouping (GPC) — halo, not slab
  ghost:   { opacity: 0.10, emissive: 0.28, depthWrite: false, colorScale: 0.16 }, // spec ~0.10 presence (was 0.07 → ancestors invisible, "floating in void")
  dim:     { opacity: 0.24, emissive: 0.45, depthWrite: false, colorScale: 0.50 },
  dimShell: { opacity: 0.13, emissive: 0.32, depthWrite: false, colorScale: 0.34 }, // off-path containers: presence, not slab
  hidden:  { opacity: 0.0,  emissive: 0.0,  depthWrite: false, colorScale: 0.0 },
};

// FogExp2 density per tree depth (current level crisp, deeper/farther hazy).
const FOG_DENSITY = [0.0026, 0.006, 0.020, 0.040, 0.080, 0.12];

// Camera near per tree depth (log depth buffer keeps far at 1200).
const CAM_NEAR = [0.5, 0.2, 0.05, 0.02, 0.01, 0.008];

// Interior part types that are *units inside a partition* (vs SM structure).
const UNIT_TYPES = new Set(['fp32', 'int32', 'tensor', 'sfu', 'ldst', 'fp64']);

// Fixed 3/4 viewing diagonal for SM-interior levels (~27° elevation): lane
// rows read as 3D boxes with faces + gaps, and the enclosing SM tile /
// partition shells stay in frame as spatial context — never top-down slabs.
const INTERIOR_VIEW_DIR = [0.8, 0.55, 0.75];

const TWEEN_MS = 340;          // 300–380ms cubicInOut
const TWEEN_TAG = 'st';        // tween supersede tag prefix
const GHOST_RIM_SCALE = 1.035;
const MAX_RIMS = 6;

const _v3 = new THREE.Vector3();
const _v3b = new THREE.Vector3();
const _v3c = new THREE.Vector3();
const _v3d = new THREE.Vector3();
const _v3e = new THREE.Vector3();
const _center = new THREE.Vector3();
const _size = new THREE.Vector3();
const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3(1, 1, 1);
const _col = new THREE.Color();

/* ============================================================================
 * Pure state function (spec §11.2 — tests use this without a scene)
 * ========================================================================== */

const SM_ID_RE = /^(sm\.\d+\.\d+)\./;

/**
 * Compute {ghost, dim, solid} id-arrays for a focus path.
 *   solid = focused + childrenOf(focused)
 *   ghost = ancestors on the path
 *   dim   = everything else visible (die-visible + the focused SM's expanded
 *           template siblings)
 *
 * @param {Node[]} path — ancestor chain [gpu, …, focused] (from MANIFEST.pathTo)
 * @param {object} M    — MANIFEST
 */
export function stateSetsFor(path, M) {
  if (!path || !path.length) return { ghost: [], dim: [], solid: [] };
  const focused = path[path.length - 1];

  const solidIds = new Set([focused.id]);
  for (const c of M.childrenOf(focused.id)) solidIds.add(c.id);

  const ghostIds = new Set(path.slice(0, -1).map((n) => n.id));

  const dimIds = [];
  for (const n of M.nodes) {
    if (!solidIds.has(n.id) && !ghostIds.has(n.id)) dimIds.push(n.id);
  }

  // If the path enters an SM, the SM's expanded template nodes that aren't
  // solid or ghost are dim (siblings / cousins of the focus subtree).
  let smId = null;
  for (const n of path) { if (n.template) { smId = n.id; break; } }
  if (!smId && focused.template) smId = focused.id;
  if (smId) {
    const sm = M.nodeById(smId);
    if (sm) {
      const tpl = M.template(sm);
      for (const t of tpl) {
        if (!solidIds.has(t.id) && !ghostIds.has(t.id)) dimIds.push(t.id);
      }
    }
  }

  return { ghost: [...ghostIds], dim: dimIds, solid: [...solidIds] };
}

/* ============================================================================
 * TreeStager
 * ========================================================================== */

export class TreeStager {
  /**
   * @param {object} opts
   * @param {object} opts.machine  — buildMachine() result
   * @param {object} opts.scene    — THREE.Scene (the stager pages own it)
   * @param {object} [opts.director] — CameraDirector (optional, headless-safe)
   * @param {object} [opts.camera]   — THREE.PerspectiveCamera (for near/far)
   * @param {boolean} [opts.reducedMotion] — instant swaps + 200ms crossfades
   */
  constructor({ machine, scene, director = null, camera = null, reducedMotion = false }) {
    this.machine = machine;
    this.scene = scene;
    this.director = director;
    this.camera = camera;
    this.reducedMotion = reducedMotion;

    /** @type {Map<string, {materials: THREE.Material[], original: THREE.Material[], node: object}>} */
    this.nodeMats = new Map();
    /** @type {Map<string, THREE.Object3D>} stager-built anchors for interior nodes */
    this.interiorAnchors = new Map();
    /** @type {Map<string, THREE.InstancedMesh>} part type → live instanced mesh */
    this.liveMeshes = new Map();
    /** @type {Map<string, string[]>} part type → instanceId → nodeId lookup */
    this.instanceNodeMap = new Map();
    /** @type {Map<string, THREE.Object3D>} stager-built geometry (hostif.copy etc) */
    this.stagerMeshes = new Map();
    /** @type {Map<string, THREE.Object3D>} fresnel rim shells (lazy) */
    this.rimShells = new Map();
    /** @type {Map<string, THREE.Object3D>} teaching mini-scenes (lazy) */
    this.teachingScenes = new Map();
    /** @type {Map<string, THREE.Color>} per-instance color cache */
    this.instanceColors = new Map();

    this._focusPath = [];
    this._listeners = new Map(); // event → Set<cb>
    this._built = false;
    this._disposed = false;
    this._emissiveScale = 1.0;
    this._hoverId = null;
    this._hoverPulse = 0;
    this._frameLock = null; // deep-level drift guard ({target,dir,dist,slack})
    this._originalFog = scene ? scene.fog : null;
    this._originalOnBeforeRender = scene ? scene.onBeforeRender : null;
    this._interiorMeshList = null;
  }

  /* ---- frozen interface (§11.2) ------------------------------------------- */

  /**
   * Build the stager's render state. Must be called once after machine build.
   * Clones materials, re-skins containers, builds instanced interiors + new
   * die-edge geometry, defuses the bay probe.
   */
  build() {
    if (this._built) return this;
    const M = this.machine.materials;
    const ctx = this.machine._ctx;

    // 1. Defuse the x-ray bay proximity probe (the bay is an orphan assembly
    //    at tree depth — the stager's instanced interiors own SM interiors).
    //    NB: three.js calls scene.onBeforeRender every frame, so it must remain
    //    a function — we swap in a no-op instead of nulling it.
    if (this.scene) {
      this._originalOnBeforeRender = this.scene.onBeforeRender;
      this.scene.onBeforeRender = function noopOnBeforeRender() {};
    }
    this.machine.setXray(false);

    // 2. Clone a material per die-visible node (per-node tweenable state).
    for (const node of MANIFEST.nodes) {
      if (!node.meta.dieVisible) continue;
      this._cloneNodeMaterials(node, M, ctx);
    }

    // 3. Re-skin GPC trays + SM blocks as translucent glass (containers).
    this._reskinContainers(M);

    // 4. Build instanced SM interiors (13 part types × 1 InstancedMesh each).
    this._buildInstancedInteriors(M);

    // 5. Build new die-edge geometry (copy engines, cmd proc, NVLink, L2 ports).
    this._buildStagerGeometry(M);

    // 6. Set initial focus to the root.
    this._focusPath = MANIFEST.pathTo('gpu');
    this._applyStates(this._focusPath, true);
    // place the camera at the root's entry pose immediately (otherwise it
    // sits at its construction position — the scene origin — and sees void)
    this._flyToNode(this._focusPath[this._focusPath.length - 1], true);

    this._built = true;
    return this;
  }

  /**
   * Set the focus path directly (spec §11.2). Used by tests + external QA.
   * @param {string[]} ids — ancestor chain [gpu, …, focused]
   */
  setFocusPath(ids) {
    const path = ids.map((id) => nodeById(id)).filter(Boolean);
    if (!path.length) return;
    this._focusPath = path;
    this._applyStates(path, false);
    this._emitChange();
  }

  /**
   * Drill into a descendant node (spec §2). Sets path = full ancestor chain,
   * one camera flight, one change event.
   * @param {string} nodeId
   */
  drillIn(nodeId) {
    const node = nodeById(nodeId);
    if (!node) return;
    // drilling into the currently-focused node is a no-op
    if (this._focusPath.length && this._focusPath[this._focusPath.length - 1].id === nodeId) return;

    const path = MANIFEST.pathTo(nodeId);
    this._focusPath = path;
    this._applyStates(path, false);
    this._flyToNode(node);
    this._emitChange();
  }

  /** Ascend one level (spec §2). Reverses drillIn. */
  drillOut() {
    if (this._focusPath.length <= 1) return;
    const path = this._focusPath.slice(0, -1);
    this._focusPath = path;
    this._applyStates(path, false);
    this._flyToNode(path[path.length - 1]);
    this._emitChange();
  }

  /** Expand an SM's template (spec §11.2 — exposed for external callers). */
  expandTemplate(smNodeId) {
    const sm = nodeById(smNodeId);
    if (!sm || !sm.template) return null;
    return MANIFEST.template(sm);
  }

  /** Subscribe to change events. @param {'change'} event */
  on(event, cb) {
    if (!this._listeners.has(event)) this._listeners.set(event, new Set());
    this._listeners.get(event).add(cb);
    return () => this._listeners.get(event)?.delete(cb);
  }

  /** Per-frame update (hover pulse + deep-level drift guard; the tween clock is advanced by machine.update). */
  update(dt) {
    if (this._hoverId) {
      this._hoverPulse += dt * 3;
      const pulse = 0.5 + 0.5 * Math.sin(this._hoverPulse);
      this._applyHoverPulse(pulse);
    }
    this._applyFrameLock();
  }

  /**
   * Deep-level drift guard. CameraDirector's ambient drift (±1.4 world
   * units, a function of time only) is fine at root/GPC scale but swamps
   * SM-interior framings (fit distances ~1–3.5). This runs AFTER
   * director.update in the frame loop: while the framing holds, project the
   * camera back into a small slack sphere around the commanded pose. The
   * camera keeps a breath of drift direction but can never wander inside
   * geometry. Released on free-orbit mode or when another flight (the
   * navigator's) takes the target elsewhere — no fighting over the camera.
   */
  _applyFrameLock() {
    const lock = this._frameLock;
    const d = this.director;
    const cam = this.camera;
    if (!lock || !d || !cam) return;
    if (d.mode === 'free') { this._frameLock = null; return; }
    if (tweens.isActive('director.fly')) return; // any flight in progress
    const poseT = d.pose && d.pose.target;
    if (poseT) {
      const dx = poseT.x - lock.target.x;
      const dy = poseT.y - lock.target.y;
      const dz = poseT.z - lock.target.z;
      const release = 0.35 * lock.dist + 0.1;
      if (dx * dx + dy * dy + dz * dz > release * release) {
        this._frameLock = null; // an external flyTo owns the camera now
        return;
      }
    }
    _v3d.set(
      lock.target.x + lock.dir.x * lock.dist,
      lock.target.y + lock.dir.y * lock.dist,
      lock.target.z + lock.dir.z * lock.dist,
    );
    _v3e.set(cam.position.x - _v3d.x, cam.position.y - _v3d.y, cam.position.z - _v3d.z);
    const len = Math.hypot(_v3e.x, _v3e.y, _v3e.z);
    if (len > lock.slack) {
      const k = lock.slack / len;
      cam.position.set(_v3d.x + _v3e.x * k, _v3d.y + _v3e.y * k, _v3d.z + _v3e.z * k);
      cam.lookAt(lock.target);
    }
  }

  /** Restore original materials + remove stager geometry. */
  dispose() {
    if (this._disposed) return;
    // restore materials
    for (const [, { materials, original, node }] of this.nodeMats) {
      const meshes = this._nodeMeshes(node);
      for (let i = 0; i < meshes.length; i++) {
        if (original[i]) meshes[i].material = original[i];
      }
    }
    // remove stager-built geometry
    for (const obj of this.stagerMeshes.values()) {
      obj.parent?.remove(obj);
      obj.geometry?.dispose?.();
    }
    // remove instanced interiors
    for (const mesh of this.liveMeshes.values()) {
      mesh.parent?.remove(mesh);
      mesh.geometry?.dispose?.();
      mesh.material?.dispose?.();
    }
    // remove rim shells + teaching scenes
    for (const obj of this.rimShells.values()) {
      obj.parent?.remove(obj);
      obj.geometry?.dispose?.();
      obj.material?.dispose?.();
    }
    for (const obj of this.teachingScenes.values()) {
      obj.parent?.remove(obj);
      obj.traverse((c) => { c.geometry?.dispose?.(); c.material?.dispose?.(); });
    }
    // restore scene state
    if (this.scene) {
      this.scene.onBeforeRender = typeof this._originalOnBeforeRender === 'function'
        ? this._originalOnBeforeRender
        : function noopOnBeforeRender() {};
      if (this._originalFog !== undefined) this.scene.fog = this._originalFog;
    }
    this.nodeMats.clear();
    this.liveMeshes.clear();
    this.stagerMeshes.clear();
    this.rimShells.clear();
    this.teachingScenes.clear();
    this._disposed = true;
  }

  /* ---- getters ------------------------------------------------------------ */

  /** @returns {{ghost:string[], dim:string[], solid:string[]}} */
  get states() {
    return stateSetsFor(this._focusPath, MANIFEST);
  }

  /** @returns {string[]} */
  get focusPath() {
    return this._focusPath.map((n) => n.id);
  }

  /** @returns {THREE.InstancedMesh[]} */
  get interiorMeshes() {
    if (!this._interiorMeshList) {
      this._interiorMeshList = [...this.liveMeshes.values()];
    }
    return this._interiorMeshList;
  }

  /** Is this node interactive (a live child of the focused node)? */
  isInteractive(nodeId) {
    if (!this._focusPath.length) return false;
    const focused = this._focusPath[this._focusPath.length - 1];
    if (nodeId === focused.id) return true;
    const children = childrenOf(focused.id);
    return children.some((c) => c.id === nodeId);
  }

  /* ---- quality + hover ---------------------------------------------------- */

  setEmissiveScale(v) {
    this._emissiveScale = v;
    for (const { materials } of this.nodeMats.values()) {
      for (const mat of materials) {
        if (mat.userData.baseEmissive !== undefined) {
          mat.emissiveIntensity = mat.userData.baseEmissive * v;
        }
      }
    }
    for (const mesh of this.liveMeshes.values()) {
      const mat = mesh.material;
      if (mat.userData.baseEmissive !== undefined) {
        mat.emissiveIntensity = mat.userData.baseEmissive * v;
      }
    }
  }

  setHover(id) {
    // machine-backed ids delegate to machine.setHover; interior ids pulse here
    const prev = this._hoverId;
    this._hoverId = id;
    this._hoverPulse = 0;
    if (prev && prev !== id) this._clearHoverPulse(prev);
    // machine-backed hover
    if (this.machine.describe(id)) {
      this.machine.setHover(id);
    } else {
      this.machine.setHover(null);
    }
  }

  /* ---- pick support ------------------------------------------------------- */

  /** Resolve a raycast hit (mesh + instanceId) to a manifest node id. */
  nodeAt(mesh, instanceId = -1) {
    if (!mesh) return null;
    // machine pickable?
    const compId = mesh.userData.componentId;
    if (compId) return MANIFEST.nodeForComponent(compId);
    // stager instanced interior?
    for (const [type, liveMesh] of this.liveMeshes) {
      if (liveMesh === mesh) {
        const map = this.instanceNodeMap.get(type + ':full') || this.instanceNodeMap.get(type);
        return map && map[instanceId] ? map[instanceId] : null;
      }
    }
    // stager-built geometry (pads)?
    for (const [nodeId, obj] of this.stagerMeshes) {
      if (obj === mesh) return nodeId;
    }
    return null;
  }

  /** All raycastable stager meshes (interiors + pad geometry). */
  get pickables() {
    const list = [...this.liveMeshes.values()];
    for (const obj of this.stagerMeshes.values()) list.push(obj);
    return list;
  }

  /* ---- internal: material cloning ---------------------------------------- */

  _nodeMeshes(node) {
    const ctx = this.machine._ctx;
    const meshes = [];
    if (node.meshes) {
      for (const mid of node.meshes) {
        const m = ctx.meshes.get(mid);
        if (m) meshes.push(m);
      }
    }
    return meshes;
  }

  _cloneNodeMaterials(node, M, ctx) {
    const meshes = this._nodeMeshes(node);
    if (!meshes.length) return;
    const cloned = [];
    const original = [];
    for (const mesh of meshes) {
      const orig = mesh.material;
      const clone = orig.clone();
      clone.transparent = true;
      clone.userData = { ...orig.userData, baseEmissive: orig.userData.baseEmissive ?? orig.emissiveIntensity ?? 0.4 };
      mesh.material = clone;
      cloned.push(clone);
      original.push(orig);
    }
    this.nodeMats.set(node.id, { materials: cloned, original, node });
  }

  _reskinContainers(M) {
    // Replace a node's material + nodeMats entry in one step (the mesh's
    // material changes twice — clone then reskin — so the entry's materials
    // array must point at the FINAL clone; entry.original keeps the machine's
    // true original for dispose()).
    const replace = (nodeId, mesh, newMat) => {
      mesh.material = newMat;
      const entry = this.nodeMats.get(nodeId);
      if (entry) entry.materials = [newMat];
      else this.nodeMats.set(nodeId, { materials: [newMat], original: [newMat], node: nodeById(nodeId) });
    };

    // GPC trays → compute-green HALO shell (a GPC is a compute grouping: its
    // glass must read as a green region visibly containing its SMs — a halo
    // box, not a dark slab that swallows them)
    for (let g = 0; g < 8; g++) {
      const mesh = this.machine._ctx.meshes.get(`gpc${g}`);
      if (!mesh) continue;
      const glass = M.compute.clone();
      glass.transparent = true;
      glass.opacity = 0.17;
      glass.depthWrite = false;
      glass.renderOrder = 2;
      glass.userData = { ...M.compute.userData, baseEmissive: 0.55, isContainer: true, isShell: true };
      replace(`gpc.${g}`, mesh, glass);
    }

    // SM blocks → compute glass ~0.55 (a glass SM must contain schedulers + cores)
    for (let g = 0; g < 8; g++) {
      for (let s = 0; s < 6; s++) {
        const mesh = this.machine._ctx.meshes.get(`sm.${g}.${s}`);
        if (!mesh) continue;
        const glass = M.compute.clone();
        glass.color.set(PALETTE.green); // full-strength compute green over the wafer
        glass.transparent = true;
        glass.opacity = 0.55;
        glass.depthWrite = false;
        glass.renderOrder = 2;
        glass.userData = { ...M.compute.userData, baseEmissive: 0.7, isContainer: true };
        replace(`sm.${g}.${s}`, mesh, glass);
      }
    }

    // The GPU body (die.package + die.silicon) keeps its _cloneNodeMaterials
    // clones — full-opacity at root focus, ghost x-ray when a child is focused.
  }

  /* ---- internal: instanced interiors ------------------------------------- */

  _buildInstancedInteriors(M) {
    const types = SM_INTERIOR.types;
    // Capacity: six SMs' worth per type — at GPC level the focused GPC shows
    // its six glass SMs with their interiors ("a glass SM must visibly contain
    // its schedulers and cores"). Deeper levels fill only the focused SM; the
    // other slots stay scale-0. One draw call per part type, always.
    const SLOTS = 6;
    for (const [typeName, spec] of Object.entries(types)) {
      const per = spec.places.length;
      const cap = per * SLOTS;
      const geo = boxGeo(spec.size[0], spec.size[1], spec.size[2]);
      const baseMat = this._materialForSem(spec.sem, M);
      const mat = baseMat.clone();
      mat.transparent = true;
      mat.userData = { ...baseMat.userData, baseEmissive: baseMat.userData.baseEmissive ?? 0.4 };
      const mesh = new THREE.InstancedMesh(geo, mat, cap);
      mesh.frustumCulled = false;
      mesh.visible = false; // hidden until GPC/SM depth
      mesh.renderOrder = 3;
      mesh.userData.stagerType = typeName;
      // init all instances to scale 0 (hidden)
      for (let i = 0; i < cap; i++) {
        _m4.makeScale(0, 0, 0);
        mesh.setMatrixAt(i, _m4);
        mesh.setColorAt(i, _col.setRGB(1, 1, 1));
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      this.scene.add(mesh);
      this.liveMeshes.set(typeName, mesh);
      // build instanceId → nodeId map (partition-major, per SM)
      const nodeMap = this._buildInstanceNodeMap(typeName, per);
      this.instanceNodeMap.set(typeName, nodeMap);
    }
  }

  _buildInstanceNodeMap(typeName, count) {
    const map = new Array(count);
    // We don't know the SM id yet (focused at runtime) — the map is
    // role-path-relative; nodeAt prepends the focused SM id.
    const perPart = { fp32: 16, int32: 16, sfu: 4, ldst: 4 };
    const isPart = ['fp32', 'int32', 'tensor', 'sfu', 'ldst', 'fp64'].includes(typeName);
    if (typeName === 'sched' || typeName === 'disp' || typeName === 'reg' || typeName === 'part') {
      for (let p = 0; p < 4; p++) map[p] = `${typeName}.${p}`;
    } else if (typeName === 'smem' || typeName === 'icache' || typeName === 'constc') {
      map[0] = typeName;
    } else if (isPart) {
      const pp = perPart[typeName] || 1;
      for (let p = 0; p < 4; p++) {
        for (let i = 0; i < pp; i++) {
          map[p * pp + i] = `part.${p}.${typeName}`;
        }
      }
    }
    return map;
  }

  _materialForSem(sem, M) {
    switch (sem) {
      case 'compute': return M.compute;
      case 'data': return M.data;
      case 'control': return M.control;
      case 'special': return M.special;
      case 'host': return M.host;
      case 'stall': return M.stall;
      default: return M.compute;
    }
  }

  _fillLiveInteriors(smIds, solidSet, depth = 2) {
    if (!smIds || !smIds.length) return;
    const types = SM_INTERIOR.types;
    const SLOTS = 6;
    // Per-level presence: at GPC depth interiors are the "what's underneath"
    // density inside glass SMs; at SM depth and below they are the subject.
    // instanceColor multiplies diffuse, NOT emissive — so off-path instances
    // must also lose the material's glow or they neon-wash the frame.
    // Level contrast: depth ≥3 the shared green emissive of the full-opacity
    // instance material made dim structural slabs (part/smem/reg) read as
    // flat green planes filling the frame. Lower the shared glow so dim
    // structure goes dark gray-green while solid lanes stay bright via their
    // white instanceColor diffuse.
    const instEmissive = depth <= 1 ? 0.5 : depth === 2 ? 0.55 : 0.18;
    const dimRGB = depth <= 1 ? 0.48 : depth === 2 ? 0.34 : depth === 3 ? 0.18 : 0.11;

    for (const [typeName, spec] of Object.entries(types)) {
      const mesh = this.liveMeshes.get(typeName);
      if (!mesh) continue;
      const per = spec.places.length;
      const nodeMap = this.instanceNodeMap.get(typeName);
      const full = new Array(per * SLOTS).fill(null);
      const base = mesh.material.userData.baseEmissive ?? 0.4;
      mesh.material.emissiveIntensity = base * instEmissive;

      // Level culling: once the focus is inside a partition, only the focal
      // partition's units stay; other partitions' units are noise at this
      // distance (their slabs/schedulers/registers remain as structure).
      const cullOffPartition = depth >= 3 && UNIT_TYPES.has(typeName);
      for (let slot = 0; slot < SLOTS; slot++) {
        const smId = smIds[slot];
        if (!smId) {
          for (let i = 0; i < per; i++) {
            _m4.makeScale(0, 0, 0);
            mesh.setMatrixAt(slot * per + i, _m4);
          }
          continue;
        }
        const smWorld = this.machine.anchorWorld(smId, _v3b) || _v3b.set(0, 0, 0);
        for (let i = 0; i < per; i++) {
          const idx = slot * per + i;
          const rolePath = nodeMap && nodeMap[i];
          const nodeId = rolePath ? `${smId}.${rolePath}` : null;
          full[idx] = nodeId;
          const isSolid = nodeId && solidSet.has(nodeId);
          if (cullOffPartition && !isSolid) {
            _m4.makeScale(0, 0, 0);
            mesh.setMatrixAt(idx, _m4);
            continue;
          }
          const [lx, ly, lz] = spec.places[i];
          _v3.set(smWorld.x + lx, smWorld.y + ly, smWorld.z + lz);
          _m4.compose(_v3, _q, _s);
          mesh.setMatrixAt(idx, _m4);
          // color: solid (white) if this instance's node is in the solid set,
          // else dim — the "what's underneath" reading at one glance
          if (isSolid) {
            mesh.setColorAt(idx, _col.setRGB(1, 1, 1));
          } else {
            mesh.setColorAt(idx, _col.setRGB(dimRGB, dimRGB, dimRGB));
          }
        }
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      this.instanceNodeMap.set(typeName + ':full', full);
    }
  }

  _isAncestorPath(nodeId, focusedId) {
    // is nodeId an ancestor of focusedId (or equal)?
    if (nodeId === focusedId) return true;
    let cur = parentOf(focusedId);
    while (cur) {
      if (cur.id === nodeId) return true;
      cur = parentOf(cur.id);
    }
    return false;
  }

  _showInteriors(show) {
    for (const mesh of this.liveMeshes.values()) {
      mesh.visible = show;
    }
  }

  /* ---- internal: stager-built geometry ----------------------------------- */

  _buildStagerGeometry(M) {
    for (const node of MANIFEST.nodes) {
      if (!node.bind) continue;
      if (node.bind.type === 'pads') {
        this._buildPads(node, M);
      }
      // teaching nodes get lazily built on focus
    }
  }

  _buildPads(node, M) {
    const { size, places } = node.bind;
    const geo = boxGeo(size[0], size[1], size[2]);
    const baseMat = this._materialForSem(node.role ? MANIFEST.roles[node.role].sem : 'data', M);
    const mat = baseMat.clone();
    mat.transparent = true;
    mat.userData = { ...baseMat.userData, baseEmissive: baseMat.userData.baseEmissive ?? 0.4 };
    const mesh = new THREE.InstancedMesh(geo, mat, places.length);
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    mesh.userData.componentId = null;
    mesh.userData.stagerNode = node.id;
    for (let i = 0; i < places.length; i++) {
      _v3.set(places[i][0], places[i][1], places[i][2]);
      _m4.compose(_v3, _q, _s);
      mesh.setMatrixAt(i, _m4);
    }
    mesh.instanceMatrix.needsUpdate = true;
    this.scene.add(mesh);
    this.stagerMeshes.set(node.id, mesh);
    // clone material for state control
    this.nodeMats.set(node.id, { materials: [mat], original: [baseMat], node });
  }

  /* ---- internal: teaching mini-scenes (lazy) ------------------------------ */

  _buildTeachingScene(node) {
    if (this.teachingScenes.has(node.id)) return this.teachingScenes.get(node.id);
    const bind = node.bind;
    if (!bind || bind.type !== 'teaching') return null;

    const M = this.machine.materials;
    const group = new THREE.Group();
    group.visible = false;
    group.userData.stagerNode = node.id;

    const sem = MANIFEST.roles[node.role]?.sem || 'data';
    const baseMat = this._materialForSem(sem, M);
    const mat = baseMat.clone();
    mat.transparent = true;
    mat.userData = { ...baseMat.userData, baseEmissive: 0.6 };

    const worldPos = this._nodeWorldPos(node, _v3);

    if (bind.kind === 'warp') {
      // 32 lanes = 1 warp
      for (let i = 0; i < 32; i++) {
        const g = boxGeo(0.05, 0.05, 0.05);
        const m = new THREE.Mesh(g, mat);
        m.position.set(worldPos.x + (i - 16) * 0.08, worldPos.y, worldPos.z);
        m.renderOrder = 4;
        group.add(m);
      }
    } else if (bind.kind === 'banks') {
      // 32 banks
      for (let i = 0; i < 32; i++) {
        const g = boxGeo(0.04, 0.04, 0.04);
        const m = new THREE.Mesh(g, mat);
        m.position.set(worldPos.x + (i - 16) * 0.07, worldPos.y, worldPos.z);
        m.renderOrder = 4;
        group.add(m);
      }
    } else if (bind.kind === 'line') {
      // 4 × 32B sectors
      for (let i = 0; i < 4; i++) {
        const g = boxGeo(0.5, 0.15, 0.3);
        const m = new THREE.Mesh(g, mat);
        m.position.set(worldPos.x + (i - 1.5) * 0.6, worldPos.y, worldPos.z);
        m.renderOrder = 4;
        group.add(m);
      }
    } else if (bind.kind === 'channel' || bind.kind === 'if') {
      // wide bus bar
      const g = boxGeo(3, 0.12, 0.4);
      const m = new THREE.Mesh(g, mat);
      m.position.copy(worldPos);
      m.renderOrder = 4;
      group.add(m);
    } else if (bind.kind === 'dies') {
      // 4-layer magnified stack
      for (let i = 0; i < 4; i++) {
        const g = boxGeo(2.5, 0.2, 2.5);
        const m = new THREE.Mesh(g, mat);
        m.position.set(worldPos.x, worldPos.y + i * 0.35, worldPos.z);
        m.renderOrder = 4;
        group.add(m);
      }
    }

    this.scene.add(group);
    this.teachingScenes.set(node.id, group);
    return group;
  }

  /* ---- internal: rim shells (lazy) --------------------------------------- */

  _buildRimShell(node) {
    if (this.rimShells.has(node.id)) return this.rimShells.get(node.id);
    const M = this.machine.materials;
    const sem = MANIFEST.roles[node.role]?.sem || 'data';
    // SEM values are palette hex strings already (compute: '#76b900'), not
    // palette key names — use them directly.
    const colorHex = SEM[sem] || PALETTE.cyan;
    const mat = new THREE.LineBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: true,
    });
    // shell geometry from the node's true world box (mesh nodes union their
    // meshes; template/interior ancestors get their instance-union box — the
    // old dieVisible-only gate left partition/SM-interior ancestors rimless)
    const box = this._nodeWorldBox(node, node.role === 'partition');
    box.getCenter(_center);
    box.getSize(_size);
    const geo = boxGeo(
      Math.max(_size.x * GHOST_RIM_SCALE, 0.05),
      Math.max(_size.y * GHOST_RIM_SCALE, 0.05),
      Math.max(_size.z * GHOST_RIM_SCALE, 0.05),
    );
    // Sparse edges only: a filled additive BackSide shell floods every pixel
    // with the parent's palette color once the camera is inside its volume.
    // Twelve world-space edges preserve enclosure without obscuring children.
    const shell = new THREE.LineSegments(new THREE.EdgesGeometry(geo), mat);
    shell.renderOrder = 5;
    shell.position.copy(_center);
    shell.visible = false;
    this.scene.add(shell);
    this.rimShells.set(node.id, shell);
    return shell;
  }

  /* ---- internal: state application --------------------------------------- */

  _applyStates(path, instant) {
    const sets = stateSetsFor(path, MANIFEST);
    const focused = path[path.length - 1];
    const depth = focused.meta.depth;
    const dur = (instant || this.reducedMotion) ? (this.reducedMotion ? 200 : 0) : TWEEN_MS;

    // Die-visible nodes: tween opacity/emissive per state. Children of the
    // focused node resolve in over the LAST 60% of the camera flight (the
    // flight is ~1.2s; children wait ~40% then fade in).
    const solidSet = new Set(sets.solid);
    const ghostSet = new Set(sets.ghost);
    const dimSet = new Set(sets.dim);
    const childDelay = (instant || this.reducedMotion) ? 0 : 0.48;

    for (const [nodeId, { materials, node }] of this.nodeMats) {
      let st;
      let delay = 0;
      const isContainer = materials[0]?.userData?.isContainer;
      const isShell = materials[0]?.userData?.isShell;
      if (solidSet.has(nodeId)) {
        st = isContainer ? (isShell ? STATE.shell : STATE.glass) : STATE.solid;
        if (nodeId !== focused.id) delay = childDelay;
      } else if (ghostSet.has(nodeId)) {
        st = STATE.ghost;
      } else if (dimSet.has(nodeId)) {
        st = isContainer ? STATE.dimShell : STATE.dim;
      } else {
        st = STATE.hidden;
      }
      this._tweenNodeState(nodeId, materials, st, dur, delay);
    }

    // Stager-built geometry (pads) is already in nodeMats — handled above.

    // Instanced interiors: root hides them. A GPC shows its six glass SMs'
    // interiors ("a glass SM must visibly contain its schedulers and cores").
    // Any deeper focus keeps the focused SM's interiors resolved.
    let interiorSmIds = [];
    if (focused.role === 'gpc') {
      interiorSmIds = MANIFEST.childrenOf(focused.id).filter((c) => c.role === 'sm').map((c) => c.id);
    } else {
      for (const n of path) {
        if (n.template) { interiorSmIds = [n.id]; break; }
      }
    }
    if (interiorSmIds.length) {
      this._fillLiveInteriors(interiorSmIds, solidSet, depth);
      this._showInteriors(true);
    } else {
      this._showInteriors(false);
    }

    // Teaching scenes: show the focused node's if it's teaching
    for (const [nodeId, group] of this.teachingScenes) {
      group.visible = (nodeId === focused.id && focused.meta?.teaching);
    }
    if (focused.meta?.teaching && !this.teachingScenes.has(focused.id)) {
      const scene = this._buildTeachingScene(focused);
      if (scene) scene.visible = true;
    }

    // Rim shells: ancestors get fresnel rims
    this._updateRims(sets.ghost, dur);

    // Fog per depth
    if (this.scene) {
      const fogDensity = FOG_DENSITY[Math.min(depth, FOG_DENSITY.length - 1)] || 0.0026;
      if (!this.scene.fog) {
        this.scene.fog = new THREE.FogExp2(0x07090d, fogDensity);
      } else if (this.scene.fog.isFogExp2) {
        tweens.to(this.scene.fog, { density: fogDensity }, { duration: dur / 1000, ease: 'cubicInOut', tag: TWEEN_TAG + ':fog' });
      } else {
        this.scene.fog = new THREE.FogExp2(0x07090d, fogDensity);
      }
    }

    // Camera near per depth
    if (this.camera) {
      const near = CAM_NEAR[Math.min(depth, CAM_NEAR.length - 1)] || 0.5;
      this.camera.near = near;
      this.camera.updateProjectionMatrix();
    }

    // Context dimming: host.* meshes + floor → dim at depth ≥ 1
    this._dimContext(depth >= 1);
  }

  _tweenNodeState(nodeId, materials, st, dur, delay = 0) {
    for (const mat of materials) {
      this._tweenMaterial(mat, st, dur, TWEEN_TAG + ':' + nodeId, delay);
    }
  }

  _tweenMaterial(mat, st, dur, tag, delay = 0) {
    const base = mat.userData.baseEmissive ?? 0.4;
    // Capture the material's authored color once, so state attenuation always
    // restores the palette color before scaling (no cumulative darkening).
    if (!mat.userData.baseColor) mat.userData.baseColor = mat.color.clone();
    const colorScale = st.colorScale ?? 1;
    const applyColor = () => {
      mat.color.copy(mat.userData.baseColor).multiplyScalar(colorScale);
    };
    // Solid (opacity ≈ 1) bodies MUST render in the opaque pass. A transparent
    // material with depthWrite:true — the die bodies — depth-sorts by object
    // center and erases every translucent, non-depth-writing sibling (the SM
    // tiles) that drew before it, which is what blacked out half the die.
    // Translucent containers keep depthWrite off so their children show.
    const setFlags = () => {
      const opaque = mat.opacity >= 0.98;
      mat.transparent = !opaque;
      mat.depthWrite = opaque;
    };
    if (dur <= 0) {
      mat.opacity = st.opacity;
      mat.emissiveIntensity = base * st.emissive * this._emissiveScale;
      applyColor();
      setFlags();
      return;
    }
    tweens.to(mat, {
      opacity: st.opacity,
      emissiveIntensity: base * st.emissive * this._emissiveScale,
    }, {
      duration: dur / 1000,
      delay,
      ease: 'cubicInOut',
      tag,
      onUpdate: () => { applyColor(); setFlags(); },
    });
  }

  _updateRims(ghostIds, dur) {
    // Only the IMMEDIATE ancestor gets an enclosure OUTLINE: die-sized faces
    // would flood the whole frame, so only the 12 box edges are drawn.
    const rimId = ghostIds.length ? ghostIds[ghostIds.length - 1] : null;
    for (const [nodeId, shell] of this.rimShells) {
      if (nodeId === rimId) {
        shell.visible = true;
        tweens.to(shell.material, { opacity: 0.28 }, { duration: dur / 1000, ease: 'cubicInOut', tag: TWEEN_TAG + ':rim:' + nodeId });
      } else {
        shell.visible = false;
        shell.material.opacity = 0;
      }
    }
    if (rimId && !this.rimShells.has(rimId)) {
      const node = nodeById(rimId);
      if (node) {
        this._buildRimShell(node);
        const shell = this.rimShells.get(rimId);
        shell.visible = true;
        tweens.to(shell.material, { opacity: 0.28 }, { duration: dur / 1000, ease: 'cubicInOut', tag: TWEEN_TAG + ':rim:' + rimId });
      }
    }
  }

  _dimContext(dim) {
    const ctx = this.machine._ctx;
    const factor = dim ? 0.5 : 1.0;
    // host.* meshes
    for (const [id, mesh] of ctx.meshes) {
      if (id.startsWith('host.') || id === 'floor') {
        const mat = mesh.material;
        if (mat && mat.userData.baseEmissive !== undefined) {
          // context meshes use their own materials — don't clone, just scale
          if (!mat.userData._ctxBaseEmissive) mat.userData._ctxBaseEmissive = mat.userData.baseEmissive;
          mat.emissiveIntensity = mat.userData._ctxBaseEmissive * factor;
        }
      }
    }
  }

  /* ---- internal: camera flight ------------------------------------------- */

  _flyToNode(node, instant) {
    if (!this.director || !this.camera) return;
    const wp = this._nodeWorldPos(node, _v3c);
    if (!wp) return;
    const hint = node.hint || MANIFEST.roles[node.role]?.hint;
    if (!hint) return;

    const fov = (hint.fov || 42) - 4;
    const meshes = this._nodeMeshes(node);
    // Interior (template) and teaching nodes have no machine meshes — the
    // authored hint.dist framing is what buried the camera at unit depth.
    // Mesh nodes (root/GPC/SM) keep their authored framing exactly.
    const isInterior = !meshes.length && (!!node.anchorPlan?.sm || !!node.meta?.teaching);

    let dist, ux, uy, uz, tx, ty, tz;
    if (isInterior) {
      // Fit the focus node's TRUE world box (partition focus includes its
      // children) so every child is visible as a distinct object with
      // comfortable margin — never inside a mesh, never grazing flat planes.
      const includeChildren = node.role === 'partition';
      const box = this._nodeWorldBox(node, includeChildren);
      box.getCenter(_center);
      box.getSize(_size);
      tx = _center.x; ty = _center.y; tz = _center.z;
      const r = _size.length() * 0.5 || 0.4; // bounding-sphere radius
      const vHalf = (fov * Math.PI / 180) * 0.5;
      const fit = r / Math.max(Math.sin(vHalf), 1e-3);
      // Leaves get extra margin so the slab + sibling structure stay in
      // frame as context; the partition frames itself + all six unit rows.
      const margin = includeChildren ? 1.35
        : (UNIT_TYPES.has(node.bind?.part) ? 1.6 : 1.35);
      dist = Math.max(fit * margin, r * 2.2, 0.4);
      // Mild elevated 3/4 view, fixed diagonal: reads lane rows as 3D boxes
      // with faces and gaps (never top-down slabs) and keeps the enclosing
      // SM tile / partition shells visible as spatial context.
      const dir = INTERIOR_VIEW_DIR;
      const dl = Math.hypot(dir[0], dir[1], dir[2]) || 1;
      ux = dir[0] / dl; uy = dir[1] / dl; uz = dir[2] / dl;
    } else {
      const r = this._nodeBoundingRadius(node);
      dist = Math.max(hint.dist || 12, r * 1.2);
      const dir = hint.dir || [0.2, 0.5, 1];
      const dl = Math.hypot(dir[0], dir[1], dir[2]) || 1;
      ux = dir[0] / dl; uy = dir[1] / dl; uz = dir[2] / dl;
      tx = wp.x; ty = wp.y; tz = wp.z;
    }

    this.director.flyTo({
      position: [tx + ux * dist, ty + uy * dist, tz + uz * dist],
      target: [tx, ty, tz],
      fov,
    }, {
      // duration 0 → tween resolves on the next update (instant first pose)
      duration: instant ? 0 : (this.reducedMotion ? 0.3 : 1.2),
    });

    // Drift guard for interior depths only (mesh depths tolerate drift).
    if (isInterior) {
      if (!this._frameLock) {
        this._frameLock = { target: new THREE.Vector3(), dir: new THREE.Vector3(), dist: 0, slack: 0 };
      }
      this._frameLock.target.set(tx, ty, tz);
      this._frameLock.dir.set(ux, uy, uz);
      this._frameLock.dist = dist;
      this._frameLock.slack = Math.max(0.10 * dist, 0.06);
    } else {
      this._frameLock = null;
    }
  }

  _nodeWorldPos(node, out) {
    if (node.anchor) {
      return this.machine.anchorWorld(node.anchor, out) || out.set(0, 0, 0);
    }
    if (node.anchorPlan) {
      if (node.anchorPlan.sm) {
        // interior node: SM world + local offset
        const smWorld = this.machine.anchorWorld(node.anchorPlan.sm, _v3b) || _v3b.set(0, 0, 0);
        const [lx, ly, lz] = node.anchorPlan.local;
        return out.set(smWorld.x + lx, smWorld.y + ly, smWorld.z + lz);
      }
      if (node.anchorPlan.base) {
        const base = this.machine.anchorWorld(node.anchorPlan.base, _v3b) || _v3b.set(0, 0, 0);
        const [ox, oy, oz] = node.anchorPlan.offset || [0, 0, 0];
        return out.set(base.x + ox, base.y + oy, base.z + oz);
      }
    }
    // fallback: first mesh position
    const meshes = this._nodeMeshes(node);
    if (meshes.length) return meshes[0].getWorldPosition(out);
    return out.set(0, 0, 0);
  }

  _nodeBoundingRadius(node) {
    const meshes = this._nodeMeshes(node);
    if (meshes.length) {
      const box = new THREE.Box3().setFromObject(meshes[0]);
      const size = new THREE.Vector3();
      box.getSize(size);
      return Math.max(size.x, size.y, size.z) * 0.5;
    }
    if (node.bind?.size) {
      return Math.max(node.bind.size[0], node.bind.size[1], node.bind.size[2]) * 0.5;
    }
    if (node.anchorPlan?.sm) {
      // interior node — estimate from SM interior type
      return 0.5;
    }
    return 2.0;
  }

  /**
   * TRUE world AABB of a node — the framing primitive for interior levels.
   * Mesh nodes: union of all their machine meshes. Interior (template)
   * nodes: union of the node's bind-range instance boxes (SM world + place,
   * ± type size/2). Teaching/other: anchor ± a modest half-extent. With
   * includeChildren, unions in the non-teaching children's boxes (used to
   * frame a partition together with its unit rows).
   */
  _nodeWorldBox(node, includeChildren = false, out = new THREE.Box3()) {
    const meshes = this._nodeMeshes(node);
    if (meshes.length) {
      for (const m of meshes) out.expandByObject(m);
    } else if (node.bind?.part && SM_INTERIOR.types[node.bind.part] && node.anchorPlan?.sm) {
      const spec = SM_INTERIOR.types[node.bind.part];
      const smWorld = this.machine.anchorWorld(node.anchorPlan.sm, _v3b) || _v3b.set(0, 0, 0);
      const from = node.bind.from ?? 0;
      const to = node.bind.to ?? spec.places.length;
      const hx = spec.size[0] * 0.5, hy = spec.size[1] * 0.5, hz = spec.size[2] * 0.5;
      for (let i = from; i < to; i++) {
        const p = spec.places[i];
        if (!p) continue;
        const cx = smWorld.x + p[0], cy = smWorld.y + p[1], cz = smWorld.z + p[2];
        out.expandByPoint(_v3.set(cx - hx, cy - hy, cz - hz));
        out.expandByPoint(_v3.set(cx + hx, cy + hy, cz + hz));
      }
    } else {
      const wp = this._nodeWorldPos(node, _v3);
      let hx = 1, hy = 1, hz = 1;
      let minY = wp.y - hy, maxY = wp.y + hy;
      if (node.bind?.size) {
        hx = node.bind.size[0] * 0.5; hy = node.bind.size[1] * 0.5; hz = node.bind.size[2] * 0.5;
        minY = wp.y - hy; maxY = wp.y + hy;
      } else if (node.bind?.type === 'teaching') {
        // Match _buildTeachingScene exactly: the old fixed 1–1.2 unit shots
        // cropped these world-space strips and drift could look along them.
        const kind = node.bind.kind;
        if (kind === 'warp') { hx = 1.265; hy = 0.025; hz = 0.025; }
        else if (kind === 'banks') { hx = 1.105; hy = 0.02; hz = 0.02; }
        else if (kind === 'line') { hx = 1.15; hy = 0.075; hz = 0.15; }
        else if (kind === 'channel' || kind === 'if') { hx = 1.5; hy = 0.06; hz = 0.2; }
        else if (kind === 'dies') { hx = 1.25; hz = 1.25; }
        else { hx = 1.5; hy = 0.9; hz = 1.5; }
        minY = kind === 'dies' ? wp.y - 0.1 : wp.y - hy;
        maxY = kind === 'dies' ? wp.y + 1.15 : wp.y + hy;
      } else if (node.meta?.teaching) {
        hx = 1.5; hy = 0.9; hz = 1.5;
        minY = wp.y - hy; maxY = wp.y + hy;
      }
      // _v3 aliases wp: save scalar center coordinates before either corner
      // mutates it (otherwise the second X/Z extreme collapses back to wp).
      const wx = wp.x, wz = wp.z;
      out.expandByPoint(_v3.set(wx - hx, minY, wz - hz));
      out.expandByPoint(_v3d.set(wx + hx, maxY, wz + hz));
    }
    if (includeChildren) {
      const kids = childrenOf(node.id);
      if (kids) {
        for (const c of kids) {
          if (c.meta?.teaching) continue; // floating mini-scenes: not framing content
          this._nodeWorldBox(c, false, out);
        }
      }
    }
    if (out.isEmpty()) {
      const wp = this._nodeWorldPos(node, _v3) || _v3.set(0, 0, 0);
      out.expandByPoint(wp);
    }
    return out;
  }

  /* ---- internal: hover pulse --------------------------------------------- */

  _applyHoverPulse(pulse) {
    const entry = this.nodeMats.get(this._hoverId);
    if (entry) {
      for (const mat of entry.materials) {
        const base = mat.userData.baseEmissive ?? 0.4;
        mat.emissiveIntensity = base * (1 + pulse * 0.5) * this._emissiveScale;
      }
    }
  }

  _clearHoverPulse(prevId) {
    const entry = this.nodeMats.get(prevId);
    if (entry) {
      const sets = stateSetsFor(this._focusPath, MANIFEST);
      let st = STATE.dim;
      if (sets.solid.includes(prevId)) {
        st = entry.materials[0]?.userData?.isContainer ? STATE.glass : STATE.solid;
      } else if (sets.ghost.includes(prevId)) st = STATE.ghost;
      const base = entry.materials[0]?.userData?.baseEmissive ?? 0.4;
      for (const mat of entry.materials) {
        mat.emissiveIntensity = base * st.emissive * this._emissiveScale;
      }
    }
  }

  /* ---- internal: events --------------------------------------------------- */

  _emitChange() {
    const cbs = this._listeners.get('change');
    if (!cbs) return;
    const event = {
      path: this.focusPath,
      node: this._focusPath.length ? this._focusPath[this._focusPath.length - 1] : null,
      states: this.states,
    };
    for (const cb of cbs) {
      try { cb(event); } catch (e) { /* listener errors are non-fatal */ }
    }
  }
}
