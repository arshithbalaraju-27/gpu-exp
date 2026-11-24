/**
 * tests/tree-cards.test.js — S8 "tree-cards" verification.
 *
 * Pure layout math (dock side, hysteresis, no-stacking 5% rule, camera-bias
 * shift, snap points, connector legality) + the state-aware content model
 * against the REAL manifest/narrative/encyclopedia data. No DOM.
 *
 * `npm test` runs WITHOUT --import register.mjs, so the three→vendored-three
 * resolve hook is self-registered here before any dynamic import (same
 * pattern as tests/tree-flows.test.js).
 */
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

register('../engine/dev/three-loader.mjs', import.meta.url);

const {
  overlapFraction,
  freeStrips,
  dockRect,
  chooseDockSide,
  lateralWorldShiftForRail,
  arrivalDelayMs,
  nearestSnap,
  flingSnap,
  connectorLegal,
  cardModelFor,
  instanceLabel,
  // R2 — absolute viewport bounds + composed framing + WHY budget
  viewportBounds,
  clampCardHeight,
  focusFreeColumn,
  focusFrameMetrics,
  fitSpanScale,
  centroidBiasPx,
  centroidBiasYPx,
  whyFoldFor,
  rectsIntersect,
  rectGap,
} = await import('../engine/tree/inspector.js');
const inspectorModule = await import('../engine/tree/inspector.js');
const { MANIFEST } = await import('../engine/tree/manifest.js');
const { NARRATIVE } = await import('../engine/data/tree-narrative.js');
const { SCENARIOS } = await import('../engine/tree/scenarios.js');

const VP = { w: 1280, h: 800 };
const CARD = { w: 340, h: 320 };

/* ------------------------------------------------------------------ math core */

describe('overlapFraction (rule 2: measured against the FOCUS bbox)', () => {
  test('disjoint → 0', () => {
    assert.equal(overlapFraction({ x: 0, y: 0, w: 10, h: 10 }, { x: 50, y: 50, w: 10, h: 10 }), 0);
  });
  test('identical → 1', () => {
    const r = { x: 5, y: 5, w: 20, h: 10 };
    assert.equal(overlapFraction(r, r), 1);
  });
  test('partial → exact fraction of the focus area', () => {
    // card covers 100 of a 400-area focus → 0.25
    const card = { x: 0, y: 0, w: 10, h: 10 };
    const focus = { x: 0, y: 0, w: 40, h: 10 };
    assert.ok(Math.abs(overlapFraction(card, focus) - 0.25) < 1e-9);
  });
  test('degenerate focus (zero area) → 0, never NaN', () => {
    assert.equal(overlapFraction({ x: 0, y: 0, w: 5, h: 5 }, { x: 0, y: 0, w: 0, h: 5 }), 0);
  });
});

describe('freeStrips (rule 1: the side with the largest unoccluded rectangle)', () => {
  test('measures each side, clamped at the viewport', () => {
    const s = freeStrips(VP, { x: 400, y: 100, w: 300, h: 300 });
    assert.equal(s.left, 400);
    assert.equal(s.right, 1280 - 700);
  });
  test('focus partially off-viewport clamps to 0 free', () => {
    const s = freeStrips(VP, { x: -100, y: 0, w: 300, h: 300 });
    assert.equal(s.left, 0);
    const s2 = freeStrips(VP, { x: 1200, y: 0, w: 300, h: 300 });
    assert.equal(s2.right, 0);
  });
});

describe('dockRect', () => {
  test('right dock flush to the right margin; vertically centered on focus', () => {
    const r = dockRect('right', VP, { x: 500, y: 240, w: 300, h: 300 }, CARD);
    assert.equal(r.x, VP.w - CARD.w - 16);
    assert.equal(r.y, 390 - CARD.h / 2); // focus cy=390, card 320 tall
  });
  test('clamped to safe insets when the focus sits high/low', () => {
    const r = dockRect('right', VP, { x: 500, y: 0, w: 300, h: 10 }, CARD);
    assert.equal(r.y, 72);
    const r2 = dockRect('right', VP, { x: 500, y: 780, w: 300, h: 10 }, CARD);
    assert.equal(r2.y, VP.h - CARD.h - 56);
  });
});

