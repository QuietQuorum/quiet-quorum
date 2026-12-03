import test from 'node:test';
import assert from 'node:assert/strict';
import { AI_GROUPS, AIS } from './aiCatalog.js';
import { AI } from '../../server/ai/strategies.js';

test('every AI is in exactly one group, and every AI that plays is in the catalog', () => {
  assert.deepEqual(AI_GROUPS.flatMap(g => g.ais).sort(), Object.keys(AIS).sort());
  assert.deepEqual(Object.keys(AI).sort(), Object.keys(AIS).sort());
  assert.equal(new Set(Object.values(AIS).map(a => a.short)).size, Object.keys(AIS).length, 'short names are unique');
});
