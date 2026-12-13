import { test } from 'node:test';
import assert from 'node:assert/strict';
import { callFilmMaker } from './filmCall.js';

const NOW = Date.parse('2026-12-13T20:00:00Z'), W = '2026-12-07', heldAt = W + 'T12:05:24Z';
const data = status => ({ council: { meetings: [{ week: W, heldAt, tickets: ['t'] }] }, tickets: [{ id: 't', status }] });
const first = { films: [{ week: W, cut: 'first', heldAt }] };
function github({ films = first, runs = [], filmsStatus = 200 } = {}) {
  const asked = [];
  const reply = (body, status = 200) => ({ ok: status < 300, status, json: async () => body });
  const get = async (url, o) => url.includes('films.json') ? reply(films, filmsStatus) : url.includes('/runs') ? reply({ workflow_runs: runs }) : (asked.push([o.method, url]), reply(null, 204));
  return { asked, options: { repo: 'o/r', token: 'x', now: NOW, get } };
}

test('the film maker is called when the bets settle, and only then', async () => {
  let g = github();
  assert.equal(await callFilmMaker(data('pending'), g.options), null); assert.equal(g.asked.length, 0);
  assert.deepEqual(await callFilmMaker(data('won'), g.options), { week: W, cut: 'final' });
  assert.deepEqual(g.asked, [['POST', 'https://api.github.com/repos/o/r/actions/workflows/council-film.yml/dispatches']]);
  g = github({ films: { films: [{ week: W, cut: 'final', heldAt }] } });
  assert.equal(await callFilmMaker(data('won'), g.options), null, 'already made');
});

test('it is not called while it works, nor again within two hours, and trouble never breaks a pass', async () => {
  const run = (status, event, hours) => ({ status, event, created_at: new Date(NOW - hours * 3600000).toISOString() });
  for (const runs of [[run('in_progress', 'schedule', 0.1)], [run('completed', 'workflow_dispatch', 1)]]) {
    const g = github({ runs }); assert.equal(await callFilmMaker(data('won'), g.options), null); assert.equal(g.asked.length, 0);
  }
  assert.ok(await callFilmMaker(data('won'), github({ runs: [run('completed', 'workflow_dispatch', 3), run('completed', 'schedule', 1)] }).options));
  assert.equal(await callFilmMaker(data('won'), github({ filmsStatus: 500 }).options), null);
  assert.equal(await callFilmMaker(data('won'), { repo: 'o/r', token: 'x', get: async () => { throw new Error('offline'); } }), null);
  assert.equal(await callFilmMaker(data('won'), {}), null, 'no token outside GitHub');
});
