/* ============================================================
   barrier-engine.js — __syncthreads() barrier simulator
   ------------------------------------------------------------
   VERBATIM port of the barrier simulator in execution.html
   (original lines 909–1017: BAR, BAR_PRE/BAR_POST, barInit,
   barTick, barToggle; visuals from barRender + the .brow CSS).

   Unchanged on purpose:
   - one block, four warps W0–W3 racing to a block-wide barrier
   - the barrier sits at 55% of the track (both the release
     threshold and the drawn .bline position)
   - phase-1 speeds BAR_PRE = [4.2, 3.2, 2.2, 1.5] %/tick with
     sinusoidal jitter 0.75 + 0.25·sin(t/6 + i·1.7)
   - phase-2 speeds BAR_POST = [5.5, 4.5, 3.5, 2.8] %/tick with
     jitter 0.8 + 0.2·sin(t/6 + i)
   - early arrivals are HELD (st='wait', dimmed rows on the page);
     4/4 arrival releases all warps together (st='go', green .hot
     lines); phase 2 runs to pos=100 (st='done')
   - the tick counter increments BEFORE the movement, so the
     first tick computes with t=1
   - every narration string, verbatim (including the curly ’ in
     "every warp’s")
   - the speed slider (1–10, default 7) only sets the play cadence:
     interval = 1050 − 100·speed ms — it never touches the math

   Determinism: the "randomness" is a pure sine of the integer
   tick counter — no Math.random anywhere — so a given tick
   sequence always reproduces the same positions, arrivals and
   narrations. A 2D page drives it with tick(); a 3D scene can
   either call tick() per animation step or integrate the exported
   pure speed functions itself.
   ============================================================ */

export const N_WARPS = 4;
export const BARRIER_POS = 55;   // pos >= 55 → warp waits (and the drawn barrier line sits at left: 55%)
export const DONE_POS = 100;    // pos >= 100 → warp done
export const BAR_PRE = [4.2, 3.2, 2.2, 1.5];   // phase-1 speeds (%/tick before jitter)
export const BAR_POST = [5.5, 4.5, 3.5, 2.8];  // phase-2 speeds
export const SPEED_MIN = 1;
export const SPEED_MAX = 10;
export const DEFAULT_SPEED = 7;

/* the page's setInterval cadence for a given slider value */
export function tickIntervalMs(speed) {
  return 1050 - speed * 100;
}

/* pure per-tick movement (verbatim jitter formulas). t is the
   page's tick counter, which starts at 1 on the first tick. */
export function phase1Speed(i, t) {
  return BAR_PRE[i] * (0.75 + 0.25 * Math.sin(t / 6 + i * 1.7));
}
export function phase2Speed(i, t) {
  return BAR_POST[i] * (0.8 + 0.2 * Math.sin(t / 6 + i));
}

/* ---------- narrations (verbatim page strings) ---------- */

export const NARRATION = {
  ready: '<b>Ready.</b> Press Start — four warps of ONE block race toward <code>__syncthreads()</code>. ' +
    'They arrive at different times; the barrier makes them leave together.',
  phase1: '<b>Phase 1.</b> Each warp loads its slice of the tile into shared memory — warps hit memory ' +
    'differently, so they arrive at the barrier at different times.',
  firstArrival: function (warp) {
    return '<b>W' + warp + ' arrived first — and is HELD.</b> A barrier is a rendezvous: it cannot pass ' +
      'until every warp of the block arrives. Early warps simply wait (dimmed).';
  },
  arrives: function (warp, waiting) {
    return '<b>W' + warp + ' arrives — ' + waiting + '/4 warps now at the barrier.</b> The early birds stay held; ' +
      'the barrier has not released.';
  },
  released: '<b>Barrier released!</b> All 4 warps arrived, so they all leave together — every warp’s ' +
    'shared-memory writes are now visible to the whole block. Phase 2 begins.',
  done: '<b>Done — and notice what never happened:</b> no OTHER block was involved. ' +
    '<code>__syncthreads()</code> is block-scope ONLY. The hardware never synchronizes across blocks; ' +
    'grid-wide ordering comes from kernel boundaries (or cooperative launches).',
  paused: '<b>Paused.</b> Press Start to resume.'
};

