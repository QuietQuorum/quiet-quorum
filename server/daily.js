// The daily council (hidden, like the weekly one). Every morning:
//   1. Every AI votes on the home and away wins of the next two days (until 10:00 UTC the day after tomorrow), with its own rules.
//   2. The scouts add what they know: price moves, rest (line-ups come later).
//   3. The best-supported picks are debated. The chair (a free Groq model when
//      GROQ_API_KEY is set, fixed rules otherwise) says back, wait or skip.
//   4. Final check, 20-100 minutes before each kick-off: line-ups and the price
//      again. Hard rules first (a big drift against the pick, a weakened XI, the
//      value gone), then the chair. Only then is the bet placed, at the price of that moment.
// Bets: a single on every pick that passes (the AIs vote 3% to 10% of the wallet), plus at most one
// ticket (20-100 RON) and one long shot (5-20 RON) per sitting, built at the final check of their first match
// from the sitting's picks of both days (the window is two days so the tickets have enough matches).
// Own hidden wallet (200 RON), source 'daily'; published only in council.enc.json.
// Every pick is followed to the final score, bet or not, so the record shows whether
// the chair's "back" beats its "skip".
import { AIS, COUNCIL_KEYS } from '../src/services/aiCatalog.js';
import { availableFunds } from '../src/services/practice.js';
import { candidates, cupCaution, enoughBackers, modelView, opinion, stakeVote, weights } from './council.js';
import { getResults } from './feed.js';
import { askJson, groqReady } from './groq.js';
import { log } from './log.js';
import { scoutReport, scoutState } from './scouts.js';
import { STRICT, factCheck } from './truth.js';

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;

export const DAILY = {
  deposit: 20000,               // 200 RON, its own hidden wallet
  meetHour: 7,                  // the meeting: first pass after 07:00 UTC
  minPrice: 1.25, maxPrice: 4.50,
  minFor: 3,                    // backers from three different families must back a pick
  minValue: -0.06,              // council chance x price - 1 (one bookmaker's margin is about 5%)
  shortlist: 10,
  days: 2,                      // the sitting looks this many days ahead (so the day's tickets have matches to combine)
  finalFrom: 100 * MIN, finalTo: 20 * MIN,
  driftStop: 0.04,              // the market moved 4+ points against the pick since the meeting: drop it
  single: { share: 0.05, min: 1, shares: [0.03, 0.10] },      // the AIs vote a share of the wallet between 3% and 10% (owner, 10 Dec)
  main: { stake: 60, minLegs: 2, maxLegs: 4, minOdds: 2.00, maxOdds: 3.50, target: 2.60, stakes: [20, 100] },
  bomb: { stake: 10, minLegs: 3, maxLegs: 5, minOdds: 5.00, maxOdds: 15.0, target: 8.00, stakes: [5, 20] },
};

export function dailyState(state) {
  state.daily ||= { deposit: DAILY.deposit, meetings: [], ai: {} };
  state.daily.ai ||= {};
  return state.daily;
}

const pct = v => Math.round(v * 100) + '%';
const r2 = v => Math.round(v * 100) / 100;
const r4 = v => Math.round(v * 10000) / 10000;
const dayOf = now => new Date(now).toISOString().slice(0, 10);
const sideName = (m, side) => side === 'home' ? m.home_team : m.away_team;
const name = key => AIS[key]?.name || key;
const cash = state => availableFunds({ deposit: dailyState(state).deposit, tickets: state.tickets.filter(t => t.source === 'daily') }) / 100;

/** Warnings that speak against backing `side` (bad news for it, or good news for the other team). */
export const againstPick = (flags, side) => flags.filter(f => (f.side === side) === f.against);

/* ----------------------------------------------------------- the chair --- */

