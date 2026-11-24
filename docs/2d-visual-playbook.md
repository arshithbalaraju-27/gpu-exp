# GPU Explorer — 2D Visual Playbook

**Status:** v1, SP1 research (glm-latest retry after kimi-k3 stall). Visual law for the five 2D chapter pages; subordinate to `docs/2d-architecture.md` (frozen APIs, 13 components); enforces `docs/content-bloat-audit.md`. 3D lives only on index/hardware (nested-silicon tree); chapters are 2D-only.

## Sources (fetched + verified Nov 24 2026 — cite nothing else)

- Ciechanowski, "Moon" — https://ciechanow.ski/moon/ (archive: https://ciechanow.ski/archives/). **No CPU/oscilloscope/rocket article exists — never cite those titles.**
- Comeau, "CSS vs. JavaScript" — https://www.joshwcomeau.com/animation/css-vs-javascript/
- Powell, setosa.io, "Conditional Probability" — https://setosa.io/ev/conditional-probability/
- Explorable Explanations — https://explorabl.es/
- Noomo Agency — https://noomoagency.com/

## Patterns we adopt

**Ciechanowski:** sliders scrub real state; ghost trails keep motion history readable; split view compares two vantage points of one scene; arrow guides relocate small movers; a labeled "10× sizing" toggle when truthful scale fails; prose numbers are exact (27.322 days); overwhelming openings admitted aloud. **Comeau:** CSS transitions run off the main thread, JS rAF loops don't; animate only `transform`/`opacity`/`filter`; animations must finish on schedule (his 500ms sync rule); animation libraries (GSAP 27kB, Motion 48kB gzipped) buy nothing CSS doesn't; no load-time animation beyond fades. **setosa:** one parameterized simulation with live actual-vs-expected tallies *is* the explanation. **explorabl.es:** one play-loop per idea. **Noomo:** design "around how they think, explore, and interact" — clarity over spectacle; 3D is a separate track (our tree), not a chapter overlay.

## DO / DON'T — 16 rules

