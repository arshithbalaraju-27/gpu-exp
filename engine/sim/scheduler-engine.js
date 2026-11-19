/* ============================================================
   scheduler-engine.js — warp-scheduler playground engine
   ------------------------------------------------------------
   VERBATIM port of the inline engine in execution.html
   (original lines 522–698: "engine: warp scheduler playground").

   The original header note still applies:

     Engine for the warp-scheduler playground (makeState, doLaunch,
     step) is deliberately DOM-free so it can be tested headlessly.

   Everything is kept identical to the page on purpose — same
   constants (WARP/LAT/NSM/NSLOT), same LCG seeds (1234 for the
   block queue, 99 for the launch slot order), same per-warp
   synthetic programs, same event narration templates, same
   priorities, same top-3 event slice, same utilization math and
   red threshold (< 35%). 3D is a new skin, never new physics.

   State is plain serializable data (JSON-safe). step(S) mutates S
   exactly like the page did and returns S.events — the same
   top-3 event array the DOM version consumed.
   ============================================================ */

export const WARP = 32, LAT = 20, NSM = 2, NSLOT = 4;

/* Same threshold the DOM used for the red utilization bar:
   wsRender(): `pct < 35 ? ' low' : ''` (only when tot > 0). */
export const LOW_UTIL_PCT = 35;

