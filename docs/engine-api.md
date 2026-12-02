# GPU Explorer — 3D Engine API (wave 1)

> **LEGACY — v0 reference only.** This documents the v0 site's three.js/WebGL engine,
> which still lives under `engine/` in this branch but is **not used by any v2 page**
> (the v2 site is static HTML/CSS/SVG with no WebGL). The v0 pages that consumed this
> engine (`index.html`, `hardware.html`, `engine-demo.html`, and the chapter pages)
> remain on the `main` branch. The regression entry point survives:
> `node --import ./engine/dev/register.mjs engine/dev/smoke.mjs`. The current site
> contract is [`v2-architecture.md`](v2-architecture.md).

**Status:** shipped on branch `wave1-engine`. This document is the contract for the
wave-2 page rebuilds. Every signature below is exactly what `engine/` exports today —
verified by `engine/dev/smoke.mjs` (Node regression checks: modules import, machine
builds, scrub purity, congestion queues, morphs, quality ladder) and by the in-page
selftest (`engine-demo.html?selftest=1`).

Reference integration: **`engine-demo.html`** — copy its wiring patterns.

---

## 0. Integration recipe (read this first)

### Import map (every 3D page)

```html
<script type="importmap">
{
  "imports": {
    "three": "./assets/vendor/three.module.min.js",
    "three/addons/": "./assets/vendor/three/addons/",
    "engine/": "./engine/"
  }
}
</script>
<script src="./assets/vendor/gsap/gsap.min.js"></script>
<script src="./assets/vendor/gsap/ScrollTrigger.min.js"></script>
```

GSAP/ScrollTrigger are **classic scripts** (global `window.gsap`, `window.ScrollTrigger`).
Use them for scroll binding and DOM animations. All *3D* tweens (state morphs, camera
flights, mood regrades) run on the engine's internal clock (`engine/tween.js`) — do not
drive those through GSAP.

### Boot gate

```js
import * as boot from 'engine/boot.js';
const gate = boot.webglGate({ mount: document.body });   // mounts a banner if unsupported
if (!gate.ok) { /* keep the page's 2D content; return */ }
// gate.reducedMotion -> pass to CameraDirector, WarpBar, Barrier, DivergenceRig
```

### Frame loop — ORDER MATTERS

```js
const stack    = createStack({ scene, camera, bloom: true, fxaa: true });
const governor = quality.attach(stack, { width: innerWidth, height: innerHeight,
                                         onApply: (tier) => { flows.setQualityScale(tier.particles);
                                                              machine.setEmissiveScale(tier.glow); } });
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!governor.shouldRender()) return;   // hidden tab: rendering fully paused

  machine.update(dt);   // 1. advances the SHARED tween clock (all morphs live here)
  director.update(dt);  // 2. camera: applies (possibly tweened) pose + ambient drift
  flows.update(dt);     // 3. packets
  warpBars.forEach(b => b.update(dt));  // 4. warp-state pulses/waves/tethers
  barrier.update(dt);
  minimap.update(dt);   // 5. throttled 2D redraw
  fps.frame(dt, stack.info().drawCalls);
  stack.render(dt);     // 6. draw
  governor.frame(dt);   // 7. adaptive quality measurement
}
```

**`machine.update(dt)` advances the shared engine tween clock.** Never call
`tweens.update()` yourself when a machine exists (double-advance = double-speed morphs).

### Scroll-scrub binding (the Noomo model)

```js
gsap.registerPlugin(ScrollTrigger);
ScrollTrigger.create({
  trigger: '#runway',           // a tall (e.g. 900vh) invisible spacer
  start: 'top top', end: 'bottom bottom',
  onUpdate: (self) => director.setProgress(self.progress),   // 0..1, reversible
});
```

`setProgress` is a **pure function of (progress, shots)** — scrub any direction, any
speed; nothing corrupts. If the user is mid-`flyTo()`/`rejoin()`, a scrub event cleanly
reclaims the camera (kills the flight tween, resumes timeline-follow).

---

