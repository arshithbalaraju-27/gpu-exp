/**
 * perf-bootstrap.js — shared, page-independent performance bootstrap policy.
 *
 * Kept free of DOM/Three imports so its policy is testable in Node. The FX and
 * quality engines consume this module; pages keep their existing boot order.
 */

/** Avoid the measured full-DPR bloom cliff on Retina before auto-quality climbs. */
export function startTierForDPR(dpr, balancedTier = 3) {
  return Number(dpr) >= 1.5 ? Math.min(balancedTier, 2) : balancedTier;
}

/**
 * Preserve the explicit hard cap without confusing the current device DPR with
 * that cap. If renderer.setPixelRatio() changed since our last setSize(), treat
 * it as a live base-DPR override; otherwise retain the tracked base so tier
 * renderScale changes cannot compound themselves.
 */
export function reconcileBasePixelRatio({
  basePixelRatio = 1,
  lastAppliedPixelRatio = 1,
  observedPixelRatio = 1,
  maxPixelRatio = 2,
} = {}) {
  const cap = Math.min(Number(maxPixelRatio) || 1, 2);
  const observed = Math.max(0.1, Math.min(Number(observedPixelRatio) || 1, cap));
  if (Math.abs(observed - lastAppliedPixelRatio) > 1e-4) return observed;
  return Math.max(0.1, Math.min(Number(basePixelRatio) || 1, cap));
}

/**
 * The renderer may draw sharp output at device DPR, but postprocessing on
 * Retina is capped to one internal pixel per CSS pixel. EffectComposer owns a
 * second pixelRatio internally, so callers MUST pass CSS width/height to it;
 * passing device dimensions would multiply DPR twice.
 */
export function resolveStackSizing({
  width,
  height,
  basePixelRatio = 1,
  renderScale = 1,
  maxPixelRatio = 2,
} = {}) {
  const cap = Math.min(Number(maxPixelRatio) || 1, 2);
  const pixelRatio = Math.max(0.1, Math.min(Number(basePixelRatio) || 1, cap)) * renderScale;
  const postPixelRatio = Math.min(pixelRatio, 1);
  return {
    pixelRatio,
    postPixelRatio,
    // CSS dimensions are intentional (see EffectComposer.setPixelRatio/setSize).
    composerWidth: width,
    composerHeight: height,
    renderWidth: Math.round(width * pixelRatio),
    renderHeight: Math.round(height * pixelRatio),
    postWidth: Math.round(width * postPixelRatio),
    postHeight: Math.round(height * postPixelRatio),
  };
}

/**
 * Prewarm a RenderStack's shader programs for every state the tree can reach:
 *
 *  - The composer render target (linear, no tone mapping) AND the screen
 *    (sRGB + tone mapping) are different program variants — both must exist
 *    before a drill or a bloom toggle asks for them mid-interaction.
 *  - Tree staging flips `material.transparent` between x-ray states (stager
 *    clones are tagged with userData.baseEmissive); both variants are compiled.
 *  - One direct bloom-off frame is rendered so the direct path is realized,
 *    then the canvas is repainted with the original bloom state in the same
 *    task — the user never sees the swap.
 *
 * Everything is synchronous and exception-safe: material flags and the render
 * target are restored in a finally block, so a compile failure cannot corrupt
 * scene state.
 */
export function prewarmStack(stack) {
  const scene = stack?.scene;
  const camera = stack?.camera;
  const renderer = stack?.renderer;
  if (!scene || !camera || !renderer || typeof renderer.compile !== 'function') {
    return { warmed: false, reason: 'stack lacks scene/camera/renderer.compile' };
  }

  const stageMaterials = [];
  scene.traverse((obj) => {
    const m = obj?.material;
    if (m && m.userData && Object.prototype.hasOwnProperty.call(m.userData, 'baseEmissive')) {
      stageMaterials.push(m);
    }
  });

  const originals = stageMaterials.map((m) => m.transparent);
  const flipMaterials = () => {
    for (let i = 0; i < stageMaterials.length; i++) {
      stageMaterials[i].transparent = !originals[i];
      stageMaterials[i].needsUpdate = true;
    }
  };
  const restoreMaterials = () => {
    for (let i = 0; i < stageMaterials.length; i++) {
      stageMaterials[i].transparent = originals[i];
      stageMaterials[i].needsUpdate = true;
    }
  };

  const previousTarget = renderer.getRenderTarget?.() ?? null;
  const composerTarget = stack.composer?.renderTarget1 ?? null;
  const targets = composerTarget != null ? [composerTarget, previousTarget] : [previousTarget];

  try {
    for (const target of targets) {
      renderer.setRenderTarget?.(target);
      flipMaterials();
      renderer.compile(scene, camera);   // toggled transparency variant
      restoreMaterials();
      renderer.compile(scene, camera);   // original transparency variant
    }
  } finally {
    restoreMaterials();
    renderer.setRenderTarget?.(previousTarget);
  }

  const wasBloom = stack.info?.().bloom ?? false;
  stack.setBloom?.(false);
  renderer.render(scene, camera);        // realize the direct (bloom-off) path
  stack.setBloom?.(wasBloom);
  if (wasBloom && typeof stack.render === 'function') stack.render(0); // no visible flash

  return { warmed: true, materials: stageMaterials.length, targets: targets.length, variants: 2 };
}

function defaultIdleScheduler(run) {
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(run, { timeout: 2500 });
    return () => cancelIdleCallback(id);
  }
  const id = setTimeout(run, 0);
  return () => clearTimeout(id);
}

/**
 * Schedule prewarmStack(stack) once, off the first governor frame, during
 * browser idle time. Returns a cancel function. `opts.scheduler` is an
 * injection point for tests.
 */
export function schedulePrewarm(stack, opts = {}) {
  let cancelled = false;
  let ran = false;
  const run = () => {
    if (cancelled || ran) return;
    ran = true;
    prewarmStack(stack);
  };
  const cancelFn = (opts.scheduler ?? defaultIdleScheduler)(run);
  return () => {
    cancelled = true;
    if (typeof cancelFn === 'function') cancelFn();
  };
}
