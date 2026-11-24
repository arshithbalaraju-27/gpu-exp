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