describe('chooseDockSide (rules 1+2 in one decision)', () => {
  test('wide root-like focus → neither side satisfies the 5% rule → needsBias', () => {
    const focus = { x: 16, y: 100, w: 1248, h: 600 }; // the projected die at depth 0
    const dec = chooseDockSide({ viewport: VP, focus, cardSize: CARD, currentSide: null, now: 0 });
    assert.equal(dec.needsBias, true);
    assert.equal(dec.fits, false);
    assert.ok(dec.overlapFrac > 0.05, `overlap ${dec.overlapFrac} must exceed the 5% rule`);
  });

  test('centered focus: both sides fit → picks a side deterministically (tie → left)', () => {
    const focus = { x: 440, y: 200, w: 400, h: 400 };
    const dec = chooseDockSide({ viewport: VP, focus, cardSize: CARD, currentSide: null, now: 0 });
    assert.equal(dec.fits, true);
    assert.equal(dec.needsBias, false);
    assert.equal(dec.side, 'left');
    assert.equal(dec.overlapFrac, 0);
  });

  test('focus pushed right → left strip is larger → docks left, zero overlap', () => {
    const focus = { x: 900, y: 200, w: 200, h: 200 };
    const dec = chooseDockSide({ viewport: VP, focus, cardSize: CARD, currentSide: null, now: 0 });
    assert.equal(dec.side, 'left');
    assert.equal(dec.overlapFrac, 0);
  });

  test('hysteresis: a better side must be preferred for ≥ 800ms before a swap', () => {
    // focus at x=400: left strip 400, right strip 580 — both fit (0 overlap),
    // right is the better side (larger free strip).
    const focusNow = { x: 400, y: 200, w: 300, h: 300 };
    let dec = chooseDockSide({ viewport: VP, focus: focusNow, cardSize: CARD, currentSide: 'left', now: 0 });
    assert.equal(dec.side, 'left');                       // no instant swap
    dec = chooseDockSide({ viewport: VP, focus: focusNow, cardSize: CARD, currentSide: 'left', prefSide: dec.prefSide, prefSince: dec.prefSince, now: 400 });
    assert.equal(dec.side, 'left');                       // still inside the window
    dec = chooseDockSide({ viewport: VP, focus: focusNow, cardSize: CARD, currentSide: 'left', prefSide: dec.prefSide, prefSince: dec.prefSince, now: 801 });
    assert.equal(dec.side, 'right');                      // persistence proven → swap
  });

  test('hysteresis resets when preference flickers back (no flip-flop)', () => {
    // focus at x=400: right strip (580) > left (400) → right preferred
    const betterRight = { x: 400, y: 200, w: 300, h: 300 };
    // focus at x=580: left strip (580) > right (400) → left preferred
    const betterLeft = { x: 580, y: 200, w: 300, h: 300 };
    let dec = chooseDockSide({ viewport: VP, focus: betterRight, cardSize: CARD, currentSide: 'left', now: 0 });
    assert.equal(dec.prefSide, 'right');
    // preference flickers left for one frame → the right-preference timer restarts
    dec = chooseDockSide({ viewport: VP, focus: betterLeft, cardSize: CARD, currentSide: 'left', prefSide: 'right', prefSince: 700, now: 710 });
    assert.equal(dec.side, 'left');
    assert.equal(dec.prefSide, 'left');
    // right becomes better again at t=720: its timer starts from NOW, not 700
    dec = chooseDockSide({ viewport: VP, focus: betterRight, cardSize: CARD, currentSide: 'left', prefSide: 'left', prefSince: 710, now: 720 });
    assert.equal(dec.side, 'left');
    dec = chooseDockSide({ viewport: VP, focus: betterRight, cardSize: CARD, currentSide: 'left', prefSide: dec.prefSide, prefSince: dec.prefSince, now: 720 + 799 });
    assert.equal(dec.side, 'left');
    dec = chooseDockSide({ viewport: VP, focus: betterRight, cardSize: CARD, currentSide: 'left', prefSide: dec.prefSide, prefSince: dec.prefSince, now: 720 + 800 });
    assert.equal(dec.side, 'right');
  });

  test('immediate (fresh drill): keeps the current side whenever it still satisfies the 5% rule', () => {
    // left strip is bigger, but the current (right) side still fits cleanly
    const focus = { x: 620, y: 200, w: 300, h: 300 };
    const dec = chooseDockSide({ viewport: VP, focus, cardSize: CARD, currentSide: 'right', immediate: true, now: 0 });
    assert.equal(dec.side, 'right');
    assert.equal(dec.fits, true);
  });

  test('immediate (fresh drill): abandons the current side when it would occlude', () => {
    // focus hugging the right edge — right dock would sit on it
    const focus = { x: 1000, y: 200, w: 260, h: 260 };
    const dec = chooseDockSide({ viewport: VP, focus, cardSize: CARD, currentSide: 'right', immediate: true, now: 0 });
    assert.equal(dec.side, 'left');
    assert.equal(dec.needsBias, false);
  });

  test('neither side fits: picks the LOWER-overlap side and flags bias', () => {
    // focus spans x=100→1180: both docks overlap ~23.7% (> 5% rule) → bias needed
    const focus = { x: 100, y: 100, w: 1080, h: 600 };
    const dec = chooseDockSide({ viewport: VP, focus, cardSize: CARD, currentSide: null, now: 0 });
    assert.equal(dec.needsBias, true);
    // left dock overlaps 340-wide slice; right dock ~0? verify the chosen side is ≤ the other
    const leftOv = overlapFraction(dockRect('left', VP, focus, CARD), focus);
    const rightOv = overlapFraction(dockRect('right', VP, focus, CARD), focus);
    assert.ok(dec.overlapFrac <= Math.max(leftOv, rightOv) + 1e-9);
    assert.equal(dec.side, leftOv <= rightOv ? 'left' : 'right');
  });
});

