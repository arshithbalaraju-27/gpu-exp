/**
 * states.js — the State-Shift Choreographer.
 *
 * Every state change is an animated PHYSICAL transition, never a class swap:
 *
 *   WarpBar   — one warp as a physical bar of 32 lane cells.
 *     READY    compact glowing bar
 *     ISSUING  stretched bar, pulsing leading edge, a green wave sweeping
 *              across the 32 lane cells (laneProgress)
 *     STALLED  desaturates to amber, a visible tether stretches toward
 *              memory (the outstanding load)
 *     DONE     collapses into a small physical checkmark tick
 *   Transitions are tweened 200–400 ms (instant when reducedMotion).
 *
 *   Divergence — WarpBar.split() physically separates the bar into two
 *   masked half-bars (green path-A / amber path-B, grey ghost lanes on the
 *   masked side); executeSide() runs one half with ghost lanes on the other;
 *   fuse() re-fuses (reconvergence). DivergenceRig sequences the whole dance.
 *
 *   Barrier   — a magenta plane that sweeps across a block; warps arriving
 *   early dim and dock at it; when all have arrived, release() flashes the
 *   plane green and everyone leaves together.
 *
 * Public API (see docs/engine-api.md):
 *   new WarpBar(scene, { position, laneWidth?, reducedMotion?, label? })
 *   bar.setState('ready'|'issuing'|'stalled'|'done', opts?)
 *   bar.split({splitAt?}) / bar.executeSide('a'|'b', opts?) / bar.fuse()
 *   bar.laneProgress / bar.state / bar.update(dt) / bar.dispose()
 *   new Barrier(scene, { position, span, depth?, reducedMotion? })
 *   barrier.arm() / barrier.arrive(bar) / barrier.release() / update(dt)
 *   new DivergenceRig(bar, { reducedMotion }) -> rig.play(from='a')
 */

import * as THREE from 'three';
import { SEM, dim, PALETTE } from './palette.js';
import { tweens, EASE } from './tween.js';

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();

const READY_MS = 0.30;
const MORPH_MS = 0.32;

function emissiveMat(baseDim, glow, intensity) {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(baseDim),
    emissive: new THREE.Color(glow),
    emissiveIntensity: intensity,
    roughness: 0.45,
    metalness: 0.2,
  });
}

export class WarpBar {
  /**
   * @param {THREE.Scene} scene
   * @param {object} [opts]
   *   position: [x,y,z] | Vector3   (default origin)
   *   laneWidth: default 0.42       (32 lanes => bar length 13.4)
   *   reducedMotion: instant morphs
   *   label: optional name (debug/HUD)
   */
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.reducedMotion = !!opts.reducedMotion;
    this.label = opts.label || 'warp';
    this.laneWidth = opts.laneWidth ?? 0.42;
    this.state = 'ready';
    this.laneProgress = 0;          // 0..1 issuing wave
    this.activeSide = null;         // 'a' | 'b' during divergence
    this.splitAt = 16;              // lane index boundary for divergence

    const lw = this.laneWidth;
    const len = 32 * lw;

    this.group = new THREE.Group();
    if (opts.position) {
      const p = opts.position;
      this.group.position.set(Array.isArray(p) ? p[0] : p.x, Array.isArray(p) ? p[1] : p.y, Array.isArray(p) ? p[2] : p.z);
    }
    scene.add(this.group);

    // ---- body (the bar) --------------------------------------------------------
    this.bodyMat = emissiveMat(dim(SEM.compute, 0.3), SEM.compute, 0.85);
    this.body = new THREE.Mesh(new THREE.BoxGeometry(len, 0.7, 1.05), this.bodyMat);
    this.body.position.y = 0.35;
    this.group.add(this.body);

