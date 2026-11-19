/**
 * labels.js — hover affordances: label sprites + semantic edge-glow.
 *
 * The Machine is unlabeled by default (spec). On hover the page raycasts
 * machine.pickables, gets the componentId, and calls machine.setHover(id):
 *   - a label sprite (name + colored tag, built once per component, cached)
 *     appears above the part,
 *   - the part is *gently illuminated*: a crisp edge highlight in the
 *     component's semantic colour (never white) plus a very faint additive
 *     rim wash (~5% of the old shell) so the tile reads as lit, not boxed.
 *
 * Highlights are created lazily ONCE per component and cached forever after;
 * nothing is rebuilt on repeated hovers. Label canvas textures are cached
 * per component id as well.
 */

import * as THREE from 'three';
import { PALETTE, SEM } from '../palette.js';

/** semantic key ('compute','data',…) -> exact palette hex */
function semHex(sem) { return SEM[sem] || PALETTE.cyan; }

const _box = new THREE.Box3();
const _v = new THREE.Vector3();
const _mi = new THREE.Matrix4();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scl = new THREE.Vector3();

/* ---------------------------------------------------------------------------
 * Hover highlight materials — ONE per semantic class, shared, built once.
 * Colour is the exact palette hex; opacity is animated per hover. Normal
 * blending (not additive) so a large flat part can never bloom to white.
 * ------------------------------------------------------------------------- */
const edgeMaterials = new Map();
function edgeMaterial(sem) {
  let m = edgeMaterials.get(sem);
  if (!m) {
    m = new THREE.LineBasicMaterial({
      color: new THREE.Color(semHex(sem)),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      toneMapped: true,
    });
    m.userData.baseOpacity = 0.85;
    edgeMaterials.set(sem, m);
  }
  return m;
}

const rimMaterials = new Map();
function rimMaterial(sem) {
  let m = rimMaterials.get(sem);
  if (!m) {
    // A whisper of added light on the component's OWN faces (front side only,
    // same geometry, no scaled-up silhouette shell): the tile reads as gently
    // lit. Low additive intensity means it can never blow out to white.
    m = new THREE.MeshBasicMaterial({
      color: new THREE.Color(semHex(sem)),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: true,
    });
    rimMaterials.set(sem, m);
  }
  return m;
}

/**
 * Line-segment geometry tracing every visible edge of a part.
 * Instanced parts merge all instances into one buffer (still a single
 * LineSegments draw, built once on first hover).
 */
function outlineGeometry(mesh) {
  const edges = new THREE.EdgesGeometry(mesh.geometry, 24);
  const src = edges.getAttribute('position');
  if (!mesh.isInstancedMesh) return edges;
  const total = mesh.count * src.count;
  const pos = new Float32Array(total * 3);
  let o = 0;
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, _mi);
    for (let j = 0; j < src.count; j++) {
      _v.fromBufferAttribute(src, j);
      _v.multiplyScalar(1.012);              // lift 1% off the chip surface
      _v.applyMatrix4(_mi);
      pos[o++] = _v.x; pos[o++] = _v.y; pos[o++] = _v.z;
    }
  }
  edges.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  return g;
}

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
    const col = semHex(meta.sem);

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
    this.marks = new Map(); // id -> { edges: LineSegments, rim: Mesh }
    this.current = null;
    this.t = 0;
    this.fade = 0; // 0..1 for the active highlight
  }

  /**
   * Build (once) and return the hover highlight for a component:
   * a semantic edge trace + a faint additive fill on the part's own faces.
   * Both sit exactly on the part (built from its world matrix), so the read is
   * "this component is gently illuminated" — never "a box was drawn around it".
   */
  _mark(id) {
    let mk = this.marks.get(id);
    if (mk) return mk;
    const mesh = this.ctx.meshes.get(id);
    const meta = this.ctx.describe.get(id);
    if (!mesh || !meta) return null;
    const sem = SEM[meta.sem] ? meta.sem : 'data';
    mesh.updateWorldMatrix(true, false);

    // size-aware glow: small chips read clearly, huge plates stay a whisper
    const diag = _box.setFromObject(mesh).getSize(_v).length() || 1;
    const fillBase = Math.min(0.18, Math.max(0.05, 0.9 / diag));

    // ---- edge highlight (crisp, exact hue, never white) -----------------------
    const edges = new THREE.LineSegments(outlineGeometry(mesh), edgeMaterial(sem));
    if (!mesh.isInstancedMesh) {
      // shrink-fit around the part's own centre so the trace lifts off the faces
      edges.matrix.copy(mesh.matrixWorld);
      edges.matrix.decompose(_pos, _quat, _scl);
      _scl.multiplyScalar(1.004);
      edges.matrix.compose(_pos, _quat, _scl);
    } else {
      edges.matrix.copy(mesh.matrixWorld);
    }
    edges.matrixAutoUpdate = false;
    edges.renderOrder = 6;
    edges.visible = false;
    this.ctx.root.add(edges);

    // ---- faint fill glow on the part's own faces ------------------------------
    const rim = new THREE.Mesh(mesh.geometry, rimMaterial(sem));
    rim.matrix.copy(mesh.matrixWorld);
    rim.matrix.decompose(_pos, _quat, _scl);
    _scl.multiplyScalar(1.001);
    rim.matrix.compose(_pos, _quat, _scl);
    rim.matrixAutoUpdate = false;
    rim.renderOrder = 5;
    rim.visible = false;
    this.ctx.root.add(rim);

    mk = { edges, rim, sem, fillBase };
    this.marks.set(id, mk);
    return mk;
  }

  /** Hover a component (or null to clear). */
  set(id) {
    if (this.current === id) return;
    const prev = this.current;
    this.current = id;
    if (prev) {
      const pm = this.marks.get(prev);
      if (pm) { pm.edges.visible = false; pm.rim.visible = false; }
    }
    if (id) {
      const mk = this._mark(id);
      if (mk) { mk.edges.visible = true; mk.rim.visible = true; this.fade = 0; }
    }
  }

  clear() { this.set(null); }

  /** Gentle illumination pulse; called from machine.update(dt). */
  update(dt) {
    this.t += dt;
    if (!this.current) return;
    const mk = this.marks.get(this.current);
    if (!mk || !mk.edges.visible) return;
    this.fade = Math.min(1, this.fade + dt * 6);
    const pulse = 0.5 + 0.5 * Math.sin(this.t * 2.4);      // slow breathing, not a blink
    edgeMaterial(mk.sem).opacity = this.fade * (0.40 + 0.07 * pulse);
    rimMaterial(mk.sem).opacity = this.fade * mk.fillBase * (0.85 + 0.15 * pulse);
  }
}
