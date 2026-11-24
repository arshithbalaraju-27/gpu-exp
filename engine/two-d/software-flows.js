/* SVG flow diagrams and their M2/M3 transport adapters for software.html. */

import { chapterContent, createFlowState, flowStep } from './software-model.js';
import { morph } from './motion.js';
import { tracePath } from './svg.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const { extra: X, nvccSteps: NVCC, memorySequence: MEMORY } = chapterContent();

/** Render HTML-bearing source copy as literal SVG text, preserving literal code. */
export function svgText(html) {
  return String(html)
    .replace(/<\/?(?:a|b|br|code|em|i|kbd|span|strong|sub|sup)(?:\s[^>]*)?>/gi, '')
    .replace(/&(?:#x([\da-f]+)|#(\d+)|([a-z][\da-z]+));/gi, (entity, hex, decimal, name) => {
      if (hex) return String.fromCodePoint(parseInt(hex, 16));
      if (decimal) return String.fromCodePoint(Number(decimal));
      return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rarr: '→', hellip: '…' }[name] ?? ' ';
    });
}

function svgNode(tag, attrs = {}, text) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
  if (text != null) node.textContent = text;
  return node;
}

function addText(svg, x, y, text, cls = '') {
  const lines = svgText(text).split('\n');
  const label = svgNode('text', { x, y, class: `software-svg-label ${cls}`.trim(), 'text-anchor': 'middle' });
  lines.forEach((line, index) => {
    label.appendChild(svgNode('tspan', { x, dy: index ? '1.25em' : 0 }, line));
  });
  svg.appendChild(label);
  return label;
}

function baseSvg(viewBox, label) {
  const svg = svgNode('svg', {
    viewBox,
    role: 'img',
    'aria-label': svgText(label),
    class: 'software-flow-svg',
  });
  return svg;
}

function diagramNode(svg, spec, ctx) {
  const group = svgNode('g', { id: spec.id, class: 'software-flow-node', 'data-node': spec.id });
  const box = svgNode('rect', {
    x: spec.x, y: spec.y, width: spec.w || 130, height: spec.h || 66, rx: 10,
    fill: ctx.palette.bg2, stroke: spec.color || ctx.palette.line,
  });
  group.appendChild(box);
  const width = spec.w || 130;
  const label = addText(group, spec.x + width / 2, spec.y + 26, spec.title);
  label.classList.add('software-svg-title');
  if (spec.subtitle) addText(group, spec.x + width / 2, spec.y + 48, spec.subtitle, 'software-svg-subtitle');
  svg.appendChild(group);
  return group;
}

function diagramPath(svg, spec, ctx) {
  const path = svgNode('path', {
    d: spec.d,
    class: 'software-flow-path',
    'data-step': spec.step,
    fill: 'none',
    stroke: spec.color || ctx.sem.data,
    'marker-end': `url(#${spec.marker || 'software-arrow'})`,
  });
  svg.appendChild(path);
  return path;
}

function addMarkers(svg, ctx) {
  const defs = svgNode('defs');
  for (const [id, color] of [['software-arrow', ctx.sem.data], ['software-arrow-control', ctx.sem.control]]) {
    const marker = svgNode('marker', {
      id, markerWidth: 8, markerHeight: 8, refX: 7, refY: 4, orient: 'auto', markerUnits: 'strokeWidth',
    });
    marker.appendChild(svgNode('path', { d: 'M0,0 L8,4 L0,8 z', fill: color }));
    defs.appendChild(marker);
  }
  svg.appendChild(defs);
}

function heroDiagram(ctx) {
  const svg = baseSvg('0 0 960 290', X[15]);
  addMarkers(svg, ctx);
  diagramNode(svg, { id: 'hero-host', x: 35, y: 55, w: 220, h: 170, title: X[3], subtitle: `${X[5]}\n${X[6]}`, color: ctx.sem.host }, ctx);
  diagramNode(svg, { id: 'hero-device', x: 705, y: 55, w: 220, h: 170, title: X[8], subtitle: `${X[10]}\n${X[12]}`, color: ctx.sem.compute }, ctx);
  const paths = [
    { d: 'M255 95 C410 45 550 45 705 95', step: 0, color: ctx.sem.data },
    { d: 'M255 145 C410 145 550 145 705 145', step: 1, color: ctx.sem.control, marker: 'software-arrow-control' },
    { d: 'M705 195 C550 245 410 245 255 195', step: 2, color: ctx.sem.data },
  ];
  paths.forEach((path) => diagramPath(svg, path, ctx));
  addText(svg, 480, 72, X[13]);
  addText(svg, 480, 133, X[16], 'software-svg-code');
  addText(svg, 480, 228, X[14]);
  addText(svg, 480, 278, X[15], 'software-svg-subtitle');
  return { svg, steps: [MEMORY[1], MEMORY[2], MEMORY[3]], nodes: [['hero-host'], ['hero-host', 'hero-device'], ['hero-device']] };
}

