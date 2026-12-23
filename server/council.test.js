import test from 'node:test';
import assert from 'node:assert/strict';
import { councilUpdates, enoughBackers, holdCouncil, jointTicket, weekOf, weights } from './council.js';
import { readOptions } from './ai/strategies.js';
import { AIS } from '../src/services/aiCatalog.js';

const NOW = Date.parse('2026-12-02T12:00:00Z');

test('weeks start on Monday (UTC)', () => {
  assert.equal(weekOf(NOW), '2026-11-30');
  assert.equal(weekOf(Date.parse('2026-11-30T00:00:00Z')), '2026-11-30');
  assert.equal(weekOf(Date.parse('2026-11-29T23:59:00Z')), '2026-11-23');
});

test('voting weights follow the live record, and big families do not outvote small ones', () => {
  const state = { ais: Object.fromEntries(Object.keys(AIS).map(k => [k, { season: 1 }])), tickets: [
    { source: 'ai', strategy: 'skeptic', status: 'won', stake: 10, potentialReturn: 30 },
    { source: 'ai', strategy: 'elo', status: 'lost', stake: 10, potentialReturn: 30 }] };
  const w = weights(state);
  assert.ok(w.skeptic.weight > w.unhinged.weight, 'a winning record counts more');
  assert.ok(w.elo.weight < w.poisson.weight, 'a losing record counts less');
  assert.ok(w.tester.weight > w.reborn.weight, 'one AI of five counts less than an AI alone');
  assert.ok(w.sharpSingles.weight > w.elo.weight, 'long-test evidence counts');
});

test('an AI with a bad record loses its vote', () => {
  const lost = Array.from({ length: 9 }, () => ({ source: 'ai', strategy: 'slips', status: 'lost', stake: 60, potentialReturn: 150 }));
  const state = { ais: Object.fromEntries(Object.keys(AIS).map(k => [k, { season: 1, deposit: 20000 }])), tickets: lost };
  const w = weights(state);
  assert.equal(w.slips.weight, 0);
  assert.match(w.slips.muted, /lost 100% of what it staked over 9 tickets/);
  assert.equal(w.slips.winRate, 0);
  assert.ok(!w.favorites.muted);
  // Fewer settled tickets than the minimum: no mute on the record alone (but an empty wallet still counts).
  const few = weights({ ais: state.ais, tickets: lost.slice(0, 3).map(t => ({ ...t, stake: 10 })) });
  assert.equal(few.slips.muted, null);
});

function match(id, home, away, hours, prices) {
  return { id, home_team: home, away_team: away, homeId: id + 'h', awayId: id + 'a', league: '700', sport_title: 'English Premier League',
    commence_time: new Date(NOW + hours * 3600000).toISOString(), statusName: 'STATUS_SCHEDULED',
    bookmakers: [{ title: 'DraftKings', markets: [{ key: 'h2h', outcomes: [{ name: home, price: prices[0] }, { name: 'Draw', price: prices[1] }, { name: away, price: prices[2] }] }] },
      // A second, sharper-margin book a little higher on the home side, so the price hunters (a third family) can speak.
      { title: 'Bet365', markets: [{ key: 'h2h', outcomes: [{ name: home, price: +(prices[0] * 1.1).toFixed(2) }, { name: 'Draw', price: prices[1] }, { name: away, price: prices[2] }] }] }] };
}

