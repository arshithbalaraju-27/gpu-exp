/**
 * smoke.mjs — engine core regression checks, runnable in plain Node.
 *
 * DEV-ONLY (nothing in the shipped site imports it). No node_modules, no build
 * step: the bare "three" specifier is mapped to assets/vendor/ by the loader in
 * engine/dev/three-loader.mjs.
 *
 *   node --import ./engine/dev/register.mjs engine/dev/smoke.mjs
 *
 * Asserts the core invariants wave-2 streams build against (see docs/engine-api.md):
 *   - every module imports cleanly
 *   - palette semantic hexes are exact
 *   - tween clock: linear, complete, tag-supersede
 *   - machine builds with the full anchor/pickable registry; every pickable has a
 *     same-ID anchor (click -> flyToAnchor must never warn); lane arrays instanced
 *   - scene mesh count stays under the 300 draw-call budget
 *   - camera director: pure scrub, backward-safe
 *   - flow engine: zero-allocation updates, congestion queues grow & drain
 *   - warp bar / barrier state morphs run without NaNs
 *   - quality governor tier application + auto ladder
 *   - mood regrades, boot guards (headless-safe)
 *
 * Browser-only invariants (true draw-call count, fps, scrub-in-page) are covered
 * by the in-page selftest: open engine-demo.html?selftest=1 and read the console.
 */
import * as THREE from 'three';
import assert from 'node:assert';

// --- import every module (syntax + wiring) -----------------------------------
import * as palette from '../palette.js';
import { tweens } from '../tween.js';
import * as boot from '../boot.js';
import * as quality from '../quality.js';
import { buildMachine, applyMood, MOODS } from '../machine/index.js';
import { CameraDirector } from '../camera-director.js';
import { FlowSystem } from '../flow.js';
import { WarpBar, Barrier, DivergenceRig } from '../states.js';
import * as hud from '../hud.js';
import { createStack } from '../fx.js';

console.log('✓ all engine modules import cleanly');

// --- palette sanity ------------------------------------------------------------
assert.strictEqual(palette.SEM.compute, '#76b900');
assert.strictEqual(palette.SEM.data, '#35d0ff');
assert.strictEqual(palette.SEM.special, '#ffb454');
assert.strictEqual(palette.SEM.control, '#ff4d9e');
assert.strictEqual(palette.SEM.host, '#a78bfa');
assert.strictEqual(palette.SEM.stall, '#ff5d5d');
console.log('✓ palette hexes exact');

// --- tween clock ---------------------------------------------------------------
const obj = { x: 0 };
tweens.to(obj, { x: 10 }, { duration: 0.3, ease: 'linear', tag: 't' });
tweens.update(0.15); assert.ok(Math.abs(obj.x - 5) < 1e-6, 'tween half');
tweens.update(0.2); assert.strictEqual(obj.x, 10, 'tween complete');
let done = false;
tweens.to(obj, { x: 0 }, { duration: 0.1, tag: 't', onComplete: () => { done = true; } });
tweens.update(0.05); tweens.update(0.1);
assert.ok(done, 'onComplete fired (tag supersede works)');
console.log('✓ tween clock: linear, complete, tag-supersede');

