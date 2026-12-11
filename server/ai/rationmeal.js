// RATIONMEAL: bets the way the owner likes to (favourites, a few matches on a ticket) but calmly,
// following the council's messages (server/messages.js) and the lessons the council teaches it.
// Lessons are worked out every week from the owner's real tickets (the "superbet-*" tickets in the
// manual wallet) and from RATIONMEAL's own settled tickets. Each lesson can tighten its rules; none
// can loosen them past the base rules below. It never cashes out (practice tickets cannot).
import { availableFunds } from '../../src/services/practice.js';
import { legOutcome } from '../../src/services/betAnalysis.js';
import { readOptions } from './strategies.js';

const MIN = 60000, DAY = 86400000;

export const RATIONMEAL = {
  share: 0.05, min: 2,           // a fixed 5% of the wallet, at least 2 RON
  maxOpen: 2,                    // at most two tickets open
  maxLegs: 3, minOdds: 1.90, maxOdds: 3.20,   // the message's rules, with room for small price moves
  maxLegPrice: 2.20,             // favourites only
  lead: 10 * MIN,                // never bet a match about to start
  maxAge: 2 * DAY,               // a message older than this is old news
  teachEvery: 7 * DAY,
  coachFor: 7 * DAY,             // advice after a bad week holds for one week
};