/* --------------------------------------------------------- camera bias adapter */

describe('lateralWorldShiftForRail (the S7 signalInspectorRect math)', () => {
  test('a shift of this size moves the projection by exactly railW/2 px', () => {
    const V = 1280, rail = 356, fov = 38, aspect = 1.6, dist = 122;
    const world = lateralWorldShiftForRail(V, rail, fov, aspect, dist);
    const visibleWidth = 2 * Math.tan(((fov / 2) * Math.PI) / 180) * aspect * dist;
    const px = (world / visibleWidth) * V;
    assert.ok(Math.abs(px - rail / 2) < 1e-9, `px shift ${px} != rail/2 ${rail / 2}`);
  });
  test('scales linearly with distance and rail width', () => {
    const a = lateralWorldShiftForRail(1280, 356, 38, 1.6, 122);
    const b = lateralWorldShiftForRail(1280, 356, 38, 1.6, 244);
    const c = lateralWorldShiftForRail(1280, 712, 38, 1.6, 122);
    assert.ok(Math.abs(b - 2 * a) < 1e-9);
    assert.ok(Math.abs(c - 2 * a) < 1e-9);
  });
});

/* ------------------------------------------------------------- choreography */

describe('arrivalDelayMs (rule 3: content arrives as the scene settles)', () => {
  test('70% of the stager\'s 1200ms flight', () => {
    assert.equal(arrivalDelayMs(1200, false), 840);
  });
  test('reduced motion → instant', () => {
    assert.equal(arrivalDelayMs(1200, true), 0);
    assert.equal(arrivalDelayMs(300, true), 0);
  });
});

/* ------------------------------------------------------------------ sheet snaps */

describe('bottom sheet snap math (rule 7)', () => {
  test('three snaps: peek 35% · half 65% · full 95%', () => {
    const h = 844;
    assert.equal(nearestSnap(0.35 * h, h), 0.35);
    assert.equal(nearestSnap(0.65 * h, h), 0.65);
    assert.equal(nearestSnap(0.95 * h, h), 0.95);
    assert.equal(nearestSnap(0.45 * h, h), 0.35); // nearest wins between snaps
    assert.equal(nearestSnap(0.80 * h, h), 0.95);
  });
  test('fling beyond threshold picks the next snap in the drag direction', () => {
    const h = 844;
    assert.equal(flingSnap(0.35 * h, h, 900), 0.65);  // fast drag up → more exposed
    assert.equal(flingSnap(0.95 * h, h, -900), 0.65); // fast drag down → less exposed
    assert.equal(flingSnap(0.35 * h, h, 9000), 0.65); // clamped at full
    assert.equal(flingSnap(0.35 * h, h, -900), 0.35); // clamped at peek
  });
  test('below fling velocity → nearest snap', () => {
    assert.equal(flingSnap(0.5 * 844, 844, 120), 0.35);
    assert.equal(flingSnap(0.7 * 844, 844, -120), 0.65);
  });
});

/* --------------------------------------------------------- connector legality */

