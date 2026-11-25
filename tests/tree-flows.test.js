/**
 * tree-flows.test.js — parity, lifecycle, and trace-form validation for the
 * GPU Explorer "tree-flows" stream.
 *
 * Three.js is vendored (assets/vendor/) with no node_modules, and `npm test`
 * runs WITHOUT `--import ./engine/dev/register.mjs`. So this file MUST
 * self-register the three-loader hook BEFORE importing any Three-dependent
 * module. ESM static imports are hoisted above runtime code, so every
 * Three-dependent import is DYNAMIC (await import) after the register() call.
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

// Install the bare-specifier → vendored-three resolve hook for this process.
register('../engine/dev/three-loader.mjs', import.meta.url);

// --- dynamic imports (after the hook is live) -------------------------------
const THREE = await import('three');
const { buildMachine } = await import('../engine/machine/index.js');
const { CameraDirector } = await import('../engine/camera-director.js');
const { FlowSystem, FlowTrace, FLOW_FORMS } = await import('../engine/flow.js');
const states = await import('../engine/states.js');
const { SCENARIOS, runScenario } = await import('../engine/tree/scenarios.js');
const { createTracer, instrCycles } = await import('../engine/sim/instruction-tracer.js');
const { createBarrierEngine } = await import('../engine/sim/barrier-engine.js');
const { createDivergenceDemo, issueSlotsBurned, ISSUE_SLOTS_BURNED } =
  await import('../engine/sim/divergence-model.js');
const { coalescingModel } = await import('../engine/sim/coalescing-model.js');
const { computeTraffic, ERAS } = await import('../engine/sim/traffic-math.js');

// --- shared constants --------------------------------------------------------
const EXPECTED_FORMS = ['lane-pulse', 'merge-split', 'issue-wave', 'queue-backpressure', 'scatter-ghost'];
const SCENARIO_IDS = [...SCENARIOS.keys()];

// --- helpers -----------------------------------------------------------------
/** Build a live ctx mirroring smoke.mjs + the lab page. */
function mkCtx() {
  const scene = new THREE.Scene();
  const machine = buildMachine(scene, { mood: 'boot' });
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 5000);
  const director = new CameraDirector({ camera, controls: null });
  const flows = new FlowSystem(scene, { timeScale: 1.4 });
  const cycles = [];
  const says = [];
  const hud = {
    status: { set() {} },
    narration: { say(html) { says.push(String(html)); } },
  };
  return {
    scene, machine, flows, director, cycles, says,
    ctx: { machine, flows, states, hud, director, cycleSink: (n) => cycles.push(n) },
  };
}

/** Residue = live traces + paths + pickable tubes — must be 0 after teardown. */
function residue(flows) {
  return flows.traces.size + flows.paths.size + flows.pickables.length;
}

/** Drive a runner for n steps (each step = one sim tick + one frame). */
function drive(h, n) {
  for (let i = 0; i < n; i++) h.step();
}

// ===========================================================================
// 1. TRACE-FORM VALIDATION
//    The five frozen forms are the ONLY forms createTrace / FlowTrace accept.
// ===========================================================================
describe('trace-form validation', () => {
  test('FLOW_FORMS exports exactly the five frozen forms', () => {
    assert.deepEqual([...FLOW_FORMS], EXPECTED_FORMS);
  });

  test('createTrace accepts every valid form', () => {
    const scene = new THREE.Scene();
    const flows = new FlowSystem(scene, { timeScale: 1.4 });
    for (const form of EXPECTED_FORMS) {
      const id = 't-' + form;
      const tr = flows.createTrace({ id, form, from: [0, 0, 0], to: [10, 0, 0] });
      assert.ok(tr, `createTrace returned falsy for ${form}`);
      assert.equal(flows.trace(id), tr, `trace not registered for ${form}`);
    }
    flows.dispose();
  });

  test('createTrace rejects an unknown form', () => {
    const scene = new THREE.Scene();
    const flows = new FlowSystem(scene, { timeScale: 1.4 });
    assert.throws(
      () => flows.createTrace({ id: 'bad', form: 'nope', from: [0, 0, 0], to: [1, 0, 0] }),
      /unknown trace form/,
    );
    assert.equal(residue(flows), 0, 'no trace should be registered after a rejected form');
    flows.dispose();
  });

  test('FlowTrace constructor rejects an unknown form before building geometry', () => {
    const scene = new THREE.Scene();
    assert.throws(
      () => new FlowTrace(scene, { id: 'bad', form: 'nope', from: [0, 0, 0], to: [1, 0, 0] }, 1),
      /unknown trace form/,
    );
  });
});

