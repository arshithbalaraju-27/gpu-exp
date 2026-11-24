/**
 * view.js — the node detail panel (spec §6).
 *
 * Right-side glass panel driven entirely by the manifest + NARRATIVE data:
 *   WHAT → WHY (aria-live) → numbers chips (era-qualified) → tradeoff chips
 *   → scenario buttons → deep-links → sibling strip.
 *
 * Graceful "narrative in progress" when why[] is empty (S4 hasn't written
 * the prose yet). Scenario buttons come from SCENARIOS ∩ narrative.scenarios
 * when the narrative names any, else from the catalog entries whose node
 * lists include the node's role (real data, never invented).
 *
 * Self-contained: injects its own scoped <style>, reuses hud.css classes where
 * the lab page links it. No three.js dependency — importable in bare Node.
 */

import { MANIFEST } from './manifest.js';
import { NARRATIVE, nodeNarrative } from '../data/tree-narrative.js';
import { SCENARIOS, runScenario } from './scenarios.js';

/* ============================================================================
 * Styles (injected once — the hud.css v2 design system, scoped to .tree-detail)
 * ========================================================================== */

const CSS = `
.tree-detail {
  position: fixed;
  top: 16px;
  right: 16px;
  width: min(340px, 32vw);
  max-height: calc(100vh - 32px);
  overflow-y: auto;
  padding: 18px 18px 14px;
  border-radius: 12px;
  background: rgba(11, 16, 23, 0.82);
  border: 1px solid var(--mood-accent, rgba(53, 208, 255, 0.22));
  box-shadow: 0 8px 32px rgba(0,0,0,0.45);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  color: #e8eef7;
  font: 13px/1.55 "Inter", "SF Pro Text", system-ui, sans-serif;
  pointer-events: auto;
  z-index: 20;
  transition: opacity 0.28s ease, transform 0.28s ease;
}
.tree-detail.is-hidden {
  opacity: 0;
  transform: translateX(12px);
  pointer-events: none;
}
.tree-detail-role {
  display: block;
  font: 600 10px/1 "SF Mono", "JetBrains Mono", monospace;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: rgba(53, 208, 255, 0.75);
  margin-bottom: 6px;
}
.tree-detail-name {
  margin: 0 0 10px;
  font: 700 17px/1.25 "Inter", system-ui, sans-serif;
  letter-spacing: 0.01em;
  color: #fff;
}
.tree-detail-what {
  margin: 0 0 12px;
  color: rgba(232, 238, 247, 0.88);
  font-size: 13px;
  line-height: 1.5;
}
.tree-detail-why {
  margin: 0 0 12px;
}
.tree-detail-why p {
  margin: 0 0 8px;
  color: rgba(232, 238, 247, 0.78);
  font-size: 12.5px;
  line-height: 1.6;
}
.tree-detail-why-more { display: none; }
.tree-detail-why.is-expanded .tree-detail-why-more { display: block; }
.tree-detail-why-toggle {
  display: inline-block;
  margin-top: 2px;
  padding: 0;
  border: none;
  background: none;
  color: rgba(53, 208, 255, 0.7);
  font: 500 11px/1.4 "Inter", system-ui, sans-serif;
  cursor: pointer;
  text-decoration: underline;
  text-underline-offset: 2px;
}
.tree-detail-why-toggle:hover { color: #35d0ff; }
.tree-detail-pending {
  display: inline-block;
  padding: 3px 10px;
  border-radius: 6px;
  background: rgba(255, 180, 84, 0.1);
  border: 1px solid rgba(255, 180, 84, 0.25);
  color: #ffb454;
  font: 500 11px/1.4 "SF Mono", monospace;
}
.tree-detail-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0 0 10px;
}
.tree-detail-chip {
  display: inline-flex;
  align-items: center;
  padding: 3px 9px;
  border-radius: 6px;
  font: 500 11px/1.3 "SF Mono", "JetBrains Mono", monospace;
  white-space: nowrap;
}
.tree-detail-chip-num {
  background: rgba(53, 208, 255, 0.1);
  border: 1px solid rgba(53, 208, 255, 0.22);
  color: #35d0ff;
}
.tree-detail-chip-trade {
  background: rgba(255, 77, 158, 0.08);
  border: 1px solid rgba(255, 77, 158, 0.2);
  color: #ff4d9e;
}
.tree-detail-chip-era {
  margin-left: 5px;
  opacity: 0.65;
  font-size: 9.5px;
}
.tree-detail-section-label {
  display: block;
  margin: 12px 0 6px;
  font: 600 9.5px/1 "SF Mono", monospace;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: rgba(232, 238, 247, 0.42);
}
.tree-detail-scenarios {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin: 0 0 10px;
}
.tree-detail-scen-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 11px;
  border-radius: 7px;
  border: 1px solid rgba(118, 185, 0, 0.25);
  background: rgba(118, 185, 0, 0.08);
  color: #b8e060;
  font: 500 12px/1.3 "Inter", system-ui, sans-serif;
  text-align: left;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s;
}
.tree-detail-scen-btn:hover {
  background: rgba(118, 185, 0, 0.18);
  border-color: rgba(118, 185, 0, 0.45);
}
.tree-detail-scen-btn.is-active {
  background: rgba(118, 185, 0, 0.22);
  border-color: rgba(118, 185, 0, 0.55);
}
.tree-detail-scen-btn .scen-dot {
  width: 6px; height: 6px;
  border-radius: 50%;
  background: #76b900;
  flex-shrink: 0;
}
.tree-detail-links a {
  color: rgba(53, 208, 255, 0.85);
  text-decoration: none;
  font-size: 12px;
}
.tree-detail-links a:hover { text-decoration: underline; }
.tree-detail-links li {
  margin: 3px 0;
  list-style: none;
}
.tree-detail-links ul { margin: 0; padding: 0; }
.tree-detail-siblings {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin: 10px 0 0;
  padding-top: 10px;
  border-top: 1px solid rgba(232, 238, 247, 0.08);
}
.tree-detail-sib {
  padding: 2px 8px;
  border-radius: 5px;
  background: rgba(232, 238, 247, 0.06);
  border: 1px solid rgba(232, 238, 247, 0.1);
  color: rgba(232, 238, 247, 0.6);
  font: 500 10px/1.5 "SF Mono", monospace;
  cursor: pointer;
  transition: background 0.12s, color 0.12s;
}
.tree-detail-sib:hover {
  background: rgba(53, 208, 255, 0.12);
  color: #35d0ff;
}
.tree-detail-sib.is-current {
  background: rgba(53, 208, 255, 0.18);
  border-color: rgba(53, 208, 255, 0.4);
  color: #fff;
}
`;

