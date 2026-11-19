/**
 * atmosphere.js — the cinematic stage behind the machine.
 *
 * The machine must never look like parts floating in a void: a very dark
 * horizon gradient (a huge inverted sphere, vertex-coloured once at build
 * time) plus a soft ground haze pool under the die give depth without a
 * single extra light, texture fetch from the network, or per-frame work.
 *
 * Both layers are ADDITIVE and dim on purpose:
 *   - the base background (#07090d) is crushed to near-black by ACES, so a
 *     plain opaque backdrop reads as flat black; a low additive wash survives
 *     tone mapping identically across every quality tier (bloom on or off),
 *   - they stay far below any bloom threshold, so the sky can never clip or
 *     turn white, and they never touch a component's semantic colour.
 *
 * Mood regrades simply retint the two layer colours (see mood.js) — the
 * gradient geometry and the haze texture are built ONCE.
 */

import * as THREE from 'three';

/** Boot-mood tints (mood.js tweens these when the chapter changes). */
export const ATMO_DEFAULT = '#0a111c';
export const HAZE_DEFAULT = '#12202e';

/** Soft radial falloff sprite used as the ground haze (canvas, offline). */
function hazeTexture() {
  if (typeof document === 'undefined') return null;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const c = cv.getContext('2d');
  const grad = c.createRadialGradient(128, 128, 0, 128, 128, 128);
  grad.addColorStop(0, 'rgba(255,255,255,0.85)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.32)');
  grad.addColorStop(0.7, 'rgba(255,255,255,0.08)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = grad;
  c.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Add the atmosphere layers to the scene (stage, not the machine root).
 * @param {THREE.Scene} scene
 * @param {number} floorY  stage floor height (from layout.js)
 * @returns {{ dome: THREE.Mesh, haze: THREE.Mesh|null }}
 */
export function buildAtmosphere(scene, floorY) {
  // ---- horizon dome: one inverted sphere, brightness baked into colours ------
  const geo = new THREE.SphereGeometry(480, 40, 24);
  const pos = geo.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const dy = pos.getY(i) / 480;              // -1 nadir … +1 zenith
    // A soft band around the horizon, black at the poles. Quadratic falloff
    // keeps the gradient smooth — no horizon line, no banding-prone steps.
    const b = Math.pow(Math.max(0, 1 - Math.abs(dy) / 0.85), 2);
    colors[i * 3] = b;
    colors[i * 3 + 1] = b;
    colors[i * 3 + 2] = b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const domeMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(ATMO_DEFAULT),
    vertexColors: true,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    fog: false,
    toneMapped: true,
  });
  const dome = new THREE.Mesh(geo, domeMat);
  dome.name = 'stage.atmosphere';
  dome.renderOrder = -1000;      // first of the transparent passes, behind glass
  dome.frustumCulled = false;
  scene.add(dome);

  // ---- ground haze: a soft additive pool that anchors the die to the stage ---
  let haze = null;
  const tex = hazeTexture();
  if (tex) {
    const hazeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(HAZE_DEFAULT),
      map: tex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
      toneMapped: true,
    });
    haze = new THREE.Mesh(new THREE.PlaneGeometry(380, 380), hazeMat);
    haze.name = 'stage.haze';
    haze.rotation.x = -Math.PI / 2;
    haze.position.y = floorY + 0.05;
    haze.renderOrder = -900;     // after the dome, before the machine's glass
    haze.matrixAutoUpdate = false;
    haze.updateMatrix();
    scene.add(haze);
  }

  return { dome, haze };
}
