/**
 * scroll.js — Depth accumulator with a critically-damped spring.
 *
 * Spec §3.1: a single continuous accumulator `d` where integers mean "on a
 * node" and fractions mean "in flight". Wheel/trackpad vertical deltas feed
 * the target; an exact closed-form critically-damped spring eases the visual
 * staging. Input is never delayed: feed() moves the target instantly and the
 * spring merely eases presentation, so reversing input flips direction within
 * one frame and the spring NEVER fights the user.
 *
 * Hysteresis crossing machine: descending past d >= L + 0.5 fires one
 * 'cross' {dir:+1}; ascending past d <= L - 0.5 fires 'cross' {dir:-1}.
 * After a crossing the machine disarms until |d - boundary| > REARM, so
 * sub-rearm jitter at a boundary cannot flap. A deliberate reversal past the
 * rearm distance re-arms and fires the opposite crossing immediately.
 *
 * No DOM inside the spring/crossing core (attach()/detach() only add a wheel
 * listener), so Node tests exercise everything without a browser.
 */

const REARM = 0.08; // hysteresis half-width around the last crossed boundary
const SETTLE_POS = 0.01; // |x - target| below this counts as at-rest
const SETTLE_VEL = 0.02; // |v| below this counts as at-rest

export class DepthScroll {
  /**
   * @param {{reducedMotion?:boolean, gain?:number, omega?:number,
   *          min?:number, max?:number}} [opts]
   *   gain: depth units per pixel of wheel delta (default 1/500 → 500px per level).
   *   omega: spring angular rate, rad/s (default 36 → t90 ≈ 108 ms).
   */
  constructor(opts = {}) {
    this.reducedMotion = !!opts.reducedMotion;
    this.gain = opts.gain !== undefined ? opts.gain : 1 / 500;
    this.omega = opts.omega !== undefined ? opts.omega : 36;

    // Spring state: x = eased depth, v = velocity, T = target depth.
    this.x = 0;
    this.v = 0;
    this.T = 0;

    // Crossing machine state.
    this.L = 0; // current integer level
    this._b = 0; // last crossed boundary (hysteresis anchor)
    this._armed = true;

    // Clamp range for the target (navigator re-shapes this per focus node).
    this.min = opts.min !== undefined ? opts.min : 0;
    this.max = opts.max !== undefined ? opts.max : Infinity;

    this._settled = true;
    this._lastOverflow = -Infinity;
    this._now = opts.now || (() => Date.now());
    this._subs = new Map();
    this._el = null;
    this._onWheel = null;
  }

  /* ------------------------------------------------------------------ events */

  /** Subscribe. Returns an unsubscribe function. */
  on(ev, cb) {
    if (!this._subs.has(ev)) this._subs.set(ev, new Set());
    this._subs.get(ev).add(cb);
    return () => this._subs.get(ev)?.delete(cb);
  }

  _emit(ev, payload) {
    const set = this._subs.get(ev);
    if (!set) return;
    for (const cb of set) cb(payload);
  }

  /* ------------------------------------------------------------- depth input */

  /**
   * Feed raw vertical scroll pixels (positive = down = deeper).
   * The target moves instantly; the spring follows. While the target is
   * pinned at a range edge and the spring is at rest, continued scrolling
   * emits 'overflow' {dir} so the navigator can orbit siblings instead.
   * Returns the (clamped) new target.
   */
  feed(deltaPx) {
    this.T = Math.min(this.max, Math.max(this.min, this.T + deltaPx * this.gain));
    // Overflow = the user keeps scrolling while the target is pinned at a
    // range edge AND the spring is already parked at that edge. Anything
    // earlier (mid-flight clamps) is normal range shaping, not overflow.
    const atMax = Math.abs(this.x - this.max) < 0.02;
    const atMin = Math.abs(this.x - this.min) < 0.02;
    const pinnedMax = this.T === this.max && deltaPx > 0 && atMax && this._settled;
    const pinnedMin = this.T === this.min && deltaPx < 0 && atMin && this._settled;
    if (pinnedMax || pinnedMin) {
      const now = this._now();
      if (now - this._lastOverflow > 80) {
        this._lastOverflow = now;
        this._emit('overflow', { dir: pinnedMax ? +1 : -1, level: this.L, depth: this.x });
      }
    }
    return this.T;
  }

  /** Set the clamp range for the target. The current target is clamped into it. */
  setRange(min, max) {
    this.min = min;
    this.max = max;
    this.T = Math.min(max, Math.max(min, this.T));
  }

  /**
   * Programmatic jump (focusNode, breadcrumb clicks). Snaps spring + machine
   * to `level`. Scroll-driven crossings must NOT call this — the machine's L
   * has already advanced with the crossing.
   */
  resync(level) {
    this.x = this.T = level;
    this.v = 0;
    this.L = level;
    this._b = level;
    this._armed = true;
    this._settled = true;
  }

  /* ------------------------------------------------------------ spring update */

