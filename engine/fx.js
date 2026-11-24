/**
 * fx.js — RenderStack: one renderer, one canvas, switchable postprocessing.
 *
 * Wraps THREE.WebGLRenderer + (optionally) an EffectComposer with
 * UnrealBloom + FXAA. The renderer is created ONCE and never rebuilt;
 * quality.js toggles the stack live (bloom on/off, FXAA on/off, render
 * resolution) by flipping pass `.enabled` flags and calling setSize —
 * never by reconstructing renderer or composer.
 *
 * Stack layout when bloom is enabled:
 *   RenderPass -> UnrealBloomPass -> FXAA ShaderPass -> OutputPass
 * Without composer (lowest tiers): plain renderer.render().
 *
 * Public API (see docs/engine-api.md):
 *   createStack({ canvas?, scene, camera, bloom?, fxaa?, maxPixelRatio? })
 *   stack.render(dt) / stack.setSize(w,h[,renderScale]) / stack.setBloom(on) / stack.setFXAA(on)
 *   stack.setPixelRatio(dpr) / stack.renderer / stack.composer / stack.info()
 */

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { reconcileBasePixelRatio, resolveStackSizing } from './perf-bootstrap.js';

/**
 * @param {object} opts
 *   canvas          HTMLCanvasElement (created and returned if omitted)
 *   scene           THREE.Scene to render (required for composer; may be set later via stack.setScene())
 *   camera          THREE.PerspectiveCamera (may be set later via stack.setCamera())
 *   bloom           boolean — create the composer chain with UnrealBloom (default true)
 *   fxaa            boolean — include an FXAA pass (default true when bloom)
 *   maxPixelRatio   hard cap, default min(devicePixelRatio, 2) — spec: never above 2
 *   antialias       passed to WebGLRenderer (default true; MSAA for the no-composer path)
 *   logarithmicDepthBuffer  passed to WebGLRenderer (default false). Enable for scenes
 *                   spanning many orders of magnitude in scale (the tree experience:
 *                   root package → SM interiors → single lane cells).
 */
