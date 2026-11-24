/**
 * memory-page.js — runtime for memory.html (stream S-c).
 *
 * Registers the 2D components against the frozen engine/two-d core and the
 * DOM-free builders in memory-model.js. All prose flows through the content
 * module (via contentPath / prose-fill), all numbers through the sims (via
 * memory-model builders) — nothing is invented here (docs/2d-architecture §6).
 */

import { initPage, registerComponent } from './core.js';
import { focusIn, morph, packetStream } from './motion.js';
import { tracePath } from './svg.js';
import { siliconLink } from './deeplink.js';
import {
  fillTemplate,
  contentPath,
  pyramidLayers,
  pyramidWings,
  levelDetail,
  latencyBars,
  pyramidAxes,
  journeyLocations,
  journeyScenario,
  journeyNodes,
  COAL_PATTERN_ORDER,
  coalescingPattern,
  vmdCaseStudy,
  bankPattern,
  TRAFFIC_ERAS,
  trafficEraLabel,
  trafficPanel,
  scopeTable,
  heroContent,
} from './memory-model.js';
import { EXTRA, TRAFFIC_CALC, BANK_CONFLICT, NOTES } from '../data/memory-content.js';

/* ------------------------------------------------------------------ *
 * chapter progress bar
 * ------------------------------------------------------------------ */
registerComponent('chapter-progress', (el) => {
  const fill = el.querySelector('.two-d-progress-fill');
  if (!fill) return;
  const update = () => {
    const doc = document.documentElement;
    const max = doc.scrollHeight - doc.clientHeight;
    fill.style.width = (max > 0 ? (doc.scrollTop / max) * 100 : 0) + '%';
  };
  window.addEventListener('scroll', update, { passive: true });
  update();
});

/* ------------------------------------------------------------------ *
 * prose-fill: data-td-text → textContent, data-td-html → innerHTML
 * ------------------------------------------------------------------ */
registerComponent('prose-fill', (el) => {
  el.querySelectorAll('[data-td-text]').forEach((n) => {
    const s = contentPath(n.getAttribute('data-td-text'));
    if (s) n.textContent = s;
  });
  el.querySelectorAll('[data-td-html]').forEach((n) => {
    const s = contentPath(n.getAttribute('data-td-html'));
    if (s) n.innerHTML = s;
  });
});

/* ------------------------------------------------------------------ *
 * memory-pyramid — hero (compact ladder) + full (hierarchy map)
 * ------------------------------------------------------------------ */
const FLOOR_WIDTHS = { reg: 'two-d-mem-w-reg', shared: 'two-d-mem-w-shared', l2: 'two-d-mem-w-l2', global: 'two-d-mem-w-global' };

function buildFloor(key, name, caption, compact) {
  const div = document.createElement('div');
  div.className = 'two-d-pyramid-layer ' + (compact ? '' : FLOOR_WIDTHS[key]);
  div.dataset.tdLayer = key;
  div.setAttribute('role', 'button');
  div.setAttribute('tabindex', '0');
  div.innerHTML = `<span class="two-d-mem-layer-name">${name}</span><span class="two-d-mem-layer-cap">${caption}</span>`;
  return div;
}

function renderLevelDetail(cardEl, key) {
  const d = levelDetail(key);
  if (!d || !cardEl) return;
  const [lScope, lLife, lMgr, lLat] = d.fieldLabels;
  cardEl.innerHTML = `
    <strong class="two-d-sem-data">${d.name}</strong>
    <dl class="two-d-mem-field">
      <dt>${lScope}</dt><dd>${d.scope}</dd>
      <dt>${lLife}</dt><dd>${d.life}</dd>
      <dt>${lMgr}</dt><dd>${d.mgr}</dd>
      <dt>${lLat}</dt><dd>${d.latN}</dd>
    </dl>
    <p class="two-d-mem-level-desc">${d.desc}</p>
    <div class="two-d-mem-cap-chips">
      <span class="two-d-mem-chip-cap"><span class="lbl">${d.capLabels[0]}</span> ${d.capC}</span>
      <span class="two-d-mem-chip-cap"><span class="lbl">${d.capLabels[1]}</span> ${d.capM}</span>
    </div>
    ${key === 'reg' ? '<p class="two-d-mem-fwd small muted"><a href="hardware.html">the register file up close →</a></p>' : ''}`;
  morph(cardEl, 'level-' + key);
}

