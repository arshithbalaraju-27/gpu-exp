/**
 * memory-model.js — DOM-free page-model builders for memory.html (stream S-c).
 *
 * Chain of custody (docs/2d-architecture.md §2 + §6):
 *   - ALL prose strings pass through from engine/data/memory-content.js
 *     (the corrected source — audit fixes already applied there).
 *   - ALL numbers come from the four read-only sim modules:
 *       memory-cost-model.js  (journey: 30 / 230 / 19,492 …)
 *       coalescing-model.js   (1 / 2 / 4 / 32 transactions …)
 *       traffic-math.js       (2N³ → 2N³/T, 2,000,000 vs 200,000 …)
 *       bank-conflict-model.js (stride-1 → 1 cycle, stride-2 → 2-way)
 *   - This module joins the two. It never invents prose and never invents
 *     a number, so tests here are page-parity tests.
 *
 * Era-label trap (audit fix): traffic-math.js ERAS.g80.label carries a
 * stale year (the sim is a frozen verbatim port, read-only). The corrected
 * era labels live in TRAFFIC_CALC.labels.hardwareOptions.
 * trafficPanel() deliberately renders the content-module label and tests
 * pin that — the page must never display ERAS[x].label.
 *
 * Pure data plumbing only: no DOM, no window, safe in Node (tests import this).
 */

import {
  LATENCY_LEVELS,
  LOAD_SCENARIOS,
  journey,
  latencyBarPct,
  BEST_CASE,
  WORST_CASE,
} from '../sim/memory-cost-model.js';
import { coalescingModel } from '../sim/coalescing-model.js';
import { computeTraffic, ERAS } from '../sim/traffic-math.js';
import { bankConflictModel } from '../sim/bank-conflict-model.js';
import { trafficFmt } from '../sim/index.js'; // barrel alias — never a bare `fmt`
import {
  LEVELS,
  COALESCING,
  VMD_CASE_STUDY,
  TRAFFIC_CALC,
  BANK_CONFLICT,
  SCOPE_TABLE,
  NOTES,
  EXTRA,
} from '../data/memory-content.js';

/* ------------------------------------------------------------------ *
 * generic helpers
 * ------------------------------------------------------------------ */

/** Fill `{key}` placeholders in a content-module template. */
export function fillTemplate(str, map) {
  return String(str).replace(/\{(\w+)\}/g, (m, k) =>
    Object.prototype.hasOwnProperty.call(map, k) ? String(map[k]) : m);
}

/* content module roots addressable by the page's data-td-text paths */
const CONTENT_ROOTS = {
  LEVELS, COALESCING, VMD_CASE_STUDY, TRAFFIC_CALC, BANK_CONFLICT,
  SCOPE_TABLE, NOTES, EXTRA,
};

/**
 * Resolve a dotted path into a prose string from the content module,
 * e.g. contentPath('EXTRA.hero.title') or contentPath('NOTES.0').
 * Returns '' for anything that is not a string (guards against typos
 * in markup silently rendering "undefined").
 */
export function contentPath(path) {
  if (typeof path !== 'string' || !path) return '';
  const parts = path.split('.');
  let node = CONTENT_ROOTS[parts[0]];
  for (let i = 1; i < parts.length && node !== undefined && node !== null; i++) {
    node = node[parts[i]];
  }
  return typeof node === 'string' ? node : '';
}

/* ------------------------------------------------------------------ *
 * hero + pyramid (§5.6 memory-pyramid — hierarchy #hier)
 * ------------------------------------------------------------------ */

export const PYRAMID_KEYS = ['reg', 'shared', 'l2', 'global'];
export const WING_KEYS = ['constant', 'texture'];

/* silicon deep-link topic per pyramid floor (deeplink.js keys) */
const FLOOR_CHIPS = { l2: 'l2.slice', global: 'hbm.stack' };

/** The four main floors, labels from EXTRA.hierarchy.pyramidLabels. */
export function pyramidLayers() {
  const labels = EXTRA.hierarchy.pyramidLabels;
  return PYRAMID_KEYS.map((key, i) => ({
    key,
    name: labels[i].name,
    caption: labels[i].caption,
    lat: LEVELS[key].lat,
    chip: FLOOR_CHIPS[key] || null,
  }));
}

/** The two read-only side wings (constant + texture). */
export function pyramidWings() {
  const labels = EXTRA.hierarchy.pyramidLabels;
  return WING_KEYS.map((key, i) => {
    const l = labels[PYRAMID_KEYS.length + i];
    return {
      key,
      name: l.name,
      caption: l.caption,
      lat: LEVELS[key].lat,
    };
  });
}

