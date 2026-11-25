/* ============================================================
   instruction-tracer.js — SM instruction-lifecycle tracer
   ------------------------------------------------------------
   VERBATIM port of the datapath simulator in hardware.html
   (original lines 998–1151: INSTR data, SIM state machine,
   runStep/simFinish/simAdvance/simPlay/simPause/simReset,
   simSetInstr).

   One correction over the original page table: the L2 hop is ~250
   cycles, not ~30 (L1 ≈ 30, L2 ≈ 200–300, DRAM ≈ 400–600). The
   step narration and the load total (726) follow that correction.

   Unchanged on purpose:
   - the three instructions and their step tables:
       FFMA R2, R0, R1  (green)  5 steps, cycles 0+1+1+4+1   = 7
       SIN.F R4, R3     (amber)  5 steps, cycles 0+1+1+8+1   = 11
       LDG.E R0, [R1]   (cyan)   7 steps, cycles 0+1+1+250+400+4+70 = 726
   - every step's narration text, act (lit units), go (pulse
     travel path), warp, cyc and the danger flag on the DRAM hop
   - the narration formats: '<b>Step X/N</b> — …',
     '<b>Done — ≈N cycles.</b> …', intro
     '<b>label</b> — press ▶ Play, or Step through one stage
     at a time.', cycle badge 'cycle N'
   - the warp tick cursor id = warp % 24

   The page's SVG pulse animation becomes an instantaneous model
   step (busy stays false); the 1500 ms play cadence is the
   caller's concern, exactly like the page's setInterval.
   ============================================================ */

/* unit ids used by act/go (the page's NODE keys) */
export const UNITS = ['pool', 'wsc', 'disp', 'fp32', 'sfu', 'ldst', 'l2', 'dram', 'regfile'];

/* the pool renders 24 warp ticks; the cursor is warp % 24 */
export const WARP_TICKS = 24;

/* the instruction table — verbatim from hardware.html lines 998–1031 */
export const INSTR = {
  fma: {
    label: 'FFMA R2, R0, R1', color: 'green',
    steps: [
      { n: 'Warp 7\u2019s program counter points at <code>FFMA R2, R0, R1</code>. The instruction sits in the wings, waiting for an issue slot.', act: ['pool'], go: ['pool'], warp: 7, cyc: 0 },
      { n: 'The <b>warp scheduler</b> checks its scoreboard: R0 and R1 are ready \u2014 no dependency stall. It picks warp 7 to issue <i>this</i> clock. No reorder buffer, no speculation: just a pick among ready warps.', act: ['wsc'], go: ['pool', 'wsc'], warp: 7, cyc: 1 },
      { n: 'The <b>dispatch unit</b> decodes the FFMA and steers it into the FP32 pipe \u2014 one instruction broadcast to 32 lanes. Neither scheduler nor dispatch ever touches the data.', act: ['disp', 'fp32'], go: ['wsc', 'disp', 'fp32'], warp: 7, cyc: 1 },
      { n: 'All <b>32 lanes fire in lockstep</b>: each lane computes a\u00D7b+c once. The result is readable ~4 clocks later (pipeline). Meanwhile the scheduler is already issuing a <i>different</i> warp.', act: ['fp32'], go: [], warp: 7, cyc: 4 },
      { n: '<b>Writeback:</b> lane t stores R2[t] in its private register slice. Warp 7 re-enters the ready pool \u2014 having consumed exactly one issue slot and zero \u201Cthinking\u201D cycles.', act: ['regfile'], go: ['fp32', 'regfile'], warp: 7, cyc: 1 }
    ]
  },
  sin: {
    label: 'SIN.F R4, R3', color: 'amber',
    steps: [
      { n: 'Warp 7 wants <code>SIN.F R4, R3</code> \u2014 one sine per lane, 32 of them.', act: ['pool'], go: ['pool'], warp: 7, cyc: 0 },
      { n: 'Scheduler: R3 is ready, warp 7 issues.', act: ['wsc'], go: ['pool', 'wsc'], warp: 7, cyc: 1 },
      { n: 'Dispatch routes the sine to the <b>SFU</b> \u2014 not to the FP32 lanes. Transcendentals live on dedicated approximation hardware.', act: ['disp', 'sfu'], go: ['wsc', 'disp', 'sfu'], warp: 7, cyc: 1 },
      { n: 'But there are only <b>4 SFU lanes per partition</b> \u2014 the 32-lane warp needs 8 passes. Transcendentals run at <b>1/8 the FMA rate</b>: a sin() in the inner loop is a silent tax.', act: ['sfu'], go: [], warp: 7, cyc: 8 },
      { n: 'The approximate results (a few ULPs off) land in the register file. That\u2019s the deal the fast intrinsics (<code>__sinf</code>) offer \u2014 check whether your math survives it.', act: ['regfile'], go: ['sfu', 'regfile'], warp: 7, cyc: 1 }
    ]
  },
  load: {
    label: 'LDG.E R0, [R1]', color: 'cyan',
    steps: [
      { n: 'Warp 3 wants <code>LDG.E R0, [R1]</code> \u2014 load one float per lane from global memory.', act: ['pool'], go: ['pool'], warp: 3, cyc: 0 },
      { n: 'Scheduler: the address registers are ready \u2192 warp 3 issues.', act: ['wsc'], go: ['pool', 'wsc'], warp: 3, cyc: 1 },
      { n: 'The <b>LD/ST unit</b> computes 32 effective addresses and <b>coalesces</b> them: 32 consecutive floats collapse into a few 32-byte transactions. Strided access would stay 32 separate trips.', act: ['disp', 'ldst'], go: ['wsc', 'disp', 'ldst'], warp: 3, cyc: 1 },
      { n: 'L1/shared: <b>miss</b>. The request crosses the interconnect to an <b>L2 slice</b> (~250 cycles).', act: ['l2'], go: ['ldst', 'l2'], warp: 3, cyc: 250 },
      { n: 'L2: <b>miss too</b>. On to <b>DRAM</b>: a ~500-cycle round trip. Warp 3 is now stalled \u2014 its next instruction needs R0.', act: ['dram'], go: ['l2', 'dram'], warp: 3, cyc: 400, danger: true },
      { n: 'Does the GPU stall? <b>No.</b> The scheduler parks warp 3 and the <i>same cycle</i> issues <b>warp 12</b> \u2014 a different resident warp. This is latency hiding: registers are already per-warp, so switching is free. The FP32 lanes never go quiet.', act: ['pool', 'wsc', 'fp32'], go: ['pool', 'wsc', 'fp32'], warp: 12, cyc: 4 },
      { n: 'Data returns: DRAM \u2192 L2 \u2192 LD/ST \u2192 <b>register file</b>. Warp 3 becomes ready again and re-enters the pool. It burned 1 issue slot and waited for free \u2014 which is exactly why GPUs want thousands of threads.', act: ['regfile'], go: ['dram', 'l2', 'ldst', 'regfile'], warp: 3, cyc: 70 }
    ]
  }
};