let styleInjected = false;
function injectStyles() {
  if (styleInjected || typeof document === 'undefined') return;
  const s = document.createElement('style');
  s.id = 'tree-detail-styles';
  s.textContent = CSS;
  document.head.appendChild(s);
  styleInjected = true;
}

/* ============================================================================
 * Panel
 * ========================================================================== */

/**
 * Create the detail panel.
 * @param {object} opts
 * @param {HTMLElement} opts.parent       - where to mount (document.body default)
 * @param {object} opts.stager            - TreeStager (for change events + drill)
 * @param {object} opts.manifest          - MANIFEST (defaults to imported)
 * @param {object} opts.narr              - NARRATIVE (defaults to imported)
 * @param {object} opts.ctx               - scenario run context {hud, director, ...}
 * @returns {{el: HTMLElement, show: (nodeId: string) => void, clear: () => void, dispose: () => void}}
 */
export function createTreeView({ parent, stager, manifest = MANIFEST, narr = NARRATIVE, ctx = {} } = {}) {
  injectStyles();
  const root = parent || (typeof document !== 'undefined' ? document.body : null);
  if (!root) return { el: null, show() {}, clear() {}, dispose() {} };

  const el = document.createElement('aside');
  el.className = 'tree-detail is-hidden';
  el.setAttribute('aria-live', 'polite');
  el.setAttribute('aria-label', 'Node detail');
  root.appendChild(el);

  let scenHandle = null;   // active scenario run handle
  let unsub = null;

  function stopScenario() {
    if (scenHandle) { try { scenHandle.stop(); } catch (_) {} scenHandle = null; }
  }

  function show(nodeId) {
    stopScenario();
    const node = typeof nodeId === 'string' ? manifest.nodeById(nodeId) : nodeId;
    if (!node) { clear(); return; }

    const role = manifest.roles[node.role];
    const narr_ = narr[node.role] || nodeNarrative(node, manifest) || {};
    const what = narr_.what || (role && role.name) || node.role;
    const why = Array.isArray(narr_.why) ? narr_.why : [];
    const numbers = Array.isArray(narr_.numbers) ? narr_.numbers : [];
    const tradeoffs = Array.isArray(narr_.tradeoffs) ? narr_.tradeoffs : [];
    const links = Array.isArray(narr_.links) ? narr_.links : [];

    // scenario ids: narrative's choices when any, else catalog entries whose
    // node-context lists include this role (real manager-authored data)
    let scenIds = (narr_.scenarios || []).filter((id) => SCENARIOS.has(id));
    if (scenIds.length === 0 && role) {
      scenIds = [...SCENARIOS.values()]
        .filter((s) => s.nodes.includes(node.role))
        .map((s) => s.id);
    }

    // sibling strip
    const sibs = manifest.siblingsOf(node.id);

    el.innerHTML = `
      <span class="tree-detail-role">${escapeHTML(role ? role.name : node.role)}</span>
      <h2 class="tree-detail-name">${escapeHTML(shortName(node.id, node.role, role))}</h2>
      <div class="tree-detail-what">${escapeHTML(what)}</div>
      <div class="tree-detail-why" id="treeDetailWhy">
        ${why.length > 0
          ? why.map((p, i) => `<p${i > 0 ? ' class="tree-detail-why-more"' : ''}>${escapeHTML(p)}</p>`).join('') +
            (why.length > 1 ? '<button class="tree-detail-why-toggle" type="button" aria-expanded="false">Show more</button>' : '')
          : '<span class="tree-detail-pending">Narrative in progress</span>'}
      </div>
      ${numbers.length > 0 ? `
        <span class="tree-detail-section-label">Numbers</span>
        <div class="tree-detail-chips">
          ${numbers.map((n) => `
            <span class="tree-detail-chip tree-detail-chip-num">
              ${escapeHTML(n.label)}: ${escapeHTML(String(n.value))}
              ${n.era ? `<span class="tree-detail-chip-era">${escapeHTML(n.era)}</span>` : ''}
            </span>`).join('')}
        </div>` : ''}
      ${tradeoffs.length > 0 ? `
        <span class="tree-detail-section-label">Tradeoffs</span>
        <div class="tree-detail-chips">
          ${tradeoffs.map((t) => `<span class="tree-detail-chip tree-detail-chip-trade">${escapeHTML(t)}</span>`).join('')}
        </div>` : ''}
      ${scenIds.length > 0 ? `
        <span class="tree-detail-section-label">Scenarios</span>
        <div class="tree-detail-scenarios">
          ${scenIds.map((id) => {
            const s = SCENARIOS.get(id);
            return `<button class="tree-detail-scen-btn" data-scen="${escapeHTML(id)}">
              <span class="scen-dot"></span>${escapeHTML(s ? s.title : id)}
            </button>`;
          }).join('')}
        </div>` : ''}
      ${links.length > 0 ? `
        <div class="tree-detail-links">
          <ul>
            ${links.map(([href, label]) => `<li><a href="${escapeHTML(href)}">${escapeHTML(label)} →</a></li>`).join('')}
          </ul>
        </div>` : ''}
      ${sibs.length > 1 ? `
        <div class="tree-detail-siblings">
          ${sibs.map((sn) => `<span class="tree-detail-sib${sn.id === node.id ? ' is-current' : ''}" data-id="${escapeHTML(sn.id)}">${escapeHTML(shortName(sn.id, sn.role, manifest.roles[sn.role]))}</span>`).join('')}
        </div>` : ''}
    `;
    el.classList.remove('is-hidden');

    // scenario button wiring
    for (const btn of el.querySelectorAll('.tree-detail-scen-btn')) {
      btn.addEventListener('click', () => {
        const id = btn.dataset.scen;
        stopScenario();
        for (const b of el.querySelectorAll('.tree-detail-scen-btn')) b.classList.remove('is-active');
        btn.classList.add('is-active');
        scenHandle = runScenario(id, ctx);
      });
    }
    // progressive WHY fold: first paragraph visible, rest behind a toggle
    const whyToggle = el.querySelector('.tree-detail-why-toggle');
    if (whyToggle) {
      whyToggle.addEventListener('click', () => {
        const whyEl = el.querySelector('.tree-detail-why');
        const expanded = whyEl.classList.toggle('is-expanded');
        whyToggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
        whyToggle.textContent = expanded ? 'Show less' : 'Show more';
      });
    }
    // sibling chips → drill
    for (const chip of el.querySelectorAll('.tree-detail-sib')) {
      chip.addEventListener('click', () => {
        const id = chip.dataset.id;
        if (id && stager && typeof stager.drillIn === 'function' && id !== node.id) {
          stager.drillIn(id);
        }
      });
    }
  }

  function clear() {
    stopScenario();
    el.classList.add('is-hidden');
    el.innerHTML = '';
  }

  function dispose() {
    stopScenario();
    if (unsub) { unsub(); unsub = null; }
    el.remove();
  }

  // auto-respond to stager focus changes
  if (stager && typeof stager.on === 'function') {
    unsub = stager.on('change', (ev) => {
      if (ev && ev.node) show(ev.node.id);
      else clear();
    });
  }

  return { el, show, clear, dispose };
}

