/**
 * engine/pages/tree-experience.js — THE shared wiring for every tree page.
 * (spec §11.6 frozen interface; S5 owns this file)
 *
 *   import { mountTreeExperience } from 'engine/pages/tree-experience.js';
 *   const tx = mountTreeExperience({ mount, pageMood, startNode, minHeight });
 *   // → { stager, nav, flows, machine, director, view,
 *   //     focusNode, runScenario, say, dispose, fps, drawCalls, states }
 *   // → null when WebGL is unavailable (boot.webglGate already showed the
 *   //   fallback banner; the page's 2D content stays visible).
 *
 * Boots in the engine-api §0 order:
 *   boot gate → fx.createStack({bloom,fxaa,logarithmicDepthBuffer}) → quality.attach
 *   → buildMachine → TreeStager.build → TreeNavigator.attach → HUD (breadcrumb
 *   + tree rail come from the navigator; detail panel/status/scenario controls/
 *   legend/quality/fps from engine/hud.js) → FlowSystem → frame loop.
 *
 * One renderer + one canvas per page. Tab hidden → no render (governor).
 * Mount scrolled out of view (embedded pages) → no render + HUD hidden.
 * Reduced motion plumbed into director/stager/navigator. Zero per-frame allocs.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

import * as boot from '../boot.js';
import { createStack } from '../fx.js';
import * as quality from '../quality.js';
import { buildMachine, applyMood } from '../machine/index.js';
import { CameraDirector } from '../camera-director.js';
import { FlowSystem } from '../flow.js';
import * as STATES from '../states.js';
import * as hud from '../hud.js';

import { MANIFEST } from '../tree/manifest.js';
import { TreeStager } from '../tree/staging.js';
import { TreeNavigator } from '../tree/navigation.js';
import { createTreeView } from '../tree/view.js';
import { SCENARIOS, runScenario as runScenarioRaw } from '../tree/scenarios.js';
import { NARRATIVE, nodeNarrative } from '../data/tree-narrative.js';
import { createNarrativeAdapter as createNarrativeAdapterImpl } from './narrative-adapter.js';
export { createNarrativeAdapter } from './narrative-adapter.js';

/* ============================================================================
 * Page CSS (scoped to .txp-* — the explorer chrome the pages don't own)
 * ========================================================================== */

const PAGE_CSS = `
.txp{position:relative;width:100%;height:100%;min-height:100vh;overflow:hidden;
  background:#07090d;isolation:isolate;}
.txp canvas{display:block;width:100%;height:100%;touch-action:none;outline:none;}
.txp-hud{position:absolute;inset:0;pointer-events:none;z-index:10;}
.txp-hud > *{pointer-events:none;}
.txp-hud .gpu-hud-panel{pointer-events:auto;}
.txp-hud.txp-hud-off{display:none;}
.txp-off{display:none !important;}

/* Reparented, mount-scoped HUD/chrome. Never fixed to a different section. */
.txp > .gpu-nav-chrome{position:absolute;inset:0;}
.txp .gpu-hud-qsel,.txp .gpu-hud-status{top:var(--txp-top,16px);}
.txp .gpu-nav-crumb{top:var(--txp-top,16px);max-width:calc(100% - 380px);}
.txp .gpu-nav-rail{top:calc(var(--txp-top,16px) + 48px);bottom:auto;max-height:calc(100% - 160px);}
.txp .tree-detail{position:absolute;top:calc(var(--txp-top,16px) + 48px);right:16px;
  max-height:calc(100% - var(--txp-top,16px) - 128px);}
.txp .tree-detail-pending{color:var(--amber,#ffb454);}
@media (max-width:760px){
  .txp{min-height:100svh;}
  .txp .gpu-nav-crumb{top:calc(var(--txp-top,16px) + 50px);max-width:calc(100% - 24px);
    white-space:nowrap;overflow-x:auto;}
  .txp .gpu-nav-rail{display:none;}
  .txp .tree-detail{top:auto;left:12px;right:12px;bottom:84px;width:auto;max-width:none;
    max-height:38%;padding:13px 14px 11px;}
  .txp .tree-detail-why p:not(:first-child),.txp .tree-detail-siblings{display:none;}
  .txp .gpu-hud-narration{bottom:64px;max-width:calc(100% - 24px);font-size:12px;padding:8px 12px;}
  .txp .gpu-hud-controls{left:12px;bottom:12px;max-width:calc(100% - 24px);}
  .txp .gpu-hud-fps{right:12px;bottom:64px;}
  .txp .gpu-hud-legend{display:none;}
  .txp .gpu-hud-qsel{max-width:calc(100% - 126px);padding:4px;gap:3px;}
  .txp .gpu-hud-qsel .gpu-hud-tier{display:none;}
  .txp .gpu-hud-qsel button{padding:7px 8px;font-size:10px;letter-spacing:0;}
  .txp .gpu-hud-qsel button{min-height:40px;}
}
@media (prefers-reduced-motion:reduce){
  .txp .tree-detail{transition:none;}
}
`;

