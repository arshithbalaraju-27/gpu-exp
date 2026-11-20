// engine/tree/scenarios.js
//
// Scenario catalog + runner (frozen interface — docs/tree-experience-spec.md §11.4).
// OWNED by stream S3 (tree-flows).
//
//   import { SCENARIOS, runScenario } from 'engine/tree/scenarios.js';
//   const h = runScenario(id, { machine, flows, states, hud, director, cycleSink });
//   h.stop();   // also: play() pause() step() reset() setSpeed(v)
//   SCENARIOS.get(id) === { id, title, nodes: [roleIds], cycleSource: 'sim:<engine>' }
//
// Numbers ALWAYS come from engine/sim/** (deterministic engines) — never invented.
// Every scenario builds its traces ALONG real machine geometry (anchors from
// engine/machine/**): the PCIe bridge curve, the NoC crossbar band, L2 slices,
// HBM stacks, SM→xbar→L2 legs, and the exploded-SM x-ray bay. No free-floating
// curves. Traces use flow.js's five forms (lane-pulse / merge-split / issue-wave /
// queue-backpressure / scatter-ghost) — the glass-and-light idiom of §4.
//
// The runner self-drives on requestAnimationFrame (the frozen ctx carries no
// clock hook). In Node (tests) there is no rAF: drive it with h.step().

import * as THREE from 'three';

import { createTracer, introText, finishText } from '../sim/instruction-tracer.js';
import { makeState, doLaunch, step as schedStep, smUtil, LAT } from '../sim/scheduler-engine.js';
import { createBarrierEngine, tickIntervalMs, BARRIER_POS, NARRATION as BAR_NARRATION } from '../sim/barrier-engine.js';
import { createDivergenceDemo, issueSlotsBurned, narration as divergenceNarration } from '../sim/divergence-model.js';
import { coalescingModel } from '../sim/coalescing-model.js';
import { bankConflictModel } from '../sim/bank-conflict-model.js';
import { computeTraffic, ERAS } from '../sim/traffic-math.js';
import { GRID_DEFAULTS, totalThreads } from '../sim/grid-math.js';
import { CYCLES } from '../sim/memory-cost-model.js';

export const SCENARIOS = new Map([
  ['ldg-miss',          { id: 'ldg-miss',          title: 'One load\'s 506-cycle journey',                 nodes: ['sm', 'ld-st', 'l2-slice', 'hbm-stack', 'memory-controller'], cycleSource: 'sim:instruction-tracer+memory-cost-model' }],
  ['hbm-l2-bw',         { id: 'hbm-l2-bw',         title: 'HBM → L2 bandwidth',                             nodes: ['hbm-stack', 'l2-slice', 'crossbar-noc'],                      cycleSource: 'sim:memory-cost-model' }],
  ['host-launch',       { id: 'host-launch',       title: 'Host → GPU kernel launch',                       nodes: ['pcie-bridge', 'command-processor', 'sm'],                     cycleSource: 'sim:grid-math+scheduler-engine' }],
  ['coalesce-32',       { id: 'coalesce-32',       title: 'Coalescing: 32 requests → 1–32 transactions',    nodes: ['ld-st', 'l2-slice', 'hbm-stack'],                             cycleSource: 'sim:coalescing-model' }],
  ['warp-issue',        { id: 'warp-issue',        title: 'One instruction, 32 lanes, one clock',            nodes: ['warp-scheduler', 'warp'],                                     cycleSource: 'sim:scheduler-engine' }],
  ['stall-backpressure',{ id: 'stall-backpressure',title: 'The stall: queue grows backward, warp switches',  nodes: ['warp-scheduler', 'l2-slice', 'hbm-stack'],                     cycleSource: 'sim:scheduler-engine+memory-cost-model' }],
  ['bank-conflict',     { id: 'bank-conflict',     title: 'Shared memory: 32 banks, broadcast vs stride-2',  nodes: ['shared-mem-banks'],                                            cycleSource: 'sim:bank-conflict-model' }],
  ['barrier',           { id: 'barrier',           title: '__syncthreads(): the barrier sweep',             nodes: ['shared-mem-l1', 'sm'],                                         cycleSource: 'sim:barrier-engine' }],
  ['divergence',        { id: 'divergence',        title: 'Divergence: split, serialize, reconverge',       nodes: ['warp'],                                                        cycleSource: 'sim:divergence-model' }],
  ['tiling-traffic',    { id: 'tiling-traffic',    title: 'Tiling: 2,000,000 → 200,000 transactions',       nodes: ['hbm-stack', 'l2-slice', 'memory-controller'],                  cycleSource: 'sim:traffic-math' }],
  ['copy-engine',       { id: 'copy-engine',       title: 'Async copy: the PCIe trickle',                   nodes: ['copy-engine', 'pcie-bridge', 'hbm-stack'],                     cycleSource: 'sim:memory-cost-model' }],
]);