## 1. `engine/palette.js` — semantic colors (the law)

```js
import { PALETTE, SEM, dim, hexToRGB } from 'engine/palette.js';
```

| Export | Type | Notes |
|---|---|---|
| `PALETTE` | `{green,cyan,amber,magenta,violet,red,ink,bg,bg2,line}` | Exact hexes: `#76b900 #35d0ff #ffb454 #ff4d9e #a78bfa #ff5d5d` |
| `SEM` | `{compute,data,special,control,host,stall}` | Aliases: compute=green, data=cyan, special=amber, control=magenta, host=violet, stall=red |
| `dim(hex, amount=0.45)` | `fn → '#rrggbb'` | Sink a color toward the dark base (inactive states) |
| `hexToRGB(hex)` | `fn → [r,g,b]` | floats 0..1 |

**Hard rule:** green=compute, cyan=data/memory, amber=special units, magenta=control,
violet=host, red=stalls. Every particle, material, and legend obeys. Never hardcode a
hex elsewhere — import from here.

---

## 2. `engine/boot.js` — detection + fallback

```js
import * as boot from 'engine/boot.js';
```

| Export | Signature | Notes |
|---|---|---|
| `detectWebGL()` | `() → {supported:boolean, version:'webgl2'\|'webgl'\|null, reason:string}` | Creates a probe context, compiles a trivial shader, releases it. Cached per page. |
| `resetWebGLCache()` | `() → void` | Tests only. |
| `prefersReducedMotion()` | `() → boolean` | Live check (not cached). |
| `onReducedMotionChange(cb)` | `(cb: (boolean) => void) → unsubscribe` | Fires immediately with current value, then on OS changes. |
| `isTouchLike()` | `() → boolean` | `pointer: coarse`. |
| `supportsVisibilityAPI()` | `() → boolean` | |
| `installFallback(container?, opts?)` | `() → HTMLElement \| null` | Noomo-style banner: "WebGL unavailable — don't feel lost." `opts: {title?, body?, links?: [{href,label}]}`. Inline-styled — works without any CSS. |
| `webglGate(opts?)` | `() → {ok, webgl, reducedMotion}` | **The one-call gate.** `opts.mount` = banner target. If `ok === false`, keep the page's 2D content. |

All functions are DOM-guarded; the module imports cleanly in Node.

---

## 3. `engine/fx.js` — RenderStack

```js
import { createStack } from 'engine/fx.js';
const stack = createStack({ scene, camera, bloom: true, fxaa: true });
document.querySelector('#stage').appendChild(stack.canvas);
```

The renderer is created **once** and never rebuilt. Bloom/FXAA are `EffectComposer`
passes toggled by `.enabled` flags — never reconstructed.

| Option | Default | Notes |
|---|---|---|
| `canvas` | created | Your `<canvas>` (or the stack's — it's `stack.canvas`). |
| `scene`, `camera` | — | May be set later via `setScene()/setCamera()`. |
| `bloom` | `true` | Composer chain: `RenderPass → UnrealBloomPass → FXAA → OutputPass`. |
| `fxaa` | `true` | |
| `maxPixelRatio` | `min(devicePixelRatio, 2)` | **Hard cap 2** (spec). |
| `antialias` | `true` | MSAA for the no-composer path. |

Members:

| Member | Signature | Notes |
|---|---|---|
| `render(dt?)` | — | Uses the composer only while bloom is on; else plain MSAA render. |
| `setSize(w, h, renderScale=1)` | — | Renderer pixelRatio = `min(dpr,2) * renderScale`; the composer runs at `min(that, 1)` internal pixels (Retina bloom cap — see `docs/perf-audit.md`). A direct `renderer.setPixelRatio()` between resizes is treated as a live base-DPR override. FXAA uniform follows the composer's internal size. |
| `setPixelRatio(dpr)` | — | Explicit live base-DPR setter (respects the construction hard cap). |
| `setBloom(bool)` / `setFXAA(bool)` | — | Live toggles. |
| `setBloomStrength(v)` | — | 0..~1.5. |
| `setScene(s)` / `setCamera(c)` | — | |
| `info()` | `→ {drawCalls, triangles, programs, width, height, pixelRatio, postPixelRatio, postWidth, postHeight, bloom, fxaa}` | `drawCalls` reads `renderer.info` — for HUDs/asserts. Counts the **whole frame** (scene + bloom/FXAA/output passes): the stack sets `renderer.info.autoReset = false` and resets once per `render()`. Read it after `stack.render()`. `post*` fields expose the composer's internal resolution. |
| `renderer`, `composer`, `canvas` | — | Escape hatches. |
| `dispose()` | — | |

