/**
 * hud.js — 2D HUD layer helpers (JS only, minimal inline styles).
 *
 * The real design system lands in assets/hud.css (wave 2); these helpers
 * inject just enough styling to be presentable standalone and structured
 * enough (stable class names, ARIA, keyboard focus) that the final CSS can
 * restyle them without touching call sites.
 *
 * All factories:
 *   - inject()                       one-time <style> injection
 *   - createNarration(parent)        aria-live strip  { say, clear }
 *   - createInspector(parent)        component card   { show, hide }
 *   - createMinimap(parent, opts)    die schematic + camera dot + waypoints
 *                                    { update, el }
 *   - createControls(parent, opts)   play/pause/step/reset/speed
 *                                    { setPlaying, setSpeed, el }
 *   - createLegend(parent, items)    semantic color strip
 *   - createFps(parent)              { frame(dt) }
 *   - createTooltip(parent)          hover tooltips { show, hide }
 *   - createStatus(parent)            corner status chip { set({chapter, cycle, flows}) }
 *
 * Every factory returns { el, ... } so pages can append/reparent the root.
 */

import { PALETTE } from './palette.js';

let injected = false;
export function inject() {
  if (injected || typeof document === 'undefined') return;
  injected = true;
  const css = `
  .gpu-hud{position:absolute;box-sizing:border-box;font:14px/1.5 ui-sans-serif,system-ui,sans-serif;color:var(--hud-ink,#e8eef7);z-index:20;pointer-events:none;}
  .gpu-hud *{box-sizing:border-box;}
  .gpu-hud-panel{pointer-events:auto;background:rgba(11,16,23,.78);border:1px solid rgba(53,208,255,.14);
    border-radius:10px;backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);
    box-shadow:0 6px 30px rgba(0,0,0,.45);}
  .gpu-hud-mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.04em;}
  .gpu-hud-narration{left:50%;transform:translateX(-50%);bottom:18px;max-width:min(720px,86vw);
    padding:10px 18px;border-left:3px solid var(--hud-accent,#35d0ff);text-align:center;}
  .gpu-hud-narration b{color:#fff;}
  .gpu-hud-inspector{right:16px;top:56px;width:300px;max-width:86vw;padding:14px 16px;}
  .gpu-hud-inspector h4{margin:0 0 2px;font-size:15px;letter-spacing:-.01em;}
  .gpu-hud-inspector .tag{font-size:10.5px;text-transform:uppercase;letter-spacing:.14em;}
  .gpu-hud-inspector .role{margin:8px 0;font-size:13px;color:#9fb0c6;}
  .gpu-hud-inspector ul{margin:6px 0;padding-left:18px;font-size:12.5px;color:#c6d2e2;}
  .gpu-hud-inspector li{margin:4px 0;}
  .gpu-hud-inspector .latency{margin:8px 0 0;padding:6px 8px;border-radius:6px;font-size:11.5px;
    background:rgba(53,208,255,.07);border:1px solid rgba(53,208,255,.2);}
  .gpu-hud-inspector .close{position:absolute;top:8px;right:10px;pointer-events:auto;background:none;border:none;
    color:#9fb0c6;font-size:15px;cursor:pointer;}
  .gpu-hud-controls{left:16px;bottom:18px;display:flex;gap:6px;align-items:center;padding:8px 10px;}
  .gpu-hud-controls button{pointer-events:auto;background:rgba(53,208,255,.06);border:1px solid rgba(53,208,255,.22);
    color:#e8eef7;border-radius:7px;min-width:34px;height:30px;cursor:pointer;font-size:13px;}
  .gpu-hud-controls button:hover{border-color:#35d0ff;color:#fff;}
  .gpu-hud-controls button:focus-visible{outline:2px solid #35d0ff;outline-offset:1px;}
  .gpu-hud-controls input[type=range]{pointer-events:auto;width:90px;accent-color:#76b900;}
  .gpu-hud-controls .spd{font-size:11px;color:#9fb0c6;min-width:34px;text-align:right;}
  .gpu-hud-legend{left:16px;top:16px;display:flex;flex-wrap:wrap;gap:10px;row-gap:6px;padding:6px 10px;font-size:11px;
    color:#c6d2e2;max-width:calc(100vw - 32px);}
  .gpu-hud-legend .sw{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:5px;vertical-align:-1px;}
  .gpu-hud-fps{right:16px;bottom:18px;padding:6px 10px;font-size:11px;color:#9fb0c6;}
  .gpu-hud-fps b{color:#76b900;font-weight:600;}
  .gpu-hud-tooltip{padding:5px 9px;font-size:11.5px;white-space:nowrap;transform:translate(-50%,-130%);border-radius:7px;}
  .gpu-hud-minimap{left:16px;bottom:80px;padding:8px 8px 7px;
    background:linear-gradient(145deg,rgba(232,238,247,.05),transparent 45%),rgba(7,9,13,.93);
    border:1px solid rgba(53,208,255,.22);
    box-shadow:0 12px 36px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.06);
    backdrop-filter:blur(14px) saturate(112%);-webkit-backdrop-filter:blur(14px) saturate(112%);}
  .gpu-hud-minimap-title{display:flex;align-items:center;gap:6px;padding:0 2px 6px;
    font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:8px;letter-spacing:.16em;
    text-transform:uppercase;color:#5b6b80;}
  .gpu-hud-minimap-title i{width:5px;height:5px;border-radius:50%;background:#ff4d9e;opacity:.85;}
  .gpu-hud-minimap canvas{display:block;pointer-events:auto;cursor:pointer;border-radius:6px;
    border:1px solid rgba(255,255,255,.06);}
  .gpu-hud-status{right:16px;top:16px;padding:6px 10px;font-size:11px;color:#9fb0c6;display:flex;flex-wrap:wrap;
    column-gap:10px;row-gap:3px;align-items:baseline;justify-content:flex-end;line-height:1.4;
    max-width:calc(100vw - 32px);}
  /* Segments shrink independently; the chapter is the least important and yields first. */
  .gpu-hud-status > span{min-width:0;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
  .gpu-hud-status .ch{flex:0 1 auto;}
  .gpu-hud-status .cy,.gpu-hud-status .fl{flex:0 0 auto;}
  /* With a quality selector pinned top-left, reserve its column so the chip never slides under it. */
  .gpu-hud-status.gpu-hud-status--qsel{max-width:calc(100vw - 480px);}
  @media (max-width: 760px){
    .gpu-hud-status.gpu-hud-status--qsel{max-width:144px;row-gap:2px;}
    .gpu-hud-status.gpu-hud-status--qsel .ch{display:none;} /* chapter still exposed via title/aria */
  }
  .gpu-hud-status b{color:#e8eef7;font-weight:600;}
  .gpu-hud-qsel{pointer-events:auto;left:16px;top:16px;display:flex;flex-wrap:wrap;align-items:center;gap:4px;row-gap:6px;
    padding:6px 8px;max-width:calc(100vw - 32px);}
  .gpu-hud-qsel button{flex:0 0 auto;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.12);color:#9fb0c6;
    border-radius:6px;font-size:11px;padding:3px 9px;cursor:pointer;text-transform:uppercase;letter-spacing:.06em;}
  /* Compact, single-line instrument readout; the full governor string is the tooltip. */
  .gpu-hud-qsel .gpu-hud-tier{flex:0 0 auto;min-width:0;margin-left:4px;padding:3px 4px 3px 10px;
    border-left:1px solid rgba(255,255,255,.12);font-size:10.5px;letter-spacing:.08em;color:#9fb0c6;
    text-align:center;white-space:nowrap;}
  @media (pointer: coarse){
    .gpu-hud-qsel button{min-height:44px;padding:8px 14px;}
  }
  @media (max-width: 760px){
    .gpu-hud-qsel{max-width:calc(100vw - 152px);} /* leave the top-right status chip its own column */
    .gpu-hud-qsel .gpu-hud-tier{flex:1 0 100%;margin-left:0;padding-left:0;border-left:none;text-align:left;}
  }
  .gpu-hud-qsel button[aria-pressed=true]{color:#76b900;border-color:#76b900;}
  .gpu-hud-qsel button:focus-visible{outline:2px solid #35d0ff;outline-offset:1px;}
  `;
  const style = document.createElement('style');
  style.id = 'gpu-hud-style';
  style.textContent = css;
  document.head.appendChild(style);
}