/* ------------------------------------------------------------------ *
 * Camera shots (the engine-demo vocabulary; arrays are world-space). *
 * ------------------------------------------------------------------ */
const SHOTS = {
  bay:     { position: [10, 54, -30],  target: [0, 18, -80],    fov: 46 },
  part:    { position: [16, 50, -50],  target: [-4, 19, -82],   fov: 46 },
  memory:  { position: [-14, 26, 56],  target: [-6, 1, 8],      fov: 42 },
  memTight:{ position: [-16, 26, 58],   target: [-24, 1, 11],    fov: 42 },
  bridge:  { position: [-90, 52, 96],  target: [-76, 1, 0],    fov: 48 },
  die:     { position: [34, 88, 100],  target: [0, 0, 0],       fov: 42 },
};

/* ================================================================== *
 * Runner — one live scenario instance.                                *
 *                                                                    *
 * Owns: the rAF clock, the tick cadence (scaled by speed), the set of *
 * trace/path ids it created (for clean teardown), and one-shot        *
 * disposers (x-ray restore, states.js props).                         *
 * ================================================================== */

class Runner {
  constructor(ctx, def, meta) {
    this.ctx = ctx;
    this.def = def;
    this.meta = meta;               // frozen catalog entry
    this.playing = false;
    this.speed = def.speed ?? 2;     // hud speed slider is 1..10
    this._raf = 0;
    this._last = 0;
    this._acc = 0;
    this._ticks = 0;
    this._traceIds = new Set();
    this._disposers = [];
    // per-scenario scratch lives directly on `this` (r._tracer, r._S, …)
  }

  /* -- resources (tracked for teardown) ---------------------------- */

  trace(p) {
    const t = this.ctx.flows.createTrace(p);
    this._traceIds.add(p.id);
    return t;
  }

  path(p) {
    const t = this.ctx.flows.createPath(p);
    this._traceIds.add(p.id);
    return t;
  }

  onDispose(fn) { this._disposers.push(fn); }

  xray(on) {
    const m = this.ctx.machine;
    if (!m || !m.setXray) return;
    const prev = m.xrayOn();
    m.setXray(on);
    this.onDispose(() => m.setXray(prev));
  }

  /* -- ctx helpers (all optional-chained so Node mocks just work) -- */

  A(id) {
    const m = this.ctx.machine;
    if (m && m.anchor) return m.anchor(id);
    return { isObject3D: true, getWorldPosition(o) { o.set(0, 0, 0); } };
  }

  W(id) {
    const m = this.ctx.machine;
    if (m && m.anchorWorld) {
      const v = new THREE.Vector3();
      m.anchorWorld(id, v);
      return [v.x, v.y, v.z];
    }
    return [0, 0, 0];
  }

  fly(shot) { this.ctx.director?.flyTo?.(shot); }

  cycle(n) {
    this.ctx.hud?.status?.set?.({ cycle: n });
    this.ctx.cycleSink?.(n);
  }

  say(html, sem) { this.ctx.hud?.narration?.say?.(html, sem); }

  /* -- clock ------------------------------------------------------- */

  play() {
    this.playing = true;
    this.ctx.flows?.setPaused?.(false);
    if (typeof requestAnimationFrame === 'function' && !this._raf) {
      this._last = 0;
      const loop = (now) => {
        if (!this.playing) { this._raf = 0; return; }
        this._raf = requestAnimationFrame(loop);
        const dt = this._last ? Math.min(0.05, (now - this._last) / 1000) : 1 / 60;
        this._last = now;
        this._advance(dt);
      };
      this._raf = requestAnimationFrame(loop);
    }
  }

  pause() {
    this.playing = false;
    if (this._raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this._raf);
    this._raf = 0;
    this.ctx.flows?.setPaused?.(true);
  }

  _advance(dt) {
    const raw = this.def.tickInterval;
    // function-valued cadences bake speed in themselves (barrier-engine);
    // fixed cadences scale with the speed slider.
    const iv = typeof raw === 'function' ? raw(this) : (raw ?? 0.12) / this.speed;
    this._acc += dt;
    let guard = 0;
    while (this._acc >= iv && guard++ < 240) {
      this._acc -= iv;
      this._ticks++;
      this.def.tick?.(this);
    }
    this.def.frame?.(this, dt);
  }

  /* -- handle contract (§11.4 + controls) -------------------------- */

