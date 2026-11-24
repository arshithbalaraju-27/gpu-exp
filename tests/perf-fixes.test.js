import test from 'node:test';
import assert from 'node:assert/strict';

import { attach } from '../engine/quality.js';
import * as perf from '../engine/perf-bootstrap.js';

function fakeStack(pixelRatio = 1) {
  return {
    renderer: { getPixelRatio: () => pixelRatio },
    calls: [],
    setSize(...args) { this.calls.push(['size', ...args]); },
    setBloom(value) { this.calls.push(['bloom', value]); },
    setFXAA(value) { this.calls.push(['fxaa', value]); },
    setBloomStrength(value) { this.calls.push(['strength', value]); },
  };
}

function fakePrewarmStack({ composer = true, bloom = true } = {}) {
  const materials = [
    { transparent: true, userData: { baseEmissive: 0.4 }, needsUpdate: false },
    { transparent: false, userData: { baseEmissive: 0.4 }, needsUpdate: false },
  ];
  const compileStates = [];
  const applied = [];
  const bloomCalls = [];
  let bloomEnabled = bloom;
  const renderTarget = { name: 'composer-target' };
  const screenTarget = null;
  const renderer = {
    target: screenTarget,
    setRenderTarget(target) { this.target = target; },
    getRenderTarget() { return this.target; },
    compile() {
      compileStates.push({ target: this.target, states: materials.map((m) => m.transparent) });
    },
    render() { applied.push('direct-render'); },
  };
  const scene = {
    traverse(cb) { for (const m of materials) cb({ isMesh: true, material: m }); },
  };
  return {
    scene, camera: {}, materials, compileStates, applied, bloomCalls,
    renderTarget,
    renderer,
    composer: composer ? { renderTarget1: renderTarget } : null,
    info: () => ({ bloom: bloomEnabled }),
    setBloom(value) { bloomEnabled = value; bloomCalls.push(value); },
    render() { applied.push('stack-render'); },
    setSize() {}, setFXAA() {}, setBloomStrength() {},
  };
}

test('quality: Retina DPR starts at tier 2 before adaptive climbing', () => {
  const stack = fakeStack(2);
  const governor = attach(stack, { autoStart: true, prewarm: false });
  assert.equal(governor.tier.index, 2);
  assert.equal(governor.tier.name, 'medium');
  assert.equal(governor.tier.bloom, false);
  governor.dispose();
});

test('quality: DPR 1 keeps balanced start and explicit startTier overrides DPR policy', () => {
  const dpr1 = attach(fakeStack(1), { prewarm: false });
  assert.equal(dpr1.tier.index, 3);
  dpr1.dispose();

  const explicit = attach(fakeStack(2), { startTier: 5, prewarm: false });
  assert.equal(explicit.tier.index, 5);
  explicit.dispose();
});

test('FX sizing: DPR2 renders at 2× but postprocessing stays at 1× internal pixels', () => {
  assert.deepEqual(perf.resolveStackSizing({
    width: 1600, height: 1000, basePixelRatio: 2, renderScale: 1,
  }), {
    pixelRatio: 2,
    postPixelRatio: 1,
    composerWidth: 1600,
    composerHeight: 1000,
    renderWidth: 3200,
    renderHeight: 2000,
    postWidth: 1600,
    postHeight: 1000,
  });
});

test('FX sizing: DPR1 and reduced scales retain their actual internal resolution', () => {
  const balanced = perf.resolveStackSizing({ width: 800, height: 600, basePixelRatio: 1, renderScale: 1 });
  assert.equal(balanced.pixelRatio, 1);
  assert.equal(balanced.postPixelRatio, 1);
  assert.equal(balanced.postWidth, 800);

  const low = perf.resolveStackSizing({ width: 800, height: 600, basePixelRatio: 1, renderScale: 0.6 });
  assert.equal(low.pixelRatio, 0.6);
  assert.equal(low.postPixelRatio, 0.6);
  assert.equal(low.postWidth, 480);

  const retinaLow = perf.resolveStackSizing({ width: 800, height: 600, basePixelRatio: 2, renderScale: 0.6 });
  assert.equal(retinaLow.pixelRatio, 1.2);
  assert.equal(retinaLow.postPixelRatio, 1);
});