// ===========================================================================
// 2. SIM PARITY
//    Every scenario carries the SAME cycle/transaction numbers that engine/sim
//    produces in isolation. We check both the raw sim oracle and the value the
//    scenario reports through cycleSink.
// ===========================================================================
describe('sim parity', () => {

  test('ldg-miss: tracer finishes at 726 cycles and the scenario reports 726', () => {
    // raw oracle
    assert.equal(instrCycles('load'), 726, 'instrCycles(load) must be 726');
    const tr = createTracer('load');
    let ev;
    do { ev = tr.advance(); } while (ev.type !== 'finish');
    assert.equal(ev.cycles, 726, 'tracer finish cycles must be 726');

    // scenario
    const c = mkCtx();
    const h = runScenario('ldg-miss', c.ctx);
    drive(h, 60);
    assert.ok(c.cycles.includes(726), `ldg-miss should report cycle 726 (got ${c.cycles.slice(-5)})`);
    h.stop();
    assert.equal(residue(c.flows), 0);
  });

  test('barrier: release at t=50, done at t=69; scenario reports both', () => {
    // raw oracle
    const eng = createBarrierEngine();
    eng.reset();
    eng.toggle();
    let releaseT = null, doneT = null;
    for (let i = 0; i < 400; i++) {
      const r = eng.tick();
      if (r.released && releaseT == null) releaseT = r.state.t;
      if (r.finished) { doneT = r.state.t; break; }
    }
    assert.equal(releaseT, 50, 'barrier release-t must be 50');
    assert.equal(doneT, 69, 'barrier done-t must be 69');

    // scenario — needs 105+ steps (50 run + 36 hold + 19 phase-2) to reach done
    const c = mkCtx();
    const h = runScenario('barrier', c.ctx);
    drive(h, 120);
    assert.ok(c.cycles.includes(50), `barrier should report cycle 50 (got ${c.cycles.slice(-8)})`);
    assert.ok(c.cycles.includes(69), `barrier should report cycle 69 (got ${c.cycles.slice(-8)})`);
    h.stop();
    assert.equal(residue(c.flows), 0);
  });

  test('divergence: peak issue slots burned = 2; scenario reports 2', () => {
    // raw oracle
    assert.equal(ISSUE_SLOTS_BURNED, 2, 'ISSUE_SLOTS_BURNED constant must be 2');
    const d = createDivergenceDemo();
    d.playStart();
    let peak = 0;
    let ph = d.playTick().view.ph;
    for (let i = 0; i < 50 && ph !== 'done'; i++) {
      peak = Math.max(peak, issueSlotsBurned(ph));
      ph = d.playTick().view.ph;
    }
    assert.equal(peak, 2, 'divergence demo peak issueSlotsBurned must be 2');

    // scenario
    const c = mkCtx();
    const h = runScenario('divergence', c.ctx);
    drive(h, 60);
    assert.ok(c.cycles.includes(2), `divergence should report cycle 2 (got ${c.cycles.slice(-5)})`);
    h.stop();
    assert.equal(residue(c.flows), 0);
  });

  test('coalesce: coalescingModel tx = [1,2,4,32]; scenario deltas subset of {1,2,4,32}', () => {
    // raw oracle
    const modes = ['consecutive', 'stride2', 'stride4', 'scattered'];
    const expectedTx = [1, 2, 4, 32];
    modes.forEach((m, i) => {
      assert.equal(coalescingModel(m).tx, expectedTx[i], `coalescingModel(${m}).tx must be ${expectedTx[i]}`);
    });

    // scenario — cycle deltas must all be in {1,2,4,32}
    const c = mkCtx();
    const h = runScenario('coalesce-32', c.ctx);
    drive(h, 60);
    h.stop();
    const deltas = new Set();
    for (let i = 1; i < c.cycles.length; i++) {
      const d = c.cycles[i] - c.cycles[i - 1];
      if (d > 0) deltas.add(d);
    }
    for (const d of deltas) {
      assert.ok(
        [1, 2, 4, 32].includes(d),
        `coalesce-32 cycle delta ${d} not in {1,2,4,32} (deltas=[${[...deltas].join(',')}])`,
      );
    }
    assert.ok(deltas.size > 0, 'coalesce-32 should have produced cycle deltas');
    assert.equal(residue(c.flows), 0);
  });

  test('tiling-traffic: computeTraffic 2M/200k; scenario reports both', () => {
    // raw oracle
    const tf = computeTraffic(100, 10, ERAS.h100);
    assert.equal(tf.loadsN, 2000000, 'computeTraffic loadsN must be 2,000,000');
    assert.equal(tf.loadsT, 200000, 'computeTraffic loadsT must be 200,000');

    // scenario
    const c = mkCtx();
    const h = runScenario('tiling-traffic', c.ctx);
    drive(h, 30);
    assert.ok(c.cycles.includes(2000000), `tiling should report 2000000 (got ${c.cycles.slice(-5)})`);
    assert.ok(c.cycles.includes(200000), `tiling should report 200000 (got ${c.cycles.slice(-5)})`);
    h.stop();
    assert.equal(residue(c.flows), 0);
  });
});

// ===========================================================================
// 3. LIFECYCLE — residue-free restart for every scenario
//    Run each scenario, stop, assert zero residue; then restart every scenario
//    on the SAME ctx and assert zero residue again.
// ===========================================================================
describe('lifecycle residue-free restart', () => {
  // One shared ctx (like the lab selftest) — buildMachine is expensive.
  const c = mkCtx();

  for (const id of SCENARIO_IDS) {
    test(`first run: ${id} leaves zero residue after stop`, () => {
      const h = runScenario(id, c.ctx);
      drive(h, 60);
      h.stop();
      assert.equal(residue(c.flows), 0, `${id} left residue after first stop`);
    });
  }

  for (const id of SCENARIO_IDS) {
    test(`restart: ${id} leaves zero residue after second stop`, () => {
      const h = runScenario(id, c.ctx);
      drive(h, 60);
      h.stop();
      assert.equal(residue(c.flows), 0, `${id} left residue after restart stop`);
    });
  }

  test('all 11 scenario ids are present', () => {
    assert.equal(SCENARIO_IDS.length, 11, `expected 11 scenarios, got ${SCENARIO_IDS.length}`);
  });
});