/* total cycles per instruction (sum of step cyc values) */
export function instrCycles(k) {
  return INSTR[k].steps.reduce(function (n, s) { return n + s.cyc; }, 0);
}

/* the page's simNarrIntro() */
export function introText(def) {
  return '<b>' + def.label + '</b> \u2014 press \u25B6 Play, or Step through one stage at a time.';
}

/* the page's simFinish() narration */
export function finishText(cycles) {
  return '<b>Done \u2014 \u2248' + cycles + ' cycles.</b> Notice the pattern: the magenta units only ever <i>issue and route</i>; the colored units <i>compute or move data</i>. Reset, or pick another instruction.';
}

/* the page's runStep() narration */
export function stepText(stepNumber, total, n) {
  return '<b>Step ' + stepNumber + '/' + total + '</b> \u2014 ' + n;
}

/* the page's cycle badge text */
export function cycleBadgeText(cycles) {
  return 'cycle ' + cycles;
}

/* createTracer(): the SIM state machine. DOM writes become returned
   events; the SVG pulse animation is instantaneous (busy stays false). */
export function createTracer(instrKey) {
  var sim = {
    def: INSTR[instrKey || 'fma'],
    step: 0,
    cycles: 0,
    playing: false,
    busy: false
  };

  function reset() {
    sim.step = 0;
    sim.cycles = 0;
    sim.busy = false;
    sim.playing = false;
    return {
      step: sim.step,
      cycles: sim.cycles,
      playing: false,
      playBtnText: '\u25B6 Play',
      cycleBadge: cycleBadgeText(0),
      redwarn: false,
      curWarpTick: sim.def.steps[0].warp % WARP_TICKS,
      litUnits: [],
      narration: introText(sim.def)
    };
  }

  /* runStep(): advance one stage. Returns the step event. */
  function runStep() {
    var def = sim.def;
    var st = def.steps[sim.step];
    sim.step++;
    if (st.cyc) { sim.cycles += st.cyc; }
    return {
      type: 'step',
      step: sim.step,
      total: def.steps.length,
      cycles: sim.cycles,
      cycleBadge: cycleBadgeText(sim.cycles),
      redwarn: !!st.danger,
      litUnits: st.act.slice(),
      goPath: st.go.slice(),
      curWarpTick: st.warp % WARP_TICKS,
      warp: st.warp,
      narration: stepText(sim.step, def.steps.length, st.n)
    };
  }

  /* simFinish(): everything played out. Returns the finish event. */
  function finish() {
    sim.playing = false;
    return {
      type: 'finish',
      step: sim.step,
      cycles: sim.cycles,
      playing: false,
      playBtnText: '\u25B6 Play',
      narration: finishText(sim.cycles)
    };
  }

  /* simAdvance(): next stage, or finish when the table is exhausted. */
  function advance() {
    if (sim.step >= sim.def.steps.length) { return finish(); }
    return runStep();
  }

  /* simPause() */
  function pause() {
    sim.playing = false;
    return { playing: false, playBtnText: '\u25B6 Play' };
  }

  /* simPlay(): toggle. When starting from the end, reset first.
     The caller drives subsequent stages with tick() (the page uses
     setInterval(..., 1500) and only advances when not busy). */
  function play() {
    if (sim.playing) { return pause(); }
    if (sim.step >= sim.def.steps.length) { reset(); }
    sim.playing = true;
    var first = advance();
    return Object.assign({ playing: true, playBtnText: '\u275A\u275A Pause' }, first);
  }

  /* the play timer's body: if (!SIM.busy) simAdvance() */
  function tick() {
    if (!sim.playing || sim.busy) { return null; }
    return advance();
  }

  /* simSetInstr(): pick another instruction; badge + chips update,
     then reset (verbatim page behavior). */
  function setInstr(k) {
    sim.def = INSTR[k];
    var r = reset();
    return Object.assign({
      instrLabel: sim.def.label,
      badgeClass: 'badge ' + sim.def.color
    }, r);
  }

  /* the step button: pause if playing, reset if exhausted, advance */
  function stepOnce() {
    if (sim.playing) { pause(); }
    if (sim.step >= sim.def.steps.length) { reset(); }
    if (!sim.busy) { return advance(); }
    return null;
  }

  return {
    state: sim,
    reset: reset,
    advance: advance,
    runStep: runStep,
    finish: finish,
    play: play,
    pause: pause,
    tick: tick,
    setInstr: setInstr,
    stepOnce: stepOnce
  };
}
