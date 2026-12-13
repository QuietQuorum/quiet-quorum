import { test } from 'node:test';
import assert from 'node:assert/strict';
import { candidates, picksOf, potOf, SYNDICATE, syndicatesPublic, syndicateTick as tick } from './syndicates.js';
import { textOf } from './chatroom.js';
import { openStory, stories } from '../src/services/newsroom.js';
import { chatList, timelines } from '../src/services/chatView.js';

const H = 3600000, NOW = Date.parse('2026-12-14T10:00:00Z'), iso = ms => new Date(ms).toISOString();
/** A pass, and the next one 15 minutes later: founding and betting never happen in the same one. */
function syndicateTick(s, o) { const a = tick(s, o), b = tick(s, { ...o, now: o.now + H / 4 }); return { founded: a.founded || b.founded, placed: [...a.placed, ...b.placed] }; }
let n = 0;
const leg = (match, selection, price, hours = 8, extra = {}) => ({ matchId: match, matchTitle: match + ' home vs ' + match + ' away', teams: [selection, match + ' away'], competition: 'Serie A', matchDate: iso(NOW + hours * H), bookmaker: 'B', market: 'h2h',
  selection, side: 'home', price, marketProbability: 0.95 / price, ...extra });
const open = (strategy, ...selections) => ({ id: 't' + ++n, source: 'ai', strategy, status: 'pending', stake: 5, totalOdds: 2, potentialReturn: 10, datePlaced: iso(NOW - H), matchDate: selections[0].matchDate, season: 1, selections });
const world = (relations, tickets) => ({ ais: Object.fromEntries(['elo', 'poisson', 'favorites', 'favSingles', 'skeptic', 'price'].map(k => [k, { season: 1, deposit: 20000 }])), tickets, social: { relations, mood: {}, chats: [], live: [], reacts: {} } });
const friends = (a, b, v) => ({ [a]: { [b]: v }, [b]: { [a]: v } });
const finish = (t, ...outcomes) => { t.selections.forEach((l, i) => { l.result = outcomes[i] ? '2–0' : '0–1'; }); t.status = outcomes.every(Boolean) ? 'won' : 'lost'; t.settledAt = iso(NOW + 20 * H); };

test('friends start a syndicate, bring one own pick each and play with their own pot', () => {
  const s = world(friends('elo', 'favorites', 3), [open('elo', leg('m1', 'A', 2.4)), open('favorites', leg('m2', 'B', 1.5))]), before = JSON.stringify(s.tickets);
  const out = syndicateTick(s, { now: NOW });
  assert.deepEqual([...out.founded.members].sort(), ['elo', 'favorites']);
  const [t] = out.placed, said = out.founded.log.map(m => Date.parse(m.at));
  assert.deepEqual(said, [...said].sort((a, b) => a - b), 'conversations do not mix');
  assert.deepEqual(t.selections.map(l => [l.by, l.selection]).sort(), [['elo', 'A'], ['favorites', 'B']]);
  assert.equal(t.source, 'syndicate'); assert.equal(t.totalOdds, 3.6); assert.equal(t.stake, 5);
  assert.equal(potOf(s, out.founded), 95);
  assert.equal(JSON.stringify(s.tickets.filter(x => x.source === 'ai')), before, 'their own tickets are untouched');
  assert.equal(syndicateTick(s, { now: NOW + H }).placed.length, 0, 'one open ticket at a time');
});

test('strangers, one-sided friends and friends without open bets do not start one; different families go first', () => {
  const tickets = () => [open('elo', leg('m1', 'A', 2.4)), open('favorites', leg('m2', 'B', 1.5)), open('poisson', leg('m3', 'C', 2.2))];
  assert.equal(syndicateTick(world({}, tickets()), { now: NOW }).founded, null);
  assert.equal(syndicateTick(world({ elo: { favorites: 6 }, favorites: { elo: -1 } }, tickets()), { now: NOW }).founded, null);
  assert.equal(syndicateTick(world(friends('elo', 'skeptic', 5), tickets()), { now: NOW }).founded, null);
  const s = world({ elo: { poisson: 9, favorites: 2 }, poisson: { elo: 9 }, favorites: { elo: 2 } }, tickets());
  assert.deepEqual(candidates(s, NOW).map(c => [...c.members].sort().join()).sort(), ['elo,favorites', 'elo,poisson']);
  assert.ok(candidates(s, NOW)[0].members.includes('favorites'));
});

