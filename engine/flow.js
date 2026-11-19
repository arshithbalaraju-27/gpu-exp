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

  setPaused(b) { this.paused = !!b; for (const p of this.paths.values()) p.setPaused(b); return this; }

  /** Quality-ladder hook: caps live pools without rebuilding anything. */
  setQualityScale(k) {
    this.qualityScale = k;
    for (const p of this.paths.values()) p._effCapacity = Math.max(8, (p.capacity * k) | 0);
    return this;
  }

  update(dt) {
    if (this.paused) return;
    for (const p of this.paths.values()) p.update(dt);
  }

  dispose() {
    for (const p of this.paths.values()) p.dispose(this.scene);
    this.paths.clear();
    this.pickables.length = 0;
  }
}

export default FlowSystem;
