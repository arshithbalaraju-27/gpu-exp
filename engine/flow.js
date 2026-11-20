/**
 * flow.js — the Flow Engine: literal data flows between components.
 *
 *   FlowPath    — a CatmullRom route between two anchors (optional via
 *                 points; auto-arc when none), plus an optional visible
 *                 glass conduit. The path IS the emitter: one pooled
 *                 InstancedMesh for packets + one for trails — never
 *                 per-packet meshes, zero per-frame allocation.
 *
 * Numbers are real, and the encoding is the teaching point:
 *   bandwidth      -> density (spawn interval shrinks as bandwidth grows)
 *   transactions   -> packet count (burst(n) = n transactions)
 *   latency        -> travel time (latencyCycles * timeScale; the TRUE
 *                     cycle count is kept and surfaced in tooltips)
 *
 * Semantic colors: cyan=data, green=compute results, violet=host,
 * red=stalled/waiting. Congestion is visual: setCongestion(0..1) makes
 * packets decelerate into a queue near the destination, cluster, shift
 * red as they wait, and arrivals throttle — the queue physically grows.
 * Clear it and the backlog drains.
 *
 * Public API (see docs/engine-api.md):
 *   new FlowSystem(scene, { timeScale, qualityScale })
 *   system.createPath({ id, from, to, via?, color?, name?, bandwidth?,
 *                        latencyCycles?, transactionRate?, tube?, capacity? })
 *   path.setRate(bw, latencyCycles) / path.setCongestion(k) / path.burst(n)
 *   path.setEnabled(on) / path.tooltip() / path.stats()
 *   system.update(dt) / setPaused(b) / setQualityScale(k) / path(id)
 *   system.pickables — conduit meshes with userData.pathId (hover tooltips)
 *
 * Scenario traces (spec §4.2 — the five flow forms, nothing else):
 *   system.createTrace({ id, form, from, to, via?, color?, laneCount?, … })
 *   forms: lane-pulse | merge-split | issue-wave | queue-backpressure |
 *          scatter-ghost
 *   trace.setMerge({ rays?, bars?, ghosts?, lit?, splitAt? })
 *   system.trace(id) / system.remove(id) / system.removeAllTraces()
 */

import * as THREE from 'three';
import { SEM, PALETTE } from './palette.js';

const _v3 = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m4 = new THREE.Matrix4();
const _one = new THREE.Vector3(1, 1, 1);
const _fwd = new THREE.Vector3(0, 0, 1);

const TRAIL_SEGMENTS = 3;   // ghost copies behind each packet
const QUEUE_ZONE = 0.90;     // normalized u where congestion parks packets
const QUEUE_GAP = 0.028;     // parked spacing (normalized u)

/** Resolve an endpoint (Object3D anchor | Vector3 | [x,y,z]) into `out`. */
function resolveEndpoint(ep, out) {
  if (!ep) return false;
  if (ep.isObject3D) { ep.getWorldPosition(out); return true; }
  if (Array.isArray(ep)) { out.set(ep[0], ep[1], ep[2]); return true; }
  if (ep.isVector3) { out.copy(ep); return true; }
  return false;
}

export class FlowPath {
  /** Built by FlowSystem.createPath — use that. */
  constructor(scene, p, timeScale) {
    this.id = p.id;
    this.name = p.name || p.id || 'flow';
    this.semantic = p.color || 'data';
    this.colorHex = PALETTE[this.semantic] || (typeof p.color === 'string' && p.color[0] === '#' ? p.color : SEM.data);
    this.bandwidth = p.bandwidth ?? null;          // GB/s — density fact
    this.latencyCycles = p.latencyCycles ?? null;   // TRUE cycles — tooltip fact
    this.transactionRate = p.transactionRate ?? null;
    this.timeScale = timeScale;
    this.enabled = true;
    this.paused = false;

    // per-instance colors (module scratch would clobber across paths)
    this._colBase = new THREE.Color(this.colorHex);
    this._colRed = new THREE.Color(SEM.stall);
    this._col = new THREE.Color();
    this._tgt = new THREE.Vector3();
    this._tangent = new THREE.Vector3();

    // ---- route --------------------------------------------------------------
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    resolveEndpoint(p.from, a);
    resolveEndpoint(p.to, b);
    const pts = [a.clone()];
    if (p.via) for (const v of p.via) pts.push(Array.isArray(v) ? new THREE.Vector3(...v) : v.clone());
    if (!p.via || p.via.length === 0) {
      const mid = a.clone().lerp(b, 0.5);
      mid.y += a.distanceTo(b) * 0.10 + 0.6; // gentle arc — flows read as streams
      pts.push(mid);
    }
    pts.push(b.clone());
    this.curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.5);
    this.length = this.curve.getLength();

    // ---- optional visible conduit ---------------------------------------------
    this.tube = null;
    if (p.tube === 'glass') {
      const geo = new THREE.TubeGeometry(this.curve, Math.min(96, Math.max(24, (this.length * 1.2) | 0)), 0.34, 6, false);
      const mat = new THREE.MeshBasicMaterial({
        color: this._colBase.clone().multiplyScalar(0.5),
        transparent: true, opacity: 0.16,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      });
      this.tube = new THREE.Mesh(geo, mat);
      this.tube.renderOrder = 4;
      this.tube.userData.pathId = this.id;
      this.tube.matrixAutoUpdate = false;
      this.tube.updateMatrix();
      scene.add(this.tube);
    }

    // ---- pooled packets: ONE InstancedMesh + ONE trail mesh ---------------------
    const capacity = Math.max(8, (p.capacity ?? 96) | 0);
    this.capacity = capacity;
    this._effCapacity = capacity; // qualityScale cap