Tone mapping: ACES filmic, exposure 1.05, sRGB output.

---

## 4. `engine/quality.js` — adaptive ladder

```js
import * as quality from 'engine/quality.js';
const governor = quality.attach(stack, { width, height, onApply, onTierChange });
```

**Tiers** (`quality.TIERS`, cheapest→richest; `START_TIER = 3`):

| # | name | renderScale | bloom | fxaa | particles | glow | bloomStrength |
|---|---|---|---|---|---|---|---|
| 0 | battery | 0.60 | ✗ | ✗ | 0.25 | 0.8 | — |
| 1 | low | 0.75 | ✗ | ✗ | 0.4 | 0.9 | — |
| 2 | medium | 1.0 | ✗ | ✓ | 0.6 | 1.0 | — |
| 3 | balanced | 1.0 | ✓ | ✓ | 0.8 | 1.0 | 0.45 |
| 4 | high | 1.0 | ✓ | ✓ | 1.0 | 1.15 | 0.55 |
| 5 | ultra | 1.0 | ✓ | ✓ | 1.35 | 1.25 | 0.7 |
| 6 | cinema | 1.0 | ✓ | ✓ | 1.8 | 1.35 | 0.85 |

Behavior: starts mid-tier — **capped to tier 2 on DPR ≥1.5** so Retina never boots into
the full-DPR bloom cliff before the ladder has measured anything (`startTier` overrides);
`frame(dt)` feeds an EMA of real frame times (0.6 s warmup
ignored); steps up after 1.8 s of good frames, down after 0.5 s of bad, with a 1.4 s
cooldown between steps (hysteresis — no oscillation). Renders pause entirely while the
tab is hidden. `devicePixelRatio` capped at 2 by the stack.

**Prewarm (default on):** the first `frame(dt)` schedules `perf-bootstrap.prewarmStack`
during browser idle time. It compiles every material variant the tree can reach —
composer target *and* screen target, both `transparent` states of the stager clones —
and realizes one direct bloom-off frame, then repaints with the original bloom state
in the same task (no visible flash). Pass `prewarm: false` to `attach()` to opt out.

Shared policy helpers live in `engine/perf-bootstrap.js` (no DOM/Three imports — Node-testable):

| Export | Purpose |
|---|---|
| `startTierForDPR(dpr, balancedTier=3)` | Retina start-tier policy (≤2 at DPR ≥1.5) |
| `reconcileBasePixelRatio({basePixelRatio, lastAppliedPixelRatio, observedPixelRatio, maxPixelRatio=2})` | Detects a live `renderer.setPixelRatio()` override without letting renderScale compound itself |
| `resolveStackSizing({width, height, basePixelRatio, renderScale=1, maxPixelRatio=2})` | Renderer DPR vs composer internal DPR (capped at 1×) + post/FXAA sizes |
| `prewarmStack(stack)` / `schedulePrewarm(stack, opts?)` | Compile every reachable shader variant once, off the first governor frame |

| Member | Signature |
|---|---|
| `frame(dt)` | feed the frame delta — drives auto mode |
| `shouldRender()` | `false` while hidden — **gate your whole loop on this** |
| `setMode('auto'\|'high'\|'medium'\|'low')` | manual override (high=5, medium=3, low=1) |
| `setTierIndex(i)` | exact tier + manual mode |
| `tier` | `{index, name, renderScale, bloom, fxaa, particles, glow, ...}` |
| `mode` | `'auto' \| 'manual'` |
| `onTierChange(cb)` | `cb(tierObj, mode, why)` — HUD hook; returns unsubscribe |
| `resize(w, h)` | call on window resize (re-applies current tier scale) |
| `info()` | `"QUALITY 4/7 · high · AUTO"` |
| `dispose()` | |