const PIPELINE_NODES = [
  ['pn-src', 20, 125, 36, 37], ['pn-nvcc', 170, 125, 38, 39],
  ['pn-hcode', 320, 35, 41, 42], ['pn-hcc', 470, 35, 43, 44], ['pn-hobj', 620, 35, 45, 46],
  ['pn-dcode', 320, 225, 48, 49], ['pn-ptx', 470, 225, 50, 51],
  ['pn-sass', 620, 225, 52, 53], ['pn-cubin', 770, 225, 54, 55],
  ['pn-link', 770, 35, 60, 61], ['pn-fatbin', 920, 225, 56, 57], ['pn-exe', 940, 125, 62, 63],
];

function pipelineDiagram(ctx) {
  const svg = baseSvg('0 0 1100 340', X[35]);
  addMarkers(svg, ctx);
  for (const [id, x, y, title, subtitle] of PIPELINE_NODES) {
    diagramNode(svg, {
      id: id === 'pn-exe' ? 'pipeline-exe-node' : id, x, y, w: id === 'pn-exe' ? 140 : 130,
      title: X[title], subtitle: X[subtitle],
      color: id.includes('h') || id === 'pn-link' ? ctx.sem.host : id === 'pn-nvcc' ? ctx.sem.control : ctx.sem.compute,
    }, ctx);
  }
  // Preserve the manifest node id separately from the unique DOM id.
  svg.querySelector('#pipeline-exe-node').setAttribute('data-node', 'pn-exe');
  const paths = [
    ['M150 158 L170 158', 0], ['M300 145 L320 90', 1], ['M300 172 L320 240', 1],
    ['M450 68 L470 68', 2], ['M600 68 L620 68', 2], ['M750 68 L770 68', 2],
    ['M450 258 L470 258', 3], ['M600 258 L620 258', 4], ['M750 258 L770 258', 4],
    ['M900 258 L920 258', 5], ['M900 68 L940 125', 5], ['M985 225 L1000 191', 5],
    ['M1000 191 L1000 158', 6],
  ];
  paths.forEach(([d, step]) => diagramPath(svg, { d, step, color: step > 1 && step < 5 ? ctx.sem.compute : ctx.sem.control, marker: 'software-arrow-control' }, ctx));
  return { svg, steps: NVCC, nodes: NVCC.map((step) => step.n) };
}

function memoryDiagram(ctx) {
  const svg = baseSvg('0 0 1000 390', X[101]);
  addMarkers(svg, ctx);
  diagramNode(svg, { id: 'memory-host', x: 30, y: 25, w: 180, h: 330, title: X[3], subtitle: X[5], color: ctx.sem.host }, ctx);
  diagramNode(svg, { id: 'memory-device', x: 790, y: 25, w: 180, h: 330, title: X[8], subtitle: X[10], color: ctx.sem.compute }, ctx);
  const ys = [65, 130, 195, 260, 325];
  MEMORY.forEach((step, index) => {
    const reverse = index === 3;
    const d = reverse ? `M790 ${ys[index]} L210 ${ys[index]}` : `M210 ${ys[index]} L790 ${ys[index]}`;
    diagramPath(svg, { d, step: index, color: index === 2 || index === 4 ? ctx.sem.control : ctx.sem.data, marker: index === 2 || index === 4 ? 'software-arrow-control' : 'software-arrow' }, ctx);
    const label = addText(svg, 500, ys[index] - 12, step.t, 'software-svg-code');
    label.setAttribute('data-memory-label', String(index));
  });
  return { svg, steps: MEMORY, nodes: MEMORY.map((_, index) => index === 0 || index === 4 ? ['memory-device'] : index === 2 ? ['memory-host', 'memory-device'] : ['memory-host', 'memory-device']) };
}