const SYSTEM = `You chair the daily meeting of a council of betting AIs. They bet PRACTICE money only, for a hobby project; nobody bets real money on your words.
Each AI has already voted with its own fixed rules (its reason is given). Scouts report price moves, line-ups and rest.
Write a short, lively but sober debate of 4 to 7 lines: the AIs named in the votes speak in character and answer each other, the Scout speaks if it has warnings. Use ONLY the facts given. Never invent injuries, news, players, quotes, history or numbers.
Then decide as the chair:
- "back": worth betting at the final check before kick-off,
- "wait": it depends on the line-ups or the price at the final check (say exactly what to watch),
- "skip": do not bet.
Be sceptical. There is no need to bet every day: on a day of weak matches, skipping everything is the right call. Bookmaker prices are usually right. A bet needs the council chance clearly above the chance the price needs, and warnings against the pick count against it. A price move is real information: the latest price has usually got it right. A pick with a "caution" field is a European cup game backed by fewer AIs than usual: judge it more strictly than the others.
Reply with JSON only: {"debate":[{"who":"<an AI name from the votes, or Scout>","text":"..."}],"verdict":"back|wait|skip","reason":"one or two sentences","watch":"what would make you drop it at the final check"}` + STRICT;

const FINAL = `You chair a council of betting AIs (practice money only). At the meeting this morning the council shortlisted a pick. It is now shortly before kick-off and the scouts have checked the line-ups and the price again.
Decide: "back" (place the bet now) or "skip". Use only the facts given; never invent anything. Be sceptical: a weakened team or a price moving against the pick are good reasons to skip; nothing new is a reason to keep the morning's view.
Reply with JSON only: {"decision":"back|skip","reason":"one or two sentences"}` + STRICT;

function formLine(models, id, now) {
  const games = (models?.records?.get(id)?.last || []).filter(g => now - g.date <= 100 * DAY);
  if (!games.length) return 'unknown';
  return games.map(g => (g.gf > g.ga ? 'W' : g.gf < g.ga ? 'L' : 'D') + ' ' + g.gf + '-' + g.ga).join(', ');
}

function facts(p, match, ctx) {
  return JSON.stringify({
    match: p.title, competition: p.competition, kickoffUTC: p.kickoff,
    pick: p.selection + ' to win', price: p.price, chanceThePriceNeeds: pct(1 / p.price),
    marketChanceWithoutMargin: pct(p.fair), councilChance: pct(p.chance), expectedReturnPerRON: r2(1 + p.value),
    weightedVote: { for: p.yes, against: p.no },
    votes: p.opinions.map(o => ({ ai: name(o.key), vote: o.vote > 0 ? 'for' : 'against', reason: o.why })),
    lastFiveGames: { [match.home_team]: formLine(ctx.models, match.homeId, ctx.now), [match.away_team]: formLine(ctx.models, match.awayId, ctx.now) },
    ...(cupCaution(match, p.opinions.filter(o => o.vote > 0), DAILY.minFor) || {}),
    scouts: p.warnings.length ? p.warnings.map(w => w.text + (w.lab ? ' (' + w.lab + ')' : '')) : ['No warnings so far. Line-ups come about an hour before kick-off.'],
  });
}

const VERDICTS = ['back', 'wait', 'skip'];

/** The chair without a model: the votes and the scouts, in order, and a verdict by fixed rules. */
function rulesDebate(p) {
  const lines = [];
  const backers = p.opinions.filter(o => o.vote > 0), against = p.opinions.filter(o => o.vote < 0);
  if (backers[0]) lines.push({ who: name(backers[0].key), text: backers[0].why });
  for (const o of against.slice(0, 2)) lines.push({ who: name(o.key), text: o.why });
  for (const o of backers.slice(1, 3)) lines.push({ who: name(o.key), text: o.why });
  for (const w of p.warnings) lines.push({ who: 'Scout', text: w.text });
  const bad = againstPick(p.warnings, p.side);
  const verdict = bad.some(w => w.severity === 2) ? 'skip' : 'wait';
  return { debate: lines, verdict, by: 'rules',
    reason: verdict === 'skip' ? 'A strong warning against it from the scouts.' : 'Enough support. The final check decides, once the line-ups are known.',
    watch: 'A regular missing from the ' + p.selection + ' XI, or the price drifting.' };
}