describe('connectorLegal (rule 6: ≥ 16px clear of the title)', () => {
  const title = { x: 900, y: 100, w: 340, h: 56 };
  test('segment far below the title is legal', () => {
    const r = connectorLegal({ x: 900, y: 100, w: 340, h: 320 }, title, { x: 900, y: 400 }, { x: 1200, y: 300 });
    assert.equal(r.legal, true);
    assert.ok(r.dist >= 16);
  });
  test('segment crossing the title is illegal (dist 0)', () => {
    const r = connectorLegal({ x: 900, y: 100, w: 340, h: 320 }, title, { x: 940, y: 90 }, { x: 1100, y: 180 });
    assert.equal(r.legal, false);
    assert.equal(r.dist, 0);
  });
  test('boundary: exactly 16px clearance is legal, 14px is not', () => {
    const at16 = connectorLegal({ x: 900, y: 100, w: 340, h: 320 }, title, { x: 900, y: 172 }, { x: 1240, y: 172 });
    assert.equal(at16.legal, true); // title bottom = 156; line at y=172
    const at14 = connectorLegal({ x: 900, y: 100, w: 340, h: 320 }, title, { x: 900, y: 170 }, { x: 1240, y: 170 });
    assert.equal(at14.legal, false);
  });
  test('endpoint inside the title rect is illegal', () => {
    const r = connectorLegal({ x: 900, y: 100, w: 340, h: 320 }, title, { x: 1000, y: 130 }, { x: 1240, y: 300 });
    assert.equal(r.legal, false);
  });
});

/* ------------------------------------------------- content model (real data) */

describe('cardModelFor against the real MANIFEST/NARRATIVE/ENCYCLOPEDIA', () => {
  test('depth 0 (gpu): role, instance, why ≥ 2 paragraphs, chips, links', () => {
    const m = cardModelFor(MANIFEST.nodeById('gpu'), { manifest: MANIFEST, narr: NARRATIVE, scenarios: SCENARIOS });
    assert.equal(m.depth, 0);
    assert.match(m.roleName, /GPU package/i);
    assert.equal(m.instance, 'the whole package');
    assert.ok(m.why.length >= 2, 'S4 narrative present');
    assert.ok(m.numbers.length >= 1);
    assert.ok(m.facts.length >= 1 && m.facts.length <= 3);
    assert.ok(m.links.length >= 1);
    assert.ok(m.scenarios.length >= 1);
  });

  test('depth 2 (sm.2.3): siblings + drill chips, scenario ids all real', () => {
    const m = cardModelFor(MANIFEST.nodeById('sm.2.3'), { manifest: MANIFEST, narr: NARRATIVE, scenarios: SCENARIOS });
    assert.equal(m.depth, 2);
    assert.ok(m.siblings.length === 7, 'raster + six SMs per GPC');
    assert.ok(m.siblings.some((s) => s.id === 'sm.2.3' && s.current));
    assert.ok(m.children.some((c) => c.id === 'sm.2.3.part.1'), 'drill chips expose partitions');
    for (const s of m.scenarios) assert.ok(SCENARIOS.has(s.id));
  });

  test('depth 4 (fp32 row): the card still renders FULL content — no shrink-to-nothing', () => {
    const m = cardModelFor(MANIFEST.nodeById('sm.2.3.part.1.fp32'), { manifest: MANIFEST, narr: NARRATIVE, scenarios: SCENARIOS });
    assert.equal(m.depth, 4);
    assert.ok(m.why.length >= 2);
    assert.ok(m.facts.length >= 1, 'encyclopedia facts found for fp32');
    assert.ok(m.scenarios.length >= 1, 'warp-issue binds to the fp32 row via role nodes');
    assert.equal(m.instance, 'SM 2.3 · P1 · fp32');
  });

  test('transaction-counting scenarios label their live value TX (documented surface)', () => {
    const m = cardModelFor(MANIFEST.nodeById('l2.0'), { manifest: MANIFEST, narr: NARRATIVE, scenarios: SCENARIOS });
    const coalesce = m.scenarios.find((s) => s.id === 'coalesce-32');
    if (coalesce) assert.equal(coalesce.liveLabel, 'TX');
    const plain = cardModelFor(MANIFEST.nodeById('sm.2.3'), { manifest: MANIFEST, narr: NARRATIVE, scenarios: SCENARIOS });
    const warpIssue = plain.scenarios.find((s) => s.id === 'warp-issue');
    if (warpIssue) assert.equal(warpIssue.liveLabel, 'CY');
  });

  test('hide-when-empty never invents: teaching warp node has no blank sections', () => {
    const m = cardModelFor(MANIFEST.nodeById('sm.2.3.part.1.warp'), { manifest: MANIFEST, narr: NARRATIVE, scenarios: SCENARIOS });
    for (const b of m.facts) assert.ok(typeof b === 'string' && b.length > 0);
    assert.ok(m.why.length >= 1);
    assert.equal(m.children.length, 0, 'warp has no children — chip row hides, no blanks');
  });
});

