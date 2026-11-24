/**
 * core.js — the two-d chapter foundation (docs/2d-architecture.md §4.1).
 *
 * Page lifecycle, the `data-td` component contract, and the reduced-motion
 * plumbing shared by every 2D component.
 *
 * Pinned API (§4.1):
 *   initPage(opts?) -> PageHandle { reveal(el), registerComponent(name, init),
 *                                    scanComponents(root?), reducedMotion,
 *                                    onMotionPref(cb) -> unsub, dispose() }
 *   registerComponent(name, init)   module-level component registry
 *
 * Component DOM contract: an element declares `data-td="<componentName>"`;
 * scanComponents() finds every [data-td] element under a root and calls the
 * registered initializer as init(el, ctx). Initializers read their own
 * `data-td-*` config attributes (data-td-source, data-td-step, ...).
 *
 * Discipline (hard constraint #5): the pure logic — the registry, the ctx
 * factory, the class planners — lives in the DOM-free model layer exported
 * below; DOM access happens only inside functions and is guarded. Colors
 * come from ../palette.js (never hardcoded); the motion preference comes
 * from ../boot.js (never reimplemented). Node can import this module.
 */

import { PALETTE, SEM, dim } from '../palette.js';
import { prefersReducedMotion, onReducedMotionChange } from '../boot.js';

/* ------------------------------------------------------------------ *
 * DOM-free model layer
 * ------------------------------------------------------------------ */

/** @typedef {(el: Element, ctx: ComponentCtx) => void} ComponentInit */

const REGISTRY = new Map();

/** Register a component initializer under its data-td name (module level). */
export function registerComponent(name, init) {
  if (typeof name !== 'string' || !name) return;
  if (typeof init !== 'function') return;
  REGISTRY.set(name, init);
}

/** Look up a registered initializer (DOM-free; used by scan + tests). */
export function getComponent(name) {
  return REGISTRY.get(name) || null;
}

/** All registered component names (DOM-free). */
export function listComponentNames() {
  return Array.from(REGISTRY.keys());
}

/** Forget every registration (test hygiene). */
export function clearComponents() {
  REGISTRY.clear();
}

/**
 * The ComponentCtx handed to every initializer (§4.1). `reducedMotion` is a
 * live getter so components always read the current OS/J-pinned value even
 * when the user toggles the preference mid-session (§3.6).
 */
export function makeComponentCtx(page) {
  return {
    get reducedMotion() { return !!page.reduced; },
    onMotionPref(cb) { return page.onMotionPref(cb); },
    palette: PALETTE,
    sem: SEM,
    dim,
  };
}

/* ------------------------------------------------------------------ *
 * class-list helpers — work with real DOMTokenLists AND plain arrays so
 * the DOM wrappers stay testable in Node with tiny stub elements.
 * ------------------------------------------------------------------ */

function classHas(el, cls) {
  const cl = el.classList;
  if (!cl) return false;
  if (typeof cl.contains === 'function') return cl.contains(cls);
  if (Array.isArray(cl)) return cl.includes(cls);
  return false;
}

function classAdd(el, cls) {
  const cl = el.classList;
  if (!cl) return;
  if (typeof cl.add === 'function') { cl.add(cls); return; }
  if (Array.isArray(cl) && !cl.includes(cls)) cl.push(cls);
}

function classRemove(el, cls) {
  const cl = el.classList;
  if (!cl) return;
  if (typeof cl.remove === 'function') { cl.remove(cls); return; }
  if (Array.isArray(cl)) { const i = cl.indexOf(cls); if (i >= 0) cl.splice(i, 1); }
}

function classListAll(el) {
  const cl = el.classList;
  if (!cl) return [];
  if (Array.isArray(cl)) return cl.slice();
  try { return Array.from(cl); } catch (_) { return []; }
}

/* ------------------------------------------------------------------ *
 * Page lifecycle
 * ------------------------------------------------------------------ */

/**
 * Initialize a two-d page.
 *
 * @param {{ root?: Element, reducedMotion?: boolean }} [opts]
 *   root           default scan root (falls back to document.body)
 *   reducedMotion  pins the initial preference (tests / forced modes);
 *                  later OS toggles still win per §3.6 ("live")
 * @returns PageHandle
 */
export function initPage(opts = {}) {
  const page = {
    root: opts.root || null,
    reduced: false,
    disposed: false,
    subs: new Set(),
  };

  // Live OS preference: boot fires the callback immediately with the current
  // value, then again on every OS toggle (§3.6 mid-session changes cut any
  // running animation to its end state — components listen via onMotionPref).
  const offBoot = onReducedMotionChange((reduced) => {
    page.reduced = !!reduced;
    for (const cb of Array.from(page.subs)) {
      try { cb(page.reduced); } catch (_) { /* one bad listener must not break the rest */ }
    }
  });

  // An explicit reducedMotion opt pins the initial value after the
  // immediately-fired live check above.
  if (typeof opts.reducedMotion === 'boolean') page.reduced = opts.reducedMotion;

  /** Subscribe to preference changes; fires immediately with current value. */
  const onMotionPref = (cb) => {
    if (typeof cb !== 'function' || page.disposed) return () => {};
    page.subs.add(cb);
    try { cb(!!page.reduced); } catch (_) { /* listener errors are contained */ }
    return () => { page.subs.delete(cb); };
  };

  // makeComponentCtx forwards ctx.onMotionPref to this internal page object,
  // so it must carry the same subscription machinery the returned PageHandle
  // exposes — components subscribe via ctx, pages via the handle (§4.1).
  page.onMotionPref = onMotionPref;

  const ctx = makeComponentCtx(page);

  /** M1 reveal: apply the entry-focus state machine to an element. */
  function reveal(el) {
    if (!el || typeof el !== 'object') return;
    const pre = classHas(el, 'two-d-entry-focus'); // already pre-hidden in markup
    classAdd(el, 'two-d-entry-focus');
    if (page.reduced) classAdd(el, 'two-d-reduced'); // CSS: instant appear (§3.6)
    if (page.reduced || pre || typeof requestAnimationFrame !== 'function') {
      classAdd(el, 'two-d-in');
      return;
    }
    // Freshly hidden: give the browser one frame of pre-state so the
    // fade + slide transition actually runs.
    requestAnimationFrame(() => requestAnimationFrame(() => classAdd(el, 'two-d-in')));
  }

  /** Wire every [data-td] element under root to its registered initializer. */
  function scanComponents(rootArg) {
    if (page.disposed) return [];
    const root = rootArg || page.root ||
      (typeof document !== 'undefined' ? (document.body || document) : null);
    if (!root || typeof root.querySelectorAll !== 'function') return [];
    const els = root.querySelectorAll('[data-td]');
    const found = [];
    for (let i = 0; i < els.length; i++) {
      const el = els[i];
      let name = null;
      try { name = el.getAttribute('data-td'); } catch (_) { name = null; }
      const init = REGISTRY.get(name);
      if (!init) continue; // unregistered names are skipped silently
      try { init(el, ctx); } catch (err) {
        // a broken component must not take the page down
        if (typeof console !== 'undefined' && console.warn) {
          console.warn('[two-d] component "' + name + '" threw during init:', err);
        }
      }
      found.push(el);
    }
    return found;
  }

  return {
    get reducedMotion() { return !!page.reduced; },
    reveal,
    registerComponent, // module-level registry, shared across pages
    scanComponents,
    onMotionPref,
    dispose() {
      if (page.disposed) return;
      page.disposed = true;
      offBoot();
      page.subs.clear();
    },
  };
}