let pageCssInjected = false;
function injectPageCss() {
  if (pageCssInjected || typeof document === 'undefined') return;
  const s = document.createElement('style');
  s.id = 'txp-page-styles';
  s.textContent = PAGE_CSS;
  document.head.appendChild(s);
  pageCssInjected = true;
}

/** Live mounts on this page — used by the keyboard hand-back gate. */
const LIVE_MOUNTS = new Set();

/* ============================================================================
 * Labels (compact — the breadcrumb/rail needs short tokens, view.js keeps
 * its own long-form names for the detail panel)
 * ========================================================================== */

const ROLE_SHORT = {
  'gpu-package': 'GPU', 'host-interface': 'Host', 'pcie-bridge': 'PCIe',
  'nvlink-ports': 'NVLink', 'copy-engine': 'Copy', 'command-processor': 'GigaThread',
  gpc: 'GPC', 'raster-engine': 'Raster', sm: 'SM',
  'warp-scheduler': 'Sched', 'dispatch-unit': 'Dispatch',
  'register-file-segment': 'Regs', 'register-banks': 'Banks',
  'shared-mem-l1': 'SMEM', 'shared-mem-banks': 'Banks',
  'instruction-cache': 'I$', 'constant-cache': 'C$', partition: 'SMSP',
  'fp32-row': 'FP32', warp: 'Warp', 'int32-row': 'INT32', 'tensor-core': 'Tensor',
  sfu: 'SFU', 'ld-st': 'LD/ST', fp64: 'FP64',
  'crossbar-noc': 'NoC', 'noc-sm-ports': 'SM ports', 'noc-l2-ports': 'L2 ports',
  'l2-slice': 'L2', 'cache-line': 'Line', 'memory-controller': 'MC',
  'dram-channel': 'Channel', 'hbm-stack': 'HBM', 'hbm-dram-dies': 'DRAM dies',
  'hbm-interface': 'HBM PHY',
};

function shortLabel(node, role) {
  const token = ROLE_SHORT[node.role] ||
    (role ? String(role.name).split(' — ')[0].split(' ')[0] : node.role);
  const p = String(node.id).split('.');
  if (p[0] === 'gpc') {
    if (p.length === 2) return `GPC ${p[1]}`;
    return `${token} · GPC ${p[1]}`;
  }
  if (p[0] === 'sm') {
    const smTag = `SM ${p[1]}.${p[2]}`;
    if (p.length === 3) return smTag;
    const tail = p.slice(3);
    if (tail[0] === 'part' && tail.length === 2) return `SMSP ${tail[1]} · ${smTag}`;
    if (tail.length === 1) return `${token} · ${smTag}`;
    if (/^\d+$/.test(tail[tail.length - 1])) return `${token} ${tail[tail.length - 1]} · ${smTag}`;
    return `${token} · ${smTag}`;
  }
  if (p.length >= 2 && /^\d+$/.test(p[1] || '')) {
    return p.length === 2 ? `${token} ${p[1]}` : `${token} · ${p[0]} ${p[1]}`;
  }
  return token;
}

function labelFor(nodeId) {
  const n = MANIFEST.nodeById(nodeId);
  if (!n) return nodeId;
  return shortLabel(n, MANIFEST.roles[n.role]);
}

/* ============================================================================
 * Narrative adapter — view.js owns presentation, NARRATIVE owns the prose.
 * Missing/corrupt data is stated explicitly; production never pretends that a
 * placeholder is educational content (and never shows "Narrative in progress").
 * The implementation lives in engine/pages/narrative-adapter.js (dependency-free,
 * importable in bare Node tests) and is re-exported above.
 * ========================================================================== */