1. **DO** bind scrubbers/sliders to real engine state (Ciechanowski, setosa). **DON'T** ship play-only animation the learner can't pause, step, or scrub.
2. **DO** pair views for comparison — naive vs. tiled, actual vs. expected (Ciechanowski split view).
3. **DO** leave persistent traces — ghost bars, tallies, dashes. **DON'T** erase state once a packet passes.
4. **DO** anchor every number to `engine/sim` output (spec §6.2). **DON'T** invent or round-for-looks.
5. **DO** animate only `transform`/`opacity`/`filter` (Comeau). **DON'T** animate layout properties — main-thread invalidation.
6. **DO** use CSS transitions/keyframes. **DON'T** add GSAP/Motion or per-frame JS loops (spec §3.4).
7. **DO** keep durations fixed — 500ms means 500ms. Play/Step/Reset land on identical states per tick.
8. **DO** add guide arrows for small or exiting movers. **DON'T** let packets vanish past a viewBox edge untraced.
9. **DO** offer a labeled "not to scale" toggle when truthful scale fails (Ciechanowski 10× sizing).
10. **DO** pair simulations with live tallies (setosa) — `stat-panel` beside every merge/divergence/phase widget.
11. **DO** one concept per interactive (explorabl.es). **DON'T** merge coalescing + banking into one widget.
12. **DO** give hover a tap + keyboard equivalent (spec §3.7). **DON'T** hide annotations/stats behind hover.
13. **DO** admit complexity and promise resolution at the matmul hero (Ciechanowski's honest opening).
14. **DON'T** leak 3D/decoration into chapters; motion outside M1–M4 is forbidden (spec §3.4; Noomo).
15. **DO** encode semantics redundantly — color + label + position. **DON'T** rely on color alone.
16. **DON'T** animate on load beyond a fade; entry reveals are scroll-triggered (M1), never autoplay.

## Component recommendations

| Component | Recommendation |
|---|---|
| `flow-diagram` | M2 packets, speed ∝ real cycle counts; per-trace latency labels; guide arrows at viewBox exits. |
| `annotated-code` | First annotation open by default; click + Enter on tokens; cards ≤40w; era tags. |
| `transaction-merge` | Grey ghost bars = fetched-but-unused bytes; live 1/2/4/32 + util% tally; buttons ≥44px. |
| `warp-strip` | Lane lighting via class + `opacity`/`transform`; path-A/B split colors in divergence; mono state label. |
| `cycle-counter` | Mono, tabular numerals; value = engine step exactly; ≤150ms crossfade. |
| `memory-pyramid` | M4 accordion, one layer open; corrected ladder (~1/~30/~250/~600) on every layer. |
| `barrier-sweep` | Arrival dots accumulate; sweep = one M3; release pinned t69. |
| `divergence-lanes` | Dim inactive path during serial execution; burn tally 0/0/1/2/2 visible. |
| `matrix-phase-player` | Scrubber is the primary control; labeled phases; live 20/100/200 stats. |
| `code-fragment` | Static highlight + optional diff; motion limited to M1. |
| `stat-panel` | Every value carries `data-source`; captions ≤15w; tabular numerals. |
| `chapter-progress` | Reflects scroll, never drives it; no fill transition under reduced motion. |
| `chapter-quiz` | Immediate feedback; why-text ≤80w teaching the right formula (Q9 fix). |

## Motion & interaction contract

- **Exactly four motion verbs** (spec §3.4): M1 entry-focus, M2 packet-stream, M3 state-morph, M4 layout-transition. Nothing else; no parallax, particles, or scroll-hijack.
- **Scroll = M1 reveal only** (IntersectionObserver). M2–M4 run from Play/Step/Reset or a native range scrubber — never scroll-linked.
- **Pacing:** M3 200–400ms, M4 300–500ms, M1 400ms, micro-feedback 150–250ms. Entry slides travel ≤24px; packet speed maps to real cycle counts; no bounce, no long-travel entrances.
- **Determinism:** Step = one engine tick; Reset = tick 0; any Play-reachable state is Step-reachable (LCG seed pinned); mid-run reduced-motion toggle cuts to end state (spec §3.6).
- **Keyboard + reduced motion:** all controls focusable, Enter/Space activate; scrubbers are native `<input type="range">`; focus rings stay. Reduced motion: Step is the primary mode; M2 shows static start/end + direction arrow; M3/M4 crossfade ≤150ms or instant.

## SVG vs. Canvas; responsive

- **SVG by default** (spec rendering law): declarative paths, `pathLength` math, CSS attribute transitions, focusable + `aria-label`-able DOM.
- **Canvas only above ~500 elements animated per frame** — no v1 scene qualifies; matrix cells are batched state-morphs. Zero canvas.
- **Mobile ≤720px:** `viewBox` scaling, single column, targets ≥44px (transport 48px), no hover-only, captions never clipped; verify 390px + 1280px (spec §3.7).

## Color & typography semantics

- Only `engine/palette.js` / `--td-*` tokens (spec §3.3). **Color is semantics, never decoration:** green=compute, cyan=data, amber=special units, magenta=control, violet=host, red=stall. `dim()` for inactive; red always means trouble.
- Redundant encoding (rule 15): color + mono label + position; color-blind safe.
- Barlow Condensed 600/800 display (headers, stat numbers, hero); system-ui prose `1.125rem`/`1.7`; mono for every number, address, code; tabular numerals in counters.

## Bloat guardrails (binding — content-bloat-audit.md)

- Guard-tested word ceilings: hero ≤60w, section lead ≤50w, card primary ≤40w, stat caption ≤15w, tooltip ≤25w, secondary click-through ≤80w (verbatim `engine/data`), fold ≤120w.
- **One concept, one owner**; elsewhere one-sentence callback + deep link: warp=32→execution; register file/occupancy→hardware tree; host/device + PCIe tax→software; 2N³→2N³/T→memory; coalescing→memory#coalescing; grid limits→software configurator.
- WHAT and WHY are never stated twice on a page — panel owns WHAT, fold owns the single WHY; silicon WHY lives in the tree, chapters link ("See it on silicon →").

## Per-chapter recommendations

- **software:** sequence = 5-beat flow-diagram with per-beat Step (PCIe trickle as slow violet→cyan packets); warp mention stays a forward-pointer chip to execution.
- **execution:** scheduler binds cycle-counter + warp-strip side by side with live util tally; recap merges "why it's built" cards 2–4 into one latency-hiding card + hardware link (~150w saved).
- **memory:** spill chain rewritten as one ≤90w gotcha; pyramid opens one layer at a time; journey keeps 30 vs. 19,492 pinned.
- **matmul:** phase scrubber is the hero control with live 20/100/200 stats; traffic = table + ≤80w callback to memory's derivation — no re-derivation prose.
- **glossary:** term cards ≤80w from corrected `glossary-data.js`; quiz why-texts teach the exact formula asked (Q9 fix), immediate feedback.

## Dispatch: implementation principles for the 5 chapter pages (SP2 → S-a…S-e briefs)

1. Build to frozen `docs/2d-architecture.md` §4/§5 — never around it.
2. Numbers render from `engine/sim`/`engine/data`; run ≥3 node parity spot-checks; add banned-string + word-ceiling guard tests.
3. Animation = M1–M4, CSS-driven, compositor properties only, contract pacing; no libraries, canvas, or scroll-hijack.
4. Every interactive: Play/Step/Reset, keyboard-operable, reduced-motion safe (Step primary), works at 390px.
5. Word budgets + concept ownership are requirements: callbacks + deep links, not retellings; fold owns the single WHY.
6. Color = `palette.js` semantics, redundantly labeled; Barlow Condensed / system prose / mono numbers.
7. §11 quality gate before anything renders — "it's decorative" means it doesn't ship.