export function lcgPerm(n, seed) {
  var a = [], i, s = (seed >>> 0) || 1, j, t;
  for (i = 0; i < n; i++) a.push(i);
  for (i = n - 1; i > 0; i--) {
    s = (s * 48271) % 2147483647;
    if (s === 0) s = 1;
    j = s % (i + 1);
    t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

/* deterministic per-warp program: 4 gaps of ALUs, each followed by a
   global LOAD, plus 2 trailing ALUs. Warp index shifts the gap pattern
   so different warps stall at different points. */
export function makeProg(w) {
  var prog = [], k, g, alu = 0;
  var names = ['FADD', 'FMUL', 'FMAD'];
  for (k = 0; k < 4; k++) {
    var gap = 2 + ((w + 2 * k) % 4);
    for (g = 0; g < gap; g++) prog.push({ t: 'A', n: names[alu++ % 3] });
    prog.push({ t: 'L', n: 'LD.GLOBAL' });
  }
  prog.push({ t: 'A', n: names[alu++ % 3] });
  prog.push({ t: 'A', n: names[alu++ % 3] });
  return prog;
}

export function makeState(cfg) {
  var blocks = [], sms = [], i, w, si, slots;
  for (si = 0; si < NSM; si++) {
    slots = [];
    for (i = 0; i < NSLOT; i++) slots.push(null);
    sms.push({ slots: slots, cursor: 0, cursorKey: '', issued: 0, idle: 0, cur: null });
  }
  for (i = 0; i < cfg.g * cfg.g; i++) {
    var warps = [];
    for (w = 0; w < cfg.wpb; w++) {
      warps.push({ w: w, st: 'ready', pc: 0, cd: 0, prog: makeProg(w) });
    }
    blocks.push({ id: i, st: 'queued', sm: -1, slot: -1, warps: warps });
  }
  return {
    cfg: cfg, blocks: blocks, sms: sms,
    q: lcgPerm(cfg.g * cfg.g, 1234), qi: 0,
    launched: false, finished: false, cycle: 0, events: []
  };
}

export function allDone(b) {
  var i;
  for (i = 0; i < b.warps.length; i++) if (b.warps[i].st !== 'done') return false;
  return true;
}

export function residentWarps(S, si) {
  var out = [], sl, i, b, sm = S.sms[si];
  for (sl = 0; sl < NSLOT; sl++) {
    b = sm.slots[sl];
    if (b) for (i = 0; i < b.warps.length; i++) out.push({ b: b, w: b.warps[i] });
  }
  return out;
}

export function doLaunch(S) {
  var n = Math.min(S.q.length, NSM * NSLOT), i, b, p;
  var slotOrder = lcgPerm(NSM * NSLOT, 99);
  for (i = 0; i < n; i++) {
    b = S.blocks[S.q[S.qi++]];
    p = slotOrder[i];
    b.st = 'resident';
    b.sm = Math.floor(p / NSLOT);
    b.slot = p % NSLOT;
    S.sms[b.sm].slots[b.slot] = b;
  }
  S.launched = true;
  S.events = [{ p: 0, m: 'kernel launched — ' + S.blocks.length + ' blocks queued; the hardware grabs ' + n +
    ' for ' + NSM + ' SMs in arbitrary order (blocks are independent: any block fits any SM).' }];
  return S.events;
}

export function step(S) {
  if (!S.launched || S.finished) return S.events;
  S.cycle++;
  var evs = [], si, sl, i, w, b, k;
  for (si = 0; si < NSM; si++) {
    var sm = S.sms[si];
    /* (a) memory countdown for already-stalled warps */
    for (sl = 0; sl < NSLOT; sl++) {
      b = sm.slots[sl];
      if (!b) continue;
      for (i = 0; i < b.warps.length; i++) {
        w = b.warps[i];
        if (w.st === 'stalled') {
          w.cd--;
          if (w.cd <= 0) {
            w.st = 'ready';
            evs.push({ p: 2, m: 'SM' + si + ': load data arrived for B' + b.id + '/W' + w.w + ' — READY again' });
          }
        }
      }
    }
    /* (b) resolve the instruction issued last cycle */
    if (sm.cur) {
      w = sm.cur.w;
      var ins = sm.cur.ins;
      if (w.st === 'running') {
        w.pc++;
        if (w.pc >= w.prog.length) {
          w.st = 'done';
          evs.push({ p: 3, m: 'SM' + si + ': B' + sm.cur.b + '/W' + w.w + ' finished its last instruction — warp DONE' });
        } else if (ins.t === 'L') {
          w.st = 'stalled';
          w.cd = LAT;
          evs.push({ p: 1, m: 'SM' + si + ': B' + sm.cur.b + '/W' + w.w + ' waits on GLOBAL memory — STALLED for ' + LAT + ' cycles (red)' });
        } else {
          w.st = 'ready';
        }
      }
      sm.cur = null;
    }
    /* (c) retire finished blocks, refill from queue */
    for (sl = 0; sl < NSLOT; sl++) {
      b = sm.slots[sl];
      if (b && allDone(b)) {
        b.st = 'done';
        sm.slots[sl] = null;
        evs.push({ p: 0, m: 'SM' + si + ': block B' + b.id + ' retires — slot freed' });
        if (S.qi < S.q.length) {
          var nb = S.blocks[S.q[S.qi++]];
          nb.st = 'resident'; nb.sm = si; nb.slot = sl;
          sm.slots[sl] = nb;
          evs.push({ p: 0, m: 'SM' + si + ': queued block B' + nb.id + ' takes the slot — any SM, any order (transparent scalability)' });
        }
      }
    }
    /* (d) schedule: pick one ready warp, round-robin */
    var res = residentWarps(S, si);
    if (res.length === 0) {
      sm.idle++;
      sm.cursorKey = '';
      continue;
    }
    var pick = -1, idx;
    for (k = 0; k < res.length; k++) {
      idx = (sm.cursor + k) % res.length;
      if (res[idx].w.st === 'ready') { pick = idx; break; }
    }
    if (pick < 0) {
      sm.idle++;
      evs.push({ p: 4, m: 'SM' + si + ': ALL ' + res.length + ' resident warps are stalled — lanes IDLE; more resident warps would hide this' });
    } else {
      var e = res[pick];
      var instr = e.w.prog[e.w.pc];
      e.w.st = 'running';
      sm.cur = { w: e.w, b: e.b.id, ins: instr };
      sm.issued++;
      sm.cursor = (pick + 1) % res.length;
      var nk = res[sm.cursor];
      sm.cursorKey = nk ? (nk.b.id + '/' + nk.w.w) : '';
      evs.push({ p: 3, m: 'SM' + si + ': scheduler picks B' + e.b.id + '/W' + e.w.w + ' — issues ' + instr.n + ' ×32 lanes (SIMT)' });
    }
  }
  /* (e) kernel finished? */
  var alldone = true;
  for (i = 0; i < S.blocks.length; i++) {
    if (S.blocks[i].st !== 'done') { alldone = false; break; }
  }
  if (alldone) {
    S.finished = true;
    evs.push({ p: 0, m: 'kernel complete — all ' + S.blocks.length + ' blocks retired at cycle ' + S.cycle });
  }
  evs.sort(function (a, b) { return a.p - b.p; });
  S.events = evs.slice(0, 3);
  return S.events;
}

/* Utilization per SM — exactly the math wsRender() used to drive the
   bar: pct = round(100·issued/(issued+idle)) when tot > 0, red 'low'
   class when tot > 0 && pct < 35, display '—' before the first cycle. */
export function smUtil(sm) {
  var tot = sm.issued + sm.idle;
  var pct = tot > 0 ? Math.round(100 * sm.issued / tot) : 0;
  return {
    issued: sm.issued,
    idle: sm.idle,
    total: tot,
    pct: pct,
    low: tot > 0 && pct < LOW_UTIL_PCT,
    display: tot > 0 ? pct + '%' : '—'
  };
}