describe('instanceLabel (dotted id → human instance)', () => {
  test('stable at every depth', () => {
    assert.equal(instanceLabel('gpu'), 'the whole package');
    assert.equal(instanceLabel('gpc.2'), 'GPC 2');
    assert.equal(instanceLabel('sm.2.3'), 'SM 2.3');
    assert.equal(instanceLabel('sm.2.3.part.1'), 'SM 2.3 · P1');
    assert.equal(instanceLabel('sm.2.3.part.1.fp32'), 'SM 2.3 · P1 · fp32');
    assert.equal(instanceLabel('sm.2.3.sched.0'), 'SM 2.3 · sched 0');
    assert.equal(instanceLabel('hbm.2.dies'), 'HBM 2 · dies');
    assert.equal(instanceLabel('l2.3.line'), 'L2 3 · line');
  });
});

/* ================================================= R2: absolute viewport bounds */

describe('viewportBounds (R2: the absolute 16px invariant, not relative overlap)', () => {
  const V1280 = { w: 1280, h: 800 };
  const V1600 = { w: 1600, h: 1000 };

  test('the live-measured 1280x800 card bbox [924,72 → 1264,744] passes with zero violations', () => {
    const r = viewportBounds({ x: 924, y: 72, w: 340, h: 672 }, V1280);
    assert.equal(r.ok, true);
    assert.deepEqual(r.violations, []);
  });
  test('the live-measured 1600x1000 card bbox [1244,72 → 1584,944] passes with zero violations', () => {
    const r = viewportBounds({ x: 1244, y: 72, w: 340, h: 872 }, V1600);
    assert.equal(r.ok, true);
  });
  test('each edge violation is reported by name (16px invariant, exact boundary is legal)', () => {
    assert.equal(viewportBounds({ x: 15, y: 72, w: 340, h: 672 }, V1280).violations[0], 'left');
    assert.equal(viewportBounds({ x: 925, y: 72, w: 340, h: 672 }, V1280).violations[0], 'right'); // right 1265 > 1264
    assert.equal(viewportBounds({ x: 924, y: 15, w: 340, h: 672 }, V1280).violations[0], 'top');
    assert.equal(viewportBounds({ x: 924, y: 72, w: 340, h: 713 }, V1280).violations[0], 'bottom'); // bottom 785 > 784
  });
  test('dockRect satisfies the bounds at BOTH sizes for the measured per-depth card heights (1280: 672, 1600: 872)', () => {
    for (const [V, h] of [[V1280, 672], [V1600, 872]]) {
      for (const side of ['left', 'right']) {
        for (const focus of [
          { x: 200, y: 300, w: 300, h: 200 },   // centered focus
          { x: 0, y: 0, w: 1280, h: 800 },       // full-viewport focus (worst case)
          { x: -50, y: 790, w: 100, h: 100 },    // degenerate/off-screen focus
        ]) {
          const r = dockRect(side, V, focus, { w: 340, h });
          const b = viewportBounds(r, V);
          assert.equal(b.ok, true, `${side} ${V.w}x${V.h} ${JSON.stringify(focus)} → ${JSON.stringify(r)} ${b.violations}`);
        }
      }
    }
  });
  test('clampCardHeight: real pre-fold scrollHeight (1503px) clamps into the safe column — scroll attainable, bounds intact', () => {
    assert.equal(clampCardHeight(1503, V1280), 672);
    assert.equal(clampCardHeight(1503, V1600), 872);
    assert.equal(clampCardHeight(100, V1280), 100);
    assert.equal(clampCardHeight(0, V1280), 0);
    assert.equal(clampCardHeight(99999, V1280), 672);
    // the clamp is exactly what keeps the clip area inside the 16px bounds
    const clamped = dockRect('right', V1280, { x: 400, y: 780, w: 300, h: 10 }, { w: 340, h: clampCardHeight(1503, V1280) });
    assert.equal(viewportBounds(clamped, V1280).ok, true);
  });
});