function createNarrativeAdapter(manifest = MANIFEST, source = NARRATIVE) {
  return createNarrativeAdapterImpl(manifest, source);
}

/* ============================================================================
 * Anchor proxies — give every manifest node a live Object3D with a manifest
 * hint, so TreeNavigator can fly to nodes that have no machine component
 * (anchorPlan nodes: hostIF bits, NoC ports, HBM internals, SM interiors).
 * ========================================================================== */

function buildAnchorProxies(machine, camera) {
  const proxies = new Map();
  const framedHint = (source) => {
    const h = source || { dir: [0.35, 0.5, 1], dist: 26, fov: 40 };
    // Authored shots are composed for landscape. Preserve their usable width
    // on portrait screens instead of cropping the focused physical part.
    // The getter follows live aspect changes (including device rotation).
    return { ...h, get dist() {
      return (h.dist || 26) * Math.max(1, 1.15 / Math.max(0.35, camera.aspect || 1.6));
    } };
  };

  function proxyFor(node) {
    if (proxies.has(node.id)) return proxies.get(node.id);
    let proxy = null;
    if (node.anchor) {
      const target = machine.anchor(node.anchor);
      if (target) {
        proxy = new THREE.Object3D();
        target.add(proxy); // local (0,0,0) — tracks the machine part live
      }
    } else if (node.anchorPlan) {
      const baseId = node.anchorPlan.sm || node.anchorPlan.base;
      const target = baseId ? machine.anchor(baseId) : null;
      if (target) {
        const off = node.anchorPlan.local || node.anchorPlan.offset || [0, 0, 0];
        proxy = new THREE.Object3D();
        proxy.position.set(off[0], off[1], off[2]);
        target.add(proxy);
      }
    }
    if (proxy) proxy.userData.hint = framedHint(node.hint);
    proxies.set(node.id, proxy);
    return proxy;
  }

  return {
    proxyFor,
    dispose() {
      for (const p of proxies.values()) if (p && p.parent) p.parent.remove(p);
      proxies.clear();
    },
  };
}

/* ============================================================================
 * mountTreeExperience — the frozen §11.6 entry point
 * ========================================================================== */

/**
 * @param {object} opts
 * @param {HTMLElement} opts.mount       - element that will hold canvas + HUD
 * @param {string}      [opts.pageMood]  - machine mood: boot|software|hardware|
 *                                          execution|memory|matmul (default hardware)
 * @param {string}      [opts.startNode] - manifest node id to focus on boot
 * @param {string}      [opts.minHeight] - CSS min-height for the mount
 * @param {string}      [opts.keyGuard]  - 'strict' (default): while the mount is
 *                                          out of view, tree keys go back to the
 *                                          page. 'soft': Enter/Escape still flow
 *                                          (for pages with their own global keys).
 * @returns {object|null} the experience handle, or null when WebGL is missing
 */