    const packetGeo = new THREE.BoxGeometry(0.5, 0.5, 2.0);   // long axis = Z
    const trailGeo = new THREE.BoxGeometry(0.32, 0.32, 1.5);
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    this.packets = new THREE.InstancedMesh(packetGeo, mat, capacity);
    this.trails = new THREE.InstancedMesh(trailGeo, mat, capacity * TRAIL_SEGMENTS);
    this.packets.renderOrder = 10;
    this.trails.renderOrder = 9;
    this.packets.frustumCulled = false;
    this.trails.frustumCulled = false;
    this.packets.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3).fill(1), 3);
    this.trails.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * TRAIL_SEGMENTS * 3).fill(1), 3);
    this.packets.count = 0;
    this.trails.count = 0;
    scene.add(this.packets, this.trails);

    // ---- packet state: struct-of-arrays pool ------------------------------------
    this.active = 0;
    this.u = new Float32Array(capacity);
    this.speed = new Float32Array(capacity);
    this.wait = new Float32Array(capacity);
    this.queued = new Float32Array(capacity);
    this._order = new Int32Array(capacity);
    for (let i = 0; i < capacity; i++) this._order[i] = i;

    this._spawnTimer = 0;
    this._spawnInterval = 0.8;
    this._travelTime = 2.2;
    this.congestion = 0;
    this.queueCount = 0;
    this.t = 0;
    this._updateDerived();
  }

  /** bandwidth -> spawn density; latencyCycles -> travel time. */
  _updateDerived() {
    if (this.bandwidth != null) {
      // 3350 GB/s -> ~4/s ; 32 GB/s -> ~0.4/s (the PCIe trickle IS the lesson)
      this._spawnInterval = Math.max(0.10, (32 / Math.sqrt(Math.max(1, this.bandwidth))) * 0.45);
    }
    if (this.latencyCycles != null) {
      // timeScale = display-seconds per 100 true cycles
      const ts = this.timeScale > 0 ? this.timeScale : 1.4;
      this._travelTime = Math.min(14, Math.max(0.6, (this.latencyCycles * ts) / 100));
    }
  }

  /** Change the real numbers live — density/speed follow. */
  setRate(bandwidth, latencyCycles) {
    if (bandwidth != null) this.bandwidth = bandwidth;
    if (latencyCycles != null) this.latencyCycles = latencyCycles;
    this._updateDerived();
    return this;
  }

  /** Congestion 0..1 — the memory wall, made visible. */
  setCongestion(k) {
    this.congestion = Math.max(0, Math.min(1, k));
    return this;
  }

  /** Fire n packets at once (transaction burst). */
  burst(n) {
    for (let i = 0; i < (n | 0); i++) this._spawn();
    return this;
  }

  setEnabled(on) {
    this.enabled = !!on;
    this.packets.visible = on;
    this.trails.visible = on;
    if (this.tube) this.tube.visible = on;
    return this;
  }

  setPaused(b) { this.paused = !!b; return this; }

  /** Page-wide timeScale change (seconds per 100 cycles). */
  setTimeScale(ts) { this.timeScale = ts; this._updateDerived(); return this; }

  _spawn() {
    if (this.active >= this._effCapacity) return;
    const i = this.active++;
    this.u[i] = 0;
    this.speed[i] = 0.85 + Math.random() * 0.3;
    this.wait[i] = 0;
    this.queued[i] = 0;
  }

  _kill(i) {
    const last = --this.active;
    if (i !== last) {
      this.u[i] = this.u[last];
      this.speed[i] = this.speed[last];
      this.wait[i] = this.wait[last];
      this.queued[i] = this.queued[last];
    }
  }

  /** HUD tooltip payload — name + real numbers, always. */
  tooltip() {
    const parts = [this.name];
    if (this.bandwidth != null) parts.push(`${this.bandwidth} GB/s`);
    if (this.transactionRate != null) parts.push(`${this.transactionRate} trans/s`);
    if (this.latencyCycles != null) parts.push(`~${this.latencyCycles} cy`);
    if (this.queueCount > 0) parts.push(`${this.queueCount} queued`);
    return parts.join(' · ');
  }

  /** Live stats for the HUD. */
  stats() {
    return {
      id: this.id, active: this.active, queued: this.queueCount,
      congestion: this.congestion, bandwidth: this.bandwidth,
      latencyCycles: this.latencyCycles,
    };
  }

  /** Sample the route at normalized u into `out` (constant speed). */
  pointAt(u, out) {
    return this.curve.getPointAt(Math.max(0, Math.min(1, u)), out);
  }

  update(dt) {
    if (!this.enabled || this.paused) {
      this.packets.count = 0;
      this.trails.count = 0;
      return;
    }
    this.t += dt;

    // ---- emission (back-pressure under congestion) -----------------------------
    if (this.congestion < 0.95) {
      const interval = this._spawnInterval * (1 + this.congestion * 2.2);
      this._spawnTimer += dt;
      while (this._spawnTimer >= interval) {
        this._spawnTimer -= interval;
        this._spawn();
      }
    }

    // ---- advance ---------------------------------------------------------------
    for (let i = 0; i < this.active; i++) {
      this.queued[i] = 0;
      // crawling into the jam: decelerate hard near the destination under load
      let f = 1;
      if (this.congestion > 0 && this.u[i] > QUEUE_ZONE - 0.15) f = 1 - this.congestion * 0.85;
      this.u[i] += (dt * this.speed[i] * f) / this._travelTime;
      this.wait[i] = Math.max(0, this.wait[i] - dt * 2);
    }

    // ---- congestion pile: arrivals throttle; the queue grows BACKWARD -----------
    let queueCount = 0;
    if (this.congestion > 0 && this.active > 0) {
      this._sortActive();
      const headWall = 1 - 0.095 * this.congestion; // arrivals throttle with congestion
      let wall = headWall;
      for (let k = this.active - 1; k >= 0; k--) {
        const i = this._order[k];
        if (this.u[i] > wall - QUEUE_GAP) {
          this.u[i] = wall - QUEUE_GAP;      // park it, touching the packet ahead
          this.queued[i] = 1;
          this.wait[i] += dt;                // waiting -> red-shift
          wall = this.u[i];
          queueCount++;
        } else break; // everyone behind is still free-flowing
      }
    }
    this.queueCount = queueCount;

    // ---- retire arrived packets ------------------------------------------------------
    for (let i = this.active - 1; i >= 0; i--) {
      if (this.u[i] >= 1) this._kill(i);
    }

    // ---- write instances (zero allocation) ---------------------------------------------
    let n = 0, tn = 0;
    for (let i = 0; i < this.active; i++) {
      const u = Math.max(0, Math.min(1, this.u[i]));
      this.curve.getPointAt(u, this._tgt);
      this.curve.getTangentAt(u, this._tangent).normalize();

      const heat = Math.min(1, this.wait[i] * 1.8);
      this._col.copy(this._colBase);
      if (heat > 0) this._col.lerp(this._colRed, heat);
      const dimK = this.queued[i] ? 0.55 : 1.0;

      _q.setFromUnitVectors(_fwd, this._tangent); // long axis (Z) along the route
      _m4.compose(this._tgt, _q, _one);
      this.packets.setMatrixAt(n, _m4);
      this.packets.instanceColor.setXYZ(n, this._col.r * dimK, this._col.g * dimK, this._col.b * dimK);

      // short trail: ghost samples behind the head, fading
      for (let s = 1; s <= TRAIL_SEGMENTS; s++) {
        const tailU = Math.max(0, u - (s * 1.7) / this.length);
        this.curve.getPointAt(tailU, this._tgt);
        this.curve.getTangentAt(tailU, this._tangent).normalize();
        const f = (1 - s * 0.28) * 0.55;
        _v3.set(f, f, f);
        _q.setFromUnitVectors(_fwd, this._tangent);
        _m4.compose(this._tgt, _q, _v3);
        this.trails.setMatrixAt(tn, _m4);
        this.trails.instanceColor.setXYZ(tn, this._col.r * f * dimK, this._col.g * f * dimK, this._col.b * f * dimK);
        tn++;
      }
      n++;
    }
    this.packets.count = n;
    this.trails.count = tn;
    this.packets.instanceMatrix.needsUpdate = true;
    this.trails.instanceMatrix.needsUpdate = true;
    this.packets.instanceColor.needsUpdate = true;
    this.trails.instanceColor.needsUpdate = true;
  }

  /** Order active pool indices by u ascending (insertion sort — pools are small). */
  _sortActive() {
    const ord = this._order;
    for (let i = 1; i < this.active; i++) {
      const v = ord[i];
      const uv = this.u[v];
      let j = i - 1;
      while (j >= 0 && this.u[ord[j]] > uv) { ord[j + 1] = ord[j]; j--; }
      ord[j + 1] = v;
    }
  }

  dispose(scene) {
    if (this.tube) { scene.remove(this.tube); this.tube.geometry.dispose(); this.tube.material.dispose(); }
    scene.remove(this.packets, this.trails);
    this.packets.geometry.dispose();
    this.trails.geometry.dispose();
    this.packets.material.dispose();
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// FlowTrace — the five scenario forms (spec §4.2, nothing else).
//
// A trace hugs real geometry: its route runs through machine anchors/coords,
// and it renders ONE InstancedMesh of shape-glyph pulse heads + ONE
// InstancedMesh of trail companions (soft trail, transaction bars, ghost
// bars, or the ⏱ wait glyph). Struct-of-arrays pools, zero per-frame
// allocation — same discipline as FlowPath.
//
//   lane-pulse          a coherent wavefront of light sweeping ALONG the
//                       route — short bright band + soft trail; laneCount is
//                       the wave's vertical extent (parallel sub-pulses)
//   merge-split         N thin rays from the source VISIBLY MERGE into M
//                       transaction bars at a boundary plane; grey ghost
//                       bars can ride along (fetched-but-unused bytes)
//   issue-wave          one green pulse sweeping a 32-lane row in one clock
//   queue-backpressure  stalled arrivals pile up — spacing compresses, the
//                       queue GROWS BACKWARD away from the bottleneck,
//                       red-shifts, ⏱ marks the wait
//   scatter-ghost       grey ghost bars (fetched-but-unused) paired with the
//                       lit (wanted) bars
//
// Shape glyphs pair with color (color is never the only signal):
// data=ring, compute=triangle, host=square, control=diamond, stall=⏱.
// ─────────────────────────────────────────────────────────────────────────────

export const FLOW_FORMS = [
  'lane-pulse', 'merge-split', 'issue-wave', 'queue-backpressure', 'scatter-ghost',
];

const _up = new THREE.Vector3(0, 1, 0);
const _right = new THREE.Vector3(1, 0, 0);
const _s3 = new THREE.Vector3();
const _tgt2 = new THREE.Vector3();

/** Concatenate indexed geometries into one non-indexed geometry (no addons). */
function _mergeGeos(geos) {
  const flat = geos.map(g => (g.index ? g.toNonIndexed() : g));
  let n = 0;
  for (const g of flat) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  let o3 = 0;
  for (const g of flat) {
    const p = g.attributes.position.array;
    pos.set(p, o3);
    nor.set(g.attributes.normal.array, o3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, (o3 / 3) * 2);
    o3 += p.length;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return out;
}

const _glyphCache = new Map();

/** The shape glyph for a semantic — SHARED across traces (never disposed). */
function glyphGeometry(sem) {
  if (_glyphCache.has(sem)) return _glyphCache.get(sem);
  let geo;
  switch (sem) {
    case 'compute': geo = new THREE.ConeGeometry(0.40, 0.78, 3); break;   // triangle
    case 'host':    geo = new THREE.BoxGeometry(0.52, 0.52, 0.52); break; // square
    case 'control': geo = new THREE.OctahedronGeometry(0.44); break;      // diamond
    case 'special': geo = new THREE.ConeGeometry(0.40, 0.70, 4); break;  // pyramid
    case 'stall': {                                                      // ⏱ clock
      const ring = new THREE.TorusGeometry(0.30, 0.075, 6, 14);
      const hand = new THREE.BoxGeometry(0.07, 0.26, 0.07);
      hand.translate(0, 0.14, 0.08);
      geo = _mergeGeos([ring, hand]);
      ring.dispose(); hand.dispose();
      break;
    }
    default:        geo = new THREE.TorusGeometry(0.30, 0.09, 6, 14); break; // ring
  }
  _glyphCache.set(sem, geo);
  return geo;
}

/** Shared trail bar — never disposed per-trace. */
function trailBarGeometry() {
  if (!_glyphCache.has('::bar')) {
    _glyphCache.set('::bar', new THREE.BoxGeometry(0.30, 0.30, 1.4)); // long axis = Z
  }
  return _glyphCache.get('::bar');
}

const TRACE_TRAILS = 5;   // trail samples per lane/front (lane-pulse, issue-wave)
const QUEUE_GAP_LOOSE = 0.055;  // parked spacing at congestion ~0
const QUEUE_GAP_TIGHT = 0.016;  // compressed spacing at congestion 1

export class FlowTrace {
  /** Built by FlowSystem.createTrace — use that. */
  constructor(scene, p, timeScale) {
    if (!FLOW_FORMS.includes(p.form)) {
      throw new Error(`flow.js: unknown trace form '${p.form}' (expected one of: ${FLOW_FORMS.join(', ')})`);
    }
    this.form = p.form;
    this.id = p.id;
    this.name = p.name || p.id || 'trace';
    this.semantic = p.color || 'data';
    this.colorHex = PALETTE[this.semantic] || (typeof p.color === 'string' && p.color[0] === '#' ? p.color : SEM.data);
    this.bandwidth = p.bandwidth ?? null;
    this.latencyCycles = p.latencyCycles ?? null;
    this.laneCount = Math.max(1, (p.laneCount ?? (p.form === 'issue-wave' ? 32 : 4)) | 0);
    this.laneSpacing = p.laneSpacing ?? 0.55;
    this.spread = p.spread ?? 3.2;            // lateral fan width (merge/scatter)
    this.timeScale = timeScale;
    this.enabled = true;
    this.paused = false;
    this.congestion = 0;
    this.queueCount = 0;
    this.t = 0;

    this._colBase = new THREE.Color(this.colorHex);
    this._colRed = new THREE.Color(SEM.stall);
    this._colGrey = new THREE.Color(PALETTE.ink).multiplyScalar(0.42); // ghost grey (palette-derived)
    this._col = new THREE.Color();
    this._tgt = new THREE.Vector3();
    this._tan = new THREE.Vector3();
    this._perp = new THREE.Vector3();

    // ---- route (same construction as FlowPath) ------------------------------
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    resolveEndpoint(p.from, a);
    resolveEndpoint(p.to, b);
    const pts = [a.clone()];
    if (p.via) for (const v of p.via) pts.push(Array.isArray(v) ? new THREE.Vector3(...v) : v.clone());
    if (!p.via || p.via.length === 0) {
      const mid = a.clone().lerp(b, 0.5);
      mid.y += a.distanceTo(b) * 0.10 + 0.6;
      pts.push(mid);
    }
    pts.push(b.clone());
    this.curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.5);
    this.length = this.curve.getLength();

    // ---- optional visible conduit -------------------------------------------
    this.tube = null;
    if (p.tube === 'glass') {
      const geo = new THREE.TubeGeometry(this.curve, Math.min(96, Math.max(24, (this.length * 1.2) | 0)), 0.30, 6, false);
      const mat = new THREE.MeshBasicMaterial({
        color: this._colBase.clone().multiplyScalar(0.5),
        transparent: true, opacity: 0.15,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      });
      this.tube = new THREE.Mesh(geo, mat);
      this.tube.renderOrder = 4;
      this.tube.userData.pathId = this.id;
      this.tube.matrixAutoUpdate = false;
      this.tube.updateMatrix();
      scene.add(this.tube);
    }

    // ---- one heads mesh (semantic glyph) + one trails mesh -------------------
    const capacity = Math.max(8, (p.capacity ?? 160) | 0);
    this.capacity = capacity;
    this._effCapacity = capacity;
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    this.heads = new THREE.InstancedMesh(glyphGeometry(this.semantic), mat, capacity);
    const trailGeo = this.form === 'queue-backpressure' ? glyphGeometry('stall') : trailBarGeometry();
    this.trails = new THREE.InstancedMesh(trailGeo, mat, capacity * 3);
    this.heads.renderOrder = 10;
    this.trails.renderOrder = 9;
    this.heads.frustumCulled = false;
    this.trails.frustumCulled = false;
    this.heads.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3).fill(1), 3);
    this.trails.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3 * 3).fill(1), 3);
    this.heads.count = 0;
    this.trails.count = 0;
    scene.add(this.heads, this.trails);

    // ---- form state (struct-of-arrays pools) ---------------------------------
    this._spawnTimer = 0;
    this._spawnInterval = 0.8;
    this._travelTime = 2.2;
    this._glyphScale = p.glyphScale ?? 1;
    this._bandStepU = 2.0 / Math.max(1, this.length);      // bright band: ~2 world units
    this._trailStepU = 1.15 / Math.max(1, this.length);   // soft trail samples
    this._splitAt = 0.52;                                   // merge-split boundary plane

    // wavefront / group / round pool (lane-pulse, merge-split, scatter-ghost)
    const maxPhases = Math.max(4, capacity);
    this._phU = new Float32Array(maxPhases);
    this._phS = new Float32Array(maxPhases);
    this._phN = 0;

    // lane rows (issue-wave): precomputed lane positions — zero per-frame lookup
    const L = this.laneCount;
    this._lanePos = new Float32Array(Math.min(64, L) * 3);
    for (let l = 0; l < Math.min(64, L); l++) {
      this.curve.getPointAt((l + 0.5) / Math.min(64, L), this._tgt);
      this._lanePos[l * 3] = this._tgt.x;
      this._lanePos[l * 3 + 1] = this._tgt.y;
      this._lanePos[l * 3 + 2] = this._tgt.z;
    }
    this._waveU = -0.15; // issue-wave front (starts off-route)

    // queue packet pool (queue-backpressure)
    this.active = 0;
    this.u = new Float32Array(capacity);
    this.speed = new Float32Array(capacity);
    this.wait = new Float32Array(capacity);
    this.queued = new Float32Array(capacity);
    this._order = new Int32Array(capacity);
    for (let i = 0; i < capacity; i++) this._order[i] = i;

    // merge/scatter configuration
    this._rays = 32;
    this._bars = 1;
    this._ghosts = 0;
    this._lit = 1;

    this._updateDerived();
  }

  _updateDerived() {
    if (this.bandwidth != null) {
      this._spawnInterval = Math.max(0.10, (32 / Math.sqrt(Math.max(1, this.bandwidth))) * 0.45);
    }
    if (this.latencyCycles != null) {
      const ts = this.timeScale > 0 ? this.timeScale : 1.4;
      this._travelTime = Math.min(14, Math.max(0.5, (this.latencyCycles * ts) / 100));
    }
  }

  setRate(bandwidth, latencyCycles) {
    if (bandwidth != null) this.bandwidth = bandwidth;
    if (latencyCycles != null) this.latencyCycles = latencyCycles;
    this._updateDerived();
    return this;
  }

  setCongestion(k) {
    this.congestion = Math.max(0, Math.min(1, k));
    return this;
  }

  /** Configure merge-split (rays/bars/ghosts) or scatter-ghost (lit/ghosts). */
  setMerge({ rays, bars, ghosts, lit, splitAt } = {}) {
    if (rays != null) this._rays = Math.max(1, rays | 0);
    if (bars != null) this._bars = Math.max(1, bars | 0);
    if (ghosts != null) this._ghosts = Math.max(0, ghosts | 0);
    if (lit != null) this._lit = Math.max(1, lit | 0);
    if (splitAt != null) this._splitAt = Math.max(0.1, Math.min(0.9, splitAt));
    return this;
  }

  /** Fire n waves/rounds/packets at once (form-appropriate). */
  burst(n) {
    for (let i = 0; i < (n | 0); i++) this._spawnPhase();
    if (this.form === 'queue-backpressure') this._spawnQueue();
    if (this.form === 'issue-wave') this._waveU = 0;
    return this;
  }

  setEnabled(on) {
    this.enabled = !!on;
    this.heads.visible = on;
    this.trails.visible = on;
    if (this.tube) this.tube.visible = on;
    return this;
  }

  setPaused(b) { this.paused = !!b; return this; }

  setTimeScale(ts) { this.timeScale = ts; this._updateDerived(); return this; }

  pointAt(u, out) {
    return this.curve.getPointAt(Math.max(0, Math.min(1, u)), out);
  }

  tooltip() {
    const parts = [this.name, this.form];
    if (this.form === 'merge-split') parts.push(`${this._rays} rays → ${this._bars} bars${this._ghosts ? ` · ${this._ghosts} ghost` : ''}`);
    if (this.form === 'scatter-ghost') parts.push(`${this._lit} wanted · ${this._ghosts} fetched-unused`);
    if (this.form === 'issue-wave') parts.push(`${Math.min(64, this.laneCount)} lanes · 1 clock`);
    if (this.bandwidth != null) parts.push(`${this.bandwidth} GB/s`);
    if (this.latencyCycles != null) parts.push(`~${this.latencyCycles} cy`);
    if (this.form === 'queue-backpressure') parts.push(`${this.queueCount} queued`);
    return parts.join(' · ');
  }

  stats() {
    return {
      id: this.id, form: this.form,
      active: this.form === 'queue-backpressure' ? this.active : this._phN,
      queued: this.queueCount, congestion: this.congestion,
      bandwidth: this.bandwidth, latencyCycles: this.latencyCycles,
    };
  }

  // ---- pool helpers ----------------------------------------------------------

  _spawnPhase() {
    if (this._phN >= this._phU.length) return;
    this._phU[this._phN] = 0;
    this._phS[this._phN] = 0.85 + Math.random() * 0.3;
    this._phN++;
  }

  _killPhase(i) {
    const last = --this._phN;
    if (i !== last) {
      this._phU[i] = this._phU[last];
      this._phS[i] = this._phS[last];
    }
  }

  _spawnQueue() {
    if (this.active >= this._effCapacity) return;
    const i = this.active++;
    this.u[i] = 0;
    this.speed[i] = 0.85 + Math.random() * 0.3;
    this.wait[i] = 0;
    this.queued[i] = 0;
  }

  _killQueue(i) {
    const last = --this.active;
    if (i !== last) {
      this.u[i] = this.u[last];
      this.speed[i] = this.speed[last];
      this.wait[i] = this.wait[last];
      this.queued[i] = this.queued[last];
    }
  }

  _sortActive() {
    const ord = this._order;
    for (let i = 1; i < this.active; i++) {
      const v = ord[i];
      const uv = this.u[v];
      let j = i - 1;
      while (j >= 0 && this.u[ord[j]] > uv) { ord[j + 1] = ord[j]; j--; }
      ord[j + 1] = v;
    }
  }

  /** Perpendicular (lateral) direction at u — lanes fan across this. */
  _perpAt(u) {
    this.curve.getTangentAt(Math.max(0, Math.min(1, u)), this._tan).normalize();
    this._perp.crossVectors(this._tan, _up);
    if (this._perp.lengthSq() < 1e-4) this._perp.crossVectors(this._tan, _right);
    this._perp.normalize();
    return this._perp;
  }

  update(dt) {
    if (!this.enabled || this.paused) {
      this.heads.count = 0;
      this.trails.count = 0;
      return;
    }
    this.t += dt;
    switch (this.form) {
      case 'lane-pulse': this._updateLanePulse(dt); break;
      case 'merge-split': this._updateMergeSplit(dt); break;
      case 'issue-wave': this._updateIssueWave(dt); break;
      case 'queue-backpressure': this._updateQueue(dt); break;
      case 'scatter-ghost': this._updateScatterGhost(dt); break;
    }
  }

  // ---- lane-pulse: coherent wavefront, laneCount = vertical extent ----------

  _updateLanePulse(dt) {
    const L = this.laneCount;
    const K = 5;                       // bright band samples
    const T = TRACE_TRAILS;            // soft trail samples
    const perFront = L * K;
    const maxFronts = Math.max(1, Math.floor(this._effCapacity / perFront));
    const interval = this._spawnInterval * (1 + this.congestion * 1.6);
    this._spawnTimer += dt;
    while (this._spawnTimer >= interval && this._phN < maxFronts) {
      this._spawnTimer -= interval;
      this._spawnPhase();
    }
    for (let i = this._phN - 1; i >= 0; i--) {
      const f = 1 - this.congestion * 0.5;
      this._phU[i] += (dt * this._phS[i] * f) / this._travelTime;
      if (this._phU[i] > 1 + K * this._bandStepU) this._killPhase(i);
    }

    let n = 0, tn = 0;
    const heads = this.heads, trails = this.trails;
    const cap = this._effCapacity;
    const tcap = this.trails.instanceMatrix.count;
    const dimL = Math.sqrt(4 / Math.max(4, L));   // wide curtains: keep SEM hue, don't wash to white
    for (let f = 0; f < this._phN; f++) {
      const uf = this._phU[f];
      const perp = this._perpAt(Math.min(1, uf));
      for (let l = 0; l < L; l++) {
        const off = (l - (L - 1) / 2) * this.laneSpacing;
        for (let k = 0; k < K; k++) {
          const us = uf - k * this._bandStepU;
          if (us < 0 || us > 1 || n >= cap) continue;
          const b = 1 - k / K;                       // 1 at the front → 0 at the tail
          this.curve.getPointAt(us, this._tgt);
          _tgt2.set(this._tgt.x + perp.x * off, this._tgt.y + perp.y * off, this._tgt.z + perp.z * off);
          const s = this._glyphScale * (0.55 + 0.6 * b * b);
          _s3.set(s, s, s);
          _q.setFromUnitVectors(_fwd, this._tan);
          _m4.compose(_tgt2, _q, _s3);
          heads.setMatrixAt(n, _m4);
          const ci = (0.28 + 0.55 * b * b) * dimL;
          heads.instanceColor.setXYZ(n, this._colBase.r * ci, this._colBase.g * ci, this._colBase.b * ci);
          n++;
        }
        for (let j = 0; j < T; j++) {
          const us = uf - (K + j) * this._trailStepU;
          if (us < 0 || us > 1 || tn >= tcap) continue;
          const b = Math.max(0, 1 - (K + j) * this._trailStepU / (K * this._bandStepU + T * this._trailStepU));
          this.curve.getPointAt(us, this._tgt);
          this.curve.getTangentAt(us, this._tan).normalize();
          _tgt2.set(this._tgt.x + perp.x * off, this._tgt.y + perp.y * off, this._tgt.z + perp.z * off);
          const st = 0.5 + 0.4 * b;
          _s3.set(st, st, 1.5 * st);
          _q.setFromUnitVectors(_fwd, this._tan);
          _m4.compose(_tgt2, _q, _s3);
          trails.setMatrixAt(tn, _m4);
          const ci = 0.22 * b * dimL;
          trails.instanceColor.setXYZ(tn, this._colBase.r * ci, this._colBase.g * ci, this._colBase.b * ci);
          tn++;
        }
      }
    }
    this._flush(heads, trails, n, tn);
  }

  // ---- merge-split: N rays visibly merge into M bars at the boundary ---------

  _updateMergeSplit(dt) {
    const R = Math.min(this._rays, this._effCapacity);
    const M = Math.min(this._bars, this.trails.instanceMatrix.count); // bars live in trails mesh
    const G = Math.min(this._ghosts, this.trails.instanceMatrix.count - M);
    const SA = this._splitAt;
    const maxRounds = Math.max(1, Math.min(4, Math.floor(this._effCapacity / Math.max(1, R))));
    const roundTime = Math.max(0.8, this._travelTime);
    this._spawnTimer += dt;
    while (this._spawnTimer >= this._spawnInterval && this._phN < maxRounds) {
      this._spawnTimer -= this._spawnInterval;
      this._spawnPhase();
    }
    for (let i = this._phN - 1; i >= 0; i--) {
      this._phU[i] += dt / roundTime;
      if (this._phU[i] >= 1) this._killPhase(i);
    }

    const spread = this.spread;
    const heads = this.heads, trails = this.trails;
    let n = 0, tn = 0;
    for (let r = 0; r < this._phN; r++) {
      const p = this._phU[r];
      if (p < 0.5) {
        // leg A — rays fanning out of the warp, converging into bar slots
        const q = p / 0.5;
        const u = q * SA;
        this.curve.getPointAt(u, this._tgt);
        const perp = this._perpAt(u);
        for (let i = 0; i < R && n < this._effCapacity; i++) {
          const raySlot = ((i + 0.5) / R - 0.5) * spread;
          const barSlot = M > 1 ? (((i % M) + 0.5) / M - 0.5) * spread * (0.25 + 0.75 * (M - 1) / 31) : 0;
          const off = raySlot + (barSlot - raySlot) * q; // VISIBLY MERGE
          _tgt2.set(this._tgt.x + perp.x * off, this._tgt.y + perp.y * off, this._tgt.z + perp.z * off);
          const s = this._glyphScale * (0.34 + 0.14 * (1 - q));
          _s3.set(s, s, s);
          _q.setFromUnitVectors(_fwd, this._tan);
          _m4.compose(_tgt2, _q, _s3);
          heads.setMatrixAt(n, _m4);
          const ci = 0.45 + 0.35 * q;                    // brighten as they arrive
          heads.instanceColor.setXYZ(n, this._colBase.r * ci, this._colBase.g * ci, this._colBase.b * ci);
          n++;
        }
      } else {
        // leg B — M transaction bars (+ G grey ghosts) crossing the boundary
        const q = (p - 0.5) / 0.5;
        const u = SA + q * (1 - SA);
        this.curve.getPointAt(u, this._tgt);
        const perp = this._perpAt(u);
        const total = M + G;
        for (let j = 0; j < total && tn < this.trails.instanceMatrix.count; j++) {
          const slot = total > 1 ? ((j + 0.5) / total - 0.5) * spread * 0.85 : 0;
          _tgt2.set(this._tgt.x + perp.x * slot, this._tgt.y + perp.y * slot, this._tgt.z + perp.z * slot);
          const ghost = j >= M;
          const st = ghost ? 0.55 : (total > 8 ? 0.42 : 0.8);   // many bars → a legible comb
          _s3.set(st, st, ghost ? 1.4 : 2.0);
          _q.setFromUnitVectors(_fwd, this._tan);
          _m4.compose(_tgt2, _q, _s3);
          trails.setMatrixAt(tn, _m4);
          if (ghost) {
            const ci = 0.32 + 0.22 * q;
            trails.instanceColor.setXYZ(tn, this._colGrey.r * ci, this._colGrey.g * ci, this._colGrey.b * ci);
          } else {
            const ci = 0.42 + 0.28 * q;
            trails.instanceColor.setXYZ(tn, this._colBase.r * ci, this._colBase.g * ci, this._colBase.b * ci);
          }
          tn++;
        }
      }
    }
    this._flush(heads, trails, n, tn);
  }

  // ---- issue-wave: one green pulse sweeps the lane row in one clock ----------

  _updateIssueWave(dt) {
    const L = Math.min(64, this.laneCount);
    const T = TRACE_TRAILS;
    const sweepTime = Math.max(0.5, Math.min(4, this._travelTime));
    const rest = sweepTime * 0.45;
    this._waveU += dt / sweepTime;
    if (this._waveU > 1 + rest) this._waveU = -0.12;

    const w = this._waveU;
    const fade = w > 1 ? Math.max(0, 1 - (w - 1) / rest) : 1;
    const heads = this.heads, trails = this.trails;
    let n = 0, tn = 0;
    for (let l = 0; l < L && n < this._effCapacity; l++) {
      const ul = (l + 0.5) / L;
      const lit = w >= ul
        ? Math.min(1.15, Math.exp(-5 * (w - ul)) * 1.05 + 0.30 * fade)
        : 0.05;
      _tgt2.set(this._lanePos[l * 3], this._lanePos[l * 3 + 1], this._lanePos[l * 3 + 2]);
      const s = this._glyphScale * (0.5 + 0.55 * Math.min(1, lit));
      _s3.set(s, s, s);
      _q.identity();
      _m4.compose(_tgt2, _q, _s3);
      heads.setMatrixAt(n, _m4);
      heads.instanceColor.setXYZ(n, this._colBase.r * lit, this._colBase.g * lit, this._colBase.b * lit);
      n++;
    }
    // the front marker + soft wake behind it
    if (w >= 0 && w <= 1) {
      this.curve.getPointAt(w, this._tgt);
      const perp = this._perpAt(w);
      _tgt2.copy(this._tgt);
      const s = this._glyphScale * 1.05;
      _s3.set(s, s, s);
      _q.setFromUnitVectors(_fwd, this._tan);
      _m4.compose(_tgt2, _q, _s3);
      heads.setMatrixAt(n, _m4);
      heads.instanceColor.setXYZ(n, this._colBase.r * 1.2, this._colBase.g * 1.2, this._colBase.b * 1.2);
      n++;
      for (let j = 0; j < T; j++) {
        const us = w - (j + 1) * this._trailStepU;
        if (us < 0 || tn >= this.trails.instanceMatrix.count) continue;
        this.curve.getPointAt(us, this._tgt);
        this.curve.getTangentAt(us, this._tan).normalize();
        const st = 0.45 * (1 - j / T);
        _s3.set(st, st, 1.6 * st);
        _q.setFromUnitVectors(_fwd, this._tan);
        _m4.compose(this._tgt, _q, _s3);
        trails.setMatrixAt(tn, _m4);
        const ci = 0.35 * (1 - j / T);
        trails.instanceColor.setXYZ(tn, this._colBase.r * ci, this._colBase.g * ci, this._colBase.b * ci);
        tn++;
      }
    }
    this._flush(heads, trails, n, tn);
  }

  // ---- queue-backpressure: the queue GROWS BACKWARD, red-shifts, ⏱ -----------

  _updateQueue(dt) {
    const interval = this._spawnInterval * (1 + this.congestion * 3);
    if (this.congestion < 0.97) {
      this._spawnTimer += dt;
      while (this._spawnTimer >= interval) {
        this._spawnTimer -= interval;
        this._spawnQueue();
      }
    }
    // advance (decelerate crawling into the jam)
    for (let i = 0; i < this.active; i++) {
      this.queued[i] = 0;
      let f = 1;
      if (this.congestion > 0 && this.u[i] > 0.6) f = 1 - this.congestion * 0.8;
      this.u[i] += (dt * this.speed[i] * f) / this._travelTime;
      this.wait[i] = Math.max(0, this.wait[i] - dt * 2);
    }
    // pile: spacing COMPRESSES with congestion; wall walks BACKWARD
    let queueCount = 0;
    if (this.congestion > 0 && this.active > 0) {
      this._sortActive();
      const gap = QUEUE_GAP_LOOSE + (QUEUE_GAP_TIGHT - QUEUE_GAP_LOOSE) * this.congestion;
      let wall = 1 - 0.10 * this.congestion;
      for (let k = this.active - 1; k >= 0; k--) {
        const i = this._order[k];
        if (this.u[i] > wall - gap) {
          this.u[i] = wall - gap;
          this.queued[i] = 1;
          this.wait[i] += dt;
          wall = this.u[i];
          queueCount++;
        } else break;
      }
    }
    this.queueCount = queueCount;
    for (let i = this.active - 1; i >= 0; i--) {
      if (this.u[i] >= 1) this._killQueue(i);
    }

    // render: glyph heads (red-shift as they wait) + ⏱ above queued heads
    const heads = this.heads, trails = this.trails;
    let n = 0, tn = 0;
    for (let i = 0; i < this.active && n < this._effCapacity; i++) {
      const u = Math.max(0, Math.min(1, this.u[i]));
      this.curve.getPointAt(u, this._tgt);
      const heat = Math.min(1, this.wait[i] * 1.5);
      this._col.copy(this._colBase);
      if (heat > 0) this._col.lerp(this._colRed, heat);
      const dimK = this.queued[i] ? 0.6 : 1;
      const s = this._glyphScale * (this.queued[i] ? 0.78 : 0.9);
      _s3.set(s, s, s);
      _q.setFromUnitVectors(_fwd, this._perpAt(u));
      _m4.compose(this._tgt, _q, _s3);
      heads.setMatrixAt(n, _m4);
      heads.instanceColor.setXYZ(n, this._col.r * dimK, this._col.g * dimK, this._col.b * dimK);
      n++;
      if (this.queued[i] && tn < this.trails.instanceMatrix.count) {
        const pulse = 0.55 + 0.45 * Math.sin(this.t * 4 + i * 1.3);
        _tgt2.set(this._tgt.x, this._tgt.y + 0.95, this._tgt.z);
        const cs = 0.55 * pulse;
        _s3.set(cs, cs, cs);
        _q.identity();
        _m4.compose(_tgt2, _q, _s3);
        trails.setMatrixAt(tn, _m4);
        trails.instanceColor.setXYZ(tn, this._colRed.r * pulse, this._colRed.g * pulse, this._colRed.b * pulse);
        tn++;
      }
    }
    this._flush(heads, trails, n, tn);
  }

  // ---- scatter-ghost: lit (wanted) bars + grey fetched-but-unused ghosts ----

  _updateScatterGhost(dt) {
    const lit = Math.min(this._lit, this._effCapacity);
    const ghosts = Math.min(this._ghosts, this.trails.instanceMatrix.count);
    const perGroup = lit;
    const maxGroups = Math.max(1, Math.floor(this._effCapacity / Math.max(1, perGroup)));
    const interval = this._spawnInterval * (1 + this.congestion * 1.6);
    this._spawnTimer += dt;
    while (this._spawnTimer >= interval && this._phN < maxGroups) {
      this._spawnTimer -= interval;
      this._spawnPhase();
    }
    for (let i = this._phN - 1; i >= 0; i--) {
      const f = 1 - this.congestion * 0.5;
      this._phU[i] += (dt * this._phS[i] * f) / this._travelTime;
      if (this._phU[i] >= 1) this._killPhase(i);
    }

    const total = lit + ghosts;
    const segW = 0.34;
    const heads = this.heads, trails = this.trails;
    let n = 0, tn = 0;
    for (let g = 0; g < this._phN; g++) {
      const u = Math.max(0, Math.min(1, this._phU[g]));
      this.curve.getPointAt(u, this._tgt);
      const perp = this._perpAt(u);
      for (let j = 0; j < total; j++) {
        const slot = total > 1 ? ((j + 0.5) / total - 0.5) * total * segW : 0;
        _tgt2.set(this._tgt.x + perp.x * slot, this._tgt.y + perp.y * slot, this._tgt.z + perp.z * slot);
        if (j < lit) {
          if (n >= this._effCapacity) break;
          const s = this._glyphScale * 0.7;
          _s3.set(s, s, s);
          _q.setFromUnitVectors(_fwd, this._tan);
          _m4.compose(_tgt2, _q, _s3);
          heads.setMatrixAt(n, _m4);
          heads.instanceColor.setXYZ(n, this._colBase.r * 0.95, this._colBase.g * 0.95, this._colBase.b * 0.95);
          n++;
        } else {
          if (tn >= this.trails.instanceMatrix.count) break;
          _s3.set(0.55, 0.55, 1.5);
          _q.setFromUnitVectors(_fwd, this._tan);
          _m4.compose(_tgt2, _q, _s3);
          trails.setMatrixAt(tn, _m4);
          trails.instanceColor.setXYZ(tn, this._colGrey.r * 0.9, this._colGrey.g * 0.9, this._colGrey.b * 0.9);
          tn++;
        }
      }
    }
    this._flush(heads, trails, n, tn);
  }

  _flush(heads, trails, n, tn) {
    heads.count = n;
    trails.count = tn;
    heads.instanceMatrix.needsUpdate = true;
    trails.instanceMatrix.needsUpdate = true;
    heads.instanceColor.needsUpdate = true;
    trails.instanceColor.needsUpdate = true;
  }

  dispose(scene) {
    if (this.tube) { scene.remove(this.tube); this.tube.geometry.dispose(); this.tube.material.dispose(); }
    scene.remove(this.heads, this.trails);
    this.heads.dispose();
    this.trails.dispose();
    this.heads.material.dispose();
    // geometries are shared via glyphGeometry() — never disposed per-trace
  }
}

