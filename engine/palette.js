/**
 * palette.js — the single source of truth for GPU Explorer's semantic colors.
 *
 * Color semantics are a hard constraint of the rebuild (spec §Non-negotiables #5):
 *   green   = compute / CUDA cores
 *   cyan    = data / memory paths
 *   amber   = special units (tensor cores, SFU)
 *   magenta = control (schedulers, dispatch, barriers)
 *   violet  = host / CPU side
 *   red     = stalls, hazards, bad patterns
 *
 * Every module in engine/ imports from here; nothing hardcodes a hex twice.
 * Values mirror the CSS custom properties in assets/style.css exactly.
 * This module is dependency-free and safe to import in Node (for tests).
 */

export const PALETTE = Object.freeze({
  green:   '#76b900', // compute / CUDA cores
  cyan:    '#35d0ff', // data / memory paths
  amber:   '#ffb454', // special units: tensor cores, SFU
  magenta: '#ff4d9e', // control: schedulers, dispatch, barriers
  violet:  '#a78bfa', // host / CPU side
  red:     '#ff5d5d', // stalls, hazards, bad patterns
  ink:     '#e8eef7', // primary text
  bg:      '#07090d', // page base
  bg2:     '#0b1017', // panel base
  line:    '#1b2735', // hairline borders
});

/** Semantic alias -> canonical hex (readable call sites). */
export const SEM = Object.freeze({
  compute: PALETTE.green,
  data:    PALETTE.cyan,
  special: PALETTE.amber,
  control: PALETTE.magenta,
  host:    PALETTE.violet,
  stall:   PALETTE.red,
});

/**
 * A dimmed variant of a semantic color (for inactive/desaturated states).
 * `amount` 0..1 — how far to sink toward the dark base.
 */
export function dim(hex, amount = 0.45) {
  const c = parseInt(hex.slice(1), 16);
  const r = (c >> 16) & 255, g = (c >> 8) & 255, b = c & 255;
  const t = 1 - amount;
  const to = (v) => Math.round(v * t + 0x0d * amount).toString(16).padStart(2, '0');
  return `#${to(r)}${to(g)}${to(b)}`;
}

/** Convert '#rrggbb' to [r,g,b] floats 0..1. */
export function hexToRGB(hex) {
  const c = parseInt(hex.slice(1), 16);
  return [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
}