`onApply(tier)` fires on every tier application — scale your systems there
(`flows.setQualityScale(tier.particles)`, `machine.setEmissiveScale(tier.glow)`).

---

## 5. `engine/machine/index.js` — the Machine

```js
import { buildMachine, applyMood, MOODS } from 'engine/machine/index.js';
const machine = buildMachine(scene, { mood: 'boot' });
```

Builds (once, procedurally, real relative proportions — constants in
`engine/machine/layout.js`, exported as `LAYOUT`):

- **Host** (far left): CPU board + CPU chip (violet) + 4 system-DRAM sticks
  (glass violet, instanced) — ids `host.board`, `host.cpu`, `host.dram`.
- **Bridge**: cyan glass tube + additive core, host→die — pickable as `bridge.pcie`;
  anchors `bridge.start|mid|end`. `bridgeCurve()` returns the exact curve.
- **Die**: package/interposer (`die.package`), silicon (`die.silicon`),
  **8 GPCs** `gpc0..7` (tray + 6 SM blocks `sm.{g}.{s}` + raster strip `raster.{g}`),
  **full-width crossbar** `xbar` (+ 48 instanced ports, not pickable),
  **6 L2 slices** `l2.0..5`, **6 memory controllers** `memctrl.0..5` (left/right edges),
  **6 HBM stacks** `hbm.0..5` (3 left + 3 right on the interposer, dark base +
  24 instanced glass DRAM die layers).
- **Exploded-SM x-ray bay** (floating behind/above the die): 4 partitions
  `xsm.partition0..3`, each with warp scheduler `xsm.sched{p}`, dispatch
  `xsm.disp{p}`, **16 FP32 lanes** (`xsm.fp32` — ONE InstancedMesh ×64),
  **16 INT32 lanes** (`xsm.int32` ×64), tensor core `xsm.tensor{p}` (amber),
  4 SFUs (`xsm.sfu` ×16 instanced), 4 LD/ST (`xsm.ldst` ×16), register-file segment
  `xsm.reg{p}` (glass); shared band `xsm.smem`, instruction cache `xsm.icache`
  (control-tinted glass), constant cache `xsm.constc`.
- **Stage**: `FogExp2`, hemisphere + 2 directional lights, floor grid.

### Machine handle

| Member | Signature | Notes |
|---|---|---|
| `root` | `THREE.Group` | The whole graph (added to your scene already). |
| `anchor(id)` | `(id) → Object3D \| undefined` | Every component + extra waypoints (`die.center`, `die.over`, `xsm.overview`, `bridge.mid`, `host.over`, …). Anchor has `userData.hint = {dir:[x,y,z], dist, fov}` for flights. **125 anchors** today (components declared `anchored:false`, like `xbar.ports`, have none). |
| `anchorWorld(id, out)` | `(id, Vector3) → Vector3` | Zero-allocation world position. |
| `anchorIds()` | `() → string[]` | |
| `pickables` | `THREE.Object3D[]` | **Raycast only this list.** Hit → `object.userData.componentId`. 117 meshes today. |
| `describe(id)` | `(id) → {id, name, tag, sem, hint, pickable, anchored} \| null` | Label/inspector metadata. `pickable` = raycastable, `anchored` = has a same-ID anchor (`anchored:false` aggregates like `xbar.ports` are camera-addressable only via group anchors). |
| `describeAll()` | `() → meta[]` | For keyboard nav / focus lists. |
| `setHover(id \| null)` | — | Label sprite + outline-glow shell (built lazily once per component, cached). The page's raycast decides the id. |
| `hovered()` | `() → id \| null` | |
| `setEmissiveScale(v)` | — | Quality/mood hook (1 = neutral). |
| `setGlassOpacity(o)` | — | X-ray hook (0.05..1). |
| `update(dt)` | — | **Advances the shared tween clock** + hover pulse + label float. Call once per frame (before director.update). |
| `dispose()` | — | |
| `scene`, `stage` (lights), `materials` | — | For mood regrades and custom work. |