registerComponent('memory-pyramid', (el, ctx) => {
  const variant = el.getAttribute('data-td-variant') || 'full';

  /* --- hero variant: compact ladder, click → scroll to #hier --- */
  if (variant === 'hero') {
    const layers = pyramidLayers();
    layers.forEach((L) => {
      const floor = buildFloor(L.key, L.name, L.caption, true);
      floor.addEventListener('click', () => {
        const hier = document.getElementById('hier');
        if (hier) hier.scrollIntoView({ behavior: ctx.reducedMotion ? 'auto' : 'smooth' });
        window.dispatchEvent(new CustomEvent('td:pyramid-select', { detail: L.key }));
      });
      el.appendChild(floor);
    });
    return;
  }

  /* --- full variant: the hierarchy map --- */
  const layersBox = el.querySelector('[data-td-pyramid-layers]');
  const wingsBox = el.querySelector('[data-td-pyramid-wings]');
  const cardEl = el.querySelector('[data-td-level-card]');
  const chipsEl = el.querySelector('[data-td-pyramid-chips]');
  const barsBox = el.querySelector('[data-td-latency-bars]');
  const captionEl = el.querySelector('.two-d-mem-lat-caption');

  const select = (key) => {
    el.querySelectorAll('.two-d-pyramid-layer').forEach((n) => {
      n.classList.toggle('is-selected', n.dataset.tdLayer === key);
    });
    renderLevelDetail(cardEl, key);
    if (barsBox) {
      barsBox.querySelectorAll('.two-d-mem-lat-row').forEach((n) => {
        n.classList.toggle('is-active', n.dataset.key === key);
      });
    }
  };

  if (layersBox) {
    pyramidLayers().forEach((L) => {
      const floor = buildFloor(L.key, L.name, L.caption, false);
      floor.addEventListener('click', () => select(L.key));
      floor.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(L.key); }
      });
      layersBox.appendChild(floor);
    });
  }

  if (wingsBox) {
    pyramidWings().forEach((W) => {
      const w = document.createElement('div');
      w.className = 'two-d-mem-wing';
      w.innerHTML = `<strong>${W.name}</strong> — ${W.caption}`;
      wingsBox.appendChild(w);
    });
  }

  if (chipsEl) {
    const chips = [siliconLink('l2.slice'), siliconLink('hbm.stack')].filter(Boolean);
    chips.forEach((c) => {
      const a = document.createElement('a');
      a.className = 'two-d-silicon-chip';
      a.href = c.href;
      a.textContent = c.label;
      chipsEl.appendChild(a);
    });
  }

  if (barsBox) {
    const axes = pyramidAxes();
    const rows = latencyBars().map((b) => `
      <div class="two-d-mem-lat-row" data-key="${b.key}" title="${axes.latency}">
        <span class="two-d-mem-lat-label">${b.label}</span>
        <div class="two-d-mem-lat-track"><div class="two-d-mem-lat-fill" style="width:${b.pct}%"></div></div>
        <span class="two-d-mem-lat-cycles">${b.cycles}</span>
      </div>`);
    barsBox.innerHTML = rows.join('');
  }

  if (captionEl) {
    const s = contentPath('EXTRA.hierarchy.latencyCaption');
    if (s) captionEl.innerHTML = s;
  }

  window.addEventListener('td:pyramid-select', (e) => select(e.detail));
  select('reg');
});

/* ------------------------------------------------------------------ *
 * flow-diagram — journey variant (#jrn)
 * ------------------------------------------------------------------ */
const LEG_PATH = { 'sm→l1': 'sm-l1', 'l1→l2': 'l1-l2', 'l2→dram': 'l2-dram' };
const RET_PATH = { l1: 'ret-l1', l2: 'ret-l2', dram: 'ret-dram' };

