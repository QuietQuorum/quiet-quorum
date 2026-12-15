import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFilm, filmDue, kickoffLabel } from './script.js';

const op = (key, vote, why) => ({ key, vote, why });
const data = (status) => ({
  council: { deposit: 20000, meetings: [{
    week: '2026-11-30', tickets: ['t1'],
    members: [{ key: 'price', weight: 0.99, roi: 2.8, muted: null }, { key: 'reborn', weight: 0.58, roi: 0.3, muted: null },
      { key: 'slips', weight: 0, roi: -0.89, muted: 'lost 89% of what it staked over 24 tickets' }],
    picks: [
      { matchId: 'a', title: 'Arsenal vs Burnley', kickoff: '2026-12-02T20:30Z', selection: 'Arsenal', price: 1.50, yes: 6.1, no: 0,
        opinions: [op('price', 1, 'Best price.')] },
      { matchId: 'b', title: 'Liverpool vs Luton', kickoff: '2026-12-02T19:30Z', selection: 'Liverpool', price: 1.60, yes: 5, no: 1.5,
        opinions: [op('price', 1, 'Good price.'), op('reborn', -1, 'Not in form.')] }],
    rejected: [{ matchId: 'c', title: 'Everton vs Spurs', selection: 'Everton', price: 1.38, yes: 2.5, no: 0.4, opinions: [op('reborn', 1, 'Form.')] }],
    transcript: [
      { who: 'Chair', text: '2 AIs may vote.' },
      { who: 'Chair', text: 'Next: Arsenal vs Burnley. Arsenal to win at 1.50.' }, { who: 'Value hunter', text: 'Best price.' },
      { who: 'Chair', text: 'Weighted vote 6.1 for, 0 against (1 voices to 0). Carried.' },
      { who: 'Chair', text: 'Next: Liverpool vs Luton. Liverpool to win at 1.60.' }, { who: 'Value hunter', text: 'Good price.' },
      { who: '60/10 REBORN', text: 'Not in form.' }, { who: '60/10 REBORN', text: 'Not in form.' },
      { who: 'Chair', text: 'Weighted vote 5 for, 1.5 against (1 voices to 1). Carried.' },
      { who: 'Chair', text: 'Next: Everton vs Spurs. Everton to win at 1.38.' }, { who: '60/10 REBORN', text: 'Form.' },
      { who: 'Chair', text: 'Weighted vote 2.5 for, 0.4 against (1 voices to 0). Rejected: the price is too short for the chance.' }],
  }] },
  tickets: [{ id: 't1', source: 'council', status, stake: 60, totalOdds: 2.4, potentialReturn: 144, selections: [
    { matchId: 'a', matchTitle: 'Arsenal vs Burnley', selection: 'Arsenal', side: 'home', price: 1.50, result: status === 'pending' ? undefined : '2–1' },
    { matchId: 'b', matchTitle: 'Liverpool vs Luton', selection: 'Liverpool', side: 'home', price: 1.60, result: status === 'pending' ? undefined : '2–1' }] }],
  aiWeek: [{ key: 'price', profit: 30, settled: 3 }, { key: 'slips', profit: -100, settled: 4 }, { key: 'elo', profit: 0, settled: 0 }],
});

test('a first cut right after the meeting, the final cut once every bet has settled, each once', () => {
  const W = '2026-11-30';
  assert.deepEqual(filmDue(data('pending')), { week: W, cut: 'first' });
  const held = data('pending'); held.council.meetings[0].heldAt = '2026-11-30T00:04:00Z';
  assert.equal(filmDue(held, [{ week: W, cut: 'first', heldAt: '2026-11-30T00:04:00Z' }]), null);
  // The meeting was held again after its first cut: a new first cut.
  assert.deepEqual(filmDue(held, [{ week: W, cut: 'first', heldAt: '2026-11-30T00:00:00Z' }]), { week: W, cut: 'first' });
  // A meeting with no bets got its final cut, then was held again and bet: a new first cut.
  assert.deepEqual(filmDue(held, [{ week: W, cut: 'final', heldAt: '2026-11-30T00:00:00Z' }]), { week: W, cut: 'first' });
  assert.deepEqual(filmDue(data('won'), [{ week: W, cut: 'first' }]), { week: W, cut: 'final' });
  assert.deepEqual(filmDue(data('won')), { week: W, cut: 'final' });
  assert.equal(filmDue(data('won'), [{ week: W, cut: 'final' }]), null);
  assert.equal(filmDue(data('won'), [{ week: W }]), null); // older films were final
  // A long shot still open keeps the final cut waiting.
  const d = data('won'); d.council.meetings[0].tickets.push('t2'); d.tickets.push({ ...d.tickets[0], id: 't2', tier: 'bomb', status: 'pending' });
  assert.equal(filmDue(d, [{ week: W, cut: 'first' }]), null);
});

