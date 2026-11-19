/**
 * three-loader.mjs — Node resolve hook mapping the browser bare specifiers
 * "three" and "three/addons/*" onto the vendored ESM builds in assets/vendor/.
 *
 * DEV-ONLY. This exists so `engine/dev/smoke.mjs` can import the engine modules
 * unmodified (they use the same specifiers as the page import map) with NO
 * node_modules and NO build step. Nothing in the shipped site imports it.
 *
 * Registered by engine/dev/register.mjs:
 *   node --import ./engine/dev/register.mjs engine/dev/smoke.mjs
 */
const VENDOR = new URL('../../assets/vendor/', import.meta.url);

export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'three') {
    return { url: new URL('three.module.min.js', VENDOR).href, shortCircuit: true };
  }
  if (specifier.startsWith('three/addons/')) {
    return { url: new URL('three/addons/' + specifier.slice('three/addons/'.length), VENDOR).href, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
