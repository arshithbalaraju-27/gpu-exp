/**
 * breadcrumb.js — "Where am I" chrome for the tree experience (spec §3.4).
 *
 * Pure, Node-testable model helpers (pathSegments / ascendLevels /
 * buildSiblingChips / createBreadcrumbModel) plus DOM factories that are
 * guarded so the module imports cleanly outside a browser. The DOM pieces
 * self-inject a small scoped stylesheet (.gpu-nav*) once and reuse the
 * hud.css glass tokens with hardcoded fallbacks so the chrome matches the
 * HUD design system even when hud.css is not linked.
 */

/* ------------------------------------------------------------- pure helpers */

function metaLabel(meta) {
  if (!meta) return '';
  return meta.label || meta.name || meta.id || '';
}

function metaSem(meta) {
  return (meta && meta.sem) || '';
}

/**
 * Turn a focus path (root → focus ids) into breadcrumb segments.
 * The last segment is `current`; earlier ones are ancestors whose
 * `ancestorIndex` equals their position in the path.
 * @param {string[]} path
 * @param {(id:string)=>{label?:string,sem?:string}} [metaOf]
 * @returns {Array<{id:string,label:string,sem:string,current:boolean,ancestorIndex:number}>}
 */
export function pathSegments(path, metaOf) {
  if (!Array.isArray(path)) return [];
  const n = path.length;
  const out = [];
  for (let i = 0; i < n; i++) {
    const id = path[i];
    const meta = metaOf ? metaOf(id) : undefined;
    out.push({
      id,
      label: metaLabel(meta) || id,
      sem: metaSem(meta),
      current: i === n - 1,
      ancestorIndex: i,
    });
  }
  return out;
}

/**
 * Clicking ancestor `k` of an (n+1)-long path ascends n - k levels.
 * (Path [root, a, b] has n=2 links; clicking root (k=0) ascends 2.)
 */
export function ascendLevels(path, ancestorIndex) {
  if (!Array.isArray(path) || path.length === 0) return 0;
  return Math.max(0, path.length - 1 - ancestorIndex);
}

/**
 * Sibling strip chips: one chip per sibling, `current` on the focused one.
 * @param {string[]} siblings ids
 * @param {number} focusIndex index within siblings of the focused node
 * @param {(id:string)=>{label?:string,sem?:string}} [metaOf]
 */
export function buildSiblingChips(siblings, focusIndex, metaOf) {
  if (!Array.isArray(siblings)) return [];
  return siblings.map((id, index) => {
    const meta = metaOf ? metaOf(id) : undefined;
    return {
      id,
      label: metaLabel(meta) || id,
      sem: metaSem(meta),
      current: index === focusIndex,
      index,
    };
  });
}

/**
 * Pure breadcrumb state machine — no DOM, keeps view + navigator honest.
 * setPath(path, metaOf) → segments; click(ancestorIndex) →
 *   {levels, id} to ascend, or null when the click is the current segment.
 */
export function createBreadcrumbModel() {
  let path = [];
  let metaOf = null;
  let segments = [];
  return {
    setPath(p, m) {
      path = Array.isArray(p) ? p.slice() : [];
      metaOf = m || null;
      segments = pathSegments(path, metaOf);
      return segments;
    },
    segments() {
      return segments.slice();
    },
    path() {
      return path.slice();
    },
    click(ancestorIndex) {
      if (ancestorIndex < 0 || ancestorIndex >= path.length) return null;
      if (ancestorIndex === path.length - 1) return null; // current segment
      return { levels: ascendLevels(path, ancestorIndex), id: path[ancestorIndex] };
    },
  };
}

/* ------------------------------------------------------------- DOM factories */

