/**
 * quality.js — adaptive quality ladder (the Noomo model).
 *
 * ~7 tiers, start mid. Real frame times are measured over the first seconds
 * of playback; the governor steps up/down live (particle counts, bloom,
 * FXAA, render resolution) WITHOUT rebuilding the renderer. Manual
 * High/Medium/Low/Auto override. devicePixelRatio is hard-capped at 2.
 * Rendering pauses entirely while the tab is hidden.
 *
 * Usage sketch (pages own the raf loop):
 *
 *   const governor = quality.attach(stack, { onApply: (tier) => flows.setQualityScale(tier.particles) });
 *   governor.setMode('auto');
 *   // in the frame loop:
 *   if (governor.shouldRender()) { stack.render(dt); governor.frame(dt); }
 *
 * Public API (see docs/engine-api.md):
 *   attach(stack, opts) -> governor
 *   governor.frame(dt) / shouldRender() / setMode(m) / setTierIndex(i)
 *   governor.tier / governor.mode / governor.info() / governor.onTierChange(cb)
 */

import { startTierForDPR, schedulePrewarm } from './perf-bootstrap.js';

const BUDGET = 1 / 58;          // target frame time (~58 fps so the ladder leaves headroom under 60)
const STEP_COOLDOWN = 1.4;      // seconds between automatic tier changes
const MEASURE_WARMUP = 0.6;     // ignore the first frames (shader compile jank)
const UP_STREAK = 1.8;          // seconds of good frames before stepping UP
const DOWN_STREAK = 0.5;        // seconds of bad frames before stepping DOWN

/**
 * The ladder, cheapest -> richest. Every field is applied atomically.
 *   renderScale — multiplies min(dpr,2); <1 renders internally smaller then GPU-upscales
 *   bloom       — UnrealBloom on/off (and strength)
 *   fxaa        — FXAA pass on/off (below tier 2 the plain MSAA renderer path is used)
 *   particles   — multiplier handed to flow/state systems via onApply
 *   glow        — emissive intensity multiplier handed to the machine via onApply
 */
export const TIERS = [
  { name: 'battery',     renderScale: 0.60, bloom: false, fxaa: false, particles: 0.25, glow: 0.8 },
  { name: 'low',         renderScale: 0.75, bloom: false, fxaa: false, particles: 0.4,  glow: 0.9 },
  { name: 'medium',      renderScale: 1.0,  bloom: false, fxaa: true,  particles: 0.6,  glow: 1.0 },
  { name: 'balanced',    renderScale: 1.0,  bloom: true,  fxaa: true,  particles: 0.8,  glow: 1.0, bloomStrength: 0.45 },
  { name: 'high',        renderScale: 1.0,  bloom: true,  fxaa: true,  particles: 1.0,  glow: 1.15, bloomStrength: 0.55 },
  { name: 'ultra',       renderScale: 1.0,  bloom: true,  fxaa: true,  particles: 1.35, glow: 1.25, bloomStrength: 0.7 },
  { name: 'cinema',      renderScale: 1.0,  bloom: true,  fxaa: true,  particles: 1.8,  glow: 1.35, bloomStrength: 0.85 },
];
export const START_TIER = 3; // mid of the ladder ("balanced")

/**
 * @param {object} stack       a fx.js RenderStack (needs setSize/setBloom/setFXAA/setBloomStrength + renderer)
 * @param {object} [opts]
 *   startTier      index into TIERS (default 3; capped to 2 at DPR ≥1.5)
 *   prewarm        compile render/material variants after the first frame (default true)
 *   prewarmScheduler  scheduler injection for tests (default: requestIdleCallback)
 *   onApply(tier)  callback whenever a tier is applied — systems scale themselves
 *   onTierChange(tier, mode)  HUD hook (fires on every change, manual or auto)
 *   autoStart      begin in 'auto' mode (default true)
 */
