/**
 * labels.js — hover affordances: label sprites + outline-glow shells.
 *
 * The Machine is unlabeled by default (spec). On hover the page raycasts
 * machine.pickables, gets the componentId, and calls machine.setHover(id):
 *   - a label sprite (name + colored tag, built once per component, cached)
 *     appears above the part,
 *   - an additive BackSide "shell" clone of the part fades in as the glow.
 *
 * Shells are created lazily ONCE per component and cached forever after;
 * nothing is rebuilt on repeated hovers. Label canvas textures are cached
 * per component id as well.
 */

import * as THREE from 'three';
import { PALETTE } from '../palette.js';

const _box = new THREE.Box3();
const _v = new THREE.Vector3();
const _m4 = new THREE.Matrix4();
const _mi = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scl = new THREE.Vector3();

function roundRect(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

export class Labels {
  constructor(ctx) {
    this.ctx = ctx;
    this.sprites = new Map();   // id -> Sprite
    this.tops = new Map();       // id -> Vector3 (cached world label position)
    this.active = null;
    this.t = 0;
  }

  _build(id) {
    const meta = this.ctx.describe.get(id);
    const W = 512, H = 132;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const c = cv.getContext('2d');
    const col = PALETTE[meta.sem] || PALETTE.data;

    c.clearRect(0, 0, W, H);
    roundRect(c, 8, 8, W - 16, H - 16, 18);
    c.fillStyle = 'rgba(7, 9, 13, 0.88)';
    c.fill();
    c.lineWidth = 3;
    c.strokeStyle = col;
    c.stroke();

    c.font = '700 30px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif';
    c.fillStyle = '#e8eef7';
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    c.fillText(meta.name, 30, 46, W - 60);

    c.font = '500 20px ui-monospace, SFMono-Regular, Menlo, monospace';
    c.fillStyle = col;
    c.fillText(meta.tag.toUpperCase(), 30, 88, W - 60);

    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, toneMapped: false });
    const sp = new THREE.Sprite(mat);
    sp.scale.set(16, 4.125, 1); // 512:132 aspect
    sp.renderOrder = 300;
    sp.visible = false;
    sp.matrixAutoUpdate = true;
    sp.position.copy(this._topFor(id));
    this.ctx.root.add(sp);
    this.sprites.set(id, sp);
    return sp;
  }

  _topFor(id) {
    let t = this.tops.get(id);
    if (!t) {
      const mesh = this.ctx.meshes.get(id);
      t = new THREE.Vector3();
      if (mesh) {
        mesh.updateWorldMatrix(true, false);
        _box.setFromObject(mesh);
        _box.getCenter(t);
        t.y = _box.max.y + 3.2;
      }
      this.tops.set(id, t);
    }
    return t;
  }

  /** Show the label for a component id (hides any other). */
  show(id) {
    if (this.active === id) return;
    this.hide();
    const sp = this.sprites.get(id) || this._build(id);
    sp.material.opacity = 0;
    sp.visible = true;
    this.active = id;
  }

  hide() {
    if (!this.active) return;
    const sp = this.sprites.get(this.active);
    if (sp) sp.visible = false;
    this.active = null;
  }

  /** Gentle float; called from machine.update(dt). */
  update(dt) {
    this.t += dt;
    const id = this.active;
    if (!id) return;
    const sp = this.sprites.get(id);
    if (!sp || !sp.visible) return;
    const top = this._topFor(id);
    sp.material.opacity = Math.min(1, sp.material.opacity + dt * 6);
    sp.position.set(top.x, top.y + Math.sin(this.t * 2.2) * 0.35, top.z);
  }
}

export class Hover {
  constructor(ctx) {
    this.ctx = ctx;
    this.shells = new Map(); // id -> Mesh | InstancedMesh (BackSide additive)
    this.current = null;
    this.t = 0;
    this.fade = 0; // 0..1 for the active shell
  }

  /** Build (once) and return the outline-glow shell for a component. */
  _shell(id) {
    let sh = this.shells.get(id);
    if (sh) return sh;
    const mesh = this.ctx.meshes.get(id);
    const meta = this.ctx.describe.get(id);
    if (!mesh || !meta) return null;
    const col = PALETTE[meta.sem] || PALETTE.data;
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(col),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      depthWrite: false,
      toneMapped: false,
    });
    if (mesh.isInstancedMesh) {
      sh = new THREE.InstancedMesh(mesh.geometry, mat, mesh.count);
      mesh.updateWorldMatrix(true, false);
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, _mi);
        _mi.decompose(_pos, _quat, _scl);                 // local pos/quat/scale
        _v.copy(_pos).applyMatrix4(mesh.matrixWorld);     // world pos
        _scl.multiplyScalar(1.35);                          // grow each instance a touch
        _m4.compose(_v, _quat, _scl);
        sh.setMatrixAt(i, _m4);
      }
      sh.instanceMatrix.needsUpdate = true;
    } else {
      sh = new THREE.Mesh(mesh.geometry, mat);
      mesh.updateWorldMatrix(true, false);
      sh.matrix.copy(mesh.matrixWorld);
      // scale the copy up around its center
      sh.matrix.decompose(_pos, _quat, _scl);
      _scl.multiplyScalar(1.06);
      sh.matrix.compose(_pos, _quat, _scl);
    }
    sh.matrixAutoUpdate = false;
    sh.renderOrder = 5;
    sh.visible = false;
    this.ctx.root.add(sh);
    this.shells.set(id, sh);
    return sh;
  }

  /** Hover a component (or null to clear). */
  set(id) {
    if (this.current === id) return;
    const prev = this.current;
    this.current = id;
    if (prev) {
      const ps = this.shells.get(prev);
      if (ps) ps.visible = false;
    }
    if (id) {
      const sh = this._shell(id);
      if (sh) { sh.visible = true; this.fade = 0; }
    }
  }

  clear() { this.set(null); }

  /** Pulse the active shell; called from machine.update(dt). */
  update(dt) {
    this.t += dt;
    if (!this.current) return;
    const sh = this.shells.get(this.current);
    if (!sh || !sh.visible) return;
    this.fade = Math.min(1, this.fade + dt * 7);
    sh.material.opacity = this.fade * (0.34 + 0.16 * Math.sin(this.t * 6.5));
  }
}