### Moods — chapter regrades

```js
applyMood(machine, 'memory', { duration: 0.6 });   // pass duration: 0 in reduced-motion
```

`MOODS`: `boot` (neutral) · `software` (violet) · `hardware` (green) ·
`execution` (magenta) · `memory` (cyan) · `matmul` (converged).
Tweens fog color/density + hemisphere + key light via the shared tween clock.

### Materials mean something

glass = memory/caches (transparent, `depthWrite:false`, packets visible *inside*),
matte dark metal = structure, emissive green = compute, magenta emissive = control,
amber = special, violet = host, red = stall. Lane/cell arrays are `InstancedMesh`
(64+64+16+16+24 instances across 5 draw calls).

### Hover/label internals

Labels are canvas sprites (name + colored tag), built once per component on first
hover. Glow shells are additive `BackSide` clones. Neither is rebuilt on repeat hovers.

---

## 6. `engine/camera-director.js` — CameraDirector

```js
import { CameraDirector } from 'engine/camera-director.js';
const director = new CameraDirector({ camera, controls, reducedMotion });
director.setShots([...]);
```

**Shots** — fixed poses; the timeline = calm holds + eased flights between them
(motion-with-purpose: big moves only at transitions, ambient drift within):

```js
{ id: 'die', position: [34, 88, 100], target: [0, 0, 0], fov: 42,
  ease: 'cubicInOut',   // flight INTO this shot
  hold: 1.2 }           // relative calm-zone weight
```

Segment pacing is distance-weighted; `hold` sets the calm fraction
(`hold / (hold + 1.35)`), the rest is one eased flight.

| Member | Signature | Notes |
|---|---|---|
| `setShots(shots)` | — | Call before first frame. |
| `setProgress(p)` | `(0..1)` | **PURE** — pose derives only from `(p, shots)`. Applies instantly; if a flight is in progress it is superseded + reclaimed. Ignored while in free mode (pose store still updates). |
| `.progress` | getter | Last set value. |
| `flyTo({position, target, fov}, {duration=1.4, onArrive})` | — | Inspector/minimap flights. Cut (no flight) when `reducedMotion`. |
| `flyToAnchor(anchorObj, opts?)` | — | Uses `anchor.userData.hint` → position = anchor + `dir*dist`, `fov`. |
| `enterFreeFlight()` | — | Enables OrbitControls aimed at current look-target; mode → `'free'`. |
| `rejoin({duration=1.6, onArrive})` | — | One flight back to the scripted pose at current progress, then resumes scrub-follow. Cut under reduced motion. |
| `update(dt)` | — | Timeline/rejoining: applies pose + drift. Free: drives OrbitControls. |
| `mode` | `'timeline' \| 'free' \| 'rejoining'` | |
| `onModeChange(cb)` | `cb(mode)` — fires immediately; returns unsubscribe | Show/hide your "Rejoin the tour" button on `'free'`. |
| `currentShot()` | `→ shot` | Nearest shot to current progress. |
| `progressForShot(id)` | `→ 0..1` | ScrollTarget for a chapter chip. |

Behavior notes:

- **OrbitControls is disabled by default** (the timeline drives). The director listens
  to its `'start'` event — if you keep controls enabled, grabbing automatically switches
  to free mode. In the demo, controls stay disabled and a drag-threshold handler calls
  `enterFreeFlight()` (so scroll stays authoritative — wheel never hijacks scrub).
- Ambient drift is a function of time only, added on top of the pure pose each frame —
  it never accumulates, so scrubbing stays reversible. Disabled under reduced motion.
- Any `setProgress` while `'free'` updates the store but not the camera; `rejoin()`
  then flies from the live camera to the stored pose.

