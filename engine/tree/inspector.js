/**
 * inspector.js — the composed inspector card (S8 "tree-cards", spec §6 of
 * docs/tree-cards-spec.md).
 *
 * The inspector is part of the zoom choreography, not an afterthought overlay:
 *   • it docks on the side with the largest unoccluded rectangle and NEVER
 *     overlaps more than 5% of the focus node's projected bbox (pure rule,
 *     measurable via metrics());
 *   • when docking alone cannot satisfy that (the root die is wider than the
 *     viewport minus the rail), the camera bias adapter fires: the entry pose
 *     is laterally shifted so the focus lands at the rail-free centroid. The
 *     requested long-term owner of this is the framing stream (S7) via
 *     view.signalInspectorRect(w, h); until then the bias is applied here via
 *     the public CameraDirector API (spec §1.1);
 *   • drill choreography: previous card exits (100 ms) → camera flight → the
 *     next card arrives AFTER ~70% of camera travel. Reduced motion: instant;
 *   • the card never scales with depth (complaint "shrink to nothing at
 *     depth ≥ 3" is dead by construction);
 *   • live scenario values bind to the runner's documented surface (ctx.cycleSink)
 *     inside a pinned, tabular-nums strip so numbers churn without layout
 *     jitter;
 *   • an anchored 1 px connector ties the card to the focus node, drawn only
 *     when legal (≥ 16 px from the title) and while the camera is at rest;
 *   • mobile (≤ 820 px / coarse pointer): bottom sheet with three snap points
 *     (peek 35% · half 65% · full 95%), draggable + keyboard operable.
 *
 * Structure: PURE layout math first (no DOM, no THREE types in signatures —
 * node-testable), then the browser controller. Zero per-frame allocations:
 * projected corners, predicted camera, and scratch vectors are preallocated.
 *
 * Read-only bridge (nothing outside this file is modified):
 *   stager.on('change') · machine.anchorWorld/meshes · manifest node fields ·
 *   camera + renderer canvas · director.flyTo (public) · runScenario(ctx.cycleSink)
 */

import * as THREE from 'three';
import { MANIFEST, SM_INTERIOR } from './manifest.js';
import { NARRATIVE, nodeNarrative } from '../data/tree-narrative.js';
import { SCENARIOS, runScenario } from './scenarios.js';
import { PALETTE, SEM } from '../palette.js';
import { ENCYCLOPEDIA } from '../data/encyclopedia.js';

/* ============================================================================
 * 1. Constants (spec §2 / §6 — the timings table)
 * ========================================================================== */

const SIDE_MARGIN = 16;              // px between card and viewport edge
const SAFE_TOP = 72;                 // status chip / helpbar row
const SAFE_BOTTOM = 56;              // fps meter / narration row
const MAX_OVERLAP = 0.05;            // ≤ 5% of the focus bbox (rule 2)
const HYSTERESIS_MS = 800;           // side-swap persistence (rule 1)
const SPEED_THRESHOLD = 5;           // world units/s — camera "in motion"
const TITLE_CLEARANCE = 16;          // px — connector vs card title (rule 6)
const DRILL_FLIGHT_MS = 1200;        // stager's own flight (staging.js)
const REDUCED_FLIGHT_MS = 300;       // stager's reduced-motion flight
const EXIT_MS = 100;                 // previous card exit
const ENTER_MS = 240;                // card arrival (after 70% of travel)
const SIDE_SLIDE_MS = 240;           // steady-state side swap
const ARRIVAL_FRACTION = 0.7;        // content arrives as the scene settles
const SHEET_SNAPS = [0.35, 0.65, 0.95]; // peek · half · full (rule 7)
const FLING_VELOCITY = 500;          // px/s — drag velocity that picks next snap
const CARD_W = 340;                  // desktop rail width — fixed at every depth
const DEFAULT_MOBILE_QUERY = '(max-width: 820px), (pointer: coarse)';

/** Scenarios whose cycleSink value counts transactions, not cycles
 *  (their defs accumulate transaction totals into cycle() — scenarios.js). */
const LIVE_LABEL = { 'coalesce-32': 'TX', 'tiling-traffic': 'TX' };

/** role → encyclopedia entry (3 factual bullets; real data only). */
const ROLE_FACTS = {
  'gpu-package': null,
  'host-interface': 'pcie',
  'pcie-bridge': 'pcie',
  'nvlink-ports': 'nvlink',
  'copy-engine': 'copy',
  'command-processor': 'pcie',
  'gpc': 'gpc',
  'raster-engine': 'raster',
  'sm': 'sm',
  'warp-scheduler': 'wsc',
  'dispatch-unit': 'disp',
  'register-file-segment': 'regfile',
  'register-banks': 'regfile',
  'shared-mem-l1': 'smem',
  'shared-mem-banks': 'smem',
  'instruction-cache': 'icache',
  'constant-cache': 'constc',
  partition: 'smzoom',
  'fp32-row': 'fp32',
  warp: 'wsc',
  'int32-row': 'int32',
  'tensor-core': 'tensor',
  sfu: 'sfu',
  'ld-st': 'ldst',
  fp64: 'fp64',
  'crossbar-noc': 'xbar',
  'noc-sm-ports': 'xbar',
  'noc-l2-ports': 'xbar',
  'l2-slice': 'l2',
  'cache-line': 'l2',
  'memory-controller': 'memctrl',
  'dram-channel': 'memctrl',
  'hbm-stack': 'hbm',
  'hbm-dram-dies': 'hbm',
  'hbm-interface': 'hbm',
};

/** Rough world sizes for teaching nodes (bind.type === 'teaching'). */
const TEACHING_SIZE = {
  warp: [2.6, 0.35, 0.5], banks: [2.4, 0.35, 0.4], line: [2.6, 0.35, 0.7],
  channel: [3.2, 0.35, 0.6], if: [3.2, 0.35, 0.6], dies: [2.6, 1.6, 2.6],
};

/* ============================================================================
 * 2. Pure layout math (no DOM, no THREE — tests live in tests/tree-cards.test.js)
 * ========================================================================== */

/** |a ∩ b| / |b| — overlap of a onto b (rule 2 measures against the FOCUS). */
export function overlapFraction(a, b) {
  if (!b || b.w <= 0 || b.h <= 0) return 0;
  const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return (x * y) / (b.w * b.h);
}

/** Free strip (px) on each side of the focus rect, clamped to the viewport. */
export function freeStrips(viewport, focus) {
  const left = Math.max(0, Math.min(focus.x, viewport.w));
  const right = Math.max(0, Math.min(viewport.w - (focus.x + focus.w), viewport.w));
  return { left, right };
}

/**
 * The card's docked px rect (pure). Vertically centered on the focus rect,
 * clamped to the safe insets; flush to the chosen side's margin.
 */
export function dockRect(side, viewport, focus, cardSize, safeInsets) {
  const top = safeInsets?.top ?? SAFE_TOP;
  const bottom = safeInsets?.bottom ?? SAFE_BOTTOM;
  const x = side === 'left' ? SIDE_MARGIN : viewport.w - cardSize.w - SIDE_MARGIN;
  const cy = focus.y + focus.h / 2;
  const maxY = Math.max(top, viewport.h - cardSize.h - bottom);
  const y = Math.min(Math.max(top, cy - cardSize.h / 2), maxY);
  return { x, y, w: cardSize.w, h: cardSize.h };
}

