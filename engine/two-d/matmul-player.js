/**
 * engine/two-d/matmul-player.js
 *
 * Flagship 2D matmul interactive essay — model layer + DOM wiring.
 *
 * DOM-free model exports (Node-testable):
 *   BEATS, beatOf(sub), seekBeat(eng, beat), cellClasses(view, cell),
 *   trafficChoreo(opts)
 *
 * Browser wiring:
 *   registerMatmulComponents(), bootMatmulPage(opts)
 */

import {
  createMatmulEngine, aVal, bVal,
  T, N, PH, TOTAL_STEPS, regionFor,
  traceTable, traceSummary
} from '../sim/matmul-engine.js';
import { computeTraffic } from '../sim/traffic-math.js';
import { matmulFmt } from '../sim/index.js';
import {
  REGIONS, EXTRA, BADGES, SETUP_CARDS, SVG_LABELS,
  WHY_CARDS, TRAFFIC_TABLE, TIPS
} from '../data/matmul-content.js';
import { initPage, registerComponent } from './core.js';
import { packetStream, focusIn } from './motion.js';
import { siliconLink } from './deeplink.js';
import { PALETTE } from '../palette.js';

/* ================================================================
   DOM-FREE MODEL LAYER  (pure, Node-testable)
   ================================================================ */

export const BEATS = [
  'Naive overview',
  'Tile load',
  'FMA execution',
  'Shared reads',
  'Complete'
];

/** Map an engine sub-state to a 0–4 beat index. */
export function beatOf(sub) {
  return { entry: 0, loadA: 1, loadB: 1, bar1: 1,
           mac: 2, bar2: 3, write: 4, done: 4 }[sub] ?? 0;
}

/**
 * Deterministically seek the engine to a beat boundary, preserving
 * the current phase when possible.
 *
 *   beat 0 → reset()           (entry)
 *   beat 1 → loadA  @phase p   (14p + 1 advances from entry)
 *   beat 2 → mac k=0 @phase p  (14p + 4)
 *   beat 3 → bar2   @phase p   (14p + 14)
 *   beat 4 → runAll()          (heat map, all retired)
 */
export function seekBeat(eng, beat) {
  const curPhase = eng.state.sub === 'entry' ? 0 : eng.state.phase;
  eng.reset();
  if (beat <= 0) return;
  if (beat >= 4) { eng.runAll(); return; }

  const base = curPhase * 14;
  const target = beat === 1 ? base + 1
               : beat === 2 ? base + 4
               : base + 14;            /* beat 3 → bar2 */
  for (let i = 0; i < target; i++) {
    if (!eng.advance()) break;
  }
}

/**
 * Map engine view-cell flags → CSS class names.
 * @param {string} view  'a'|'b'|'as'|'bs'|'c'|'map'|'threads'
 * @param {object} cell  a cell object returned by the engine
 * @returns {string[]}   array of class names (without 'mm-cell')
 */
export function cellClasses(view, cell) {
  const cls = [];
  if (cell.focus)    cls.push('mm-focus');
  if (cell.src)      cls.push('mm-src');
  if (cell.loaded)   cls.push('mm-loaded');
  if (cell.kpair)    cls.push('mm-kpair');
  if (cell.rowhl)    cls.push('mm-rowhl');
  if (cell.colhl)    cls.push('mm-colhl');
  if (cell.stale)    cls.push('mm-stale');
  if (cell.written)  cls.push('mm-written');
  if (cell.retired)  cls.push('mm-retired');
  if (cell.selected) cls.push('mm-selected');
  if (view === 'threads' && cell.warp !== undefined)
    cls.push('mm-w' + cell.warp);
  return cls;
}

/**
 * Derive the flow-diagram choreography from engine constants.
 * 20:1 pacing ratio comes from the latency ladder (DRAM ~600 / shared ~30).
 */
export function trafficChoreo({ n = 100, t = 10, hw = 'g80' } = {}) {
  const tr = computeTraffic(n, t, hw);
  return {
    n, t, hw,
    tr,
    naivePerPhase: 2 * t,         // 20
    tiledGlobalPerPhase: 2,       // 2 global loads per thread per phase
    sharedPerPhase: 2 * t,        // 20 shared reads per thread per phase
    phases: n / t,                // 10
    naiveTotalPerThread: 2 * n,   // 200
    tiledTotalPerThread: 2 * n / t, // 20
    durations: {
      dramMs: 600,                // ~600 cycles → 600ms visual
      sharedMs: 30,               // ~30 cycles → 30ms visual
      ratio: 20                   // 600 / 30
    }
  };
}

