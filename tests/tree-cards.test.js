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
} = await import('../engine/tree/inspector.js');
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
