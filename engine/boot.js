/**
 * boot.js — environment detection + graceful degradation helpers.
 *
 * The engine never assumes WebGL exists. Pages call boot.detectWebGL() first;
 * if it returns { supported: false } the page keeps/renders its 2D content
 * (the original pages ARE the fallback tier) plus a small banner via
 * boot.installFallback(container).
 *
 * This module is DOM-free at import time (all DOM access happens inside
 * functions) so Node can import it for tests.
 */

/**
 * Probe for a working WebGL2 (preferred) or WebGL1 context.
 * Never throws; safe to call multiple times (result is cached per page load).
 * @returns {{ supported: boolean, version: 'webgl2'|'webgl'|null, reason: string }}
 */
let _cachedWebGL = null;
export function detectWebGL() {
  if (_cachedWebGL) return _cachedWebGL;
  const out = { supported: false, version: null, reason: '' };
  if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
    out.reason = 'no DOM (non-browser environment)';
    _cachedWebGL = out;
    return out;
  }
  try {
    const canvas = document.createElement('canvas');
    let gl = canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false });
    if (gl) {
      out.supported = true;
      out.version = 'webgl2';
    } else {
      gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
      if (gl) {
        out.supported = true;
        out.version = 'webgl';
      }
    }
    if (gl) {
      // A context that exists but cannot compile the simplest shader is not usable.
      const shader = gl.createShader(gl.VERTEX_SHADER);
      gl.shaderSource(shader, 'void main(){gl_Position=vec4(0.0,0.0,0.0,1.0);}');
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        out.supported = false;
        out.version = null;
        out.reason = 'context created but shaders do not compile';
      }
      const lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext(); // don't leak the probe context
    } else {
      out.reason = 'getContext("webgl2"/"webgl") returned null';
    }
  } catch (err) {
    out.reason = 'probe threw: ' + (err && err.message ? err.message : String(err));
  }
  _cachedWebGL = out;
  return out;
}

/** Forget the cached probe (used by tests). */
export function resetWebGLCache() { _cachedWebGL = null; }

/**
 * Does the user ask for reduced motion? (checked live, not cached — the
 * OS setting can change mid-session; call sites should re-check per flight.)
 * @returns {boolean}
 */
export function prefersReducedMotion() {
  try {
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
  } catch (_) { /* non-browser */ }
  return false;
}

/**
 * Watch for reduced-motion changes (e.g. user toggles it while the page is
 * open). Callback fires immediately with the current value.
 * @returns {function} unsubscribe
 */
export function onReducedMotionChange(cb) {
  if (typeof window === 'undefined' || !window.matchMedia || typeof cb !== 'function') {
    return () => {};
  }
  const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
  cb(mq.matches);
  const listener = (e) => cb(e.matches);
  if (mq.addEventListener) mq.addEventListener('change', listener);
  else mq.addListener(listener); // older Safari
  return () => {
    if (mq.removeEventListener) mq.removeEventListener('change', listener);
    else mq.removeListener(listener);
  };
}

/**
 * Coarse-pointer / touch detection (custom cursor and hover affordances
 * should be disabled on touch devices).
 * @returns {boolean}
 */
export function isTouchLike() {
  try {
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(pointer: coarse)').matches;
    }
  } catch (_) { /* non-browser */ }
  return false;
}

/**
 * True when the browser fires a real `visibilitychange` we can observe
 * (all modern browsers; Node gets false and quality.js then simply skips
 * the hidden-tab pause).
 * @returns {boolean}
 */
export function supportsVisibilityAPI() {
  return typeof document !== 'undefined' && typeof document.addEventListener === 'function';
}

/**
 * Graceful Noomo-style fallback banner for WebGL-less browsers:
 * "WebGL unavailable — don't feel lost." Routes the reader to the 2D pages.
 * Pure DOM, inline-styled so it works even before/without assets/style.css.
 *
 * @param {HTMLElement} container  where to mount the banner (defaults to document.body)
 * @param {object} [opts]          { title, body, links: [{href, label}], reason }
 * @returns {HTMLElement} the banner element (also returned by callers to unmount)
 */
export function installFallback(container, opts = {}) {
  const root = container || (typeof document !== 'undefined' ? document.body : null);
  if (!root) return null;
  const el = document.createElement('div');
  el.setAttribute('role', 'note');
  el.setAttribute('aria-label', 'WebGL unavailable — falling back to the 2D edition');
  el.innerHTML = `
    <div style="position:relative;left:0;right:0;bottom:0;margin:0;padding:14px 20px;
                font:14px/1.55 ui-sans-serif,system-ui,sans-serif;color:#e8eef7;
                background:linear-gradient(180deg, rgba(11,16,23,.96), rgba(11,16,23,1));
                border-top:1px solid #1b2735;display:flex;gap:16px;align-items:baseline;
                flex-wrap:wrap;z-index:9999;">
      <strong style="color:#76b900;letter-spacing:.02em;">WebGL unavailable — don't feel lost.</strong>
      <span style="color:#9fb0c6;">${
        opts.body || 'This browser could not start a 3D context, so you are seeing the 2D edition of GPU Explorer. Every chapter, simulator, and number is still here.'
      }</span>
      <span style="margin-left:auto;display:flex;gap:8px;">
        ${(opts.links || [
          { href: 'index.html', label: 'Start the tour' },
          { href: 'hardware.html', label: 'Inside the die' },
        ]).map((l) =>
          `<a href="${l.href}" style="color:#35d0ff;border:1px solid #23445c;border-radius:6px;
             padding:3px 10px;text-decoration:none;">${l.label}</a>`
        ).join('')}
      </span>
    </div>`;
  root.appendChild(el);
  return el;
}

/**
 * One-call gate used by every 3D page:
 *
 *   const gate = boot.webglGate({ mount: canvasWrap, links: [...] });
 *   if (!gate.ok) — the page keeps its 2D content (nothing 3D is built).
 *   if (gate.ok)  — build the 3D scene; gate.reducedMotion feeds the Director.
 *
 * @param {object} [opts]  { mount?, title?, body?, links? } — same as installFallback
 * @returns {{ ok: boolean, webgl: object, reducedMotion: boolean }}
 */
export function webglGate(opts = {}) {
  const webgl = detectWebGL();
  if (!webgl.supported) installFallback(opts.mount, opts);
  return { ok: webgl.supported, webgl, reducedMotion: prefersReducedMotion() };
}

export default { detectWebGL, resetWebGLCache, prefersReducedMotion, onReducedMotionChange, isTouchLike, supportsVisibilityAPI, installFallback, webglGate };