const CSS = `
.gpu-nav-chrome { position: fixed; inset: 0; pointer-events: none; z-index: 40;
  font-family: var(--font-display, 'Barlow Condensed', 'Segoe UI', system-ui, sans-serif); }
.gpu-nav-chrome > * { pointer-events: auto; }
.gpu-nav-glass { background: var(--hud-glass, rgba(16,22,31,.76));
  border: 1px solid var(--hud-border, rgba(150,180,220,.16));
  backdrop-filter: blur(var(--hud-blur, 18px)); -webkit-backdrop-filter: blur(var(--hud-blur, 18px));
  border-radius: 10px; color: var(--hud-ink, #dfe9f5); box-shadow: 0 6px 24px rgba(0,0,0,.35); }
.gpu-nav-crumb { position: absolute; top: 12px; left: 50%; transform: translateX(-50%);
  display: flex; align-items: center; gap: 2px; padding: 6px 12px; font-size: 15px;
  letter-spacing: .04em; max-width: min(86vw, 780px); overflow-x: auto; scrollbar-width: none; }
.gpu-nav-crumb::-webkit-scrollbar { display: none; }
.gpu-nav-crumb button { all: unset; cursor: pointer; padding: 2px 8px; border-radius: 6px;
  color: #9fb4cc; white-space: nowrap; transition: background .15s ease, color .15s ease; }
.gpu-nav-crumb button:hover, .gpu-nav-crumb button:focus-visible { background: rgba(118,185,0,.14); color: #cfe9b0; outline: none; }
.gpu-nav-crumb .gpu-nav-cur { padding: 2px 8px; border-radius: 6px; white-space: nowrap;
  background: rgba(118,185,0,.18); color: #a9d977; font-weight: 600; }
.gpu-nav-sep { color: #5b6b80; padding: 0 1px; user-select: none; }
.gpu-nav-rail { position: absolute; left: 12px; top: 64px; bottom: 84px; width: 168px;
  display: flex; flex-direction: column; padding: 8px 0; transition: width .25s cubic-bezier(.4,0,.2,1), opacity .2s ease; }
.gpu-nav-rail.gpu-nav-collapsed { width: 34px; }
.gpu-nav-rail-head { display: flex; align-items: center; justify-content: space-between;
  padding: 2px 8px 6px; font-size: 11px; text-transform: uppercase; letter-spacing: .14em; color: #8fa3bd; }
.gpu-nav-rail-toggle { all: unset; cursor: pointer; font-size: 13px; padding: 1px 7px; border-radius: 6px; color: #9fb4cc; }
.gpu-nav-rail-toggle:hover, .gpu-nav-rail-toggle:focus-visible { background: rgba(150,180,220,.12); outline: none; }
.gpu-nav-rail-rows { overflow-y: auto; scrollbar-width: none; flex: 1; padding-right: 4px; }
.gpu-nav-rail-rows::-webkit-scrollbar { display: none; }
.gpu-nav-rail.gpu-nav-collapsed .gpu-nav-rail-label { display: none; }
.gpu-nav-rail.gpu-nav-collapsed .gpu-nav-rail-head span { display: none; }
.gpu-nav-rail-row { display: flex; align-items: center; gap: 6px; padding: 3px 8px; }
.gpu-nav-rail-label { all: unset; cursor: pointer; font-size: 13px; letter-spacing: .03em;
  color: #b9c9dd; padding: 2px 6px; border-radius: 6px; white-space: nowrap; overflow: hidden;
  text-overflow: ellipsis; max-width: 96px; }
.gpu-nav-rail-label:hover, .gpu-nav-rail-label:focus-visible { background: rgba(118,185,0,.14); color: #cfe9b0; outline: none; }
.gpu-nav-rail-dots { display: flex; gap: 4px; align-items: center; margin-left: auto; }
.gpu-nav-dot { all: unset; cursor: pointer; width: 7px; height: 7px; border-radius: 50%;
  background: rgba(150,180,220,.35); transition: transform .15s ease, background .15s ease; }
.gpu-nav-dot:hover { background: rgba(150,180,220,.7); }
.gpu-nav-dot.gpu-nav-dot-on { background: #76b900; transform: scale(1.5); box-shadow: 0 0 6px rgba(118,185,0,.8); }
.gpu-nav-pill { position: absolute; bottom: 26px; left: 50%; transform: translateX(-50%);
  display: none; padding: 9px 18px; font-size: 15px; letter-spacing: .06em; cursor: pointer;
  color: #dfe9f5; border-radius: 999px; }
.gpu-nav-pill.gpu-nav-pill-on { display: block; animation: gpu-nav-pill-in .25s ease; }
@keyframes gpu-nav-pill-in { from { opacity: 0; transform: translate(-50%, 8px);} to { opacity: 1; transform: translate(-50%, 0);} }
.gpu-nav-pill:hover { background: rgba(118,185,0,.2); border-color: rgba(118,185,0,.5); }
.gpu-nav-cheats { position: absolute; top: 50%; left: 50%; transform: translate(-50%,-50%);
  display: none; padding: 18px 22px; font-size: 14px; min-width: 300px; }
.gpu-nav-cheats.gpu-nav-cheats-on { display: block; }
.gpu-nav-cheats h3 { margin: 0 0 10px; font-size: 13px; letter-spacing: .18em; text-transform: uppercase;
  color: #8fa3bd; font-weight: 600; }
.gpu-nav-cheats table { border-collapse: collapse; width: 100%; }
.gpu-nav-cheats td { padding: 4px 6px; }
.gpu-nav-cheats td:first-child { color: #a9d977; white-space: nowrap; font-weight: 600; width: 40%; }
.gpu-nav-cheats td:last-child { color: #b9c9dd; }
.gpu-nav-live { position: absolute; width: 1px; height: 1px; overflow: hidden;
  clip: rect(0 0 0 0); clip-path: inset(50%); white-space: nowrap; }
`;

