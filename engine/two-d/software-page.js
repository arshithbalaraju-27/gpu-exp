/* Page composition and DOM adapters for the software chapter. Node-safe by contract. */

import {
  ANN,
  chapterContent,
  computeGrid,
  sectionNarrative,
  siliconTopics,
  vectorStorageBytes,
} from './software-model.js';
import { initPage } from './core.js';
import { focusIn, layoutShift, morph } from './motion.js';
import { initFlowDiagram } from './software-flows.js';
import {
  GRID_DEFAULTS, DIM_MIN, DIM_MAX, FOCUS1D, FOCUS2D,
  applyMode, blockTooltip, clickBlock, clickThread, gameBoxTexts,
  INITIAL_NARRATION, newGame, onConfigChange, restartNarration,
  setModeEffects, startGame, threadTooltip,
} from '../sim/grid-math.js';

const { extra: X, qualifiers: QUALIFIERS, builtins: BUILTINS, limits: LIMITS } = chapterContent();
const HEADINGS = {
  hero: X[1], anatomy: X[17], pipeline: X[33], qualifiers: X[64],
  grid: X[76], spmd: X[93], sequence: X[99],
};
const FOLD_LABELS = {
  source: 'Source', hierarchy: 'Grid / block', quote: 'Chapter 3',
  distinction: 'SPMD / SIMD', modern: X[96], memories: 'Host / device', busTax: X[15],
};

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function htmlElement(tag, className, html) {
  const node = element(tag, className);
  node.innerHTML = html;
  return node;
}

function renderNarrative() {
  document.title = X[0];
  const footer = document.querySelector('[data-footer]');
  if (footer) footer.innerHTML = X[104];
  for (const [section, entries] of Object.entries(sectionNarrative())) {
    const root = document.querySelector(`[data-td-copy="${section}"]`);
    if (!root) continue;
    const heading = root.querySelector(`[data-heading="${section}"]`);
    if (heading) heading.innerHTML = HEADINGS[section];
    const mount = root.querySelector('[data-section-copy]');
    if (!mount) continue;
    for (const entry of entries) {
      if (entry.role === 'heroLead' || entry.role === 'sectionLead' || entry.kind === 'clickThrough' || entry.kind === 'forwardPointer') {
        const copy = htmlElement('p', entry.role === 'heroLead' || entry.role === 'sectionLead' ? 'two-d-lead' : 'software-click-through', entry.html);
        copy.dataset.copyRole = entry.role;
        copy.dataset.copySlot = entry.slot;
        mount.appendChild(copy);
      } else {
        const details = element('details', 'software-fold');
        if (entry.slot === 'source' || entry.slot === 'hierarchy') details.open = true;
        const summary = element('summary', '', FOLD_LABELS[entry.slot] || 'Details');
        const body = htmlElement('div', 'software-fold-body', entry.html);
        body.dataset.copyRole = entry.role;
        body.dataset.copySlot = entry.slot;
        details.append(summary, body);
        mount.appendChild(details);
      }
    }
  }
}

function initChapterProgress(el) {
  el.classList.add('two-d-progress-bar');
  const fill = element('div', 'two-d-progress-fill');
  el.appendChild(fill);
  let queued = false;
  const update = () => {
    const available = document.documentElement.scrollHeight - window.innerHeight;
    const progress = available > 0 ? Math.min(1, Math.max(0, window.scrollY / available)) : 1;
    fill.style.width = `${progress * 100}%`;
    queued = false;
  };
  window.addEventListener('scroll', () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(update);
  }, { passive: true });
  window.addEventListener('resize', update, { passive: true });
  update();
}

const LEGEND_KEYS = ['cm', 'h2d', 'launch', 'd2h', 'free', 'gq'];