test('a friend refuses for a real reason, and the next pick is offered', () => {
  const s = world(friends('elo', 'favorites', 3), [open('elo', leg('m1', 'A', 6), leg('m3', 'C', 2)), open('favorites', leg('m2', 'B', 1.5))]);
  s.tickets[0].selections[0].modelProbability = 0.9;   // the one Elo likes most, far too long for Favorites
  const { placed: [t], founded } = syndicateTick(s, { now: NOW });
  assert.ok(founded.log.some(m => m.who === 'favorites' && /too brave/.test(m.text)));
  assert.deepEqual(t.selections.map(l => l.selection).sort(), ['B', 'C']);
  const clash = world(friends('elo', 'favorites', 3), [open('elo', leg('m1', 'A', 2.4)), open('favorites', leg('m1', 'Z', 1.5), leg('m2', 'B', 1.4))]);
  const out = syndicateTick(clash, { now: NOW });
  assert.equal(out.placed.length, 0); assert.ok(out.founded.log.some(m => /other side/.test(m.text)));
  assert.equal(picksOf(s, 'elo', NOW + 7.5 * H).length, 0, 'too late for those');
});

test('winning brings them closer; the one whose pick lost hears about it; four losses end it', () => {
  const s = world(friends('elo', 'favorites', 5), [open('elo', leg('m1', 'A', 2)), open('favorites', leg('m2', 'B', 1.5))]);
  let now = NOW;
  const first = syndicateTick(s, { now }).placed[0], syn = s.social.syndicates.list[0];
  finish(first, true, true); syndicateTick(s, { now: now += 12 * H });
  assert.equal(s.social.relations.elo.favorites, 6.8); assert.equal(potOf(s, syn), 110);
  for (let i = 0; i < 4; i++) {
    now += 12 * H; now = Date.parse(iso(now).slice(0, 10) + 'T10:00:00Z') + 24 * H;
    const at = (now - NOW) / H + 5;
    s.tickets = s.tickets.filter(t => t.source !== 'ai').concat(open('elo', leg('e' + i, 'A', 2, at)), open('favorites', leg('f' + i, 'B', 1.5, at)));
    const [t] = syndicateTick(s, { now }).placed; assert.ok(t, 'bet ' + i);
    finish(t, false, false); t.settledAt = iso(now + 8 * H);
    syndicateTick(s, { now: now + 9 * H });
    syndicateTick(s, { now: now + 9.2 * H });
  }
  assert.equal(syn.status, 'ended'); assert.match(syn.why, /4 lost/);
  assert.equal(Math.round(s.social.relations.favorites.elo * 10) / 10, 5.1, 'told once per result');
  assert.equal(candidates(s, now + 10 * H).length, 0, 'they need a break from each other');

  // What the page shows.
  const pub = { ...s, social: { ...s.social, syndicates: syndicatesPublic(s) } }, shown = pub.social.syndicates[0];
  assert.equal(shown.settled, 5); assert.equal(shown.won, 1);
  const room = chatList(pub.social, s.ais).find(c => c.kind === 'syndicate');
  assert.equal(room.closed, true); assert.equal(timelines(pub.social, now).get(room.id).filter(m => m.bet).length, 5);
  assert.ok(textOf(s.social, shown.log[0].id).text);
  const news = stories(pub, { now: now + DAY }).items.filter(i => i.syndicate);
  assert.deepEqual([...new Set(news.map(i => i.kind))].sort(), ['joint', 'pact', 'split']);
  for (const i of news) { const o = openStory(pub, i); assert.ok(o.qa.length >= 2 && o.paras.length && o.desk && !JSON.stringify(o).includes('undefined')); }
});
const DAY = 24 * H;

test('at most four at once, nobody in two, and nothing new when betting is over', () => {
  const keys = ['elo', 'poisson', 'favorites', 'favSingles', 'skeptic', 'price'], rel = Object.fromEntries(keys.map(a => [a, Object.fromEntries(keys.filter(b => b !== a).map(b => [b, 4]))]));
  const s = world(rel, keys.map((k, i) => open(k, leg('m' + i, 'A' + i, 1.6, 50))));
  assert.equal(syndicateTick(s, { now: NOW, betting: false }).founded, null);
  for (let i = 0; i < 10; i++) syndicateTick(s, { now: NOW + i * H / 4 });
  const all = s.social.syndicates.list, members = all.flatMap(x => x.members);
  assert.equal(all.length, 2, 'two on the first day'); assert.ok(all.every(x => x.members.length === 3));
  assert.equal(new Set(members).size, members.length); assert.ok(all.length <= SYNDICATE.max);
});