/**
 * Rule 1 + rule 2 in one decision. Pure — the caller supplies `now`.
 *
 *   • candidate sides score by (fits without >MAX_OVERLAP, then strip size);
 *   • `immediate` (fresh drill placement): pick the best side now, but keep
 *     the current side whenever it still satisfies the ≤5% rule — cross-drill
 *     stability ("same place every drill" complaint);
 *   • steady state (immediate=false): a swap requires the other side to have
 *     been continuously preferred for ≥ hysteresisMs (no flip-flop on drift);
 *   • needsBias: neither side satisfies the ≤5% rule → camera bias required.
 *
 * @returns {{side:'left'|'right', prefSide:'left'|'right', prefSince:number,
 *            fits:boolean, needsBias:boolean, overlapFrac:number}}
 */
export function chooseDockSide({
  viewport, focus, cardSize, safeInsets,
  currentSide = null, prefSide = null, prefSince = 0, now = 0,
  hysteresisMs = HYSTERESIS_MS, maxOverlap = MAX_OVERLAP, immediate = false,
}) {
  const strips = freeStrips(viewport, focus);
  const rects = {
    left: dockRect('left', viewport, focus, cardSize, safeInsets),
    right: dockRect('right', viewport, focus, cardSize, safeInsets),
  };
  const ov = {
    left: overlapFraction(rects.left, focus),
    right: overlapFraction(rects.right, focus),
  };
  const ok = { left: ov.left <= maxOverlap, right: ov.right <= maxOverlap };

  // best candidate: a satisfying side beats an unsatisfying one; then strip
  let best;
  if (ok.left && ok.right) best = strips.left >= strips.right ? 'left' : 'right';
  else if (ok.left) best = 'left';
  else if (ok.right) best = 'right';
  else best = ov.left <= ov.right ? 'left' : 'right'; // least-bad + bias

  const fits = ok.left || ok.right;
  const needsBias = !fits;
  const result = (side) => ({
    side, prefSide: best, prefSince: best === prefSide ? prefSince : now,
    fits, needsBias, overlapFrac: ov[side],
  });

  if (!currentSide) return result(best);            // first placement
  if (best === currentSide) return result(currentSide);

  // fresh drill: keep the current side when it still satisfies the rule
  if (immediate && ok[currentSide]) return result(currentSide);

  if (immediate) return result(best);                // current side unusable

  // steady state: hysteresis — swap only after a continuous preference
  if (prefSide === best && now - prefSince >= hysteresisMs) {
    return result(best);
  }
  return { ...result(currentSide), prefSide: best, prefSince: best === prefSide ? prefSince : now };
}

/**
 * World-space lateral shift that moves a distance-`dist` object's projection
 * by `railW/2` px (so the focus centroid lands at the rail-free centroid):
 *   pxShift = worldShift / visibleWidth · V.w  with
 *   visibleWidth = 2·tan(fov/2)·aspect·dist  ⇒  worldShift = railW·tan(fov/2)·aspect·dist / V.w
 * Sign is applied by the caller (right dock → shift along −cameraRight).
 */
export function lateralWorldShiftForRail(viewportW, railW, fovDeg, aspect, dist) {
  const t = Math.tan(((fovDeg / 2) * Math.PI) / 180);
  return (railW / viewportW) * t * aspect * dist;
}

/** Card arrival after ~70% of camera travel (Noomo-style pacing). */
export function arrivalDelayMs(travelMs, reducedMotion) {
  return reducedMotion ? 0 : Math.round(travelMs * ARRIVAL_FRACTION);
}

/** Bottom-sheet snap (fraction of viewport height) nearest the current offset. */
export function nearestSnap(exposedPx, viewportH, snaps = SHEET_SNAPS) {
  let best = snaps[0];
  let bestD = Infinity;
  for (const s of snaps) {
    const d = Math.abs(s * viewportH - exposedPx);
    if (d < bestD) { bestD = d; best = s; }
  }
  return best;
}

/** Fling: velocity beyond FLING_VELOCITY picks the next snap in its direction. */
export function flingSnap(exposedPx, viewportH, velocityPxPerS, snaps = SHEET_SNAPS) {
  const i = snaps.indexOf(nearestSnap(exposedPx, viewportH, snaps));
  if (Math.abs(velocityPxPerS) < FLING_VELOCITY) return snaps[i];
  const dir = velocityPxPerS > 0 ? 1 : -1; // +velocity = dragging up = more exposed
  return snaps[Math.max(0, Math.min(snaps.length - 1, i + dir))];
}

/* ---- segment ↔ rect distance (connector legality, rule 6) ---------------- */

function segSegDistSq(ax, ay, bx, by, cx, cy, dx, dy) {
  // classic closest-point-between-segments (squared), Ericson, Real-Time
  // Collision Detection §5.1.9 — degenerate segments fall back to clamping.
  const ux = bx - ax, uy = by - ay;
  const vx = dx - cx, vy = dy - cy;
  const wx = ax - cx, wy = ay - cy;
  const a = ux * ux + uy * uy, b = ux * vx + uy * vy;
  const c = vx * vx + vy * vy, d = ux * wx + uy * wy;
  const e = vx * wx + vy * wy;
  const den = a * c - b * b;
  let sc = 0;
  if (den > 1e-9) sc = Math.max(0, Math.min(1, (b * e - c * d) / den));
  let tc = c > 1e-9 ? Math.max(0, Math.min(1, (sc * b + e) / c)) : 0;
  if (a > 1e-9) sc = Math.max(0, Math.min(1, (tc * b - d) / a));
  const px = ax + sc * ux - (cx + tc * vx);
  const py = ay + sc * uy - (cy + tc * vy);
  return px * px + py * py;
}

function pointInRect(px, py, r) {
  return px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h;
}