export function mountTreeExperience({ mount, pageMood = 'hardware', startNode = null, minHeight = null, keyGuard = 'strict' } = {}) {
  if (!mount || typeof document === 'undefined') return null;
  injectPageCss();

  /* ---- 0. boot gate ------------------------------------------------------ */
  const gate = boot.webglGate({ mount });
  if (!gate.ok) return null; // banner installed; the page's 2D content stays
  const reducedMotion = gate.reducedMotion;

  /* ---- 1. DOM shell ------------------------------------------------------ */
  mount.classList.add('txp');
  if (minHeight) mount.style.minHeight = minHeight;
  const hudroot = document.createElement('div');
  hudroot.className = 'txp-hud';
  mount.appendChild(hudroot);

  const rect = () => {
    const r = mount.getBoundingClientRect();
    const w = Math.max(2, r.width || window.innerWidth);
    const h = Math.max(2, r.height || window.innerHeight);
    return { w, h };
  };

  /* ---- 2. scene / renderer / camera ------------------------------------- */
  const size0 = rect();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, size0.w / size0.h, 0.5, 1200);
  const stack = createStack({
    scene, camera, bloom: true, fxaa: true, logarithmicDepthBuffer: true,
  });
  mount.appendChild(stack.canvas);

  // OrbitControls BEFORE navigator.attach (its wheel listener must run first)
  const controls = new OrbitControls(camera, stack.canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxDistance = 420;
  controls.minDistance = 1.5;

  /* ---- 3. the machine ---------------------------------------------------- */
  const machine = buildMachine(scene, { mood: pageMood });
  applyMood(machine, pageMood, { duration: 0 });

  /* ---- 4. camera director ------------------------------------------------- */
  const director = new CameraDirector({ camera, controls, reducedMotion });

  /* ---- 5. quality governor -------------------------------------------------- */
  const governor = quality.attach(stack, {
    width: size0.w, height: size0.h,
    onApply: (tier) => { machine.setEmissiveScale(tier.glow); },
  });

  /* ---- 6. flows ------------------------------------------------------------ */
  const flows = new FlowSystem(scene, { timeScale: 1.0, qualityScale: 1 });

  /* ---- 7. stager + navigator (ONE camera authority) ----------------------------- */
  // TreeStager also works headless with no page director. TreeNavigator owns
  // page flights via the authored anchor hints below; giving both systems the
  // same live director makes TreeStager.setFocusPath() overwrite Navigator's
  // flyToAnchor() and produces mismatched breadcrumb/detail camera states.
  const stager = new TreeStager({ machine, scene, director: null, camera, reducedMotion });
  stager.build();

  const proxies = buildAnchorProxies(machine, camera);

  // machine facade for the navigator: anchor(nodeId) resolves through the
  // proxy registry so anchorPlan nodes fly correctly.
  const navMachine = {
    anchor(id) {
      const n = MANIFEST.nodeById(id);
      const p = n && proxies.proxyFor(n);
      if (p) return p;
      return machine.anchor(id);
    },
    anchorWorld(id, out) {
      const n = MANIFEST.nodeById(id);
      const p = n && proxies.proxyFor(n);
      if (p) return p.getWorldPosition(out);
      return machine.anchorWorld(id, out);
    },
  };

  const tree = {
    rootId: 'gpu',
    nodeById: (id) => MANIFEST.nodeById(id),
    childrenOf: (id) => MANIFEST.childrenOf(id).map((n) => n.id),
    parentOf: (id) => {
      const p = MANIFEST.parentOf(id);
      return p ? p.id : null;
    },
    pathTo: (id) => MANIFEST.pathTo(id).map((n) => n.id),
    anchorOf: (id) => id, // the facade resolves node ids directly
    metaOf: (id) => {
      const n = MANIFEST.nodeById(id);
      if (!n) return null;
      const role = MANIFEST.roles[n.role];
      return { label: shortLabel(n, role), name: role ? role.name : n.role, node: n };
    },
  };

  // page-owned raycast: (clientX, clientY) → manifest node id (or null)
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let pickList = null;
  function pick(cx, cy) {
    const r = stack.canvas.getBoundingClientRect();
    pointer.x = ((cx - r.left) / r.width) * 2 - 1;
    pointer.y = -((cy - r.top) / r.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    if (!pickList) pickList = machine.pickables.concat(stager.pickables);
    const hits = raycaster.intersectObjects(pickList, false);
    for (let i = 0; i < hits.length; i++) {
      const id = stager.nodeAt(hits[i].object, hits[i].instanceId);
      if (id) return id;
    }
    return null;
  }

  /* ---- 8. HUD --------------------------------------------------------------- */
  const narration = hud.createNarration(hudroot);
  const tooltip = hud.createTooltip(hudroot);
  const status = hud.createStatus(hudroot);
  const fpsMeter = hud.createFps(hudroot);
  hud.createLegend(hudroot);
  hud.createQualityControls(hudroot, { governor });

  /* ---- 9. scenario layer ------------------------------------------------------
   * One active scenario at a time. Runners started from the detail panel's own
   * buttons (view.js keeps the handle) are observed through the shared ctx and
   * driven through flows.setPaused + a narration/cycle gate; page-level runs
   * (hero buttons, labs, deep-links, Space with nothing running) return a full
   * handle that the transport controls completely own.
   * --------------------------------------------------------------------------- */
  const TITLE_TO_ID = new Map([...SCENARIOS.values()].map((s) => [s.title, s.id]));
  let active = null;          // page-owned runner handle
  let lastScenarioId = null;  // most recently started scenario (either owner)
  let scenarioPaused = false;
  let transportSpeed = 2;

  const scenarioHud = {
    narration: {
      say(html, sem) { if (!scenarioPaused) narration.say(html, sem); },
    },
    status: {
      set(s = {}) {
        if (s && s.chapter && TITLE_TO_ID.has(s.chapter)) {
          if (active && active.meta && active.meta.title !== s.chapter) killActive();
          lastScenarioId = TITLE_TO_ID.get(s.chapter);
        }
        if (scenarioPaused && 'cycle' in s) return; // freeze the readout while paused
        status.set(s);
      },
    },
  };

  const scenarioCtx = {
    machine,          // real machine: scenarios fly to machine anchors (xsm.*, sm.*, …)
    flows,
    states: STATES,   // states.js module (WarpBar, Barrier, …)
    hud: scenarioHud,
    director,
    cycleSink(n) { if (!scenarioPaused) status.set({ cycle: n }); },
  };

  function killActive() {
    if (active) { try { active.stop(); } catch (_) { /* teardown never throws */ } }
    active = null;
    scenarioPaused = false;
    controlsBar.setPlaying(false);
  }

  function firstScenarioFor(nodeId) {
    let n = MANIFEST.nodeById(nodeId);
    while (n) {
      const narr = nodeNarrative(n.id) || {};
      for (const id of narr.scenarios || []) if (SCENARIOS.has(id)) return id;
      n = n.parentId ? MANIFEST.nodeById(n.parentId) : null;
    }
    return null;
  }

  /** Page-level scenario start (full transport control). §11.6 return API. */
  function runScenario(id) {
    if (!SCENARIOS.has(id)) return null;
    killActive();
    active = runScenarioRaw(id, scenarioCtx);
    lastScenarioId = id;
    scenarioPaused = false;
    status.set({ chapter: SCENARIOS.get(id).title, cycle: 0 });
    controlsBar.setPlaying(true);
    controlsBar.setSpeed(transportSpeed);
    active.setSpeed(transportSpeed);
    return active;
  }

  function transport(action) {
    if (active) {
      if (action === 'toggle') {
        if (active.playing) { active.pause(); controlsBar.setPlaying(false); }
        else { active.play(); controlsBar.setPlaying(true); }
      } else if (action === 'step') {
        if (active.playing) { active.pause(); controlsBar.setPlaying(false); }
        active.step();
      } else if (action === 'reset') {
        active.reset();
        scenarioPaused = false;
        controlsBar.setPlaying(true);
      }
      return;
    }
    if (lastScenarioId) {
      // a scenario is running from the detail panel (view.js owns the handle)
      if (action === 'toggle') {
        scenarioPaused = !scenarioPaused;
        flows.setPaused(scenarioPaused);
        controlsBar.setPlaying(!scenarioPaused);
      } else if (action === 'reset') {
        const btn = view.el ? view.el.querySelector(`[data-scen="${lastScenarioId}"]`) : null;
        if (btn) btn.click(); // restart through the panel's own wiring
        scenarioPaused = false;
        flows.setPaused(false);
        controlsBar.setPlaying(true);
      }
      // 'step' needs the handle — not available for panel-owned runs
      return;
    }
    if (action === 'toggle' || action === 'step') {
      const id = firstScenarioFor(nav.getFocus().id);
      if (id) runScenario(id);
    }
  }

  const controlsBar = hud.createControls(hudroot, {
    onPlay: () => {
      if (active) { active.play(); controlsBar.setPlaying(true); }
      else if (lastScenarioId && scenarioPaused) transport('toggle');
      else transport('toggle'); // starts the focus node's first scenario
    },
    onPause: () => {
      if (active) { active.pause(); controlsBar.setPlaying(false); }
      else if (lastScenarioId && !scenarioPaused) transport('toggle');
    },
    onStep: () => transport('step'),
    onReset: () => transport('reset'),
    onSpeed: (v) => {
      transportSpeed = v;
      if (active) active.setSpeed(v);
    },
  });
  controlsBar.setSpeed(transportSpeed);

  /** HUD visibility (page hero phases + the navigator's H key both land here). */
  let hudOn = true;
  function setHudVisible(v) {
    hudOn = !!v;
    hudroot.classList.toggle('txp-hud-off', !hudOn);
  }

  /* ---- 10. navigator -------------------------------------------------------- */
  const nav = new TreeNavigator({
    stager, director,
    machine: navMachine,
    hud: { narration }, // focus announcements — never gated by scenario pause
    reducedMotion,
    tree,
    pick,
  });
  // Navigation installs fixed chrome on body by default. Scope it to this
  // mount immediately so embedded explorers (hardware/labs) stay on-canvas.
  const navChrome = document.querySelector('.gpu-nav-chrome');
  if (navChrome) mount.appendChild(navChrome);
  nav.attach(stack.canvas);

  nav.on('scenario', ({ action }) => transport(action));
  nav.on('focus', ({ node, level }) => {
    status.set({ chapter: `${(node && (node.label || node.name)) || node.id} · L${level}` });
  });
  nav.on('hud', ({ visible }) => setHudVisible(visible));

  /* ---- 11. detail panel (real NARRATIVE; missing-data state stays honest) ---- */
  const narrative = createNarrativeAdapter(MANIFEST, NARRATIVE);
  const view = createTreeView({ parent: hudroot, stager, narr: narrative.entries, ctx: scenarioCtx });
  // stager.build() emits its root change before the view subscribes. Seed it.
  if (startNode && MANIFEST.nodeById(startNode)) view.show(startNode);
  else view.show('gpu');
  if (narrative.missing.length) {
    console.warn('[tree-experience] narrative data missing for roles:', narrative.missing.join(', '));
  }

  /* ---- 12. hover / click -------------------------------------------------------- */
  let hoverId = null;
  let hoverCursor = '';
  const setCursor = (c) => { if (c !== hoverCursor) { hoverCursor = c; stack.canvas.style.cursor = c; } };
  stack.canvas.addEventListener('pointermove', (e) => {
    const id = pick(e.clientX, e.clientY);
    if (!id) {
      setCursor('');
      if (hoverId) { stager.setHover(null); machine.setHover(null); hoverId = null; tooltip.hide(); }
      return;
    }
    setCursor('pointer');
    if (id !== hoverId) {
      hoverId = id;
      stager.setHover(id);
      const node = MANIFEST.nodeById(id);
      if (node && node.anchor && machine.describe(node.anchor)) machine.setHover(node.anchor);
    }
    const n = MANIFEST.nodeById(id);
    const role = n && MANIFEST.roles[n.role];
    tooltip.show(e.clientX, e.clientY,
      `${labelFor(id)} · ${role ? role.name : (n ? n.role : '')}`);
  });
  stack.canvas.addEventListener('pointerleave', () => {
    if (hoverId) { stager.setHover(null); machine.setHover(null); hoverId = null; }
    tooltip.hide();
  });
  stack.canvas.addEventListener('click', (e) => {
    const id = pick(e.clientX, e.clientY);
    if (!id) return;
    if (id !== nav.getFocus().id) nav.focusNode(id);
  });

  /* ---- 13. visibility gating (embedded pages) ------------------------------------ */
  const chromeRoot = navChrome || document.querySelector('.gpu-nav-chrome');
  let inView = true;
  const visState = { get inView() { return inView; } };
  LIVE_MOUNTS.add(visState);
  const visObserver = typeof IntersectionObserver !== 'undefined'
    ? new IntersectionObserver((entries) => {
        const on = !!(entries[entries.length - 1] && entries[entries.length - 1].isIntersecting);
        if (on === inView) return;
        inView = on;
        hudroot.classList.toggle('txp-off', !on);
        if (chromeRoot) chromeRoot.classList.toggle('txp-off', !on);
      }, { threshold: 0.02 })
    : null;
  if (visObserver) visObserver.observe(mount);

  // Keyboard hand-back: the navigator binds its keys to window for the whole
  // page's lifetime. While EVERY live tree mount on this page is scrolled out
  // of view, swallow those keys in the capture phase so arrows/Space keep
  // scrolling the document normally (curriculum, encyclopedia, labs text…).
  const NAV_KEYS = new Set(['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight',
    'Enter', 'Escape', 'Backspace', ' ', 'Spacebar', '.', 'p', 'P', 'r', 'R', '?', 'h', 'H']);
  const SOFT_PASS = keyGuard === 'soft' ? new Set(['Enter', 'Escape']) : null;
  const onKeyGate = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return; // nav ignores these too
    if (!NAV_KEYS.has(e.key)) return;
    if (SOFT_PASS && SOFT_PASS.has(e.key)) return;  // page has its own Enter/Esc users
    const t = e.target;
    if (t && typeof t.closest === 'function' &&
        t.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]')) return;
    for (const m of LIVE_MOUNTS) { if (m.inView) return; } // some explorer owns the keys
    e.stopImmediatePropagation();                          // nobody is looking — give them back
  };
  window.addEventListener('keydown', onKeyGate, true); // capture beats nav's bubble listener

  /* ---- 14. resize ------------------------------------------------------------------- */
  const sizeObserver = typeof ResizeObserver !== 'undefined'
    ? new ResizeObserver(() => {
        const { w, h } = rect();
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        governor.resize(w, h);
        pickList = null; // pickables list may have changed
      })
    : null;
  if (sizeObserver) sizeObserver.observe(mount);
  const onWinResize = () => {
    const { w, h } = rect();
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    governor.resize(w, h);
  };
  window.addEventListener('resize', onWinResize);

  /* ---- 15. the frame loop -------------------------------------------------------------- */
  let rafId = 0;
  let last = performance.now();
  const stats = { frames: 0, seconds: 0, drawCalls: 0, fps: 0 };

  // Page hooks (hero reticle tracking, orbit scrubbing, QA probes).
  const frameCbs = new Set();
  function onFrame(cb) {
    if (typeof cb === 'function') {
      frameCbs.add(cb);
      return () => frameCbs.delete(cb);
    }
    return () => {};
  }

  // World position of a manifest node, for page-owned screen-space overlays.
  const _wout = new THREE.Vector3();
  const _worldScratch = { x: 0, y: 0, z: 0 };
  function worldOf(nodeId) {
    const n = MANIFEST.nodeById(nodeId);
    if (!n) return null;
    const p = proxies.proxyFor(n);
    if (p) {
      p.updateWorldMatrix(true, false);
      p.getWorldPosition(_wout);
    } else if (!machine.anchorWorld(n.anchor || nodeId, _wout)) {
      return null;
    }
    _worldScratch.x = _wout.x;
    _worldScratch.y = _wout.y;
    _worldScratch.z = _wout.z;
    return _worldScratch;
  }

  function frame(now) {
    rafId = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!governor.shouldRender() || !inView) return; // hidden tab / scrolled away

    machine.update(dt);   // shared tween clock + labels
    nav.update(dt);       // depth spring (crossings trigger stager + flights)
    director.update(dt);
    flows.update(dt);
    stager.update(dt);    // hover pulse
    fpsMeter.frame(dt, stack.info().drawCalls);
    stack.render(dt);
    governor.frame(dt);

    stats.frames++;
    stats.seconds += dt;
    stats.drawCalls = stack.info().drawCalls;
    stats.fps = fpsMeter.fps;

    if (frameCbs.size) {
      for (const cb of frameCbs) { try { cb(dt, stats); } catch (_) { /* page hook */ } }
    }
  }
  rafId = requestAnimationFrame(frame);

  /* ---- 16. initial focus ----------------------------------------------------------------- */
  if (startNode && MANIFEST.nodeById(startNode)) {
    nav.focusNode(startNode);
  }

  /* ---- 17. the handle ---------------------------------------------------------------------- */
  return {
    stager, nav, flows, machine, director, view, governor, stack,
    scenarios: SCENARIOS,
    mount, controls, camera, canvas: stack.canvas, hudRoot: hudroot,
    reducedMotion,
    onFrame, worldOf, setHudVisible,
    get hudVisible() { return hudOn; },
    focusNode(id) { if (MANIFEST.nodeById(id)) nav.focusNode(id); },
    runScenario,
    say(html, sem) { narration.say(html, sem); },
    get fps() { return fpsMeter.fps; },
    get drawCalls() { return stack.info().drawCalls; },
    get stats() { return stats; },
    get activeScenario() { return active ? active.meta.id : (lastScenarioId && !scenarioPaused ? lastScenarioId : null); },
    get inView() { return inView; },
    narrativeMissing: narrative.missing.slice(),
    dispose() {
      cancelAnimationFrame(rafId);
      killActive();
      scenarioPaused = false;
      try { flows.setPaused(false); } catch (_) {}
      window.removeEventListener('keydown', onKeyGate, true);
      LIVE_MOUNTS.delete(visState);
      frameCbs.clear();
      nav.dispose();
      view.dispose();
      stager.dispose();
      proxies.dispose();
      flows.dispose();
      machine.dispose();
      window.removeEventListener('resize', onWinResize);
      if (visObserver) visObserver.disconnect();
      if (sizeObserver) sizeObserver.disconnect();
      hudroot.remove();
      stack.dispose();
      mount.classList.remove('txp');
      if (minHeight) mount.style.minHeight = '';
    },
  };
}

export default mountTreeExperience;