function ensureStyles() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('gpu-nav-styles')) return;
  const st = document.createElement('style');
  st.id = 'gpu-nav-styles';
  st.textContent = CSS;
  document.head.appendChild(st);
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const domOK = () => typeof document !== 'undefined';

/** Top breadcrumb strip. setSegments(segments) re-renders. */
export function createBreadcrumbView({ onAscend } = {}) {
  if (!domOK()) return { el: null, setSegments() {} };
  ensureStyles();
  const root = el('nav', 'gpu-nav-crumb gpu-nav-glass');
  root.setAttribute('aria-label', 'Location in hardware tree');
  function setSegments(segments) {
    root.textContent = '';
    if (!segments || segments.length === 0) {
      root.style.display = 'none';
      return;
    }
    root.style.display = 'flex';
    segments.forEach((seg, i) => {
      if (i > 0) root.appendChild(el('span', 'gpu-nav-sep', '/'));
      if (seg.current) {
        const cur = el('span', 'gpu-nav-cur', seg.label);
        cur.setAttribute('aria-current', 'page');
        root.appendChild(cur);
      } else {
        const btn = el('button', null, seg.label);
        btn.type = 'button';
        btn.setAttribute('aria-label', 'Fly to ' + seg.label);
        btn.addEventListener('click', () => onAscend && onAscend(seg.ancestorIndex, seg.id));
        root.appendChild(btn);
      }
    });
  }
  setSegments([]);
  return { el: root, setSegments };
}

/**
 * Left-edge tree rail. setLevels(rows) where each row is
 * {id,label,siblings:[{id,label,current}]} from root → focus.
 * Ancestor labels fly up (onAscend(levels, id)); sibling dots jump across
 * (onSelectSibling(id)). Collapsible + keyboard focusable.
 */
export function createTreeRail({ onAscend, onSelectSibling } = {}) {
  if (!domOK()) return { el: null, setLevels() {}, setCollapsed() {}, toggle() {} };
  ensureStyles();
  const root = el('nav', 'gpu-nav-rail gpu-nav-glass');
  root.setAttribute('aria-label', 'Tree rail');
  const head = el('div', 'gpu-nav-rail-head');
  const title = el('span', null, 'Tree');
  const toggleBtn = el('button', 'gpu-nav-rail-toggle', '«');
  toggleBtn.type = 'button';
  toggleBtn.setAttribute('aria-label', 'Collapse tree rail');
  toggleBtn.setAttribute('aria-expanded', 'true');
  head.appendChild(title);
  head.appendChild(toggleBtn);
  const rows = el('div', 'gpu-nav-rail-rows');
  root.appendChild(head);
  root.appendChild(rows);

  let collapsed = false;
  function setCollapsed(c) {
    collapsed = !!c;
    root.classList.toggle('gpu-nav-collapsed', collapsed);
    toggleBtn.textContent = collapsed ? '»' : '«';
    toggleBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
  }
  toggleBtn.addEventListener('click', () => setCollapsed(!collapsed));

  function setLevels(levels) {
    rows.textContent = '';
    if (!levels) return;
    levels.forEach((row, i) => {
      const r = el('div', 'gpu-nav-rail-row');
      if (row.id !== undefined) {
        const lab = el('button', 'gpu-nav-rail-label', row.label || row.id);
        lab.type = 'button';
        lab.tabIndex = 0;
        lab.setAttribute('aria-label', 'Fly up to ' + (row.label || row.id));
        if (i === levels.length - 1) lab.classList.add('gpu-nav-cur');
        lab.addEventListener('click', () => onAscend && onAscend(i, row.id));
        r.appendChild(lab);
      }
      if (row.siblings && row.siblings.length > 1) {
        const dots = el('div', 'gpu-nav-rail-dots');
        dots.setAttribute('role', 'group');
        dots.setAttribute('aria-label', 'Siblings at this level');
        row.siblings.forEach((sib) => {
          const d = el('button', 'gpu-nav-dot' + (sib.current ? ' gpu-nav-dot-on' : ''));
          d.type = 'button';
          d.tabIndex = 0;
          d.setAttribute('aria-label', 'Orbit to ' + (sib.label || sib.id));
          d.addEventListener('click', () => onSelectSibling && onSelectSibling(sib.id));
          dots.appendChild(d);
        });
        r.appendChild(dots);
      }
      rows.appendChild(r);
    });
  }
  return { el: root, setLevels, setCollapsed, toggle: () => setCollapsed(!collapsed) };
}