function initJourneyDiagram(el, ctx) {
  const locationSel = el.querySelector('[data-td-location]');
  const coalBtns = el.querySelectorAll('[data-td-coal]');
  const estimateEl = el.querySelector('[data-td-estimate]');
  const txBadgeEl = el.querySelector('[data-td-tx-badge]');
  const counterEl = el.querySelector('[data-td-counter]');
  const narrEl = el.querySelector('[data-td-narration]');
  const playBtn = el.querySelector('[data-td-action="play"]');
  const stepBtn = el.querySelector('[data-td-action="step"]');
  const resetBtn = el.querySelector('[data-td-action="reset"]');

  const paths = {};
  el.querySelectorAll('path[data-td-trace]').forEach((p) => { paths[p.dataset.tdTrace] = p; });
  const nodes = {};
  el.querySelectorAll('[data-td-node]').forEach((g) => {
    nodes[g.dataset.tdNode] = g;
    const t = g.querySelector('.two-d-mem-node-title');
    const c = g.querySelector('.two-d-mem-node-cap');
    if (t) t.textContent = '';
    if (c) c.textContent = '';
  });

  // node labels from content
  const nodeData = journeyNodes();
  ['sm', 'l1', 'l2', 'dram'].forEach((k, i) => {
    const g = nodes[k];
    if (!g || !nodeData[i]) return;
    const t = g.querySelector('.two-d-mem-node-title');
    const c = g.querySelector('.two-d-mem-node-cap');
    if (t) t.textContent = nodeData[i].title;
    if (c) c.textContent = nodeData[i].caption;
  });

  // location select options
  const locations = journeyLocations();
  if (locationSel) {
    locations.forEach((L) => {
      const o = document.createElement('option');
      o.value = L.key;
      o.textContent = L.label;
      if (L.isDefault) o.selected = true;
      locationSel.appendChild(o);
    });
  }

  // coalesced toggle labels
  coalBtns.forEach((btn) => {
    const on = btn.dataset.tdCoal === '1';
    btn.textContent = EXTRA.journey.coalescedLabels[on ? 0 : 1];
    btn.addEventListener('click', () => {
      coalBtns.forEach((b) => { b.classList.remove('is-on'); b.setAttribute('aria-pressed', 'false'); });
      btn.classList.add('is-on');
      btn.setAttribute('aria-pressed', 'true');
      refresh();
    });
  });

  let model = null;
  let legIdx = 0;
  let running = false;
  let stream = null;

  const currentCoal = () => {
    const onBtn = [...coalBtns].find((b) => b.classList.contains('is-on'));
    return onBtn ? onBtn.dataset.tdCoal === '1' : true;
  };

  const setCounter = (v) => { if (counterEl) counterEl.textContent = Math.round(v).toLocaleString('en-US'); };
  const setNarration = (html) => { if (narrEl) { narrEl.innerHTML = html; morph(narrEl, 'narr-' + Math.random().toString(36).slice(2, 6)); } };
  const litNode = (k, on) => { if (nodes[k]) nodes[k].classList.toggle('is-lit', !!on); };
  const hotPath = (k, on) => { if (paths[k]) paths[k].classList.toggle('is-hot', !!on); };

  function refresh() {
    disposeStream();
    legIdx = 0;
    running = false;
    const cachedKey = locationSel ? locationSel.value : 'dram';
    model = journeyScenario(cachedKey, currentCoal());
    if (estimateEl) estimateEl.textContent = model.estimate;
    if (txBadgeEl) { txBadgeEl.textContent = model.badge.text; txBadgeEl.className = 'badge ' + (model.badge.cls === 'ok' ? 'two-d-sem-compute' : 'two-d-sem-stall'); }
    setCounter(0);
    setNarration(model.narration.initial);
    Object.keys(nodes).forEach((k) => litNode(k, false));
    Object.keys(paths).forEach((k) => hotPath(k, false));
    if (playBtn) playBtn.textContent = '▶';
  }

  function disposeStream() {
    if (stream) { try { stream.dispose(); } catch (e) { /* noop */ } stream = null; }
  }

  function legTraceName(leg) { return LEG_PATH[leg.from + '→' + leg.to]; }

  function runLeg(i, onDone) {
    const leg = model.legs[i];
    const traceName = legTraceName(leg);
    const pathEl = paths[traceName];
    if (!pathEl) { onDone(); return; }
    const isDramLeg = leg.to === 'dram';
    litNode(leg.from, true);
    setNarration(leg.say);
    hotPath(traceName, true);
    const color = isDramLeg ? ctx.sem.stall : ctx.sem.data;
    stream = tracePath(pathEl, {
      color,
      duration: leg.dur,
      reducedMotion: ctx.reducedMotion,
      onTick: (t) => setCounter(leg.c0 + (leg.c1 - leg.c0) * t),
      onComplete: () => {
        litNode(leg.to, true);
        setNarration(leg.arrive);
        onDone();
      },
    });
    stream.play();
  }

  function runReturn(onDone) {
    const last = model.legs[model.legs.length - 1];
    const retName = RET_PATH[last.to];
    const pathEl = paths[retName];
    if (!pathEl) { onDone(); return; }
    hotPath(retName, true);
    stream = tracePath(pathEl, {
      color: ctx.sem.compute,
      duration: 900,
      reducedMotion: ctx.reducedMotion,
      onComplete: onDone,
    });
    stream.play();
  }

  function finishAll() {
    disposeStream();
    const last = model.legs[model.legs.length - 1];
    model.legs.forEach((leg) => {
      const tn = legTraceName(leg);
      hotPath(tn, true);
      litNode(leg.to, true);
    });
    setCounter(last.c1);
    const arrive = last.arrive;
    setNarration(arrive);
    hotPath(RET_PATH[last.to], true);
    legIdx = model.legs.length + 1;
    running = false;
    if (playBtn) playBtn.textContent = '▶';
  }

  function play() {
    if (running) return;
    if (legIdx >= model.legs.length) { refresh(); return; }
    running = true;
    if (playBtn) playBtn.textContent = EXTRA.journey.runLabels[1];
    if (ctx.reducedMotion) { finishAll(); return; }
    const stepNext = () => {
      if (legIdx < model.legs.length) {
        const i = legIdx++;
        runLeg(i, () => {
          if (legIdx >= model.legs.length) {
            runReturn(() => {
              running = false;
              if (playBtn) playBtn.textContent = EXTRA.journey.runLabels[2];
            });
          } else {
            stepNext();
          }
        });
      }
    };
    stepNext();
  }

  function step() {
    if (running) { disposeStream(); running = false; }
    if (!model || legIdx >= model.legs.length) return;
    const leg = model.legs[legIdx++];
    const tn = legTraceName(leg);
    litNode(leg.from, true);
    litNode(leg.to, true);
    hotPath(tn, true);
    setCounter(leg.c1);
    setNarration(leg.arrive);
    if (legIdx >= model.legs.length) {
      hotPath(RET_PATH[leg.to], true);
      if (playBtn) playBtn.textContent = EXTRA.journey.runLabels[2];
    }
  }

  if (playBtn) playBtn.addEventListener('click', play);
  if (stepBtn) stepBtn.addEventListener('click', step);
  if (resetBtn) resetBtn.addEventListener('click', refresh);
  if (locationSel) locationSel.addEventListener('change', refresh);

  // mid-session reduced-motion toggle: cut running anims to end state
  ctx.onMotionPref((reduced) => {
    if (reduced && running) { finishAll(); }
  });

  // start with the default coalesced button lit
  const defaultCoal = [...coalBtns].find((b) => b.dataset.tdCoal === '1');
  if (defaultCoal) { defaultCoal.classList.add('is-on'); }

  refresh();
}

