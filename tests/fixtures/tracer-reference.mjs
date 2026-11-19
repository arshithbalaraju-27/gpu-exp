/* ============================================================
   tracer-reference.mjs — REFERENCE FIXTURE, DO NOT EDIT LOGIC
   ------------------------------------------------------------
   Verbatim copy of the instruction-lifecycle simulator data and
   text formats in hardware.html (original lines 998–1151):
   - the INSTR table (lines 998–1031) — byte-for-byte
   - the narration formats from runStep / simFinish /
     simNarrIntro (lines 1073, 1091, 1099–1100)
   - the SIM stepping semantics (SIM + runStep + simAdvance +
     simReset, lines 1033–1099): step counter, cycle accumulation
     `if (st.cyc) SIM.cycles += st.cyc`, redwarn on st.danger,
     finish when the step table runs out.

   The SVG pulse animation and setInterval cadence are dropped;
   every computed string and number is byte-for-byte the page's.
   ============================================================ */

var INSTR = {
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
      { n: 'L1/shared: <b>miss</b>. The request crosses the interconnect to an <b>L2 slice</b> (~30 cycles).', act: ['l2'], go: ['ldst', 'l2'], warp: 3, cyc: 30 },
      { n: 'L2: <b>miss too</b>. On to <b>DRAM</b>: a ~500-cycle round trip. Warp 3 is now stalled \u2014 its next instruction needs R0.', act: ['dram'], go: ['l2', 'dram'], warp: 3, cyc: 400, danger: true },
      { n: 'Does the GPU stall? <b>No.</b> The scheduler parks warp 3 and the <i>same cycle</i> issues <b>warp 12</b> \u2014 a different resident warp. This is latency hiding: registers are already per-warp, so switching is free. The FP32 lanes never go quiet.', act: ['pool', 'wsc', 'fp32'], go: ['pool', 'wsc', 'fp32'], warp: 12, cyc: 4 },
      { n: 'Data returns: DRAM \u2192 L2 \u2192 LD/ST \u2192 <b>register file</b>. Warp 3 becomes ready again and re-enters the pool. It burned 1 issue slot and waited for free \u2014 which is exactly why GPUs want thousands of threads.', act: ['regfile'], go: ['dram', 'l2', 'ldst', 'regfile'], warp: 3, cyc: 70 }
    ]
  }
};

/* the page's SIM + stepping semantics, runnable without a DOM */
function makeSim(k) {
  var SIM = { def: INSTR[k], step: 0, cycles: 0 };
  function reset() {
    SIM.step = 0; SIM.cycles = 0;
    return {
      cycleBadge: 'cycle 0', redwarn: false,
      curWarpTick: SIM.def.steps[0].warp % 24,
      narr: '<b>' + SIM.def.label + '</b> \u2014 press \u25B6 Play, or Step through one stage at a time.'
    };
  }
  function runStep() {
    var def = SIM.def;
    var st = def.steps[SIM.step];
    SIM.step++;
    if (st.cyc) { SIM.cycles += st.cyc; }
    return {
      step: SIM.step,
      cycleBadge: 'cycle ' + SIM.cycles,
      redwarn: !!st.danger,
      curWarpTick: st.warp % 24,
      litUnits: st.act,
      narr: '<b>Step ' + SIM.step + '/' + def.steps.length + '</b> \u2014 ' + st.n
    };
  }
  function advance() {
    if (SIM.step >= SIM.def.steps.length) {
      return { done: true, narr: '<b>Done \u2014 \u2248' + SIM.cycles + ' cycles.</b> Notice the pattern: the magenta units only ever <i>issue and route</i>; the colored units <i>compute or move data</i>. Reset, or pick another instruction.' };
    }
    return runStep();
  }
  return { SIM: SIM, reset: reset, advance: advance };
}

export { INSTR, makeSim };