/* createBarrierEngine(): the BAR state machine minus the DOM.
   - reset()          → barInit state + the Ready narration
   - start()          → barToggle's start branch (idle → run, Phase-1
                        narration; from 'done' the page resets first)
   - tick()           → one barTick; returns the full state plus the
                        narration events emitted this tick, in order
   - toggle()/pause() → the play/pause button semantics
   The `playing` flag mirrors the page's timer. */
export function createBarrierEngine() {
  var sim = { w: [], t: 0, phase: 'idle', sawWait: false, playing: false };

  function snapshot() {
    return {
      t: sim.t,
      phase: sim.phase,
      playing: sim.playing,
      sawWait: sim.sawWait,
      warps: sim.w.map(function (w) { return { pos: w.pos, st: w.st }; })
    };
  }

  function reset() {
    sim.w = [];
    for (var i = 0; i < N_WARPS; i++) sim.w.push({ pos: 0, st: 'run' });
    sim.t = 0;
    sim.phase = 'idle';
    sim.sawWait = false;
    sim.playing = false;
    return { state: snapshot(), narration: NARRATION.ready };
  }

  /* barTick() — one tick of the original loop */
  function tick() {
    var events = [];
    var narrate = function (html) { events.push(html); };
    var arrived = -1, nw = 0, nd = 0, i, w;

    sim.t++;
    if (sim.phase === 'run') {
      arrived = -1;
      for (i = 0; i < N_WARPS; i++) {
        w = sim.w[i];
        if (w.st === 'run') {
          w.pos += phase1Speed(i, sim.t);
          if (w.pos >= BARRIER_POS) { w.pos = BARRIER_POS; w.st = 'wait'; arrived = i; }
        }
      }
      nw = 0;
      for (i = 0; i < N_WARPS; i++) if (sim.w[i].st === 'wait') nw++;
      if (arrived >= 0 && !sim.sawWait) {
        sim.sawWait = true;
        narrate(NARRATION.firstArrival(arrived));   // + the code line goes .hot on the page
      } else if (arrived >= 0) {
        narrate(NARRATION.arrives(arrived, nw));
      }
      if (nw === N_WARPS) {
        sim.phase = 'release';
        for (i = 0; i < N_WARPS; i++) sim.w[i].st = 'go';
        narrate(NARRATION.released);
      }
    } else if (sim.phase === 'release') {
      for (i = 0; i < N_WARPS; i++) {
        w = sim.w[i];
        if (w.st === 'go') {
          w.pos += phase2Speed(i, sim.t);
          if (w.pos >= DONE_POS) { w.pos = DONE_POS; w.st = 'done'; }
        }
      }
      nd = 0;
      for (i = 0; i < N_WARPS; i++) if (sim.w[i].st === 'done') nd++;
      if (nd === N_WARPS) {
        sim.phase = 'done';
        sim.playing = false;
        narrate(NARRATION.done);
      }
    }
    /* phase 'idle'/'done': the page still ticks t and re-renders,
       but nothing moves — reproduced by falling through */

    return {
      state: snapshot(),
      arrived: arrived,           // page's `arrived`: LAST warp index that hit 55 this tick
      waiting: nw,                // warps held at the barrier after this tick
      finishedWarps: nd,         // warps at pos=100 after this tick
      released: events.indexOf(NARRATION.released) >= 0,
      finished: sim.phase === 'done',
      events: events,             // narrations in emission order — the last one is on screen
      narration: events.length ? events[events.length - 1] : null
    };
  }

  /* barToggle() — the Start/Pause button. Returns the button
     state + the narration the page shows (null = keep the old one). */
  function toggle() {
    if (sim.playing) {
      sim.playing = false;
      return { playing: false, button: '\u25B6 Start', narration: NARRATION.paused };
    }
    if (sim.phase === 'done') reset();
    if (sim.phase === 'idle') {
      sim.phase = 'run';
      sim.playing = true;
      return { playing: true, button: '\u23F8 Pause', narration: NARRATION.phase1 };
    }
    sim.playing = true; // resume after pause — the page changes no text
    return { playing: true, button: '\u23F8 Pause', narration: null };
  }

  return { state: sim, snapshot: snapshot, reset: reset, tick: tick, toggle: toggle };
}
