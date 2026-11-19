/* ============================================================
   barrier-reference.mjs — REFERENCE FIXTURE, DO NOT EDIT LOGIC
   ------------------------------------------------------------
   Verbatim copy of the barrier simulator in execution.html
   (original lines 909–1017: BAR, BAR_PRE/BAR_POST, barNarr,
   barStopTimer, barInit, barRender, barTick).

   The page's DOM writes become a capture log: barNarr calls are
   recorded in order, and getElementById/querySelectorAll return
   stub elements, so the original barTick body below runs
   UNMODIFIED. Every number and string is byte-for-byte the
   page's.
   ============================================================ */

var BAR = { w: [], t: 0, phase: 'idle', timer: null, speed: 7, sawWait: false };
var BAR_PRE = [4.2, 3.2, 2.2, 1.5];
var BAR_POST = [5.5, 4.5, 3.5, 2.8];

/* micro-DOM capture */
var narrLog = [];
var classLog = [];

function stubEl(id) {
  return {
    id: id,
    className: '',
    textContent: '',
    style: {},
    setAttribute: function () {}
  };
}
var els = {};
function getEl(id) { return els[id] || (els[id] = stubEl(id)); }

function barNarr(html) { narrLog.push(html); }   // was: document.getElementById('bar-narr').innerHTML = html
function barStopTimer() {
  BAR.timer = null;
  getEl('bar-start').textContent = '\u25B6 Start';
}

function barInit() {
  var i;
  BAR.w = [];
  for (i = 0; i < 4; i++) BAR.w.push({ pos: 0, st: 'run' });
  BAR.t = 0; BAR.phase = 'idle'; BAR.sawWait = false;
  barStopTimer();
  var bl = getEl('bl1');
  if (bl) bl.className = 'c-ln';
  classLog.push(['bl1', 'c-ln']);
  barNarr('<b>Ready.</b> Press Start — four warps of ONE block race toward <code>__syncthreads()</code>. ' +
    'They arrive at different times; the barrier makes them leave together.');
}

/* barRender(): DOM-only — captured, no logic */
function barRender() {
  var i, w;
  for (i = 0; i < 4; i++) {
    w = BAR.w[i];
    classLog.push(['bar-row-' + i, 'brow' + (w.st === 'wait' ? ' wait' : (w.st === 'done' ? ' done' : ''))]);
    classLog.push(['bfill-' + i, 'width:' + w.pos + '%']);
  }
}

/* vvv verbatim from execution.html barTick vvv */
function barTick() {
  var i, w, nw, nd, arrived;
  BAR.t++;
  if (BAR.phase === 'run') {
    arrived = -1;
    for (i = 0; i < 4; i++) {
      w = BAR.w[i];
      if (w.st === 'run') {
        w.pos += BAR_PRE[i] * (0.75 + 0.25 * Math.sin(BAR.t / 6 + i * 1.7));
        if (w.pos >= 55) { w.pos = 55; w.st = 'wait'; arrived = i; }
      }
    }
    nw = 0;
    for (i = 0; i < 4; i++) if (BAR.w[i].st === 'wait') nw++;
    if (arrived >= 0 && !BAR.sawWait) {
      BAR.sawWait = true;
      barNarr('<b>W' + arrived + ' arrived first — and is HELD.</b> A barrier is a rendezvous: it cannot pass ' +
        'until every warp of the block arrives. Early warps simply wait (dimmed).');
      var bl = getEl('bl1');
      if (bl) bl.className = 'c-ln hot';
    } else if (arrived >= 0) {
      barNarr('<b>W' + arrived + ' arrives — ' + nw + '/4 warps now at the barrier.</b> The early birds stay held; ' +
        'the barrier has not released.');
    }
    if (nw === 4) {
      BAR.phase = 'release';
      for (i = 0; i < 4; i++) BAR.w[i].st = 'go';
      barNarr('<b>Barrier released!</b> All 4 warps arrived, so they all leave together — every warp’s ' +
        'shared-memory writes are now visible to the whole block. Phase 2 begins.');
    }
  } else if (BAR.phase === 'release') {
    for (i = 0; i < 4; i++) {
      w = BAR.w[i];
      if (w.st === 'go') {
        w.pos += BAR_POST[i] * (0.8 + 0.2 * Math.sin(BAR.t / 6 + i));
        if (w.pos >= 100) { w.pos = 100; w.st = 'done'; }
      }
    }
    nd = 0;
    for (i = 0; i < 4; i++) if (BAR.w[i].st === 'done') nd++;
    if (nd === 4) {
      BAR.phase = 'done';
      barStopTimer();
      barNarr('<b>Done — and notice what never happened:</b> no OTHER block was involved. ' +
        '<code>__syncthreads()</code> is block-scope ONLY. The hardware never synchronizes across blocks; ' +
        'grid-wide ordering comes from kernel boundaries (or cooperative launches).');
    }
  }
  barRender();
}
/* ^^^ verbatim ^^^ */

/* barToggle()'s start branch (idle → run + Phase-1 narration) */
function barStart() {
  if (BAR.phase === 'idle') {
    BAR.phase = 'run';
    barNarr('<b>Phase 1.</b> Each warp loads its slice of the tile into shared memory — warps hit memory ' +
      'differently, so they arrive at the barrier at different times.');
  }
}

function clearLog() { narrLog = []; classLog = []; }

export {
  BAR, BAR_PRE, BAR_POST,
  barInit, barTick, barStart,
  narrLog as narrations, classLog as classWrites,
  clearLog, getEl
};