/** Expandable detail for one floor (scope / lifetime / manager / latency /
 *  description / then-vs-now capacities) — all from LEVELS, corrected. */
export function levelDetail(key) {
  const L = LEVELS[key];
  if (!L) return null;
  return {
    key,
    name: L.name,
    scope: L.scope,
    life: L.life,
    mgr: L.mgr,
    latN: L.latN,
    desc: L.desc,
    capC: L.capC,
    capM: L.capM,
    capLabels: EXTRA.hierarchy.capacityChipLabels,
    fieldLabels: EXTRA.hierarchy.fieldLabels,
  };
}

/** Log-scale latency ladder (§6.4): registers ~1 → shared ~30 → L2 ~200 → DRAM ~600. */
export function latencyBars() {
  return LATENCY_LEVELS.map((l) => ({
    key: l.key,
    label: l.label,
    cycles: l.cycles,
    pct: latencyBarPct(l.cycles),
  }));
}

export function pyramidAxes() { return EXTRA.hierarchy.axes; }
export function latencyCaption() { return EXTRA.hierarchy.latencyCaption; }

/* ------------------------------------------------------------------ *
 * journey (§5.2 flow-diagram — journey #jrn)
 * ------------------------------------------------------------------ */

/** Location menu: sim scenario keys, labels from the corrected content module. */
export function journeyLocations() {
  return LOAD_SCENARIOS.map((s, i) => ({
    key: s.key,
    label: EXTRA.journey.locationOptions[i],
    isDefault: !!s.isDefault,
  }));
}

/**
 * The full journey model for one scenario: sim numbers (legs, totals,
 * transaction badge) joined with content narration templates.
 *   best case  l1 + coalesced  = 30 cycles
 *   worst case dram + scattered = 19,492 cycles
 */
export function journeyScenario(cachedKey, coalesced) {
  const j = journey(cachedKey, coalesced);
  const T = EXTRA.journey.narrationTemplates;
  const total = j.totalCycles;
  const totalText = trafficFmt(total);
  const narration = {
    initial: EXTRA.journey.initialNarration,
    start: j.state.coal ? T.coalescedStart : T.scatteredStart,
    l1Hit: fillTemplate(T.l1Hit, { total: totalText }),
    l2Hit: fillTemplate(T.l2Hit, { total: totalText }),
    dramArriveCoalesced: fillTemplate(T.dramArriveCoalesced, {
      total: totalText,
      registerMultiple: trafficFmt(total), // a register read ≈ 1 cycle, so the multiple is the total itself
    }),
    dramArriveScattered: fillTemplate(T.dramArriveScattered, { total: totalText }),
  };
  return {
    cached: j.state.cached,
    coal: j.state.coal,
    T: j.state.T,
    totalCycles: total,
    totalFormatted: totalText,
    estimate: fillTemplate(EXTRA.journey.estimatedTemplate, { total: totalText }),
    badge: j.badge, // { text: '1 × 128 B transaction' | '32 × 128 B transactions', cls }
    legs: j.legs,   // sim legs: { from, to, c0, c1, dur, say, arrive } — say/arrive pre-filled
    narration,
    bestCase: BEST_CASE,
    worstCase: WORST_CASE,
  };
}

export function journeyNodes() { return EXTRA.journey.nodes; }

/* ------------------------------------------------------------------ *
 * coalescing (§5.5 transaction-merge — coalescing #coal)
 * ------------------------------------------------------------------ */

export const COAL_PATTERN_ORDER = ['consecutive', 'stride2', 'stride4', 'scattered'];

/** One coalescing pattern: sim numbers + segment/word render model, prose
 *  from the content module's COALESCING entry (identical narration — the
 *  sim ports it verbatim; content is the source of record). */
export function coalescingPattern(mode) {
  const model = coalescingModel(mode);
  const meta = COALESCING.find((p) => p.key === mode) || null;
  return {
    key: mode,
    name: meta ? meta.name : mode,
    narration: meta ? meta.narration : model.narration,
    culpritText: meta ? meta.culpritText : '',
    tx: model.tx,
    transactionsText: model.transactionsText,
    fetchedBytes: model.fetchedBytes,
    fetchedText: model.fetchedText,
    wantedBytes: model.wantedBytes,
    wantedText: model.wantedText,
    utilizationPct: model.utilizationPct,     // 100 / 50 / 25 / 3.1
    utilizationDisplay: model.utilizationDisplay, // '100%' / '50%' / '25%' / '3.1%'
    barWidthPct: model.barWidthPct,
    barColor: model.barColor,                // 'green' | 'amber' | 'red'
    segments: model.segments,
    segmentsShown: model.segmentsShown,
    zoomNote: model.zoomNote || '',
    trailingNote: model.trailingNote || '',
  };
}