function div(cls, parent) {
  const el = document.createElement('div');
  el.className = cls;
  if (parent) parent.appendChild(el);
  return el;
}

/**
 * Corner chrome coordination. The status chip (top-right) and the quality
 * selector (top-left) share a row, so the chip reserves the selector's column
 * instead of sliding underneath it on narrow viewports. Purely presentational;
 * the public factory API is unchanged. Safe to call in any factory order.
 */
function syncTopChrome(parent) {
  if (!parent || !parent.querySelector) return;
  const status = parent.querySelector(':scope > .gpu-hud-status');
  if (status) status.classList.toggle('gpu-hud-status--qsel', !!parent.querySelector(':scope > .gpu-hud-qsel'));
  const legend = parent.querySelector(':scope > .gpu-hud-legend');
  if (!legend) return;
  const qsel = parent.querySelector(':scope > .gpu-hud-qsel');
  // Legend sits beneath the selector (which wraps to several rows on narrow
  // screens), so its offset follows the selector's measured height.
  legend.style.top = qsel ? `${qsel.offsetTop + qsel.offsetHeight + 8}px` : '';
}

/** Short inline form of quality governor info(): "TIER 5/7 · HIGH" (+ pause flag). */
function compactTierLabel(info) {
  const m = /^\s*QUALITY\s+(\d+)\s*\/\s*(\d+)\s*·\s*([^·]+?)\s*(?:·\s*(.*))?$/.exec(info || '');
  if (!m) return info || '';
  const paused = m[4] && /PAUSED/i.test(m[4]);
  return `TIER ${m[1]}/${m[2]} · ${m[3].toUpperCase()}${paused ? ' · PAUSED' : ''}`;
}

