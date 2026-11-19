/**
 * materials.js — the material language of the Machine.
 *
 * Materials MEAN something (spec, Materials-mean-something):
 *   glass         = memory / caches   — transparent cyan, data visibly passes INTO them
 *   matte metal   = structure          — boards, trays, baseboards, silicon
 *   emissive      = active compute    — SMs, lanes (green), control (magenta), special (amber)
 *   host violet   = CPU-side silicon
 *
 * Every material is created ONCE here and shared; per-component hover glow
 * works through the highlight shells in labels.js, not by cloning materials.
 * setEmissiveScale() lets the quality ladder dim the whole machine's glow.
 */

import * as THREE from 'three';
import { SEM, dim } from '../palette.js';

/**
 * Procedural die-floor texture (built ONCE at machine construction).
 * A wafer isn't a black void: un-etched regions read as dark banks with a
 * scribe/seal ring. Very low contrast — it must never compete with the
 * semantic components sitting on top of it.
 * Returns null in non-browser environments (Node smoke tests).
 */
function dieFloorTexture() {
  if (typeof document === 'undefined') return null;
  const W = 1024, H = 832;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  c.fillStyle = '#333d4d';
  c.fillRect(0, 0, W, H);

  // deterministic PRNG — same wafer every load, no randomness at runtime
  let seed = 0x51f00d3;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };

  // bank pattern: faint packed rectangles (SRAM strips) — very low contrast
  let x = 0;
  while (x < W) {
    const colW = 26 + Math.floor(rnd() * 54);
    let y = 0;
    while (y < H) {
      const h = 16 + Math.floor(rnd() * 70);
      const v = Math.floor(44 + rnd() * 12);
      c.fillStyle = `rgb(${v},${v + 9},${v + 19})`;
      c.fillRect(x + 1, y + 1, colW - 2, h - 2);
      y += h;
    }
    x += colW;
  }

  // seal ring — the raised metal border every die shot has
  c.strokeStyle = 'rgba(150,178,212,0.5)';
  c.lineWidth = 4;
  c.strokeRect(8, 8, W - 16, H - 16);
  c.strokeStyle = 'rgba(96,122,154,0.28)';
  c.lineWidth = 1.5;
  c.strokeRect(20, 20, W - 40, H - 40);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createMaterials() {
  const M = {};

  const track = []; // materials with an emissive component the quality ladder may scale
  function emissive(base, glow, intensity) {
    const m = new THREE.MeshStandardMaterial({
      color: base,
      emissive: new THREE.Color(glow),
      emissiveIntensity: intensity,
      roughness: 0.45,
      metalness: 0.25,
    });
    m.userData.baseEmissive = intensity;
    track.push(m);
    return m;
  }

  // ---- structure: matte dark metal ----------------------------------------
  // metalness is kept low: there is no environment map, and metals without one
  // render black — the die would vanish into the background instead of reading
  // as a physical object.
  M.structure = new THREE.MeshStandardMaterial({ color: 0x1b2330, roughness: 0.72, metalness: 0.28 });
  M.structureDark = new THREE.MeshStandardMaterial({ color: 0x232c3a, roughness: 0.78, metalness: 0.22 });
  const floorMap = dieFloorTexture();
  M.silicon = new THREE.MeshStandardMaterial({
    color: floorMap ? 0xffffff : 0x243040,
    map: floorMap || null,
    roughness: 0.62,
    metalness: 0.26,
  });
  M.tray = new THREE.MeshStandardMaterial({ color: 0x4d5c72, roughness: 0.5, metalness: 0.3 });
  M.pcb = new THREE.MeshStandardMaterial({ color: 0x16202e, roughness: 0.85, metalness: 0.15 });

  // ---- glass: memory / caches ------------------------------------------------
  // depthWrite false + renderOrder so additive packets inside a cache stay visible.
  // FrontSide only: a glass tile's back/bottom face is coplanar with the silicon
  // it sits on, and DoubleSide made it z-fight into scanline artefacts.
  function glass(colorHex, opacity = 0.34, glow = 0.3) {
    const m = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(colorHex).multiplyScalar(0.5),
      transparent: true,
      opacity,
      roughness: 0.18,
      metalness: 0.0,
      emissive: new THREE.Color(colorHex),
      emissiveIntensity: glow * 0.4,
      side: THREE.FrontSide,
      depthWrite: false,
    });
    m.renderOrder = 2;
    m.userData.baseEmissive = m.emissiveIntensity;
    track.push(m);
    return m;
  }
  M.glass = glass(SEM.data, 0.34, 0.5);            // caches, L2, HBM
  M.glassHost = glass(SEM.host, 0.34, 0.5);         // system DRAM
  M.glassControl = glass(SEM.control, 0.30, 0.55);  // instruction cache (control-tagged)
  // Link ribbons (PCIe tube, crossbar/NoC) are seen edge-on and read as long
  // luminous bands: same cyan family as every other data path, but with less
  // self-emission so a grazing view stays glass, not a light strip.
  M.ribbon = glass(SEM.data, 0.30, 0.30);

  // ---- emissive: compute / control / special / host -----------------------------
  M.compute = emissive(dim(SEM.compute, 0.35), SEM.compute, 0.42);       // SM blocks
  M.computeCore = emissive(dim(SEM.compute, 0.55), SEM.compute, 0.85);  // FP32 lanes
  M.computeAlt = emissive(dim(SEM.compute, 0.15), SEM.compute, 0.55);   // INT32 lanes (dimmer twin)
  M.raster = emissive(dim(SEM.compute, 0.25), SEM.compute, 0.5);        // raster engines: present, idle
  M.control = emissive(dim(SEM.control, 0.45), SEM.control, 0.6);        // schedulers, dispatch
  M.special = emissive(dim(SEM.special, 0.45), SEM.special, 0.6);        // tensor, SFU
  M.data = emissive(dim(SEM.data, 0.4), SEM.data, 0.4);                  // LD/ST units, crossbar ports
  M.host = emissive(dim(SEM.host, 0.5), SEM.host, 0.5);                 // CPU chip
  M.stall = emissive(dim(SEM.stall, 0.4), SEM.stall, 0.5);               // stall indicators
  // The bridge's signal core is additive *light* inside a glass tube. Keep it
  // a whisper: at ~0.35 opacity the tube reads as a cyan conduit with a pulse
  // inside it, instead of a blown-out white-hot wire (bloom does the rest).
  M.bridgeCore = new THREE.MeshBasicMaterial({ color: new THREE.Color(SEM.data), transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: true });

  // ---- highlight shells moved to labels.js (semantic edge-glow, never white) ----

  /** Global emissive scaling — quality tiers and moods dim/boost the whole machine. */
  M.setEmissiveScale = function setEmissiveScale(v) {
    for (const m of track) m.emissiveIntensity = (m.userData.baseEmissive ?? 0.5) * v;
  };

  /** Glass opacity scaling (x-ray mode will use per-mesh material clones, not this). */
  M.setGlassOpacity = function setGlassOpacity(o) {
    for (const m of [M.glass, M.glassHost, M.glassControl, M.ribbon]) m.opacity = Math.max(0.05, Math.min(1, o));
  };

  return M;
}
