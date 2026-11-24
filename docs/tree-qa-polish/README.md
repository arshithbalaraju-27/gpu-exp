# Tree polish — QA evidence (stream S7)

Post-fix depth ladder for the tree staging framing work in `engine/tree/staging.js`
(branch `tree-polish`). Baseline (defective) captures live in `docs/tree-qa-core/`.

## Capture method

All 9 PNGs in this directory were captured with the shared harness against this
worktree served on `http://localhost:8137`:

```sh
node /Users/arshith.balaraju/Desktop/gpu-exp-verify/shot.mjs \
  --url http://localhost:8137/engine/dev/lab-tree.html \
  --out docs/tree-qa-polish/<name>.png \
  --wait 1500 \
  --eval "(()=>{window.__jump('<node-id>');for(let i=0;i<60;i++){window.__machine.update(.05);window.__director.update(.05);window.__stager.update(.05);}return true})()" \
  --wait 600 --headful --quiet
```

1600×1000, real headful Chrome. Every capture returned `ok: true`, HTTP success,
`consoleErrors: []`, `pageErrors: []`.

Draw calls / camera stats / fps below come from a separate instrumented ladder run
(same jumps, same flush protocol) that samples real rAF fps over 2.5 s per stop.
Fps is measured on this machine (Apple Silicon, headful Chrome); treat as a data
point, not a guarantee on other hardware.

## Per-depth results

| File | Focus node | Depth | Draw calls | Measured fps | Verdict |
|---|---|---|---|---|---|
| 01-root.png | `gpu` | 0 | 112 | 120 | PASS — die + cyan HBM/interposer; original good framing preserved |
| 02-gpc.png | `gpc.2` | 1 | 57 | 109 | PASS — all 6 SMs separate; composition matches pre-change baseline |
| 03-sm.png | `sm.2.3` | 2 | 50 | 114 | PASS — 4 partitions, smem band, regs, sched/dispatch individually readable inside GPC/SM enclosure |
| 04-part.png | `sm.2.3.part.1` | 3 | 56 | 120 | PASS — focused partition on SM tile, lane strips + reg + units + siblings readable; real elevated 3/4 interior |
| 05-unit-fp32.png | `sm.2.3.part.1.fp32` | 4 | 52 | 113 | PASS — 16 distinct lanes (8×2, visible gaps) on dim partition slab; the confirmed full-frame green/cyan defect is fixed |
| 06-unit-int32.png | `sm.2.3.part.1.int32` | 4 | 51 | 120 | PASS — 16 distinct lanes + enclosure; minor coplanar shimmer on foreground magenta slab (remaining cosmetic) |
| 07-smem.png | `sm.2.3.smem` | 3 | 64 | 118 | PASS — band identifiable, comfortably framed with SM enclosure |
| 08-warp-teaching.png | `sm.2.3.part.1.warp` | 4 | 90 | 113 | PASS — entire 32-cube warp strip in frame, cubes separated, enclosure/context intact |
| 09-banks-teaching.png | `sm.2.3.reg.1.banks` | 4 | 83 | 117 | PASS — whole 32-bank row visible, individual banks readable |

All depths are far below the 300 draw-call budget. Depth-4 fps measured 113–120.

Camera positions are derived from the focus node's true world-space bounding box
(`_nodeWorldBox`), fitted to the vertical FOV with per-role margin, viewed from a
mild elevated 3/4 direction (`INTERIOR_VIEW_DIR`), with a post-settle frame lock
that bounds ambient drift so the settled camera cannot wander into geometry.
Root/GPC/SM mesh-node framing is untouched (authored hints, previous behavior).

## Gates

- `npm test`: **319/319 pass** (8 suites).
- `node --import ./engine/dev/register.mjs engine/dev/smoke.mjs`: **ALL ENGINE SMOKE TESTS PASSED**.
- Lab selftest (`lab-tree.html?selftest=1`): `SELFTEST PASSED {"drillsOk":true,"drawCalls":112,"fps":119}` — drill reversibility intact.

## Known limitations

- The tree lab has no scenario runner, so a drilled view *with a scenario running*
  cannot be captured here; scenario-running evidence needs the integrated page
  (owned by S5).
- Minor cosmetic: small coplanar shimmer/z-fight-looking speckle on the foreground
  magenta slab in `06-unit-int32.png`. Does not affect lane legibility.
- Ambient drift is bounded (not disabled) inside SM-interior focus: position stays
  within a small slack of the fitted shot, so captures remain deterministic to
  within that slack.