/* ================================================================
   HELPERS
   ================================================================ */

/** Build a one-time stat resolver from engine + traffic-math. */
function makeStatResolver() {
  const eng = createMatmulEngine();
  const engDone = createMatmulEngine();
  engDone.runAll();
  const tr = computeTraffic(100, 10, 'g80');
  const r = eng.row(), c = eng.col();
  const av = aVal(r, 3), bv = bVal(3, c); // k=3: As[2][3]=35 × Bs[3][23]=−17 = −595 — the phase-0 product stat
  return {
    'row':           () => String(r),
    'col':           () => String(c),
    'a-val':         () => String(av),
    'b-val':         () => String(bv),
    'product':       () => String(av * bv),
    'c-final':       () => matmulFmt(engDone.cvalNow()),
    'loads':         () => '20',
    'fmas':          () => '100',
    'shared-reads':  () => '200',
    'stores':        () => '1',
    'naive-traffic': () => tr.naiveText,
    'tiled-traffic': () => tr.tiledText,
    'reduction':     () => tr.reductionText,
    'per-thread':    () => tr.perThreadText,
    'shared-bytes':  () => tr.sharedText,
    'naive-time':    () => tr.times.memN,
    'tiled-time':    () => tr.times.memT,
    'compute-time':  () => tr.times.comp,
  };
}

/** Create / update a 100-cell grid (or any length). */
function renderGrid(container, cells, viewName) {
  if (!container) return;
  while (container.children.length < cells.length) {
    const div = document.createElement('div');
    div.className = 'mm-cell';
    container.appendChild(div);
  }
  while (container.children.length > cells.length) {
    container.removeChild(container.lastChild);
  }
  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    const div = container.children[i];
    div.className = 'mm-cell ' + cellClasses(viewName, cell).join(' ');
    let text = '';
    if (cell.value !== null && cell.value !== undefined)
      text = matmulFmt(cell.value);
    else if (cell.avg !== undefined && cell.avg !== null)
      text = matmulFmt(Math.round(cell.avg));
    div.textContent = text;
    div.title = cell.title || '';
    div.style.backgroundColor = cell.color || '';
  }
}

/** Render phase ribbon (10 chips). */
function renderPhases(container, ribbon) {
  if (!container) return;
  while (container.children.length < ribbon.length) {
    const div = document.createElement('div');
    div.className = 'mm-phchip';
    container.appendChild(div);
  }
  for (let i = 0; i < ribbon.length; i++) {
    const r = ribbon[i];
    const div = container.children[i];
    div.className = 'mm-phchip' + (r.state ? ' mm-ph-' + r.state : '');
    div.textContent = r.p;
  }
}

/** Render product chips (10 chips). */
function renderChips(container, chips) {
  if (!container) return;
  while (container.children.length < chips.length) {
    const div = document.createElement('div');
    div.className = 'mm-chip';
    container.appendChild(div);
  }
  for (let i = 0; i < chips.length; i++) {
    const ch = chips[i];
    const div = container.children[i];
    div.className = 'mm-chip' + (ch.state ? ' mm-chip-' + ch.state : '');
    div.textContent = matmulFmt(ch.value);
    div.title = ch.title || '';
  }
}

/* ================================================================
   CONTENT FILLER  (JS-injection — HTML holds no prose copies)
   ================================================================ */

/**
 * Short traffic callback (≤80w) — replaces arithmeticLead per §6.5.
 * The full 2N³ derivation lives in memory.html; matmul.html owns
 * the payoff table only.
 */
export const TRAFFIC_CALLBACK =
  'Tiling buys a factor of T — each element read by T threads: ' +
  '2N³ → 2N³/T. At N=100, T=10: 2,000,000 → 200,000 loads ' +
  '(derivation: <a href="memory.html#tiling">memory page →</a>)';

