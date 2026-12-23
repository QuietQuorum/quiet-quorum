// First-half goals (owner, 21 Dec 2026). Two AIs, one bet: at least one goal before half-time.
//   Early Goal  before kick-off, on matches with many expected goals and a price close to fair
//   Live Goal   in minutes 15 to 30 of a 0-0, when the teams already hit the target
// The prices are real (DraftKings, through ESPN; see getFirstHalfPrice in ../feed.js).
//
// What the research on 21 Dec 2026 said:
// - 52,000 matches from 16 leagues: 70% have a goal before half-time, and 45% of the expected goals come in the first half.
// - Shots, corners and first-half goals of the last ten games add nothing to the bookmaker's goals line (18,000 matches).
// - 3,071 matches with their real price: betting on all of them loses 4.0%. The 216 with chance x price of 0.985 or more came out
//   at +4.0% (plus or minus 5.6), but the big archive points to about -2%.
// - Live: 1,694 matches with the minute of every shot. Shots on target raise the chance a little; no old live prices exist to test on.
import { place, upcoming } from './strategies.js';

export const EARLY = { stake: 10, hours: 2, minGoals: 2.8, minValue: 0.985, maxValue: 1.1 };
// Live the bookmaker keeps about 9% and ESPN shows the price a few minutes late, so a usual price is worth 0.85 to 0.92.
export const LIVE = { stake: 5, from: 15, to: 30, minOnTarget: 2, minValue: 0.85, maxValue: 1.2 };
const SHARE = 0.45;   // of a match's expected goals, how many come before half-time

/** Expected goals of a match from the bookmaker's over/under line, or NaN. */
export function expectedGoals({ line, over, under } = {}) {
  const margin = 1 / over + 1 / under;
  if (!(Math.abs(line % 1) === 0.5 && over > 1 && under > 1 && margin > 1 && margin < 1.2)) return NaN;
  const target = 1 / over / margin;
  const chanceOver = mean => { let sum = 0, p = Math.exp(-mean); for (let k = 0; k < line; k++) { sum += p; p *= mean / (k + 1); } return 1 - sum; };
  let lo = 0.1, hi = 9;
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (chanceOver(mid) < target) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}

/** Chance of a goal before half-time, before kick-off. High-scoring games score early a little more often than the plain share says. */
export function goalChance(goals) {
  const p = 1 - Math.exp(-SHARE * goals);
  return p + Math.max(0, p - 0.7) * 0.21;
}

/** The same chance at 0-0 in minute `minute`, with the shots on target so far (fitted on 1,694 matches). */
export function liveChance(goals, minute, onTarget) {
  return 1 - Math.exp(-0.98 * SHARE * goals * Math.max(0, 46 - minute) / 46 * (1 + 0.07 * Math.min(onTarget, 5)));
}

/** Chance of more than `line` goals before half-time; `live` = { minute, scored, onTarget } once the match is being played. */
export function halfChance(goals, line = 0.5, live = null) {
  const need = Math.floor(line) + 1 - (live?.scored || 0);
  if (need <= 0) return 1;
  if (need === 1) return live ? liveChance(goals, live.minute, live.onTarget || 0) : goalChance(goals);
  const mean = live ? -Math.log(1 - liveChance(goals, live.minute, live.onTarget || 0)) : SHARE * goals;
  let under = 0, p = Math.exp(-mean);
  for (let k = 0; k < need; k++) { under += p; p *= mean / (k + 1); }
  return 1 - under;
}

/** Could this match be a Live Goal bet right now? Its price is only asked for when it could. */
export const liveNow = match => {
  const g = match.live;
  return Boolean(g) && g.minute >= LIVE.from && g.minute <= LIVE.to && g.home + g.away === 0 && g.onTarget >= LIVE.minOnTarget;
};

const option = (match, price) => ({ market: 'ht_total', side: 'over', line: 0.5, selection: 'First-half goal in ' + match.home_team + ' vs ' + match.away_team, bookmaker: 'DraftKings', price });
const pct = p => (p * 100).toFixed(0) + '%';

/** `firstHalf` holds the prices of this pass: { early, live }, each a Map of match id to { over, under, goals }. */
export function earlyGoal(wallet, matches, { now = Date.now(), firstHalf } = {}) {
  const candidates = [];
  for (const match of upcoming(matches, now, EARLY.hours)) {
    const quote = firstHalf?.early.get(match.id);
    if (!quote || match.resumed || !(quote.goals >= EARLY.minGoals)) continue;
    const probability = goalChance(quote.goals), value = probability * quote.over;
    if (!(value >= EARLY.minValue && value <= EARLY.maxValue)) continue;   // far above fair is a mistake in the feed
    candidates.push({ match, option: option(match, quote.over), score: value, probability, details: { probability, expectedGoals: quote.goals },
      rationale: quote.goals.toFixed(1) + ' goals expected, so a ' + pct(probability) + ' chance of one before half-time.' });
  }
  // No limit on the number of bets: the match has to be good enough, and the wallet has to pay for it.
  return place(wallet, candidates, { strategy: 'earlyGoal', exposure: 1, perScan: Infinity, now, minLegs: 1, maxLegs: 1, stake: () => EARLY.stake * 100 })
    .map(t => ({ ...t, rationale: 'Goal in the first half at ' + t.totalOdds.toFixed(2) }));
}

export function liveGoal(wallet, matches, { now = Date.now(), firstHalf } = {}) {
  const candidates = [];
  for (const match of matches) {
    const quote = liveNow(match) && firstHalf?.live.get(match.id);
    if (!quote || !(quote.goals > 0)) continue;
    const { minute, onTarget, shots, corners } = match.live, probability = liveChance(quote.goals, minute, onTarget), value = probability * quote.over;
    if (!(value >= LIVE.minValue && value <= LIVE.maxValue)) continue;
    candidates.push({ match, option: option(match, quote.over), score: value, probability, details: { probability, expectedGoals: quote.goals, live: { minute, onTarget, shots, corners } },
      rationale: 'Still 0-0 in minute ' + minute + ' with ' + onTarget + ' shots on target: a ' + pct(probability) + ' chance of a goal before half-time.' });
  }
  return place(wallet, candidates, { strategy: 'liveGoal', exposure: 1, perScan: Infinity, now, minLegs: 1, maxLegs: 1, stake: () => LIVE.stake * 100 })
    .map(t => ({ ...t, rationale: 'Live, minute ' + t.selections[0].live.minute + ': goal in the first half at ' + t.totalOdds.toFixed(2) }));
}