const pct = v => Math.round(v * 100) + '%';
const money = v => Math.round(v * 100) / 100;
const plainCompetition = s => String(s || '').toLowerCase().replace(/^uefa\s+/, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const profit = t => t.status === 'won' ? t.potentialReturn - t.stake : t.status === 'lost' ? -t.stake : 0;

function group(tickets) {
  const staked = tickets.reduce((s, t) => s + t.stake, 0), p = tickets.reduce((s, t) => s + profit(t), 0);
  return { n: tickets.length, staked, profit: p, roi: staked ? p / staked : 0 };
}

/** Hit rate of legs against the chance their prices promised (margin not removed: a strict test). */
function legGroup(legs) {
  const won = legs.filter(l => l.outcome === 'won').length;
  return { n: legs.length, hit: legs.length ? won / legs.length : 0, promised: legs.length ? legs.reduce((s, l) => s + 1 / l.price, 0) / legs.length : 0 };
}

/**
 * The council's lessons for RATIONMEAL, from the owner's tickets and its own.
 * Returns [{ key, teacher, text, evidence, rule }]. Pure.
 */
export function lessonsFrom(tickets) {
  const owner = tickets.filter(t => t.importedFrom === 'superbet' && ['won', 'lost'].includes(t.status));
  const own = tickets.filter(t => t.strategy === 'rationmeal' && ['won', 'lost'].includes(t.status));
  const settled = [...owner, ...own];
  const matches = t => new Set(t.selections.map(s => s.matchId)).size;
  const legs = settled.flatMap(t => t.selections.map(l => ({ ...l, outcome: legOutcome(l) }))).filter(l => l.outcome && l.price > 1 && !l.builderId);
  const out = [];
  const short = group(settled.filter(t => matches(t) <= 3)), long = group(settled.filter(t => matches(t) > 3));
  out.push({ key: 'size', teacher: 'poisson', rule: { maxLegs: 3 },
    text: 'Never more than three matches on a ticket.',
    evidence: settled.length ? 'Tickets of 1 to 3 matches: ' + short.n + ', return ' + pct(short.roi) + '. Tickets of 4 or more: ' + long.n + ', return ' + pct(long.roi) + '.' : 'No settled tickets yet: the rule stands on the long tests.' });
  const band = group(settled.filter(t => t.totalOdds >= 2 && t.totalOdds < 3)), high = group(settled.filter(t => t.totalOdds >= 5));
  out.push({ key: 'odds', teacher: 'sharpSingles', rule: { minOdds: 1.9, maxOdds: 3.2 },
    text: 'Total odds between 2 and 3, nothing longer.',
    evidence: settled.length ? 'Odds 2 to 3: ' + band.n + ' tickets, return ' + pct(band.roi) + '. Odds 5 and up: ' + high.n + ' tickets, return ' + pct(high.roi) + '.' : 'No settled tickets yet.' });
  const dogs = legGroup(legs.filter(l => (l.market || 'h2h') === 'h2h' && (l.selection === 'Draw' || l.price >= 2.2)));
  out.push({ key: 'favourites', teacher: 'elo', rule: { maxLegPrice: 2.2 },
    text: 'Favourites only: no underdogs, no draws.',
    evidence: dogs.n ? 'Underdogs and draws came in ' + pct(dogs.hit) + ' of the time, the prices promised ' + pct(dogs.promised) + ' (' + dogs.n + ' picks).' : 'Too few underdog picks to judge; the rule stays.' });
  const cashed = tickets.filter(t => t.cashedOut);
  out.push({ key: 'cashout', teacher: 'reborn', rule: { noCashOut: true },
    text: 'Never cash out. Decide before kick-off, then leave it.',
    evidence: cashed.length ? cashed.length + ' cash-outs: ' + money(cashed.reduce((s, t) => s + t.stake, 0)) + ' RON in, ' + money(cashed.reduce((s, t) => s + t.potentialReturn, 0)) + ' back.' : 'No cash-outs on record.' });
  const weeks = new Map();
  for (const t of owner) { const w = Math.floor(Date.parse(t.datePlaced) / (7 * DAY)); const g = weeks.get(w) || []; g.push(t); weeks.set(w, g); }
  const busiest = [...weeks.values()].sort((a, b) => b.reduce((s, t) => s + t.stake, 0) - a.reduce((s, t) => s + t.stake, 0))[0];
  out.push({ key: 'stake', teacher: 'rebornScaled', rule: { share: 0.05, maxOpen: 2 },
    text: 'The same 5% of the wallet every time, and never more than two tickets open.',
    evidence: busiest ? 'The busiest week on record: ' + busiest.length + ' tickets, ' + money(busiest.reduce((s, t) => s + t.stake, 0)) + ' RON staked, result ' + money(group(busiest).profit) + ' RON.' : 'No busy weeks on record yet.' });
  // Competitions where short favourites kept falling short of their price.
  const byComp = new Map();
  for (const l of legs.filter(l => (l.market || 'h2h') === 'h2h' && l.price < 1.6 && l.selection !== 'Draw')) {
    const k = plainCompetition(l.competition); if (!k) continue;
    byComp.set(k, [...(byComp.get(k) || []), l]);
  }
  for (const [comp, ls] of byComp) {
    const g = legGroup(ls);
    if (g.n >= 15 && g.hit < g.promised - 0.12) out.push({ key: 'competition:' + comp, teacher: 'skeptic', rule: { avoid: { competition: comp, under: 1.6 } },
      text: 'In the ' + ls[0].competition + ', no favourite priced under 1.60.',
      evidence: 'Short favourites there came in ' + pct(g.hit) + ' of the time against ' + pct(g.promised) + ' promised (' + g.n + ' picks).' });
  }
  return out;
}

/** Keep the lessons fresh: once a week, or when new tickets settle for the first time. */
export function teach(state, now = Date.now()) {
  state.rationmeal ||= { lessons: [], taughtAt: 0, basis: 0 };
  const r = state.rationmeal;
  const basis = state.tickets.filter(t => (t.importedFrom === 'superbet' || t.strategy === 'rationmeal') && ['won', 'lost'].includes(t.status)).length;
  if (r.lessons.length && now - r.taughtAt < RATIONMEAL.teachEvery && basis === r.basis) return r.lessons;
  r.lessons = lessonsFrom(state.tickets);
  r.taughtAt = now; r.basis = basis;
  return r.lessons;
}

const WEEK = 7 * DAY, MONDAY = 4 * DAY;   // 1 Jan 1970 was a Thursday
const weekStart = now => Math.floor((now - MONDAY) / WEEK) * WEEK + MONDAY;
const day = iso => String(iso).slice(0, 10);

/**
 * After a bad week (its tickets settled last week lost money), the council sits down with
 * RATIONMEAL and gives it advice for the next week, each piece a stricter rule. A good or
 * quiet week brings no advice. Once per week (Monday UTC). Returns the new session or null.
 * state: { tickets, rationmeal } (the live state, or the simulator's own copy).
 */
export function coach(state, now = Date.now()) {
  state.rationmeal ||= { lessons: [], taughtAt: 0, basis: 0 };
  const r = state.rationmeal, start = weekStart(now);
  r.coaching ||= [];
  if (r.coachedWeek === start) return null;
  r.coachedWeek = start;
  const settled = state.tickets.filter(t => t.strategy === 'rationmeal' && ['won', 'lost'].includes(t.status) &&
    Date.parse(t.settledAt || t.matchDate) >= start - WEEK && Date.parse(t.settledAt || t.matchDate) < start);
  const week = group(settled);
  if (!settled.length || week.profit >= 0) return null;
  const lost = settled.filter(t => t.status === 'lost');
  const lostLegs = lost.flatMap(t => t.selections.map(l => ({ ...l, outcome: legOutcome(l) }))).filter(l => l.outcome === 'lost');
  const advice = [{ teacher: 'rebornScaled', rule: { share: 0.03 },
    text: 'Stake 3% of the wallet this week, not 5%. Smaller steps until it turns.',
    evidence: settled.length + ' tickets settled, ' + lost.length + ' lost, ' + money(week.profit) + ' RON.' }];
  const legsPerLoss = lost.length ? lost.reduce((s, t) => s + t.selections.length, 0) / lost.length : 0;
  if (legsPerLoss >= 2) advice.push({ teacher: 'poisson', rule: { maxLegs: Math.max(1, Math.floor(legsPerLoss) - 1) },
    text: 'At most ' + Math.max(1, Math.floor(legsPerLoss) - 1) + (Math.floor(legsPerLoss) - 1 > 1 ? ' matches' : ' match') + ' a ticket this week. Every extra match is another way to lose.',
    evidence: 'The lost tickets had ' + legsPerLoss.toFixed(1) + ' matches on average.' });
  const waited = lostLegs.filter(l => l.verdict === 'wait');
  if (waited.length) advice.push({ teacher: 'skeptic', rule: { onlyBack: true },
    text: 'Only picks the chair backed outright. If we were still waiting for the line-ups, you wait too.',
    evidence: waited.length + ' of the lost picks were still "wait for the line-ups": ' + waited.map(l => l.selection).join(', ') + '.' });
  const long = lostLegs.filter(l => l.price >= 1.8);
  if (long.length) advice.push({ teacher: 'favorites', rule: { maxLegPrice: 1.8 },
    text: 'No pick above 1.80 this week. Real favourites only.',
    evidence: 'Lost at ' + long.map(l => l.selection + ' ' + l.price.toFixed(2)).join(', ') + '.' });
  const byComp = new Map();
  for (const l of lostLegs) { const k = plainCompetition(l.competition); if (k) byComp.set(k, [...(byComp.get(k) || []), l]); }
  for (const [comp, ls] of byComp) if (ls.length >= 2) advice.push({ teacher: 'elo', rule: { avoid: { competition: comp, under: 99 } },
    text: 'Leave the ' + ls[0].competition + ' alone for a week.',
    evidence: ls.length + ' lost picks there: ' + ls.map(l => l.selection).join(', ') + '.' });
  if (lost.length >= 2) advice.push({ teacher: 'sharpSingles', rule: { maxOpen: 1 },
    text: 'One ticket open at a time this week. Let one finish before the next.',
    evidence: lost.length + ' tickets lost in the week.' });
  const session = { week: day(new Date(start - WEEK).toISOString()), at: new Date(now).toISOString(), until: new Date(start + RATIONMEAL.coachFor).toISOString(),
    settled: settled.length, lost: lost.length, profit: money(week.profit), advice };
  r.coaching.unshift(session);
  r.coaching.splice(12);
  return session;
}

/** Advice still in force. */
export function activeAdvice(r, now = Date.now()) {
  return (r?.coaching || []).filter(c => Date.parse(c.until) > now).flatMap(c => c.advice);
}

/** The rules after the lessons and any advice in force: each may only make them stricter. */
export function rulesFrom(lessons = [], advice = []) {
  const rule = { ...RATIONMEAL, avoid: [], onlyBack: false };
  for (const l of [...lessons, ...advice]) {
    const x = l.rule || {};
    if (x.maxLegs) rule.maxLegs = Math.min(rule.maxLegs, x.maxLegs);
    if (x.maxOdds) rule.maxOdds = Math.min(rule.maxOdds, x.maxOdds);
    if (x.minOdds) rule.minOdds = Math.max(rule.minOdds, x.minOdds);
    if (x.maxLegPrice) rule.maxLegPrice = Math.min(rule.maxLegPrice, x.maxLegPrice);
    if (x.share) rule.share = Math.min(rule.share, x.share);
    if (x.maxOpen) rule.maxOpen = Math.min(rule.maxOpen, x.maxOpen);
    if (x.avoid) rule.avoid.push(x.avoid);
    if (x.onlyBack) rule.onlyBack = true;
  }
  return rule;
}

/** The price now for a home or away win: the best non-exchange price in the feed. */
function priceNow(match, side, now) {
  const options = readOptions(match, now).filter(o => o.market === 'h2h' && o.side === side && !/exchange/i.test(o.bookmaker));
  return options.sort((a, b) => b.price - a.price)[0] || null;
}

/**
 * One scan. ctx: { now, messages, lessons }. Follows the newest message it has not answered yet;
 * every decision is written on the message (m.rationmeal) for the council page.
 */
export function rationmeal(wallet, matches, { now = Date.now(), messages = [], lessons = [], advice = [] } = {}) {
  const rule = rulesFrom(lessons, advice);
  const mine = wallet.tickets.filter(t => t.autoRun);
  const cash = availableFunds({ deposit: wallet.deposit, tickets: mine }) / 100;
  const byId = new Map(matches.map(m => [m.id, m]));
  const out = [];
  for (const m of messages.filter(x => x.verdict === 'sent' && !x.rationmeal && now - Date.parse(x.at) < RATIONMEAL.maxAge)) {
    const say = (decision, reason) => { m.rationmeal = { at: new Date(now).toISOString(), decision, reason }; };
    if (mine.some(t => t.messageId === m.id)) { say('followed', 'Already on a ticket.'); continue; }
    if (m.legs.some(l => Date.parse(l.kickoff) - now < rule.lead)) { say('passed', 'A match was about to start when I saw it.'); continue; }
    const open = mine.filter(t => t.status === 'pending').length + out.length;
    if (open >= rule.maxOpen) { say('passed', 'I already have ' + open + ' tickets open. That is my limit.'); continue; }
    const unsure = rule.onlyBack && m.legs.find(l => l.verdict === 'wait');
    if (unsure) { say('passed', 'The council told me to wait with picks still waiting for line-ups (' + unsure.selection + ').'); continue; }
    const avoided = m.legs.find(l => rule.avoid.some(a => plainCompetition(l.competition).includes(a.competition) && l.price < a.under));
    if (avoided) { say('passed', 'Lesson learned: ' + (avoided.price < 1.6 ? 'no short favourite' : 'nothing') + ' in the ' + avoided.competition + ' (' + avoided.selection + ' at ' + avoided.price.toFixed(2) + ').'); continue; }
    const legs = [];
    for (const l of m.legs) {
      const match = byId.get(l.matchId);
      const q = match && priceNow(match, l.side, now);
      if (!match || !q) break;
      legs.push({ competition: l.competition, matchId: l.matchId, matchDate: l.kickoff, teams: [match.home_team, match.away_team], matchTitle: l.title,
        bookmaker: q.bookmaker, market: 'h2h', selection: l.selection, side: l.side, price: q.price, openingPrice: q.price, marketProbability: q.fair,
        verdict: l.verdict, rationale: 'From the council’s message of ' + m.day });
    }
    if (legs.length !== m.legs.length) { say('passed', 'A match or its price is no longer in the feed.'); continue; }
    if (legs.length > rule.maxLegs) { say('passed', legs.length + ' matches is more than I play.'); continue; }
    if (legs.some(l => l.price > rule.maxLegPrice)) { say('passed', 'An underdog on the ticket. I only play favourites.'); continue; }
    const odds = Number(legs.reduce((x, l) => x * l.price, 1).toFixed(2));
    if (odds < rule.minOdds || odds > rule.maxOdds) { say('passed', 'The odds moved to ' + odds.toFixed(2) + ', outside my ' + rule.minOdds.toFixed(2) + ' to ' + rule.maxOdds.toFixed(2) + '.'); continue; }
    const bankroll = cash + mine.filter(t => t.status === 'pending').reduce((s, t) => s + t.stake, 0);
    const stake = Math.max(rule.min, Math.floor(bankroll * rule.share * 100) / 100);
    if (cash - out.reduce((s, t) => s + t.stake, 0) < stake) { say('passed', 'Not enough money left in the wallet.'); continue; }
    out.push({ id: crypto.randomUUID(), autoRun: true, source: 'ai', strategy: 'rationmeal', messageId: m.id, currency: 'RON', status: 'pending',
      datePlaced: new Date(now).toISOString(), matchDate: legs.map(l => l.matchDate).sort()[0], stake, totalOdds: odds,
      potentialReturn: Math.floor(stake * 100 * odds) / 100, selections: legs,
      rationale: 'The council’s message of ' + m.day + ': ' + legs.length + (legs.length > 1 ? ' favourites' : ' favourite') + ' at ' + odds.toFixed(2) + ', a fixed ' + pct(rule.share) + ' of the wallet' + (advice.length ? ', following the council’s advice after a bad week' : '') + '.' });
    say('followed', 'Placed ' + stake.toFixed(2) + ' RON at ' + odds.toFixed(2) + '.');
  }
  return out;
}
