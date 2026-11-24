/**
 * deeplink.js — "See it on silicon" links from the 2D chapters into the
 * hardware die explorer (docs/2d-architecture.md §4.4 / §7.1).
 *
 * Pinned API:
 *   SILICON_LINKS — topic key -> hardware manifest node ids
 *   siliconLink(topicKey) -> { href, label } | null
 *
 * Pure data + one lookup; DOM-free, Node-safe, no dependencies.
 */

/** 2D topic key -> manifest node ids on hardware.html (spec §7.1). */
export const SILICON_LINKS = Object.freeze({
  'hostif.cmd':          ['hostif.cmd'],
  'hostif.copy':         ['hostif.copy'],
  'sm.scheduler':        ['sm.2.3.sched.0'],
  'sm.warp-divergence':  ['sm.2.3.part.1.fp32.warp'],
  'sm.barrier':          ['sm.2.3.smem'],
  'hbm.stack':           ['hbm.2'],
  'l2.slice':            ['l2.0'],
  'sm.shared-mem-banks': ['sm.2.3.smem.banks'],
  'sm.fma':              ['sm.2.3.part.1.fp32'],
  'sm.tiles':            ['sm.2.3.smem'],
});

/** The anchor label every silicon chip renders (§7.1). */
export const SILICON_LINK_LABEL = 'See it on silicon →';

/**
 * Build the silicon deep link for a topic key.
 *
 * @param {string} topicKey one of the SILICON_LINKS keys
 * @returns {{ href: string, label: string } | null}
 *   href = 'hardware.html#node=<manifestNodeId>' (first listed node)
 */
export function siliconLink(topicKey) {
  const nodes = SILICON_LINKS[topicKey];
  if (!nodes || nodes.length === 0) return null;
  return { href: 'hardware.html#node=' + nodes[0], label: SILICON_LINK_LABEL };
}