test('the council meets once a week, keeps its ticket hidden from the AIs and stays within its wallet', async () => {
  const state = { ais: Object.fromEntries(Object.keys(AIS).map(k => [k, { season: 1 }])), tickets: [] };
  const models = { homeLeague: new Map(), records: new Map(), elo: { ratings: new Map(), games: new Map(), curve: {} }, leagues: new Map() };
  const matches = [match('a', 'Arsenal', 'Burnley', 30, [1.35, 5, 8]), match('b', 'Liverpool', 'Luton', 50, [1.4, 4.8, 7]),
    match('c', 'Chelsea', 'Fulham', 70, [1.6, 4, 5.5]), match('d', 'Everton', 'Spurs', 20, [2.8, 3.3, 2.5])];
  const placed = await holdCouncil(state, { now: NOW, matches, models, standings: {}, tips: null, readOptions });
  const meeting = state.council.meetings[0];
  assert.equal(meeting.week, '2026-11-30');
  assert.ok(meeting.picks.length >= 2);
  assert.ok(meeting.picks.every(p => p.opinions.filter(o => o.vote > 0).length >= 3));
  assert.ok(meeting.transcript.length > 3 && meeting.transcript[0].who === 'Chair');
  assert.equal(placed.length, 1);
  assert.equal(placed[0].source, 'council');
  assert.ok(placed[0].totalOdds >= 2 && placed[0].totalOdds <= 3.2);
  assert.deepEqual(meeting.tickets, [placed[0].id]);
  // Everything it looked at is kept, best first, with every vote and what became of it.
  assert.ok(meeting.looked.length >= meeting.picks.length);
  assert.deepEqual(meeting.looked.filter(p => p.outcome === 'best').map(p => p.rank), meeting.picks.map(p => p.rank));
  const failed = meeting.looked.find(p => p.outcome === 'failed');
  assert.ok(failed && failed.why.length, 'a pick that did not carry says why');
  assert.ok(meeting.looked.every(p => p.votes.length >= 2 && Array.isArray(p.silent)));
  // Same week: no second meeting.
  assert.deepEqual(await holdCouncil(state, { now: NOW + 3600000, matches, models, standings: {}, tips: null, readOptions }), []);
  assert.equal(state.council.meetings.length, 1);
  // A meeting under older rules is held again (its ticket withdrawn) while none of its matches has started.
  state.council.meetings[0].version = 1;
  const again = await holdCouncil(state, { now: NOW + 3600000, matches, models, standings: {}, tips: null, readOptions });
  assert.equal(state.council.meetings.length, 1);
  assert.equal(state.tickets.filter(t => t.source === 'council').length, again.length);
  assert.ok(!state.tickets.some(t => t.id === placed[0].id));
  // Once a match has started, the old meeting stays.
  state.council.meetings[0].version = 1;
  // The chair reports each finished match once, then the ticket.
  const ticket = state.tickets.find(t => t.source === 'council');
  ticket.selections[0].result = ticket.selections[0].side === 'home' ? '2–0' : '0–2';
  let news = councilUpdates(state, NOW);
  assert.equal(news.length, 1);
  assert.match(news[0].text, /came through/);
  assert.deepEqual(councilUpdates(state, NOW), []);
  for (const leg of ticket.selections) leg.result ||= leg.side === 'home' ? '1–0' : '0–1';
  ticket.status = 'won';
  news = councilUpdates(state, NOW);
  assert.match(news.at(-1).text, /WON/);
  assert.match(news.at(-1).text, /Council wallet: /);
  assert.equal(state.council.meetings[0].updates.length, ticket.selections.length + 1);
  ticket.status = 'pending'; ticket.announced = false;
  const first = Date.parse(ticket.matchDate);
  const kept = state.council.meetings[0];
  assert.deepEqual(await holdCouncil(state, { now: first + 60000, matches, models, standings: {}, tips: null, readOptions }), []);
  assert.equal(state.council.meetings[0], kept, 'a ticket under way keeps its meeting');
  assert.ok(state.tickets.includes(ticket));
});

test('the Groq chair can strike a carried pick, and its discussion joins the minutes', async () => {
  const { config } = await import('./config.js');
  const { GROQ } = await import('./groq.js');
  const saved = { key: config.groqKey, gap: GROQ.gap, fetch: globalThis.fetch };
  config.groqKey = 'test'; GROQ.gap = 0;
  let asked = null;
  globalThis.fetch = async (url, init) => {
    asked = JSON.parse(JSON.parse(init.body).messages[1].content);
    const who = asked.carried[0].votes[0].ai;
    const content = JSON.stringify({ debate: [{ who: 'Chair', text: 'Let us begin.' }, { who, text: 'I stand by it.' }, { who: 'Somebody Else', text: 'ignored' }, { who: 'Chair', text: 'Noted.' }, { who: 'Chair', text: 'Juventus won 9-0 at 4.44.' }],
      strike: [{ n: 1, reason: 'Too short a price.' }, { n: 99, reason: 'no such pick' }], summary: 'A quiet week.' });
    return new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { total_tokens: 900 } }), { status: 200 });
  };
  try {
    const state = { ais: Object.fromEntries(Object.keys(AIS).map(k => [k, { season: 1 }])), tickets: [] };
    const models = { homeLeague: new Map(), records: new Map(), elo: { ratings: new Map(), games: new Map(), curve: {} }, leagues: new Map() };
    const matches = [match('a', 'Arsenal', 'Burnley', 30, [1.35, 5, 8]), match('b', 'Liverpool', 'Luton', 50, [1.4, 4.8, 7]),
      match('c', 'Chelsea', 'Fulham', 70, [1.6, 4, 5.5]), match('d', 'Everton', 'Spurs', 20, [2.8, 3.3, 2.5])];
    const usage = {};
    await holdCouncil(state, { now: NOW, matches, models, standings: {}, tips: null, readOptions, usage });
    const meeting = state.council.meetings[0];
    const first = asked.carried[0].match;
    assert.equal(meeting.chair, 'groq');
    assert.equal(meeting.struck.length, 1);
    assert.equal(meeting.struck[0].title, first);
    assert.ok(!meeting.picks.some(p => p.title === first));
    assert.ok(!state.tickets.some(t => t.selections.some(s => s.matchTitle === first)));
    assert.ok(meeting.transcript.some(l => l.text === 'I stand by it.'));
    assert.ok(!meeting.transcript.some(l => l.who === 'Somebody Else'));
    assert.ok(!meeting.transcript.some(l => /Juventus|9-0|4\.44/.test(l.text)), 'nothing made up in the minutes');
    assert.ok(meeting.transcript.some(l => /^Struck: .*Too short a price\.$/.test(l.text)));
    assert.equal(meeting.chairSummary, 'A quiet week.');
    assert.equal(usage.calls, 1);
  } finally {
    config.groqKey = saved.key; GROQ.gap = saved.gap; globalThis.fetch = saved.fetch;
  }
});