const SEM_CLASS = { compute: 'green', data: 'cyan', special: 'amber', control: 'magenta', host: 'violet', stall: 'red' };
function colorVar(sem) {
  const k = { green: '--green', cyan: '--cyan', amber: '--amber', magenta: '--magenta', violet: '--violet', red: '--red' }[SEM_CLASS[sem] || 'cyan'];
  return `var(${k}, ${PALETTE[SEM_CLASS[sem] || 'cyan'] || PALETTE.cyan})`;
}

/** Narration strip — aria-live, the ported site voice lives here. */
export function createNarration(parent, opts = {}) {
  inject();
  const el = div('gpu-hud gpu-hud-narration gpu-hud-panel', parent);
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'polite');
  const span = document.createElement('span');
  el.appendChild(span);
  let current = '';
  return {
    el,
    /** say(text, sem) — sem colors the accent border ('data'|'compute'|'control'|'host'|'stall'|'special'). */
    say(text, sem = 'data') {
      if (text === current) return;
      current = text;
      span.innerHTML = text; // pages may pass <b> emphasis (their own content)
      el.style.setProperty('--hud-accent', colorVar(sem));
      if (opts.onSay) opts.onSay(text);
    },
    clear() { current = ''; span.textContent = ''; },
  };
}

/** Inspector card — the component encyclopedia card (name/tag/role/facts/latency/link). */
export function createInspector(parent, opts = {}) {
  inject();
  const el = div('gpu-hud gpu-hud-inspector gpu-hud-panel', parent);
  el.style.display = 'none';
  el.innerHTML = `
    <button class="close" aria-label="Close inspector">✕</button>
    <div class="tag gpu-hud-mono"></div>
    <h4></h4>
    <div class="role"></div>
    <ul></ul>
    <div class="latency gpu-hud-mono"></div>
    <a class="xlink" style="display:none;font-size:12.5px;margin-top:8px;"></a>`;
  const q = (s) => el.querySelector(s);
  const closeBtn = q('.close');
  closeBtn.addEventListener('click', () => api.hide());
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') api.hide(); });
  const api = {
    el,
    /**
     * show(card) — card: { name, tag, sem, role, facts: string[], latency,
     * link?: [href, label] } — facts verbatim from the encyclopedia.
     */
    show(card) {
      q('h4').textContent = card.name || '';
      const tagEl = q('.tag');
      tagEl.textContent = card.tag || '';
      tagEl.style.color = colorVar(card.sem || 'data');
      q('.role').textContent = card.role || '';
      const ul = q('ul');
      ul.innerHTML = '';
      for (const f of card.facts || []) {
        const li = document.createElement('li');
        li.textContent = f;
        ul.appendChild(li);
      }
      const lat = q('.latency');
      lat.textContent = card.latency || '';
      lat.style.display = card.latency ? '' : 'none';
      const a = q('.xlink');
      if (card.link) {
        a.style.display = '';
        a.setAttribute('href', card.link[0]);
        a.textContent = '→ ' + card.link[1];
        a.style.color = colorVar(card.sem || 'data');
      } else a.style.display = 'none';
      el.style.display = '';
      if (opts.onShow) opts.onShow(card);
    },
    hide() { el.style.display = 'none'; if (opts.onHide) opts.onHide(); },
    get visible() { return el.style.display !== 'none'; },
  };
  return api;
}

