import test from 'node:test';
import assert from 'node:assert/strict';
import { newsFeed } from './gossip.js';

const NOW = Date.parse('2026-12-11T12:00:00Z'), H = 3600000;
let n = 0;
function ticket(strategy, status, stake, odds, hoursAgo, legs) {
  const at = new Date(NOW - hoursAgo * H).toISOString();
  return { id: 't' + (++n), source: 'ai', strategy, season: 1, status, stake, totalOdds: odds, potentialReturn: stake * odds,
    datePlaced: at, settledAt: status === 'pending' ? undefined : at,
    selections: legs || [{ matchId: 'm' + n, matchTitle: 'A vs B', teams: ['A', 'B'], market: 'h2h', side: 'home', selection: 'A', price: odds }] };
}
const ais = Object.fromEntries(['unhinged', 'skeptic', 'favorites', 'elo', 'reborn'].map(k => [k, { season: 1, deposit: 20000 }]));

test('the news feed reports big wins, losing runs, clashes and the hall of fame, with rivals gossiping', () => {
  const clash = side => [{ matchId: 'derby', matchTitle: 'Inter vs Milan', teams: ['Inter', 'Milan'], market: 'h2h', side, selection: side === 'home' ? 'Inter' : 'Milan', price: 2.1, result: '2–1' }];
  const tickets = [
    ticket('unhinged', 'won', 3, 12.5, 5),                         // a long shot lands
    ...[50, 40, 30, 20].map(h => ticket('elo', 'lost', 6, 2.4, h)), // four losses in a row
    ticket('favorites', 'lost', 40, 1.9, 10),                      // heavy loss
    ticket('reborn', 'won', 4, 2.1, 8, clash('home')), ticket('skeptic', 'lost', 4, 3.4, 8, clash('away')),
    ticket('reborn', 'won', 60, 2.5, 60 * 24),                     // too old for the feed, still in the hall of fame
    ticket('favorites', 'pending', 10, 1.5, 1),
  ];
  const { items, fame } = newsFeed({ ais, tickets }, { now: NOW });
  const kinds = items.map(i => i.kind);
  assert.ok(kinds.includes('win') && kinds.includes('cold') && kinds.includes('loss') && kinds.includes('clash'));
  assert.ok(items.every((x, i) => !i || items[i - 1].at >= x.at), 'newest first');
  const win = items.find(i => i.kind === 'win');
  assert.match(win.headline, /Unhinged lands a single at 12\.50/);
  assert.ok(win.quotes.length === 2 && win.quotes[0].who !== 'unhinged' && win.quotes.every(q => q.text && !q.text.includes('{')));
  assert.match(items.find(i => i.kind === 'clash').headline, /REBORN.* beats The Skeptic on Inter vs Milan/);
  assert.equal(fame.biggest[0].profit, 90, 'the 60 RON win from two months ago leads the hall of fame');
  assert.equal(fame.longest[0].odds, 12.5);
  assert.equal(fame.worst[0].profit, -40);
  assert.deepEqual(newsFeed({ ais, tickets }, { now: NOW }), { items, fame }, 'the same tickets always give the same lines');
});
