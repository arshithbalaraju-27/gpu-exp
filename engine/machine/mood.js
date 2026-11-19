/**
 * mood.js — chapter regrades (the Noomo "two moods" device, generalized).
 *
 * Each chapter regrades the world's light to its semantic hue: the regrade
 * IS the chapter transition. applyMood() tweens fog + hemisphere + key
 * light over ~0.5 s (instant in reduced-motion when the page passes
 * duration:0). The stage atmosphere (horizon + haze) retints with the same
 * hue, so the whole frame changes chapter, not just the machine.
 *
 *   software  = violet host light     hardware = green compute light
 *   execution = magenta control light memory  = cyan data light
 *   matmul    = all four converging   boot     = neutral dark
 */

import * as THREE from 'three';
import { PALETTE } from '../palette.js';
import { tweens } from '../tween.js';
import { ATMO_DEFAULT, HAZE_DEFAULT } from './atmosphere.js';

export const MOODS = {
  boot: {
    fog: '#07090d', density: 0.0026,
    hemiSky: '#26364a', hemiGround: '#05070a', hemiIntensity: 0.55,
    key: '#cfe6ff', keyIntensity: 1.15,
    atmo: '#0a111c', haze: '#12202e',
  },
  software: {
    fog: '#0b0817', density: 0.0032,
    hemiSky: '#3a2d66', hemiGround: '#07050e', hemiIntensity: 0.6,
    key: '#b9a8ff', keyIntensity: 0.95,
    atmo: '#100b23', haze: '#22153e',
  },
  hardware: {
    fog: '#0a1009', density: 0.0028,
    hemiSky: '#223313', hemiGround: '#040703', hemiIntensity: 0.6,
    key: '#cfff9e', keyIntensity: 1.05,
    atmo: '#0c1507', haze: '#19290e',
  },
  execution: {
    fog: '#120812', density: 0.0032,
    hemiSky: '#3a1830', hemiGround: '#0a040a', hemiIntensity: 0.55,
    key: '#ffb9d9', keyIntensity: 1.0,
    atmo: '#170814', haze: '#2a0d23',
  },
  memory: {
    fog: '#061014', density: 0.0028,
    hemiSky: '#123644', hemiGround: '#03080b', hemiIntensity: 0.6,
    key: '#a8ecff', keyIntensity: 1.05,
    atmo: '#07131c', haze: '#0d2632',
  },
  matmul: {
    fog: '#0b0a10', density: 0.003,
    hemiSky: '#2a2440', hemiGround: '#060509', hemiIntensity: 0.6,
    key: '#ffffff', keyIntensity: 1.1,
    atmo: '#0e0c1a', haze: '#1d192e',
  },
};

/**
 * Tween the machine's stage to a named mood.
 * @param {object} machine   buildMachine() result (needs .scene and .stage)
 * @param {string} name      key of MOODS ('boot'|'software'|'hardware'|'execution'|'memory'|'matmul')
 * @param {object} [opts]    { duration=0.5 } — pass 0 for an instant regrade (reduced-motion cuts)
 */
export function applyMood(machine, name, opts = {}) {
  const m = MOODS[name] || MOODS.boot;
  const dur = opts.duration ?? 0.5;
  const { scene, stage } = machine;
  const to = (target, props, tag) =>
    tweens.to(target, props, { duration: dur, ease: 'quadInOut', tag });

  // THREE.Color tweens by channel (r/g/b are plain numbers)
  const fc = new THREE.Color(m.fog);
  to(scene.fog.color, { r: fc.r, g: fc.g, b: fc.b }, 'mood.fog');
  to(scene.fog, { density: m.density }, 'mood.fog');

  const hs = new THREE.Color(m.hemiSky);
  to(stage.hemi.color, { r: hs.r, g: hs.g, b: hs.b }, 'mood.hemi');
  const hg = new THREE.Color(m.hemiGround);
  to(stage.hemi.groundColor, { r: hg.r, g: hg.g, b: hg.b }, 'mood.hemi');
  to(stage.hemi, { intensity: m.hemiIntensity }, 'mood.hemi');

  const kc = new THREE.Color(m.key);
  to(stage.key.color, { r: kc.r, g: kc.g, b: kc.b }, 'mood.key');
  to(stage.key, { intensity: m.keyIntensity }, 'mood.key');

  // the atmosphere wash takes the chapter hue too (the "regrade is the
  // transition" device): horizon glow + ground haze, never bright enough to
  // bloom — see atmosphere.js
  const atmo = stage.atmo;
  if (atmo && atmo.dome) {
    const ac = new THREE.Color(m.atmo || ATMO_DEFAULT);
    to(atmo.dome.material.color, { r: ac.r, g: ac.g, b: ac.b }, 'mood.atmo');
    if (atmo.haze) {
      const hz = new THREE.Color(m.haze || HAZE_DEFAULT);
      to(atmo.haze.material.color, { r: hz.r, g: hz.g, b: hz.b }, 'mood.atmo');
    }
  }

  // dur 0 applies immediately via the tween clock's next tick; also snap now
  if (dur <= 0) {
    scene.fog.color.copy(fc); scene.fog.density = m.density;
    stage.hemi.color.copy(hs); stage.hemi.groundColor.copy(hg); stage.hemi.intensity = m.hemiIntensity;
    stage.key.color.copy(kc); stage.key.intensity = m.keyIntensity;
    if (atmo && atmo.dome) {
      atmo.dome.material.color.set(m.atmo || ATMO_DEFAULT);
      if (atmo.haze) atmo.haze.material.color.set(m.haze || HAZE_DEFAULT);
    }
  }
}

export { PALETTE };
