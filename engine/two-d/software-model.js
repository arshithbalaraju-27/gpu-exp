/*
 * DOM-free content and interaction adapters for software.html.
 * Educational strings and arithmetic stay in their canonical engine modules.
 */

import {
  SOFTWARE_REGIONS,
  NVCC_STEPS,
  MEMORY_SEQUENCE,
  QUALIFIERS,
  BUILTINS,
  LIMITS,
  NOTES,
  EXTRA,
} from '../data/software-content.js';
import {
  GRID_DEFAULTS,
  gridModel,
  panelModel,
  totalThreads,
  locate1D,
  locate2D,
} from '../sim/grid-math.js';
import { siliconLink } from './deeplink.js';

export const ANN = SOFTWARE_REGIONS;

export const WORD_BUDGETS = Object.freeze({
  heroLead: 60,
  sectionLead: 50,
  cardBody: 40,
  statCaption: 15,
  tooltip: 25,
  clickThrough: 80,
  fold: 120,
});

const ENTITIES = Object.freeze({
  '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>',
  '&rarr;': '→', '&hellip;': '…', '&#39;': "'",
});

/** Count rendered words without needing a DOM or copying content into HTML. */
export function wordCount(html) {
  const text = String(html)
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:#x[\da-f]+|#\d+|[a-z][\da-z]+);/gi, (entity) => ENTITIES[entity] ?? ' ')
    .trim();
  return text ? text.split(/\s+/).length : 0;
}

/** Exact engine strings rendered in each section, tagged with their §6.5 role. */
export function sectionNarrative() {
  const entry = (slot, role, html, kind) => ({ slot, role, html, kind: kind || role });
  return {
    hero: [entry('lead', 'heroLead', EXTRA[2])],
    anatomy: [
      entry('lead', 'sectionLead', EXTRA[19]),
      entry('source', 'fold', EXTRA[18]),
    ],
    pipeline: [entry('lead', 'sectionLead', EXTRA[34])],
    qualifiers: [
      entry('lead', 'sectionLead', EXTRA[65]),
      entry('launch', 'clickThrough', EXTRA[67]),
    ],
    grid: [
      entry('lead', 'sectionLead', EXTRA[85]),
      entry('hierarchy', 'fold', EXTRA[77]),
    ],
    spmd: [
      entry('display', 'clickThrough', EXTRA[94]),
      entry('quote', 'fold', EXTRA[95]),
      entry('distinction', 'fold', NOTES[3]),
      entry('forwardPointer', 'clickThrough', NOTES[4], 'forwardPointer'),
      entry('modern', 'fold', [EXTRA[97], EXTRA[98]].join('\n')),
    ],
    sequence: [
      entry('lead', 'sectionLead', EXTRA[100]),
      entry('memories', 'fold', NOTES[0]),
      entry('busTax', 'fold', NOTES[5]),
    ],
  };
}

export function chapterContent() {
  return {
    regions: SOFTWARE_REGIONS,
    nvccSteps: NVCC_STEPS,
    memorySequence: MEMORY_SEQUENCE,
    qualifiers: QUALIFIERS,
    builtins: BUILTINS,
    limits: LIMITS,
    notes: NOTES,
    extra: EXTRA,
  };
}

export function computeGrid(state = GRID_DEFAULTS) {
  return {
    grid: gridModel(state),
    panel: panelModel(state),
    total: totalThreads(state),
  };
}

export function reverseLocation(state, target) {
  return state.mode === '2d'
    ? locate2D(state, target.r, target.c)
    : locate1D(state, target.i);
}

export function vectorStorageBytes(state = GRID_DEFAULTS) {
  return totalThreads(state) * 4;
}

export function createFlowState(length) {
  if (!Number.isInteger(length) || length <= 0) {
    throw new RangeError('flow requires a positive length');
  }
  return { index: 0, length };
}

export function flowStep(state, direction) {
  const index = Math.max(0, Math.min(state.length - 1, state.index + direction));
  return { index, length: state.length };
}

export function siliconTopics() {
  return {
    command: siliconLink('hostif.cmd'),
    copy: siliconLink('hostif.copy'),
  };
}