export function vmdCaseStudy() { return VMD_CASE_STUDY; }

/* ------------------------------------------------------------------ *
 * banks (§5.5 transaction-merge, bank mode — banks #banks)
 * ------------------------------------------------------------------ */

/**
 * One bank-conflict pattern. NOTE: the narration shown on the page is
 * BANK_CONFLICT.conflictNarration from the content module — it carries the
 * required era note (16 banks on the book's G80/GT200, 32 on Fermi+).
 * The sim's BASE_NARRATION has no era note and must not be rendered.
 */
export function bankPattern(stride) {
  const model = bankConflictModel(stride);
  return {
    stride: model.stride,
    cells: model.cells,             // { bank, hits, cls: 'bk bk{n}', title, display }
    maxHits: model.maxHits,
    cycles: model.cycles,           // serialized service cycles (1 or 2)
    conflictWay: model.conflictWay,
    conflictFree: model.conflictFree,
    resultText: model.resultText,   // content-identical verdict, pre-filled
    narration: BANK_CONFLICT.conflictNarration,
    paddingFixTitle: BANK_CONFLICT.paddingFixTitle,
    paddingFix: BANK_CONFLICT.paddingFix,
  };
}

/* ------------------------------------------------------------------ *
 * traffic (§5.11 stat-panel + §5.2 flow-diagram — traffic #traffic)
 * ------------------------------------------------------------------ */

export const TRAFFIC_ERAS = ['g80', 'mid', 'h100'];

/**
 * Era SELECT labels — from the corrected content module only.
 * (ERAS[x].label in traffic-math.js carries a stale year; never render it.)
 */
export function trafficEraLabel(key) {
  const opts = TRAFFIC_CALC.labels.hardwareOptions;
  return Object.prototype.hasOwnProperty.call(opts, key) ? opts[key] : opts.mid;
}

/**
 * The whole traffic calculator panel: computeTraffic numbers + content labels.
 * Defaults N=100, T=10, era 'g80' → 2,000,000 vs 200,000 loads, "10×",
 * CGMA "10 flop per load", 800 B shared (fits a 16 KB SM).
 */
export function trafficPanel(n, t, eraKey) {
  const m = computeTraffic(n, t, eraKey);
  return {
    n: m.n, t: m.t, eraKey: m.hw,
    eraLabel: trafficEraLabel(eraKey),

    naiveText: m.naiveText,        // '2,000,000' at N=100
    tiledText: m.tiledText,        // '200,000'  at N=100, T=10
    reductionText: m.reductionText,// '10×'
    perThreadText: m.perThreadText,// '200 → 20'
    cgmaText: m.cgmaText,          // '10 flop per load'
    sharedText: m.sharedText,      // '800 B — fits even a 16 KB SM (GT200)'
    sharedBytes: m.sharedBytes,
    tooBig: m.tooBig,

    times: m.times,                 // { memN, memT, comp } formatted
    barPcts: m.barPcts,             // { memN, memT, comp } log-scale %
    ratioNaiveText: m.ratioNaiveText,
    ratioTiledText: m.ratioTiledText,
    verdict: m.verdict,            // verdictTemplates, filled by the sim

    labels: TRAFFIC_CALC.labels,    // stat labels, formulas, logScaleNote, matmulLink
  };
}

/* ------------------------------------------------------------------ *
 * scope table + section prose shortcuts (#scope)
 * ------------------------------------------------------------------ */

export function scopeTable() {
  return {
    headers: EXTRA.scopeLifetime.tableHeaders,
    rows: SCOPE_TABLE,
    localMemoryFoldTitle: EXTRA.scopeLifetime.localMemoryFoldTitle,
    localMemoryWarning: NOTES[10],
  };
}

/** Hero bundle (title, lead = NOTES[0], one-idea = NOTES[1], stats). */
export function heroContent() {
  return {
    pageTitle: EXTRA.pageTitle,
    eyebrow: EXTRA.hero.eyebrow,
    title: EXTRA.hero.title,
    lead: NOTES[0],
    oneIdea: NOTES[1],
    stats: EXTRA.hero.stats,
  };
}