async function chairDebate(p, match, ctx, usage) {
  const known = facts(p, match, ctx), answer = await askJson(SYSTEM, known, { usage }), ok = factCheck(JSON.parse(known), { usage });
  const allowed = new Set([...p.opinions.map(o => name(o.key)), 'Scout', 'Chair']);
  if (!answer || !VERDICTS.includes(answer.verdict) || !Array.isArray(answer.debate)) return null;
  const debate = answer.debate.filter(l => l && allowed.has(l.who) && typeof l.text === 'string').slice(0, 8).map(l => ({ who: l.who, text: l.text.slice(0, 400) }));
  if (debate.length < 2) return null;
  // The verdict stands; words with something made up in them are left out, or said by the rules.
  const real = debate.filter(l => ok(l.text)), plain = rulesDebate(p), told = (text, most) => text && ok(text) ? String(text).slice(0, most) : null;
  return { debate: real.length >= 2 ? real : plain.debate, verdict: answer.verdict, by: 'groq',
    reason: told(answer.reason, 400) || { back: 'The chair backs it.', wait: 'The final check decides, once the line-ups are known.', skip: 'The chair is not convinced.' }[answer.verdict], watch: told(answer.watch, 300) || plain.watch };
}

/* ---------------------------------------------------------- meeting --- */

/**
 * The morning meeting (once a day). Returns the meeting, or null when it is not
 * time yet. ctx: { now, matches, models, standings, tips, readOptions }
 */
export async function holdDaily(state, ctx) {
  const d = dailyState(state), now = ctx.now, day = dayOf(now);
  if (!ctx.models || d.meetings[0]?.day === day || new Date(now).getUTCHours() < DAILY.meetHour) return null;
  const until = Date.parse(day + 'T00:00:00Z') + DAILY.days * DAY + (DAILY.meetHour + 3) * HOUR;    // 10:00 UTC, two days on
  const earlier = new Set(d.meetings.slice(0, 3).flatMap(m => m.picks.map(p => p.matchId)));
  const votes = weights(state);
  const view = { ...ctx, model: modelView(ctx.models) };
  const speakers = COUNCIL_KEYS.filter(k => !votes[k].muted);
  const debated = [];
  const pool = ctx.matches.filter(m => !earlier.has(m.id) && !m.resumed);
  for (const c of candidates(pool, ctx, { from: now + DAILY.finalTo + 15 * MIN, to: until, minPrice: DAILY.minPrice, maxPrice: DAILY.maxPrice })) {
    const opinions = speakers.map(key => ({ key, weight: votes[key].weight, ...opinion(key, c, view) }));
    const backers = opinions.filter(o => o.vote > 0), against = opinions.filter(o => o.vote < 0);
    if (backers.length < 2) continue;
    const yes = backers.reduce((s, o) => s + o.weight, 0), no = against.reduce((s, o) => s + o.weight, 0);
    const voices = opinions.filter(o => o.vote !== 0 && o.weight > 0);
    const total = voices.reduce((s, o) => s + o.weight, 0);
    const chance = total ? voices.reduce((s, o) => s + o.weight * (o.p ?? c.fair), 0) / total : c.fair;
    const value = chance * c.price - 1;
    const warnings = scoutReport(state, c.match).flags;
    const bad = againstPick(warnings, c.side);
    const carried = enoughBackers(c.match, backers, DAILY.minFor, { against, value, warnings: bad }) && yes >= 1.5 * no && value > DAILY.minValue && !bad.some(w => w.severity === 2);
    debated.push({ ...c, opinions, yes, no, chance, value, warnings, carried, score: (yes - no) / 3 + chance + 2 * value - 0.15 * bad.length });
  }
  const seen = new Set();
  const chosen = debated.sort((a, b) => b.score - a.score).filter(c => c.carried && !seen.has(c.match.id) && seen.add(c.match.id)).slice(0, DAILY.shortlist);
  const meeting = { day, heldAt: new Date(now).toISOString(), chair: groqReady() ? 'groq' : 'rules', discussed: debated.length,
    members: Object.entries(votes).map(([key, v]) => ({ key, weight: v.weight, muted: v.muted })),
    picks: [], tickets: { main: null, bomb: null }, notes: [] };
  for (const c of chosen) {
    const p = { id: crypto.randomUUID(), matchId: c.match.id, title: c.match.home_team + ' vs ' + c.match.away_team, competition: c.match.sport_title,
      kickoff: c.match.commence_time, side: c.side, selection: sideName(c.match, c.side), price: c.price, bookmaker: c.bookmaker,
      fair: r4(c.fair), chance: r4(c.chance), value: r4(c.value), yes: r2(c.yes), no: r2(c.no),
      opinions: c.opinions.filter(o => o.vote !== 0).map(o => ({ key: o.key, vote: o.vote, why: o.why, weight: r2(o.weight), ...(Number.isFinite(o.p) ? { p: r4(o.p) } : {}) })),
      warnings: c.warnings.map(({ kind, side, against, severity, text, lab }) => ({ kind, side, against, severity, text, lab })), final: null, result: null };
    Object.assign(p, (await chairDebate(p, c.match, ctx, d.ai)) || rulesDebate(p));
    meeting.picks.push(p);
  }
  if (meeting.picks.some(p => p.by === 'rules') && meeting.chair === 'groq') meeting.chairNote = 'The thinking chair was not available for every pick (' + (d.ai.lastError || 'free limit reached') + '); fixed rules filled in.';
  d.meetings.unshift(meeting);
  d.meetings = d.meetings.slice(0, 21);
  log.info('Daily council: ' + debated.length + ' picks debated, ' + meeting.picks.length + ' shortlisted (' + meeting.chair + ')');
  return meeting;
}