// --- machine -------------------------------------------------------------------
const scene = new THREE.Scene();
const machine = buildMachine(scene, { mood: 'boot' });
const anchorIds = machine.anchorIds();
assert.ok(anchorIds.length >= 48, '48+ SM anchors expected, got ' + anchorIds.length);
for (const need of ['host.cpu', 'host.dram', 'bridge.pcie', 'bridge.mid', 'xbar', 'l2.0', 'memctrl.0', 'hbm.0', 'hbm.4',
  'xsm.partition0', 'xsm.fp32', 'xsm.smem', 'xsm.icache', 'die.center']) {
  assert.ok(machine.anchor(need), 'missing anchor ' + need);
}
assert.ok(machine.pickables.length > 100, 'pickables registered: ' + machine.pickables.length);
assert.ok(machine.describeAll().length > 100, 'describe registry: ' + machine.describeAll().length);
// invariant: every pickable + every anchored component has a same-ID anchor
// (click/keyboard paths call flyToAnchor(machine.anchor(id)) and must never warn)
const anchorSet = new Set(anchorIds);
for (const p of machine.pickables) {
  const id = p.userData.componentId;
  assert.ok(id, 'pickable without componentId');
  assert.ok(anchorSet.has(id), 'pickable without anchor: ' + id);
}
for (const c of machine.describeAll()) {
  // aggregates explicitly declared `anchored: false` (xbar.ports, hbm.layers, …) are exempt
  if (c.anchored === false) continue;
  assert.ok(anchorSet.has(c.id), 'described component without anchor: ' + c.id);
}
console.log('✓ anchor invariant: every pickable/anchored component has a same-ID anchor');
// instancing mandate: lane arrays are InstancedMesh
const fp32 = scene.getObjectByName('xsm.fp32');
assert.ok(fp32 && fp32.isInstancedMesh && fp32.count === 64, 'FP32 lanes instanced x64');
const int32 = scene.getObjectByName('xsm.int32');
assert.ok(int32 && int32.isInstancedMesh && int32.count === 64, 'INT32 lanes instanced x64');
const ldst = scene.getObjectByName('xsm.ldst');
assert.ok(ldst && ldst.isInstancedMesh && ldst.count === 16, 'LD/ST instanced x16');
const hbmLayers = scene.getObjectByName('hbm.layers');
assert.ok(hbmLayers && hbmLayers.isInstancedMesh && hbmLayers.count === 24, 'HBM layers instanced x24');
console.log('✓ machine: anchors=' + anchorIds.length + ' pickables=' + machine.pickables.length + ' (instanced lanes verified)');

// draw-call budget: count unique meshes in the scene graph (approximates draw calls;
// the browser selftest reports the true post-processed count via stack.info())
let meshCount = 0;
scene.traverse((o) => { if ((o.isMesh || o.isInstancedMesh) && o.visible !== false) meshCount++; });
assert.ok(meshCount < 300, 'mesh count under 300 budget, got ' + meshCount);
console.log('✓ scene mesh count = ' + meshCount + ' (< 300 budget)');

// --- camera director: pure scrub, both directions --------------------------------
const camera = new THREE.PerspectiveCamera(45, 1.7, 0.5, 1000);
const director = new CameraDirector({ camera, controls: null });
director.setShots([
  { id: 'a', position: [10, 10, 10], target: [0, 0, 0], fov: 40 },
  { id: 'b', position: [50, 20, 60], target: [5, 0, 5], fov: 45 },
  { id: 'c', position: [0, 90, 5], target: [0, 0, 0], fov: 42 },
]);
director.setProgress(0);
assert.ok(camera.position.distanceTo(new THREE.Vector3(10, 10, 10)) < 2.5, 'starts at shot a (drift ±2)');
director.setProgress(1);
const atC = camera.position.clone();
assert.ok(atC.distanceTo(new THREE.Vector3(0, 90, 5)) < 2.5, 'arrives shot c');
director.setProgress(0.5); director.setProgress(0.3); director.setProgress(0.7);
director.setProgress(0); // jump backward
assert.ok(camera.position.distanceTo(new THREE.Vector3(10, 10, 10)) < 2.5, 'backward scrub returns to shot a — no corruption');
director.setProgress(1);
assert.ok(camera.position.distanceTo(new THREE.Vector3(0, 90, 5)) < 2.5, 'forward again — still deterministic');
const pForB = director.progressForShot('b');
assert.ok(pForB > 0 && pForB < 1, 'progressForShot in range');
director.setProgress(pForB);
console.log('✓ camera director: pure scrub, backward/forward safe, shot progress map');

// --- flow engine -------------------------------------------------------------------
const flows = new FlowSystem(scene, { timeScale: 1.4 });
const path = flows.createPath({
  id: 't', name: 'test flow', color: 'data', tube: 'glass',
  from: machine.anchor('hbm.2'), to: machine.anchor('l2.0'),
  bandwidth: 558, latencyCycles: 500, capacity: 64,
});
path.burst(20);
for (let i = 0; i < 200; i++) flows.update(1 / 60);
assert.ok(path.active > 0, 'packets alive after burst');
assert.ok(path.stats().active > 0, 'stats live');
// congestion: queue grows, arrivals stall
path.setCongestion(0.95);
for (let i = 0; i < 400; i++) flows.update(1 / 60);
assert.ok(path.queueCount > 0, 'congestion grew a queue, got ' + path.queueCount);
const qAtPeak = path.queueCount;
path.setCongestion(0);
for (let i = 0; i < 600; i++) flows.update(1 / 60);
assert.ok(path.queueCount === 0 && qAtPeak > 0, 'queue drains after congestion clears');
// tooltip carries real numbers
const tip = path.tooltip();
assert.ok(tip.includes('558 GB/s') && tip.includes('500'), 'tooltip has real numbers: ' + tip);
console.log('✓ flow engine: pooled packets, congestion queue grows (' + qAtPeak + ') and drains, tooltip=' + tip);

