/**
 * narrative-adapter.js — S5-owned, dependency-free bridge between the manifest
 * role table and the NARRATIVE data used by view.js.
 *
 * view.js owns presentation; NARRATIVE owns the prose. Missing or malformed
 * data is stated explicitly: production never shows "Narrative in progress" and
 * never invents technical content to fill a gap.
 *
 * Browser pages import this through engine/pages/tree-experience.js; tests
 * import it directly here with no three.js dependency.
 */

/**
 * @param {{roles?: Record<string,{name?:string}>}} manifest
 * @param {Record<string,{what?:string, why?:string[], numbers?:unknown[], scenarios?:string[], links?:unknown[], sources?:unknown[]}>} [source]
 * @returns {{entries: Record<string,object>, missing: string[]}}
 */
export function createNarrativeAdapter(manifest = { roles: {} }, source = null) {
  const roles = (manifest && manifest.roles) || {};
  const entries = {};
  const missing = [];
  for (const roleId of Object.keys(roles)) {
    const n = source && source[roleId];
    if (n && typeof n.what === 'string' && n.what.trim() && Array.isArray(n.why) && n.why.length) {
      entries[roleId] = n;
    } else {
      missing.push(roleId);
      const name = (roles[roleId] && roles[roleId].name) || roleId;
      entries[roleId] = {
        what: `${name}: detailed narrative notes are unavailable.`,
        why: ['The data file has no usable notes for this role. The manifest hierarchy and live geometry are still shown; no technical explanation has been invented to fill the gap.'],
        numbers: [],
        scenarios: [],
        links: [],
        sources: [],
      };
    }
  }
  return { entries, missing };
}