/* ------------------------------------------------------ final check --- */

function currentPrice(match, side, ctx) {
  const options = ctx.readOptions(match, ctx.now, { includeExtra: true }).filter(o => o.market === 'h2h' && o.side === side);
  if (!options.length) return null;
  const main = options.filter(o => !/exchange/i.test(o.bookmaker)).sort((a, b) => b.price - a.price)[0] || options[0];
  return { price: main.price, bookmaker: main.bookmaker, fair: options.reduce((s, o) => s + o.fair, 0) / options.length };
}

function leg(p, match, now, price) {
  return { competition: p.competition, matchId: p.matchId, matchDate: p.kickoff, teams: [match.home_team, match.away_team], matchTitle: p.title,
    bookmaker: now.bookmaker, market: 'h2h', selection: p.selection, side: p.side, price: now.price, openingPrice: now.price,
    marketProbability: r4(now.fair), probability: r4(price), rationale: 'Daily council, weighted vote ' + p.yes + ' for, ' + p.no + ' against' };
}

function ticket(tier, legs, stake, day, now, votes = null) {
  const odds = Number(legs.reduce((x, l) => x * l.price, 1).toFixed(2));
  const chance = legs.reduce((x, l) => x * l.probability, 1);
  return { id: crypto.randomUUID(), autoRun: true, source: 'daily', strategy: 'daily', tier, dailyDay: day, currency: 'RON', status: 'pending',
    datePlaced: new Date(now).toISOString(), matchDate: legs.map(l => l.matchDate).sort()[0],
    stake, ...(votes ? { stakeVotes: votes } : {}), totalOdds: odds, potentialReturn: Math.floor(stake * 100 * odds) / 100,
    rationale: (tier === 'single' ? 'Daily council single' : tier === 'main' ? 'Daily council ticket' : 'Daily council long shot') + ' · ' + legs.length +
      (legs.length > 1 ? ' picks' : ' pick') + ' at ' + odds.toFixed(2) + ' · about ' + pct(chance) + ' by the council’s own estimate', selections: legs };
}

/** Best combination for a ticket that includes `first` (the match being checked now). */
function combine(first, others, rule) {
  let best = null, bestScore = -Infinity;
  const extend = (legs, start) => {
    const odds = legs.reduce((x, l) => x * l.price, 1);
    if (odds > rule.maxOdds) return;
    if (legs.length >= rule.minLegs && odds >= rule.minOdds) {
      const score = legs.reduce((s, l) => s + Math.log(l.probability * l.price), 0) - 0.3 * Math.abs(Math.log(odds / rule.target));
      if (score > bestScore) { best = legs; bestScore = score; }
    }
    if (legs.length === rule.maxLegs) return;
    for (let i = start; i < others.length; i++) extend([...legs, others[i]], i + 1);
  };
  extend([first], 0);
  return best;
}

/**
 * Every pass: the final check of each shortlisted pick whose kick-off is near.
 * Places the bets that pass and returns them.
 */
