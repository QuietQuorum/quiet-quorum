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

test('a film is due once the ticket has settled, and only once', () => {
  assert.equal(filmDue(data('pending')), null);
  assert.equal(filmDue(data('won')), '2026-11-30');
  assert.equal(filmDue(data('won'), ['2026-11-30']), null);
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