function transportButton(action, label) {
  const button = document.createElement('button');
  button.type = 'button';
  button.dataset.action = action;
  button.textContent = label;
  return button;
}

export function initFlowDiagram(el, ctx) {
  const kind = el.dataset.flow;
  const diagram = kind === 'hero' ? heroDiagram(ctx) : kind === 'nvcc' ? pipelineDiagram(ctx) : memoryDiagram(ctx);
  const visual = el.querySelector('[data-flow-visual]');
  const transport = el.querySelector('[data-flow-transport]');
  const caption = el.querySelector('[data-flow-caption]');
  visual.classList.add('software-flow-scroll');
  visual.appendChild(diagram.svg);
  transport.classList.add('two-d-controls');

  const play = transportButton('play', 'Play');
  const previous = transportButton('previous', 'Previous');
  const next = transportButton('next', 'Next');
  const step = transportButton('step', 'Step');
  const reset = transportButton('reset', 'Reset');
  const count = document.createElement('span');
  count.className = 'two-d-cycle-value';
  const countLabel = document.createElement('span');
  countLabel.className = 'two-d-cycle-label';
  countLabel.textContent = 'step';
  transport.append(play, previous, next, step, reset, count, countLabel);
  caption.setAttribute('aria-live', 'polite');

  let state = createFlowState(diagram.steps.length);
  let stream = null;
  let playing = false;

  function renderState() {
    const activeNodes = new Set(diagram.nodes[state.index]);
    for (const node of diagram.svg.querySelectorAll('[data-node]')) {
      const active = activeNodes.has(node.dataset.node);
      morph(node, active ? 'active' : 'idle', { reducedMotion: ctx.reducedMotion });
      node.classList.toggle('is-active', active);
    }
    for (const path of diagram.svg.querySelectorAll('[data-step]')) {
      path.classList.toggle('is-active', Number(path.dataset.step) === state.index);
    }
    for (const label of diagram.svg.querySelectorAll('[data-memory-label]')) {
      label.classList.toggle('is-active', Number(label.dataset.memoryLabel) === state.index);
    }
    const item = diagram.steps[state.index];
    caption.replaceChildren();
    const title = document.createElement('strong');
    title.textContent = item.t;
    const detail = document.createElement('span');
    detail.innerHTML = item.d;
    caption.append(title, document.createTextNode(' — '), detail);
    count.textContent = `${state.index + 1} / ${state.length}`;
    previous.disabled = state.index === 0;
    next.disabled = state.index === state.length - 1;
    play.textContent = playing ? 'Pause' : 'Play';
    play.setAttribute('aria-pressed', String(playing));
  }

  function stop() {
    playing = false;
    if (stream) stream.pause();
    renderState();
  }

  function activePath() {
    return diagram.svg.querySelector(`.software-flow-path[data-step="${state.index}"]`);
  }

  function rebuild(autoplay = false) {
    if (stream) stream.dispose();
    stream = tracePath(activePath(), {
      color: kind === 'nvcc' || state.index === 2 || state.index === 4 ? ctx.sem.control : ctx.sem.data,
      duration: kind === 'hero' ? 1800 : 1300,
      reducedMotion: ctx.reducedMotion,
      onComplete() {
        if (!playing) return;
        if (state.index < state.length - 1) {
          state = flowStep(state, 1);
          renderState();
          rebuild(true);
        } else {
          stop();
        }
      },
    });
    if (autoplay) stream.play();
  }

  function move(direction) {
    stop();
    state = flowStep(state, direction);
    renderState();
    rebuild();
  }

  play.addEventListener('click', () => {
    if (playing) { stop(); return; }
    if (state.index === state.length - 1) state = createFlowState(state.length);
    playing = true;
    renderState();
    rebuild(true);
  });
  previous.addEventListener('click', () => move(-1));
  next.addEventListener('click', () => move(1));
  step.addEventListener('click', () => {
    stop();
    stream.step();
    if (state.index < state.length - 1) {
      state = flowStep(state, 1);
      renderState();
      rebuild();
    }
  });
  reset.addEventListener('click', () => {
    stop();
    state = createFlowState(state.length);
    renderState();
    rebuild();
  });
  ctx.onMotionPref(() => {
    const wasPlaying = playing;
    playing = false;
    rebuild();
    if (wasPlaying) stream.step();
    renderState();
  });

  renderState();
  rebuild();
}
