/* ============================================================
   two-d-execution.test.js — parity + structure guards for the
   2D redesign of execution.html (S-b).

   Three jobs:
   1. ENGINE PARITY — the numbers the page renders come from the
      sim engines; spot-check the pins the page is bound to
      (scheduler LAT/LCG/red-util, barrier release timeline,
      divergence issue-slot burn).
   2. PAGE STRUCTURE — stable section IDs, data-td components,
      silicon deep-links, engine imports, no WebGL/GSAP.
   3. CONTENT LAW — the corrected prose appears in the page, and
      the banned (fabricated / pre-correction) strings do not.
   ============================================================ */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import * as SCHED from '../engine/sim/scheduler-engine.js';
import * as BAR from '../engine/sim/barrier-engine.js';
import * as DIV from '../engine/sim/divergence-model.js';
import { BARRIER_NARRATION, DIVERGENCE_NARRATION } from '../engine/sim/index.js';
import { SILICON_LINKS, siliconLink } from '../engine/two-d/deeplink.js';
import { PALETTE } from '../engine/palette.js';
import {
  EXPERIMENTS,
  BARRIER_PHASES,
  RECAP_CARDS,
  ENTITY_TABLE,
  NOTES,
  EXTRA,
} from '../engine/data/execution-content.js';

const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

/** Prose is embedded in HTML with < > & escaped — compare like for like. */
const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Term tooltips drop <span class="term" data-tip="…">…</span> inside prose,
 *  so verbatim-containment checks must run on TAG-STRIPPED html. */
const flat = (s) => s.replace(/<[^>]*>/g, '');

/* ============================================================
   1. ENGINE PARITY — the page's numbers are the engines' numbers
   ============================================================ */

test('scheduler: the page binds LAT=20, WARP=32, LOW_UTIL_PCT=35 and the LCG seeds', () => {
  assert.equal(SCHED.LAT, 20);
  assert.equal(SCHED.WARP, 32);
  assert.equal(SCHED.LOW_UTIL_PCT, 35);
  // seed 1234 → block queue (g=4 → 16 blocks), seed 99 → slot order
  assert.deepEqual(SCHED.lcgPerm(16, 1234), [15, 5, 3, 8, 6, 7, 1, 2, 12, 9, 11, 4, 0, 10, 13, 14]);
  assert.deepEqual(SCHED.lcgPerm(8, 99), [3, 7, 0, 4, 2, 1, 6, 5]);
  assert.deepEqual(SCHED.lcgPerm(16, 1234), SCHED.lcgPerm(16, 1234)); // deterministic
});

test('scheduler: red utilization rule — below 35% is low, exactly 35% is not', () => {
  assert.deepEqual(
    { pct: SCHED.smUtil({ issued: 3, idle: 6 }).pct, low: SCHED.smUtil({ issued: 3, idle: 6 }).low },
    { pct: 33, low: true });
  const at35 = SCHED.smUtil({ issued: 7, idle: 13 });
  assert.equal(at35.pct, 35);
  assert.equal(at35.low, false); // strict <
  assert.equal(SCHED.smUtil({ issued: 0, idle: 0 }).display, '—'); // before first cycle
});

test('scheduler: default page config (g=4, wpb=2) finishes at the pinned cycle 1297, util 98%', () => {
  const S = SCHED.makeState({ g: 4, wpb: 2 });
  SCHED.doLaunch(S);
  let guard = 0;
  while (!S.finished && guard < 100000) { SCHED.step(S); guard++; }
  assert.equal(S.cycle, 1297);
  assert.deepEqual(S.sms.map(sm => ({ issued: sm.issued, idle: sm.idle })),
    [{ issued: 320, idle: 5 }, { issued: 320, idle: 5 }]);
  assert.equal(SCHED.smUtil(S.sms[0]).pct, 98);
  assert.equal(SCHED.smUtil(S.sms[0]).low, false);
});

test('barrier: release at t=50, whole episode done at t=69 (the pinned timeline)', () => {
  const eng = BAR.createBarrierEngine();
  eng.reset();
  eng.toggle(); // Start
  let releaseTick = null;
  let ticks = 0;
  for (let k = 1; k <= 200; k++) {
    const ev = eng.tick();
    ticks = k;
    if (ev.released && releaseTick === null) releaseTick = ev;
    if (ev.state.phase === 'done') break;
  }
  assert.equal(releaseTick.state.t, 50);            // 4th warp arrives → barrier releases
  assert.equal(releaseTick.narration, BARRIER_NARRATION.released);
  assert.deepEqual(releaseTick.state.warps.map(w => w.st), ['go', 'go', 'go', 'go']);
  assert.equal(ticks, 69);                          // the run the page animates
  assert.deepEqual(eng.snapshot().warps.map(w => w.pos), [100, 100, 100, 100]);
});