/* ------------------------------------------------------------------ *
 * flow-diagram — traffic variant (#traffic): packet lanes
 * ------------------------------------------------------------------ */
function initTrafficDiagram(el, ctx) {
  const playBtn = el.querySelector('[data-td-action="play"]');
  const resetBtn = el.querySelector('[data-td-action="reset"]');
  const laneNaive = el.querySelector('path[data-td-trace="lane-naive"]');
  const laneTiled = el.querySelector('path[data-td-trace="lane-tiled"]');
  const labelNaive = el.querySelector('[data-td-lane-naive]');
  const labelTiled = el.querySelector('[data-td-lane-tiled]');

  const streams = [];
  const timers = [];

  function disposeAll() {
    streams.forEach((s) => { try { s.dispose(); } catch (e) { /* noop */ } });
    streams.length = 0;
    timers.forEach((t) => clearTimeout(t));
    timers.length = 0;
  }

  function updateLabels() {
    const n = parseInt(document.querySelector('[data-td-n]')?.value || '100', 10);
    const t = parseInt(document.querySelector('[data-td-t]')?.value || '10', 10);
    const panel = trafficPanel(n, t, 'g80');
    if (labelNaive) labelNaive.textContent = `naive: ${panel.naiveText} loads`;
    if (labelTiled) labelTiled.textContent = `tiled: ${panel.tiledText} loads`;
  }

  function play() {
    disposeAll();
    updateLabels();
    const t = parseInt(document.querySelector('[data-td-t]')?.value || '10', 10);
    const naivePackets = Math.min(t, 10);
    const makeWave = (path, color, count, baseDur, stagger) => {
      if (!path) return;
      for (let i = 0; i < count; i++) {
        const s = packetStream({ path, color, duration: baseDur, reducedMotion: ctx.reducedMotion });
        streams.push(s);
        const delay = i * stagger;
        if (delay > 0) {
          timers.push(setTimeout(() => s.play(), delay));
        } else {
          s.play();
        }
      }
    };
    makeWave(laneNaive, ctx.sem.stall, naivePackets, 1800, 140);
    makeWave(laneTiled, ctx.sem.data, 1, 1800, 0);
  }

  if (playBtn) playBtn.addEventListener('click', play);
  if (resetBtn) resetBtn.addEventListener('click', disposeAll);
  ctx.onMotionPref((reduced) => { if (reduced) disposeAll(); });
  updateLabels();
}

