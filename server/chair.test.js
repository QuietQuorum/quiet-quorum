import test from 'node:test';
import assert from 'node:assert/strict';
import { chairPublic } from './engine.js';

test('the Chair shows the weekly council tickets and wallet, nothing from the daily council or the votes', () => {
  const t = (id, source) => ({ id, source, status: 'pending', selections: [{ matchId: '1', jointModel: { big: 1 } }] });
  const out = chairPublic({ council: { deposit: 20000, meetings: [{ week: '2026-12-07', transcript: ['SECRET'] }] }, tickets: [t('a', 'council'), t('b', 'daily'), t('c', 'ai')] });
  assert.deepEqual(out, { deposit: 200, week: '2026-12-07', tickets: [{ id: 'a', source: 'council', status: 'pending', selections: [{ matchId: '1' }] }] });
  assert.deepEqual(chairPublic({ tickets: [] }), { deposit: 200, week: null, tickets: [] });
});