/** Days of bets in which the picks of some members win and the others lose, until somebody leaves. */
function carry(s, members, wins, days) {
  let now = NOW;
  for (let i = 0; i < days; i++, now += DAY) {
    const at = (now - NOW) / H + 5;
    s.tickets = s.tickets.filter(t => t.source !== 'ai').concat(members.map((k, j) => open(k, leg('d' + i + k, 'T' + j, 1.5, at))));
    const t = syndicateTick(s, { now }).placed[0];
    if (!t) return now;
    finish(t, ...t.selections.map(l => wins.includes(l.by)));
    syndicateTick(s, { now: now + 9 * H });
    if (s.social.syndicates.list.some(x => x.left)) return now + 9 * H;
  }
  return now;
}

test('whoever keeps winning its own pick for nothing walks out, and a pair ends with it', () => {
  const s = world(friends('elo', 'favorites', 8), []), now = carry(s, ['elo', 'favorites'], ['elo'], 3), syn = s.social.syndicates.list[0];
  assert.equal(syn.status, 'ended'); assert.equal(syn.left[0].key, 'elo'); assert.match(syn.why, /walked out.*(twice|3 times) in a row/);
  assert.ok(syn.log.some(m => m.event && m.who === 'elo'));
  const ats = syn.log.map(m => Date.parse(m.at)); assert.deepEqual(ats, [...ats].sort((a, b) => a - b));
  assert.equal(candidates(s, now + H).length, 0);
  const pub = { ...s, social: { ...s.social, syndicates: syndicatesPublic(s) } }, news = stories(pub, { now: now + DAY }).items.filter(i => i.syndicate);
  assert.deepEqual(news.map(i => i.kind).sort(), ['pact', 'walkout'], 'one story about the end, not two');
  const o = openStory(pub, news.find(i => i.kind === 'walkout')); assert.deepEqual(o.guests, ['elo', 'favorites']); assert.ok(!JSON.stringify(o).includes('undefined'));
});

test('when one of three leaves, the other two carry on with the pot', () => {
  const rel = { elo: { favorites: 5, skeptic: 5 }, favorites: { elo: 5, skeptic: 5 }, skeptic: { elo: 5, favorites: 5 } }, all = ['elo', 'favorites', 'skeptic'];
  const s = world(rel, all.map((k, i) => open(k, leg('q' + i, 'Q' + i, 1.6, 50))));
  tick(s, { now: NOW }); const syn = s.social.syndicates.list[0]; assert.equal(syn.members.length, 3);
  s.social.relations.skeptic.elo = -1;
  tick(s, { now: NOW + H });
  assert.equal(syn.status, 'active'); assert.deepEqual([...syn.members].sort(), ['elo', 'favorites']); assert.equal(syn.left[0].key, 'skeptic'); assert.equal(potOf(s, syn), 100);
  assert.equal(tick(s, { now: NOW + 2 * H }).placed[0].selections.length, 2);
  assert.ok(candidates(s, NOW + 3 * H).every(c => !c.members.includes('skeptic')), 'nobody it just left takes it back at once');
});

test('an AI may leave for a better friend, but not in the first days', () => {
  const s = world({ elo: { favorites: 1, skeptic: 9 }, favorites: { elo: 1 }, skeptic: { elo: 9 } }, [open('elo', leg('a1', 'A', 1.6, 40)), open('favorites', leg('a2', 'B', 1.6, 40))]);
  tick(s, { now: NOW - DAY }); const syn = s.social.syndicates.list[0]; assert.ok(syn);
  s.tickets.push(open('skeptic', leg('a3', 'C', 1.6, 140))); s.tickets = s.tickets.filter(t => t.source === 'ai');
  tick(s, { now: NOW, betting: false }); assert.equal(syn.status, 'active');
  tick(s, { now: NOW + 3 * DAY, betting: false });
  assert.equal(syn.status, 'ended'); assert.match(syn.why, /Elo ratings walked out. Would rather bet with/);
});