function initProgramAnnotations(el, ctx) {
  el.classList.add('software-annotated');
  const code = element('div', 'software-code-list');
  code.setAttribute('aria-label', ANN.gq.t);
  const detail = element('article', 'two-d-anno-card software-annotation-detail');
  detail.setAttribute('aria-live', 'polite');
  const buttons = new Map();

  function select(key) {
    const annotation = ANN[key];
    for (const [name, button] of buttons) {
      const active = name === key;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    detail.replaceChildren();
    const badge = element('span', `software-badge software-badge--${annotation.cls}`, annotation.tag);
    const title = element('h3', '', annotation.t);
    const description = htmlElement('p', '', annotation.d);
    detail.append(badge, title, description);
    morph(detail, `annotation-${key}`, { reducedMotion: ctx.reducedMotion });
  }

  for (const [key, annotation] of Object.entries(ANN)) {
    const button = element('button', `software-code-region software-code-region--${annotation.cls}`);
    button.type = 'button';
    button.dataset.key = key;
    button.setAttribute('aria-pressed', 'false');
    const source = element('code', '', annotation.code);
    button.appendChild(source);
    button.addEventListener('click', () => select(key));
    button.addEventListener('mouseenter', () => select(key));
    button.addEventListener('focus', () => select(key));
    buttons.set(key, button);
    code.appendChild(button);
  }

  const legend = element('div', 'software-api-legend');
  legend.appendChild(element('h3', '', X[20]));
  for (let index = 0; index < LEGEND_KEYS.length; index++) {
    const button = element('button', 'software-api-item');
    button.type = 'button';
    button.append(htmlElement('code', '', X[21 + index * 2]), htmlElement('span', '', X[22 + index * 2]));
    button.addEventListener('click', () => select(LEGEND_KEYS[index]));
    legend.appendChild(button);
  }
  el.append(code, detail, legend);
  select('launch');
}

function initQualifierAnnotations(el, ctx) {
  const list = element('div', 'software-qualifiers');
  for (const qualifier of QUALIFIERS) {
    const details = element('details', 'two-d-anno-card software-qualifier');
    const summary = element('summary', '', qualifier.qualifier);
    const body = element('div', 'software-qualifier-body');
    const runs = htmlElement('p', '', qualifier.runsOn);
    const callable = htmlElement('p', '', qualifier.callableFrom);
    const rules = htmlElement('p', '', qualifier.rules);
    runs.dataset.qualifierRole = 'runs-on';
    callable.dataset.qualifierRole = 'callable-from';
    body.append(runs, callable, rules);
    details.append(summary, body);
    details.addEventListener('toggle', () => morph(details, details.open ? 'open' : 'closed', { reducedMotion: ctx.reducedMotion }));
    list.appendChild(details);
  }
  el.appendChild(list);
}

function initAnnotatedCode(el, ctx) {
  if (el.dataset.source === 'qualifiers') initQualifierAnnotations(el, ctx);
  else initProgramAnnotations(el, ctx);
}

function initCodeFragment(el) {
  if (el.dataset.fragment === 'launch') {
    const fragment = element('section', 'software-code-fragment');
    fragment.appendChild(htmlElement('h3', 'two-d-h2', X[66]));
    fragment.appendChild(htmlElement('pre', 'software-launch-code', X[68]));
    const list = element('dl', 'software-launch-parts');
    for (let index = 69; index <= 72; index++) {
      list.appendChild(htmlElement('div', 'two-d-anno-card', X[index]));
    }
    fragment.appendChild(list);
    const dimTitle = htmlElement('h3', 'two-d-h2', X[73]);
    const dimCode = htmlElement('pre', 'software-launch-code', X[74]);
    const dimDescription = htmlElement('p', '', X[75]);
    fragment.append(dimTitle, dimCode, dimDescription);
    el.appendChild(fragment);
    return;
  }
  const fragment = element('section', 'software-code-fragment');
  fragment.appendChild(element('pre', 'software-launch-code', ANN.idx.code));
  const table = element('div', 'software-builtins');
  for (const builtin of BUILTINS) {
    const row = element('div', 'two-d-anno-card software-builtin');
    row.append(element('code', '', builtin.name), element('span', 'software-badge', builtin.type), htmlElement('p', '', builtin.description));
    table.appendChild(row);
  }
  fragment.appendChild(table);
  el.appendChild(fragment);
}

const gridStore = {
  state: { ...GRID_DEFAULTS },
  game: newGame(),
  selected: { bx: 0, by: 0 },
  challengeSelection: null,
  narration: INITIAL_NARRATION,
  prefer42: true,
  listeners: new Set(),
  emit() { for (const listener of this.listeners) listener(this); },
  subscribe(listener) { this.listeners.add(listener); listener(this); return () => this.listeners.delete(listener); },
};

function stat(label) {
  const card = element('div', 'two-d-stat-card');
  const name = element('div', 'two-d-stat-label', label);
  const value = element('div', 'two-d-stat-value');
  card.append(name, value);
  return { card, value };
}

function initStatPanel(el) {
  const stats = {
    blocks: stat('gridDim'), threads: stat('blockDim'), total: stat('total threads'), bytes: stat('vector storage'),
  };
  const grid = element('div', 'two-d-stats');
  Object.values(stats).forEach(({ card }) => grid.appendChild(card));
  const formula = element('code', 'software-grid-formula');
  const focus = element('div', 'software-grid-focus');
  const limitDetails = element('details', 'software-fold software-limits');
  limitDetails.appendChild(element('summary', '', 'Limits'));
  const limitList = element('ul', '');
  LIMITS.forEach((limit) => limitList.appendChild(htmlElement('li', '', limit)));
  limitDetails.appendChild(limitList);
  el.append(grid, formula, focus, limitDetails);
  gridStore.subscribe((store) => {
    const { panel } = computeGrid(store.state);
    stats.blocks.value.textContent = panel.blocksText;
    stats.threads.value.textContent = panel.threadsPerBlockText;
    stats.total.value.textContent = panel.totalText;
    stats.bytes.value.textContent = `${vectorStorageBytes(store.state)} bytes`;
    formula.innerHTML = panel.formulaHtml;
    focus.replaceChildren();
    const focused = panel.focus.outside ? element('p', 'software-outside', panel.focus.text) : htmlElement('p', '', panel.focus.html);
    focus.appendChild(focused);
  });
}

function slider(name, value) {
  const label = element('label', 'software-slider');
  const title = element('span', '', name);
  const output = element('output', '', value);
  const input = element('input');
  input.type = 'range';
  input.min = String(DIM_MIN);
  input.max = String(DIM_MAX);
  input.step = '1';
  input.value = String(value);
  input.dataset.dim = name;
  input.setAttribute('aria-label', name);
  label.append(title, output, input);
  return label;
}

function initGridConfigurator(el, ctx) {
  el.classList.add('software-configurator');
  const modes = element('div', 'two-d-pattern-selector software-grid-modes');
  const controls = element('div', 'software-grid-controls');
  const scroller = element('div', 'software-grid-scroller');
  const blocks = element('div', 'software-grid');
  const inspector = element('section', 'software-thread-inspector');
  const inspectorTitle = element('h3', 'two-d-h2');
  const threads = element('div', 'software-threads');
  const challenge = element('section', 'two-d-quiz-card software-challenge');
  const target = element('strong', 'software-challenge-target');
  const phase = element('p', 'software-challenge-phase');
  const challengeButton = element('button', 'two-d-quiz-opt');
  const narration = element('p', 'software-grid-narration');
  challengeButton.type = 'button';
  challengeButton.dataset.action = 'challenge';
  narration.setAttribute('aria-live', 'polite');
  scroller.appendChild(blocks);
  inspector.append(inspectorTitle, threads);
  challenge.append(target, phase, challengeButton);
  el.append(modes, controls, scroller, inspector, challenge, narration);

  modes.append(...[['1d', X[79]], ['2d', X[80]]].map(([mode, label]) => {
    const button = element('button', '', label);
    button.type = 'button';
    button.dataset.mode = mode;
    return button;
  }));

  function render(store) {
    const state = store.state;
    const model = computeGrid(state).grid;
    for (const button of modes.querySelectorAll('[data-mode]')) {
      const active = button.dataset.mode === state.mode;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    }
    controls.replaceChildren(
      slider('gridDim.x', state.gx), slider('gridDim.y', state.gy),
      slider('blockDim.x', state.bx), slider('blockDim.y', state.by),
    );
    controls.querySelector('[data-dim="gridDim.y"]').disabled = state.mode === '1d';
    controls.querySelector('[data-dim="blockDim.y"]').disabled = state.mode === '1d';

    blocks.replaceChildren();
    blocks.style.gridTemplateColumns = model.columns;
    blocks.dataset.mode = state.mode;
    for (const block of model.blocks) {
      const selected = store.selected && store.selected.bx === block.bx && store.selected.by === block.by;
      const challenged = store.challengeSelection && store.challengeSelection.bx === block.bx && store.challengeSelection.by === block.by;
      const button = element('button', 'software-block');
      button.type = 'button';
      button.dataset.bx = block.bx;
      button.dataset.by = block.by;
      button.title = blockTooltip(state, block.bx, block.by);
      button.setAttribute('aria-label', button.title);
      button.classList.toggle('is-selected', selected);
      button.classList.toggle('is-challenged', challenged);
      const label = element('span', 'software-block-label', block.label);
      const miniature = element('span', 'software-miniature');
      miniature.style.gridTemplateColumns = block.threadColumns;
      for (const thread of block.threads) {
        const dot = element('span', 'software-mini-thread');
        dot.classList.toggle('is-focus', thread.focus);
        miniature.appendChild(dot);
      }
      button.append(label, miniature);
      blocks.appendChild(button);
    }

    const selectedBlock = model.blocks.find((block) => store.selected && block.bx === store.selected.bx && block.by === store.selected.by) || model.blocks[0];
    store.selected = { bx: selectedBlock.bx, by: selectedBlock.by };
    inspectorTitle.textContent = selectedBlock.label;
    threads.replaceChildren();
    threads.style.gridTemplateColumns = selectedBlock.threadColumns;
    for (const thread of selectedBlock.threads) {
      const button = element('button', 'software-thread', `${thread.tx}${state.mode === '2d' ? `,${thread.ty}` : ''}`);
      button.type = 'button';
      button.dataset.tx = thread.tx;
      button.dataset.ty = thread.ty;
      button.dataset.bx = selectedBlock.bx;
      button.dataset.by = selectedBlock.by;
      button.title = threadTooltip(state, selectedBlock.bx, selectedBlock.by, thread.tx, thread.ty);
      button.setAttribute('aria-label', button.title);
      button.classList.toggle('is-focus', thread.focus);
      threads.appendChild(button);
    }
    const gameText = gameBoxTexts(state, store.game);
    target.textContent = gameText.targetText;
    phase.textContent = gameText.phaseText;
    challengeButton.textContent = gameText.buttonText;
    narration.innerHTML = store.narration;
  }

  el.addEventListener('input', (event) => {
    const input = event.target.closest('[data-dim]');
    if (!input) return;
    const key = { 'gridDim.x': 'gx', 'gridDim.y': 'gy', 'blockDim.x': 'bx', 'blockDim.y': 'by' }[input.dataset.dim];
    gridStore.state = { ...gridStore.state, [key]: Number(input.value) };
    const change = onConfigChange(gridStore.state, gridStore.game);
    if (change) gridStore.narration = change.narration;
    gridStore.challengeSelection = null;
    gridStore.emit();
  });

  el.addEventListener('click', (event) => {
    const modeButton = event.target.closest('button[data-mode]');
    if (modeButton) {
      const mode = modeButton.dataset.mode;
      gridStore.state = applyMode(gridStore.state, mode);
      const effects = setModeEffects(mode);
      gridStore.game = { ...effects.game, tries: 0 };
      gridStore.narration = effects.narration;
      gridStore.challengeSelection = null;
      gridStore.selected = mode === '1d' ? { bx: Math.floor(FOCUS1D / gridStore.state.bx), by: 0 } : { bx: Math.floor(FOCUS2D.c / gridStore.state.bx), by: Math.floor(FOCUS2D.r / gridStore.state.by) };
      gridStore.emit();
      layoutShift(blocks, `software-grid--${mode}`, { reducedMotion: ctx.reducedMotion });
      return;
    }
    if (event.target.closest('[data-action="challenge"]')) {
      if (!gridStore.game.active || gridStore.game.phase === 'done') {
        const result = startGame(gridStore.state, gridStore.game, gridStore.prefer42);
        gridStore.prefer42 = false;
        gridStore.narration = result.narration;
      } else {
        gridStore.narration = restartNarration(gridStore.state, gridStore.game).narration;
      }
      gridStore.challengeSelection = null;
      gridStore.emit();
      return;
    }
    const thread = event.target.closest('.software-thread');
    if (thread) {
      const bx = Number(thread.dataset.bx), by = Number(thread.dataset.by);
      const tx = Number(thread.dataset.tx), ty = Number(thread.dataset.ty);
      if (gridStore.game.active && gridStore.game.phase === 'thread') {
        const inSelected = !!gridStore.challengeSelection && gridStore.challengeSelection.bx === bx && gridStore.challengeSelection.by === by;
        const result = clickThread(gridStore.state, gridStore.game, inSelected, tx, ty);
        if (result) gridStore.narration = result.narration;
      } else {
        gridStore.selected = { bx, by };
        gridStore.narration = threadTooltip(gridStore.state, bx, by, tx, ty);
      }
      gridStore.emit();
      return;
    }
    const block = event.target.closest('.software-block');
    if (block) {
      const bx = Number(block.dataset.bx), by = Number(block.dataset.by);
      if (gridStore.game.active && gridStore.game.phase === 'block') {
        const result = clickBlock(gridStore.state, gridStore.game, bx, by);
        if (result) {
          gridStore.narration = result.narration;
          if (result.sel) {
            gridStore.challengeSelection = { bx, by };
            gridStore.selected = { bx, by };
          }
        }
      } else {
        gridStore.selected = { bx, by };
        gridStore.narration = blockTooltip(gridStore.state, bx, by);
      }
      gridStore.emit();
    }
  });

  function preview(event) {
    const targetElement = event.target.closest('.software-block, .software-thread');
    if (!targetElement || (gridStore.game.active && gridStore.game.phase !== 'done')) return;
    narration.textContent = targetElement.title;
  }
  el.addEventListener('pointerover', preview);
  el.addEventListener('focusin', preview);
  gridStore.subscribe(render);
}

/** Bind a component to the live PageHandle, not initPage's internal snapshot. */
export function motionContext(page, ctx) {
  return {
    palette: ctx.palette,
    sem: ctx.sem,
    dim: ctx.dim,
    get reducedMotion() { return !!page.reducedMotion; },
    onMotionPref(callback) { return page.onMotionPref(callback); },
  };
}

export function registerSoftwareComponents(page) {
  page.registerComponent('chapter-progress', initChapterProgress);
  page.registerComponent('annotated-code', initAnnotatedCode);
  page.registerComponent('flow-diagram', (el, ctx) => initFlowDiagram(el, motionContext(page, ctx)));
  page.registerComponent('stat-panel', initStatPanel);
  page.registerComponent('code-fragment', initCodeFragment);
  page.registerComponent('grid-configurator', initGridConfigurator);
}

export function startSoftwarePage() {
  renderNarrative();
  const links = document.querySelector('[data-silicon-links]');
  for (const topic of Object.values(siliconTopics())) {
    const link = element('a', 'two-d-silicon-chip', 'See it on silicon');
    link.href = topic.href;
    link.dataset.topic = topic.href.split('=')[1];
    link.setAttribute('aria-label', `${topic.label}: ${link.dataset.topic}`);
    links.appendChild(link);
  }
  const page = initPage();
  registerSoftwareComponents(page);
  page.scanComponents();
  for (const region of document.querySelectorAll('.software-section-header, .software-wide-zone, .software-hero > .two-d-wide')) {
    focusIn(region, { reducedMotion: page.reducedMotion, threshold: 0.08 });
  }
  return page;
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startSoftwarePage, { once: true });
  else startSoftwarePage();
}