    // ---- 32 lane cells (ONE InstancedMesh) ---------------------------------------
    const laneGeo = new THREE.BoxGeometry(lw * 0.72, 0.22, 0.82);
    const laneMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, transparent: true, opacity: 0.9 });
    this.lanes = new THREE.InstancedMesh(laneGeo, laneMat, 32);
    this.lanes.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(32 * 3).fill(1), 3);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < 32; i++) {
      m4.makeTranslation(-len / 2 + lw * (i + 0.5), 0.82, 0);
      this.lanes.setMatrixAt(i, m4);
    }
    this.lanes.instanceMatrix.needsUpdate = true;
    this.group.add(this.lanes);

    // ---- pulsing leading edge (ISSUING) --------------------------------------------
    this.edgeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(SEM.compute), transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    this.edge = new THREE.Mesh(new THREE.BoxGeometry(lw * 1.3, 1.0, 1.3), this.edgeMat);
    this.edge.position.set(len / 2, 0.4, 0);
    this.group.add(this.edge);

    // ---- DONE tick (physical checkmark) -----------------------------------------------
    this.tick = new THREE.Group();
    const tMat = emissiveMat(dim(SEM.compute, 0.2), SEM.compute, 1.4);
    const t1 = new THREE.Mesh(new THREE.BoxGeometry(len * 0.16, 0.22, 0.22), tMat);
    t1.rotation.z = Math.PI / 4.5;
    const t2 = new THREE.Mesh(new THREE.BoxGeometry(len * 0.3, 0.22, 0.22), tMat);
    t2.rotation.z = -Math.PI / 4.5;
    t2.position.x = len * 0.12;
    this.tick.add(t1, t2);
    this.tick.position.y = 0.6;
    this.tick.scale.setScalar(0.001);
    this.tick.visible = false;
    this.group.add(this.tick);

    // ---- STALLED tether ---------------------------------------------------------------
    this.tetherMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(SEM.special), transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    this.tether = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), this.tetherMat);
    this.tether.visible = false;
    scene.add(this.tether);
    this._tetherTarget = new THREE.Vector3();
    this._tetherGrow = 0;
    this._hasTether = false;

    // ---- divergence half-bars ------------------------------------------------------------
    const halfGeo = new THREE.BoxGeometry(len, 0.7, 0.5);
    this.bodyAMat = emissiveMat(dim(SEM.compute, 0.3), SEM.compute, 0.9);
    this.bodyBMat = emissiveMat(dim(SEM.special, 0.35), SEM.special, 0.7);
    this.bodyA = new THREE.Mesh(halfGeo, this.bodyAMat);
    this.bodyB = new THREE.Mesh(halfGeo, this.bodyBMat);
    this.bodyA.position.set(0, 0.35, 0.0);
    this.bodyB.position.set(0, 0.35, 0.0);
    this.bodyA.visible = false;
    this.bodyB.visible = false;
    this.group.add(this.bodyA, this.bodyB);

    // ---- lane color state ------------------------------------------------------------------
    this._laneGreen = new THREE.Color(SEM.compute);
    this._laneAmber = new THREE.Color(SEM.special);
    this._laneGhost = new THREE.Color(0x39424e);
    this._laneDim = new THREE.Color(dim(SEM.compute, 0.55));
    this._c = new THREE.Color();
    this._readyLanes();

    this._t = Math.random() * 10;
  }

  _readyLanes() {
    for (let i = 0; i < 32; i++) {
      this.lanes.instanceColor.setXYZ(i, this._laneDim.r, this._laneDim.g, this._laneDim.b);
    }
    this.lanes.instanceColor.needsUpdate = true;
  }

  /**
   * Tween to a new state. Morphs are 200–400 ms; instant when reducedMotion.
   * @param {'ready'|'issuing'|'stalled'|'done'} next
   * @param {object} [opts]
   *   tetherTo: Vector3 | [x,y,z] | Object3D   (stalled — where the load went)
   *   issueDuration: seconds of the lane wave (issuing; default 0.35)
   *   note: passed to onChange
   */
  setState(next, opts = {}) {
    const dur = this.reducedMotion ? 0 : MORPH_MS;
    const tag = 'warp.' + this.label + '.state';
    tweens.killTag(tag);
    const from = this.state;
    this.state = next;
    const body = this.body;
    const bm = this.bodyMat;
    const d = dur;

    if (from === 'done' && next !== 'done') {
      // un-collapse: tick shrinks away, body returns
      this.tick.visible = true;
      tweens.to(this.tick.scale, { x: 0.001, y: 0.001, z: 0.001 }, { duration: d, ease: 'backOut', tag, onComplete: () => { this.tick.visible = false; } });
    }

    if (next === 'ready') {
      tweens.to(body.scale, { x: 1, y: 1, z: 1 }, { duration: d, tag });
      tweens.to(this.lanes.scale, { x: 1, y: 1, z: 1 }, { duration: d, tag });
      tweens.to(bm.color, { r: this._c.set(dim(SEM.compute, 0.3)).r, g: this._c.g, b: this._c.b }, { duration: d, tag });
      tweens.to(bm, { emissiveIntensity: 0.85 }, { duration: d, tag });
      tweens.to(this.edgeMat, { opacity: 0 }, { duration: 0.12, tag });
      this._fadeTether(0);
      this._readyLanes();
    } else if (next === 'issuing') {
      // stretch the bar and launch the lane wave (lanes spread with the bar)
      tweens.to(body.scale, { x: 1.55, y: 1, z: 1 }, { duration: d, ease: 'cubicOut', tag });
      tweens.to(this.lanes.scale, { x: 1.55, y: 1, z: 1 }, { duration: d, ease: 'cubicOut', tag });
      tweens.to(bm, { emissiveIntensity: 1.35 }, { duration: d, tag });
      tweens.to(this.edgeMat, { opacity: 0.9 }, { duration: 0.12, tag });
      this._fadeTether(0);
      this.laneProgress = 0;
      tweens.to(this, { laneProgress: 1 }, {
        duration: this.reducedMotion ? 0 : (opts.issueDuration ?? 0.35),
        ease: 'linear', tag,
      });
    } else if (next === 'stalled') {
      // desaturate toward amber; stretch the tether to memory
      tweens.to(body.scale, { x: 1, y: 1, z: 1 }, { duration: d, tag });
      tweens.to(this.lanes.scale, { x: 1, y: 1, z: 1 }, { duration: d, tag });
      tweens.to(bm.color, { r: this._c.set(dim(SEM.special, 0.5)).r, g: this._c.g, b: this._c.b }, { duration: d, tag });
      tweens.to(bm, { emissiveIntensity: 0.35 }, { duration: d, tag });
      tweens.to(this.edgeMat, { opacity: 0 }, { duration: 0.12, tag });
      this._readyLanes();
      if (opts.tetherTo) {
        resolveInto(opts.tetherTo, this._tetherTarget);
        this._hasTether = true;
        this.tether.visible = true;
        this._tetherGrow = 0;
        tweens.to(this, { _tetherGrow: 1 }, { duration: this.reducedMotion ? 0 : 0.3, ease: 'cubicOut', tag });
        tweens.to(this.tetherMat, { opacity: 0.5 }, { duration: 0.2, tag });
      }
    } else if (next === 'done') {
      // collapse to the tick
      tweens.to(body.scale, { x: 0.1, y: 0.35, z: 0.35 }, { duration: d, ease: 'backIn', tag });
      tweens.to(this.lanes.scale, { x: 1, y: 1, z: 1 }, { duration: d, tag });
      tweens.to(bm, { emissiveIntensity: 0.15 }, { duration: d, tag });
      tweens.to(this.edgeMat, { opacity: 0 }, { duration: 0.12, tag });
      this._fadeTether(0);
      this.tick.visible = true;
      this.tick.scale.setScalar(0.001);
      tweens.to(this.tick.scale, { x: 1, y: 1, z: 1 }, { duration: this.reducedMotion ? 0 : 0.28, ease: 'backOut', tag });
    }
    if (this.onChange) this.onChange(next, opts.note || null);
    return this;
  }

  _fadeTether(v) {
    tweens.to(this.tetherMat, { opacity: v }, {
      duration: 0.2, tag: 'warp.' + this.label + '.tether',
      onComplete: () => { if (v <= 0) { this.tether.visible = false; this._hasTether = false; } },
    });
  }

  // ---- divergence ---------------------------------------------------------------

  /** Physically split into two masked half-bars (path A green / path B amber). */
  split(opts = {}) {
    this.splitAt = opts.splitAt ?? 16;
    const tag = 'warp.' + this.label + '.split';
    tweens.killTag(tag);
    const d = this.reducedMotion ? 0 : 0.26;
    tweens.to(this.body.scale, { x: 0.001, y: 0.001, z: 0.001 }, {
      duration: d, ease: 'cubicIn', tag,
      onComplete: () => { if (!this.bodyA.visible) this.body.visible = false; },
    });
    this.bodyA.visible = true;
    this.bodyB.visible = true;
    tweens.to(this.bodyA.position, { z: 0.85 }, { duration: d, ease: 'cubicOut', tag });
    tweens.to(this.bodyB.position, { z: -0.85 }, { duration: d, ease: 'cubicOut', tag });
    this._paintDivergence(null);
    if (this.onDiverge) this.onDiverge('split');
    return this;
  }

  /** Execute one masked side; the other side shows grey ghost lanes. */
  executeSide(side, opts = {}) {
    this.activeSide = side;
    this.laneProgress = 0;
    const d = this.reducedMotion ? 0 : (opts.duration ?? 0.6);
    tweens.to(this, { laneProgress: 1 }, { duration: d, ease: 'linear', tag: 'warp.' + this.label + '.wave' });
    this._paintDivergence(side);
    if (this.onDiverge) this.onDiverge('exec', side);
    return this;
  }

  /** Re-fuse the two halves (reconvergence). */
  fuse() {
    const tag = 'warp.' + this.label + '.split';
    tweens.killTag(tag); // cancel any in-flight split so visibility can't be stomped
    const d = this.reducedMotion ? 0 : 0.28;
    this.body.visible = true;
    this.body.scale.set(0.001, 0.001, 0.001);
    tweens.to(this.bodyA.position, { z: 0 }, { duration: d, ease: 'cubicInOut', tag });
    tweens.to(this.bodyB.position, { z: 0 }, { duration: d, ease: 'cubicInOut', tag });
    tweens.to(this.body.scale, { x: 1, y: 1, z: 1 }, {
      duration: d, ease: 'cubicOut', tag,
      onComplete: () => { this.bodyA.visible = false; this.bodyB.visible = false; },
    });
    this.activeSide = null;
    this.laneProgress = 0;
    this._readyLanes();
    if (this.onDiverge) this.onDiverge('fuse');
    return this;
  }

  _paintDivergence(execSide) {
    // execSide null = both sides masked-preview; 'a'/'b' = that side runs
    for (let i = 0; i < 32; i++) {
      const isA = i < this.splitAt;
      let c = this._laneGhost;
      if (execSide === 'a' && isA) c = this._laneGreen;
      if (execSide === 'b' && !isA) c = this._laneAmber;
      this.lanes.instanceColor.setXYZ(i, c.r, c.g, c.b);
    }
    this.lanes.instanceColor.needsUpdate = true;
  }

  /** Per-frame update: issuing wave / edge pulse / tether geometry. Call from the page loop. */
  update(dt) {
    this._t += dt;
    const t = this._t;

    // issuing: green wave across lanes + pulsing leading edge
    if (this.state === 'issuing') {
      const p = this.laneProgress;
      const len = 32 * this.laneWidth;
      for (let i = 0; i < 32; i++) {
        const lit = (i + 0.5) / 32 <= p;
        if (lit) this._c.copy(this._laneGreen).multiplyScalar(1.15);
        else this._c.copy(this._laneDim);
        this.lanes.instanceColor.setXYZ(i, this._c.r, this._c.g, this._c.b);
      }
      this.lanes.instanceColor.needsUpdate = true;
      // the edge rides the wavefront (lanes spread with the stretched bar)
      const sx = this.lanes.scale.x || 1;
      this.edge.position.x = sx * (-len / 2 + len * p);
      this.edgeMat.opacity = 0.55 + 0.4 * Math.sin(t * 18);
    } else if (this.activeSide && this.laneProgress > 0 && this.laneProgress < 1) {
      // divergence: wave over the active side only
      for (let i = 0; i < 32; i++) {
        const isA = i < this.splitAt;
        const onActive = this.activeSide === 'a' ? isA : !isA;
        let c;
        if (onActive) {
          const lit = (this.activeSide === 'a' ? (i + 0.5) / this.splitAt : (i - this.splitAt + 0.5) / (32 - this.splitAt)) <= this.laneProgress;
          c = lit ? (this.activeSide === 'a' ? this._laneGreen : this._laneAmber) : this._laneGhost;
        } else c = this._laneGhost;
        this.lanes.instanceColor.setXYZ(i, c.r, c.g, c.b);
      }
      this.lanes.instanceColor.needsUpdate = true;
    }

    // stalled: tether stretches toward memory, breathing pulse
    if (this._hasTether && this.tether.visible) {
      this.group.getWorldPosition(_v1);
      _v2.copy(this._tetherTarget);
      _v3.copy(_v2).sub(_v1);
      const dist = _v3.length() * this._tetherGrow;
      if (dist > 0.05) {
        _v3.normalize();
        this.tether.position.copy(_v1).addScaledVector(_v3, dist / 2);
        this.tether.lookAt(_v2);
        this.tether.scale.set(0.16, 0.16, Math.max(0.001, dist));
      }
      this.tetherMat.opacity = 0.32 + 0.18 * Math.sin(t * 4.2);
      this.bodyMat.emissiveIntensity = 0.3 + 0.1 * Math.sin(t * 4.2);
    }
  }

  dispose() {
    tweens.killTag('warp.' + this.label + '.state');
    tweens.killTag('warp.' + this.label + '.split');
    tweens.killTag('warp.' + this.label + '.wave');
    tweens.killTag('warp.' + this.label + '.tether');
    this.scene.remove(this.group, this.tether);
  }
}