describe('focusFreeColumn (R2: the rail-free safe column, per dock side)', () => {
  test('right dock: [16, cardLeft-16]; left dock: [cardRight+16, vw-16]; same width both sides', () => {
    const V = { w: 1280, h: 800 };
    const rcol = focusFreeColumn(V, 340, 'right');
    assert.equal(rcol.x, 16);
    assert.equal(rcol.x + rcol.w, 924 - 16);          // card left edge − 16px gap
    assert.equal(rcol.y, 72);
    assert.equal(rcol.y + rcol.h, 800 - 56);
    const lcol = focusFreeColumn(V, 340, 'left');
    assert.equal(lcol.x, 356 + 16);                    // card right edge + 16px gap
    assert.equal(lcol.x + lcol.w, 1280 - 16);
    assert.equal(lcol.w, rcol.w);
  });
});

describe('focusFrameMetrics (R2: purposeful share — no tiny-in-empty-space, no off-screen)', () => {
  const V = { w: 1280, h: 800 };
  test('depth-1 R1 baseline (153px GPC in an 892px column) is flagged too-small', () => {
    const m = focusFrameMetrics({ x: 519, y: 264, w: 153, h: 114 }, V, 340, 'right');
    assert.ok(m.spanShare < 0.35, `span ${m.spanShare}`);
    assert.equal(m.tooSmall, true);
    assert.equal(m.tooBig, false);
  });
  test('depth-0 R1 baseline spilling off the left edge (x=-12.6) is an inside-viewport violation', () => {
    const m = focusFrameMetrics({ x: -12.6, y: 167, w: 931, h: 628 }, V, 340, 'right');
    assert.equal(m.insideVp, false);
    assert.ok(m.violations.includes('left'));
  });
  test('a fitted, centered rect passes: span in [0.35,0.82], inside viewport, no violations', () => {
    const col = focusFreeColumn(V, 340, 'right');
    const w = 0.6 * col.w, h = 0.5 * col.h;
    const m = focusFrameMetrics(
      { x: col.x + (col.w - w) / 2, y: col.y + (col.h - h) / 2, w, h },
      V, 340, 'right',
    );
    assert.equal(m.insideVp, true);
    assert.deepEqual(m.violations, []);
    assert.ok(m.spanShare >= 0.35 && m.spanShare <= 0.82, `span ${m.spanShare}`);
    assert.equal(m.tooSmall, false);
    assert.equal(m.tooBig, false);
  });
  test('an edge-to-edge predicted box reserves drift room instead of fitting to 100%', () => {
    // The live CameraDirector adds ambient drift after flyTo. The rejected SM
    // frame measured span 1.125 and x < 0 even though pairwise overlap was 0%.
    // Fit against the rail-free column at 82%, leaving an 18% composition reserve.
    const col = focusFreeColumn(V, 340, 'right');
    const r = { x: col.x, y: col.y, w: col.w * 0.9, h: col.h * 0.5 };
    const m = focusFrameMetrics(r, V, 340, 'right');
    assert.equal(m.tooBig, true, '90% predicted span must trigger one more pullback');
    assert.ok(Math.abs(fitSpanScale(m.spanShare) - 0.9 / 0.82) < 1e-9);
  });
});

describe('fitSpanScale (R2: fitting, not just pullback)', () => {
  test('oversized focus (span 1.17) → pull back to the reserved-fit ratio', () => {
    assert.ok(Math.abs(fitSpanScale(1.17) - 1.17 / 0.82) < 1e-9);
  });
  test('tiny focus (span 0.17, the R1 GPC baseline) → fly closer: scale < 1', () => {
    assert.ok(Math.abs(fitSpanScale(0.17) - 0.17 / 0.35) < 1e-9);
    assert.ok(fitSpanScale(0.17) < 1);
  });
  test('in-range span leaves the authored hint distance untouched (boundaries inclusive)', () => {
    assert.equal(fitSpanScale(0.5), 1);
    assert.equal(fitSpanScale(0.35), 1);
    assert.equal(fitSpanScale(0.82), 1);
  });
});