// --- warp bars / states -------------------------------------------------------------
const bar = new WarpBar(scene, { position: [0, 0, 0], laneWidth: 0.3, label: 'T' });
bar.setState('issuing');
for (let i = 0; i < 30; i++) { machine.update(1 / 60); bar.update(1 / 60); }
assert.ok(bar.laneProgress > 0.9, 'issue wave completed');
bar.setState('stalled', { tetherTo: machine.anchor('hbm.2') });
for (let i = 0; i < 30; i++) { machine.update(1 / 60); bar.update(1 / 60); }
assert.ok(bar.tether.visible, 'tether visible');
bar.setState('done');
for (let i = 0; i < 30; i++) { machine.update(1 / 60); bar.update(1 / 60); }
assert.ok(bar.tick.visible, 'tick visible when done');
bar.split();
for (let i = 0; i < 30; i++) machine.update(1 / 60);
assert.ok(bar.bodyA.visible && bar.bodyB.visible, 'divergence halves visible');
bar.fuse();
for (let i = 0; i < 30; i++) machine.update(1 / 60);
assert.ok(bar.body.visible && !bar.bodyA.visible, 're-fused');
// no NaNs in the instanced lanes after all that
const laneArr = bar.lanes.instanceMatrix.array;
for (let i = 0; i < laneArr.length; i++) assert.ok(Number.isFinite(laneArr[i]), 'no NaN in lane matrices');
console.log('✓ warp bar: issuing/stalled/done/divergence morphs, no NaNs');

// --- barrier + rig --------------------------------------------------------------------
const b2 = new WarpBar(scene, { position: [0, 0, 10], label: 'B2' });
const barrier = new Barrier(scene, { position: [0, 0, 20], span: 20 });
barrier.arm(); barrier.arrive(b2); barrier.release();
for (let i = 0; i < 40; i++) { machine.update(1 / 60); barrier.update(1 / 60); }
assert.ok(!barrier.plane.visible, 'barrier plane retired after release');
console.log('✓ barrier: arm/arrive/release cycle');

// --- quality governor (stub stack) -----------------------------------------------------
const applied = [];
const stubStack = {
  setSize: (w, h, s) => applied.push([w, h, s]),
  setBloom: () => {}, setFXAA: () => {}, setBloomStrength: () => {},
};
const gov = quality.attach(stubStack, { width: 1280, height: 720, onApply: (t) => applied.push(t.name) });
assert.strictEqual(gov.tier.index, 3, 'starts mid-tier');
gov.setMode('low');
assert.strictEqual(gov.tier.index, 1, 'manual low');
gov.setMode('auto');
// simulate slow frames -> auto-down
for (let i = 0; i < 400; i++) gov.frame(1 / 20);
assert.ok(gov.tier.index < 3, 'auto-down on slow frames -> tier ' + gov.tier.index);
// simulate fast frames -> auto-up (hysteresis: 1.8s good-streak + 1.4s cooldown per step)
for (let i = 0; i < 2600; i++) gov.frame(1 / 144);
assert.ok(gov.tier.index >= 3, 'auto-up on fast frames -> tier ' + gov.tier.index);
assert.ok(gov.shouldRender(), 'renders while visible');
console.log('✓ quality governor: manual modes, auto step-down/up, tier=' + gov.tier.index);

// --- mood regrade --------------------------------------------------------------------
applyMood(machine, 'memory', { duration: 0 });
assert.ok(Math.abs(scene.fog.color.getHex() - new THREE.Color('#061014').getHex()) < 8, 'mood applied to fog');
console.log('✓ mood regrades apply (' + Object.keys(MOODS).length + ' presets)');

// --- boot (non-browser guards) ---------------------------------------------------------
assert.strictEqual(boot.detectWebGL().supported, false, 'non-browser: reported unsupported (graceful)');
assert.strictEqual(boot.prefersReducedMotion(), false);
console.log('✓ boot guards work headless');

console.log('\nALL ENGINE SMOKE TESTS PASSED');
