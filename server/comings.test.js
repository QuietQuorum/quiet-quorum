import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comingsAndGoings } from './comings.js';
import { rooms } from './social.js';
import { chatPublic, membersOf } from './chatroom.js';
import { AIS } from '../src/services/aiCatalog.js';

const DAY = 86400000, NOW = Date.parse('2026-12-14T17:05:00Z');
const world = (mood = {}, relations = {}) => ({ ais: Object.fromEntries(Object.keys(AIS).map(k => [k, { season: 1, deposit: 20000 }])), tickets: [], social: { relations, mood, chats: [], live: [], reacts: {}, notes: [], cursor: 0 } });
/** Days until something happens (not everybody in a bad mood leaves on the first evening). */
const until = (s, kind, from = 0) => { for (let d = from; d < from + 15; d++) { const out = comingsAndGoings(s, NOW + d * DAY); if (out.some(o => o.kind === kind)) return { d, out }; } return null; };

test('calm AIs stay, one who cannot stand somebody leaves, is no member meanwhile, and comes back', () => {
  assert.equal(until(world(), 'left'), null);
  const s = world({}, { elo: { slips: -6 }, skeptic: { elo: 4 } }), { d, out } = until(s, 'left'), { room } = out[0];
  assert.deepEqual(out.map(o => o.key), ['elo']);
  assert.ok(!membersOf(s, room).includes('elo')); assert.ok(membersOf(s, 'you-elo').includes('elo'), 'private chat still open');
  const shown = chatPublic(s).rooms.find(r => r.id === room);
  assert.equal(shown.away[0].key, 'elo'); assert.equal(shown.away[0].who, 'slips');
  assert.ok(s.social.live.some(m => m.event && m.who === 'elo' && m.text === 'left the group')); assert.ok(s.social.live.every(m => !/\{|undefined/.test(m.text)));
  const back = until(s, 'back', d + 1); assert.ok(back.d - d <= 4);
  assert.ok(membersOf(s, back.out.find(o => o.kind === 'back').room).includes('elo'));
  assert.equal(new Set(s.social.live.map(m => m.id)).size, s.social.live.length);
});

test('a bad run empties no group: one a day, at least half stay, and better results bring them back early', () => {
  const mood = Object.fromEntries(Object.keys(AIS).map(k => [k, -5])), s = world(mood), size = Object.fromEntries(rooms(s).map(r => [r.id, r.members.length]));
  for (let d = 0; d < 30; d++) {
    assert.ok(comingsAndGoings(s, NOW + d * DAY).filter(o => o.kind === 'left').length <= 1);
    for (const r of rooms(s)) assert.ok(r.members.length >= size[r.id] / 2);
  }
  const t = world({ elo: -5 }), { d } = until(t, 'left'); t.social.mood.elo = 2;
  assert.ok(comingsAndGoings(t, NOW + (d + 1) * DAY).some(o => o.kind === 'back'));
});