/** Fill all [data-mm-*] content hooks from the module (HTML holds no prose copies). */
function fillContent(root) {
  const R = root || document;
  const h = (tag, cls, html) => {
    const d = document.createElement(tag);
    if (cls) d.className = cls;
    if (html !== undefined) d.innerHTML = html;
    return d;
  };

  /* simple text hooks: EXTRA[key], falling back to TRAFFIC_TABLE[key] */
  R.querySelectorAll('[data-mm-text]').forEach(el => {
    const key = el.dataset.mmText;
    const v = EXTRA[key] !== undefined ? EXTRA[key] : TRAFFIC_TABLE[key];
    if (v !== undefined) el.innerHTML = v;
  });

  /* SVG label hooks */
  R.querySelectorAll('[data-mm-svg]').forEach(el => {
    const key = el.dataset.mmSvg;
    if (SVG_LABELS[key] !== undefined) el.textContent = SVG_LABELS[key];
  });

  /* traffic callback (§6.5: replaces arithmeticLead) */
  R.querySelectorAll('[data-mm-traffic-callback]').forEach(el => {
    el.innerHTML = TRAFFIC_CALLBACK;
  });

  /* traffic meter bar labels (numbers stay module-sourced) */
  R.querySelectorAll('[data-mm-bar-label]').forEach(el => {
    const key = el.dataset.mmBarLabel;
    if (TRAFFIC_TABLE.trafficBars[key] !== undefined)
      el.textContent = TRAFFIC_TABLE.trafficBars[key];
  });

  /* traffic meter caption */
  R.querySelectorAll('[data-mm-traffic-caption]').forEach(el => {
    if (TRAFFIC_TABLE.caption !== undefined) el.textContent = TRAFFIC_TABLE.caption;
  });

  /* hero badges */
  R.querySelectorAll('[data-mm-badges]').forEach(el => {
    el.innerHTML = '';
    BADGES.forEach(b => {
      el.appendChild(h('span', 'badge' + (b.color ? ' ' + b.color : ''), b.label));
    });
  });

  /* setup cards */
  R.querySelectorAll('[data-mm-setup-cards]').forEach(el => {
    el.innerHTML = '';
    SETUP_CARDS.forEach(card => {
      const c = h('div', 'card');
      let body = '';
      if (card.title) body += '<h3>' + card.title + '</h3>';
      if (card.subtitle) body += '<p class="small" style="color:rgba(232,238,247,.6)">' + card.subtitle + '</p>';
      if (card.code) body += '<pre class="mm-code" style="border:none;padding:.4rem 0;">' + card.code + '</pre>';
      if (card.formulas) body += '<pre class="mm-code" style="border:none;padding:.4rem 0;">' + card.formulas + '</pre>';
      if (card.body) body += '<p class="small">' + card.body + '</p>';
      if (card.protagonist) body += '<p class="small green">' + card.protagonist + '</p>';
      if (card.example) body += '<p class="small mono">' + card.example + '</p>';
      if (card.note) body += '<p class="small" style="color:rgba(232,238,247,.55)">' + card.note + '</p>';
      c.innerHTML = body;
      el.appendChild(c);
    });
  });

  /* why cards (first 3) + tips (3 float notes) */
  R.querySelectorAll('[data-mm-why-cards]').forEach(el => {
    el.innerHTML = '';
    WHY_CARDS.slice(0, 3).forEach(card => {
      const c = h('div', 'card');
      c.innerHTML = '<h3>' + card.title + '</h3><p class="small">' + card.body + '</p>';
      el.appendChild(c);
    });
  });
  R.querySelectorAll('[data-mm-tips]').forEach(el => {
    el.innerHTML = '';
    for (const [key, tip] of Object.entries(TIPS)) {
      const n = h('div', 'float-note ' + (tip.style || 'note-tip'));
      n.innerHTML = '<span class="ico">' + (tip.icon || 'i') + '</span> <b>' + tip.title + '</b><br>' + tip.body;
      el.appendChild(n);
    }
  });

  /* traffic table */
  R.querySelectorAll('[data-mm-traffic-table]').forEach(el => {
    el.innerHTML = '';
    const wrap = h('div', 'table-wrap');
    const tbl = h('table', 'table');
    tbl.innerHTML =
      '<thead><tr><th>metric</th><th>naive</th><th>tiled</th><th>saved</th></tr></thead>';
    const tbody = h('tbody');
    TRAFFIC_TABLE.trafficRows.forEach(r => {
      const tr = h('tr');
      tr.innerHTML =
        '<td>' + r.metric + '</td><td>' + r.naive + '</td>' +
        '<td>' + r.tiled + '</td><td class="green">' + r.saved + '</td>';
      tbody.appendChild(tr);
    });
    tbl.appendChild(tbody);
    wrap.appendChild(tbl);
    el.appendChild(wrap);
  });

  /* hwmap flow */
  R.querySelectorAll('[data-mm-hwmap]').forEach(el => {
    el.innerHTML = '';
    EXTRA.hwmapFlow.forEach((n, i) => {
      if (i > 0) el.appendChild(h('span', 'flow-arrow', '→'));
      const d = h('div', 'flow-node ' + (n.color || ''));
      d.innerHTML = '<div class="fn-t">' + n.title + '</div><div class="fn-d">' + n.desc + '</div>';
      el.appendChild(d);
    });
  });

  /* legend */
  R.querySelectorAll('[data-mm-legend]').forEach(el => {
    el.innerHTML = '';
    EXTRA.simLegend.forEach(s => {
      const sw = h('span', 'swatch ' + (s.swatch || ''), '');
      el.appendChild(sw);
      el.appendChild(document.createTextNode(' ' + s.label + '  '));
    });
  });

  /* hand-check fold */
  R.querySelectorAll('[data-mm-fold]').forEach(el => {
    const d = h('details', 'fold');
    d.innerHTML = '<summary>' + EXTRA.handCheckFold.summary + '</summary>' +
                  '<div class="small">' + EXTRA.handCheckFold.body + '</div>';
    const wrap = h('div', 'mm-trace-wrap');
    wrap.id = 'mm-trace-tables';
    d.appendChild(wrap);
    el.innerHTML = '';
    el.appendChild(d);
    /* render trace tables inside the fold */
    const tbl0 = traceTable(0), tbl1 = traceTable(1), ts = traceSummary();
    const mk = (tbl, title) => {
      let html = '<div class="mm-trace-block"><h4 style="font-size:.85rem;margin:.4rem 0;">' + title + '</h4>';
      html += '<div class="table-wrap"><table class="table"><thead><tr><th>k</th><th>As</th><th>Bs</th><th>product</th><th>run</th></tr></thead><tbody>';
      tbl.rows.forEach(r => {
        html += '<tr><td>' + r.k + '</td><td>' + r.as + '</td><td>' + r.bs +
                '</td><td>' + r.product + '</td><td class="mono">' + r.run + '</td></tr>';
      });
      html += '</tbody></table></div>';
      html += '<p class="small mono" style="margin:.4rem 0 0;">total: <b class="green">' + tbl.totalText + '</b></p></div>';
      return html;
    };
    wrap.innerHTML = mk(tbl0, 'Phase 0 — As[2][·] × Bs[·][3]') +
                     mk(tbl1, 'Phase 1') +
                     '<p class="small" style="margin-top:.8rem;">' + ts.text + '</p>';
  });
}