/* ============================================================================
 * Helpers
 * ========================================================================== */

/** Short display name: role token + numeric address (sm.2.3 → "SM 2.3"). */
const ROLE_SHORT = {
  'gpu-package': 'GPU', 'host-interface': 'HostIF', 'pcie-bridge': 'PCIe',
  'nvlink-ports': 'NVLink', 'copy-engine': 'Copy', 'command-processor': 'GigaThread',
  gpc: 'GPC', 'raster-engine': 'Raster', sm: 'SM',
  'warp-scheduler': 'Sched', 'dispatch-unit': 'Dispatch', 'register-file-segment': 'Regs',
  'register-banks': 'Banks', 'shared-mem-l1': 'SMEM', 'shared-mem-banks': 'Banks',
  'instruction-cache': 'I$', 'constant-cache': 'C$', partition: 'SMSP',
  'fp32-row': 'FP32', warp: 'Warp', 'int32-row': 'INT32', 'tensor-core': 'Tensor',
  sfu: 'SFU', 'ld-st': 'LD/ST', fp64: 'FP64', 'crossbar-noc': 'NoC',
  'noc-sm-ports': 'SM ports', 'noc-l2-ports': 'L2 ports', 'l2-slice': 'L2',
  'cache-line': 'Line', 'memory-controller': 'MC', 'dram-channel': 'Channel',
  'hbm-stack': 'HBM', 'hbm-dram-dies': 'DRAM dies', 'hbm-interface': 'HBM PHY',
};

function shortName(id, roleKey, role) {
  const parts = id.split('.');
  const label = (roleKey && ROLE_SHORT[roleKey]) || (role ? role.name.split(' — ')[0].split(' ')[0] : '');
  if (parts[0] === 'gpc') {
    if (parts.length === 2) return `GPC ${parts[1]}`;
    return `${label} · GPC ${parts[1]}`;
  }
  if (parts[0] === 'sm') {
    const smTag = `SM ${parts[1]}.${parts[2]}`;
    if (parts.length === 3) return smTag;
    const mid = parts.slice(3);
    if (mid[0] === 'part') return `${label} · ${smTag} · P${mid[1]}`;
    if (/^\d+$/.test(mid[1] || '')) return `${label} ${mid[1]} · ${smTag}`;
    return `${label} · ${smTag}`;
  }
  if (parts.length >= 2 && /^\d+$/.test(parts[1])) {
    return parts.length === 2 ? `${label} ${parts[1]}` : `${label} · ${parts[0]} ${parts[1]}`;
  }
  return label;
}

function escapeHTML(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export default createTreeView;