describe('centroidBiasPx (R2: compose to the rail-free centroid, not the card edge)', () => {
  const V = { w: 1280, h: 800 };
  test('R1-style edge landing (focus at column edge, x=-14) shifts to the column centroid', () => {
    const col = focusFreeColumn(V, 340, 'right');
    const focus = { x: -14, y: 300, w: 892, h: 400 };   // post-fit width, spilling left
    const px = centroidBiasPx(focus, col);
    const cx = focus.x + focus.w / 2;
    assert.ok(Math.abs((cx + px) - (col.x + col.w / 2)) < 1e-9, 'shift lands the centroid');
    assert.equal(focus.x + px, 16, 'left edge lands exactly at the column margin');
  });
  test('dead-zone: already centered AND inside the column → 0 (no needless camera motion)', () => {
    const col = focusFreeColumn(V, 340, 'right');
    const focus = { x: col.x + col.w / 2 - 150, y: 300, w: 300, h: 200 }; // cx == col cx
    assert.equal(centroidBiasPx(focus, col), 0);
  });
  test('dead-zone does NOT apply when the focus is outside the column (violations must still be corrected)', () => {
    const col = focusFreeColumn(V, 340, 'right');
    const focus = { x: 0, y: 300, w: 880, h: 400 };      // cx=440, d=+22 <24 BUT x<col.x
    const px = centroidBiasPx(focus, col);
    assert.equal(px, 22, 'small but out-of-column → still composed');
  });
  test('sign: focus left of center → positive px (projection moves right)', () => {
    const col = focusFreeColumn(V, 340, 'right');
    const focus = { x: 100, y: 300, w: 200, h: 200 };
    assert.ok(centroidBiasPx(focus, col) > 0);
  });
});

describe('centroidBiasYPx (R2: vertical compose into the column — fixes low-placed nodes)', () => {
  const V = { w: 1280, h: 800 };
  test('R1 depth-1 spill (cy 543 in a [72,744] column) → negative px (move projection up)', () => {
    const col = focusFreeColumn(V, 340, 'right');   // y 72, h 672, center 408
    const focus = { x: 25, y: 259, w: 851, h: 567 }; // cy 542.5, bottom 826 > 800
    const py = centroidBiasYPx(focus, col);
    assert.ok(py < 0, `py ${py}`);
    assert.ok(Math.abs((focus.y + focus.h / 2 + py) - (col.y + col.h / 2)) < 1e-9);
  });
  test('dead-zone: already centered in the column → 0', () => {
    const col = focusFreeColumn(V, 340, 'right');
    const focus = { x: 100, y: col.y + col.h / 2 - 100, w: 200, h: 200 }; // cy == col cy
    assert.equal(centroidBiasYPx(focus, col), 0);
  });
  test('sign: focus below center → negative (move up)', () => {
    const col = focusFreeColumn(V, 340, 'right');
    const focus = { x: 100, y: 600, w: 200, h: 100 }; // cy 650 > 408
    assert.ok(centroidBiasYPx(focus, col) < 0);
  });
});

/* ==================================================== R2: WHY text budget */

describe('whyFoldFor (R2: audit budgets — disclosure only, never deletion)', () => {
  test('SM 230w story: summary ≤ 40w, fold ≤ 120w, full preserved verbatim, excerpt flagged', () => {
    const m = cardModelFor(MANIFEST.nodeById('sm.2.3'), { manifest: MANIFEST, narr: NARRATIVE, scenarios: SCENARIOS });
    const f = whyFoldFor(m.why);
    assert.ok(f.summaryWords <= 40, `summary ${f.summaryWords}`);
    assert.ok(f.foldWords <= 120, `fold ${f.foldWords}`);
    assert.ok(f.fullWords > f.foldWords, '230w story is excerpted in the fold');
    assert.equal(f.excerpted, true);
    assert.equal(f.full, m.why.join(' '), 'full text byte-identical — nothing lost');
  });
  test('short WHY (≤120w) is not excerpted: fold == full, no nested level needed', () => {
    const f = whyFoldFor(['Latency hiding beats caches.', 'Occupancy is the mechanism.']);
    assert.equal(f.excerpted, false);
    assert.equal(f.fold, f.full);
    assert.ok(f.summaryWords <= 40);
  });
  test('summary is the leading sentence(s), ends at a sentence boundary (or a marked word-cut)', () => {
    const f = whyFoldFor(['One two three four five. Six seven.', 'Rest of the story here.']);
    // only 12w total → greedy summary consumes everything and equals the full text
    assert.equal(f.summary, f.full);
    assert.equal(f.summary, 'One two three four five. Six seven. Rest of the story here.');
    assert.ok(/[.!?…]$/.test(f.summary.trim()));
  });
  test('single sentence over 40w: word-boundary cut with ellipsis — the fold still carries it whole', () => {
    const long = Array.from({ length: 46 }, (_, i) => `w${i}`).join(' ') + '.';
    const f = whyFoldFor([long]);
    assert.ok(f.summaryWords <= 40);
    assert.ok(f.summary.endsWith('…'), 'cut is marked');
    assert.equal(f.fold, long, 'the fold keeps the complete sentence');
  });
  test('a single sentence over 120w cannot break the fold budget; full disclosure preserves it verbatim', () => {
    const long = Array.from({ length: 132 }, (_, i) => `word${i}`).join(' ') + '.';
    const f = whyFoldFor([long]);
    assert.ok(f.foldWords <= 120, `fold ${f.foldWords}`);
    assert.ok(f.fold.endsWith('…'), 'fold truncation is explicit, not silent cropping');
    assert.equal(f.full, long);
    assert.equal(f.excerpted, true);
  });
  test('empty WHY → empty model (renderer shows the pending badge, never blank)', () => {
    const f = whyFoldFor([]);
    assert.equal(f.summary, '');
    assert.equal(f.fold, '');
    assert.equal(f.fullWords, 0);
    assert.equal(f.excerpted, false);
  });
  test('every real role: full === original text, fold ≤ 120w, summary ≤ 40w — data untouched', () => {
    for (const role of Object.keys(NARRATIVE)) {
      const why = NARRATIVE[role].why;
      if (!Array.isArray(why)) continue;
      const f = whyFoldFor(why);
      assert.equal(f.full, why.join(' '), `${role}: full text preserved`);
      assert.ok(f.foldWords <= 120, `${role}: fold ${f.foldWords}`);
      assert.ok(f.summaryWords <= 40, `${role}: summary ${f.summaryWords}`);
    }
  });
});