  step() {
    this._ticks++;
    this.def.tick?.(this);
    this.def.frame?.(this, 0);
  }

  setSpeed(v) { this.speed = Math.max(0.1, Math.min(10, Number(v) || 1)); }

  reset() {
    const wasPlaying = this.playing;
    this.pause();
    this._teardown();
    this._acc = 0;
    this._ticks = 0;
    this.def.build(this);
    this.cycle(0);
    if (wasPlaying) this.play();
  }

  stop() {
    this.pause();
    this._teardown();
    this.def.dispose?.(this);
    this.ctx.hud?.status?.set?.({ cycle: 0 });
  }

  get pending() { return false; }

  _teardown() {
    const flows = this.ctx.flows;
    for (const id of this._traceIds) {
      try { flows?.remove?.(id); } catch { /* teardown must never throw */ }
    }
    this._traceIds.clear();
    while (this._disposers.length) {
      try { this._disposers.pop()(); } catch { /* teardown must never throw */ }
    }
  }
}

/* ================================================================== *
 * Scenario definitions. Each def:                                     *
 *   build(r)  — create sim state + traces + camera + opening copy     *
 *   tick(r)   — one sim tick: advance engine, drive traces, say copy  *
 *   frame(r,dt) — optional per-rAF visual update                      *
 *   dispose(r) — optional extra teardown beyond traces/disposers     *
 * ================================================================== */