export function createStack(opts = {}) {
  const canvas = opts.canvas || document.createElement('canvas');
  const maxPixelRatio = Math.min(opts.maxPixelRatio ?? 2, 2);
  const initialDpr = Math.min(opts.maxPixelRatio ?? (typeof devicePixelRatio !== 'undefined' ? devicePixelRatio : 1), 2);
  let basePixelRatio = initialDpr;
  let lastAppliedPixelRatio = initialDpr;
  let lastWidth = 1, lastHeight = 1, lastRenderScale = 1;

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: opts.antialias !== false,
    alpha: false,
    powerPreference: 'high-performance',
    stencil: false,
    logarithmicDepthBuffer: opts.logarithmicDepthBuffer === true,
  });
  renderer.setPixelRatio(initialDpr);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  // The composer issues several internal render calls per frame (scene pass,
  // bloom mip chain, FXAA, output quad). With autoReset the counter is wiped
  // between them, so info().drawCalls reported only the LAST pass (the final
  // fullscreen quad = 1). Count the whole frame instead: reset manually at
  // the top of each stack.render().
  renderer.info.autoReset = false;

  let scene = opts.scene || null;
  let camera = opts.camera || null;

  // Composer chain (built once; toggled via .enabled — never rebuilt)
  let composer = null, renderPass = null, bloomPass = null, fxaaPass = null, outputPass = null;
  let bloomWanted = opts.bloom !== false;
  let fxaaWanted = opts.fxaa !== false;

  if (bloomWanted || fxaaWanted) {
    // Give the composer's internal RT MSAA samples for WebGL2 so the
    // postprocessed path still antialiases geometry edges.
    const size = renderer.getSize(new THREE.Vector2());
    const initialPostRatio = Math.min(initialDpr, 1);
    const rt = new THREE.WebGLRenderTarget(size.x * initialPostRatio, size.y * initialPostRatio, {
      type: THREE.HalfFloatType,
      samples: renderer.capabilities.isWebGL2 ? 4 : 0,
    });
    composer = new EffectComposer(renderer, rt);
    // A custom RT initializes composer._width to DEVICE dimensions. Reset to
    // CSS dimensions + an explicit internal ratio before adding passes.
    composer.setPixelRatio(initialPostRatio);
    composer.setSize(size.x, size.y);
    renderPass = new RenderPass(scene || new THREE.Scene(), camera || new THREE.PerspectiveCamera());
    composer.addPass(renderPass);
    if (bloomWanted) {
      bloomPass = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.55 /*strength*/, 0.55 /*radius*/, 0.72 /*threshold*/);
      composer.addPass(bloomPass);
    }
    if (fxaaWanted) {
      fxaaPass = new ShaderPass(FXAAShader);
      composer.addPass(fxaaPass);
    }
    outputPass = new OutputPass();
    composer.addPass(outputPass);
  }

  const stack = {
    canvas,
    renderer,
    get composer() { return composer; },
    get bloomPass() { return bloomPass; },
    get scene() { return scene; },
    get camera() { return camera; },

    setScene(s) { scene = s; if (renderPass) renderPass.scene = s; },
    setCamera(c) { camera = c; if (renderPass) renderPass.camera = c; },

    /**
     * Render one frame. Uses the composer only while bloom is enabled
     * AND the scene has emissive content worth blooming; otherwise the
     * plain (MSAA) renderer path is cheaper.
     * @param {number} [dt] frame delta seconds (reserved; unused today)
     */
    render(_dt) {
      if (!scene || !camera) return;
      // One manual reset per frame -> info() aggregates every internal pass
      // (scene + bloom chain + fxaa + output) instead of just the last quad.
      renderer.info.reset();
      if (composer && bloomPass && bloomPass.enabled) composer.render();
      else renderer.render(scene, camera);
    },

    /**
     * Resize (CSS pixels). Renderer output may use up to 2× DPR, while the
     * composer is capped at 1× internal pixels on high-DPR displays. A direct
     * renderer.setPixelRatio() between resizes is treated as a live base-DPR
     * override instead of being silently reset to the construction-time DPR.
     */
    setSize(w, h, renderScale = 1) {
      basePixelRatio = reconcileBasePixelRatio({
        basePixelRatio,
        lastAppliedPixelRatio,
        observedPixelRatio: renderer.getPixelRatio(),
        maxPixelRatio,
      });
      const size = resolveStackSizing({
        width: w, height: h, basePixelRatio, renderScale, maxPixelRatio,
      });
      lastAppliedPixelRatio = size.pixelRatio;
      lastWidth = w; lastHeight = h; lastRenderScale = renderScale;
      renderer.setPixelRatio(size.pixelRatio);
      renderer.setSize(w, h, false);
      if (composer) {
        // EffectComposer applies its own ratio in setSize: pass CSS pixels.
        composer.setPixelRatio(size.postPixelRatio);
        composer.setSize(size.composerWidth, size.composerHeight);
      }
      if (fxaaPass) {
        // FXAA runs in the composer's internal target, not the output canvas.
        fxaaPass.material.uniforms.resolution.value.set(1 / size.postWidth, 1 / size.postHeight);
      }
    },

    /** Explicit live base-DPR API (respects the construction hard cap). */
    setPixelRatio(dpr) {
      basePixelRatio = Math.max(0.1, Math.min(Number(dpr) || 1, maxPixelRatio));
      this.setSize(lastWidth, lastHeight, lastRenderScale);
    },

    /** Live-toggle bloom without rebuilding anything. */
    setBloom(on) {
      bloomWanted = !!on;
      if (bloomPass) bloomPass.enabled = bloomWanted;
    },

    /** Live-toggle FXAA. */
    setFXAA(on) {
      fxaaWanted = !!on;
      if (fxaaPass) fxaaPass.enabled = fxaaWanted;
    },

    /** Bloom strength 0..~1.5 (quality tiers soften it on weak GPUs). */
    setBloomStrength(v) { if (bloomPass) bloomPass.strength = v; },

    /** Introspection for HUDs/tests. */
    info() {
      const size = renderer.getSize(new THREE.Vector2());
      return {
        drawCalls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        programs: renderer.info.programs ? renderer.info.programs.length : -1,
        width: size.x, height: size.y,
        pixelRatio: renderer.getPixelRatio(),
        postPixelRatio: composer ? composer._pixelRatio : renderer.getPixelRatio(),
        postWidth: composer ? composer.renderTarget1.width : Math.round(size.x * renderer.getPixelRatio()),
        postHeight: composer ? composer.renderTarget1.height : Math.round(size.y * renderer.getPixelRatio()),
        bloom: !!(bloomPass && bloomPass.enabled),
        fxaa: !!(fxaaPass && fxaaPass.enabled),
      };
    },

    dispose() {
      renderer.dispose();
      if (composer) composer.dispose?.();
    },
  };

  return stack;
}

export default createStack;