/** Squared distance between segment p1→p2 and rect r (0 when intersecting). */
function segRectDistSq(x1, y1, x2, y2, r) {
  if (pointInRect(x1, y1, r) || pointInRect(x2, y2, r)) return 0;
  const corners = [
    [r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h],
  ];
  const edges = [
    [r.x, r.y, r.x + r.w, r.y], [r.x + r.w, r.y, r.x + r.w, r.y + r.h],
    [r.x + r.w, r.y + r.h, r.x, r.y + r.h], [r.x, r.y + r.h, r.x, r.y],
  ];
  let best = Infinity;
  for (const [cx, cy] of corners) {
    // rect corner → connector segment
    const dx = x2 - x1, dy = y2 - y1;
    const l2 = dx * dx + dy * dy;
    let t = l2 > 0 ? ((cx - x1) * dx + (cy - y1) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    const px = x1 + t * dx - cx, py = y1 + t * dy - cy;
    best = Math.min(best, px * px + py * py);
  }
  for (const [ex1, ey1, ex2, ey2] of edges) {
    // rect edge ↔ connector segment (mid-edge parallel approach)
    best = Math.min(best, segSegDistSq(x1, y1, x2, y2, ex1, ey1, ex2, ey2));
  }
  return best;
}

/** Connector legality: the line stays ≥ minDist px from the card title. */
export function connectorLegal(cardRect, titleRect, p1, p2, minDist = TITLE_CLEARANCE) {
  const d = Math.sqrt(segRectDistSq(p1.x, p1.y, p2.x, p2.y, titleRect));
  return { legal: d >= minDist, dist: d };
}

/* ============================================================================
 * 3. Pure content model (rule 4 — state-aware, hide-when-empty)
 * ========================================================================== */

function escapeHTML(s) {
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Instance label from the dotted id ("SM 2.3 · P1", "GPC 2", "HBM 2 · dies"). */
export function instanceLabel(id) {
  const parts = id.split('.');
  if (id === 'gpu') return 'the whole package';
  if (parts[0] === 'hostif') return parts.length === 1 ? 'west edge of the die' : `hostif · ${parts[1]}`;
  if (parts[0] === 'gpc') return parts.length === 2 ? `GPC ${parts[1]}` : `GPC ${parts[1]} · raster`;
  if (parts[0] === 'sm') {
    const smTag = `SM ${parts[1]}.${parts[2]}`;
    const rest = parts.slice(3);
    if (!rest.length) return smTag;
    if (rest[0] === 'part') {
      let s = `${smTag} · P${rest[1]}`;
      if (rest[2]) s += ` · ${rest[2]}`;
      return s;
    }
    if (rest[0] === 'reg' && rest[2] === 'banks') return `${smTag} · reg banks ${rest[1]}`;
    if (rest[0] === 'smem' && rest[1] === 'banks') return `${smTag} · smem banks`;
    if (rest[1] !== undefined && /^\d+$/.test(rest[1])) return `${smTag} · ${rest[0]} ${rest[1]}`;
    return `${smTag} · ${rest[0]}`;
  }
  if (parts[0] === 'xbar') return parts.length === 1 ? 'the crossbar' : `crossbar · ${parts[1]}`;
  if (parts[0] === 'l2') return parts[2] === 'line' ? `L2 ${parts[1]} · line` : `L2 ${parts[1]}`;
  if (parts[0] === 'memctrl') return parts[2] === 'ch' ? `MC ${parts[1]} · channel` : `MC ${parts[1]}`;
  if (parts[0] === 'hbm') return parts[2] ? `HBM ${parts[1]} · ${parts[2]}` : `HBM ${parts[1]}`;
  return parts[parts.length - 1];
}

/**
 * The full content model for a node (pure data — no DOM). Sections that have
 * no data come out empty and the renderer hides them (never blank).
 */
export function cardModelFor(node, opts = {}) {
  const manifest = opts.manifest || MANIFEST;
  const narrAll = opts.narr || NARRATIVE;
  const scenarios = opts.scenarios || SCENARIOS;
  const encyc = opts.encyclopedia || ENCYCLOPEDIA;

  const role = manifest.roles[node.role] || { name: node.role, sem: 'data' };
  const narr_ = narrAll[node.role] || nodeNarrative(node, manifest) || {};
  const why = Array.isArray(narr_.why) ? narr_.why : [];
  const numbers = Array.isArray(narr_.numbers) ? narr_.numbers.slice(0, 4) : [];
  const tradeoffs = Array.isArray(narr_.tradeoffs) ? narr_.tradeoffs.slice(0, 3) : [];
  const links = Array.isArray(narr_.links) ? narr_.links : [];

  // factual bullets: encyclopedia facts for the role (real data, max 3).
  // When no encyclopedia entry exists for the role (e.g. gpu-package), fall
  // back to building bullets from the narrative's numbers — still real data,
  // never invented.
  const facts = [];
  const encKey = ROLE_FACTS[node.role];
  const enc = encKey ? encyc[encKey] : null;
  if (enc && Array.isArray(enc.f)) {
    for (const f of enc.f) { if (facts.length < 3) facts.push(f); }
  }
  if (facts.length === 0) {
    for (const n of numbers) {
      if (facts.length >= 3) break;
      facts.push(`${n.label}: ${n.value}${n.era ? ` (${n.era})` : ''}`);
    }
  }

  // scenarios: narrative's choices when named, else catalog entries whose
  // node lists include this role (same real-data rule as view.js)
  let scenarioIds = (narr_.scenarios || []).filter((id) => scenarios.has(id));
  if (scenarioIds.length === 0) {
    scenarioIds = [...scenarios.values()]
      .filter((s) => s.nodes.includes(node.role))
      .map((s) => s.id)
      .slice(0, 3);
  } else {
    scenarioIds = scenarioIds.slice(0, 3);
  }

  const sibs = manifest.siblingsOf(node.id);
  const kids = manifest.childrenOf(node.id).slice(0, 8);

  return {
    id: node.id,
    depth: node.meta ? node.meta.depth : 0,
    roleKey: node.role,
    roleName: role.name,
    sem: role.sem || 'data',
    instance: instanceLabel(node.id),
    numbers,
    tradeoffs,
    why,
    what: narr_.what || '',
    facts,
    scenarioIds,
    scenarios: scenarioIds.map((id) => {
      const s = scenarios.get(id);
      return { id, title: s ? s.title : id, liveLabel: LIVE_LABEL[id] || 'CY' };
    }),
    siblings: sibs.map((sn) => ({
      id: sn.id,
      label: instanceLabel(sn.id),
      current: sn.id === node.id,
    })),
    children: kids.map((k) => ({ id: k.id, label: instanceLabel(k.id) })),
    links,
  };
}

/* ============================================================================
 * 4. Browser controller
 * ========================================================================== */

// teaching-node anchor kinds map to sizes; interior rows to type extents

export function createTreeInspector(opts = {}) {
  const root = opts.parent || (typeof document !== 'undefined' ? document.body : null);
  if (!root || typeof document === 'undefined') {
    return { el: null, show() {}, clear() {}, dispose() {}, signalInspectorRect() {}, update() {} };
  }

  const stager = opts.stager || null;
  const manifest = opts.manifest || MANIFEST;
  const machine = opts.machine || null;
  const camera = opts.camera || null;
  const canvas = opts.canvas || null;
  const director = opts.director || null;
  const controls = opts.controls || (director && director.controls) || null;
  const reducedMotion = !!opts.reducedMotion;
  const framingBiasOwner = !!opts.framingBiasOwner; // S7 landed → no local bias
  const scenarioCtx = opts.scenarioCtx || opts.ctx || {};

  /* ---- DOM scaffold ------------------------------------------------------- */
  const el = document.createElement('aside');
  el.className = 'inspector-v2';
  el.setAttribute('role', 'complementary');
  el.setAttribute('aria-label', 'Component inspector');
  el.setAttribute('tabindex', '0');

  const handle = document.createElement('div');
  handle.className = 'iv2-handle';
  handle.setAttribute('role', 'slider');
  handle.setAttribute('aria-label', 'Inspector sheet height');
  handle.setAttribute('aria-valuemin', '0');
  handle.setAttribute('aria-valuemax', '100');
  handle.setAttribute('tabindex', '0');

  const card = document.createElement('div');
  card.className = 'iv2-card is-out';
  card.innerHTML = '<div class="iv2-empty">Click a component to inspect it.</div>';
  el.appendChild(handle);
  el.appendChild(card);
  root.appendChild(el);

  // connector: one SVG, reused endpoints (no per-frame DOM churn)
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'iv2-connector'); // SVGElement.className is read-only
  svg.setAttribute('aria-hidden', 'true');
  const connPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  connPath.setAttribute('fill', 'none');
  connPath.setAttribute('stroke-width', '1');
  const connDot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  connDot.setAttribute('r', '2.5');
  svg.appendChild(connPath);
  svg.appendChild(connDot);
  svg.style.display = 'none';
  root.appendChild(svg);

  /* ---- preallocated math state (zero per-frame allocations) -------------- */
  const corners = [];
  for (let i = 0; i < 8; i++) corners.push(new THREE.Vector3());
  const _v = new THREE.Vector3();
  const _v2 = new THREE.Vector3();
  const _right = new THREE.Vector3();
  const _prevCamPos = new THREE.Vector3();
  const _box3 = new THREE.Box3();
  const _sz = new THREE.Vector3();
  const predCam = new THREE.PerspectiveCamera(45, 1.6, 0.01, 1200);
  const boxCache = new Map(); // nodeId → {center: Vector3, half: Vector3}

  /* ---- controller state --------------------------------------------------- */
  let gen = 0;                       // drill generation token
  let node = null;                   // current focus node
  let side = 'right';                // dock side
  let pref = { side: null, since: 0 };
  let phase = 'hidden';              // hidden | exiting | visible
  let cardW = CARD_W;
  let cardH = 320;
  let slideUntil = 0;                // steady-state side-slide window
  let camSpeed = 0;
  let lastRect = { x: 0, y: 0, w: 0, h: 0 };       // card rect (metrics)
  let focusRect = { x: 0, y: 0, w: 0, h: 0 };      // live focus rect (metrics)
  let predictedOverlap = 0;
  let lastBiasAt = 0;                               // cooldown for reactive bias
  let sheetMode = false;
  let snapFrac = SHEET_SNAPS[0];
  let scenHandle = null;
  let live = { value: -1, label: 'CY', title: '', playing: false, speed: 2 };
  let liveQueued = -1;
  let unsub = null;
  let disposed = false;
  let raf = 0;
  let lastT = 0;
  let debugOn = false;
  const dbg = { focus: null, card: null, overlap: null };
  let mobileMq = null;

  /* ---- world geometry (mirrors stager._nodeWorldPos read-only, cached) ---- */

  function nodeWorldPos(n, out) {
    if (n.anchor && machine) {
      return machine.anchorWorld(n.anchor, out) || out.set(0, 0, 0);
    }
    if (n.anchorPlan && machine) {
      if (n.anchorPlan.sm) {
        const smWorld = machine.anchorWorld(n.anchorPlan.sm, _v2) || _v2.set(0, 0, 0);
        const [lx, ly, lz] = n.anchorPlan.local;
        return out.set(smWorld.x + lx, smWorld.y + ly, smWorld.z + lz);
      }
      if (n.anchorPlan.base) {
        const base = machine.anchorWorld(n.anchorPlan.base, _v2) || _v2.set(0, 0, 0);
        const [ox, oy, oz] = n.anchorPlan.offset || [0, 0, 0];
        return out.set(base.x + ox, base.y + oy, base.z + oz);
      }
    }
    if (machine && machine._ctx && n.meshes && n.meshes.length) {
      const m = machine._ctx.meshes.get(n.meshes[0]);
      if (m) return m.getWorldPosition(out);
    }
    return out.set(0, 0, 0);
  }

  /** Half-extents of an interior row (bind.from..to) in SM-local space. */
  function interiorHalf(n) {
    const b = n.bind;
    if (!b || !b.part) return null;
    const t = SM_INTERIOR.types[b.part];
    if (!t) return null;
    const from = b.from ?? 0;
    const to = b.to ?? t.places.length;
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = from; i < to && i < t.places.length; i++) {
      const [x, y, z] = t.places[i];
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
    }
    if (!Number.isFinite(minX)) return null;
    return [
      (maxX - minX) / 2 + t.size[0] / 2,
      (maxY - minY) / 2 + t.size[1] / 2,
      (maxZ - minZ) / 2 + t.size[2] / 2,
    ];
  }

  function worldBoxFor(n) {
    let e = boxCache.get(n.id);
    if (e) return e;
    const center = new THREE.Vector3();
    const half = new THREE.Vector3();
    let got = false;
    if (machine && machine._ctx && n.meshes && n.meshes.length) {
      _box3.makeEmpty();
      for (const mid of n.meshes) {
        const m = machine._ctx.meshes.get(mid);
        if (m) _box3.expandByObject(m);
      }
      if (!(_box3.min.x === Infinity)) {
        _box3.getCenter(center);
        _box3.getSize(_sz);
        half.copy(_sz).multiplyScalar(0.5);
        got = true;
      }
    }
    if (!got) {
      nodeWorldPos(n, center);
      let size = null;
      if (n.bind && n.bind.type === 'pads' && n.bind.size) size = n.bind.size;
      else if (n.bind && n.bind.type === 'teaching' && TEACHING_SIZE[n.bind.kind]) size = TEACHING_SIZE[n.bind.kind];
      else if (n.bind && n.bind.part) { const h = interiorHalf(n); if (h) size = [h[0] * 2, h[1] * 2, h[2] * 2]; }
      if (!size) size = [3, 2, 3];
      half.set(size[0] / 2, size[1] / 2, size[2] / 2);
    }
    e = { center, half };
    boxCache.set(n.id, e);
    return e;
  }

  /** The stager's own entry pose math, reproduced read-only (spec §4.2). */
  function entryPoseFor(n, outPos, outTgt) {
    const hint = n.hint || (manifest.roles[n.role] && manifest.roles[n.role].hint);
    if (!hint) return null;
    const world = nodeWorldPos(n, _v);
    const box = worldBoxFor(n);
    const r = Math.max(box.half.x, box.half.y, box.half.z) || 1;
    const dist = Math.max(hint.dist || 12, r * 1.2);
    const dir = hint.dir || [0.2, 0.5, 1];
    const dl = Math.hypot(dir[0], dir[1], dir[2]) || 1;
    outPos.set(
      world.x + (dir[0] / dl) * dist,
      world.y + (dir[1] / dl) * dist,
      world.z + (dir[2] / dl) * dist,
    );
    outTgt.copy(world);
    return { fov: (hint.fov || 42) - 4, dist, world: world.clone() };
  }

  const _posePos = new THREE.Vector3();
  const _poseTgt = new THREE.Vector3();

  /** Project the node's world AABB through a pose (no camera mutation). */
  function rectThroughPose(n, pos, tgt, fov) {
    const box = worldBoxFor(n);
    predCam.position.copy(pos);
    predCam.up.set(0, 1, 0);
    predCam.lookAt(tgt);
    predCam.fov = fov;
    predCam.aspect = viewport().w / Math.max(1, viewport().h);
    predCam.near = 0.01;
    predCam.far = 4000;
    predCam.updateProjectionMatrix();
    predCam.updateMatrixWorld();
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    let i = 0;
    for (let sx = -1; sx <= 1; sx += 2) {
      for (let sy = -1; sy <= 1; sy += 2) {
        for (let sz = -1; sz <= 1; sz += 2) {
          const c = corners[i++];
          c.set(
            box.center.x + sx * box.half.x,
            box.center.y + sy * box.half.y,
            box.center.z + sz * box.half.z,
          );
          c.project(predCam);
          if (c.x < minX) minX = c.x;
          if (c.x > maxX) maxX = c.x;
          if (c.y < minY) minY = c.y;
          if (c.y > maxY) maxY = c.y;
        }
      }
    }
    const vw = viewport().w, vh = viewport().h;
    return {
      x: (minX * 0.5 + 0.5) * vw,
      y: (-maxY * 0.5 + 0.5) * vh,
      w: (maxX - minX) * 0.5 * vw,
      h: (maxY - minY) * 0.5 * vh,
    };
  }

  /** Predicted settled focus rect + pose (drill decisions use THIS — spec §4.2).
   *  When the projected focus is wider than the space left after reserving
   *  the card rail, pull the camera back proportionally so the die fits —
   *  lateral bias alone cannot prevent overlap of a full-width root die.
   */
  function predictSettled(n) {
    const meta = entryPoseFor(n, _posePos, _poseTgt);
    if (!meta) return null;
    let rect = rectThroughPose(n, _posePos, _poseTgt, meta.fov);

    // If the focus extends wider than the available column (viewport minus
    // card rail), pull the camera back to make room. This is the framing
    // fallback from spec §1.1 — until S7 lands, the keeper owns this nudge.
    const vp = viewport();
    const availW = vp.w - cardW - 2 * SIDE_MARGIN;
    if (rect.w > availW) {
      const factor = Math.min(3.0, rect.w / availW); // cap at 3× pullback
      const newDist = meta.dist * factor;
      const dir = (n.hint || (manifest.roles[n.role] && manifest.roles[n.role].hint) || {}).dir || [0.2, 0.5, 1];
      const dl = Math.hypot(dir[0], dir[1], dir[2]) || 1;
      const world = nodeWorldPos(n, _v);
      _posePos.set(
        world.x + (dir[0] / dl) * newDist,
        world.y + (dir[1] / dl) * newDist,
        world.z + (dir[2] / dl) * newDist,
      );
      _poseTgt.copy(world);
      meta.dist = newDist;
      rect = rectThroughPose(n, _posePos, _poseTgt, meta.fov);
    }
    return { rect, pos: _posePos.clone(), tgt: _poseTgt.clone(), fov: meta.fov, dist: meta.dist };
  }

  function viewport() {
    if (canvas) {
      const r = canvas.getBoundingClientRect();
      if (r.width > 0) return { w: r.width, h: r.height };
    }
    return { w: window.innerWidth, h: window.innerHeight };
  }

  /* ---- camera bias (rule 2 fallback, spec §1.1) --------------------------- */

  /**
   * Record the rail reservation (the requested S7 API). Returns the lateral
   * NDC shift the framing owner should apply; until then applyBias() uses it.
   */
  function signalInspectorRect(w, h) {
    rail.w = w;
    rail.h = h;
    const vp = viewport();
    return { ndc: (w / vp.w) * (side === 'right' ? -1 : 1), w, h, side };
  }
  const rail = { w: CARD_W + SIDE_MARGIN, h: 0 };

  function applyBias(settled, dockSide) {
    if (framingBiasOwner || !director || !camera) return;
    if (director.mode === 'free') return; // never fight the user's orbit
    const pose = settled;
    const vp = viewport();

    // Compute the card dock rect at the (unbiased) predicted focus rect,
    // then measure the screen-space overlap that needs correcting.
    const cardR = dockRect(dockSide, vp, pose.rect, { w: cardW, h: cardH });
    let excessPx;
    if (dockSide === 'right') {
      // focus right edge extends past card left edge → shift focus further left
      excessPx = pose.rect.x + pose.rect.w - cardR.x + SIDE_MARGIN;
    } else {
      // focus left edge extends past card right edge → shift focus further right
      excessPx = cardR.x + cardR.w - pose.rect.x + SIDE_MARGIN;
    }
    // Clamp: never shift by more than half the viewport (prevents degenerate poses)
    excessPx = Math.min(vp.w * 0.5, excessPx);
    if (excessPx <= 0) return; // already fits — no bias needed

    // Convert the required SCREEN-space shift to world-space. The
    // lens formula is (2*screenPx/vpW) · tan(fov/2) · aspect · dist
    // because visibleWidth = 2·tan·aspect·dist, so worldShift / visibleWidth
    // · vpW = screenPx requires the 2×.
    const t = Math.tan(((pose.fov / 2) * Math.PI) / 180);
    const aspect = vp.w / vp.h;
    const shift = (2 * excessPx / vp.w) * t * aspect * pose.dist;

    // camera right vector at the predicted pose
    predCam.position.copy(pose.pos);
    predCam.up.set(0, 1, 0);
    predCam.lookAt(pose.tgt);
    predCam.updateMatrixWorld();
    _right.setFromMatrixColumn(predCam.matrixWorld, 0);
    // translating camera AND target by +right moves every projection LEFT by
    // the same screen offset (rotation untouched). Right rail → focus must
    // move left → +right; left rail → −right.
    const sign = dockSide === 'right' ? 1 : -1;
    _v.copy(pose.pos).addScaledVector(_right, sign * shift);
    _v2.copy(pose.tgt).addScaledVector(_right, sign * shift);
    // ONE seamless flight to the adaptively-biased pose. Mid-flight (a stager
    // drill) this supersedes the stager's flight within its first frame;
    // from rest (setFocusPath clicks) it reads as a gentle settle nudge.
    const duration = reducedMotion ? 0 : (camSpeed > SPEED_THRESHOLD ? DRILL_FLIGHT_MS : 450);
    director.flyTo({
      position: [_v.x, _v.y, _v.z],
      target: [_v2.x, _v2.y, _v2.z],
      fov: pose.fov,
    }, { duration: duration / 1000 });
  }

  /**
   * Reactive overlap correction (rule 2 fallback tier 2): when the camera is
   * already at rest and the focus still overlaps the card > MAX_OVERLAP,
   * apply a small corrective lateral nudge. This uses the CURRENT camera
   * position, not a predicted pose, so it is immune to framing-math drift.
   * Cooldown prevents feedback loops.
   */
  function applyReactiveBias(f, dockSide) {
    if (framingBiasOwner || !director || !camera || !controls) return;
    if (director.mode === 'free') return;
    const curTgt = controls.target;
    if (!curTgt) return;
    const vp = viewport();
    const cardR = dockRect(dockSide, vp, f, { w: cardW, h: cardH });
    let excessPx;
    if (dockSide === 'right') {
      excessPx = f.x + f.w - cardR.x + SIDE_MARGIN;
    } else {
      excessPx = cardR.x + cardR.w - f.x + SIDE_MARGIN;
    }
    if (excessPx <= 0) return;
    excessPx = Math.min(vp.w * 0.4, excessPx); // cap nudge size
    const dist = camera.position.distanceTo(curTgt);
    const fov = camera.fov;
    const t = Math.tan(((fov / 2) * Math.PI) / 180);
    const aspect = vp.w / Math.max(1, vp.h);
    // 2·screenPx/vpW · tan · aspect · dist (worldShift → screenPx exact)
    const shift = (2 * excessPx / vp.w) * t * aspect * dist;
    _right.setFromMatrixColumn(camera.matrixWorld, 0);
    const sign = dockSide === 'right' ? 1 : -1;
    _v.copy(camera.position).addScaledVector(_right, sign * shift);
    _v2.copy(curTgt).addScaledVector(_right, sign * shift);
    const duration = reducedMotion ? 0 : 450;
    try {
      director.flyTo({
        position: [_v.x, _v.y, _v.z],
        target: [_v2.x, _v2.y, _v2.z],
        fov,
      }, { duration: duration / 1000 });
    } catch (_) { /* non-fatal */ }
  }

  /* ---- card render (DOM writes only on content change) ------------------- */

  function stopScenario() {
    if (scenHandle) { try { scenHandle.stop(); } catch (_) { /* non-fatal */ } scenHandle = null; }
    live = { value: -1, label: 'CY', title: '', playing: false, speed: 2 };
    liveQueued = -1;
  }

  function renderCard(n) {
    const m = cardModelFor(n, { manifest });
    const accent = SEM[m.sem] || PALETTE.cyan;
    card.style.setProperty('--iv2-accent', accent);
    connPath.setAttribute('stroke', accent);
    connDot.setAttribute('fill', accent);

    const chips = m.numbers.map((x) =>
      `<span class="iv2-chip iv2-chip--num">${escapeHTML(x.label)}: ${escapeHTML(String(x.value))}` +
      `${x.era ? `<i>${escapeHTML(x.era)}</i>` : ''}</span>`).join('');
    const trades = m.tradeoffs.map((t) =>
      `<span class="iv2-chip iv2-chip--trade">${escapeHTML(t)}</span>`).join('');
    const why = m.why.length > 0
      ? m.why.map((p) => `<p>${escapeHTML(p)}</p>`).join('')
      : '<span class="iv2-pending">narrative in progress</span>';
    const facts = m.facts.map((f) => `<li>${escapeHTML(f)}</li>`).join('');
    const scenBtns = m.scenarios.map((s) =>
      `<button class="iv2-scen" type="button" data-scen="${escapeHTML(s.id)}">` +
      `<span class="iv2-scen-dot" aria-hidden="true"></span>${escapeHTML(s.title)}</button>`).join('');
    const sibChips = m.siblings.map((s) =>
      `<button class="iv2-chip iv2-nav${s.current ? ' is-current' : ''}" type="button" tabindex="-1"` +
      ` data-id="${escapeHTML(s.id)}"${s.current ? ' aria-current="true"' : ''}>${escapeHTML(s.label)}</button>`).join('');
    const kidChips = m.children.map((k) =>
      `<button class="iv2-chip iv2-nav iv2-nav--drill" type="button" tabindex="-1"` +
      ` data-id="${escapeHTML(k.id)}">${escapeHTML(k.label)} ↓</button>`).join('');
    const links = m.links.map(([href, label]) =>
      `<li><a href="${escapeHTML(href)}">${escapeHTML(label)} →</a></li>`).join('');

    card.innerHTML = `
      <header class="iv2-head">
        <div class="iv2-head-top">
          <span class="iv2-role">${escapeHTML(m.roleName)}</span>
          <span class="iv2-instance">${escapeHTML(m.instance)}</span>
        </div>
      </header>
      ${(chips || trades) ? `<div class="iv2-chips">${chips}${trades}</div>` : ''}
      <section class="iv2-why" aria-live="polite">${why}</section>
      ${facts ? `<ul class="iv2-facts">${facts}</ul>` : ''}
      ${m.scenarios.length ? `
        <span class="iv2-label">Scenarios</span>
        <div class="iv2-scens">${scenBtns}</div>` : ''}
      <div class="iv2-live" hidden>
        <span class="iv2-live-dot" aria-hidden="true"></span>
        <span class="iv2-live-title"></span>
        <span class="iv2-live-num mono"><span class="iv2-live-lbl"></span> <b class="iv2-live-val">0</b></span>
        <span class="iv2-live-state mono"></span>
        <button class="iv2-live-stop" type="button" aria-label="Stop scenario">■ stop</button>
      </div>
      ${(sibChips || kidChips) ? `
        <span class="iv2-label">Navigate</span>
        <div class="iv2-nav" role="group" aria-label="Sibling and child nodes">
          ${sibChips}${kidChips}
        </div>` : ''}
      ${links ? `
        <div class="iv2-links"><ul>${links}</ul></div>` : ''}
    `;

    // initial roving-tabindex target
    const firstNav = card.querySelector('.iv2-nav .iv2-chip');
    if (firstNav) firstNav.setAttribute('tabindex', '0');

    wireCard(n);
    measureCard();
  }

  function wireCard(n) {
    for (const btn of card.querySelectorAll('.iv2-scen')) {
      btn.addEventListener('click', () => runScenarioById(btn.dataset.scen, btn));
    }
    const stopBtn = card.querySelector('.iv2-live-stop');
    if (stopBtn) stopBtn.addEventListener('click', () => { stopScenario(); syncLiveDom(); });

    const nav = card.querySelector('.iv2-nav');
    if (nav) {
      nav.addEventListener('keydown', (e) => {
        const chips = [...nav.querySelectorAll('.iv2-chip')];
        const idx = chips.indexOf(document.activeElement);
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
          e.preventDefault();
          e.stopPropagation();
          const next = (idx + (e.key === 'ArrowRight' ? 1 : -1) + chips.length) % chips.length;
          chips[idx]?.setAttribute('tabindex', '-1');
          chips[next]?.setAttribute('tabindex', '0');
          chips[next]?.focus();
        } else if (e.key === 'e' && idx >= 0) {
          e.preventDefault();
          chips[idx].click();
        }
      });
    }
    for (const chip of card.querySelectorAll('.iv2-nav .iv2-chip')) {
      chip.addEventListener('click', () => {
        const id = chip.dataset.id;
        if (id && id !== n.id && stager && typeof stager.drillIn === 'function') {
          stager.drillIn(id);
        }
      });
    }
  }

  function measureCard() {
    if (sheetMode) {
      cardW = viewport().w;
      cardH = el.offsetHeight || Math.round(viewport().h * snapFrac);
      return;
    }
    cardW = Math.min(CARD_W, viewport().w - 2 * SIDE_MARGIN);
    card.style.width = cardW + 'px';
    // measure content height with the max-height clamp applied by CSS
    cardH = Math.min(card.scrollHeight + 2, viewport().h - SAFE_TOP - SAFE_BOTTOM);
  }

  function runScenarioById(id, btn) {
    stopScenario();
    if (!id) return;
    for (const b of card.querySelectorAll('.iv2-scen')) b.classList.remove('is-active');
    if (btn) btn.classList.add('is-active');
    const ctx = {
      ...scenarioCtx,
      cycleSink: (v) => { liveQueued = v; },
    };
    try {
      scenHandle = runScenario(id, ctx);
      const meta = SCENARIOS.get(id);
      live = {
        value: 0, label: (LIVE_LABEL[id] || 'CY'),
        title: meta ? meta.title : id, playing: true, speed: scenHandle.speed || 2,
      };
      syncLiveDom();
    } catch (err) {
      // scenario ctx incomplete on this page — surface honestly, never crash
      const strip = card.querySelector('.iv2-live');
      if (strip) {
        strip.hidden = false;
        strip.querySelector('.iv2-live-title').textContent = 'scenario unavailable';
      }
      console.warn('[inspector] scenario failed:', err && err.message);
    }
  }

  function syncLiveDom() {
    const strip = card.querySelector('.iv2-live');
    if (!strip) return;
    if (!scenHandle) {
      strip.hidden = true;
      return;
    }
    strip.hidden = false;
    strip.querySelector('.iv2-live-title').textContent = live.title;
    strip.querySelector('.iv2-live-lbl').textContent = live.label;
    strip.querySelector('.iv2-live-val').textContent = String(live.value < 0 ? 0 : Math.round(live.value));
    strip.querySelector('.iv2-live-state').textContent = live.playing ? live.speed.toFixed(1) + '×' : '‖';
    strip.classList.toggle('is-live', live.playing);
  }

  /* ---- dock + place -------------------------------------------------------- */

  function placeCard(rect, animateSide) {
    if (sheetMode) {
      el.style.transform = 'none';
      el.style.height = Math.round(viewport().h * snapFrac) + 'px';
      lastRect = { x: 0, y: viewport().h - el.offsetHeight, w: viewport().w, h: el.offsetHeight };
      return;
    }
    if (!rect) rect = dockRect(side, viewport(), focusRect, { w: cardW, h: cardH });
    lastRect = rect;
    if (animateSide) {
      el.classList.add('iv2--slide');
      slideUntil = performance.now() + SIDE_SLIDE_MS + 40;
    }
    el.style.transform = `translate3d(${Math.round(rect.x)}px, ${Math.round(rect.y)}px, 0)`;
    if (animateSide) {
      setTimeout(() => el.classList.remove('iv2--slide'), SIDE_SLIDE_MS + 60);
    }
  }

  /* ---- choreography (rule 3, spec §6) -------------------------------------- */

  function exitCard() {
    phase = 'exiting';
    card.classList.add('is-out');
    card.style.setProperty('--iv2-exit-x', (side === 'left' ? -14 : 14) + 'px');
    svg.style.display = 'none';
  }

  function enterCard() {
    phase = 'visible';
    card.classList.remove('is-out');
  }

  function onChange(ev) {
    const myGen = ++gen;
    stopScenario();
    const n = ev && ev.node ? manifest.nodeById(ev.node.id) : null;
    if (!n) { clear(); return; }

    // exit the previous card (instant under reduced motion)
    if (phase !== 'hidden') exitCard();
    if (reducedMotion) card.classList.remove('is-out');

    // decide against the SETTLED pose (same place every drill — complaint (b))
    const settled = predictSettled(n);
    let dock = side;
    let needsBias = false;
    if (settled) {
      const vp = viewport();
      const dec = chooseDockSide({
        viewport: vp, focus: settled.rect, cardSize: { w: cardW, h: cardH },
        currentSide: side, prefSide: pref.side, prefSince: pref.since,
        now: 0, immediate: true,
      });
      dock = dec.side;
      needsBias = dec.needsBias;
      predictedOverlap = dec.overlapFrac;
      if (dec.side !== side) {
        side = dec.side;
        el.classList.toggle('iv2--left', side === 'left');
        el.classList.toggle('iv2--right', side === 'right');
      }
      pref = { side: null, since: 0 };
      if (needsBias) applyBias(settled, side);
    }

    node = n;
    const travel = reducedMotion ? REDUCED_FLIGHT_MS : DRILL_FLIGHT_MS;
    const delay = arrivalDelayMs(travel, reducedMotion);
    const arrive = () => {
      renderCard(n);
      const f = projectFocusRect();       // fresh rect for the new node
      if (f) focusRect = f;
      placeCard();
      enterCard();
    };
    if (delay === 0) {
      arrive();
      return;
    }
    setTimeout(() => {
      if (disposed || myGen !== gen) return;
      arrive();
    }, delay);
  }

  /* ---- per-frame update (rAF; zero DOM writes unless something changed) ---- */

  function projectFocusRect() {
    if (!camera || !node) return null;
    const box = worldBoxFor(node);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    let i = 0;
    for (let sx = -1; sx <= 1; sx += 2) {
      for (let sy = -1; sy <= 1; sy += 2) {
        for (let sz = -1; sz <= 1; sz += 2) {
          const c = corners[i++];
          c.set(
            box.center.x + sx * box.half.x,
            box.center.y + sy * box.half.y,
            box.center.z + sz * box.half.z,
          );
          c.project(camera);
          if (c.x < minX) minX = c.x;
          if (c.x > maxX) maxX = c.x;
          if (c.y < minY) minY = c.y;
          if (c.y > maxY) maxY = c.y;
        }
      }
    }
    const vp = viewport();
    return {
      x: (minX * 0.5 + 0.5) * vp.w,
      y: (-maxY * 0.5 + 0.5) * vp.h,
      w: (maxX - minX) * 0.5 * vp.w,
      h: (maxY - minY) * 0.5 * vp.h,
    };
  }

  function updateConnector() {
    if (phase !== 'visible' || sheetMode || camSpeed > SPEED_THRESHOLD || !node) {
      svg.style.display = 'none';
      return;
    }
    const f = focusRect;
    if (f.w <= 0 || f.h <= 0) { svg.style.display = 'none'; return; }
    const cr = lastRect;
    const attachX = side === 'left' ? cr.x + cr.w : cr.x;
    const anchorX = side === 'left' ? f.x : f.x + f.w;
    const attachY = Math.max(cr.y + 64, Math.min(cr.y + cr.h - 16, f.y + f.h / 2));
    const anchorY = Math.max(f.y + 10, Math.min(f.y + f.h - 10, cr.y + cr.h / 2));
    const p1 = { x: attachX, y: attachY };
    const p2 = { x: anchorX, y: anchorY };
    const titleRect = { x: cr.x, y: cr.y, w: cr.w, h: 56 };
    const { legal, dist } = connectorLegal(cr, titleRect, p1, p2, TITLE_CLEARANCE);
    const ov = overlapFraction(cr, f);
    if (!legal || ov > MAX_OVERLAP || (attachX - anchorX) * (side === 'left' ? 1 : -1) < -4) {
      svg.style.display = 'none';
      return;
    }
    connPath.setAttribute('d', `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} L ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`);
    connDot.setAttribute('cx', p2.x.toFixed(1));
    connDot.setAttribute('cy', p2.y.toFixed(1));
    svg.style.display = '';
    conn._p1 = p1; conn._p2 = p2; conn._dist = dist;
  }
  const conn = { _p1: null, _p2: null, _dist: 0 };

  function updateDebug() {
    if (!debugOn) return;
    if (!dbg.focus) {
      for (const [k, cls] of [['focus', 'iv2-dbg-focus'], ['card', 'iv2-dbg-card'], ['overlap', 'iv2-dbg-ovl']]) {
        const d = document.createElement('div');
        d.className = 'iv2-dbg ' + cls;
        document.body.appendChild(d);
        dbg[k] = d;
      }
    }
    const f = focusRect;
    const c = lastRect;
    const ox = Math.max(0, Math.min(c.x + c.w, f.x + f.w) - Math.max(c.x, f.x));
    const oy = Math.max(0, Math.min(c.y + c.h, f.y + f.h) - Math.max(c.y, f.y));
    const vis = (el, r, show) => {
      el.style.display = show ? '' : 'none';
      if (show) {
        el.style.left = r.x + 'px';
        el.style.top = r.y + 'px';
        el.style.width = Math.max(0, r.w) + 'px';
        el.style.height = Math.max(0, r.h) + 'px';
      }
    };
    vis(dbg.focus, f, f.w > 0 && phase === 'visible');
    vis(dbg.card, c, phase === 'visible' && !sheetMode);
    vis(dbg.overlap, { x: Math.max(c.x, f.x), y: Math.max(c.y, f.y), w: ox, h: oy }, ox > 0 && oy > 0 && phase === 'visible');
  }

  function tick(now) {
    if (disposed) return;
    raf = requestAnimationFrame(tick);
    const dt = lastT ? Math.min(0.05, (now - lastT) / 1000) : 1 / 60;
    lastT = now;

    // camera speed (world units/s)
    if (camera) {
      const d = camera.position.distanceTo(_prevCamPos);
      camSpeed = dt > 0 ? d / dt : 0;
      _prevCamPos.copy(camera.position);
    }

    // flush live values at most once per frame (rAF-throttled — rule 5)
    if (liveQueued >= 0 || (scenHandle && live.value !== liveQueued)) {
      if (liveQueued >= 0) live.value = liveQueued;
      if (scenHandle) {
        live.playing = !!scenHandle.playing;
        live.speed = scenHandle.speed || live.speed;
      }
      syncLiveDom();
      liveQueued = -1;
    }

    if (!node || phase !== 'visible') { updateDebug(); return; }

    const f = projectFocusRect();
    if (f) {
      focusRect = f;
      // steady-state side re-eval (hysteresis, no swap mid-flight)
      if (!sheetMode && camSpeed <= SPEED_THRESHOLD && now > slideUntil) {
        const vp = viewport();
        const dec = chooseDockSide({
          viewport: vp, focus: f, cardSize: { w: cardW, h: cardH },
          currentSide: side, prefSide: pref.side, prefSince: pref.since, now,
          immediate: false,
        });
        pref = { side: dec.prefSide, since: dec.prefSince };
        if (dec.side !== side) {
          side = dec.side;
          el.classList.toggle('iv2--left', side === 'left');
          el.classList.toggle('iv2--right', side === 'right');
          placeCard(null, true);
        } else if (!sheetMode) {
          const target = dockRect(side, vp, f, { w: cardW, h: cardH });
          if (Math.abs(target.x - lastRect.x) + Math.abs(target.y - lastRect.y) > 0.5) {
            placeCard(target, false);
          }
        }

        // Tier-2 reactive correction: if residual overlap survives the
        // predicted drill bias, apply a small nudge from the CURRENT pose.
        // Cooldown (3s) prevents feedback loops with the stager's own flight.
        if (now - lastBiasAt > 3000 && !sheetMode && camSpeed <= SPEED_THRESHOLD) {
          const ovNow = overlapFraction(lastRect, f);
          if (ovNow > MAX_OVERLAP) {
            applyReactiveBias(f, side);
            lastBiasAt = now;
          }
        }
      } else if (!sheetMode) {
        const vp = viewport();
        const target = dockRect(side, vp, f, { w: cardW, h: cardH });
        if (Math.abs(target.x - lastRect.x) + Math.abs(target.y - lastRect.y) > 0.5) {
          placeCard(target, false);
        }
      }
    }
    updateConnector();
    updateDebug();
  }

  /* ---- bottom sheet (rule 7) ---------------------------------------------- */

  function setSheetMode(force) {
    const want = typeof force === 'boolean' ? force
      : (mobileMq ? mobileMq.matches : window.innerWidth <= 820);
    if (want === sheetMode) return;
    sheetMode = want;
    el.classList.toggle('iv2--sheet', sheetMode);
    el.classList.toggle('iv2--right', !sheetMode && side === 'right');
    el.classList.toggle('iv2--left', !sheetMode && side === 'left');
    if (sheetMode) {
      snapFrac = SHEET_SNAPS[0];
      el.style.transform = 'none';
      el.style.height = Math.round(viewport().h * snapFrac) + 'px';
      svg.style.display = 'none';
    } else {
      el.style.height = '';
      if (node && phase === 'visible') placeCard();
    }
    measureCard();
    syncSheetAria();
  }

  function syncSheetAria() {
    const idx = SHEET_SNAPS.indexOf(snapFrac);
    handle.setAttribute('aria-valuenow', String(Math.round((snapFrac || 0) * 100)));
    handle.setAttribute('aria-valuetext', ['peek', 'half', 'full'][idx < 0 ? 0 : idx]);
  }

  function setSnap(frac) {
    snapFrac = frac;
    el.style.height = Math.round(viewport().h * frac) + 'px';
    syncSheetAria();
  }

  let drag = null;
  handle.addEventListener('pointerdown', (e) => {
    if (!sheetMode) return;
    drag = { y0: e.clientY, h0: el.offsetHeight, t0: performance.now(), lastY: e.clientY, lastT: performance.now(), v: 0 };
    handle.setPointerCapture(e.pointerId);
    handle.classList.add('is-dragging');
    el.classList.add('iv2--nosh'); // no snap transition while dragging
  });
  handle.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const now = performance.now();
    const dt = Math.max(1, now - drag.lastT);
    drag.v = ((drag.lastY - e.clientY) / dt) * 1000; // + = exposing more
    drag.lastY = e.clientY;
    drag.lastT = now;
    const h = Math.max(48, Math.min(viewport().h * 0.95, drag.h0 + (drag.y0 - e.clientY)));
    el.style.height = h + 'px';
  });
  const endDrag = () => {
    if (!drag) return;
    const v = drag.v;
    drag = null;
    handle.classList.remove('is-dragging');
    el.classList.remove('iv2--nosh');
    setSnap(flingSnap(el.offsetHeight, viewport().h, v, SHEET_SNAPS));
  };
  handle.addEventListener('pointerup', endDrag);
  handle.addEventListener('pointercancel', endDrag);
  handle.addEventListener('keydown', (e) => {
    if (!sheetMode) return;
    const idx = SHEET_SNAPS.indexOf(snapFrac);
    let next = null;
    if (e.key === 'ArrowUp' || e.key === 'PageUp') next = Math.min(SHEET_SNAPS.length - 1, idx + 1);
    else if (e.key === 'ArrowDown' || e.key === 'PageDown') next = Math.max(0, idx - 1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = SHEET_SNAPS.length - 1;
    if (next !== null) {
      e.preventDefault();
      setSnap(SHEET_SNAPS[next]);
    }
  });

  /* ---- public API ----------------------------------------------------------- */

  const api = {
    el, card, handle,
    /** Show a node now (manual/QA; the stager change path is the normal driver). */
    show(nodeId) {
      const n = typeof nodeId === 'string' ? manifest.nodeById(nodeId) : nodeId;
      if (!n) return;
      onChange({ node: n });
    },
    clear() {
      gen++;
      stopScenario();
      exitCard();
      phase = 'hidden';
      card.innerHTML = '';
      node = null;
      syncLiveDom();
    },
    dispose() {
      disposed = true;
      gen++;
      stopScenario();
      if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf);
      if (unsub) { try { unsub(); } catch (_) { /* non-fatal */ } }
      if (mobileMq && mobileMq.removeEventListener) mobileMq.removeEventListener('change', onMq);
      window.removeEventListener('resize', onResize);
      el.remove();
      svg.remove();
      for (const k of Object.keys(dbg)) if (dbg[k]) dbg[k].remove();
    },
    /** Rail reservation — the requested S7 API (spec §1.1). */
    signalInspectorRect,
    /** QA: force sheet/desktop mode. */
    setSheetMode,
    /** QA + integrators: force sheet mode + set a snap fraction (0.35/0.65/0.95). */
    snapTo(frac) {
      setSheetMode(true);
      const f = SHEET_SNAPS.reduce((best, s) =>
        Math.abs(s - frac) < Math.abs(best - frac) ? s : best, SHEET_SNAPS[0]);
      setSnap(f);
    },
    /** QA + integrators: run a scenario with the live strip wired. */
    runScenario: (id) => runScenarioById(id, card.querySelector(`.iv2-scen[data-scen="${id}"]`)),
    setLiveValue: (v) => { liveQueued = v; },
    get side() { return sheetMode ? 'sheet' : side; },
    get sheet() { return sheetMode; },
    get snap() { return snapFrac; },
    get node() { return node; },
    setDebug(on) { debugOn = !!on; if (!on) for (const k of Object.keys(dbg)) if (dbg[k]) dbg[k].style.display = 'none'; },
    /** Live evidence surface (spec §9): everything the rules are measured on. */
    metrics() {
      const ovFrac = overlapFraction(lastRect, focusRect);
      return {
        nodeId: node ? node.id : null,
        depth: node ? node.meta.depth : -1,
        side: sheetMode ? 'sheet' : side,
        cardRect: { ...lastRect },
        focusRect: { ...focusRect },
        overlapPct: +(ovFrac * 100).toFixed(2),
        predictedOverlapPct: +(predictedOverlap * 100).toFixed(2),
        connector: {
          visible: svg.style.display !== 'none',
          from: conn._p1, to: conn._p2, titleDist: conn._dist,
        },
        cameraSpeed: +camSpeed.toFixed(2),
        cameraMoving: camSpeed > SPEED_THRESHOLD,
        sheet: sheetMode,
        snap: snapFrac,
        phase,
        live: { ...live },
      };
    },
    update(dt) { /* kept for page-driven parity; the internal rAF owns timing */ },
  };

  function onMq() { setSheetMode(); }
  function onResize() {
    boxCacheClearOnResize();
    measureCard();
    if (node && phase === 'visible' && !sheetMode) placeCard();
    if (sheetMode) setSnap(snapFrac);
  }
  function boxCacheClearOnResize() { /* world boxes are camera-independent — nothing to do */ }

  if (typeof matchMedia === 'function') {
    mobileMq = matchMedia(opts.mobileQuery || DEFAULT_MOBILE_QUERY);
    if (mobileMq.addEventListener) mobileMq.addEventListener('change', onMq);
  }
  window.addEventListener('resize', onResize);

  if (stager && typeof stager.on === 'function') {
    unsub = stager.on('change', onChange);
  }

  setSheetMode();
  syncSheetAria();
  measureCard();
  raf = requestAnimationFrame(tick);
  return api;
}

export default createTreeInspector;