export async function finalChecks(state, ctx) {
  const d = dailyState(state), now = ctx.now, placed = [];
  const byId = new Map(ctx.matches.map(m => [m.id, m]));
  const lineupsIn = id => Boolean(scoutState(state).lineups[id]?.home);
  for (const meeting of d.meetings.slice(0, 3)) for (const p of meeting.picks) {
    if (p.final || !['back', 'wait'].includes(p.verdict)) continue;
    const left = Date.parse(p.kickoff) - now;
    if (left > DAILY.finalFrom) continue;
    const at = new Date(now).toISOString();
    if (left < 3 * MIN) { p.final = { at, decision: 'missed', reason: 'No engine pass in time before kick-off.' }; continue; }
    if (left > DAILY.finalTo && !lineupsIn(p.matchId)) continue;       // wait for the line-ups while there is time
    const match = byId.get(p.matchId);
    if (!match || (match.statusName && match.statusName !== 'STATUS_SCHEDULED') || match.resumed) { p.final = { at, decision: 'skip', reason: 'The match is no longer on the schedule.' }; continue; }
    const quote = currentPrice(match, p.side, ctx);
    if (!quote) { p.final = { at, decision: 'skip', reason: 'No price any more.' }; continue; }
    const shift = quote.fair - p.fair;
    const chance = Math.min(0.97, Math.max(0.02, p.chance + shift));    // the market's move counts as news
    const value = chance * quote.price - 1;
    const report = scoutReport(state, match);
    const known = new Set(p.warnings.map(w => w.kind + w.side));
    const fresh = report.flags.filter(f => !known.has(f.kind + f.side));
    const bad = againstPick(fresh, p.side);
    const final = { at, price: quote.price, chance: r4(chance), value: r4(value), shift: r4(shift), lineup: report.lineup,
      warnings: fresh.map(f => ({ kind: f.kind, side: f.side, against: f.against, severity: f.severity, text: f.text })) };
    let decision = null, reason = '', by = 'rules';
    if (bad.some(f => f.kind === 'lineup' && f.severity === 2)) { decision = 'skip'; reason = 'Too many regulars missing: ' + bad.find(f => f.kind === 'lineup').text; }
    else if (shift <= -DAILY.driftStop) { decision = 'skip'; reason = 'The market moved ' + Math.round(-shift * 100) + ' points against it since the meeting.'; }
    else if (value <= DAILY.minValue) { decision = 'skip'; reason = 'At ' + quote.price.toFixed(2) + ' the value is gone (' + r2(1 + value) + ' back per RON).'; }
    else if (quote.price < DAILY.minPrice || quote.price > DAILY.maxPrice) { decision = 'skip'; reason = 'The price left the council’s range.'; }
    else if (groqReady() && (p.verdict === 'wait' || bad.length)) {
      const known = {
        pick: p.selection + ' to win (' + p.title + ')', morning: { verdict: p.verdict, reason: p.reason, watch: p.watch, price: p.price, councilChance: pct(p.chance) },
        now: { price: quote.price, chanceThePriceNeeds: pct(1 / quote.price), councilChance: pct(chance), marketMoveSinceMeeting: (shift >= 0 ? '+' : '') + Math.round(shift * 1000) / 10 + ' points' },
        lineups: report.lineup ? { [match.home_team]: report.lineup.home, [match.away_team]: report.lineup.away } : 'not published yet',
        newWarnings: fresh.map(f => f.text),
      };
      const answer = await askJson(FINAL, JSON.stringify(known), { usage: d.ai, maxTokens: 700 });
      if (answer && ['back', 'skip'].includes(answer.decision)) {
        decision = answer.decision; by = 'groq';
        reason = answer.reason && factCheck(known, { usage: d.ai })(answer.reason) ? String(answer.reason).slice(0, 400) : decision === 'back' ? 'The chair keeps the morning’s view.' : 'The chair is no longer convinced.';
      }
    }
    if (!decision) {
      decision = bad.length ? 'skip' : 'back';
      reason = bad.length ? 'New warning: ' + bad[0].text : 'Nothing new against it' + (report.lineup ? ' in the line-ups' : '') + ' and the price still fits.';
    }
    p.final = { ...final, decision, reason, by };
    if (decision !== 'back') continue;
    const mine = leg(p, match, quote, chance);
    const money = cash(state);
    // The AIs vote on the share of the wallet (older picks without weights fall back to the fixed share).
    const asLeg = (o, l) => ({ opinions: (o.opinions || []).map(x => ({ ...x, weight: x.weight ?? 0 })), fair: l.marketProbability, chance: l.probability });
    const sv = stakeVote([asLeg(p, mine)], mine.price, DAILY.single.shares, { step: 0.001 });
    const share = sv.votes.length ? sv.stake : DAILY.single.share;
    const stake = r2(Math.max(DAILY.single.min, money * share));
    const singleVotes = sv.votes.map(v => ({ key: v.key, stake: r2(Math.max(DAILY.single.min, money * v.stake)) }));
    if (money >= stake) { const t = ticket('single', [mine], stake, meeting.day, now, singleVotes); state.tickets.unshift(t); placed.push(t); p.ticketIds = [t.id]; }
    // The day's tickets, built from this match and the shortlisted matches still to come.
    const later = meeting.picks.filter(o => o !== p && !o.final && ['back', 'wait'].includes(o.verdict) && Date.parse(o.kickoff) - now > DAILY.finalTo).map(o => {
      const m = byId.get(o.matchId), q = m && currentPrice(m, o.side, ctx);
      if (!q || q.fair - o.fair <= -DAILY.driftStop) return null;
      const c = Math.min(0.97, Math.max(0.02, o.chance + q.fair - o.fair));
      return c * q.price - 1 > DAILY.minValue ? leg(o, m, q, c) : null;
    }).filter(Boolean);
    for (const tier of ['main', 'bomb']) {
      if (meeting.tickets[tier]) continue;
      const rule = DAILY[tier];
      const legs = combine(mine, later, rule);
      if (!legs) continue;
      const pickOf = new Map(meeting.picks.map(o => [o.matchId, o]));
      const odds = legs.reduce((x, l) => x * l.price, 1);
      const sv = stakeVote(legs.map(l => asLeg(pickOf.get(l.matchId), l)), odds, rule.stakes);
      const stake = sv.votes.length ? sv.stake : rule.stake;
      if (cash(state) < stake) continue;
      const t = ticket(tier, legs, stake, meeting.day, now, sv.votes);
      state.tickets.unshift(t); placed.push(t);
      meeting.tickets[tier] = t.id;
    }
  }
  return placed;
}