/** "Rejoin the tree" pill, hidden until director enters free mode. */
export function createRejoinPill({ onRejoin } = {}) {
  if (!domOK()) return { el: null, show() {}, hide() {} };
  ensureStyles();
  const root = el('button', 'gpu-nav-pill gpu-nav-glass', 'Rejoin the tree');
  root.type = 'button';
  root.addEventListener('click', () => onRejoin && onRejoin());
  return {
    el: root,
    show() { root.classList.add('gpu-nav-pill-on'); },
    hide() { root.classList.remove('gpu-nav-pill-on'); },
  };
}

/** '?' cheat sheet overlay. toggle() / show() / hide(). */
export function createCheatSheet() {
  if (!domOK()) return { el: null, toggle() {}, show() {}, hide() {} };
  ensureStyles();
  const root = el('div', 'gpu-nav-cheats gpu-nav-glass');
  const KEYS = [
    ['Scroll', 'Descend / ascend the tree'],
    ['Shift + Scroll, ← →', 'Orbit sibling nodes'],
    ['↓ / Enter', 'Drill into focused node'],
    ['↑ / Esc', 'Ascend to parent'],
    ['Drag', 'Free-flight camera'],
    ['Touch: 1 finger', 'Depth / orbit; tap drills'],
    ['Touch: 2 fingers', 'Free orbit + pinch zoom'],
    ['Space / P', 'Play / pause scenario'],
    ['.', 'Step scenario'],
    ['R', 'Reset scenario'],
    ['H', 'Toggle HUD chrome'],
    ['?', 'This cheat sheet'],
  ];
  const h = el('h3', null, 'Tree navigation');
  const table = el('table');
  const tb = el('tbody');
  KEYS.forEach(([k, v]) => {
    const tr = el('tr');
    const td1 = el('td', null, k);
    const td2 = el('td', null, v);
    tr.appendChild(td1);
    tr.appendChild(td2);
    tb.appendChild(tr);
  });
  table.appendChild(tb);
  root.appendChild(h);
  root.appendChild(table);
  return {
    el: root,
    show() { root.classList.add('gpu-nav-cheats-on'); },
    hide() { root.classList.remove('gpu-nav-cheats-on'); },
    toggle() { root.classList.toggle('gpu-nav-cheats-on'); },
  };
}

/** aria-live polite region for focus announcements. say(text) updates it. */
export function createLiveRegion() {
  if (!domOK()) return { el: null, say() {} };
  const root = el('div', 'gpu-nav-live');
  root.setAttribute('role', 'status');
  root.setAttribute('aria-live', 'polite');
  return { el: root, say(text) { root.textContent = text || ''; } };
}

/**
 * Install the full nav chrome into a fixed overlay.
 * @returns {{root, breadcrumb, rail, pill, cheats, live}}
 */
export function installNavChrome({ onAscend, onRejoin, onSelectSibling, root } = {}) {
  if (!domOK()) {
    return { root: null, breadcrumb: null, rail: null, pill: null, cheats: null, live: null };
  }
  ensureStyles();
  const host = root || el('div', 'gpu-nav-chrome');
  if (!root) document.body.appendChild(host);
  const breadcrumb = createBreadcrumbView({ onAscend });
  const rail = createTreeRail({ onAscend, onSelectSibling });
  const pill = createRejoinPill({ onRejoin });
  const cheats = createCheatSheet();
  const live = createLiveRegion();
  for (const piece of [breadcrumb, rail, pill, cheats, live]) {
    if (piece && piece.el) host.appendChild(piece.el);
  }
  return { root: host, breadcrumb, rail, pill, cheats, live };
}