test('barrier: the narrations the page renders are the barrel exports', () => {
  assert.equal(BARRIER_NARRATION.released, BAR.NARRATION.released);
  assert.ok(BARRIER_NARRATION.released.startsWith('<b>Barrier released!</b>'));
});

test('divergence: issue-slot burn 0/0/1/2/2 across ready→evaluate→A→B→reconverge', () => {
  assert.equal(DIV.issueSlotsBurned(-1), 0);
  assert.equal(DIV.issueSlotsBurned(0), 0);
  assert.equal(DIV.issueSlotsBurned(1), 1);
  assert.equal(DIV.issueSlotsBurned(2), 2);
  assert.equal(DIV.issueSlotsBurned(3), 2);
  assert.equal(DIV.ISSUE_SLOTS_BURNED, 2);
  assert.equal(DIV.UNIFORM_SLOTS_BURNED, 1);
});

test('divergence: Step cycles the phases and WRAPS 3 → 0; narrations via the barrel', () => {
  const demo = DIV.createDivergenceDemo();
  assert.deepEqual(
    [demo.step().ph, demo.step().ph, demo.step().ph, demo.step().ph, demo.step().ph],
    [0, 1, 2, 3, 0]);
  assert.equal(DIVERGENCE_NARRATION.reconverge, DIV.NARRATION.reconverge);
});

/* ============================================================
   2. PAGE STRUCTURE — IDs, components, imports, deep-links
   ============================================================ */

test('execution.html: the six stable section IDs survive the redesign', () => {
  const html = read('execution.html');
  for (const id of ['launch', 'levels', 'scheduler', 'barrier', 'divergence', 'recap']) {
    assert.ok(html.includes('id="' + id + '"'), 'missing #' + id);
  }
});

test('execution.html: it is a two-d page (data-td-page, two-d styles, nav)', () => {
  const html = read('execution.html');
  assert.ok(html.includes('data-td-page'));
  assert.ok(html.includes('assets/two-d/styles.css'));
  assert.ok(html.includes('assets/style.css'));
  assert.ok(html.includes('assets/nav.js'));
});

test('execution.html: every briefed two-d component is declared via data-td', () => {
  const html = read('execution.html');
  for (const name of ['chapter-progress', 'cycle-counter', 'warp-strip',
    'stat-panel', 'barrier-sweep', 'divergence-lanes']) {
    assert.ok(html.includes('data-td="' + name + '"'), 'missing component ' + name);
  }
});

test('execution.html: engine modules are imported, not re-inlined', () => {
  const html = read('execution.html');
  assert.ok(html.includes('engine/two-d/core.js'));
  assert.ok(html.includes('engine/two-d/motion.js'));
  assert.ok(html.includes('engine/sim/scheduler-engine.js'));
  assert.ok(html.includes('engine/sim/barrier-engine.js'));
  assert.ok(html.includes('engine/sim/divergence-model.js'));
  assert.ok(html.includes('engine/sim/index.js'));       // barrel
  assert.ok(html.includes('BARRIER_NARRATION'));
  assert.ok(html.includes('DIVERGENCE_NARRATION'));
  assert.ok(html.includes('engine/data/execution-content.js'));
});

test('execution.html: the three silicon deep-links match engine/two-d/deeplink.js', () => {
  const html = read('execution.html');
  for (const key of ['sm.scheduler', 'sm.warp-divergence', 'sm.barrier']) {
    const link = siliconLink(key);
    assert.ok(link, 'deeplink missing for ' + key);
    assert.ok(html.includes('href="' + link.href + '"'), 'missing href ' + link.href);
  }
  assert.deepEqual(SILICON_LINKS['sm.barrier'], ['sm.2.3.smem']);
});

