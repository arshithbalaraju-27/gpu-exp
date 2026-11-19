/**
 * parts.js — shared construction helpers for the Machine.
 *
 * One geometry per unique size (cached), one material per semantic class
 * (from materials.js), one entry in the registry per component:
 *   ctx.meshes     id -> THREE.Mesh | InstancedMesh   (for bounds/shells)
 *   ctx.anchors    id -> THREE.Object3D               (camera + flow endpoints)
 *   ctx.describe   id -> { id, name, tag, sem, hint }  (labels, inspector, keyboard nav)
 *   ctx.pickables  meshes the page raycaster should test
 *
 * Everything is built ONCE here at machine construction; nothing is
 * rebuilt during interaction.
 */

import * as THREE from 'three';
import { HINTS } from './layout.js';

const geoCache = new Map();
export function boxGeo(w, h, d) {
  const key = w + '|' + h + '|' + d;
  let g = geoCache.get(key);
  if (!g) { g = new THREE.BoxGeometry(w, h, d); geoCache.set(key, g); }
  return g;
}

export function makeCtx(root, M) {
  return {
    root,
    M,
    meshes: new Map(),
    anchors: new Map(),
    describe: new Map(),
    pickables: [],
  };
}

/**
 * Add a box part.
 * @param {object} p
 *   size:[w,h,d], pos:[x,y,z], mat,
 *   id (required, unique), name (display), tag (badge), sem ('compute'|'data'|'control'|'special'|'host'|'stall'),
 *   hint (key into HINTS or inline {dir,dist,fov}),
 *   pickable=true, anchored=true, group (defaults ctx.root), rotX/rotY/rotZ,
 *   anchorPos (defaults pos)
 */
export function addPart(ctx, p) {
  const { M } = ctx;
  const group = p.group || ctx.root;
  const mesh = new THREE.Mesh(boxGeo(p.size[0], p.size[1], p.size[2]), p.mat || M.structure);
  mesh.position.set(p.pos[0], p.pos[1], p.pos[2]);
  if (p.rotX) mesh.rotation.x = p.rotX;
  if (p.rotY) mesh.rotation.y = p.rotY;
  if (p.rotZ) mesh.rotation.z = p.rotZ;
  mesh.name = p.id;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  group.add(mesh);
  register(ctx, { mesh, id: p.id, name: p.name, tag: p.tag, sem: p.sem, hint: p.hint, pickable: p.pickable, anchored: p.anchored, anchorPos: p.anchorPos, group });
  return mesh;
}

/**
 * Add an instanced box array (lane arrays, HBM layers, ports…).
 * `places` = array of [x,y,z] (local to `group`); optional `rotY` per array.
 */
export function addInstanced(ctx, p) {
  const { M } = ctx;
  const group = p.group || ctx.root;
  const n = p.places.length;
  const mesh = new THREE.InstancedMesh(boxGeo(p.size[0], p.size[1], p.size[2]), p.mat || M.structure, n);
  mesh.name = p.id;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3(1, 1, 1);
  const v = new THREE.Vector3();
  const e = new THREE.Euler(p.rotX || 0, p.rotY || 0, p.rotZ || 0);
  q.setFromEuler(e);
  for (let i = 0; i < n; i++) {
    const pl = p.places[i];
    v.set(pl[0], pl[1], pl[2]);
    m4.compose(v, q, s);
    mesh.setMatrixAt(i, m4);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  group.add(mesh);
  register(ctx, { mesh, id: p.id, name: p.name, tag: p.tag, sem: p.sem, hint: p.hint, pickable: p.pickable, anchored: p.anchored, anchorPos: p.anchorPos, group });
  return mesh;
}

function register(ctx, { mesh, id, name, tag, sem, hint, pickable = true, anchored = true, anchorPos, group }) {
  if (!id) throw new Error('machine part needs an id');
  if (ctx.describe.has(id)) throw new Error('machine duplicate id: ' + id);
  const hintObj = typeof hint === 'string' ? HINTS[hint] : (hint || HINTS.unit);
  const meta = {
    id, name: name || id, tag: tag || '', sem: sem || 'data', hint: hintObj || HINTS.unit,
    // self-describing registry: which components are inspectable / camera-addressable
    pickable, anchored,
  };
  ctx.meshes.set(id, mesh);
  ctx.describe.set(id, meta);
  if (pickable) {
    mesh.userData.componentId = id;
    ctx.pickables.push(mesh);
  }
  if (anchored) {
    const a = new THREE.Object3D();
    const ap = anchorPos || mesh.position;
    a.position.set(ap[0] ?? ap.x, ap[1] ?? ap.y, ap[2] ?? ap.z);
    if (mesh.parent && mesh.parent !== ctx.root) mesh.parent.add(a); else group.add(a);
    a.userData.hint = meta.hint;
    a.userData.componentId = id;
    a.name = 'anchor:' + id;
    a.matrixAutoUpdate = false;
    a.updateMatrix();
    ctx.anchors.set(id, a);
  }
}

/** Add a bare named anchor (no mesh) — e.g. a shot point or flow waypoint. */
export function addAnchor(ctx, id, pos, hint, group) {
  if (ctx.anchors.has(id)) throw new Error('machine duplicate anchor: ' + id);
  const a = new THREE.Object3D();
  a.position.set(pos[0], pos[1], pos[2]);
  a.userData.hint = typeof hint === 'string' ? HINTS[hint] : (hint || HINTS.unit);
  a.userData.componentId = id;
  a.name = 'anchor:' + id;
  a.matrixAutoUpdate = false;
  a.updateMatrix();
  (group || ctx.root).add(a);
  ctx.anchors.set(id, a);
  return a;
}