registerComponent('flow-diagram', (el, ctx) => {
  const variant = el.getAttribute('data-td-variant') || 'journey';
  if (variant === 'traffic') initTrafficDiagram(el, ctx);
  else initJourneyDiagram(el, ctx);
});

/* ------------------------------------------------------------------ *
 * transaction-merge — coalescing variant (#coal)
 * ------------------------------------------------------------------ */
function renderCoalescingStage(stageEl, model, ctx) {
  if (!stageEl) return;
  if (model.key === 'scattered') {
    stageEl.innerHTML = `
      <p class="two-d-caption">${model.zoomNote}</p>
      <div class="two-d-mem-sc-grid">
        ${model.segments.slice(0, model.segmentsShown).map((seg) => `
          <div class="two-d-mem-sc-card">
            <div class="two-d-mem-sc-header">${seg.headerText}</div>
            <div class="two-d-mem-sc-strip">
              ${seg.words.map((w) => `<span class="two-d-mem-sc-cell is-${w.state}"></span>`).join('')}
            </div>
          </div>`).join('')}
      </div>
      <p class="two-d-caption">${model.trailingNote}</p>`;
  } else {
    stageEl.innerHTML = model.segments.map((seg) => `
      <div class="two-d-mem-seg">
        <div class="two-d-mem-seg-header">
          <span class="two-d-mem-seg-addr">${seg.headerMono || seg.addr}</span>
          <span class="two-d-mem-seg-status">${seg.statusText}</span>
        </div>
        <div class="two-d-mem-words">
          ${seg.words.map((w) => `<span class="two-d-mem-word is-${w.state}" title="${w.title}">${w.state === 'req' ? w.label : ''}</span>`).join('')}
        </div>
      </div>`).join('');
  }
  morph(stageEl, 'pattern-' + model.key);
}