test('execution.html: 2D only — no three.js, no GSAP, no scroll hijack', () => {
  const html = read('execution.html');
  assert.ok(!/import\s[^;]*['"]three['"]/.test(html));
  assert.ok(!html.includes('gsap'));
  assert.ok(!/addEventListener\(\s*['"]wheel['"]/.test(html));
});

test('execution.html: the four motion primitives are wired through engine/two-d', () => {
  const html = read('execution.html');
  assert.ok(html.includes('focusIn'));        // M1 entry-focus reveal
  assert.ok(html.includes('packetStream'));   // M2 packet-stream
  assert.ok(html.includes('morph'));          // M3 state-morph
  assert.ok(html.includes('layoutShift'));    // M4 layout-transition
});

test('execution.html: stat panels carry engine numbers (warp=32, stall=20, burn=2)', () => {
  const html = read('execution.html');
  assert.ok(html.includes('"value": "' + SCHED.WARP + '"') || html.includes('"value":"' + SCHED.WARP + '"'));
  assert.ok(html.includes('20 cycles'));      // LAT stand-in, annotated as animation scale
  assert.ok(html.includes('2 slots'));        // ISSUE_SLOTS_BURNED
});

/* ============================================================
   3. CONTENT LAW — corrected prose in, banned strings out
   ============================================================ */

test('execution.html: BANNED strings are absent (content-audit ❌1 ❌2 ⚠️3 ⚠️5)', () => {
  const html = read('execution.html');
  const text = flat(html);
  const banned = [
    '1024 threads (1st-ed era)',   // ❌1 wrong 1st-ed block limit
    'The book\u2019s analogy',     // ❌2 fabricated attribution (curly apostrophe)
    "The book's analogy",          // ❌2 straight-apostrophe variant
    'rejected or serialized',      // ⚠️3 wrong recap phrasing
    'each cycle: pick a READY warp', // ⚠️5 missing era note
  ];
  for (const s of banned) {
    assert.ok(!html.includes(s) && !text.includes(s),
      'banned string present: ' + JSON.stringify(s));
  }
});

test('execution.html: corrected block size, recap and dispatch prose (from the content module)', () => {
  const text = flat(read('execution.html'));
  const block = ENTITY_TABLE.find(r => r.entity === 'Block');
  assert.ok(text.includes(esc(block.size)));                 // 512 threads 1st-ed / Fermi 2010
  assert.ok(text.includes(esc(NOTES[2])));                   // dispatch window: 4 clocks GT200 / 1 Fermi+
  assert.ok(text.includes(esc(EXTRA.heroFlow[3].text)));     // hero flow node carries the same era note
  // §6.5: recap no longer restates the zero-overhead card; the merged latency-hiding
  // card keeps the corrected register-fit rule and deep-links the hardware page.
  assert.ok(text.includes('rejected only when even one block cannot fit'));
  assert.ok(text.includes('see the machine'));
});

test('execution.html: the LAT=20 stand-in is annotated with the real magnitude', () => {
  const text = flat(read('execution.html'));
  assert.ok(text.includes(esc(EXPERIMENTS[0].body)));        // 200 (Ch. 6.4) / DRAM ~600 note
});

test('execution.html: barrier prose presents the mall picture as the site\u2019s own', () => {
  const text = flat(read('execution.html'));
  // the de-attributed intro: same picture, no "The book's analogy" framing
  assert.ok(text.includes('four friends'));
  assert.ok(text.includes('nobody leaves until all four are back at the car'));
  // the runtime narrations come from the engine / barrel, not the page
  assert.ok(!text.includes(esc(BARRIER_PHASES[0].text)));
});

test('execution.html: section prose is ported verbatim from the content module', () => {
  const text = flat(read('execution.html'));
  assert.ok(text.includes(esc(EXTRA.meta.lead)));
  assert.ok(text.includes(esc(EXTRA.launchSection.paragraphs[0])));
  assert.ok(text.includes(esc(EXTRA.launchSection.paragraphs[3])));
  // §6.5 word budgets: the scheduler lead is trimmed to ≤50 words, so the verbatim
  // check pins the module-sourced opening the page still renders in full.
  const schedPrefix = EXTRA.schedulerSection.lead.slice(0, EXTRA.schedulerSection.lead.indexOf('Press LAUNCH'));
  assert.ok(text.includes(esc(schedPrefix)));
  // divergence lead, likewise trimmed — pin its module-sourced opening + shared core.
  assert.ok(text.includes('A warp has one instruction stream for 32 threads.'));
  assert.ok(text.includes('first A() with the B-lanes masked off, then B() with the A-lanes masked off.'));
  // §6.5 ownership: recap keeps the transparent-scalability card (trimmed to budget)
  // and ONE merged latency-hiding card linking to hardware.html — the restatements are gone.
  assert.ok(text.includes('Blocks never depend on each other'));
  assert.ok(text.includes('The price: blocks cannot synchronize'));
  assert.ok(!text.includes('A CPU hides a slow memory system'));
  assert.ok(!text.includes('Registers are statically partitioned'));
  assert.ok(!text.includes('You write scalar per-thread code'));
  for (const row of ENTITY_TABLE) assert.ok(text.includes(esc(row.size)));
});

/* ============================================================
   4. §6.5 WORD BUDGETS — per-section-ID ceilings (docs/2d-architecture.md §6.5.1)
      hero lead ≤60 · section lead ≤50 · card body ≤40 · stat caption ≤15
      tooltip ≤25 · click-through caption ≤80 · fold/float-note ≤120
   ============================================================ */

const words = (s) =>
  s.replace(/<[^>]*>/g, '').replace(/&[a-z#0-9]+;/g, ' ').trim().split(/\s+/)
    .filter((w) => /[a-z0-9]/i.test(w)).length;

const sectionOf = (html, id) => {
  const m = html.match(new RegExp('<section id="' + id + '"[\\s\\S]*?</section>'));
  assert.ok(m, 'section missing: #' + id);
  return m[0];
};

test('§6.5.1: word budgets hold for every section ID', () => {
  const html = read('execution.html');
  const secs = {};
  for (const id of ['launch', 'levels', 'scheduler', 'barrier', 'divergence', 'recap']) {
    secs[id] = sectionOf(html, id);
  }

  // hero lead ≤ 60
  const heroLead = secs.launch.match(/<p class="two-d-lead">([\s\S]*?)<\/p>/);
  assert.ok(heroLead, 'hero lead missing');
  assert.ok(words(heroLead[1]) <= 60, 'hero lead ' + words(heroLead[1]) + 'w > 60');

  // section leads ≤ 50
  for (const id of ['scheduler', 'barrier', 'divergence']) {
    const lead = secs[id].match(/<p class="two-d-lead">([\s\S]*?)<\/p>/);
    assert.ok(lead, 'lead missing in #' + id);
    assert.ok(words(lead[1]) <= 50, '#' + id + ' lead ' + words(lead[1]) + 'w > 50');
  }

  // annotation/card primary bodies ≤ 40 (recap + levels entity cards)
  for (const id of ['recap', 'levels']) {
    const bodies = [...secs[id].matchAll(/<div class="card[^"]*">[\s\S]*?<p>([\s\S]*?)<\/p>/g)];
    assert.ok(bodies.length >= 2, '#' + id + ' card bodies not found');
    for (const b of bodies) {
      assert.ok(words(b[1]) <= 40, '#' + id + ' card body ' + words(b[1]) + 'w > 40');
    }
  }

  // stat captions ≤ 15 (stat-panel notes + entity size lines)
  for (const m of html.matchAll(/data-td-stats='([^']*)'/g)) {
    for (const st of JSON.parse(m[1])) {
      assert.ok(words(st.note) <= 15, 'stat note ' + words(st.note) + 'w: ' + st.note);
    }
  }
  for (const m of secs.levels.matchAll(/class="xh-ent-size">([^<]*)</g)) {
    assert.ok(words(m[1]) <= 15, 'entity size ' + words(m[1]) + 'w: ' + m[1]);
  }

  // tooltips ≤ 25
  for (const m of html.matchAll(/data-tip="([^"]*)"/g)) {
    assert.ok(words(m[1]) <= 25, 'tooltip ' + words(m[1]) + 'w: ' + m[1].slice(0, 40) + '…');
  }

  // progressive folds ≤ 120 per item
  for (const d of html.matchAll(/<details class="fold[^"]*">[\s\S]*?<\/details>/g)) {
    for (const p of d[0].matchAll(/<p>([\s\S]*?)<\/p>/g)) {
      assert.ok(words(p[1]) <= 120, 'fold item ' + words(p[1]) + 'w > 120');
    }
  }

  // float-note annotations ≤ 120 (progressive-disclosure digressions)
  for (const m of html.matchAll(/class="float-note[^"]*"><p>([\s\S]*?)<\/p>/g)) {
    assert.ok(words(m[1]) <= 120, 'float note ' + words(m[1]) + 'w > 120');
  }

  // click-through captions ≤ 80
  for (const m of html.matchAll(/<figcaption[^>]*>([\s\S]*?)<\/figcaption>/g)) {
    assert.ok(words(m[1]) <= 80, 'figcaption ' + words(m[1]) + 'w > 80');
  }
});

test('§6.5.2: ownership — no cross-page restatement of hardware-owned deep why', () => {
  const html = read('execution.html');
  // the register-file/occupancy restatement (old NOTES[4] float-note) is gone…
  assert.ok(!html.includes('Why switching warps costs nothing here'));
  assert.ok(!html.includes('Zero-overhead thread scheduling'));
  // …replaced by ONE linking card into the hardware page.
  assert.ok(html.includes('xh-see-machine'));
  assert.ok(html.includes('href="hardware.html">see the machine'));
  // grid limits: crosslink to the software configurator, not a restatement
  assert.ok(html.includes('href="software.html"'));
});