---

## 7. `engine/flow.js` — the Flow Engine

```js
import { FlowSystem } from 'engine/flow.js';
const flows = new FlowSystem(scene, { timeScale: 1.4, qualityScale: 1 });
const path = flows.createPath({
  id: 'hbm-l2', name: 'HBM → L2', color: 'data', tube: 'glass',
  from: machine.anchor('hbm.2'), via: [[-36.5, 1.4, 16]], to: machine.anchor('l2.0'),
  bandwidth: 558, latencyCycles: 500, capacity: 128,
});
```

Endpoints resolve at construction: anchor `Object3D` (world position), `Vector3`,
or `[x,y,z]`. No via-points → auto gentle arc. `tube:'glass'` adds a faint conduit
mesh (in `flows.pickables` with `userData.pathId`) for hover tooltips.

**The encoding is the teaching point:**

- `bandwidth` (GB/s) → spawn **density**: 3350 GB/s ≈ 4 packets/s; 32 GB/s ≈ 0.4/s
  (the PCIe trickle *looks* like a trickle).
- `latencyCycles` (TRUE cycles) → travel time: `latencyCycles * timeScale / 100`
  seconds, clamped 0.6..14. `timeScale` = display-seconds per 100 cycles
  (default 1.4 → 500 cy ≈ 7 s, 30 cy ≈ 0.6 s).
- `burst(n)` → n packets at once (a transaction burst).
- Colors are semantic keys: `'data' | 'compute' | 'host' | 'stall' | 'special' | 'control'`
  or a `'#hex'`.

**One `InstancedMesh` per path for packets + one for trails** (3 ghost samples fading
behind each head). Pools are struct-of-arrays `Float32Array`s; `update(dt)` performs
**zero allocations**.

Congestion — the memory wall, visible:

```js
path.setCongestion(0.9);   // arrivals throttle; packets decelerate, pile up touching
                           // (queue grows BACKWARD along the path), red-shift as they
                           // wait; emission gets back-pressure (slower spawns)
path.setCongestion(0);     // queue drains
```

| Member (FlowPath) | Signature | Notes |
|---|---|---|
| `setRate(bandwidth, latencyCycles)` | — | Live re-target of the real numbers. |
| `setCongestion(k)` | `0..1` | |
| `burst(n)` | — | |
| `setEnabled(bool)` / `setPaused(bool)` | — | Chapter focus / global pause. |
| `setTimeScale(ts)` | — | |
| `tooltip()` | `→ string` | `"HBM → L2 · 558 GB/s · ~500 cy · 3 queued"` — feed to `hud.createTooltip`. |
| `stats()` | `→ {id, active, queued, congestion, bandwidth, latencyCycles}` | HUD numbers. |
| `pointAt(u, out)` | — | Route sampling (constant speed). |
| `curve`, `length`, `capacity` | — | |

| Member (FlowSystem) | Notes |
|---|---|
| `createPath(opts)` → FlowPath | Replaces an existing id. |
| `path(id)` | |
| `update(dt)` | Iterates paths. |
| `setPaused(bool)` | |
| `setQualityScale(k)` | Caps live pools (`_effCapacity`) without rebuilding — call from `onApply`. |
| `pickables` | Tube meshes — raycast for tooltips (`userData.pathId`). |
| `dispose()` | |

---

## 8. `engine/states.js` — State-Shift Choreographer

```js
import { WarpBar, Barrier, DivergenceRig } from 'engine/states.js';
const bar = new WarpBar(scene, { position: [0, 1.2, 40], laneWidth: 0.28,
                                 reducedMotion, label: 'W0' });
```

### WarpBar — one warp, 32 lane cells (one InstancedMesh)

| State | Physical form | Morph |
|---|---|---|
| `'ready'` | compact glowing bar | scale/color ease, 300 ms |
| `'issuing'` | stretched bar (1.55×), **pulsing leading edge**, green wave sweeping 32 lane cells | wave = `laneProgress` 0→1 over `issueDuration` (350 ms default) |
| `'stalled'` | desaturates amber, **tether** stretches toward memory | tether grows 300 ms; breathing pulse in `update` |
| `'done'` | collapses to a **physical checkmark tick** | collapse + tick pop (backOut) |

