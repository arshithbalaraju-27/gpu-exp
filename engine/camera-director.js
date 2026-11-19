/**
 * camera-director.js — two drive modes, one camera.
 *
 * (a) Scroll-scrubbed master timeline: a list of SHOTS; progress 0..1 maps
 *     to a moment on the tour. setProgress(p) is a PURE function of p —
 *     the scripted pose derives entirely from (p, shots), so scrubbing
 *     backward, forward, or in jumps can never corrupt state. Large moves
 *     happen only BETWEEN shots (eased flights across segment boundaries);
 *     within a shot's hold zone the camera only breathes (ambient drift).
 *
 * (b) Free orbit: the user grabs the camera (OrbitControls). The director
 *     notices (controls 'start' event), pauses timeline-follow, and offers
 *     rejoin() — one flight back to the current scripted shot, after which
 *     scrub-follow resumes. Also flyTo()/flyToAnchor() for inspector clicks.
 *
 * Reduced motion (prefers-reduced-motion): flights become cuts —
 * flyTo()/rejoin() snap instantly; setProgress is already instant.
 *
 * Public API (see docs/engine-api.md):
 *   new CameraDirector({ camera, controls, reducedMotion })
 *   setShots(shots) / setProgress(p) / .progress
 *   flyTo({ position, target, fov }, opts) / flyToAnchor(anchor, opts)
 *   enterFreeFlight() / rejoin(opts)
 *   .mode ('timeline' | 'free' | 'rejoining') / onModeChange(cb)
 *   currentShot() / progressForShot(id) / update(dt)
 */

import * as THREE from 'three';
import { tweens, EASE } from './tween.js';

const _pv = new THREE.Vector3();
const _tv = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _look = new THREE.Vector3();

/**
 * A shot is a fixed camera pose:
 *   { id, position: [x,y,z]|Vector3, target: [x,y.z]|Vector3,
 *     fov?: number (default 45), ease?: string (flight INTO this shot),
 *     hold?: number (relative calm-zone weight; default 1) }
 * Tour pacing: each segment shot[i-1] -> shot[i] has a "hold" fraction
 * (camera rests at the FROM pose) followed by one eased flight to the TO
 * pose. Motion-with-purpose: moves only at transitions, calm within.
 */
export class CameraDirector {
  constructor({ camera, controls = null, reducedMotion = false } = {}) {
    if (!camera) throw new Error('CameraDirector needs a THREE.PerspectiveCamera');
    this.camera = camera;
    this.controls = controls || null;
    this.reducedMotion = !!reducedMotion;

    this.shots = [];
    this._seg = [];            // { from, to, ease, len, start }
    this._total = 1;
    this._p = 0;
    this.mode = 'timeline';    // 'timeline' | 'free' | 'rejoining'
    this._drift = 0;           // ambient-breathing phase (time-based, never accumulates into pose)
    this._modeCbs = [];

    // scripted pose store — everything derives from here
    this.pose = { position: new THREE.Vector3(), target: new THREE.Vector3(), fov: 45 };
    this._lastLook = new THREE.Vector3(0, 0, 0);
    this.poseReady = false;

    if (controls) {
      controls.enabled = false; // timeline drives by default
      controls.addEventListener('start', () => this._onGrab());
    }
  }

  /** Register a mode listener: cb(mode) fires immediately + on change. Returns unsubscribe. */
  onModeChange(cb) {
    this._modeCbs.push(cb);
    cb(this.mode);
    return () => { const i = this._modeCbs.indexOf(cb); if (i >= 0) this._modeCbs.splice(i, 1); };
  }

  _setMode(m) {
    if (this.mode === m) return;
    this.mode = m;
    for (const cb of this._modeCbs) cb(m);
  }

  /** User grabbed the controls — switch to free orbit. */
  _onGrab() {
    if (this.mode === 'free') return;
    this._setMode('free');
    if (this.controls) {
      this.controls.enabled = true;
      this.controls.target.copy(this._lastLook);
      this.controls.update();
    }
  }

  /** Install the shot list (call before the first frame). */
  setShots(shots) {
    this.shots = shots.map((s) => ({
      id: s.id,
      position: Array.isArray(s.position) ? new THREE.Vector3(...s.position) : s.position.clone(),
      target: Array.isArray(s.target) ? new THREE.Vector3(...s.target) : s.target.clone(),
      fov: s.fov ?? 45,
      ease: s.ease || 'cubicInOut',
      hold: s.hold ?? 1,
    }));
    this._seg.length = 0;
    this._total = 0;
    for (let i = 1; i < this.shots.length; i++) {
      const a = this.shots[i - 1], b = this.shots[i];
      // distance-weighted pacing: longer hops take longer, holds add rest
      const len = a.position.distanceTo(b.position) + a.hold * 18 + 12;
      this._seg.push({ from: a, to: b, ease: EASE[b.ease] || EASE.cubicInOut, len, start: this._total });
      this._total += len;
    }
    if (this._total <= 0) this._total = 1;
    this.poseReady = false;
    return this;
  }

