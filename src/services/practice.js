import { jointProbability } from './jointMarket.js';
import { EXTRA_MARKETS, settleExtra } from './legRules.js';

export function availableFunds(account) {
  return account.tickets.filter(t => t.autoRun).reduce((sum,t) =>
    sum - Math.round(t.stake * 100) + (t.status === 'won' ? Math.round(t.potentialReturn * 100) : t.status === 'void' ? Math.round(t.stake * 100) : 0), account.deposit);
}

export function grade(ticket, results) {
  const legs = ticket.selections.map(leg => {
    const r = results[leg.matchId];
    if (!r) return 'pending';
    if (r.void) return 'void';
    if (EXTRA_MARKETS.has(leg.market)) {
      return settleExtra(leg, { home: r.homeScore, away: r.awayScore, htHome: r.htHome, htAway: r.htAway, firstGoal: r.firstGoal }) || 'pending';
    }
    if (leg.market === 'handicap') {
      const difference = leg.side === 'home' ? r.homeScore - r.awayScore : r.awayScore - r.homeScore;
      return difference + leg.line > 0 ? 'won' : 'lost';
    }
    if (leg.market === 'total') {
      const goals = r.homeScore + r.awayScore;
      return (leg.side === 'over' ? goals > leg.line : goals < leg.line) ? 'won' : 'lost';
    }
    if (![r.homeTeam, r.awayTeam, 'Draw'].includes(leg.selection)) return 'pending';
    return leg.selection === r.winningSelection ? 'won' : 'lost';
  });
  if (legs.includes('lost')) return 'lost';
  if (legs.includes('pending')) return 'pending';
  // Like a bookmaker: a cancelled match counts at odds 1; only a ticket where every match was cancelled is refunded.
  return legs.every(leg => leg === 'void') ? 'void' : 'won';
}

/** Odds a won ticket really pays: each cancelled match counts at 1 (a Bet Builder on it drops out as a whole). */
export function oddsWithoutVoid(ticket, results) {
  let odds = Number(ticket.totalOdds);
  const done = new Set();
  for (const leg of ticket.selections) {
    if (!results[leg.matchId]?.void || done.has(leg.matchId)) continue;
    done.add(leg.matchId);
    const same = ticket.selections.filter(l => l.matchId === leg.matchId);
    odds /= Number(leg.builderPrice) || same.reduce((p, l) => p * Number(l.price), 1);
  }
  return Number(Math.max(1, odds).toFixed(2));
}
export function builderPrice(legs) {
  const groups = new Map();
  for (const leg of legs) {
    if (!groups.has(leg.matchId)) groups.set(leg.matchId, []);
    groups.get(leg.matchId).push(leg);
  }
  let price = 1;
  for (const group of groups.values()) {
    if (group.length === 1) { price *= Number(group[0].price); continue; }
    const total = group.find(leg => leg.market === 'total');
    const winner = group.find(leg => !leg.market || leg.market === 'h2h');
    const model = total?.jointModel;
    const idx = model?.names.indexOf(winner?.selection) ?? -1;
    if (group.length !== 2 || !model || idx < 0 || total.line !== model.line) return NaN;
    const joint = jointProbability(model, idx, total.side);
    if (!(joint > 0)) return NaN;
    price *= Math.max(1, 1 / (joint * model.load));
  }
  return Number(price.toFixed(2));
}
