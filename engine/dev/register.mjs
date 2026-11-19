/**
 * register.mjs — installs engine/dev/three-loader.mjs for the current Node run.
 *
 * DEV-ONLY. Usage (from the repo root):
 *   node --import ./engine/dev/register.mjs engine/dev/smoke.mjs
 */
import { register } from 'node:module';

register('./three-loader.mjs', import.meta.url);