  get progress() { return this._p; }

  /**
   * Pure pose function: writes the scripted pose for progress p into
   * `outPos`/`outTgt`; returns the fov. No camera access, no state mutation.
   */
  _poseAt(p, outPos, outTgt) {
    const t = p * this._total;
    let si = 0;
    for (let i = 0; i < this._seg.length; i++) {
      if (t >= this._seg[i].start) si = i;
    }
    const seg = this._seg[si];
    const a = seg.from, b = seg.to;
    const u = seg.len > 0 ? Math.min(1, (t - seg.start) / seg.len) : 1;
    const e = seg.ease(u);
    // calm zone (hold) then one eased flight
    const holdFrac = a.hold / (a.hold + 1.35);
    const uu = e <= holdFrac ? 0 : (e - holdFrac) / (1 - holdFrac);
    const ee = uu <= 0 ? 0 : uu >= 1 ? 1 : uu;
    outPos.lerpVectors(a.position, b.position, ee);
    outTgt.lerpVectors(a.target, b.target, ee);
    return a.fov + (b.fov - a.fov) * ee;
  }

  /**
   * Scrub the master timeline. PURE w.r.t. camera state: pose derives only
   * from (p, shots). Safe backward, forward, jumps — no corruption.
   * Applies to the camera immediately unless the user is in free orbit.
   * @param {number} p 0..1
   */
  setProgress(p) {
    this._p = Math.max(0, Math.min(1, p));
    this.pose.fov = this._poseAt(this._p, this.pose.position, this.pose.target);
    this.poseReady = true;
    if (this.mode !== 'free') {
      this._applyPose();
      // a mid-flight scrub supersedes any rejoin/inspect flight
      tweens.killTag('director.fly');
      this._setMode('timeline');
    }
    return this;
  }

  /** Push pose + ambient drift into the camera. Zero allocation. */
  _applyPose() {
    const cam = this.camera;
    const drift = this.reducedMotion ? 0 : 1;
    const dx = drift * (Math.sin(this._drift * 0.31) * 0.9 + Math.sin(this._drift * 0.13 + 2.1) * 0.5);
    const dy = drift * (Math.cos(this._drift * 0.23) * 0.6);
    const dz = drift * (Math.cos(this._drift * 0.17 + 1.3) * 0.9);
    cam.position.set(this.pose.position.x + dx, this.pose.position.y + dy, this.pose.position.z + dz);
    this._lastLook.copy(this.pose.target);
    cam.lookAt(this.pose.target);
    if (Math.abs(cam.fov - this.pose.fov) > 0.01) {
      cam.fov = this.pose.fov;
      cam.updateProjectionMatrix();
    }
  }

  /**
   * Fly to an explicit pose (click-to-inspect, minimap jumps). Cut when
   * reducedMotion. While flying, mode='rejoining'; the next setProgress()
   * from scroll reclaims the camera deterministically.
   * @param {{position, target, fov?}} shot
   * @param {{duration?: number, onArrive?: Function}} [opts]
   */
  flyTo(shot, opts = {}) {
    const pos = Array.isArray(shot.position) ? new THREE.Vector3(...shot.position) : shot.position.clone();
    const tgt = Array.isArray(shot.target) ? new THREE.Vector3(...shot.target) : shot.target.clone();
    const fov = shot.fov ?? this.camera.fov;
    const onArrive = opts.onArrive || null;

    if (this.reducedMotion) {
      this.pose.position.copy(pos); this.pose.target.copy(tgt); this.pose.fov = fov;
      this.poseReady = true;
      this._setMode('timeline'); // parked off-tour; next scrub reclaims
      this._applyPose();
      if (onArrive) onArrive();
      return;
    }

    if (this.controls) this.controls.enabled = false;
    this._setMode('rejoining');
    // start from the camera's live pose
    this.pose.position.copy(this.camera.position);
    this.pose.target.copy(this._lastLook);
    this.pose.fov = this.camera.fov;
    tweens.killTag('director.fly');
    const d = opts.duration ?? 1.4;
    tweens.to(this.pose.position, { x: pos.x, y: pos.y, z: pos.z }, { duration: d, ease: 'cubicInOut', tag: 'director.fly' });
    tweens.to(this.pose.target, { x: tgt.x, y: tgt.y, z: tgt.z }, { duration: d, ease: 'cubicInOut', tag: 'director.fly' });
    tweens.to(this.pose, { fov }, { duration: d, ease: 'cubicInOut', tag: 'director.fly', onComplete: onArrive });
  }

