/**
 * tween.js — a tiny, allocation-disciplined tween manager for 3D state morphs.
 *
 * Why not GSAP here? The page-level layer (scroll binding via ScrollTrigger,
 * HUD DOM animations) uses the vendored GSAP classic scripts. The *engine*
 * modules use this internal tweener so that:
 *   - engine/ imports cleanly in Node (no window dependency) for tests,
 *   - morphs are killable by tag (e.g. kill all tweens of a warp when it
 *     changes state twice quickly — no orphaned half-tweens),
 *   - zero per-frame allocations: values are written into caller-owned
 *     targets via the onUpdate callback.
 *
 * Public API (see docs/engine-api.md):
 *   tweens.update(dtSeconds)
 *   tweens.to(target, props, {duration, delay, ease, tag, onUpdate, onComplete})
 *   tweens.killTag(tag) / tweens.killTarget(target) / tweens.clear()
 *   tweens.isActive(tagOrTarget)
 */

const EASE = {
  linear: (t) => t,
  quadIn: (t) => t * t,
  quadOut: (t) => t * (2 - t),
  quadInOut: (t) => (t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t),
  cubicIn: (t) => t * t * t,
  cubicOut: (t) => 1 + Math.pow(t - 1, 3),
  cubicInOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  backOut: (t) => 1 + 2.70158 * Math.pow(t - 1, 3) + 1.70158 * Math.pow(t - 1, 2),
  elasticOut: (t) => (t === 0 || t === 1) ? t : Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * (2 * Math.PI / 3)) + 1,
};

export { EASE };

class Tween {
  constructor() {
    this.target = null;
    this.keys = [];
    this.from = [];
    this.to = [];
    this.duration = 0.3;
    this.elapsed = 0;
    this.ease = EASE.cubicInOut;
    this.tag = null;
    this.onUpdate = null;
    this.onComplete = null;
    this.dead = false;
  }
}

/** Active tween list (module singleton — one per page is the intended usage). */
const active = [];
const pool = [];

function acquire() {
  return pool.length ? pool.pop() : new Tween();
}

function release(tw) {
  if (pool.length < 512) {
    tw.target = null; tw.keys.length = 0; tw.from.length = 0; tw.to.length = 0;
    tw.onUpdate = null; tw.onComplete = null; tw.tag = null;
    pool.push(tw);
  }
}

export const tweens = {
  /**
   * Tween numeric (or lerp-able array) properties on `target`.
   * @param {object} target        object whose props are mutated
   * @param {object} props         { propName: endValue } — numbers or arrays of numbers
   * @param {object} [opts]        { duration=0.3, delay=0, ease='cubicInOut', tag, onUpdate(t), onComplete() }
   * @returns {Tween} opaque handle
   */
  to(target, props, opts = {}) {
    for (const tw of active) {
      if (tw.target === target && tw.tag === (opts.tag ?? null)) {
        // same target+tag => this tween supersedes the previous one (re-target from current values)
        tw.dead = true;
      }
    }
    const tw = acquire();
    tw.target = target;
    tw.keys.length = 0; tw.from.length = 0; tw.to.length = 0;
    for (const k of Object.keys(props)) {
      const cur = target[k];
      tw.keys.push(k);
      if (Array.isArray(cur)) {
        tw.from.push(cur.slice());
        tw.to.push(Array.isArray(props[k]) ? props[k].slice() : props[k]);
      } else {
        tw.from.push(cur);
        tw.to.push(props[k]);
      }
    }
    tw.duration = opts.duration ?? 0.3;
    tw.elapsed = -(opts.delay ?? 0);
    tw.ease = typeof opts.ease === 'function' ? opts.ease : (EASE[opts.ease] || EASE.cubicInOut);
    tw.tag = opts.tag ?? null;
    tw.onUpdate = opts.onUpdate || null;
    tw.onComplete = opts.onComplete || null;
    tw.dead = false;
    active.push(tw);
    return tw;
  },

  /** Kill every tween carrying this tag. */
  killTag(tag) {
    for (const tw of active) if (tw.tag === tag) tw.dead = true;
  },

  /** Kill every tween mutating this target. */
  killTarget(target) {
    for (const tw of active) if (tw.target === target) tw.dead = true;
  },

  /** Is any tween with this tag (or on this target) running? */
  isActive(tagOrTarget) {
    for (const tw of active) {
      if (!tw.dead && (tw.tag === tagOrTarget || tw.target === tagOrTarget)) return true;
    }
    return false;
  },

  /** Kill everything (used on scene teardown). */
  clear() {
    for (const tw of active) tw.dead = true;
  },

  /**
   * Advance all tweens. Call once per frame with the frame delta in seconds.
   * Allocates nothing; dying tweens return to the pool.
   * @returns {number} count of live tweens after the update
   */
  update(dt) {
    let live = 0;
    for (let i = 0; i < active.length; i++) {
      const tw = active[i];
      if (tw.dead) continue;
      tw.elapsed += dt;
      if (tw.elapsed < 0) { live++; continue; } // still in delay
      let t = tw.duration > 0 ? tw.elapsed / tw.duration : 1;
      if (t >= 1) t = 1;
      const e = tw.ease(t);
      for (let j = 0; j < tw.keys.length; j++) {
        const k = tw.keys[j];
        const f = tw.from[j], v = tw.to[j];
        if (Array.isArray(f)) {
          const arr = tw.target[k];
          const tv = Array.isArray(v) ? v : f; // tolerate scalar target for arrays
          for (let n = 0; n < arr.length; n++) arr[n] = f[n] + (tv[n] - f[n]) * e;
        } else {
          tw.target[k] = f + (v - f) * e;
        }
      }
      if (tw.onUpdate) tw.onUpdate(e);
      if (t >= 1) {
        tw.dead = true;
        if (tw.onComplete) tw.onComplete();
      } else {
        live++;
      }
    }
    // compact + pool
    let w = 0;
    for (let i = 0; i < active.length; i++) {
      const tw = active[i];
      if (!tw.dead) active[w++] = tw;
      else release(tw);
    }
    active.length = w;
    return w;
  },
};

export default tweens;