/** Minimap — 2D die schematic + live camera dot + clickable waypoints. */
export function createMinimap(parent, opts = {}) {
  inject();
  const { machine, director, waypoints = [], onWaypoint } = opts;
  const W = opts.width ?? 210;
  const el = div('gpu-hud gpu-hud-minimap gpu-hud-panel', parent);
  const title = div('gpu-hud-minimap-title', el);
  title.innerHTML = '<i aria-hidden="true"></i><span>Die map · camera</span>';
  const canvas = document.createElement('canvas');
  const H = Math.round(W * 0.62);
  canvas.width = W * 2; canvas.height = H * 2; // 2x for crispness
  canvas.style.width = W + 'px';
  canvas.style.height = H + 'px';
  canvas.setAttribute('aria-label', 'Die minimap — camera position and chapter waypoints');
  canvas.setAttribute('role', 'img');
  el.appendChild(canvas);
  const c = canvas.getContext('2d');

  // world bounds we map: host board (-145..-118), die (-52..52 z -26..26), HBM ±47
  const BX0 = -150, BX1 = 55, BZ0 = -32, BZ1 = 32;
  const sx = (x) => ((x - BX0) / (BX1 - BX0)) * (W * 2);
  const sz = (z) => ((z - BZ0) / (BZ1 - BZ0)) * (H * 2);

  const cam = director ? director.camera : null;
  const wpPts = waypoints.map((w) => {
    const t = Array.isArray(w.target) ? w.target : (w.target && w.target.toArray ? w.target.toArray() : [0, 0, 0]);
    return { w, x: sx(t[0]), y: sz(t[2]) };
  });

  canvas.addEventListener('click', (e) => {
    const r = canvas.getBoundingClientRect();
    const px = (e.clientX - r.left) * 2, py = (e.clientY - r.top) * 2;
    let best = null, bestD = 26 * 26;
    for (const p of wpPts) {
      const dx = p.x - px, dy = p.y - py, d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = p.w; }
    }
    if (best && onWaypoint) onWaypoint(best);
  });
  canvas.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && wpPts.length && onWaypoint) onWaypoint(wpPts[0].w); // a11y: first waypoint
  });

  let acc = 0;
  const api = {
    el,
    /** update(dt) — throttle internal redraws to ~15 Hz. */
    update(dt) {
      acc += dt;
      if (acc < 1 / 15) return;
      acc = 0;
      // schematic — dimmed, desaturated, on an opaque near-black panel so the
      // minimap always reads as HUD chrome, never as another 3D machine.
      c.clearRect(0, 0, W * 2, H * 2);
      c.fillStyle = '#0b0f16';
      c.fillRect(0, 0, W * 2, H * 2);
      // host board
      c.fillStyle = 'rgba(167,139,250,.26)';
      c.fillRect(sx(-142), sz(-17), sx(-118) - sx(-142), sz(17) - sz(-17));
      // bridge
      c.strokeStyle = 'rgba(53,208,255,.4)';
      c.lineWidth = 2;
      c.beginPath(); c.moveTo(sx(-118), sz(0)); c.lineTo(sx(-52), sz(0)); c.stroke();
      // die silicon
      c.fillStyle = '#18202e';
      c.fillRect(sx(-32), sz(-26), sx(32) - sx(-32), sz(26) - sz(-26));
      c.strokeStyle = 'rgba(143,160,181,.18)';
      c.lineWidth = 1;
      c.strokeRect(sx(-32), sz(-26), sx(32) - sx(-32), sz(26) - sz(-26));
      // GPCs
      c.fillStyle = 'rgba(118,185,0,.18)';
      const gpcX = [-23.5, -7.9, 7.7, 23.3], gpcZ = [-16.5, -4.5];
      for (const gx of gpcX) for (const gz of gpcZ) c.fillRect(sx(gx - 7.5), sz(gz - 5), sx(gx + 7.5) - sx(gx - 7.5), sz(gz + 5) - sz(gz - 5));
      // crossbar
      c.fillStyle = 'rgba(53,208,255,.28)';
      c.fillRect(sx(-33), sz(0.5), sx(33) - sx(-33), sz(5.9) - sz(0.5));
      // L2 row
      c.fillStyle = 'rgba(53,208,255,.4)';
      for (const lx of [-27, -16.2, -5.4, 5.4, 16.2, 27]) c.fillRect(sx(lx - 4.5), sz(7.8), sx(lx + 4.5) - sx(lx - 4.5), sz(12.6) - sz(7.8));
      // HBM stacks
      c.fillStyle = 'rgba(53,208,255,.55)';
      for (const hx of [-42, 42]) for (const hz of [-16, 0, 16]) c.fillRect(sx(hx - 2.7), sz(hz - 6), sx(hx + 2.7) - sx(hx - 2.7), sz(hz + 6) - sz(hz - 6));
      // waypoints
      c.font = '9px ui-monospace,Menlo,monospace';
      for (const p of wpPts) {
        c.fillStyle = p.w.color || '#35d0ff';
        c.beginPath(); c.arc(p.x, p.y, 4.5, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#c6d2e2';
        if (p.w.label) c.fillText(p.w.label, p.x + 7, p.y + 3);
      }
      // camera dot
      if (cam) {
        const px = sx(cam.position.x), py = sz(cam.position.z);
        c.strokeStyle = '#ff4d9e';
        c.lineWidth = 2;
        c.beginPath(); c.arc(px, py, 6, 0, Math.PI * 2); c.stroke();
        c.fillStyle = '#ff4d9e';
        c.beginPath(); c.arc(px, py, 2.4, 0, Math.PI * 2); c.fill();
      }
    },
  };
  return api;
}