function initCoalescing(el, ctx) {
  const patternsBox = el.querySelector('[data-td-patterns]');
  const statsBox = el.querySelector('[data-td-stats]');
  const utilEl = el.querySelector('[data-td-util]');
  const stageEl = el.querySelector('[data-td-stage]');
  const legendEl = el.querySelector('[data-td-legend]');
  const playBtn = el.querySelector('[data-td-action="play"]');
  const stepBtn = el.querySelector('[data-td-action="step"]');
  const resetBtn = el.querySelector('[data-td-action="reset"]');

  const labels = EXTRA.coalescing.statLabels;
  let model = coalescingPattern('consecutive');
  let stepIdx = 0;

  const statName = (i) => ['transactions', 'fetched', 'wanted', 'util'][i];

  if (statsBox) {
    statsBox.innerHTML = labels.slice(0, 4).map((lab, i) => `
      <div class="two-d-stat-card">
        <div class="two-d-stat-label">${lab}</div>
        <div class="two-d-stat-value" data-td-stat="${statName(i)}"></div>
      </div>`).join('') + `
      <div class="two-d-stat-card">
        <div class="two-d-stat-label">${labels[4]}</div>
        <div class="two-d-stat-value" data-td-stat="utilPct"></div>
      </div>`;
  }

  if (legendEl) {
    legendEl.innerHTML = EXTRA.coalescing.legend.slice(0, 3).map((lab, i) =>
      `<span class="swatch is-${['req', 'waste', 'untouched'][i]}">${lab}</span>`).join('')
      + `<span class="two-d-caption">${EXTRA.coalescing.legend[3]}</span>`;
  }

  function apply(m) {
    model = m;
    stepIdx = 0;
    const set = (name, v) => {
      const n = statsBox && statsBox.querySelector(`[data-td-stat="${name}"]`);
      if (n) n.textContent = v;
    };
    set('transactions', m.transactionsText);
    set('fetched', m.fetchedText);
    set('wanted', m.wantedText);
    set('util', m.utilizationDisplay);
    set('utilPct', m.utilizationDisplay);
    if (utilEl) {
      utilEl.style.width = m.barWidthPct + '%';
      utilEl.className = 'two-d-mem-util-fill is-' + m.barColor;
    }
    renderCoalescingStage(stageEl, m, ctx);
    el.querySelectorAll('[data-td-pattern]').forEach((b) => {
      b.classList.toggle('is-on', b.dataset.tdPattern === m.key);
    });
  }

  if (patternsBox) {
    COAL_PATTERN_ORDER.forEach((key) => {
      const meta = coalescingPattern(key);
      const b = document.createElement('button');
      b.dataset.tdPattern = key;
      b.textContent = meta.name;
      b.addEventListener('click', () => apply(coalescingPattern(key)));
      patternsBox.appendChild(b);
    });
  }

  if (playBtn) playBtn.addEventListener('click', () => {
    const cells = stageEl ? stageEl.querySelectorAll('.two-d-mem-word.is-req, .two-d-mem-sc-cell.is-req') : [];
    cells.forEach((c, i) => {
      c.style.transition = 'none';
      c.style.opacity = '0';
      requestAnimationFrame(() => {
        c.style.transition = `opacity 200ms ease ${i * 18}ms`;
        c.style.opacity = '1';
        if (i === cells.length - 1) {
          setTimeout(() => cells.forEach((n) => { n.style.transition = ''; n.style.opacity = ''; }), i * 18 + 400);
        }
      });
    });
  });

  if (stepBtn) stepBtn.addEventListener('click', () => {
    const segs = stageEl ? stageEl.querySelectorAll('.two-d-mem-seg, .two-d-mem-sc-card') : [];
    if (!segs.length) return;
    segs.forEach((s) => s.classList.remove('is-selected'));
    const target = segs[Math.min(stepIdx, segs.length - 1)];
    if (target) {
      morph(target, 'seg-step');
      target.classList.add('is-selected');
      target.scrollIntoView({ block: 'nearest', behavior: ctx.reducedMotion ? 'auto' : 'smooth' });
    }
    stepIdx++;
  });

  if (resetBtn) resetBtn.addEventListener('click', () => {
    const segs = stageEl ? stageEl.querySelectorAll('.two-d-mem-seg, .two-d-mem-sc-card') : [];
    segs.forEach((s) => s.classList.remove('is-selected'));
    stepIdx = 0;
  });

  apply(coalescingPattern('consecutive'));
}

/* ------------------------------------------------------------------ *
 * transaction-merge — banks variant (#banks)
 * ------------------------------------------------------------------ */