export function attach(stack, opts = {}) {
  const initialDpr = stack.renderer?.getPixelRatio?.() ??
    (typeof devicePixelRatio !== 'undefined' ? devicePixelRatio : 1);
  let tierIndex = opts.startTier ?? startTierForDPR(initialDpr, START_TIER);
  let mode = opts.autoStart !== false ? 'auto' : 'manual';
  let goodStreak = 0, badStreak = 0, cooldown = 0, warmup = 0;
  let hidden = false;
  let emaFrame = BUDGET; // exponentially-smoothed frame time
  let cssW = opts.width || 1, cssH = opts.height || 1;
  const changeCbs = [];
  let prewarmStarted = false;
  let prewarmCancel = () => {};

  // hidden-tab pause (rendering halts entirely; spec requirement)
  let unvis = () => {};
  if (typeof document !== 'undefined' && document.addEventListener) {
    const onVis = () => { hidden = (document.visibilityState === 'hidden'); };
    document.addEventListener('visibilitychange', onVis);
    unvis = () => document.removeEventListener('visibilitychange', onVis);
  }

  function apply(tier, why) {
    stack.setSize(cssW, cssH, tier.renderScale);
    stack.setBloom(tier.bloom);
    stack.setFXAA(tier.fxaa);
    if (tier.bloomStrength) stack.setBloomStrength(tier.bloomStrength);
    if (opts.onApply) opts.onApply(tier);
    for (const cb of changeCbs) cb(current(), mode, why);
  }

  function current() {
    const t = TIERS[tierIndex];
    return { index: tierIndex, ...t };
  }

  const governor = {
    get tier() { return current(); },
    get mode() { return mode; },

    /** Register for tier changes: cb(tierObj, mode, why). Returns unsubscribe. */
    onTierChange(cb) { changeCbs.push(cb); return () => { const i = changeCbs.indexOf(cb); if (i >= 0) changeCbs.splice(i, 1); }; },

    /**
     * Feed the render loop's frame delta. Also drives automatic stepping
     * (only meaningful while mode === 'auto' and the tab is visible).
     */
    frame(dt) {
      if (hidden || !isFinite(dt) || dt <= 0) return;
      // First live frame = the scene is built; warm every shader variant once,
      // in idle time, so drills and bloom toggles stop compiling mid-interaction.
      if (!prewarmStarted) {
        prewarmStarted = true;
        if (opts.prewarm !== false) {
          prewarmCancel = schedulePrewarm(
            stack,
            opts.prewarmScheduler ? { scheduler: opts.prewarmScheduler } : undefined,
          );
        }
      }
      warmup += dt;
      if (warmup < MEASURE_WARMUP) return;
      emaFrame = emaFrame * 0.9 + Math.min(dt, 0.25) * 0.1; // clamp spikes (tab switches)
      cooldown = Math.max(0, cooldown - dt);
      if (mode !== 'auto' || cooldown > 0) return;

      if (emaFrame < BUDGET) {
        goodStreak += dt; badStreak = 0;
        if (goodStreak > UP_STREAK && tierIndex < TIERS.length - 1) {
          tierIndex++; apply(TIERS[tierIndex], 'auto-up'); goodStreak = 0; cooldown = STEP_COOLDOWN;
        }
      } else if (emaFrame > BUDGET * 1.35) {
        badStreak += dt; goodStreak = 0;
        if (badStreak > DOWN_STREAK && tierIndex > 0) {
          tierIndex--; apply(TIERS[tierIndex], 'auto-down'); badStreak = 0; cooldown = STEP_COOLDOWN;
        }
      } else {
        goodStreak = 0; badStreak = 0; // in the comfort band
      }
    },

    /** False while the tab is hidden — the page loop should skip render+work entirely. */
    shouldRender() { return !hidden; },

    /** 'auto' | 'high' | 'medium' | 'low' (manual presets map to tier indices). */
    setMode(m) {
      mode = m;
      if (m === 'high') { tierIndex = 5; apply(TIERS[tierIndex], 'manual-high'); }
      else if (m === 'medium') { tierIndex = 3; apply(TIERS[tierIndex], 'manual-medium'); }
      else if (m === 'low') { tierIndex = 1; apply(TIERS[tierIndex], 'manual-low'); }
      else if (m === 'auto') { apply(TIERS[tierIndex], 'auto-resume'); }
      else throw new Error('quality: unknown mode ' + m);
      cooldown = STEP_COOLDOWN; goodStreak = 0; badStreak = 0;
    },

    /** Jump to an exact tier index (clamped) and switch to manual. */
    setTierIndex(i) {
      tierIndex = Math.max(0, Math.min(TIERS.length - 1, i | 0));
      mode = 'manual';
      apply(TIERS[tierIndex], 'manual-index');
      cooldown = STEP_COOLDOWN;
    },

    /** HUD string, e.g. "QUALITY 4/7 · high · AUTO". */
    info() {
      const t = current();
      return `QUALITY ${t.index + 1}/${TIERS.length} · ${t.name} · ${mode.toUpperCase()}${hidden ? ' · PAUSED' : ''}`;
    },

    /** Page calls this on window resize; also used by tier re-applies. */
    resize(w, h) { cssW = w; cssH = h; stack.setSize(w, h, TIERS[tierIndex].renderScale); },

    dispose() { prewarmCancel(); unvis(); },
  };

  // apply the starting tier
  apply(TIERS[tierIndex], 'init');
  return governor;
}

export default { TIERS, attach };
