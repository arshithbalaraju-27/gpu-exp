# GPU Explorer — Content/Bloat Audit (Nov 24 2026)

Read-only audit: ses_df3844cd3ffem6NUjseBDgtJVM (glm-latest). The following is manager-persisted evidence; use these budgets and ownership rules for both the 2D chapter rebuild and the tree's narrative wiring.

## Quantitative words on the current 7 pages

Method: stripped style/script; words in prose tags (p/li/h*/td) counted as "prose"; button/labels/table chrome as "chrome"; inline JS prose-shaped strings ≥6 words as "JS narrative". Template/interpolated/runtime-assembled strings are approximate.

| Page | Prose | Chrome | JS narrative |
|---|---:|---:|---:|
| index | 393 | 539 | 828 |
| software | 1,221 | 621 | 952 |
| hardware | 1,455 | 162 | 2,642 |
| execution | 1,548 | 468 | 463 |
| memory | 1,623 | 475 | 937 |
| matmul | 1,162 | 491 | 988 |
| glossary | 108 | 60 | 5,007 (d=1,421, x=2,449, quiz=623) |
| **Total** | **7,510** | **2,816** | **11,817** (22,143 combined) |

engine/data = ~24,412 narrative words, of which ~15,039 are verbatim ports of page content (potential dual-source maintenance drift, not extra user-visible prose). tree-narrative.js = 6,040 words / 35 roles (~148w a role).
Prose-to-chrome 66–90% on chapter pages: controls are not the problem; explanation repetition across page boundaries is.

## Estimated essential content vs already-stated-elsewhere

software ~80% essential · memory ~75% · matmul ~75% · execution ~70% · hardware ~70% · glossary ~70% (x details) · index ~55% (hub previews are by design).

Verdict (section-level ESTIMATE): 20–30% of the ~22k page words restate a fact already stated elsewhere. ~15–20% (~3,000–4,500 words) is cuttable with zero information loss through ownership consolidation below. Do NOT thin the essential teaching itself blindly.

## Concept ownership (one canonical home; others callback + link)

1. **Warp=32 + hardware slicing** → execution.html owns. Software's existing forward-pointer is the model; index/memory/glossary reduce to chip/label + link. Current repeats: software "Threads are software"; execution "Two silent handoffs"+"You never declare warps"; hardware "Four tiny traffic cops"; index x-ray; memory load journey; glossary warp.
2. **Register file / occupancy / latency hiding** → hardware.html owns (incl. §6.3 arithmetic). Execution keeps ONE linking card (not two restatements); matmul keeps only the tiling-residency consequence; memory spills local only.
3. **Host/device two memories + five-beat + PCIe tax** → software.html owns. Index journey + tree narration keep visual/role; matmul's launch setup links back; tree copy-engine/pcie narratives keep tradeoffs, cite chapter for numbers.
4. **2N³→2N³/T derivation** → memory.html owns derivation; matmul owns payoff TABLE only. Cut matmul "traffic arithmetic" prose ~150w; numbers 2M/200K/86.4 GB/s/345.6 GFLOPS/786,050 stay verbatim (verified).
5. **Coalescing** → memory.html#coalescing owns. Hardware/matmul/index/encyclopedia use chip labels + deep link; keep the actual simulators — they are the teaching not the bloat.
6. **Grid limits (512 era / 1024 modern)** → software configurator owns; execution/hardware/glossary crosslink rather than restate an audit-corrected number in N places.

## Three worst specific sections (keep meaning + audit law; save prose)

1. **memory.html local-memory/spill chain** told 3× on one page: registers row + "classic gotcha" box + "Why local memory exists" fold ~330w. Rewrite one gotcha ≤90w owns story; registers desc ends "…spills to local memory (see gotcha)"; fold keeps only the verbatim Ch5 quote + 1 sentence. Saves ~180w. Keep: local uncached book era, Fermi+ cached.
2. **matmul.html "The traffic arithmetic" prose ~300w around table**. New short callback ≤80w: "Tiling buys a factor of T — each element read by T threads: 2N³ → 2N³/T. At N=100, T=10: 2,000,000 → 200,000 loads (derivation: memory page →)" + keep table + §5.3 punchline. Saves ~150w. All pinned numbers retained verbatim.
3. **execution.html "Why it's built this way" cards 2–4 restate hardware fact-for-fact**. Keep transparent-scalability card; merge remaining into one latency-hiding card with "see the machine → hardware". Saves ~150w.
Also: index COMPONENTS (828w) trim each card ≤30w + chapter link; hub previews are labels not canonical explanations.

## Word budgets to inject into 2D spec §6 + tree-narrative wiring

- Hero lead ≤60 words, on-task (not marketing).
- Section lead ≤50w; annotation/card primary ≤40w; stat caption ≤15w; tooltip ≤25w.
- Secondary click-through (term x-detail, encyclopedia entry) ≤80w, sourced verbatim from engine/data — not third rephrasing.
- Progressive "go deeper"/"why designed this way" fold ≤120w. Only ONE narrative owns the deep WHY for a node; elsewhere one-sentence callback + deep link.
- tree-narrative current 148w/role avg → target ≤120w (decision+constraint+consequence+crosslink, no repetition of WHAT prose in the badge/siblings pane). "Why is it this way" sentence belongs in tree; 2D links to it rather than retells silicon tradeoffs.
- Per-section word-ceiling guard tests: `tests/two-d-*.test.js` by section ID — enforce at build/test time, not by eyeballing.

## Evidence-oriented conclusion

The explanation bloat is real but **mostly cross-page redundancy**, not individual simulator pages drowning in UI chrome. Fixes:
(a) own each concept once;
(b) callback+deep-link elsewhere;
(c) progressive disclosure for the deep WHY;
(d) single-source every number + prose from engine/data and DELETE the inline prose copies during page rebuild, so "fix once, apply nowhere else" actually holds.
The user's explicit request for design decisions at every tree node is not contradicted — the deep WHY stays in tree-narrative and crosslinks everywhere else.
