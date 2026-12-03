// How much of a result was luck. Three plain checks on settled tickets:
//   withoutBest  profit if the luckiest tickets (biggest wins) had been lost
//   expected     average profit if every ticket won exactly as often as the
//                market's fair chances say (no skill, no luck)
//   asGood       share of replays, using those chances, that did at least as well
import { ticketProfit } from './aiStats.js';

/** Small seeded random generator, so the same tickets always give the same answer. */
function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * tickets: settled tickets; chanceOf(ticket): the market's fair chance that it wins.
 * Returns null when nothing settled.
 */
export function luckCheck(tickets, chanceOf, { best = 3, replays = 2000, seed = 7 } = {}) {
  const settled = tickets.filter(t => t.status === 'won' || t.status === 'lost');
  if (!settled.length) return null;
  const profit = settled.reduce((s, t) => s + ticketProfit(t), 0);
  const wins = settled.filter(t => t.status === 'won').map(t => ({ t, gain: ticketProfit(t) })).sort((a, b) => b.gain - a.gain).slice(0, best);
  // A luckiest ticket counted as lost: its gain goes, and its stake is lost too.
  const withoutBest = profit - wins.reduce((s, w) => s + w.gain + Number(w.t.stake), 0);
  const rows = settled.map(t => ({ p: Math.min(1, Math.max(0, chanceOf(t))), win: Number(t.potentialReturn) - Number(t.stake), loss: Number(t.stake) }));
  const expected = rows.reduce((s, r) => s + r.p * r.win - (1 - r.p) * r.loss, 0);
  const rand = random(seed);
  let asGood = 0;
  for (let i = 0; i < replays; i++) {
    let total = 0;
    for (const r of rows) total += rand() < r.p ? r.win : -r.loss;
    if (total >= profit - 1e-9) asGood++;
  }
  return { tickets: settled.length, best: wins.length, profit, withoutBest, expected, asGood: asGood / replays };
}

/** One sentence for the Analytics page. */
export function luckVerdict(l) {
  if (!l) return '';
  const share = l.asGood < 0.01 ? 'fewer than 1 in 100' : l.asGood > 0.99 ? 'almost every one' : 'about ' + Math.round(l.asGood * 100) + ' in 100';
  if (l.asGood >= 0.05 && l.asGood <= 0.95 && l.profit > 0 && l.withoutBest < 0) {
    return 'The profit depends on its ' + l.best + ' luckiest tickets. With the market\'s own chances, ' + share + ' replays did this well.';
  }
  if (l.asGood < 0.05) return 'Much better than the market\'s chances predict: ' + share + ' replays did this well. Either real skill or a lucky streak.';
  if (l.asGood > 0.95) return 'Much worse than the market\'s chances predict: ' + share + ' replays did this badly or better.';
  return 'Close to what the market\'s chances predict: ' + share + ' replays did at least this well, so luck can explain it.';
}