/* ================================================================
   COMPONENT REGISTRATION  (browser-only, importable in Node)
   ================================================================ */

export function registerMatmulComponents() {

  /* ---------- chapter-progress (§5.12) ---------- */
  registerComponent('chapter-progress', (el, ctx) => {
    const fill = el.querySelector('.two-d-progress-fill');
    if (!fill) return;

    function update() {
      const st = window.scrollY || document.documentElement.scrollTop;
      const dh = document.documentElement.scrollHeight - window.innerHeight;
      fill.style.width = (dh > 0 ? (st / dh) * 100 : 0) + '%';
    }
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    update();
  });

  /* ---------- stat-panel (§5.11) ---------- */
  registerComponent('stat-panel', (el, ctx) => {
    const resolvers = makeStatResolver();
    el.querySelectorAll('[data-td-stat]').forEach(span => {
      const key = span.dataset.tdStat;
      const fn = resolvers[key];
      if (fn) span.textContent = fn();
    });
  });

  /* ---------- annotated-code (§5.1) ---------- */
  registerComponent('annotated-code', (el, ctx) => {
    const spans = el.querySelectorAll('.two-d-ann[data-td-ann]');
    const card  = el.querySelector('[data-td-anno-target]');
    if (!spans.length || !card) return;

    function show(key) {
      const r = REGIONS[key];
      if (!r) return;
      card.innerHTML =
        '<div class="two-d-anno-title">' + r.t + '</div>' +
        '<div class="two-d-anno-what">'  + r.what + '</div>' +
        '<div class="two-d-anno-why">'   + r.why + '</div>' +
        '<div class="two-d-anno-hw">'    + r.hw + '</div>';
      spans.forEach(s =>
        s.classList.toggle('mm-ann-active', s.dataset.tdAnn === key));
    }

    spans.forEach(sp => {
      const key = sp.dataset.tdAnn;
      sp.setAttribute('tabindex', '0');
      sp.addEventListener('click', () => show(key));
      sp.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(key); }
      });
    });

    /* live region highlight from the phase player */
    document.addEventListener('mm-region', (e) => {
      const region = e.detail && e.detail.region;
      spans.forEach(s =>
        s.classList.toggle('mm-ann-live', !!region && s.dataset.tdAnn === region));
    });

    /* first annotation open by default */
    show('shared');
  });

  /* ---------- matrix-phase-player (§5.9 — flagship) ---------- */
  registerComponent('matrix-phase-player', (el, ctx) => {
    const eng = createMatmulEngine();

    /* cache sub-elements */
    const $ = sel => el.querySelector(sel);
    const $$ = sel => el.querySelectorAll(sel);

    const grids = {
      map:     $('[data-mm-grid="map"]'),
      threads: $('[data-mm-grid="threads"]'),
      a:       $('[data-mm-grid="a"]'),
      as:      $('[data-mm-grid="as"]'),
      bs:      $('[data-mm-grid="bs"]'),
      b:       $('[data-mm-grid="b"]'),
      c:       $('[data-mm-grid="c"]'),
    };
    const scrubber   = $('[data-mm-scrubber]');
    const beatLabel  = $('[data-td-phase-label]');
    const formulaEl  = $('[data-mm-formula]');
    const cvalEl     = $('[data-mm-cval]');
    const phasesEl   = $('[data-mm-phases]');
    const chipsEl    = $('[data-mm-chips]');
    const chipLabEl  = $('[data-mm-chiplabel]');
    const varsEl     = $('[data-mm-vars]');
    const narrEl     = $('[data-mm-narr]');
    const cvalOutEl  = $('[data-mm-cvalout]');
    const ttBar      = $('[data-mm-tt-bar]');
    const ttNum      = $('[data-mm-tt-num]');
    const tmBar      = $('[data-mm-tm-bar]');
    const tmNum      = $('[data-mm-tm-num]');
    const speedSl    = $('[data-mm-speed]');
    const speedLbl   = $('[data-mm-speedlbl]');

    let playing = false;
    let timer = null;

    /* ----- render ----- */
    function render() {
      const b = eng.badges();
      const bb = $('[data-mm-badge="block"]');
      const bt = $('[data-mm-badge="thread"]');
      const bp = $('[data-mm-badge="phase"]');
      const bs = $('[data-mm-badge="step"]');
      if (bb) bb.textContent = b.block;
      if (bt) bt.textContent = b.thread;
      if (bp) bp.textContent = b.phase + '/10';
      if (bs) bs.textContent = b.step + '/' + TOTAL_STEPS;

      /* scrubber + label */
      const beat = beatOf(eng.state.sub);
      if (scrubber) scrubber.value = beat;
      if (beatLabel) beatLabel.textContent = BEATS[beat];

      /* stats (§5.9 DOM contract) */
      const c = eng.counters();
      const ls = $('[data-td-stat="loads"]');
      const fs = $('[data-td-stat="fmas"]');
      const ss = $('[data-td-stat="shared-reads"]');
      if (ls) ls.textContent = c.loads;
      if (fs) fs.textContent = c.fmas;
      if (ss) ss.textContent = c.sharedReads;

      /* grids */
      renderGrid(grids.map,     eng.mapState(),    'map');
      renderGrid(grids.threads, eng.threadGrid(),  'threads');
      renderGrid(grids.a,       eng.aWindow().cells, 'a');
      renderGrid(grids.as,      eng.asTile().cells,  'as');
      renderGrid(grids.bs,      eng.bsTile().cells,  'bs');
      renderGrid(grids.b,       eng.bWindow().cells, 'b');
      renderGrid(grids.c,       eng.cWindow().cells, 'c');

      /* view titles */
      const aw = eng.aWindow(), bw = eng.bWindow();
      const ast = eng.asTile(), bst = eng.bsTile(), cw = eng.cWindow();
      const ta = $('[data-mm-title="a"]');
      const tas = $('[data-mm-title="as"]');
      const tbs = $('[data-mm-title="bs"]');
      const tb = $('[data-mm-title="b"]');
      const tc = $('[data-mm-title="c"]');
      if (ta) ta.textContent = aw.title;
      if (tas) tas.textContent = ast.title;
      if (tbs) tbs.textContent = bst.title;
      if (tb) tb.textContent = bw.title;
      if (tc) tc.textContent = cw.title;

      /* phase ribbon + product chips */
      renderPhases(phasesEl, eng.phaseRibbon());
      const pc = eng.productChips();
      renderChips(chipsEl, pc.chips);
      if (chipLabEl) chipLabEl.textContent = pc.label;

      /* formula + cval */
      if (formulaEl) formulaEl.textContent = eng.formula();
      if (cvalEl)    cvalEl.textContent = matmulFmt(eng.cvalNow());

      /* traffic meters */
      if (ttBar) ttBar.style.width = c.threadTrafficBarPct;
      if (ttNum) ttNum.textContent = c.threadTrafficNum;
      if (tmBar) tmBar.style.width = c.matrixTrafficBarPct;
      if (tmNum) tmNum.textContent = c.matrixTrafficNum;

      /* vars + narration + cvalout */
      if (varsEl)    varsEl.innerHTML = eng.varsStrip();
      if (narrEl)    narrEl.innerHTML = eng.narration();
      if (cvalOutEl) cvalOutEl.innerHTML = eng.cvalOut();

      /* kernel-region live highlight */
      const region = regionFor(eng.state.sub);
      document.dispatchEvent(new CustomEvent('mm-region', { detail: { region } }));
    }

    /* ----- transport ----- */
    function stop() {
      playing = false;
      if (timer) { clearInterval(timer); timer = null; }
    }

    function play() {
      if (playing) return;
      if (ctx.reducedMotion) {
        /* reduced: jump phase-by-phase */
        if (eng.state.sub === 'done') return;
        eng.advanceToNextPhase();
        render();
        return;
      }
      playing = true;
      const v = speedSl ? parseInt(speedSl.value) : 5;
      const delay = 1400 - v * 125;
      timer = setInterval(() => {
        if (!eng.advance()) { stop(); return; }
        render();
      }, delay);
    }

    function step() {
      stop();
      eng.advance();
      render();
    }

    function stepPhase() {
      stop();
      eng.advanceToNextPhase();
      render();
    }

    function reset() {
      stop();
      eng.reset();
      render();
    }

    function runAll() {
      stop();
      eng.runAll();
      render();
    }

    function onScrub() {
      stop();
      const beat = parseInt(scrubber ? scrubber.value : '0');
      seekBeat(eng, beat);
      render();
    }

    function onSpeed() {
      if (!speedSl || !speedLbl) return;
      const v = parseInt(speedSl.value);
      const delay = 1400 - v * 125;
      speedLbl.textContent = (delay / 1000).toFixed(1) + 's';
    }

    /* ----- wire up buttons ----- */
    $$('[data-mm-action]').forEach(btn => {
      const act = btn.dataset.mmAction;
      btn.addEventListener('click', () => {
        if (act === 'play')       play();
        else if (act === 'step')  step();
        else if (act === 'step-phase') stepPhase();
        else if (act === 'reset') reset();
        else if (act === 'run-all') runAll();
      });
    });

    if (scrubber) scrubber.addEventListener('input', onScrub);
    if (speedSl)  speedSl.addEventListener('input', onSpeed);

    /* ----- grid clicks ----- */
    if (grids.map) {
      grids.map.addEventListener('click', e => {
        const cell = e.target.closest('.mm-cell');
        if (!cell) return;
        const idx = Array.from(cell.parentNode.children).indexOf(cell);
        const bx = idx % 10, by = Math.floor(idx / 10);
        stop();
        eng.setBlock(bx, by);
        render();
      });
    }
    if (grids.threads) {
      grids.threads.addEventListener('click', e => {
        const cell = e.target.closest('.mm-cell');
        if (!cell) return;
        const idx = Array.from(cell.parentNode.children).indexOf(cell);
        const ty = Math.floor(idx / 10), tx = idx % 10;
        stop();
        eng.setThread(ty, tx);
        render();
      });
    }

    /* ----- reduced-motion live re-check ----- */
    if (ctx.onMotionPref) {
      ctx.onMotionPref(() => {
        if (ctx.reducedMotion) stop();
      });
    }

    /* ----- initial render ----- */
    onSpeed();
    render();
  });

  /* ---------- flow-diagram (§5.2) ---------- */
  registerComponent('flow-diagram', (el, ctx) => {
    const choreo = trafficChoreo();
    const traces = {};
    const counters = {};
    let playing = false;
    let timer = null;
    let lastTick = {};

    el.querySelectorAll('[data-td-trace]').forEach(path => {
      const name = path.dataset.tdTrace;
      const isShared = name.includes('shared');
      const isNaive  = name.includes('naive');
      const color = isNaive ? PALETTE.red : PALETTE.cyan;
      const max = name === 'naive' ? choreo.naivePerPhase
                : isShared ? choreo.sharedPerPhase
                : choreo.tiledGlobalPerPhase;
      traces[name] = {
        path, max, count: 0,
        intervalMs: isShared ? choreo.durations.sharedMs : choreo.durations.dramMs,
        handle: packetStream({
          path,
          color,
          duration: isShared ? choreo.durations.sharedMs : choreo.durations.dramMs,
          reducedMotion: ctx.reducedMotion,
        })
      };
    });

    el.querySelectorAll('[data-td-stat]').forEach(s => {
      const key = s.dataset.tdStat;
      if (key.endsWith('-count')) counters[key] = s;
    });

    function updateCounters() {
      for (const [name, tr] of Object.entries(traces)) {
        const key = name + '-count';
        if (counters[key]) counters[key].textContent = tr.count;
      }
    }

    function tick() {
      const now = Date.now();
      let allDone = true;
      for (const [name, tr] of Object.entries(traces)) {
        if (tr.count < tr.max) {
          allDone = false;
          if (!lastTick[name] || now - lastTick[name] >= tr.intervalMs) {
            tr.handle.step(1);
            tr.count++;
            lastTick[name] = now;
          }
        }
      }
      updateCounters();
      if (allDone) stop();
    }

    function stop() {
      playing = false;
      if (timer) { clearInterval(timer); timer = null; }
    }

    function play() {
      if (playing) return;
      if (ctx.reducedMotion) {
        for (const tr of Object.values(traces)) {
          tr.count = tr.max;
          tr.handle.step(tr.max);
        }
        updateCounters();
        return;
      }
      playing = true;
      timer = setInterval(tick, 10);
    }

    function step() {
      stop();
      for (const tr of Object.values(traces)) {
        if (tr.count < tr.max) {
          tr.handle.step(1);
          tr.count++;
        }
      }
      updateCounters();
    }

    function reset() {
      stop();
      for (const tr of Object.values(traces)) {
        tr.count = 0;
        tr.handle.reset();
      }
      updateCounters();
    }

    el.querySelectorAll('[data-td-action]').forEach(btn => {
      const act = btn.dataset.tdAction;
      btn.addEventListener('click', () => {
        if (act === 'play')       play();
        else if (act === 'step')  step();
        else if (act === 'reset') reset();
      });
    });

    if (ctx.onMotionPref) {
      ctx.onMotionPref(() => {
        if (ctx.reducedMotion) stop();
      });
    }

    updateCounters();
  });

  /* ---------- silicon chips ---------- */
  registerComponent('silicon-chips', (el, ctx) => {
    el.querySelectorAll('[data-td-silicon]').forEach(a => {
      const link = siliconLink(a.dataset.tdSilicon);
      if (link) {
        a.href = link.href;
        a.textContent = link.label;
      }
    });
  });
}

/* ================================================================
   BOOT
   ================================================================ */

export function bootMatmulPage(opts = {}) {
  let reduced = opts.reducedMotion;
  if (typeof window !== 'undefined' && window.location) {
    const params = new URLSearchParams(window.location.search);
    if (params.get('reduced') === '1') reduced = true;
  }

  const page = initPage({ reducedMotion: reduced });
  registerMatmulComponents();
  if (typeof document !== 'undefined') fillContent(document);
  page.scanComponents(document);

  /* M1 entry-focus on each section */
  if (typeof document !== 'undefined') {
    document.querySelectorAll('section[data-td-section]').forEach(s => {
      focusIn(s, { reducedMotion: reduced });
    });
  }

  return page;
}
