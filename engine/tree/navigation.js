/**
 * navigation.js — TreeNavigator (spec §3.3–3.6, §11.3).
 *
 * Owns all tree input: vertical wheel/trackpad → depth (DepthScroll spring),
 * horizontal/shift+wheel + ←/→ → sibling orbit (camera arcs along the sibling
 * rail, snaps on release, centered sibling becomes focus), drag past 7px →
 * free flight (with "Rejoin the tree" pill), tap/click → pick + drill,
 * two-finger touch → free orbit/pinch. Wheel NEVER hijacks orbit and vice
 * versa: depth and orbit listen to disjoint wheel subsets.
 *
 * The module is three-free: camera math is duck-typed (matrixWorldInverse /
 * projectionMatrix elements), vector ops read plain x/y/z fields. The page
 * injects the raycast `pick` (clientX, clientY) → nodeId and may inject
 * `worldOf` for anchor positions; defaults work against the real engine.
 *
 * Frozen ctor: new TreeNavigator({stager, director, machine, hud, reducedMotion}).
 * Additive (all optional): {tree, chrome, pick, worldOf, camera}.
 *   tree   — adapter {rootId, nodeById, childrenOf, parentOf, pathTo, anchorOf, metaOf}
 *   chrome — install breadcrumb/rail/pill/cheats/live chrome (default on; null disables)
 *   pick   — (clientX, clientY) => nodeId | null   (page owns THREE raycasting)
 */
import { DepthScroll, pickPrimaryChild } from './scroll.js';
import { installNavChrome, pathSegments, buildSiblingChips } from './breadcrumb.js';
import tweens from '../tween.js';