function resolveInto(ep, out) {
  if (!ep) return;
  if (ep.isObject3D) ep.getWorldPosition(out);
  else if (Array.isArray(ep)) out.set(ep[0], ep[1], ep[2]);
  else if (ep.isVector3) out.copy(ep);
}

/**
 * Barrier — a magenta control plane sweeping across a block of warps.
 * Early arrivals dim and dock; release() flashes green and frees everyone.
 */
export class Barrier {
  /**
   * @param {THREE.Scene} scene
   * @param {object} opts { position:[x,y,z]|Vector3, span: number (width along X),
   *                        sweep: [zFrom, zTo] (sweep range in local z),
   *                        reducedMotion?: boolean }
   */
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.reducedMotion = !!opts.reducedMotion;
    this.span = opts.span ?? 16;
    this.sweep = opts.sweep ?? [-6, 6];
    this.state = 'idle'; // idle | armed | released
    this._t = 0;
    this._docked = [];

    this.mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(SEM.control), transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
    });
    this.plane = new THREE.Mesh(new THREE.BoxGeometry(this.span, 5.5, 0.3), this.mat);
    this.plane.renderOrder = 6;
    const p = opts.position || [0, 0, 0];
    this.plane.position.set(Array.isArray(p) ? p[0] : p.x, (Array.isArray(p) ? p[1] : p.y) + 2.2, (Array.isArray(p) ? p[2] : p.z));
    this.plane.scale.set(1, 0.01, 1);
    this.plane.visible = false;
    scene.add(this.plane);

    this._green = new THREE.Color(SEM.compute);
    this._magenta = new THREE.Color(SEM.control);
    this._c = new THREE.Color();

    this.onRelease = null;
  }

  /** Sweep the barrier plane across the block (magenta rise). */
  arm() {
    this.state = 'armed';
    this.plane.visible = true;
    const d = this.reducedMotion ? 0 : 0.3;
    this.mat.color.copy(this._magenta);
    tweens.killTag('barrier');
    tweens.to(this.plane.scale, { y: 1 }, { duration: d, ease: 'cubicOut', tag: 'barrier' });
    tweens.to(this.mat, { opacity: 0.5 }, { duration: d, tag: 'barrier' });
    // sweep position oscillates gently while armed
    return this;
  }

  /** A warp reached the barrier: dim it and dock it at the plane. */
  arrive(bar) {
    if (this.state !== 'armed') return;
    this._docked.push(bar);
    const d = this.reducedMotion ? 0 : 0.3;
    if (bar.bodyMat) tweens.to(bar.bodyMat, { emissiveIntensity: 0.15 }, { duration: d, tag: 'barrier.dock' });
    if (bar.group) {
      // slide toward the barrier plane's z
      const z = this.plane.position.z + (this._docked.length % 2 ? 1.0 : -1.0) * (0.4 + this._docked.length * 0.22);
      tweens.to(bar.group.position, { z }, { duration: d, ease: 'cubicInOut', tag: 'barrier.dock' });
    }
    return this;
  }

  /** All arrived: flash green, release everyone together. */
  release() {
    if (this.state !== 'armed') return;
    this.state = 'released';
    const d = this.reducedMotion ? 0 : 0.35;
    this._c.copy(this._green);
    tweens.killTag('barrier');
    tweens.to(this.mat.color, { r: this._c.r, g: this._c.g, b: this._c.b }, { duration: 0.15, tag: 'barrier' });
    tweens.to(this.mat, { opacity: 0.95 }, {
      duration: 0.12, tag: 'barrier',
      onComplete: () => {
        tweens.to(this.mat, { opacity: 0 }, { duration: d, tag: 'barrier', onComplete: () => { this.plane.visible = false; } });
        tweens.to(this.plane.scale, { y: 0.01 }, { duration: d, ease: 'cubicIn', tag: 'barrier' });
      },
    });
    for (const bar of this._docked) {
      if (bar.bodyMat) tweens.to(bar.bodyMat, { emissiveIntensity: 0.85 }, { duration: d, tag: 'barrier.dock' });
    }
    this._docked.length = 0;
    if (this.onRelease) this.onRelease();
    return this;
  }

  update(dt) {
    this._t += dt;
    if (this.state === 'armed' && this.plane.visible) {
      const z = (this.sweep[0] + this.sweep[1]) / 2 + Math.sin(this._t * 0.8) * (this.sweep[1] - this.sweep[0]) * 0.5;
      this.plane.position.z = z;
      if (this.mat.opacity > 0.35) this.mat.opacity = 0.42 + 0.12 * Math.sin(this._t * 3); // gentle pulse once armed
    }
  }

  dispose() {
    tweens.killTag('barrier');
    tweens.killTag('barrier.dock');
    this.scene.remove(this.plane);
  }
}