test('the AIs vote on the stake: the weighted middle vote, inside the range, bolder AIs higher', async () => {
  const { stakeVote } = await import('./council.js');
  const legs = [{ fair: 0.6, chance: 0.66, opinions: [{ key: 'favorites', weight: 1, vote: 1 }, { key: 'unhinged', weight: 0.4, vote: 1 }, { key: 'skeptic', weight: 0.6, vote: -1 }, { key: 'elo', weight: 1, vote: 0 }] },
    { fair: 0.7, chance: 0.72, opinions: [{ key: 'elo', weight: 1, vote: 1, p: 0.8 }] }];
  const v = stakeVote(legs, 2.3, [20, 100]);
  const by = Object.fromEntries(v.votes.map(x => [x.key, x.stake]));
  assert.deepEqual(Object.keys(by).sort(), ['elo', 'favorites', 'skeptic', 'unhinged']);
  assert.ok(Object.values(by).every(s => s >= 20 && s <= 100));
  assert.ok(by.unhinged > by.favorites && by.skeptic < by.favorites);
  assert.ok(v.votes.some(x => x.stake === v.stake));
  assert.equal(stakeVote([{ fair: 0.5, chance: 0.5, opinions: [] }], 2, [20, 100]).stake, 60);
});

test('European cups: two careful backers from different families can carry a pick, elsewhere three are needed', () => {
  const cup = { league: '20296' }, league = { league: '700' };
  const v = (...keys) => keys.map(key => ({ key, vote: 1 }));
  const good = { value: 0.05 };
  assert.equal(enoughBackers(cup, v('favorites', 'elo'), 3, good), true);
  assert.equal(enoughBackers(cup, v('favorites', 'elo'), 3, { value: 0.01 }), false, 'needs clear value');
  assert.equal(enoughBackers(cup, v('favorites', 'elo'), 3, { ...good, against: [{ key: 'skeptic' }] }), false, 'no voice against');
  assert.equal(enoughBackers(cup, v('favorites', 'elo'), 3, { ...good, warnings: [{ kind: 'drift' }] }), false, 'no scout warning');
  assert.equal(enoughBackers(cup, v('favorites', 'favSingles'), 3, good), false, 'one family is one voice');
  assert.equal(enoughBackers(cup, v('elo'), 3, good), false);
  assert.equal(enoughBackers(league, v('favorites', 'elo'), 3, good), false);
  assert.equal(enoughBackers(league, v('favorites', 'elo', 'tester'), 3), true);
  // One family, one voice: the two favourite AIs and a model are two families, not three.
  assert.equal(enoughBackers(league, v('favorites', 'favSingles', 'poisson'), 3), false);
  assert.equal(enoughBackers(league, v('favorites', 'favSingles', 'poisson', 'tester'), 3), true);
});

test('the ticket is built for the best chance: two likely legs beat four shaky ones at the same odds', () => {
  const pick = (id, price, chance, score) => ({ match: { id }, price, chance, score });
  // Old builder: the high-scoring short legs make 4 legs near 2.50. New: two legs the council rates well.
  const picks = [pick('a', 1.25, 0.78, 3), pick('b', 1.3, 0.75, 3), pick('c', 1.28, 0.76, 3), pick('d', 1.22, 0.79, 3), pick('e', 1.5, 0.7, 1), pick('f', 1.45, 0.72, 1)];
  const legs = jointTicket(picks);
  assert.deepEqual(legs.map(l => l.match.id).sort(), ['e', 'f']);
});