const FLY_DRILL = 0.38; // ≤400ms spec budget for cross-boundary flights
const FLY_FOCUS = 0.45;
const FLY_INIT = 0.5;
const RAIL_TWEEN = 0.28; // §3.2 snap ease 280ms
const SNAP_DELAY = 150; // ms of orbit idle before snap
const DRAG_THRESHOLD = 7; // demo's free-flight drag threshold
const TAP_SLOP = 6;
const FLING_CAP = 125; // px of depth-feeding a touch fling may add

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export class TreeNavigator {
  constructor(opts = {}) {
    if (!opts.stager) throw new Error('TreeNavigator: stager is required');
    if (!opts.director) throw new Error('TreeNavigator: director is required');
    this.stager = opts.stager;
    this.director = opts.director;
    this.machine = opts.machine || null;
    this.hud = opts.hud || null;
    this.reducedMotion = !!opts.reducedMotion;
    this.camera = (opts.director && opts.director.camera) || opts.camera || null;

    // Tree adapter (optional — degraded mode still runs with a flat root).
    const tree = opts.tree || null;
    this.tree = tree;
    this._rootId = tree && tree.rootId !== undefined ? tree.rootId : null;
    this._pick = opts.pick || null;
    this._worldOfFn = opts.worldOf || null;

    this._path = this._rootId !== null ? [this._rootId] : [];
    this._focusId = this._rootId !== null ? this._rootId : null;
    this._preferredId = null; // last-clicked child wins the next drill

    this._subs = { focus: new Set(), scenario: new Set(), hud: new Set(), cheatsheet: new Set() };

    // Depth spring + wiring. Scroll-driven crossings must NOT resync (the
    // machine already advanced); keyboard/programmatic focus must.
    this.scroll = new DepthScroll(Object.assign(
      { reducedMotion: this.reducedMotion },
      opts.scroll || {},
    ));
    this.scroll.on('cross', ({ dir }) => (dir > 0 ? this._drill({ resync: false }) : this._ascend({ resync: false })));
    this.scroll.on('overflow', ({ dir }) => {
      if (dir > 0) this._orbitOverflow(); // leaf + continued scroll-down → orbit
    });

    // Sibling rail state (float position along the sibling poses).
    this._railIds = [];
    this._railPoses = [];
    this._railPos = 0;
    this._orbitDir = 1;
    this._snapTimer = null;
    this._railDriver = { u: 0 };

    // Chrome (breadcrumb, rail, pill, cheat sheet, aria-live).
    this._chrome = null;
    this._chromeVisible = true;
    this._cheatsOn = false;
    if (opts.chrome !== null && this._rootId !== null) {
      this._chrome = installNavChrome({
        onAscend: (ancestorIndex) => this._ascendTo(ancestorIndex),
        onRejoin: () => this._rejoin(),
        onSelectSibling: (id) => this._orbitToSibling(id),
      });
    }

    // External producers: stager path changes (scenarios), director mode.
    this._offStager = null;
    if (typeof this.stager.on === 'function') {
      const off = this.stager.on('change', (info) => this._onStagerChange(info));
      this._offStager = typeof off === 'function' ? off : null;
    }
    this._offMode = null;
    if (typeof this.director.onModeChange === 'function') {
      const off = this.director.onModeChange((mode) => this._onModeChange(mode));
      this._offMode = typeof off === 'function' ? off : null;
    }

    this._el = null;
    this._pointers = new Map();
    this._gesture = null;
    this._attached = false;
    this._disposed = false;
    this._wheelGate = (e) => this._onWheel(e);
    this._keyHandler = (e) => this._onKeyDown(e);
    this._onPD = null;
    this._onPM = null;
    this._onPU = null;
  }

  /* ------------------------------------------------------------ public API */

  /**
   * Install listeners. `el` receives wheel/pointer events; keyboard is bound
   * to window. NOTE: construct OrbitControls BEFORE calling attach() — its
   * wheel listener must run before this gate so free-mode dolly survives.
   * With el=null (Node tests) only state init happens; drive _onKeyDown etc.
   * directly.
   */
  attach(el) {
    if (this._attached) return;
    this._attached = true;
    this._el = el || null;
    if (el) {
      el.addEventListener('wheel', this._wheelGate, { passive: false });
      this.scroll.attach(el); // registered after the gate; depth wheel only
      this._onPD = (e) => this._onPointerDown(e);
      this._onPM = (e) => this._onPointerMove(e);
      this._onPU = (e) => this._onPointerUp(e, false);
      this._onPC = (e) => this._onPointerUp(e, true);
      el.addEventListener('pointerdown', this._onPD);
      el.addEventListener('pointermove', this._onPM);
      el.addEventListener('pointerup', this._onPU);
      el.addEventListener('pointercancel', this._onPC);
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', this._keyHandler);
    }
    this._initFocus();
  }

  /** Frame tick: advance the depth spring. Camera/tweens advance elsewhere. */
  update(dt) {
    this.scroll.update(dt);
  }

  /** Programmatic focus: full path flight + spring resync + chrome refresh. */
  focusNode(nodeId) {
    if (!this.tree || nodeId == null) return;
    const path = this.tree.pathTo ? this.tree.pathTo(nodeId) : null;
    if (!path || path.length === 0) return;
    this._path = path.slice();
    this._focusId = path[path.length - 1];
    this._preferredId = null;
    this._syncStager();
    this._flyToAnchorOf(this._focusId, FLY_FOCUS);
    this._afterFocusChange({ resync: true });
  }

  /** Focus by full path array (last id is the target). */
  focusPath(path) {
    if (Array.isArray(path) && path.length) this.focusNode(path[path.length - 1]);
  }

  getFocus() {
    return {
      id: this._focusId,
      path: this._path.slice(),
      level: Math.max(0, this._path.length - 1),
      siblings: this._chips(),
    };
  }
  getPath() { return this._path.slice(); }
  getRail() { return { ids: this._railIds.slice(), pos: this._railPos }; }
  getDepth() { return this.scroll.getDepth(); }

  on(ev, cb) {
    const set = this._subs[ev];
    if (!set || typeof cb !== 'function') return () => {};
    set.add(cb);
    return () => set.delete(cb);
  }

  _emit(ev, payload) {
    const set = this._subs[ev];
    if (set) for (const cb of set) cb(payload);
  }

  dispose() {
    this._disposed = true;
    this.scroll.detach();
    if (this._snapTimer) clearTimeout(this._snapTimer);
    tweens.killTag('nav.orbit');
    if (this._el) {
      this._el.removeEventListener('wheel', this._wheelGate);
      // pointer listeners were added anonymously through bound fns
      if (this._onPD) this._el.removeEventListener('pointerdown', this._onPD);
      if (this._onPM) this._el.removeEventListener('pointermove', this._onPM);
      if (this._onPU) this._el.removeEventListener('pointerup', this._onPU);
      if (this._onPC) this._el.removeEventListener('pointercancel', this._onPC);
    }
    if (typeof window !== 'undefined') window.removeEventListener('keydown', this._keyHandler);
    if (this._offStager) this._offStager();
    if (this._offMode) this._offMode();
    if (this._chrome && this._chrome.root && this._chrome.root.parentNode) {
      this._chrome.root.parentNode.removeChild(this._chrome.root);
    }
    this._chrome = null;
  }

  /* -------------------------------------------------------------- focusing */

  _initFocus() {
    if (this._focusId === null) return;
    this._syncStager();
    this._flyToAnchorOf(this._focusId, FLY_INIT);
    this._afterFocusChange({ resync: true });
  }

  _syncStager() {
    if (typeof this.stager.setFocusPath === 'function') this.stager.setFocusPath(this._path);
  }

  _afterFocusChange({ resync }) {
    if (resync) this.scroll.resync(this._path.length - 1);
    this._applyRange();
    this._refreshRail();
    this._refreshChrome();
    this._emitFocus();
  }

  _emitFocus() {
    if (this._focusId === null) return;
    const meta = this._metaOf(this._focusId);
    const node = Object.assign({ id: this._focusId }, meta || {});
    this._emit('focus', {
      node,
      path: this._path.slice(),
      level: this._path.length - 1,
      siblings: this._chips(),
    });
    this._announceFocus();
  }

  /** Descend into the primary child (nearest center, or last-clicked). */
  _drill({ resync = true } = {}) {
    const kids = this._childrenOfFocus();
    if (kids.length === 0) {
      if (resync) this.scroll.resync(this._path.length - 1);
      return;
    }
    const children = kids.map((id) => ({ id, world: this._worldOf(this._anchorOf(id)) }));
    const child = pickPrimaryChild(children, this.camera, { preferredId: this._preferredId });
    if (!child) {
      if (resync) this.scroll.resync(this._path.length - 1);
      return;
    }
    this._preferredId = null;
    this._path = this._path.concat(child.id);
    this._focusId = child.id;
    if (typeof this.stager.drillIn === 'function') this.stager.drillIn(child.id);
    this._flyToAnchorOf(child.id, FLY_DRILL);
    this._afterFocusChange({ resync });
  }

  /** Ascend one level to the parent. */
  _ascend({ resync = true } = {}) {
    if (this._path.length <= 1) {
      if (resync) this.scroll.resync(0);
      return;
    }
    this._path = this._path.slice(0, -1);
    this._focusId = this._path[this._path.length - 1];
    this._preferredId = null;
    if (typeof this.stager.drillOut === 'function') this.stager.drillOut();
    this._flyToAnchorOf(this._focusId, FLY_DRILL);
    this._afterFocusChange({ resync });
  }

  /** Breadcrumb / rail ancestor click: fly up n−k levels to ancestor k. */
  _ascendTo(ancestorIndex) {
    if (this._path.length <= 1) return;
    if (ancestorIndex < 0 || ancestorIndex >= this._path.length - 1) return;
    this._path = this._path.slice(0, ancestorIndex + 1);
    this._focusId = this._path[this._path.length - 1];
    this._preferredId = null;
    this._syncStager();
    this._flyToAnchorOf(this._focusId, FLY_FOCUS);
    this._afterFocusChange({ resync: true });
  }

  /* ----------------------------------------------------------------- range */

  _applyRange() {
    const L = Math.max(0, this._path.length - 1);
    const hasParent = this._path.length > 1;
    const hasChildren = this._childrenOfFocus().length > 0;
    // Leaf cap L means scroll-down pins at the leaf → overflow → orbit.
    // Parent headroom L−1.5 lets the spring actually cross the ascend
    // boundary (clamping at L−0.5 would asymptote onto it, never crossing).
    this.scroll.setRange(hasParent ? L - 1.5 : 0, hasChildren ? L + 1.5 : L);
  }

  _childrenOfFocus() {
    if (!this.tree || !this.tree.childrenOf || this._focusId === null) return [];
    return this.tree.childrenOf(this._focusId) || [];
  }

  _parentOfFocus() {
    if (!this.tree || !this.tree.parentOf || this._focusId === null) return null;
    return this.tree.parentOf(this._focusId) || null;
  }

  _anchorOf(id) {
    return this.tree && this.tree.anchorOf ? this.tree.anchorOf(id) : id;
  }

  _metaOf(id) {
    return (this.tree && this.tree.metaOf && this.tree.metaOf(id)) || null;
  }

  _labelOf(id) {
    const m = this._metaOf(id);
    return (m && (m.label || m.name)) || id;
  }

  /* ----------------------------------------------------------- anchor math */

  // Caller-owned scratch that satisfies THREE's anchorWorld(out) contract
  // without importing three (set + setFromMatrixPosition, column-major).
  _makeOut() {
    return {
      x: 0, y: 0, z: 0,
      set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; },
      setFromMatrixPosition(m) {
        const e = m.elements;
        this.x = e[12]; this.y = e[13]; this.z = e[14]; return this;
      },
    };
  }

  _worldOf(anchorId) {
    if (this._worldOfFn) return this._worldOfFn(anchorId);
    if (this.machine && typeof this.machine.anchorWorld === 'function') {
      if (!this._out) this._out = this._makeOut();
      const r = this.machine.anchorWorld(anchorId, this._out);
      return r || this._out;
    }
    return { x: 0, y: 0, z: 0 };
  }

  _hintOf(anchorId) {
    if (this.machine && typeof this.machine.anchor === 'function') {
      const a = this.machine.anchor(anchorId);
      const h = a && a.userData && a.userData.hint;
      if (h) return h;
    }
    return { dir: [0.35, 0.5, 1], dist: 26, fov: 40 };
  }

  _anchorObjOf(nodeId) {
    if (!this.machine || typeof this.machine.anchor !== 'function') return null;
    return this.machine.anchor(this._anchorOf(nodeId));
  }

  /** Camera pose for a node: anchor world + hint dir/dist/fov. */
  _poseOf(nodeId) {
    const aid = this._anchorOf(nodeId);
    const w = this._worldOf(aid);
    const h = this._hintOf(aid);
    const d = h.dir || [0.35, 0.5, 1];
    const len = Math.hypot(d[0], d[1], d[2]) || 1;
    const dist = h.dist !== undefined ? h.dist : 26;
    const k = dist / len;
    return {
      px: w.x + d[0] * k, py: w.y + d[1] * k, pz: w.z + d[2] * k,
      tx: w.x, ty: w.y, tz: w.z,
      fov: h.fov !== undefined ? h.fov : 40,
    };
  }

  _flyToAnchorOf(nodeId, dur) {
    if (!this.director || typeof this.director.flyToAnchor !== 'function') return;
    const anchor = this._anchorObjOf(nodeId);
    if (!anchor) return;
    tweens.killTag('nav.orbit'); // a real flight beats an orbit in progress
    if (this._snapTimer) clearTimeout(this._snapTimer);
    this.director.flyToAnchor(anchor, { duration: this.reducedMotion ? 0 : dur });
  }

  _rejoin() {
    // From free flight, one smooth flight back to the focus anchor. NOT
    // director.rejoin() — that returns to the timeline *shot* pose, which
    // does not represent the tree focus. S5 integration refines this.
    if (this._focusId !== null) this._flyToAnchorOf(this._focusId, 0.5);
  }

  /* ------------------------------------------------------------ sibling rail */

  _refreshRail() {
    const parent = this._parentOfFocus();
    let ids = [];
    if (parent && this.tree.childrenOf) {
      ids = (this.tree.childrenOf(parent) || []).slice();
    }
    this._railIds = ids;
    this._railPoses = ids.map((id) => this._poseOf(id));
    const idx = ids.indexOf(this._focusId);
    this._railPos = idx >= 0 ? idx : 0;
    this._orbitDir = 1;
  }

  _chips() {
    if (this._railIds.length === 0) return [];
    return buildSiblingChips(this._railIds, this._railIds.indexOf(this._focusId), (id) => this._metaOf(id));
  }

  /** Write the interpolated rail pose straight into director.pose. */
  _applyRailPose(p) {
    const n = this._railIds.length;
    if (n === 0 || !this.director || !this.director.pose) return;
    p = clamp(p, 0, n - 1);
    const A = this._railPoses[Math.min(n - 1, Math.floor(p))];
    const B = this._railPoses[Math.min(n - 1, Math.floor(p) + 1)] || A;
    const t = p - Math.floor(p);
    // Quadratic bezier with a lifted midpoint: a gentle arc over the anchors.
    const lift = 0.16 * Math.hypot(B.px - A.px, B.py - A.py, B.pz - A.pz);
    const mx = (A.px + B.px) / 2, my = (A.py + B.py) / 2 + lift, mz = (A.pz + B.pz) / 2;
    const u = 1 - t;
    const pose = this.director.pose;
    pose.position.x = u * u * A.px + 2 * u * t * mx + t * t * B.px;
    pose.position.y = u * u * A.py + 2 * u * t * my + t * t * B.py;
    pose.position.z = u * u * A.pz + 2 * u * t * mz + t * t * B.pz;
    pose.target.x = A.tx + (B.tx - A.tx) * t;
    pose.target.y = A.ty + (B.ty - A.ty) * t;
    pose.target.z = A.tz + (B.tz - A.tz) * t;
    pose.fov = A.fov + (B.fov - A.fov) * t;
  }

  _startRailMotion() {
    tweens.killTag('director.fly'); // orbit takes the camera from any flight
    if (this._snapTimer) clearTimeout(this._snapTimer);
  }

  /** Continuous orbit input (trackpad deltaX, horizontal touch drag). */
  _railScrub(delta) {
    const n = this._railIds.length;
    if (n < 2) return; // root / only child: nothing to orbit
    this._startRailMotion();
    this._railPos = clamp(this._railPos + delta, 0, n - 1);
    this._applyRailPose(this._railPos);
    if (this.reducedMotion) {
      this._railCommit(Math.round(this._railPos));
      return;
    }
    if (this._snapTimer) clearTimeout(this._snapTimer);
    this._snapTimer = setTimeout(() => this._railSnap(), SNAP_DELAY);
  }

  /** Snap to the nearest sibling after orbit input goes idle. */
  _railSnap() {
    this._railTweenTo(Math.round(this._railPos));
  }

  /** Discrete orbit step (←/→, shift+wheel notch, overflow ping-pong). */
  _railStep(dir) {
    const n = this._railIds.length;
    if (n < 2) return;
    this._railTweenTo(clamp(Math.round(this._railPos) + dir, 0, n - 1));
  }

  /** Leaf overflow: keep orbitting in the current direction, ping-pong at ends. */
  _orbitOverflow() {
    const n = this._railIds.length;
    if (n < 2) return;
    let target = Math.round(this._railPos) + this._orbitDir;
    if (target > n - 1) { this._orbitDir = -1; target = n - 2; }
    else if (target < 0) { this._orbitDir = 1; target = Math.min(1, n - 1); }
    this._railTweenTo(clamp(target, 0, n - 1));
  }

  /** Fly the rail to an exact sibling (rail dot click). */
  _orbitToSibling(id) {
    const i = this._railIds.indexOf(id);
    if (i >= 0) this._railTweenTo(i);
    else this.focusNode(id);
  }

  _railTweenTo(target) {
    if (this.reducedMotion) {
      this._railPos = target;
      this._applyRailPose(target);
      this._railCommit(target);
      return;
    }
    this._startRailMotion();
    this._railDriver.u = this._railPos;
    tweens.killTag('nav.orbit');
    tweens.to(this._railDriver, { u: target }, {
      duration: RAIL_TWEEN,
      ease: 'cubicInOut',
      tag: 'nav.orbit',
      onUpdate: () => this._applyRailPose(this._railDriver.u),
      onComplete: () => this._railCommit(target),
    });
  }

  /** Snap arrival: the centered sibling becomes focus (lateral, same level). */
  _railCommit(index) {
    this._railPos = index;
    this._applyRailPose(index);
    const id = this._railIds[index];
    if (!id || id === this._focusId) return;
    this._path = this._path.slice(0, -1).concat(id);
    this._focusId = id;
    this._preferredId = null;
    this._syncStager();
    this._applyRange(); // leaf-ness can differ across siblings
    this._refreshChrome();
    this._emitFocus();
  }

  /* --------------------------------------------------------------- chrome */

  _refreshChrome() {
    if (!this._chrome) return;
    const metaOf = (id) => this._metaOf(id);
    if (this._chrome.breadcrumb) {
      this._chrome.breadcrumb.setSegments(pathSegments(this._path, metaOf));
    }
    if (this._chrome.rail) {
      const rows = this._path.map((id, i) => {
        let siblings = [];
        if (i > 0 && this.tree && this.tree.childrenOf) {
          const levelSibs = this.tree.childrenOf(this._path[i - 1]) || [];
          siblings = levelSibs.map((sid) => ({
            id: sid,
            label: this._labelOf(sid),
            current: sid === id,
          }));
        }
        return { id, label: this._labelOf(id), siblings };
      });
      this._chrome.rail.setLevels(rows);
    }
  }

  _announceFocus() {
    const label = this._labelOf(this._focusId);
    const parent = this._parentOfFocus();
    const parentLabel = parent ? this._labelOf(parent) : '';
    const n = this._railIds.length;
    const i = this._railIds.indexOf(this._focusId);
    let text = label;
    if (parentLabel) text += ', inside ' + parentLabel;
    if (n > 1 && i >= 0) text += '. Sibling ' + (i + 1) + ' of ' + n + '.';
    if (this._chrome && this._chrome.live) this._chrome.live.say(text);
    const nar = this.hud && (this.hud.narration || this.hud);
    if (nar && typeof nar.say === 'function') nar.say(text);
  }

  _toggleCheats() {
    this._cheatsOn = !this._cheatsOn;
    if (this._chrome && this._chrome.cheats) {
      if (this._cheatsOn) this._chrome.cheats.show();
      else this._chrome.cheats.hide();
    }
    this._emit('cheatsheet', { visible: this._cheatsOn });
  }

  _hideCheats() {
    this._cheatsOn = false;
    if (this._chrome && this._chrome.cheats) this._chrome.cheats.hide();
    this._emit('cheatsheet', { visible: false });
  }

  _toggleChrome() {
    this._chromeVisible = !this._chromeVisible;
    if (this._chrome && this._chrome.root) {
      this._chrome.root.style.display = this._chromeVisible ? '' : 'none';
    }
    this._emit('hud', { visible: this._chromeVisible });
  }

  /* --------------------------------------------------------------- input */

  _onWheel(e) {
    if (this.director.mode === 'free') {
      // OrbitControls (constructed earlier, already saw the event) owns the
      // camera here; block page zoom and keep the depth feed silent.
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (e.ctrlKey) return; // pinch-zoom gesture: not ours
    const horiz = e.shiftKey || Math.abs(e.deltaX || 0) > Math.abs(e.deltaY || 0);
    if (!horiz) return; // vertical: DepthScroll's listener feeds depth
    e.preventDefault();
    let d = e.shiftKey ? (e.deltaY || e.deltaX || 0) : (e.deltaX || 0);
    if (e.deltaMode === 1) d *= 32;
    else if (e.deltaMode === 2) d *= 100;
    this._railScrub(d / 120);
  }

  /** Keydown handler — exposed for Node tests. */
  _onKeyDown(e) {
    if (!e || this._disposed) return;
    const t = e.target;
    if (t && typeof t.closest === 'function' &&
        t.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')) {
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return; // Shift is allowed
    const k = e.key;
    const onButton = !!(t && (t.tagName === 'BUTTON' || t.tagName === 'A'));
    const consume = () => { if (e.preventDefault) e.preventDefault(); };
    switch (k) {
      case 'ArrowDown':
        consume(); this._drill(); return;
      case 'Enter':
        if (onButton) return; // the focused control activates itself
        consume(); this._drill(); return;
      case 'ArrowUp': case 'Escape': case 'Backspace':
        if (k === 'Escape' && this._cheatsOn) { consume(); this._hideCheats(); return; }
        consume(); this._ascend(); return;
      case 'ArrowLeft':
        consume(); this._railStep(-1); return;
      case 'ArrowRight':
        consume(); this._railStep(1); return;
      case ' ': case 'Spacebar':
        if (onButton) return;
        consume(); this._emit('scenario', { action: 'toggle' }); return;
      case 'p': case 'P':
        consume(); this._emit('scenario', { action: 'toggle' }); return;
      case '.':
        consume(); this._emit('scenario', { action: 'step' }); return;
      case 'r': case 'R':
        consume(); this._emit('scenario', { action: 'reset' }); return;
      case '?':
        consume(); this._toggleCheats(); return;
      case 'h': case 'H':
        consume(); this._toggleChrome(); return;
      default: return; // Tab and everything else: untouched
    }
  }

  _onPointerDown(e) {
    if (e.pointerType === 'touch') {
      this._pointers.set(e.pointerId, {
        sx: e.clientX, sy: e.clientY,
        lx: e.clientX, ly: e.clientY, lt: Date.now(),
        axis: null, moved: 0,
      });
      if (this._pointers.size === 2) {
        this._gesture = 'pinch';
        if (this.director.mode !== 'free' && typeof this.director.enterFreeFlight === 'function') {
          this.director.enterFreeFlight();
        }
      }
      return;
    }
    this._gesture = 'mouse';
    this._pointers.set(e.pointerId, { sx: e.clientX, sy: e.clientY, moved: 0, dragged: false });
  }

  _onPointerMove(e) {
    const p = this._pointers.get(e.pointerId);
    if (!p) return;
    if (e.pointerType === 'touch') {
      if (this._gesture === 'pinch') return; // OrbitControls owns multi-touch
      const dx = e.clientX - p.lx;
      const dy = e.clientY - p.ly;
      p.lx = e.clientX; p.ly = e.clientY; p.lt = Date.now();
      p.moved += Math.abs(dx) + Math.abs(dy);
      const totalDx = e.clientX - p.sx;
      const totalDy = e.clientY - p.sy;
      if (!p.axis && p.moved > TAP_SLOP) {
        p.axis = Math.abs(totalDx) > Math.abs(totalDy) ? 'x' : 'y';
      }
      if (p.axis === 'y') this.scroll.feed(dy); // vertical drag = depth
      else if (p.axis === 'x') this._railScrub(dx / 90); // horizontal = orbit
      return;
    }
    // mouse / pen: drag past the demo's threshold → free flight, immediately
    const dx = e.clientX - p.sx;
    const dy = e.clientY - p.sy;
    p.moved = Math.abs(dx) + Math.abs(dy);
    if (!p.dragged && p.moved > DRAG_THRESHOLD && this.director.mode !== 'free') {
      p.dragged = true;
      if (typeof this.director.enterFreeFlight === 'function') this.director.enterFreeFlight();
    }
  }

  _onPointerUp(e, cancelled) {
    const p = this._pointers.get(e.pointerId);
    this._pointers.delete(e.pointerId);
    if (e.pointerType === 'touch') {
      if (this._pointers.size > 0) return;
      const wasPinch = this._gesture === 'pinch';
      this._gesture = null;
      if (wasPinch || cancelled || !p) return; // leaving free mode is the pill's job
      if (p.moved < TAP_SLOP) {
        this._onTap(e.clientX, e.clientY);
        return;
      }
      if (p.axis === 'y') {
        // small fling for native momentum, capped at ~0.25 depth units
        const dt = Math.max(1, Date.now() - p.lt);
        const vy = (p.ly - e.clientY) / dt; // px/ms; finger up = deeper
        const fling = clamp(vy * 160, -FLING_CAP, FLING_CAP);
        if (Math.abs(fling) > 8) this.scroll.feed(fling);
      }
      return;
    }
    this._gesture = null;
    if (p && !cancelled && !p.dragged && this.director.mode !== 'free') {
      this._onClick(e.clientX, e.clientY);
    }
  }

  /** Touch tap: drill — into the picked child, else the primary child. */
  _onTap(x, y) {
    const hit = this._pick ? this._pick(x, y) : null;
    if (hit && this._childrenOfFocus().includes(hit)) {
      this._preferredId = hit;
      this._drill();
    } else if (hit) {
      this.focusNode(hit);
    } else {
      this._drill(); // tap = drill (mission: touch tap drills)
    }
  }

  /** Mouse click: set the last-clicked child (primary for the next drill),
   *  or focus any other picked node. Clicking empty space does nothing. */
  _onClick(x, y) {
    if (!this._pick) return;
    const hit = this._pick(x, y);
    if (!hit || hit === this._focusId) return;
    if (this._childrenOfFocus().includes(hit)) {
      this._preferredId = hit;
      const label = this._labelOf(hit);
      if (this._chrome && this._chrome.live) {
        this._chrome.live.say(label + ' selected. Scroll down to descend.');
      }
    } else {
      this.focusNode(hit);
    }
  }

  /* ---------------------------------------------------------- externals */

  _onModeChange(mode) {
    if (!this._chrome || !this._chrome.pill) return;
    if (mode === 'free') this._chrome.pill.show();
    else this._chrome.pill.hide();
  }

  /** Adopt focus-path changes produced outside the navigator (scenarios). */
  _onStagerChange(info) {
    if (!info || !Array.isArray(info.path) || info.path.length === 0) return;
    const p = info.path;
    const same = p.length === this._path.length && p.every((id, i) => id === this._path[i]);
    if (same) return;
    this._path = p.slice();
    this._focusId = p[p.length - 1];
    this._preferredId = null;
    this._applyRange();
    this._refreshRail();
    this._refreshChrome();
    this.scroll.resync(p.length - 1);
    this._emitFocus();
  }
}

export default TreeNavigator;
