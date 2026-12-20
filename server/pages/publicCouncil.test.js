import test from 'node:test';
import assert from 'node:assert/strict';
import { publicCouncil } from './publicCouncil.js';

test('the public council file keeps the lessons but no number from the owner\'s tickets', () => {
  const full = { council: { deposit: 1 }, rationmeal: { basis: 987, taughtAt: 5, tickets: [{ id: 'r' }], coaching: [], school: [],
    lessons: [{ key: 'cashout', teacher: 'reborn', rule: { noCashOut: true }, text: 'Never cash out.', evidence: '654 cash-outs: 321 RON in.' }] } };
  const shown = publicCouncil(full);
  assert.doesNotMatch(JSON.stringify(shown), /987|654|321|evidence|basis/);
  assert.equal(shown.rationmeal.lessons[0].text, 'Never cash out.');
  assert.deepEqual(shown.rationmeal.tickets, [{ id: 'r' }]);
  assert.equal(full.rationmeal.lessons[0].evidence, '654 cash-outs: 321 RON in.');   // the engine's own copy is untouched
  assert.deepEqual(publicCouncil({ council: null }), { council: null });
});