/* ============================================== R2: HUD collision margins */

describe('cardSafeAreaBounds (rendered fixed overlay + inner card safe column)', () => {
  test('16px viewport bounds alone are insufficient: top 16 violates the 72px HUD-safe area', () => {
    assert.equal(typeof inspectorModule.cardSafeAreaBounds, 'function');
    const r = { x: 924, y: 16, w: 340, h: 672 };
    assert.equal(viewportBounds(r, { w: 1280, h: 800 }).ok, true);
    const b = inspectorModule.cardSafeAreaBounds(r, { w: 1280, h: 800 });
    assert.equal(b.ok, false);
    assert.ok(b.violations.includes('safeTop'));
  });
  test('desktop outer bbox satisfies 16px viewport and top 72 / bottom 56 safe areas at both required sizes', () => {
    for (const r of [
      { viewport: { w: 1280, h: 800 }, rect: { x: 924, y: 72, w: 340, h: 672 } },
      { viewport: { w: 1600, h: 1000 }, rect: { x: 1244, y: 72, w: 340, h: 872 } },
    ]) {
      assert.equal(inspectorModule.cardSafeAreaBounds(r.rect, r.viewport).ok, true);
    }
  });
  test('bottom content may scroll but the outer clip may not cross the narration reserve', () => {
    const b = inspectorModule.cardSafeAreaBounds(
      { x: 924, y: 72, w: 340, h: 690 }, { w: 1280, h: 800 },
    );
    assert.equal(b.ok, false);
    assert.ok(b.violations.includes('safeBottom'));
  });
});

describe('HUD collision margins (R2: status chip / narration / fps)', () => {
  test('live-measured 1280x800 card bbox clears all three HUD rects by ≥ 4px', () => {
    const card = { x: 924, y: 72, w: 340, h: 672 };
    const hud = {
      status: { x: 963.5, y: 16, w: 300.5, h: 30.4 },
      narration: { x: 473.3, y: 739, w: 333.4, h: 43 },
      fps: { x: 1149.5, y: 751.5, w: 114.5, h: 30.5 },
    };
    for (const [k, r] of Object.entries(hud)) {
      assert.equal(rectsIntersect(card, r), false, `${k} intersects the card`);
      assert.ok(rectGap(card, r) >= 4, `${k} gap ${rectGap(card, r)} < 4px`);
    }
  });
  test('live-measured 1600x1000 card bbox clears all three HUD rects by ≥ 4px', () => {
    const card = { x: 1244, y: 72, w: 340, h: 872 };
    const hud = {
      status: { x: 1380, y: 16, w: 204, h: 30.4 },
      narration: { x: 697.3, y: 939, w: 205.4, h: 43 },
      fps: { x: 1466.3, y: 951.5, w: 117.7, h: 30.5 },
    };
    for (const [k, r] of Object.entries(hud)) {
      assert.equal(rectsIntersect(card, r), false, `${k} intersects the card`);
      assert.ok(rectGap(card, r) >= 4, `${k} gap ${rectGap(card, r)} < 4px`);
    }
  });
});