  /**
   * Fly to a machine anchor (Object3D with userData.hint {dir, dist, fov}).
   * @param {THREE.Object3D} anchor
   * @param {{duration?: number, onArrive?: Function}} [opts]
   */
  flyToAnchor(anchor, opts = {}) {
    if (!anchor) return;
    anchor.getWorldPosition(_tv);
    const hint = anchor.userData.hint || { dir: [0.4, 0.5, 1], dist: 14, fov: 42 };
    _dir.set(hint.dir[0], hint.dir[1], hint.dir[2]).normalize().multiplyScalar(hint.dist);
    this.flyTo({
      position: [_tv.x + _dir.x, _tv.y + _dir.y, _tv.z + _dir.z],
      target: [_tv.x, _tv.y, _tv.z],
      fov: hint.fov ?? 42,
    }, opts);
  }

  /** Explicitly enter free-orbit mode (an "explore" button, or pointer grab). */
  enterFreeFlight() {
    if (this.mode === 'free') return;
    // aim OrbitControls at what the camera is looking at
    this.camera.getWorldDirection(_look).multiplyScalar(10).add(this.camera.position);
    this._lastLook.copy(_look);
    this._setMode('free');
    if (this.controls) {
      this.controls.enabled = true;
      this.controls.target.copy(_look);
      this.controls.update();
    }
  }

  /**
   * "Rejoin the tour": one flight from wherever the camera is back to the
   * scripted pose for the current progress, then resume timeline-follow.
   * Cut (no flight) under reduced motion.
   * @param {{duration?: number, onArrive?: Function}} [opts]
   */
  rejoin(opts = {}) {
    const arrive = () => {
      this._setMode('timeline');
      if (this.controls) this.controls.enabled = false;
      this._applyPose();
      if (opts.onArrive) opts.onArrive();
    };

    if (!this.poseReady) this.setProgress(this._p);

    if (this.reducedMotion) {
      // recompute scripted pose and cut to it
      this.pose.fov = this._poseAt(this._p, this.pose.position, this.pose.target);
      arrive();
      return;
    }

    if (this.controls) this.controls.enabled = false;
    this._setMode('rejoining');

    // scripted destination for current p (pure):
    const P = this._rejoin || (this._rejoin = { position: new THREE.Vector3(), target: new THREE.Vector3(), fov: 45 });
    P.fov = this._poseAt(this._p, P.position, P.target);

    // start from the live camera pose
    this.pose.position.copy(this.camera.position);
    this.pose.target.copy(this._lastLook);
    this.pose.fov = this.camera.fov;

    tweens.killTag('director.fly');
    const d = opts.duration ?? 1.6;
    tweens.to(this.pose.position, { x: P.position.x, y: P.position.y, z: P.position.z }, { duration: d, ease: 'cubicInOut', tag: 'director.fly' });
    tweens.to(this.pose.target, { x: P.target.x, y: P.target.y, z: P.target.z }, { duration: d, ease: 'cubicInOut', tag: 'director.fly' });
    tweens.to(this.pose, { fov: P.fov }, { duration: d, ease: 'cubicInOut', tag: 'director.fly', onComplete: arrive });
  }

  /** The shot nearest the current progress. */
  currentShot() {
    const t = this._p * this._total;
    let best = null, bestD = Infinity;
    for (let i = 0; i < this.shots.length; i++) {
      const seg = this._seg[i - 1];
      const at = seg ? seg.start + seg.len : 0;
      const d = Math.abs(at - t);
      if (d < bestD) { bestD = d; best = this.shots[i]; }
    }
    return best;
  }

  /** Progress (0..1) at which shot `id` is fully arrived. */
  progressForShot(id) {
    const idx = this.shots.findIndex((s) => s.id === id);
    if (idx <= 0) return 0;
    const seg = this._seg[idx - 1];
    return seg ? (seg.start + seg.len) / this._total : 0;
  }

  /**
   * Per-frame update.
   *   timeline/rejoining: push (possibly tweened) pose + ambient drift into the camera.
   *   free: OrbitControls drives; we keep the pose store synced.
   * @param {number} dt seconds
   */
  update(dt) {
    this._drift += dt;
    if (this.mode === 'free') {
      if (this.controls) {
        this.controls.update();
        this._lastLook.copy(this.controls.target);
      }
      this.pose.position.copy(this.camera.position);
      this.pose.fov = this.camera.fov;
      return;
    }
    this._applyPose();
  }
}

export default CameraDirector;