/**
 * DivergenceRig — sequences the full divergence dance on one WarpBar:
 * split -> execute side A (B ghosted) -> execute side B (A ghosted) -> fuse.
 * Events: onPhase('split'|'exec-a'|'exec-b'|'fused').
 */
export class DivergenceRig {
  constructor(bar, opts = {}) {
    this.bar = bar;
    this.reducedMotion = !!opts.reducedMotion;
    this.onPhase = opts.onPhase || null;
    this.playing = false;
    this._timer = null;
  }

  _after(sec, fn) {
    if (this.reducedMotion) { fn(); return; }
    this._timer = setTimeout(() => { this._timer = null; fn(); }, sec * 1000);
  }

  /** Run the whole sequence. Pass from='a' or 'b' for which side runs first. */
  play(from = 'a') {
    this.stop();
    this.playing = true;
    const other = from === 'a' ? 'b' : 'a';
    const bar = this.bar;
    const emit = (ph) => { if (this.onPhase) this.onPhase(ph); };

    bar.split();
    emit('split');
    this._after(0.55, () => {
      bar.executeSide(from, { duration: 0.8 });
      emit('exec-' + from);
      this._after(1.05, () => {
        bar.executeSide(other, { duration: 0.8 });
        emit('exec-' + other);
        this._after(1.15, () => {
          bar.fuse();
          emit('fused');
          this._after(0.5, () => { this.playing = false; });
        });
      });
    });
    return this;
  }

  stop() {
    if (this._timer) { clearTimeout(this._timer); this._timer = null; }
    this.playing = false;
  }
}

export default { WarpBar, Barrier, DivergenceRig };