function initBanks(el, ctx) {
  const stridesBox = el.querySelector('[data-td-strides]');
  const banksBox = el.querySelector('[data-td-banks]');
  const resultEl = el.querySelector('[data-td-result]');
  const siliconChipEl = el.querySelector('[data-td-silicon-chip]');
  const playBtn = el.querySelector('[data-td-action="play"]');
  const stepBtn = el.querySelector('[data-td-action="step"]');
  const resetBtn = el.querySelector('[data-td-action="reset"]');

  let model = bankPattern(1);
  let played = false;

  function render(m) {
    model = m;
    played = false;
    if (banksBox) {
      banksBox.innerHTML = m.cells.map((c) => `
        <div class="two-d-mem-bank ${c.cls.replace('bk ', '')}" title="${c.title}">
          <span class="bk-count">${c.display}</span>
          <span class="bk-num">${c.bank}</span>
        </div>`).join('');
      morph(banksBox, 'stride-' + m.stride);
    }
    if (resultEl) resultEl.innerHTML = m.resultText;
    el.querySelectorAll('[data-td-stride]').forEach((b) => {
      b.classList.toggle('is-on', parseInt(b.dataset.tdStride, 10) === m.stride);
    });
  }

  if (stridesBox) {
    [1, 2].forEach((stride, i) => {
      const b = document.createElement('button');
      b.dataset.tdStride = String(stride);
      b.textContent = EXTRA.sharedMemory.bankButtons[i];
      b.addEventListener('click', () => render(bankPattern(stride)));
      stridesBox.appendChild(b);
    });
  }

  if (siliconChipEl) {
    const link = siliconLink('sm.shared-mem-banks');
    if (link) {
      const a = document.createElement('a');
      a.className = 'two-d-silicon-chip';
      a.href = link.href;
      a.textContent = link.label;
      siliconChipEl.appendChild(a);
    }
  }

  if (playBtn) playBtn.addEventListener('click', () => {
    const cells = banksBox ? banksBox.querySelectorAll('.two-d-mem-bank') : [];
    cells.forEach((c, i) => {
      c.style.transition = 'none';
      c.classList.remove('is-lit');
      requestAnimationFrame(() => {
        c.style.transition = `opacity 200ms ease ${i * 12}ms, border-color 200ms ease ${i * 12}ms, box-shadow 200ms ease ${i * 12}ms`;
        c.classList.add('is-lit');
        if (i === cells.length - 1) {
          setTimeout(() => cells.forEach((n) => { n.style.transition = ''; }), i * 12 + 400);
        }
      });
    });
    played = true;
  });

  if (stepBtn) stepBtn.addEventListener('click', () => {
    const cells = banksBox ? banksBox.querySelectorAll('.two-d-mem-bank') : [];
    cells.forEach((c) => c.classList.toggle('is-lit', !c.classList.contains('is-lit')));
    played = !played;
  });

  if (resetBtn) resetBtn.addEventListener('click', () => {
    const cells = banksBox ? banksBox.querySelectorAll('.two-d-mem-bank') : [];
    cells.forEach((c) => c.classList.remove('is-lit'));
    played = false;
  });

  render(bankPattern(1));
}

registerComponent('transaction-merge', (el, ctx) => {
  const variant = el.getAttribute('data-td-variant') || 'coalescing';
  if (variant === 'banks') initBanks(el, ctx);
  else initCoalescing(el, ctx);
});

/* ------------------------------------------------------------------ *
 * stat-panel — traffic calculator (#traffic)
 * ------------------------------------------------------------------ */