test('FX sizing: a live renderer DPR override is honored, while renderScale cannot compound it', () => {
  assert.equal(perf.reconcileBasePixelRatio({
    basePixelRatio: 1, lastAppliedPixelRatio: 1, observedPixelRatio: 2,
  }), 2);
  assert.equal(perf.reconcileBasePixelRatio({
    basePixelRatio: 2, lastAppliedPixelRatio: 1.5, observedPixelRatio: 1.5,
  }), 2);
  assert.equal(perf.reconcileBasePixelRatio({
    basePixelRatio: 1, lastAppliedPixelRatio: 1, observedPixelRatio: 2, maxPixelRatio: 1,
  }), 1);
});

test('prewarm: compiles both transparency variants for composer AND direct targets, then restores state', () => {
  const stack = fakePrewarmStack();
  const result = perf.prewarmStack(stack);
  assert.equal(result.warmed, true);
  assert.equal(result.materials, 2);
  // composer target first, then the screen; toggled state then original, per target
  assert.deepEqual(stack.compileStates, [
    { target: stack.renderTarget, states: [false, true] },
    { target: stack.renderTarget, states: [true, false] },
    { target: null, states: [false, true] },
    { target: null, states: [true, false] },
  ]);
  // material state fully restored
  assert.deepEqual(stack.materials.map((m) => m.transparent), [true, false]);
  assert.ok(stack.materials.every((m) => m.needsUpdate));
  assert.equal(stack.renderer.getRenderTarget(), null);
  // one direct bloom-off frame, then the canvas is repainted with bloom restored
  assert.deepEqual(stack.bloomCalls, [false, true]);
  assert.deepEqual(stack.applied, ['direct-render', 'stack-render']);
  assert.equal(stack.info().bloom, true);
});

test('prewarm: without a composer only the direct target is warmed; missing stacks are a no-op', () => {
  const stack = fakePrewarmStack({ composer: false, bloom: false });
  const result = perf.prewarmStack(stack);
  assert.equal(result.warmed, true);
  assert.equal(stack.compileStates.length, 2);
  assert.ok(stack.compileStates.every((c) => c.target === null));
  assert.deepEqual(stack.bloomCalls, [false, false]); // was off; stays off
  assert.deepEqual(stack.applied, ['direct-render']); // no repaint needed
  assert.equal(perf.prewarmStack({}).warmed, false);
});

test('prewarm: the idle task runs exactly once and can be cancelled before it runs', () => {
  let task = null;
  const stack = fakePrewarmStack();
  const cancel = perf.schedulePrewarm(stack, {
    scheduler(fn) { task = fn; return () => {}; },
  });
  assert.equal(typeof task, 'function');
  assert.equal(stack.compileStates.length, 0); // not run yet
  task();
  assert.equal(stack.compileStates.length, 4);
  task(); // second invocation is a no-op
  assert.equal(stack.compileStates.length, 4);
  assert.equal(typeof cancel, 'function');

  let task2 = null;
  const stack2 = fakePrewarmStack();
  const cancel2 = perf.schedulePrewarm(stack2, {
    scheduler(fn) { task2 = fn; return () => {}; },
  });
  cancel2();
  task2();
  assert.equal(stack2.compileStates.length, 0); // cancelled before it ran
});

test('quality: the first frame schedules prewarm exactly once — no page edits required', () => {
  const scheduled = [];
  const stack = fakePrewarmStack();
  const governor = attach(stack, {
    autoStart: false,
    prewarmScheduler: (fn) => { scheduled.push(fn); return () => {}; },
  });
  assert.equal(scheduled.length, 0); // attach alone does not run it
  governor.frame(1 / 60);
  assert.equal(scheduled.length, 1);
  governor.frame(1 / 60);
  assert.equal(scheduled.length, 1); // once, not per frame
  scheduled[0]();
  assert.equal(stack.compileStates.length, 4); // the real helper ran on the fake
  governor.dispose();
});
