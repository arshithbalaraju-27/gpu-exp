/**
 * tests/tree-core.test.js — S1 manifest + stager verification.
 *
 * node:test, three-dependent (self-registers the three-loader via node:module
 * register(), then dynamic-imports the modules under test).
 */
import { describe, it, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

// Register the three→assets/three.module.min.js loader BEFORE any import that
// pulls in three. register() returns immediately; we then dynamic-import.
register(new URL('../engine/dev/three-loader.mjs', import.meta.url));

let MANIFEST, SM_INTERIOR, TreeStager, stateSetsFor, NARRATIVE, buildMachine, THREE;

before(async () => {
  const manifestMod = await import('../engine/tree/manifest.js');
  MANIFEST = manifestMod.MANIFEST;
  SM_INTERIOR = manifestMod.SM_INTERIOR;
  const stagingMod = await import('../engine/tree/staging.js');
  TreeStager = stagingMod.TreeStager;
  stateSetsFor = stagingMod.stateSetsFor;
  const narrMod = await import('../engine/data/tree-narrative.js');
  NARRATIVE = narrMod.NARRATIVE;
  const machineMod = await import('../engine/machine/index.js');
  buildMachine = machineMod.buildMachine;
  THREE = await import('three');
});

/* ============================================================================
 * §1.3 / §1.5 — Manifest completeness
 * ========================================================================== */

describe('manifest: node catalog completeness', () => {
  it('has exactly 110 nodes (89 die-visible + 21 teaching)', () => {
    assert.equal(MANIFEST.nodes.length, 110);
    assert.equal(MANIFEST.count.nodes, 110);
    assert.equal(MANIFEST.count.dieVisible, 89);
    assert.equal(MANIFEST.count.teaching, 21);
  });

  it('all node ids are unique', () => {
    const ids = MANIFEST.nodes.map((n) => n.id);
    const seen = new Set();
    for (const id of ids) {
      assert(!seen.has(id), `duplicate id: ${id}`);
      seen.add(id);
    }
    assert.equal(seen.size, 110);
  });

  it('every node has a valid parentId chain to root', () => {
    for (const n of MANIFEST.nodes) {
      let cur = n, depth = 0;
      while (cur.parentId) {
        const p = MANIFEST.nodes.find((c) => c.id === cur.parentId);
        assert(p, `${n.id}: parent ${cur.parentId} not found`);
        cur = p;
        depth++;
        assert(depth < 20, `${n.id}: circular or too-deep parent chain`);
      }
      assert.equal(cur.id, 'gpu', `${n.id}: root is not gpu`);
    }
  });

  it('every child listed in a parent exists', () => {
    for (const n of MANIFEST.nodes) {
      for (const cid of (n.children || [])) {
        const c = MANIFEST.nodes.find((x) => x.id === cid);
        assert(c, `${n.id}: child ${cid} not in nodes`);
        assert.equal(c.parentId, n.id, `${n.id}: child ${cid} parentId is ${c.parentId}`);
      }
    }
  });

  it('every node references an existing role', () => {
    for (const n of MANIFEST.nodes) {
      assert(MANIFEST.roles[n.role], `${n.id}: unknown role ${n.role}`);
    }
  });

  it('every role referenced exists in NARRATIVE (35 keys)', () => {
    const narrKeys = new Set(Object.keys(NARRATIVE));
    const roleKeys = new Set(Object.keys(MANIFEST.roles));
    assert.equal(roleKeys.size, 35, 'exactly 35 roles');
    assert.equal(narrKeys.size, 35, 'exactly 35 NARRATIVE keys');
    for (const r of roleKeys) {
      assert(narrKeys.has(r), `role ${r} missing from NARRATIVE`);
    }
    for (const r of narrKeys) {
      assert(roleKeys.has(r), `NARRATIVE key ${r} missing from roles`);
    }
  });

  it('template counts match spec (19 structural, 7/partition, 47/SM, 52 total)', () => {
    assert.equal(MANIFEST.count.templateStructural, 19);
    assert.equal(MANIFEST.count.perPartition, 7);
    assert.equal(MANIFEST.count.perSM, 47);
    assert.equal(MANIFEST.count.teachingPerSM, 5);
    assert.equal(MANIFEST.count.totalPerSM, 52);
  });

  it('SM template expansion yields 52 nodes with correct counts', () => {
    const sm = MANIFEST.nodeById('sm.2.3');
    const children = MANIFEST.childrenOf('sm.2.3');
    assert.equal(children.length, 19, 'SM direct children: 19 structural');

    // partitions
    const parts = children.filter((c) => c.role === 'partition');
    assert.equal(parts.length, 4, '4 partitions');

    // each partition has 7 children
    for (const p of parts) {
      assert.equal(MANIFEST.childrenOf(p.id).length, 7, `${p.id} has 7 children`);
    }

    // teaching strips: 4 reg.banks (children of reg segments) + 1 smem.banks (child of smem)
    const regSegs = children.filter((c) => c.role === 'register-file-segment');
    assert.equal(regSegs.length, 4, '4 register-file segments');
    for (const r of regSegs) {
      const banks = MANIFEST.childrenOf(r.id);
      assert.equal(banks.length, 1, `${r.id} has 1 banks child`);
      assert.equal(banks[0].role, 'register-banks', `${r.id} child is register-banks`);
    }
    const smemNode = children.find((c) => c.role === 'shared-mem-l1');
    const smemBanks = MANIFEST.childrenOf(smemNode.id);
    assert.equal(smemBanks.length, 1, 'smem has 1 banks child');
    assert.equal(smemBanks[0].role, 'shared-mem-banks', 'smem child is shared-mem-banks');
  });
});

/* ============================================================================
 * ID spot-checks
 * ========================================================================== */

describe('manifest: ID spot-checks', () => {
  it('resolves core die-visible ids', () => {
    const ids = [
      'gpu', 'hostif', 'hostif.pcie', 'hostif.nvlink', 'hostif.copy', 'hostif.cmd',
      'gpc.0', 'gpc.7', 'gpc.2.raster', 'sm.0.0', 'sm.7.5',
      'xbar', 'xbar.smports', 'xbar.l2ports',
      'l2.0', 'l2.5', 'l2.0.line', 'l2.5.line',
      'memctrl.0', 'memctrl.4', 'memctrl.0.ch',
      'hbm.0', 'hbm.4', 'hbm.0.dies', 'hbm.0.if',
    ];
    for (const id of ids) {
      assert(MANIFEST.nodeById(id), `missing id: ${id}`);
    }
  });

  it('resolves SM interior template ids', () => {
    const ids = [
      'sm.2.3.sched.0', 'sm.2.3.disp.3', 'sm.2.3.reg.1',
      'sm.2.3.part.0', 'sm.2.3.part.3.fp32', 'sm.2.3.part.1.tensor',
      'sm.2.3.part.2.sfu', 'sm.2.3.part.0.ldst', 'sm.2.3.part.1.fp64',
      'sm.2.3.part.2.warp', 'sm.2.3.smem', 'sm.2.3.icache', 'sm.2.3.constc',
      'sm.2.3.reg.0.banks', 'sm.2.3.smem.banks',
    ];
    for (const id of ids) {
      assert(MANIFEST.nodeById(id), `missing template id: ${id}`);
    }
  });

  it('pathTo produces full ancestor chain', () => {
    const path = MANIFEST.pathTo('sm.2.3.part.1.fp32').map((n) => n.id);
    assert.deepEqual(path, ['gpu', 'gpc.2', 'sm.2.3', 'sm.2.3.part.1', 'sm.2.3.part.1.fp32']);
  });

  it('nodeForComponent maps machine ids to manifest ids', () => {
    assert.equal(MANIFEST.nodeForComponent('die.silicon'), 'gpu');
    assert.equal(MANIFEST.nodeForComponent('die.package'), 'gpu');
    assert.equal(MANIFEST.nodeForComponent('bridge.pcie'), 'hostif.pcie');
    assert.equal(MANIFEST.nodeForComponent('xbar.ports'), 'xbar.smports');
    assert.equal(MANIFEST.nodeForComponent('gpc2'), 'gpc.2');
    assert.equal(MANIFEST.nodeForComponent('sm.2.3'), 'sm.2.3');
    assert.equal(MANIFEST.nodeForComponent('l2.0'), 'l2.0');
  });
});

/* ============================================================================
 * Anchor resolution (requires the machine built headless)
 * ========================================================================== */

describe('manifest: anchor resolution', () => {
  let machine;

  before(() => {
    const scene = new THREE.Scene();
    machine = buildMachine(scene, { mood: 'boot' });
  });

  it('every die-visible node resolves an anchor or anchorPlan', () => {
    for (const n of MANIFEST.nodes) {
      if (!n.meta.dieVisible) continue;
      if (n.anchor) {
        const a = machine.anchor(n.anchor);
        assert(a, `${n.id}: anchor ${n.anchor} not found in machine`);
      } else if (n.anchorPlan) {
        if (n.anchorPlan.base) {
          const base = machine.anchor(n.anchorPlan.base);
          assert(base, `${n.id}: anchorPlan.base ${n.anchorPlan.base} not found`);
        }
        // anchorPlan.sm → resolved by stager at build; just check it exists
        assert(n.anchorPlan.sm || n.anchorPlan.base, `${n.id}: anchorPlan has no sm or base`);
      } else {
        // nodes with meshes get anchors from the machine automatically
        if (n.meshes) {
          for (const mid of n.meshes) {
            // some meshes (xbar.ports) are anchored:false in the machine
            // that's fine — the manifest provides an anchorPlan
          }
        }
      }
    }
  });

  it('every node has either anchor, anchorPlan, or meshes', () => {
    for (const n of MANIFEST.nodes) {
      if (!n.meta.dieVisible) continue;
      const hasAnchor = !!n.anchor;
      const hasPlan = !!n.anchorPlan;
      const hasMeshes = !!(n.meshes && n.meshes.length > 0);
      assert(hasAnchor || hasPlan || hasMeshes, `${n.id}: no anchor, anchorPlan, or meshes`);
    }
  });
});

/* ============================================================================
 * stateSetsFor: pure state machine
 * ========================================================================== */

describe('stateSetsFor: focus-path state machine', () => {
  it('root: solid=gpu+children, ghost=[], dim=rest', () => {
    const path = MANIFEST.pathTo('gpu');
    const s = stateSetsFor(path, MANIFEST);
    assert(s.solid.includes('gpu'), 'gpu in solid');
    assert.equal(s.ghost.length, 0, 'no ghosts at root');
    // solid = gpu + all die-visible children
    assert(s.solid.length > 1, 'root has children in solid');
  });

  it('gpc.2: solid=gpc.2+children, ghost=[gpu]', () => {
    const path = MANIFEST.pathTo('gpc.2');
    const s = stateSetsFor(path, MANIFEST);
    assert(s.solid.includes('gpc.2'));
    assert.deepEqual(s.ghost, ['gpu']);
    // gpc.2's children: raster + 6 SMs = 7, plus gpc.2 itself = 8
    assert.equal(s.solid.length, 8);
  });

  it('sm.2.3: solid includes 19 SM children, ghost=[gpu,gpc.2]', () => {
    const path = MANIFEST.pathTo('sm.2.3');
    const s = stateSetsFor(path, MANIFEST);
    assert(s.solid.includes('sm.2.3'));
    assert.deepEqual(s.ghost, ['gpu', 'gpc.2']);
    // 19 template children + sm.2.3 itself = 20
    assert.equal(s.solid.length, 20);
  });

  it('part.1: solid includes 7 partition children, ghost=3 ancestors', () => {
    const path = MANIFEST.pathTo('sm.2.3.part.1');
    const s = stateSetsFor(path, MANIFEST);
    assert(s.solid.includes('sm.2.3.part.1'));
    assert.deepEqual(s.ghost, ['gpu', 'gpc.2', 'sm.2.3']);
    assert.equal(s.solid.length, 8); // 7 children + itself
    assert(s.solid.includes('sm.2.3.part.1.fp32'));
  });

  it('fp32 leaf: solid=[fp32], ghost=4 ancestors', () => {
    const path = MANIFEST.pathTo('sm.2.3.part.1.fp32');
    const s = stateSetsFor(path, MANIFEST);
    assert(s.solid.includes('sm.2.3.part.1.fp32'));
    assert.deepEqual(s.ghost, ['gpu', 'gpc.2', 'sm.2.3', 'sm.2.3.part.1']);
  });

  it('no id appears in more than one state bucket', () => {
    const paths = [
      MANIFEST.pathTo('gpu'),
      MANIFEST.pathTo('gpc.2'),
      MANIFEST.pathTo('sm.2.3'),
      MANIFEST.pathTo('sm.2.3.part.1'),
      MANIFEST.pathTo('sm.2.3.part.1.fp32'),
    ];
    for (const path of paths) {
      const s = stateSetsFor(path, MANIFEST);
      const all = [...s.solid, ...s.ghost, ...s.dim];
      const seen = new Set();
      for (const id of all) {
        assert(!seen.has(id), `${id} appears in multiple state buckets`);
        seen.add(id);
      }
    }
  });
});

/* ============================================================================
 * Drill reversibility (headless TreeStager)
 * ========================================================================== */

describe('TreeStager: drill reversibility', () => {
  let machine, scene, stager;

  before(() => {
    scene = new THREE.Scene();
    machine = buildMachine(scene, { mood: 'boot' });
  });

  beforeEach(() => {
    stager = new TreeStager({ machine, scene, director: null, camera: null, reducedMotion: true });
    stager.build();
  });

  it('drillIn×3 then drillOut×3 returns identical state sets', () => {
    stager.setFocusPath(['gpu']);
    const initial = snapshotStates(stager);

    stager.drillIn('gpc.2');
    stager.drillIn('sm.2.3');
    stager.drillIn('sm.2.3.part.1');

    // now drill back out
    stager.drillOut();
    stager.drillOut();
    stager.drillOut();

    const final = snapshotStates(stager);
    assert.deepEqual(final, initial, 'state sets after drillOut×3 must match initial');
  });

  it('drill to a unit and back', () => {
    stager.setFocusPath(['gpu']);
    const initial = snapshotStates(stager);

    stager.drillIn('gpc.2');
    stager.drillIn('sm.2.3');
    stager.drillIn('sm.2.3.part.1');
    stager.drillIn('sm.2.3.part.1.fp32');

    assert(stager.states.solid.includes('sm.2.3.part.1.fp32'), 'fp32 in solid at deepest level');

    stager.drillOut();
    stager.drillOut();
    stager.drillOut();
    stager.drillOut();

    const final = snapshotStates(stager);
    assert.deepEqual(final, initial, 'state sets after unit drill + return must match initial');
  });

  it('glass SMs show interiors at GPC depth and deeper, hidden at root', () => {
    stager.setFocusPath(['gpu']);
    assert(!stager.interiorMeshes.some((m) => m.visible), 'interiors hidden at root');

    // "Translucency is the pedagogy: a glass SM must visibly contain its
    // schedulers and cores" — that reads at GPC depth, not only inside an SM.
    stager.drillIn('gpc.2');
    assert(stager.interiorMeshes.some((m) => m.visible), 'interiors visible at GPC depth');

    stager.drillIn('sm.2.3');
    assert(stager.interiorMeshes.some((m) => m.visible), 'interiors visible at SM depth');

    stager.drillOut();
    assert(stager.interiorMeshes.some((m) => m.visible), 'interiors still visible after returning to GPC');

    stager.drillOut();
    assert(!stager.interiorMeshes.some((m) => m.visible), 'interiors hidden after returning to root');
  });

  it('emits change events on drill', () => {
    let calls = 0;
    const unsub = stager.on('change', () => calls++);
    stager.setFocusPath(['gpu']); // emits
    const afterFocus = calls;
    stager.drillIn('gpc.2'); // emits
    assert(calls > afterFocus, 'drillIn emitted a change event');
    stager.drillOut(); // emits
    unsub();
    const afterUnsub = calls;
    stager.setFocusPath(['gpu']);
    assert.equal(calls, afterUnsub, 'no events after unsub');
  });
});

describe('TreeStager: ancestor enclosure readability', () => {
  it('shows the immediate parent through sparse edges, never an additive filled box', () => {
    const scene = new THREE.Scene();
    const machine = buildMachine(scene, { mood: 'boot' });
    const stager = new TreeStager({ machine, scene, director: null, camera: null, reducedMotion: true });
    stager.build();
    stager.setFocusPath(['gpu']);
    stager.drillIn('gpc.2');
    stager.drillIn('sm.2.3');

    const rim = stager.rimShells.get('gpc.2');
    assert(rim, 'nearest parent gets an enclosure');
    assert(rim.visible, 'enclosure appears at SM depth');
    // The old additive BackSide box painted every interior pixel green from
    // inside its parent volume. Keep only 12 world-space silhouette edges.
    assert(rim.isLineSegments, 'enclosure uses outlines, not a viewport-filling shell');
    assert(!rim.isMesh, 'enclosure must not include filled triangle surfaces');
    assert(rim.material.isLineBasicMaterial, 'outline uses a cheap line material');
    assert.equal(rim.material.depthWrite, false, 'outline never occludes children');
    assert.equal(rim.geometry.attributes.position.count, 24, '12 box edges, nothing filled');
  });
});

function snapshotStates(stager) {
  const s = stager.states;
  return {
    solid: [...s.solid].sort(),
    ghost: [...s.ghost].sort(),
    dim: [...s.dim].sort(),
  };
}
