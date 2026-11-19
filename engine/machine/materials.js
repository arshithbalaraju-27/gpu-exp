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
  M.structure = new THREE.MeshStandardMaterial({ color: 0x151b24, roughness: 0.82, metalness: 0.6 });
  M.structureDark = new THREE.MeshStandardMaterial({ color: 0x0e131b, roughness: 0.9, metalness: 0.4 });
  M.silicon = new THREE.MeshStandardMaterial({ color: 0x1a2130, roughness: 0.55, metalness: 0.5 });
  M.tray = new THREE.MeshStandardMaterial({ color: 0x0c111a, roughness: 0.7, metalness: 0.65 });
  M.pcb = new THREE.MeshStandardMaterial({ color: 0x131a26, roughness: 0.85, metalness: 0.2 });

  // ---- glass: memory / caches ------------------------------------------------
  // depthWrite false + renderOrder so additive packets inside a cache stay visible.
  function glass(colorHex, opacity = 0.34, glow = 0.3) {
    const m = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(colorHex).multiplyScalar(0.5),
      transparent: true,
      opacity,
      roughness: 0.18,
      metalness: 0.0,
      emissive: new THREE.Color(colorHex),
      emissiveIntensity: glow * 0.4,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    m.renderOrder = 2;
    m.userData.baseEmissive = m.emissiveIntensity;
    track.push(m);
    return m;
  }
  M.glass = glass(SEM.data, 0.34, 0.5);            // caches, L2, HBM, bridge
  M.glassHost = glass(SEM.host, 0.34, 0.5);         // system DRAM
  M.glassControl = glass(SEM.control, 0.30, 0.55);  // instruction cache (control-tagged)

  // ---- emissive: compute / control / special / host -----------------------------
  M.compute = emissive(dim(SEM.compute, 0.35), SEM.compute, 0.42);       // SM blocks
  M.computeCore = emissive(dim(SEM.compute, 0.55), SEM.compute, 0.85);  // FP32 lanes
  M.computeAlt = emissive(dim(SEM.compute, 0.15), SEM.compute, 0.55);   // INT32 lanes (dimmer twin)
  M.raster = emissive(dim(SEM.compute, 0.25), SEM.compute, 0.18);       // raster engines: present, idle
  M.control = emissive(dim(SEM.control, 0.45), SEM.control, 0.6);        // schedulers, dispatch
  M.special = emissive(dim(SEM.special, 0.45), SEM.special, 0.6);        // tensor, SFU
  M.data = emissive(dim(SEM.data, 0.4), SEM.data, 0.6);                  // LD/ST units, crossbar ports
  M.host = emissive(dim(SEM.host, 0.5), SEM.host, 0.5);                 // CPU chip
  M.stall = emissive(dim(SEM.stall, 0.4), SEM.stall, 0.5);               // stall indicators
  M.bridgeCore = new THREE.MeshBasicMaterial({ color: new THREE.Color(SEM.data), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });

  // ---- highlight shells (hover outline glow) ---------------------------------------
  function shell(colorHex) {
    const m = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colorHex),
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      depthWrite: false,
      toneMapped: false,
    });
    return m;
  }
  M.shellCompute = shell(SEM.compute);
  M.shellData = shell(SEM.data);
  M.shellControl = shell(SEM.control);
  M.shellSpecial = shell(SEM.special);
  M.shellHost = shell(SEM.host);

  /** Global emissive scaling — quality tiers and moods dim/boost the whole machine. */
  M.setEmissiveScale = function setEmissiveScale(v) {
    for (const m of track) m.emissiveIntensity = (m.userData.baseEmissive ?? 0.5) * v;
  };

  /** Glass opacity scaling (x-ray mode will use per-mesh material clones, not this). */
  M.setGlassOpacity = function setGlassOpacity(o) {
    for (const m of [M.glass, M.glassHost, M.glassControl]) m.opacity = Math.max(0.05, Math.min(1, o));
  };

  return M;
}