registerComponent('stat-panel', (el, ctx) => {
  const nSlider = el.querySelector('[data-td-n]');
  const tSlider = el.querySelector('[data-td-t]');
  const eraSelect = el.querySelector('[data-td-era]');
  const nVal = el.querySelector('[data-td-n-val]');
  const tVal = el.querySelector('[data-td-t-val]');
  const cardsBox = el.querySelector('[data-td-cards]');
  const barsBox = el.querySelector('[data-td-bars]');
  const verdictEl = el.querySelector('[data-td-verdict]');
  const formulasEl = el.querySelector('[data-td-formulas]');

  const L = TRAFFIC_CALC.labels;
  const cardKeys = ['naive', 'tiled', 'reduction', 'perThread', 'cgma', 'shared'];
  const cardLabels = [L.globalFloatLoadsNaive, L.globalFloatLoadsTiled, L.trafficReduction, L.perThreadReads, L.cgmaRatio, L.sharedMemoryPerBlock];

  if (eraSelect) {
    TRAFFIC_ERAS.forEach((key) => {
      const o = document.createElement('option');
      o.value = key;
      o.textContent = trafficEraLabel(key);
      if (key === 'g80') o.selected = true;
      eraSelect.appendChild(o);
    });
  }

  if (cardsBox) {
    cardsBox.innerHTML = cardKeys.map((k, i) => `
      <div class="two-d-stat-card">
        <div class="two-d-stat-label">${cardLabels[i]}</div>
        <div class="two-d-stat-value" data-td-card="${k}"></div>
      </div>`).join('');
  }

  if (barsBox) {
    const bars = [
      { key: 'memN', label: L.dramTimeNaive, cls: 'is-red' },
      { key: 'memT', label: L.dramTimeTiled, cls: 'is-cyan' },
      { key: 'comp', label: L.pureComputeTime, cls: 'is-green' },
    ];
    barsBox.innerHTML = bars.map((b) => `
      <div class="two-d-mem-bar-row">
        <span class="two-d-mem-bar-label">${b.label}</span>
        <div class="two-d-mem-bar-track"><div class="two-d-mem-bar-fill ${b.cls}" data-td-bar="${b.key}"></div></div>
        <span class="two-d-mem-bar-val" data-td-bar-val="${b.key}"></span>
      </div>`).join('');
  }

  if (formulasEl) {
    const f = L.formulas;
    formulasEl.innerHTML = `Formulas: naive loads = <code>${f.naiveLoads}</code> · tiled loads = <code>${f.tiledLoads}</code> · per-thread reads = <code>${f.perThreadReads}</code> · shared = <code>${f.sharedBytes}</code>`;
  }

  function update() {
    const n = nSlider ? parseInt(nSlider.value, 10) : 100;
    const t = tSlider ? parseInt(tSlider.value, 10) : 10;
    const era = eraSelect ? eraSelect.value : 'g80';
    const p = trafficPanel(n, t, era);
    if (nVal) nVal.textContent = n;
    if (tVal) tVal.textContent = t;
    const set = (k, v) => {
      const node = cardsBox && cardsBox.querySelector(`[data-td-card="${k}"]`);
      if (node) node.textContent = v;
    };
    set('naive', p.naiveText);
    set('tiled', p.tiledText);
    set('reduction', p.reductionText);
    set('perThread', p.perThreadText);
    set('cgma', p.cgmaText);
    set('shared', p.sharedText);
    const sharedNode = cardsBox && cardsBox.querySelector('[data-td-card="shared"]');
    if (sharedNode) sharedNode.classList.toggle('two-d-sem-stall', !!p.tooBig);
    ['memN', 'memT', 'comp'].forEach((k) => {
      const bar = barsBox && barsBox.querySelector(`[data-td-bar="${k}"]`);
      const val = barsBox && barsBox.querySelector(`[data-td-bar-val="${k}"]`);
      if (bar) bar.style.width = p.barPcts[k] + '%';
      if (val) val.textContent = p.times[k];
    });
    if (verdictEl) verdictEl.innerHTML = p.verdict;
  }

  if (nSlider) nSlider.addEventListener('input', update);
  if (tSlider) tSlider.addEventListener('input', update);
  if (eraSelect) eraSelect.addEventListener('change', update);
  update();
});

/* ------------------------------------------------------------------ *
 * scope-table (#scope)
 * ------------------------------------------------------------------ */
registerComponent('scope-table', (el) => {
  const t = scopeTable();
  const table = document.createElement('table');
  table.className = 'two-d-mem-scope-table';
  table.innerHTML = `
    <thead><tr>${t.headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead>
    <tbody>
      ${t.rows.map((r) => `<tr><td>${r.level}</td><td>${r.scope}</td><td>${r.lifetime}</td><td>${r.latency}</td><td>${r.managedBy}</td></tr>`).join('')}
    </tbody>`;
  el.appendChild(table);
});

/* ------------------------------------------------------------------ *
 * boot
 * ------------------------------------------------------------------ */
const page = initPage();
page.scanComponents();

// hero stats (direct — no data-td component attribute on purpose)
{
  const statsBox = document.querySelector('[data-td-hero-stats]');
  if (statsBox) {
    const hero = heroContent();
    statsBox.innerHTML = hero.stats.map((s) => `
      <div class="two-d-stat-card">
        <div class="two-d-stat-value">${s.value}</div>
        <div class="two-d-stat-label">${s.label}</div>
      </div>`).join('');
  }
}

// document title from the content module
{
  const hero = heroContent();
  if (hero.pageTitle) document.title = hero.pageTitle;
}

// M1 scroll reveals
document.querySelectorAll('[data-td-reveal]').forEach((n) => {
  focusIn(n, { reducedMotion: page.reducedMotion });
});
