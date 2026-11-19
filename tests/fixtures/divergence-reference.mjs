/* ============================================================
   divergence-reference.mjs — REFERENCE FIXTURE, DO NOT EDIT LOGIC
   ------------------------------------------------------------
   Verbatim copy of the divergence demo in execution.html
   (original lines 1022–1095: DIV, divRender, divGo).

   The page's DOM writes become a capture: the 32 lane elements,
   the two issue slots, the four phase pills and the narration
   are recorded per render, so the original divRender body below
   runs UNMODIFIED. Every class string and narration is
   byte-for-byte the page's.
   ============================================================ */

var DIV = { ph: -1, timer: null };

/* micro-DOM: 32 lanes + slots + pills + narration */
var lanes = [];
for (var li = 0; li < 32; li++) lanes.push({ className: '', innerHTML: '' });
var slots = { 'is-0': { className: '' }, 'is-1': { className: '' } };
var pills = { 'dp-0': { className: '' }, 'dp-1': { className: '' }, 'dp-2': { className: '' }, 'dp-3': { className: '' } };
var narrCapture = { innerHTML: '' };

function capture() {
  return {
    lanes: lanes.map(function (l) { return l.className; }),
    is0: slots['is-0'].className,
    is1: slots['is-1'].className,
    pills: [pills['dp-0'].className, pills['dp-1'].className, pills['dp-2'].className, pills['dp-3'].className],
    narr: narrCapture.innerHTML
  };
}

/* vvv verbatim from execution.html divRender (DOM targets swapped
   for the capture objects above; logic untouched) vvv */
function divRender() {
  var i, p, el, laneA, cls;
  var ph = DIV.ph;
  for (i = 0; i < lanes.length; i++) {
    el = lanes[i];
    laneA = i < 16;
    cls = 'dl';
    if (ph === 0) cls += laneA ? ' a-soft' : ' b-soft';
    else if (ph === 1) cls += laneA ? ' a' : ' masked';
    else if (ph === 2) cls += laneA ? ' masked' : ' b';
    else if (ph === 3) cls += ' conv';
    el.className = cls;
  }
  slots['is-0'].className = 'islot' + (ph === 1 ? ' on-a' : '');
  slots['is-1'].className = 'islot' + (ph === 2 ? ' on-b' : '');
  for (p = 0; p < 4; p++) {
    pills['dp-' + p].className = 'ph-pill' + (p === ph ? ' on' : '');
  }
  var narr;
  if (ph === 0) {
    narr = '<b>evaluate:</b> every lane runs the condition on its own thread ID. t0–t15 take the A path (green), ' +
      't16–t31 take B (amber). One warp, two camps — but only ONE instruction stream.';
  } else if (ph === 1) {
    narr = '<b>path A:</b> the scheduler issues A() for the whole warp. Lanes 16–31 are masked off (grey) — they ' +
      'idle through the issue slot. In SIMT, inactive lanes cannot skip ahead.';
  } else if (ph === 2) {
    narr = '<b>path B:</b> now the else path executes, lanes 0–15 masked. The warp walked BOTH branches serially — ' +
      'divergence means paying for both.';
  } else if (ph === 3) {
    narr = '<b>reconverge:</b> all 32 lanes together again. Score: 2 issue slots burned for one if/else. Had every ' +
      'thread chosen the same path, it would have been 1 — that is the throughput cost of divergence.';
  } else {
    narr = '<b>Ready.</b> Step through the warp’s execution one scheduler decision at a time.';
  }
  narrCapture.innerHTML = narr;
}
/* ^^^ verbatim ^^^ */

/* divGo(): the Step button — cycles (ph + 1) % 4, wrapping */
function divGo() {
  DIV.ph = (DIV.ph + 1) % 4;
  divRender();
  return capture();
}

function divSet(ph) {
  DIV.ph = ph;
  divRender();
  return capture();
}

export { DIV, divRender, divGo, divSet, capture };