/* ----------------------------------------------------------- record --- */

/** After the games: every shortlisted pick gets its score, bet or not (once an hour at most). */
export async function dailyResults(state, now = Date.now()) {
  const d = dailyState(state);
  const open = d.meetings.flatMap(m => m.picks.map(p => ({ m, p }))).filter(({ p }) => !p.result && Date.parse(p.kickoff) < now - 2.5 * HOUR);
  if (!open.length || now - (d.lastResults || 0) < HOUR) return;
  d.lastResults = now;
  const days = new Set();
  for (const { p } of open) for (const delta of [-1, 0, 1]) days.add(new Date(Date.parse(p.kickoff) + delta * DAY).toISOString().slice(0, 10).replaceAll('-', ''));
  const { results, checked } = await getResults([...days]);
  for (const { m, p } of open) {
    const r = results[p.matchId];
    if (!r) { if (now - Date.parse(p.kickoff) > 3 * DAY && checked.size === days.size) p.result = { void: true }; continue; }
    if (r.void) { p.result = { void: true }; continue; }
    const won = p.side === 'home' ? r.homeScore > r.awayScore : r.awayScore > r.homeScore;
    p.result = { won, score: r.homeScore + '–' + r.awayScore };
    const call = p.final?.decision === 'back' ? 'We bet on it.' : p.final?.decision === 'skip' ? 'Stopped at the final check.' : p.verdict === 'skip' ? 'The chair said skip.' : 'Not bet.';
    m.notes.push({ at: new Date(now).toISOString(), text: 'Full time: ' + p.title.replace(' vs ', ' ' + p.result.score + ' ') + '. ' + p.selection + (won ? ' won. ' : ' did not win. ') + call });
  }
}