```js
bar.setState('issuing', { issueDuration: 0.35 });
bar.setState('stalled', { tetherTo: machine.anchor('hbm.2') });   // Object3D|Vector3|[x,y,z]
bar.setState('done');
bar.onChange = (state, note) => {...};       // event hook
bar.update(dt);   // every frame: wave, edge pulse, tether geometry — zero alloc
```

### Divergence (physical split)

```js
bar.split({ splitAt: 16 });        // bar -> two half-bars (A green front / B amber back)
bar.executeSide('a', { duration: 0.8 });  // A lanes run; B lanes = grey ghosts
bar.executeSide('b', { duration: 0.8 });
bar.fuse();                          // re-fuse (reconvergence)
bar.onDiverge = (phase, side) => {...};    // 'split' | 'exec' | 'fuse'

// or the whole dance in one call:
const rig = new DivergenceRig(bar, { reducedMotion });
rig.onPhase = (ph) => {...};         // 'split' | 'exec-a' | 'exec-b' | 'fused'
rig.play('a');                       // sequential, ~3.2 s
```

### Barrier — `__syncthreads()` as a physical sweep

```js
const barrier = new Barrier(scene, { position: [0, 0, 56], span: 34,
                                     sweep: [52, 60], reducedMotion });
barrier.arm();                        // magenta plane rises + sweeps
barrier.arrive(bar);                   // bar dims + docks at the plane
barrier.release();                     // flashes GREEN, frees everyone together
barrier.onRelease = () => {...};
barrier.update(dt);
```

All morphs are 200–400 ms on the shared tween clock (advanced by `machine.update`),
instant when `reducedMotion: true` (crossfades instead of flights/morphs).

---

## 9. `engine/hud.js` — HUD helpers

```js
import * as hud from 'engine/hud.js';
hud.inject();   // optional — every factory injects once anyway
```

Self-styled via a one-time `<style>` (scoped `.gpu-hud*` classes, glassmorphism,
`--green/--cyan/...` vars with hardcoded fallbacks). **`assets/hud.css` (wave 2) can
restyle everything by class — call sites won't change.**

| Factory | Returns | Notes |
|---|---|---|
| `createNarration(parent)` | `{el, say(html, sem), clear()}` | `role=status` + `aria-live=polite`; `sem` colors the accent border. |
| `createInspector(parent)` | `{el, show(card), hide(), visible}` | `card = {name, tag, sem, role, facts: string[], latency, link?: [href, label]}` — port encyclopedia cards verbatim. ESC/✕ closes. |
| `createMinimap(parent, {machine, director, waypoints, onWaypoint, width})` | `{el, update(dt)}` | 2D die schematic (host, bridge, GPCs, crossbar, L2, HBM), **camera dot** (magenta), clickable waypoints `{label, target, color, fly}`; redraw throttled to 15 Hz. |
| `createControls(parent, {onPlay, onPause, onStep, onReset, onSpeed})` | `{el, setPlaying(bool), setSpeed(v), speed}` | Play/Pause/Step/Reset + 1–10× slider; `<button>`s — keyboard accessible. |
| `createLegend(parent, items?)` | `{el}` | Defaults to the 6 semantic pairs (color + word, never color alone). |
| `createFps(parent)` | `{el, frame(dt, drawCalls?), fps}` | Rolling average; text updates 4×/s; green ≥55, amber ≥30, red below. |
| `createTooltip(parent)` | `{el, show(clientX, clientY, text), hide()}` | Fixed-position, follows cursor; feed `path.tooltip()`. |
| `createStatus(parent)` | `{el, set({chapter, cycle, flows})}` | Corner chip — chapter · cycle · active flows. |
| `createQualityControls(parent, {governor})` | `{el, sync}` | High/Medium/Low/Auto segmented buttons + live tier readout. |

---

