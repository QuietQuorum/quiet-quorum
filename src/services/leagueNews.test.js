import test from 'node:test';
import assert from 'node:assert/strict';
import { openStory, SECTIONS, stories } from './newsroom.js';
import { sealedOrder } from './awards.js';
import { buildAwardsFilm } from '../../film/awards.js';

test('league events become stories with their own section and article', () => {
  const now = Date.parse('2026-12-22T15:00:00Z');
  const state = { ais: { slips: { season: 3 }, favorites: { season: 2 } }, tickets: [], social: {},
    league: { divisions: { favorites: 2 }, retired: ['slips'], events: [
      { at: '2026-12-22T14:00:00.000Z', kind: 'retired', text: '60 / 10 slips retires for good. A long story.', keys: ['slips'] },
      { at: '2026-12-22T13:00:00.000Z', kind: 'relegated', text: 'Favorites goes down to the second division: why.', keys: ['favorites'] }] } };
  const items = stories(state, { now }).items.filter(SECTIONS.find(s => s[0] === 'league')[2]);
  assert.deepEqual(items.map(i => i.headline), ['60 / 10 slips retires for good', 'Favorites goes down to the second division']);
  const a = openStory(state, items[1]);
  assert.match(a.paras[0], /Favorites is in the second division now/);
  assert.ok(!stories(state, { now }).items.filter(SECTIONS.find(s => s[0] === 'losses')[2]).some(i => i.league), 'not among the losses');
});

test('from version 2 the ceremony does not show the winner before the envelope', () => {
  const a = { id: 'champion', title: 'Golden Wallet', for: 'most money', nominees: [{ keys: ['reborn'], value: '+120 RON' }, { keys: ['skeptic'], value: '+40 RON' }, { keys: ['elo'], value: '+10 RON' }, { keys: ['price'], value: '+5 RON' }] };
  const chart = v => buildAwardsFilm({ version: v, list: [a] }).beats.find(b => b.type === 'chart').tiles;
  assert.equal(chart(undefined)[0][0], 'reborn', 'the test ceremony stays as it was');
  const sealed = chart(2);
  assert.ok(sealed.every(t => t[1] === 'nominated'), 'no numbers before the envelope');
  assert.deepEqual(sealed.map(t => t[0]), sealedOrder(a).map(n => n.keys[0]));
  assert.deepEqual(sealedOrder(a).map(n => n.keys[0]).sort(), ['elo', 'price', 'reborn', 'skeptic']);
});

test('every season gets its own film once, with its own words', async () => {
  const { filmDue } = await import('../../film/script.js');
  const night = { id: 'season-1', season: 1, at: '2027-01-19T12:00:00Z', version: 2, list: [{ id: 'champion', title: 'Golden Wallet', for: 'most money', nominees: [{ keys: ['skeptic'], value: '+50 RON' }] }] };
  assert.deepEqual(filmDue({ seasonAwards: [night] }, [{ week: 'awards' }]), { week: 'season-1', cut: 'final' });
  assert.equal(filmDue({ seasonAwards: [night] }, [{ week: 'awards' }, { week: 'season-1' }]), null);
  const film = buildAwardsFilm(night, {}, { season: 1 });
  assert.equal(film.kicker, 'AWARDS NIGHT · SEASON 1');
  assert.match(film.outroLine, /Season 1 is over. Season 2 begins/);
});