  /**
   * Advance one frame. `dt` in seconds. Exact closed-form critically-damped
   * step — unconditionally stable for any dt, zero overshoot from rest.
   * Runs the crossing machine on the eased depth, then the settle detector.
   */
  update(dt) {
    if (dt <= 0) return;
    const w = this.omega;
    if (this.reducedMotion) {
      this.x = this.T;
      this.v = 0;
    } else {
      // x(t) = T + (A + Bt)e^{-wt}, exact for one step of size dt.
      const A = this.x - this.T;
      const B = this.v + w * A;
      const e = Math.exp(-w * dt);
      const At = A + B * dt;
      this.x = this.T + At * e;
      this.v = (B - w * At) * e;
    }
    this._crossings(this.x);
    const nowSettled =
      Math.abs(this.x - this.T) <= SETTLE_POS && Math.abs(this.v) <= SETTLE_VEL;
    if (nowSettled && !this._settled) {
      this._emit('settle', { depth: this.x, level: this.L });
    }
    this._settled = nowSettled;
  }

  /** Hysteresis crossing machine on the eased depth. */
  _crossings(d) {
    if (!this._armed && Math.abs(d - this._b) > REARM) this._armed = true;
    let guard = 0;
    while (this._armed && guard++ < 8) {
      if (d >= this.L + 0.5) {
        this.L += 1;
        this._b = this.L - 0.5;
        this._armed = Math.abs(d - this._b) > REARM; // re-arm fast for flicks
        this._emit('cross', { dir: +1, level: this.L, depth: d });
      } else if (d <= this.L - 0.5) {
        this.L -= 1;
        this._b = this.L + 0.5;
        this._armed = Math.abs(d - this._b) > REARM;
        this._emit('cross', { dir: -1, level: this.L, depth: d });
      } else {
        break;
      }
    }
  }

  /* ----------------------------------------------------------------- getters */

  getDepth() { return this.x; }   // eased depth (what staging reads)
  getTarget() { return this.T; }  // raw accumulator target
  getVelocity() { return this.v; }
  getLevel() { return this.L; }   // integer node level the machine is on
  isSettled() { return this._settled; }

  /* -------------------------------------------------------------- DOM bridge */

  /**
   * Install a wheel listener on `el`. Vertical, unmodified wheel feeds the
   * depth accumulator (with preventDefault so the page never scrolls).
   * Horizontal or shift+wheel (sibling orbit) and ctrl+wheel (pinch zoom)
   * are left for the navigator — this class never consumes them.
   */
  attach(el) {
    if (!el || this._el) return;
    this._el = el;
    this._onWheel = (e) => {
      if (e.shiftKey) return;             // navigator: sibling orbit
      if (e.ctrlKey) return;              // pinch-zoom gesture, not depth
      const dx = e.deltaX || 0;
      const dy = e.deltaY || 0;
      if (Math.abs(dx) > Math.abs(dy)) return; // navigator: sibling orbit
      e.preventDefault();
      let px = dy;
      if (e.deltaMode === 1) px *= 32;    // DOM_DELTA_LINE
      else if (e.deltaMode === 2) px *= 100; // DOM_DELTA_PAGE
      this.feed(px);
    };
    el.addEventListener('wheel', this._onWheel, { passive: false });
  }

  detach() {
    if (this._el && this._onWheel) {
      this._el.removeEventListener('wheel', this._onWheel);
    }
    this._el = null;
    this._onWheel = null;
  }
}

/**
 * pickPrimaryChild — pure, three-free.
 * The primary child is the one nearest screen center, unless the user has
 * clicked/tapped one (preferredId), which wins until focus moves.
 *
 * @param {Array<{id:string, world:number[]|{x,y,z}}>} children
 * @param {{matrixWorldInverse:{elements:number[]},
 *          projectionMatrix:{elements:number[]}}} camera  THREE-style camera
 *   (or any duck-typed object exposing both 16-element column-major matrices).
 * @param {{preferredId?:string}} [opts]
 * @returns the winning child record, or null when there are no (visible) children.
 */
export function pickPrimaryChild(children, camera, opts = {}) {
  if (!children || children.length === 0) return null;
  if (opts.preferredId) {
    const hit = children.find((c) => c && c.id === opts.preferredId);
    if (hit) return hit;
  }
  if (!camera) return children[0] || null;
  const mv = camera.matrixWorldInverse.elements;
  const mp = camera.projectionMatrix.elements;
  let best = null;
  let bestD = Infinity;
  for (let i = 0; i < children.length; i++) {
    const c = children[i];
    if (!c || c.world === undefined) continue;
    const px = Array.isArray(c.world) ? c.world[0] : c.world.x;
    const py = Array.isArray(c.world) ? c.world[1] : c.world.y;
    const pz = Array.isArray(c.world) ? c.world[2] : c.world.z;

    // view = M_view * p  (column-major elements)
    const vx = mv[0] * px + mv[4] * py + mv[8] * pz + mv[12];
    const vy = mv[1] * px + mv[5] * py + mv[9] * pz + mv[13];
    const vz = mv[2] * px + mv[6] * py + mv[10] * pz + mv[14];
    const vw = mv[3] * px + mv[7] * py + mv[11] * pz + mv[15];

    // clip = P * view
    const cx = mp[0] * vx + mp[4] * vy + mp[8] * vz + mp[12] * vw;
    const cy = mp[1] * vx + mp[5] * vy + mp[9] * vz + mp[13] * vw;
    const cw = mp[3] * vx + mp[7] * vy + mp[11] * vz + mp[15] * vw;
    if (cw <= 0) continue; // behind the camera (or degenerate)

    const ndcX = cx / cw;
    const ndcY = cy / cw;
    const d2 = ndcX * ndcX + ndcY * ndcY;
    if (d2 < bestD) {
      bestD = d2;
      best = c;
    }
  }
  return best;
}
