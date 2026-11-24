import test from 'node:test';
import assert from 'node:assert/strict';
import { createNarrativeAdapter } from '../engine/pages/narrative-adapter.js';

const MANIFEST = { roles: { sm: { name: 'Streaming Multiprocessor' }, ghost: { name: 'Ghost Role' }, broken: { name: 'Broken Role' } } };

test('tree narrative adapter preserves real prose without inventing content', () => {
  const source = { sm: { what: 'A many-core engine.', why: ['It hides latency by switching warps.'], links: [['execution.html#scheduler', 'Scheduling']] } };
  const a = createNarrativeAdapter(MANIFEST, source);
  assert.equal(a.entries.sm, source.sm);
  assert.deepEqual(a.missing.sort(), ['broken', 'ghost']);
  for (const role of ['ghost', 'broken']) {
    const entry = a.entries[role];
    assert.match(entry.what, /detailed narrative notes are unavailable/);
    assert.match(entry.why[0], /no usable notes|no invented technical explanation/i);
    assert.doesNotMatch(JSON.stringify(entry), /Narrative in progress/);
    assert.deepEqual(entry.links, []);
  }
});

test('tree narrative adapter survives a missing source and still identifies every gap', () => {
  const a = createNarrativeAdapter(MANIFEST, null);
  assert.equal(a.missing.length, 3);
  assert.equal(a.entries.sm.what, 'Streaming Multiprocessor: detailed narrative notes are unavailable.');
  assert.deepEqual(a.entries.sm.numbers, []);
});