const DEFS = {

  /* --- 1. ldg-miss — one load's 506-cycle journey ----------------- */
  'ldg-miss': {
    tickInterval: 1.6,
    speed: 2,
    build(r) {
      r.fly(SHOTS.die);
      r._tracer = createTracer('load');
      r._hold = 0;
      r._tr = {
        issue: r.trace({
          id: 'ldg-issue', name: 'issue', form: 'issue-wave', color: 'compute',
          from: r.A('xsm.sched0'), via: [r.W('xsm.fp32')], to: r.A('xsm.ldst'),
          laneCount: 32, latencyCycles: 1, capacity: 48,
        }),
        sml2: r.trace({
          id: 'ldg-sm-l2', name: 'SM → L2', form: 'lane-pulse', color: 'data', tube: 'glass',
          from: r.A('sm.3.2'), via: [r.W('xbar')], to: r.A('l2.3'),
          bandwidth: 64, latencyCycles: 30, laneCount: 4, capacity: 96,
        }),
        l2hbm: r.trace({
          id: 'ldg-l2-hbm', name: 'L2 → HBM', form: 'lane-pulse', color: 'data', tube: 'glass',
          from: r.A('l2.3'), to: r.A('hbm.3'),
          bandwidth: 558, latencyCycles: 400, laneCount: 6, capacity: 128,
        }),
        ret: r.trace({
          id: 'ldg-return', name: 'data returns', form: 'lane-pulse', color: 'data', tube: 'glass',
          from: r.A('hbm.3'), via: [r.W('l2.3')], to: r.A('sm.3.2'),
          bandwidth: 558, latencyCycles: 70, laneCount: 4, capacity: 96,
        }),
      };
      r.say(introText(r._tracer.state.def), 'data');
    },
    tick(r) {
      const tr = r._tracer;
      if (r._hold > 0) {
        r._hold--;
        if (r._hold === 0) {
          tr.reset();
          r.fly(SHOTS.die);
          r.say(introText(tr.state.def), 'data');
        }
        return;
      }
      const ev = tr.advance();
      r.cycle(ev.cycles);
      if (ev.type === 'finish') {
        r.say(finishText(ev.cycles), 'compute');
        r._hold = 3;
        return;
      }
      r.say(ev.narration, ev.redwarn ? 'stall' : 'data');
      const t = r._tr;
      if (ev.step === 2 || ev.step === 6) t.issue.burst(1);
      if (ev.step === 4) { t.sml2.burst(1); r.fly(SHOTS.memory); }
      if (ev.step === 5) t.l2hbm.burst(1);
      if (ev.step === 7) t.ret.burst(1);
    },
  },

  /* --- 2. hbm-l2-bw — 3.35 TB/s swarm ------------------------------ */
  'hbm-l2-bw': {
    tickInterval: 0.6,
    speed: 2,
    build(r) {
      r.fly(SHOTS.memory);
      const perStack = Math.round(ERAS.h100.bw / 6 / 1e9); // 558 GB/s per stack
      r._perStack = perStack;
      const routes = [
        ['hbm.0', [-30, 1.4, -4], 'l2.0'],
        ['hbm.1', [-27, 1.4, 6], 'l2.1'],
        ['hbm.2', [-27, 1.4, 12], 'l2.2'],
        ['hbm.3', [30, 1.4, -4], 'l2.3'],
        ['hbm.4', [27, 1.4, 6], 'l2.4'],
        ['hbm.5', [27, 1.4, 12], 'l2.5'],
      ];
      r._traces = routes.map((rt, i) => r.trace({
        id: 'hbm-l2-' + i, name: 'HBM ch' + i, form: 'lane-pulse', color: 'data', tube: 'glass',
        from: r.A(rt[0]), via: [rt[1]], to: r.A(rt[2]),
        bandwidth: perStack, latencyCycles: CYCLES.L2, laneCount: 6, capacity: 128,
      }));
      r.say('HBM swarm: ' + perStack + ' GB/s per stack × 6 — ' +
        (ERAS.h100.bw / 1e12).toFixed(2) + ' TB/s aggregate, ' +
        CYCLES.L2 + '-cycle L2 round trips. <em>(' + ERAS.h100.label + ')</em>', 'data');
    },
    tick(r) {
      // one tick = one full L2 round trip (CYCLES.L2) — model-derived clock
      r.cycle(r._ticks * CYCLES.L2);
      if (r._ticks % 12 === 0) {
        r.say('six stacks stream in parallel — L2 slices absorb the full ' +
          (ERAS.h100.bw / 1e12).toFixed(2) + ' TB/s swarm', 'data');
      }
    },
  },

  /* --- 3. host-launch — PCIe trickle + block scatter --------------- */
  'host-launch': {
    tickInterval: 0.5,
    speed: 2,
    build(r) {
      r.fly(SHOTS.bridge);
      r._S = makeState({ g: 8, wpb: 2 });           // 64 blocks, 8 resident
      doLaunch(r._S);
      r._G = { ...GRID_DEFAULTS };
      r._blk = 0;
      r._tr = {
        h2d: r.trace({
          id: 'host-h2d', name: 'PCIe trickle', form: 'lane-pulse', color: 'host', tube: 'glass',
          from: r.A('host.cpu'), via: [r.W('bridge.start'), r.W('bridge.mid'), r.W('bridge.end')], to: r.A('xbar'),
          bandwidth: 32, latencyCycles: 30000, laneCount: 2, capacity: 96,
        }),
        blocks: ['sm.0.0', 'sm.0.3', 'sm.4.0', 'sm.4.3'].map((id, i) => r.trace({
          id: 'host-blk' + i, name: 'block ' + i, form: 'lane-pulse', color: 'compute', tube: 'glass',
          from: r.A('die.center'), to: r.A(id),
          bandwidth: 8, laneCount: 1, capacity: 16, latencyCycles: 64,
        })),
      };
      // the initial resident placement scatters blocks onto the die right now
      for (const b of r._tr.blocks) b.burst(1);
      r.say('launching ' + r._S.blocks.length + ' blocks — ' + totalThreads(r._G) +
        ' threads of work. Commands trickle over PCIe (≈32–64 GB/s — a trickle next to HBM); ' +
        'the grid scatters across SMs in any order.', 'host');
    },
    tick(r) {
      let S = r._S;
      if (S.finished) {
        if (r._hold === undefined) r._hold = 2;
        if (--r._hold > 0) return;
        r._S = makeState({ g: 8, wpb: 2 });
        doLaunch(r._S);
        for (const b of r._tr.blocks) b.burst(1);
        r._hold = undefined;
        S = r._S;
      }
      const evs = schedStep(S);
      r.cycle(S.cycle);
      for (let i = 0; i < evs.length; i++) {
        const m = evs[i].m;
        if (m.indexOf('takes the slot') >= 0) {
          r._tr.blocks[r._blk % 4].burst(1);
          r._blk++;
        }
      }
      if (evs.length) r.say(evs[0].m);
    },
  },

  /* --- 4. coalesce-32 — 32 requests → 1–32 transactions ------------ */
  'coalesce-32': {
    tickInterval: 1.2,
    speed: 2,
    build(r) {
      r.fly(SHOTS.memory);
      r._modes = ['consecutive', 'stride2', 'stride4', 'scattered'];
      r._mi = -1; // forces mode change on first tick
      r._round = 0;
      r._txs = 0;
      r._trace = r.trace({
        id: 'coal-merge', name: 'coalescer', form: 'merge-split', color: 'data', tube: 'glass',
        from: r.A('sm.3.2'), via: [r.W('xbar')], to: r.A('l2.3'),
        latencyCycles: 30, laneCount: 4, spread: 10, splitAt: 0.72, capacity: 256,
      });
      r.say('a warp\'s 32 addresses leave the SM through the memory system — the coalescer merges them ' +
        'into as few transactions as it can, right at the L2 boundary', 'data');
    },
    tick(r) {
      r._round++;
      if (r._round % 6 === 1) {
        r._mi = (r._mi + 1) % r._modes.length;
        r._model = coalescingModel(r._modes[r._mi]);
        const m = r._model;
        r._trace.setMerge({ rays: 32, bars: m.tx, ghosts: m.tx - 1 });
        // burst once per transaction so the visible bar count literally IS the
        // transaction count (consecutive → 1 bar … scattered → 32 bars).
        r._trace.burst(m.tx);
        const pct = m.utilizationPct;
        const pctText = pct < 10 ? pct.toFixed(1) + '%' : Math.round(pct) + '%';
        r.say(m.narration + ' — ' + m.tx + ' transaction' + (m.tx > 1 ? 's' : '') +
          ', ' + m.fetchedBytes + ' B fetched for ' + m.wantedBytes + ' B wanted (' + pctText + ' efficiency)',
          m.tx === 1 ? 'compute' : 'special');
      }
      r._txs += r._model.tx;
      r.cycle(r._txs);
    },
    dispose() { /* trace teardown handled by runner */ },
  },

  /* --- 5. warp-issue — one instruction, 32 lanes, one clock --------- */
  'warp-issue': {
    tickInterval: 0.5,
    speed: 2,
    build(r) {
      r.fly(SHOTS.part);
      r.xray(true);
      r._S = makeState({ g: 4, wpb: 4 });           // 16 blocks × 4 warps
      doLaunch(r._S);
      r._hold = undefined;
      r._wave = r.trace({
        id: 'warp-issue-wave', name: 'issue wave', form: 'issue-wave', color: 'compute',
        from: r.A('xsm.sched0'), via: [r.W('xsm.fp32')], to: r.A('xsm.reg0'),
        laneCount: 32, latencyCycles: 1, capacity: 48,
      });
      r.say('the warp scheduler picks one warp — its instruction fires on all 32 lanes in a single clock', 'compute');
    },
    tick(r) {
      let S = r._S;
      if (S.finished) {
        if (r._hold === undefined) r._hold = 2;
        if (--r._hold > 0) return;
        r._S = makeState({ g: 4, wpb: 4 });
        doLaunch(r._S);
        r._hold = undefined;
        S = r._S;
      }
      const evs = schedStep(S);
      r.cycle(S.cycle);
      for (let i = 0; i < evs.length; i++) {
        if (evs[i].m.indexOf('issues') >= 0) { r._wave.burst(1); break; }
      }
      const util = smUtil(S.sms[0]);
      if (evs.length) r.say(evs[0].m + ' <em>· SM0 utilization ' + util.display + '</em>');
    },
  },

  /* --- 6. stall-backpressure — queue grows backward, warp switches -- */
  'stall-backpressure': {
    tickInterval: 0.4,
    speed: 2,
    build(r) {
      r.fly(SHOTS.memory);
      r._S = makeState({ g: 4, wpb: 4 });
      doLaunch(r._S);
      r._hold = undefined;
      r._tr = {
        q: r.trace({
          id: 'stall-queue', name: 'memory queue', form: 'queue-backpressure', color: 'data', tube: 'glass',
          from: r.A('sm.3.2'), via: [r.W('xbar')], to: r.A('l2.3'),
          bandwidth: 64, latencyCycles: 400, laneCount: 3, capacity: 128,
        }),
        dram: r.trace({
          id: 'stall-dram', name: 'L2 → HBM', form: 'lane-pulse', color: 'data', tube: 'glass',
          from: r.A('l2.3'), to: r.A('hbm.3'),
          bandwidth: 558, latencyCycles: 400, laneCount: 4, capacity: 96,
        }),
        switch: r.trace({
          id: 'stall-switch', name: 'warp switch', form: 'issue-wave', color: 'compute',
          from: r.A('xsm.sched0'), via: [r.W('xsm.fp32')], to: r.A('xsm.reg0'),
          laneCount: 32, latencyCycles: 1, capacity: 48,
        }),
      };
      r.say('a warp misses in L2 — it stalls for ' + LAT + ' cycles. Watch the queue grow ' +
        'backward while the scheduler switches warps at zero cost', 'stall');
    },
    tick(r) {
      let S = r._S;
      if (S.finished) {
        if (r._hold === undefined) r._hold = 2;
        if (--r._hold > 0) return;
        r._S = makeState({ g: 4, wpb: 4 });
        doLaunch(r._S);
        r._tr.q.setCongestion(0);
        r._hold = undefined;
        S = r._S;
      }
      const evs = schedStep(S);
      r.cycle(S.cycle);
      const t = r._tr;
      for (let i = 0; i < evs.length; i++) {
        const m = evs[i].m;
        if (m.indexOf('STALLED') >= 0) {
          t.q.setCongestion(0.85);
          t.dram.burst(1);
          r.say(m, 'stall');
        } else if (m.indexOf('load data arrived') >= 0) {
          t.q.setCongestion(0.1);
          r.say(m, 'data');
        } else if (m.indexOf('issues') >= 0) {
          t.switch.burst(1);                        // zero-overhead warp switch
          r.say(m, 'compute');
        }
      }
    },
  },

  /* --- 7. bank-conflict — broadcast vs stride-2 -------------------- */
  'bank-conflict': {
    tickInterval: 1.1,
    speed: 2,
    build(r) {
      r.fly(SHOTS.bay);
      r.xray(true);
      r._stride = 1;
      r._extra = 0;
      r._cyc = 0;
      r._access = 0;
      r._model = bankConflictModel(1);
      r._wave = r.trace({
        id: 'bank-wave', name: 'smem access', form: 'issue-wave', color: 'data',
        from: r.A('xsm.sched0'), via: [r.W('xsm.smem')], to: r.A('xsm.sched3'),
        laneCount: 32, latencyCycles: 2, capacity: 48,
      });
      r.say('shared memory: 32 banks wide — one word per bank per clock. Broadcast when all ' +
        'lanes hit the same bank; serialized when they don\'t', 'data');
    },
    tick(r) {
      if (r._extra > 0) {                            // serialized second service
        r._extra--;
        r._wave.burst(1);
        return;
      }
      r._access++;
      if (r._access % 6 === 1) {
        r._stride = r._access === 1 ? 1 : (r._stride === 1 ? 2 : 1);
        r._model = bankConflictModel(r._stride);
      }
      const m = r._model;
      r._wave.burst(1);
      if (m.cycles > 1) r._extra = m.cycles - 1;
      r._cyc += m.cycles;
      r.cycle(r._cyc);
      r.say(m.resultText, m.conflictFree ? 'compute' : 'stall');
    },
  },

  /* --- 8. barrier — __syncthreads() sweep, release t=69 ------------- */
  barrier: {
    tickInterval: (r) => tickIntervalMs(Math.max(1, Math.min(10, Math.round(r.speed)))) / 1000,
    speed: 7,
    build(r) {
      r.fly(SHOTS.bay);
      r.xray(true);
      r._eng = createBarrierEngine();
      r._eng.reset();                 // populate the 4 warps (engine boots with sim.w empty)
      r._snap = r._eng.snapshot();
      r._released = false;
      r._bars = [];
      r._barSt = [];
      r._barrier = null;
      r._smemWave = r.trace({
        id: 'barrier-smem', name: 'smem sweep', form: 'issue-wave', color: 'data',
        from: r.A('xsm.sched0'), via: [r.W('xsm.smem')], to: r.A('xsm.sched3'),
        laneCount: 32, latencyCycles: 2, capacity: 48,
      });
      const states = r.ctx.states;
      if (states && states.WarpBar && states.Barrier) {
        for (let i = 0; i < 4; i++) {
          const pw = r.W('xsm.partition' + i);
          const bar = new states.WarpBar(r.ctx.machine.scene, {
            position: [pw[0], pw[1] + 3.4, pw[2] - 0.7],
            laneWidth: 0.24,                    // 32 lanes must fit the 9-unit partition pitch
            reducedMotion: false, label: 'W' + i,
          });
          bar.group.rotation.x = -0.20;              // match the x-ray bay tilt
          bar.setState('ready');
          r._bars.push(bar);
          r._barSt.push('ready');
          r.onDispose(() => bar.dispose());
        }
        r._barrier = new states.Barrier(r.ctx.machine.scene, {
          position: [0, 27.5, -80], span: 34, sweep: [-84, -78], reducedMotion: false,
        });
        r._barrier.plane.rotation.x = -0.20;
        r._barrier.arm();
        r.onDispose(() => r._barrier.dispose());
      }
      r.say(BAR_NARRATION.ready, 'control');
    },
    tick(r) {
      if (r._releaseHold > 0) { r._releaseHold--; return; }
      // The barrier engine boots in phase 'idle'; toggle() starts the sweep.
      // Start on the first tick and again after every deterministic replay reset.
      if (r._snap && r._snap.phase === 'idle') {
        const t0 = r._eng.toggle();
        r._snap = r._eng.snapshot();
        if (t0 && t0.narration) r.say(t0.narration, 'control');
      }
      const snap0 = r._snap;
      if (snap0 && snap0.phase === 'done') {
        // hold the finished tableau for a few ticks, then deterministically replay
        r._doneHold = (r._doneHold || 0) + 1;
        if (r._doneHold === 1) {
          r.cycle(snap0.t);
          r.say(BAR_NARRATION.done, 'control');
        }
        if (r._doneHold >= 14) {
          r._eng.reset();
          r._snap = r._eng.snapshot();
          r._released = false;
          r._doneHold = 0;
          r._barSt = [];
          for (const b of r._bars) b.setState('ready');
          if (r._barrier) r._barrier.arm();
          r.say(BAR_NARRATION.ready, 'control');
        }
        return;
      }
      const eng = r._eng;
      const evs = eng.tick() || [];
      r._snap = eng.snapshot();
      r.cycle(r._snap.t);
      if (r._snap.phase === 'release' && !r._released) {
        r._released = true;
        r._releaseHold = 36;          // hold the release tableau (the photographed moment)
        if (r._barrier) r._barrier.release();
        r.say(BAR_NARRATION.released, 'compute');
        return;
      }
      if (evs.length) r.say(typeof evs[0] === 'string' ? evs[0] : (evs[0].m || ''));
      if (r._snap.phase === 'run') r._smemWave.burst(1);
    },
    frame(r, dt) {
      const snap = r._snap;
      if (!snap) return;
      for (let i = 0; i < r._bars.length; i++) {
        const bar = r._bars[i];
        const w = snap.warps[i];
        if (!w) continue;
        bar.group.position.z = -85.2 + (w.pos / 100) * 10;
        let want;
        if (snap.phase === 'done') want = 'done';
        else if (w.pos >= BARRIER_POS) want = 'stalled';
        else want = 'issuing';
        if (r._barSt[i] !== want) {
          r._barSt[i] = want;
          bar.setState(want);
        }
        bar.update(dt);
      }
      if (r._barrier) r._barrier.update(0.016);
    },
    dispose(r) {
      r._bars.length = 0;
      r._barrier = null;
      r._snap = null;
      r._doneSaid = false;
    },
  },

  /* --- 9. divergence — split, serialize, reconverge ---------------- */
  divergence: {
    tickInterval: 1.6,
    speed: 2,
    build(r) {
      r.fly(SHOTS.part);
      r.xray(true);
      r._demo = createDivergenceDemo();
      r._demo.playStart();
      r._hold = 0;
      r._bar = null;
      r._wave = r.trace({
        id: 'div-wave', name: 'issue', form: 'issue-wave', color: 'compute',
        from: r.A('xsm.sched0'), via: [r.W('xsm.fp32')], to: r.A('xsm.reg0'),
        laneCount: 32, latencyCycles: 1, capacity: 48,
      });
      const states = r.ctx.states;
      if (states && states.WarpBar) {
        const fw = r.W('xsm.front');
        const bar = new states.WarpBar(r.ctx.machine.scene, {
          position: [fw[0], fw[1] + 1.6, fw[2] - 0.4],
          reducedMotion: false, label: 'warp',
        });
        bar.group.rotation.x = -0.20;
        bar.setState('ready');
        r._bar = bar;
        r.onDispose(() => bar.dispose());
      }
      r.say(divergenceNarration(0), 'compute');
    },
    tick(r) {
      const d = r._demo;
      if (r._hold > 0) {
        r._hold--;
        if (r._hold === 0) {
          d.reset();
          d.playStart();
          if (r._bar) r._bar.fuse();
          r.say(divergenceNarration(0), 'compute');
        }
        return;
      }
      const res = d.playTick();
      const ph = res.view.ph;
      r.cycle(issueSlotsBurned(ph));
      r.say(divergenceNarration(ph), ph === 2 ? 'special' : 'compute');
      if (ph === 1 || ph === 2) r._wave.burst(1);   // serialized issue on the row
      if (r._bar) {
        if (ph === 1) { r._bar.split(); r._bar.executeSide('a'); }
        else if (ph === 2) r._bar.executeSide('b');
        else if (ph === 3) r._bar.fuse();
      }
      if (res.stopped) r._hold = 2;
    },
  },

  /* --- 10. tiling-traffic — 2,000,000 → 200,000 ------------------- */
  'tiling-traffic': {
    tickInterval: 0.5,
    speed: 2,
    build(r) {
      r.fly(SHOTS.memTight);
      r._c = computeTraffic(100, 10, ERAS.h100);     // N=100, T=10 (parity numbers)
      r._ph = 'naive';
      r._k = 0;
      r._ctr = 0;
      r._naive = r.trace({
        id: 'tiling-naive', name: 'naive', form: 'lane-pulse', color: 'stall', tube: 'glass',
        from: r.A('hbm.2'), via: [[-36.5, 1.4, 16], [-27, 1.4, 12]], to: r.A('l2.0'),
        bandwidth: 558, latencyCycles: 200, laneCount: 12, capacity: 256,
      });
      r._tiled = r.trace({
        id: 'tiling-tiled', name: 'tiled', form: 'lane-pulse', color: 'compute', tube: 'glass',
        from: r.A('hbm.2'), via: [[-36.5, 1.4, 16], [-27, 1.4, 12]], to: r.A('l2.0'),
        bandwidth: 558, latencyCycles: 200, laneCount: 2, capacity: 256,
      });
      r._tiled.setEnabled(false);
      r.say('naive matmul: ' + r._c.naiveText + ' transactions (' + r._c.perThreadText +
        ' per thread) — HBM reels. Tiling the same math needs ' + r._c.tiledText +
        ' (' + r._c.reductionText + ' fewer). <em>(' + r._c.cgmaText + ')</em>', 'stall');
    },
    tick(r) {
      const c = r._c;
      if (r._ph === 'naive') {
        r._ctr += c.loadsN / 10;
        r._k++;
        r._naive.burst(1);
        if (r._k >= 10) {
          r.cycle(Math.round(r._ctr));               // show the full 2,000,000
          r._ph = 'tiled';
          r._k = 0;
          r._ctr = 0;
          r._naive.setEnabled(false);
          r._tiled.setEnabled(true);
          r.say('same math, tiled: ' + c.tiledText + ' transactions — ' + c.reductionText +
            ' fewer. The tile lives in shared memory; DRAM sees a fraction of the traffic', 'compute');
          return;
        }
      } else {
        r._ctr += c.loadsT / 10;
        r._k++;
        r._tiled.burst(1);
        if (r._k >= 10) {
          r.cycle(Math.round(r._ctr));               // show the full 200,000
          r._ph = 'naive';
          r._k = 0;
          r._ctr = 0;
          r._tiled.setEnabled(false);
          r._naive.setEnabled(true);
          r.say('naive matmul: ' + c.naiveText + ' transactions — every thread re-reads the ' +
            'same rows and columns from DRAM', 'stall');
          return;
        }
      }
      r.cycle(Math.round(r._ctr));
    },
  },

  /* --- 11. copy-engine — async H2D trickle vs HBM ----------------- */
  'copy-engine': {
    tickInterval: 0.6,
    speed: 2,
    build(r) {
      r.fly(SHOTS.bridge);
      r._ctr = 0;
      r._tr = {
        pcie: r.trace({
          id: 'copy-pcie', name: 'copy engine → HBM', form: 'lane-pulse', color: 'host', tube: 'glass',
          from: r.A('host.cpu'), via: [r.W('bridge.start'), r.W('bridge.mid'), r.W('bridge.end')], to: r.A('hbm.3'),
          bandwidth: 32, latencyCycles: 30000, laneCount: 2, capacity: 96,
        }),
        hbm: r.trace({
          id: 'copy-hbm', name: 'HBM → SM', form: 'lane-pulse', color: 'data', tube: 'glass',
          from: r.A('hbm.3'), via: [r.W('l2.3')], to: r.A('sm.4.0'),
          bandwidth: 558, latencyCycles: CYCLES.L2, laneCount: 6, capacity: 128,
        }),
      };
      r.say('async copies stream over PCIe (≈32–64 GB/s) into HBM — while the SMs keep ' +
        'drinking at ' + (ERAS.h100.bw / 1e12).toFixed(2) + ' TB/s aggregate. ' +
        '<em>(' + ERAS.h100.label + ')</em>', 'host');
    },
    tick(r) {
      // one tick = 1/10 of a PCIe traversal (the trace's latencyCycles)
      r._ctr += 3000;
      r.cycle(Math.round(r._ctr));
      if (r._ticks % 10 === 0) {
        r._tr.hbm.burst(1);
        r.say('copy engine keeps the PCIe trickle alive — SMs never stall waiting for the host', 'host');
      }
    },
  },
};

/* ================================================================== *
 * runScenario — frozen §11.4 entry point.                             *
 * ctx = { machine, flows, states, hud, director, cycleSink? }         *
 * ================================================================== */

export function runScenario(id, ctx) {
  const meta = SCENARIOS.get(id);
  if (!meta) throw new Error(`unknown scenario: ${id}`);
  const def = DEFS[id];
  if (!def) throw new Error(`scenario ${id} not implemented yet (S3 pending)`);

  const c = ctx || {};
  c.hud?.status?.set?.({ chapter: meta.title });

  const r = new Runner(c, def, meta);
  def.build(r);
  r.play();
  return r;
}

export default SCENARIOS;