test('the first cut shows the open ticket, the stake vote and the long shot, with no result yet', () => {
  const d = data('pending');
  d.tickets[0].stakeVotes = [{ key: 'price', stake: 70 }, { key: 'reborn', stake: 40 }];
  d.tickets[0].matchDate = '2026-12-02T19:30Z';
  d.council.meetings[0].tickets.push('t2');
  d.tickets.push({ id: 't2', source: 'council', tier: 'bomb', status: 'pending', stake: 10, totalOdds: 8.2, potentialReturn: 82, selections: d.tickets[0].selections.concat(d.tickets[0].selections[0]) });
  const f = buildFilm(d, '2026-11-30');
  const types = f.beats.map(b => b.type);
  assert.equal(f.cut, 'first');
  assert.ok(types.includes('open') && !types.some(t => ['won', 'lost', 'result'].includes(t)));
  assert.ok(f.beats.some(b => /voted on the stake: 60 RON. Boldest, Value hunter at 70/.test(b.text || '')));
  assert.ok(f.beats.some(b => /^Now the long shot. Three picks at 8.20, 10 RON to win 82./.test(b.text || '')));
  assert.ok(types.indexOf('bticket') > types.indexOf('ticket') && types.filter(t => t === 'open').length === 2);
  assert.equal(f.bomb.legs.length, 3);
  assert.equal(f.bomb.title, 'Three picks, one long shot.');
  assert.ok(f.beats.some(b => /first cut/.test(b.text || '')));
  assert.equal(f.summary.headline, 'The week has just begun.');
  assert.equal(f.ticket.kick, 'Wed 2 Dec · 21:30');
});

test('the film follows the meeting: mutes, debates, votes, the ticket, credit and the week in numbers', () => {
  const f = buildFilm(data('won'), '2026-11-30');
  const types = f.beats.map(b => b.type);
  assert.deepEqual(types.filter(t => ['pick', 'vote'].includes(t)), ['pick', 'vote', 'pick', 'vote', 'pick', 'vote']);
  assert.ok(types.includes('mute') && types.includes('won') && types.includes('summary') && types.at(-1) === 'outro');
  const votes = f.beats.filter(b => b.type === 'vote');
  assert.deepEqual(votes.map(v => v.verdict), ['CARRIED', 'CARRIED', 'REJECTED']);
  assert.equal(votes[2].note, 'The price is too short for the chance');
  // A repeated line is said once; objections are marked.
  const second = types.indexOf('pick', types.indexOf('pick') + 1);
  const lines = f.beats.slice(second, types.indexOf('vote', second)).filter(b => b.type === 'line');
  assert.equal(lines.length, 2);
  assert.equal(lines[1].mood, 'against');
  assert.deepEqual(f.credit, ['price']);
  assert.deepEqual(f.blame, ['reborn']);
  assert.equal(f.ticket.profit, 84);
  assert.equal(f.ticket.title, 'Two picks, one ticket.');
  assert.equal(f.summary.wallet, 284);
  assert.deepEqual(f.summary.rows.map(r => r.profit), [30, -100]); // AIs with nothing settled are left out
  assert.equal(f.cast.slips.muted, 'Lost 89% of its stakes');
});

test('a lost ticket ends with blame and an I-told-you-so', () => {
  const d = data('lost');
  d.tickets[0].selections[1].result = '0–1';
  const f = buildFilm(d, '2026-11-30');
  assert.ok(f.beats.some(b => b.type === 'lost'));
  assert.equal(f.ticket.legs[1].won, false);
  assert.ok(f.beats.some(b => b.who === 'reborn' && b.text === 'I did say so.'));
  assert.equal(f.summary.councilWeek, -60);
});

test('kick-off times are shown in Romanian time', () => {
  assert.equal(kickoffLabel('2026-12-02T20:30Z'), 'Wed 2 Dec · 22:30');
});