/** Controls bar — Play / Pause / Step / Reset / speed + aria. */
export function createControls(parent, opts = {}) {
  inject();
  const el = div('gpu-hud gpu-hud-controls gpu-hud-panel', parent);
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', 'Simulation controls');
  const mkBtn = (label, title, onclick) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.innerHTML = label;
    b.title = title;
    b.setAttribute('aria-label', title);
    b.addEventListener('click', onclick);
    el.appendChild(b);
    return b;
  };
  const playBtn = mkBtn('▶', 'Play', () => { api.setPlaying(true); opts.onPlay && opts.onPlay(); });
  const pauseBtn = mkBtn('❚❚', 'Pause', () => { api.setPlaying(false); opts.onPause && opts.onPause(); });
  mkBtn('⏭', 'Step one cycle', () => opts.onStep && opts.onStep());
  mkBtn('↺', 'Reset', () => opts.onReset && opts.onReset());

  const range = document.createElement('input');
  range.type = 'range';
  range.min = '1'; range.max = '10'; range.step = '1'; range.value = '2';
  range.setAttribute('aria-label', 'Speed');
  range.addEventListener('input', () => api.setSpeed(parseFloat(range.value)));
  el.appendChild(range);
  const spd = div('spd gpu-hud-mono', el);
  spd.textContent = '2×';

  const api = {
    el,
    setPlaying(on) {
      playBtn.setAttribute('aria-pressed', String(!!on));
      pauseBtn.setAttribute('aria-pressed', String(!on));
      playBtn.style.opacity = on ? '0.45' : '1';
      pauseBtn.style.opacity = on ? '1' : '0.45';
    },
    setSpeed(v) {
      range.value = String(v);
      spd.textContent = v + '×';
      if (opts.onSpeed) opts.onSpeed(v);
    },
    get speed() { return parseFloat(range.value); },
  };
  api.setPlaying(false);
  return api;
}

/** Legend strip — semantic color swatches (color + word, never color alone). */
export function createLegend(parent, items) {
  inject();
  const el = div('gpu-hud gpu-hud-legend gpu-hud-panel', parent);
  el.setAttribute('aria-hidden', 'true');
  syncTopChrome(parent);
  const list = items || [
    ['compute', 'compute'], ['data', 'data'], ['special', 'special'],
    ['control', 'control'], ['host', 'host'], ['stall', 'stall'],
  ];
  for (const [sem, label] of list) {
    const s = document.createElement('span');
    const sw = document.createElement('i');
    sw.className = 'sw';
    sw.style.background = colorVar(sem);
    s.appendChild(sw);
    s.appendChild(document.createTextNode(label));
    el.appendChild(s);
  }
  return { el };
}

