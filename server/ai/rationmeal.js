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
  share: 0.10, min: 2,           // the main ticket: 10% of the wallet, at least 2 RON (owner, 11 Dec 2026)
  maxOpen: 2,                    // at most two main tickets open
  bomb: { share: 0.01, min: 1, minLegs: 3, maxLegs: 6, minOdds: 5, maxOdds: 15, maxOpen: 2 },   // the small long shot: 1%, like the owner's bombs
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
  out.push({ key: 'stake', teacher: 'rebornScaled', rule: { share: 0.10, maxOpen: 2 },
    text: 'Stakes follow the wallet: 10% on a main ticket, 1% on a long shot, never more than two main tickets open.',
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
  const advice = [{ teacher: 'rebornScaled', rule: { share: 0.05 },
    text: 'Half stakes this week: 5% on a main ticket, not 10% (and half a percent on a long shot). Smaller steps until it turns.',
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

// ---------------------------------------------------------------------------------------------
// School. Every Monday the three best AIs of the season (8+ settled tickets, in profit) teach
// RATIONMEAL for a week. Each passes on its own habit as a rule, and RATIONMEAL only follows a
// message at least two of its teachers voted for (one, when there is one teacher). Every message a
// teacher made it skip is followed to the end: a teacher whose lessons cost money (3+ skipped
// messages that would have made money together) is fired for four weeks. A weekly report card
// grades the choices, not the luck: the price it got against the closing price.
export const SCHOOL = { teachers: 3, minSettled: 8, need: 2, fireAfter: 3, fireFor: 28 * DAY, lookBack: 28 * DAY };

const HABIT = {
  value: { keys: ['sharpSingles', 'price', 'skeptic', 'unhinged'], rule: { minEdge: 0 }, text: 'Only bet when every price is at least as good as the fair price. That is the whole trick.' },
  favourite: { keys: ['favorites', 'favSingles'], rule: { maxLegPrice: 1.8 }, text: 'Nothing above 1.80. Real favourites only.' },
  form: { keys: ['reborn', 'rebornScaled', 'rebornPlus'], rule: { maxLegs: 2 }, text: 'Two matches at most, and only teams in form (my vote checks the form).' },
  model: { keys: ['elo', 'poisson'], rule: { minValue: 0 }, text: 'Only when our numbers say the ticket is worth its price.' },
  slips: { keys: ['slips'], rule: {}, text: 'A fixed stake every time, whatever happened yesterday.' },
  scaled: { keys: ['slipsScaled'], rule: {}, text: 'Small stakes that grow and shrink with the wallet, never a chase.' },
  tips: { keys: ['tester'], rule: {}, text: 'Listen to people who watch the games.' },
};
const habitOf = key => Object.values(HABIT).find(h => h.keys.includes(key)) || { rule: {}, text: 'Think before you bet.' };

/** Season record of each AI: rows [{ key, tickets }] -> [{ key, settled, roi, profit }]. */
export function classTable(rows) {
  return rows.map(({ key, tickets }) => {
    const done = tickets.filter(t => ['won', 'lost'].includes(t.status)), g = group(done);
    return { key, settled: g.n, roi: g.roi, profit: money(g.profit) };
  });
}

/** Messages a teacher made RATIONMEAL skip, followed to the end: units it would have made at the message's odds. */
export function teacherRecord(messages, key, now = Date.now()) {
  const skipped = messages.filter(m => m.rationmeal?.blockedBy?.includes(key) && m.result && m.result.status !== 'void' && now - Date.parse(m.at) <= SCHOOL.lookBack);
  const won = skipped.filter(m => m.result.status === 'won');
  return { skipped: skipped.length, won: won.length, units: Math.round((won.reduce((s, m) => s + (m.result.odds || m.odds) - 1, 0) - (skipped.length - won.length)) * 100) / 100 };
}

function reportCard(tickets, from, to) {
  const done = tickets.filter(t => t.strategy === 'rationmeal' && ['won', 'lost'].includes(t.status) && Date.parse(t.settledAt || t.matchDate) >= from && Date.parse(t.settledAt || t.matchDate) < to);
  if (!done.length) return null;
  const g = group(done);
  const expected = done.reduce((s, t) => s + t.stake * (t.selections.reduce((p, l) => p * (l.marketProbability || 1 / l.price), 1) * t.totalOdds - 1), 0);
  const clvs = done.map(t => t.selections.every(l => l.closingPrice > 1) ? t.selections.reduce((p, l) => p * l.price / l.closingPrice, 1) - 1 : null).filter(v => v !== null);
  const clv = clvs.length ? clvs.reduce((a, b) => a + b, 0) / clvs.length : null;
  const grade = clv === null ? null : clv >= 0.03 ? 'A' : clv >= 0.01 ? 'B' : clv >= -0.01 ? 'C' : clv >= -0.03 ? 'D' : 'F';
  const comment = grade === null ? 'No closing prices yet, so no grade: the result alone says little.'
    : { A: 'Beat the closing price clearly. Good choices, whatever the score says.', B: 'Got better prices than the close. Keep it up.',
        C: 'Paid about what the market paid at kick-off. No edge, no harm.', D: 'Bet before the price got better. Too early, or the wrong matches.',
        F: 'The market moved hard against its picks. It is seeing things the market already knows.' }[grade];
  return { tickets: g.n, won: done.filter(t => t.status === 'won').length, profit: money(g.profit), expected: money(expected), luck: money(g.profit - expected),
    clv: clv === null ? null : Math.round(clv * 10000) / 10000, grade, comment };
}

/**
 * The weekly class (first scan on/after Monday UTC, and once at the very start). Fires teachers
 * whose lessons cost money, picks the new teachers, writes the report card on last week.
 * state: { tickets, rationmeal }, rows: [{ key, tickets }] of the council AIs, messages: the council's messages.
 */
export function school(state, now = Date.now(), { rows = [], messages = [] } = {}) {
  state.rationmeal ||= { lessons: [], taughtAt: 0, basis: 0 };
  const r = state.rationmeal, start = weekStart(now);
  r.school ||= []; r.fired ||= {};
  if (r.classWeek === start) return null;
  r.classWeek = start;
  const fired = [];
  for (const t of r.school[0]?.teachers || []) {
    const rec = teacherRecord(messages, t.key, now);
    if (rec.skipped >= SCHOOL.fireAfter && rec.units > 0) {
      r.fired[t.key] = new Date(now + SCHOOL.fireFor).toISOString();
      fired.push({ key: t.key, until: r.fired[t.key], why: 'Its lessons made him skip ' + rec.skipped + ' messages; together they would have made ' + rec.units.toFixed(2) + ' units.' });
    }
  }
  const banned = key => r.fired[key] && Date.parse(r.fired[key]) > now;
  const table = classTable(rows).filter(x => x.settled >= SCHOOL.minSettled && x.roi > 0 && !banned(x.key)).sort((a, b) => b.roi - a.roi);
  const teachers = table.slice(0, SCHOOL.teachers).map(x => ({ ...x, roi: Math.round(x.roi * 10000) / 10000, rule: habitOf(x.key).rule, text: habitOf(x.key).text }));
  const entry = { week: day(new Date(start).toISOString()), at: new Date(now).toISOString(), teachers, fired,
    report: r.school.length ? reportCard(state.tickets, start - WEEK, start) : null,
    note: teachers.length ? null : 'No AI is in profit with 8 settled tickets this season, so there is no class this week. He keeps his own rules.' };
  r.school.unshift(entry);
  r.school.splice(16);
  return entry;
}

/** This week's teachers. */
export const activeTeachers = r => r?.school?.[0]?.teachers || [];

/** The price now for a home or away win: the best non-exchange price in the feed. */
function priceNow(match, side, now) {
  const options = readOptions(match, now).filter(o => o.market === 'h2h' && o.side === side && !/exchange/i.test(o.bookmaker));
  return options.sort((a, b) => b.price - a.price)[0] || null;
}

/**
 * One scan. ctx: { now, messages, lessons }. Follows the newest message it has not answered yet;
 * every decision is written on the message (m.rationmeal) for the council page.
 */
export function rationmeal(wallet, matches, { now = Date.now(), messages = [], lessons = [], advice = [], teachers = [], sitting = null } = {}) {
  const rule = rulesFrom(lessons, advice);
  const mine = wallet.tickets.filter(t => t.autoRun);
  const cash = availableFunds({ deposit: wallet.deposit, tickets: mine }) / 100;
  const byId = new Map(matches.map(m => [m.id, m]));
  const out = [];
  for (const m of messages.filter(x => x.verdict === 'sent' && !x.rationmeal && now - Date.parse(x.at) < RATIONMEAL.maxAge)) {
    const say = (decision, reason, blockedBy) => { m.rationmeal = { at: new Date(now).toISOString(), decision, reason, ...(blockedBy?.length ? { blockedBy } : {}) }; };
    if (mine.some(t => t.messageId === m.id)) { say('followed', 'Already on a ticket.'); continue; }
    if (m.legs.some(l => Date.parse(l.kickoff) - now < rule.lead)) { say('passed', 'A match was about to start when I saw it.'); continue; }
    const open = mine.filter(t => t.status === 'pending' && t.tier !== 'bomb').length + out.length;
    if (open >= rule.maxOpen) { say('passed', 'I already have ' + open + ' tickets open. That is my limit.'); continue; }
    if (teachers.length) {
      const backers = teachers.filter(t => m.votes?.[t.key] > 0), need = Math.min(SCHOOL.need, teachers.length);
      if (backers.length < need) { say('passed', 'Only ' + backers.length + ' of my ' + teachers.length + ' teachers voted for it. I need ' + need + '.', teachers.filter(t => !(m.votes?.[t.key] > 0)).map(t => t.key)); continue; }
    }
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
    const strict = teachers.filter(t => (t.rule.maxLegs && legs.length > t.rule.maxLegs) || (t.rule.maxLegPrice && legs.some(l => l.price > t.rule.maxLegPrice)) ||
      (Number.isFinite(t.rule.minEdge) && m.legs.some((l, i) => legs[i].price * l.fair < 1 + t.rule.minEdge)) || (Number.isFinite(t.rule.minValue) && m.chance * odds - 1 < t.rule.minValue));
    if (strict.length) { say('passed', 'My teacher' + (strict.length > 1 ? 's' : '') + ' would not: ' + strict.map(t => t.text.split('.')[0].toLowerCase()).join('; ') + '.', strict.map(t => t.key)); continue; }
    if (odds < rule.minOdds || odds > rule.maxOdds) { say('passed', 'The odds moved to ' + odds.toFixed(2) + ', outside my ' + rule.minOdds.toFixed(2) + ' to ' + rule.maxOdds.toFixed(2) + '.'); continue; }
    const bankroll = cash + mine.filter(t => t.status === 'pending').reduce((s, t) => s + t.stake, 0);
    const stake = Math.max(rule.min, Math.floor(bankroll * rule.share * 100) / 100);
    if (cash - out.reduce((s, t) => s + t.stake, 0) < stake) { say('passed', 'Not enough money left in the wallet.'); continue; }
    out.push({ id: crypto.randomUUID(), autoRun: true, source: 'ai', strategy: 'rationmeal', tier: 'main', messageId: m.id, currency: 'RON', status: 'pending',
      datePlaced: new Date(now).toISOString(), matchDate: legs.map(l => l.matchDate).sort()[0], stake, totalOdds: odds,
      potentialReturn: Math.floor(stake * 100 * odds) / 100, selections: legs,
      rationale: 'The council’s message of ' + m.day + ': ' + legs.length + (legs.length > 1 ? ' favourites' : ' favourite') + ' at ' + odds.toFixed(2) + ', ' + pct(rule.share) + ' of the wallet' + (advice.length ? ', following the council’s advice after a bad week' : '') + '.' });
    say('followed', 'Placed ' + stake.toFixed(2) + ' RON at ' + odds.toFixed(2) + '.');
  }
  const bomb = longShot(wallet, mine, cash - out.reduce((s, t) => s + t.stake, 0), byId, { now, sitting, rule, teachers });
  if (bomb) out.push(bomb);
  return out;
}

/**
 * The small long shot, once per morning sitting, like the owner's bombs: 3 to 6 of the sitting's
 * favourites at total odds 5 to 15, the most likely mix, 1% of the wallet. Lessons about ticket size
 * and odds are for the main ticket; competitions it was told to avoid and the teachers' vote still count.
 */
export function longShot(wallet, mine, cash, byId, { now, sitting, rule, teachers = [] }) {
  const B = RATIONMEAL.bomb;
  if (!sitting || mine.some(t => t.tier === 'bomb' && t.sittingDay === sitting.day)) return null;
  if (mine.filter(t => t.tier === 'bomb' && t.status === 'pending').length >= B.maxOpen) return null;
  const need = Math.min(SCHOOL.need, teachers.length);
  const pool = [];
  for (const p of sitting.picks || []) {
    if (!['back', 'wait'].includes(p.verdict) || (rule.onlyBack && p.verdict === 'wait')) continue;
    if (Date.parse(p.kickoff) - now < rule.lead) continue;
    if (rule.avoid.some(a => plainCompetition(p.competition).includes(a.competition) && p.price < a.under)) continue;
    if (teachers.filter(t => (p.opinions || []).some(o => o.key === t.key && o.vote > 0)).length < need) continue;
    const match = byId.get(p.matchId), q = match && priceNow(match, p.side, now);
    if (!q || q.price > RATIONMEAL.maxLegPrice || pool.some(x => x.p.matchId === p.matchId)) continue;
    pool.push({ p, match, q, chance: p.chance || q.fair });
  }
  // The most likely mix inside the odds band (small pools: try every combination up to 6 legs).
  let best = null, bestChance = 0;
  const walk = (legs, start, odds, chance) => {
    if (odds > B.maxOdds) return;
    if (legs.length >= B.minLegs && odds >= B.minOdds && chance > bestChance) { best = legs; bestChance = chance; }
    if (legs.length === B.maxLegs) return;
    for (let i = start; i < pool.length; i++) walk([...legs, pool[i]], i + 1, odds * pool[i].q.price, chance * pool[i].chance);
  };
  walk([], 0, 1, 1);
  if (!best) return null;
  const share = B.share * rule.share / RATIONMEAL.share;          // halved with the main stake after a bad week
  const bankroll = cash + mine.filter(t => t.status === 'pending').reduce((s, t) => s + t.stake, 0);
  const stake = Math.max(B.min, Math.floor(bankroll * share * 100) / 100);
  if (cash < stake) return null;
  const odds = Number(best.reduce((x, l) => x * l.q.price, 1).toFixed(2));
  return { id: crypto.randomUUID(), autoRun: true, source: 'ai', strategy: 'rationmeal', tier: 'bomb', sittingDay: sitting.day, currency: 'RON', status: 'pending',
    datePlaced: new Date(now).toISOString(), matchDate: best.map(l => l.p.kickoff).sort()[0], stake, totalOdds: odds, potentialReturn: Math.floor(stake * 100 * odds) / 100,
    selections: best.map(({ p, match, q }) => ({ competition: p.competition, matchId: p.matchId, matchDate: p.kickoff, teams: [match.home_team, match.away_team], matchTitle: p.title,
      bookmaker: q.bookmaker, market: 'h2h', selection: p.selection, side: p.side, price: q.price, openingPrice: q.price, marketProbability: q.fair, verdict: p.verdict,
      rationale: 'From the council’s sitting of ' + sitting.day })),
    rationale: 'The long shot: ' + best.length + ' of the council’s favourites from the sitting of ' + sitting.day + ' at ' + odds.toFixed(2) + ', ' + (Math.round(share * 1000) / 10) + '% of the wallet.' };
}