export class FlowSystem {
  /**
   * @param {THREE.Scene} scene
   * @param {object} [opts] { timeScale=1.4 (display-seconds per 100 true cycles),
   *                            qualityScale=1 (packet capacity multiplier) }
   */
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.timeScale = opts.timeScale ?? 1.4;
    this.qualityScale = opts.qualityScale ?? 1;
    this.paths = new Map();
    this.traces = new Map();
    this.paused = false;
    this.pickables = [];
  }

  /** Create (or replace) a flow path. Returns the FlowPath. */
  createPath(p) {
    const existing = this.paths.get(p.id);
    if (existing) {
      existing.dispose(this.scene);
      const ti = this.pickables.indexOf(existing.tube);
      if (existing.tube && ti >= 0) this.pickables.splice(ti, 1);
    }
    const capacity = Math.max(8, ((p.capacity ?? 96) * this.qualityScale) | 0);
    const path = new FlowPath(this.scene, { ...p, capacity }, this.timeScale);
    this.paths.set(p.id, path);
    if (path.tube) this.pickables.push(path.tube);
    return path;
  }

  path(id) { return this.paths.get(id) || null; }

  /** Create (or replace) a scenario trace — the five forms, nothing else. */
  createTrace(p) {
    if (!FLOW_FORMS.includes(p.form)) {
      throw new Error(`flow.js: unknown trace form '${p.form}' (expected one of: ${FLOW_FORMS.join(', ')})`);
    }
    const existing = this.traces.get(p.id);
    if (existing) {
      existing.dispose(this.scene);
      if (existing.tube) {
        const ti = this.pickables.indexOf(existing.tube);
        if (ti >= 0) this.pickables.splice(ti, 1);
      }
    }
    const capacity = Math.max(8, ((p.capacity ?? 160) * this.qualityScale) | 0);
    const trace = new FlowTrace(this.scene, { ...p, capacity }, this.timeScale);
    this.traces.set(p.id, trace);
    if (trace.tube) this.pickables.push(trace.tube);
    return trace;
  }

  trace(id) { return this.traces.get(id) || null; }

  /** Dispose a path or trace by id (scenario teardown — no residue). */
  remove(id) {
    const t = this.traces.get(id);
    if (t) {
      t.dispose(this.scene);
      if (t.tube) {
        const ti = this.pickables.indexOf(t.tube);
        if (ti >= 0) this.pickables.splice(ti, 1);
      }
      this.traces.delete(id);
      return true;
    }
    const p = this.paths.get(id);
    if (p) {
      p.dispose(this.scene);
      if (p.tube) {
        const pi = this.pickables.indexOf(p.tube);
        if (pi >= 0) this.pickables.splice(pi, 1);
      }
      this.paths.delete(id);
      return true;
    }
    return false;
  }

  /** Dispose every trace (scenario switch / reset). */
  removeAllTraces() {
    for (const t of this.traces.values()) {
      t.dispose(this.scene);
      if (t.tube) {
        const ti = this.pickables.indexOf(t.tube);
        if (ti >= 0) this.pickables.splice(ti, 1);
      }
    }
    this.traces.clear();
    return this;
  }

  setPaused(b) {
    this.paused = !!b;
    for (const p of this.paths.values()) p.setPaused(b);
    for (const t of this.traces.values()) t.setPaused(b);
    return this;
  }

  /** Quality-ladder hook: caps live pools without rebuilding anything. */
  setQualityScale(k) {
    this.qualityScale = k;
    for (const p of this.paths.values()) p._effCapacity = Math.max(8, (p.capacity * k) | 0);
    for (const t of this.traces.values()) t._effCapacity = Math.max(8, (t.capacity * k) | 0);
    return this;
  }

  update(dt) {
    if (this.paused) return;
    for (const p of this.paths.values()) p.update(dt);
    for (const t of this.traces.values()) t.update(dt);
  }

  dispose() {
    for (const p of this.paths.values()) p.dispose(this.scene);
    for (const t of this.traces.values()) t.dispose(this.scene);
    this.paths.clear();
    this.traces.clear();
    this.pickables.length = 0;
  }
}

export default FlowSystem;