/** FPS counter — rolling average, text update ~4 Hz (no layout thrash). */
export function createFps(parent) {
  inject();
  const el = div('gpu-hud gpu-hud-fps gpu-hud-panel', parent);
  el.innerHTML = '<b>--</b> fps · <span class="calls">--</span> draws';
  const fpsEl = el.querySelector('b');
  const callsEl = el.querySelector('.calls');
  let acc = 0, frames = 0, fps = 0;
  return {
    el,
    /** frame(dt) — call once per rendered frame. */
    frame(dt, drawCalls) {
      acc += dt; frames++;
      if (acc >= 0.25) {
        fps = Math.round(frames / acc);
        acc = 0; frames = 0;
        fpsEl.textContent = String(fps);
        fpsEl.style.color = fps >= 55 ? '#76b900' : fps >= 30 ? '#ffb454' : '#ff5d5d';
        if (drawCalls != null) callsEl.textContent = String(drawCalls);
      }
    },
    get fps() { return fps; },
  };
}

/** Hover tooltip — follows the cursor; show/hide from your raycast handler. */
export function createTooltip(parent) {
  inject();
  const el = div('gpu-hud gpu-hud-tooltip gpu-hud-panel', parent);
  el.style.display = 'none';
  el.style.position = 'fixed';
  el.style.left = '0';
  el.style.top = '0';
  return {
    el,
    /** show(clientX, clientY, text) */
    show(x, y, text) {
      el.textContent = text;
      el.style.display = '';
      el.style.left = x + 'px';
      el.style.top = y + 'px';
    },
    hide() { el.style.display = 'none'; },
  };
}

/** Corner status chip — chapter · cycle · active flows. */
export function createStatus(parent) {
  inject();
  const el = div('gpu-hud gpu-hud-status gpu-hud-panel', parent);
  el.innerHTML = '<span class="ch"></span><span class="cy gpu-hud-mono"></span><span class="fl gpu-hud-mono"></span>';
  const ch = el.querySelector('.ch'), cy = el.querySelector('.cy'), fl = el.querySelector('.fl');
  syncTopChrome(parent);
  return {
    el,
    /** set({ chapter?, cycle?, flows? }) */
    set(s = {}) {
      // The chapter may ellipsize (or drop off very narrow screens): keep the
      // full string readable as a tooltip / accessible description either way.
      if ('chapter' in s) {
        ch.textContent = s.chapter ? '⌘ ' + s.chapter : '';
        ch.title = s.chapter || '';
        ch.setAttribute('aria-label', s.chapter || '');
      }
      if ('cycle' in s) cy.textContent = s.cycle != null ? 'CY ' + s.cycle : '';
      if ('flows' in s) fl.textContent = s.flows != null ? s.flows + ' FLOWS' : '';
    },
  };
}

/** Quality selector — High / Medium / Low / Auto segmented control. */
export function createQualityControls(parent, { governor } = {}) {
  inject();
  const el = div('gpu-hud gpu-hud-qsel gpu-hud-panel', parent);
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', 'Graphics quality');
  const modes = ['auto', 'high', 'medium', 'low'];
  const btns = new Map();
  for (const m of modes) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = m;
    b.addEventListener('click', () => {
      if (governor) governor.setMode(m);
      sync(m);
    });
    el.appendChild(b);
    btns.set(m, b);
  }
  const tier = document.createElement('span');
  tier.className = 'gpu-hud-tier gpu-hud-mono';
  el.appendChild(tier);
  syncTopChrome(parent);
  // Narrow viewports wrap the selector into extra rows; keep the legend below it.
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => syncTopChrome(parent)).observe(el);
  function sync(mode) {
    for (const [m, b] of btns) b.setAttribute('aria-pressed', String(m === mode));
    if (governor) {
      const info = governor.info();
      tier.textContent = compactTierLabel(info);
      tier.title = info; // full detail (mode, pause flag) on hover
      tier.setAttribute('aria-label', info);
    }
  }
  if (governor && governor.onTierChange) governor.onTierChange(() => sync(governor.mode));
  sync(governor ? governor.mode : 'auto');
  return { el, sync };
}

export default {
  inject, createNarration, createInspector, createMinimap, createControls,
  createLegend, createFps, createTooltip, createStatus, createQualityControls,
};