## 10. `engine/tween.js` — the engine tween clock

Pages normally never touch this — `machine.update(dt)` advances it. Reach for it only
for custom page-level 3D animation:

```js
import { tweens, EASE } from 'engine/tween.js';
tweens.to(target, {x: 10, opacity: 0.5}, { duration: 0.3, ease: 'cubicInOut',
                                            tag: 'myanim', onUpdate, onComplete });
tweens.killTag('myanim');  tweens.update(dt);   // ONLY if you don't use buildMachine
```

Eases: `linear quadIn quadOut quadInOut cubicIn cubicOut cubicInOut backOut elasticOut`.
Same `(target, tag)` pair supersedes the previous tween (no orphaned half-morphs).
Tweenable values: numbers and arrays-of-numbers (e.g. `THREE.Color` r/g/b channels).
Zero per-frame allocation; dead tweens return to a pool. Tweens run through the
`machine.update()` clock — a page without a machine must call `tweens.update(dt)`
itself, exactly once per frame.

---

## 11. Vendored three.js addons (import via `three/addons/…`)

Already available offline:

```
three/addons/controls/OrbitControls.js
three/addons/postprocessing/{Pass, EffectComposer, RenderPass, ShaderPass, MaskPass,
                             UnrealBloomPass, OutputPass}.js
three/addons/shaders/{CopyShader, FXAAShader, LuminosityHighPassShader, OutputShader}.js
```

Relative imports between addons are intact — the import map resolves them.

---

## 12. Constraints the engine enforces (and your pages must keep)

- **Draw calls < 300/scene.** Current full-machine scene: ~122 meshes; with demo flows
  + 7 warp bars + barrier: ~190. Instancing is mandatory for lane/cell/packet arrays —
  use `engine/machine/parts.js` (`addPart`/`addInstanced`) if you extend the machine.
- **Geometry built once on load, never rebuilt during interaction.** Show/hide/refocus only.
- **Zero per-frame allocations in loops** — all engine `update(dt)` paths use
  preallocated scratch (vectors, quaternions, colors, matrices, Float32Arrays).
- **`devicePixelRatio` capped at 2** (fx.js), render-scale ladder beneath that.
- **Tab hidden → no rendering at all** (gate on `governor.shouldRender()`).
- **Reduced motion** → cuts not flights, instant morphs — pass `gate.reducedMotion`
  into every constructor that takes it, and `duration: 0` for moods.
- **Unlabeled by default** — labels appear on hover only (`machine.setHover(id)`).
- Color semantics (§1) are non-negotiable, and color is never the only signal
  (pair with shape/glyph in HUD copy).

## 13. Anchor catalog (stable ids — deep-link against these)

Host/bridge: `host.board host.cpu host.dram host.over bridge.pcie bridge.start bridge.mid bridge.end`
Die: `die.package die.silicon die.center die.over`
GPCs/SMs: `gpc0..7` · `sm.{0..7}.{0..5}` · `raster.0..7`
Data path: `xbar` · `l2.0..5` · `memctrl.0..5` · `hbm.0..5`
X-ray bay: `xsm.board xsm.partition0..3 xsm.sched0..3 xsm.disp0..3 xsm.fp32 xsm.int32
xsm.tensor0..3 xsm.sfu xsm.ldst xsm.reg0..3 xsm.smem xsm.icache xsm.constc xsm.overview xsm.front`

Component metadata (`machine.describe(id)`) carries display `name`, `tag`, `sem`, and
camera `hint`. Full encyclopedia facts stay in page data (wave 2's `engine/data/`).

---

*Verify any change with `node --import ./engine/dev/register.mjs engine/dev/smoke.mjs`
(runs in plain Node — the loader maps `three` onto `assets/vendor/`, no install step).
For the visual/perf checks, serve the repo (`python3 -m http.server 8130`) and open
`engine-demo.html?selftest=1`; the console prints `SELFTEST PASSED {fps, drawCalls,
scrubOk, …}`. Keep drawCalls < 300 and fps ≥ 55.*
