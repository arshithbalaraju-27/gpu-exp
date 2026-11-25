/* ============================================================
   divergence-model.js — warp-divergence demo (SIMT lane masking)
   ------------------------------------------------------------
   VERBATIM port of the divergence demo in execution.html
   (original lines 1022–1095: DIV, divRender, divGo,
   divTogglePlay; markup pills at 358–375).

   The DEMO models the classic pre-Volta (before 2017) SIMT behaviour:
   one program counter per warp, serial branch execution, fixed
   reconvergence. That is a teaching model, not a claim about Volta+
   independent thread scheduling — the narration says so.

   Unchanged on purpose:
   - 32 lanes of ONE warp; the condition splits it into two camps:
     t0–t15 take path A (laneA = i < 16), t16–t31 take path B
   - the 4 phases: 0 evaluate / 1 execute A() / 2 execute B() /
     3 reconverge — DIV.ph runs −1 (ready) … 3
   - lane classes per phase, verbatim from divRender:
       ph −1: 'dl'
       ph  0: 'dl a-soft' | 'dl b-soft'
       ph  1: 'dl a' (A active) | 'dl masked' (B idles)
       ph  2: 'dl masked' (A idles) | 'dl b' (B active)
       ph  3: 'dl conv'
   - the 2-issue-slot burn accounting: slot is-0 lights 'on-a'
     during ph 1, slot is-1 lights 'on-b' during ph 2 — one
     if/else costs 2 issue slots; a uniform branch would cost 1
   - the Step button cycles (ph + 1) % 4 — it WRAPS from
     reconverge back to evaluate; Play only runs −1→3 and stops
   - every narration string, verbatim (curly ’ in "warp’s")

   Pure data/state: no DOM. The class strings are kept so the 2D
   page can render directly; a 3D scene reads the semantic
   lane states (camp / active / masked).
   ============================================================ */

export const N_LANES = 32;
export const A_LANE_COUNT = 16;          // t0–t15
export const PHASE_NAMES = ['evaluate', 'pathA', 'pathB', 'reconverge'];
export const PHASE_LABELS = ['evaluate', 'execute A()', 'execute B()', 'reconverge'];
export const READY_PH = -1;
export const ISSUE_SLOTS_BURNED = 2;     // one divergent if/else
export const UNIFORM_SLOTS_BURNED = 1;  // had every lane chosen the same path

/* ---------- narrations (verbatim page strings) ---------- */

export const NARRATION = {
  ready: '<b>Ready.</b> Step through the warp’s execution one scheduler decision at a time.',
  evaluate: '<b>evaluate:</b> every lane runs the condition on its own thread ID. t0–t15 take the A path (green), ' +
    't16–t31 take B (amber). One warp, two camps — but only ONE instruction stream.',
  pathA: '<b>path A:</b> the scheduler issues A() for the whole warp. Lanes 16–31 are masked off (grey) — they ' +
    'idle through the issue slot. In the pre-Volta SIMT model this demo follows, inactive lanes cannot skip ' +
    'ahead — one program counter per warp.',
  pathB: '<b>path B:</b> now the else path executes, lanes 0–15 masked. The warp walked BOTH branches serially — ' +
    'divergence means paying for both.',
  reconverge: '<b>reconverge:</b> in this classic pre-Volta model all 32 lanes come together again (typical, not ' +
    'guaranteed on Volta+). Score: 2 issue slots burned for one if/else. Had every thread chosen the same path, ' +
    'it would have been 1 — that is the throughput cost of divergence.'
};

export function narration(ph) {
  if (ph === 0) return NARRATION.evaluate;
  if (ph === 1) return NARRATION.pathA;
  if (ph === 2) return NARRATION.pathB;
  if (ph === 3) return NARRATION.reconverge;
  return NARRATION.ready;   // ph === -1 (and any other resting state)
}

/* ---------- per-phase view (verbatim divRender logic) ---------- */

/* lane class strings, exactly as the page wrote them */
export function laneClasses(ph) {
  var out = [];
  for (var i = 0; i < N_LANES; i++) {
    var laneA = i < A_LANE_COUNT;
    var cls = 'dl';
    if (ph === 0) cls += laneA ? ' a-soft' : ' b-soft';
    else if (ph === 1) cls += laneA ? ' a' : ' masked';
    else if (ph === 2) cls += laneA ? ' masked' : ' b';
    else if (ph === 3) cls += ' conv';
    out.push(cls);
  }
  return out;
}

/* semantic lane model: camp + the page class + derived activity */
export function laneModel(ph) {
  var classes = laneClasses(ph);
  var out = [];
  for (var i = 0; i < N_LANES; i++) {
    var laneA = i < A_LANE_COUNT;
    var active = (ph === 1 && laneA) || (ph === 2 && !laneA);
    var masked = (ph === 1 && !laneA) || (ph === 2 && laneA);
    out.push({
      i: i,
      camp: laneA ? 'a' : 'b',
      cls: classes[i],
      active: active,
      masked: masked,
      converged: ph === 3
    });
  }
  return out;
}

/* issue-slot classes (is-0 / is-1 on the page) */
export function issueSlotClasses(ph) {
  return {
    is0: 'islot' + (ph === 1 ? ' on-a' : ''),
    is1: 'islot' + (ph === 2 ? ' on-b' : '')
  };
}

/* phase-pill classes (dp-0 … dp-3) */
export function phasePillClasses(ph) {
  var out = [];
  for (var p = 0; p < 4; p++) out.push('ph-pill' + (p === ph ? ' on' : ''));
  return out;
}

/* cumulative issue slots burned by the walk so far */
export function issueSlotsBurned(ph) {
  return (ph >= 1 ? 1 : 0) + (ph >= 2 ? 1 : 0);
}

/* the full view divRender() produced, as data */
export function view(ph) {
  return {
    ph: ph,
    laneClasses: laneClasses(ph),
    lanes: laneModel(ph),
    issueSlots: issueSlotClasses(ph),
    phasePills: phasePillClasses(ph),
    issueSlotsBurned: issueSlotsBurned(ph),
    narration: narration(ph)
  };
}

/* ---------- state machine (Step / Play / Reset buttons) ---------- */

/* createDivergenceDemo(): DIV minus the timer.
   - step()     → divGo:  ph = (ph + 1) % 4  (wraps 3 → 0!)
   - playStart()→ divTogglePlay's start: resting states (−1 or 3)
                   rewind to −1 so the first play tick hits 0
   - playTick() → the setInterval body: stops after reconverge
   - reset()    → ph = −1, Ready narration */
export function createDivergenceDemo() {
  var demo = { ph: READY_PH };

  function step() {
    demo.ph = (demo.ph + 1) % 4;
    return view(demo.ph);
  }

  function playStart() {
    if (demo.ph < 0 || demo.ph >= 3) demo.ph = READY_PH;
    return view(demo.ph);
  }

  function playTick() {
    if (demo.ph >= 3) return { stopped: true, view: view(demo.ph) };
    demo.ph++;
    return { stopped: false, view: view(demo.ph) };
  }

  function reset() {
    demo.ph = READY_PH;
    return view(demo.ph);
  }

  return { state: demo, step: step, playStart: playStart, playTick: playTick, reset: reset, view: view };
}
