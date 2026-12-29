// The 24/7 loop: settle tickets, record closing prices, refit models, run the AIs.
import { AIS, STARTING_BALANCE, COUNCIL_KEYS } from '../src/services/aiCatalog.js';
import { builderPrice, grade, oddsWithoutVoid } from '../src/services/practice.js';
import { jointMarket } from '../src/services/jointMarket.js';
import { parseSlipText } from '../src/services/copySlip.js';
import { AI, readOptions } from './ai/strategies.js';
import { ELO, buildModels, marketProbability, predict } from './ai/ratings.js';
import { config } from './config.js';
import { feedStatus, findPrice, getCopyFixtures, getHalfTime, getHistory, getLaterFixtures, getMatches, getResults, getTsdbResults, isTsdb } from './feed.js';
import { explainTicket } from '../src/services/explainTicket.js';
import { getStandings, knownStandings } from './standings.js';
import { HALF_TIME_MARKETS, decidingGoal } from '../src/services/legRules.js';
import { log } from './log.js';
import { notifyChanges, sendReport } from './notify.js';
import { testTick } from './testPeriod.js';
import { applyTopUps } from './topups.js';
import { applyMyBets } from './myBets.js';
import { readMyFilms } from './myFilms.js';
import { composeMessage, messageResults, messagesOf, messageText, sentRecord } from './messages.js';
import { activeAdvice, activeTeachers, coach, school, teach } from './ai/rationmeal.js';
import { readTips } from './tips.js';
import { councilUpdates, holdCouncil } from './council.js';
import { dailyResults, dailyState, finalChecks, holdDaily } from './daily.js';
import { postMortem, recordPrices, scoutLineups, scoutReport, scoutState } from './scouts.js';
import { probeApiFootball, scoutInjuries } from './injuries.js';
import LAB from './ai/signals.json' with { type: 'json' };
import { backup, readJson, writeJson } from './store.js';
import { applyTactic, inSecond, leaguePublic, leagueTick } from './league.js';
import { socialPublic, socialTick } from './social.js';
import { chatPublic, chatState, chatTick, chatWaiting, ownerAction } from './chatroom.js';
import { syndicatesPublic, syndicateTick } from './syndicates.js';
import { alchemistTick, alchemyPublic, playing } from './alchemist.js';
import { seasonGames } from './ai/alchemist.js';
import { researchPublic, researchTick } from './research.js';
import { rarePublic, rareResults, rareTick } from './rare.js';
import { availableFunds } from '../src/services/practice.js';
import { alive, nurseryPublic, registerNewborns } from './nursery.js';
import { bred } from './ai/bred.js';
import { LADDERS, ladderAt } from './ai/ladder.js';
import { firstHalfOf, firstHalfPrices } from './firstHalfPrices.js';
import { rememberBreak, secondHalfPrices } from './secondHalfPrices.js';
import { secondHalfBets } from './ai/secondHalf.js';
import { correctExtended, correctionReport } from './corrections.js';
import { gamePublic, gameState, openWeek, settleGame, submitPicks } from './game.js';

// Tickets of the two hidden councils and of the syndicates (fun page): never on the normal dashboard or in the normal notifications.
const HIDDEN = new Set(['council', 'daily', 'syndicate']);

const MINUTE = 60000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
const SCAN_EVERY = 5 * MINUTE;
const REFIT_EVERY = 6 * HOUR;

export const state = load();
let models = null;
let modelInfo = { status: 'pending' };
let fitting = false;
let busy = false;
let lastFit = 0;

function load() {
  const s = readJson('state.json', null) || { version: 2, tickets: [], settings: {} };
  s.ais ||= {};
  registerNewborns(s.nursery?.born || []);   // newborn AIs (nursery.js) join the catalog before their wallets are checked
  for (const key of [...Object.keys(AIS), 'manual']) {
    s.ais[key] = { season: 1, deposit: STARTING_BALANCE * 100, enabled: true, lastScan: 0, note: '', ...s.ais[key] };
  }
  s.engine ||= {};
  s.settings ||= {};
  return s;
}

let saveTimer = null;
export function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { writeJson('state.json', state); backup('state.json'); }
    catch (error) { log.error('Saving state failed: ' + error.message); }
  }, 250);
}
export function flush() { clearTimeout(saveTimer); writeJson('state.json', state); }

export const walletTickets = key =>
  state.tickets.filter(t => (key === 'manual' ? t.source === 'manual' : t.source === 'ai' && t.strategy === key) &&
    (t.season || 1) === state.ais[key].season);

/** The hidden AI council: its meetings and its tickets. Published only encrypted with COUNCIL_CODE. */
export function councilData(now = Date.now()) {
  // Every AI's settled profit over the last seven days, for the council's weekly film.
  const since = now - 7 * 86400000, week = new Map();
  for (const t of state.tickets) {
    if (t.source !== 'ai' || !['won', 'lost', 'void'].includes(t.status) || !(Date.parse(t.settledAt) >= since)) continue;
    const r = week.get(t.strategy) || { key: t.strategy, profit: 0, settled: 0, won: 0 };
    r.profit += t.status === 'won' ? t.potentialReturn - t.stake : t.status === 'lost' ? -t.stake : 0;
    r.settled++; if (t.status === 'won') r.won++;
    week.set(t.strategy, r);
  }
  const scouts = scoutState(state), daily = dailyState(state);
  return { daily: { deposit: daily.deposit, meetings: daily.meetings.slice(0, 14), chairReady: Boolean(config.groqKey), ai: { day: daily.ai.day, calls: daily.ai.calls, tokens: daily.ai.tokens || 0, lastError: daily.ai.lastError || null },
      tickets: state.tickets.filter(t => t.source === 'daily'), messages: messagesOf(state).slice(0, 30) },
    rationmeal: { ...(state.rationmeal || {}), tickets: state.tickets.filter(t => t.strategy === 'rationmeal').slice(0, 30) },
    scouts: { postmortems: scouts.postmortems, ledger: scouts.ledger, lab: LAB },
    council: state.council || null,
    // Awards night (frozen when the league starts): the film workflow makes its film once.
    awards: state.league?.awards ? { ...state.league.awards, names: Object.fromEntries(Object.entries(AIS).map(([k, v]) => [k, v.name])) } : null,
    // One awards night per league season; each gets its film once.
    seasonAwards: (state.league?.seasonAwards || []).slice(0, 2).map(a => ({ ...a, names: Object.fromEntries(Object.entries(AIS).map(([k, v]) => [k, v.name])) })),
    aiWeek: [...week.values()].map(r => ({ ...r, profit: Math.round(r.profit * 100) / 100 })),
    tickets: state.tickets.filter(t => t.source === 'council').map(({ selections, ...t }) => ({ ...t, selections: selections.map(({ jointModel, ...s }) => s) })) };
}

/** Each council AI's tickets of its current season, for RATIONMEAL's school. */
const classRows = () => COUNCIL_KEYS.map(key => ({ key, tickets: state.tickets.filter(t => t.source === 'ai' && t.strategy === key && (t.season || 1) === (state.ais[key]?.season || 1)) }));

/**
 * The council's weekly bets for the Chair's card (the owner asked for them on the dashboard, 13 Dec 2026).
 * Only the tickets and the wallet: the votes, the debate and the daily council stay on the council page.
 */
export function chairPublic(s) {
  return { deposit: (s.council?.deposit || 20000) / 100, week: s.council?.meetings?.[0]?.week || null,
    tickets: s.tickets.filter(t => t.source === 'council').map(({ selections, ...t }) => ({ ...t, selections: selections.map(({ jointModel, ...x }) => x) })) };
}

/** What the dashboard reads (no internal fields). */
export function publicState() {
  return {
    ais: Object.fromEntries(Object.entries(state.ais).map(([key, v]) =>
      [key, { season: v.season, deposit: v.deposit, enabled: v.enabled, lastScan: v.lastScan, note: v.note, topUps: v.topUps }])),
    tickets: state.tickets.filter(t => !HIDDEN.has(t.source)).map(({ selections, ...t }) => ({ ...t, selections: selections.map(({ jointModel, ...s }) => s) })),
    settings: state.settings,
    copyLog: state.copyLog || [],
    myFilms: readMyFilms().map(({ id, title, file, key, bytes, added }) => ({ id, title, file, key, bytes, added })),
    engine: engineStatus(),
    feed: feedStatus(),
    oddsApi: Boolean(config.oddsApiKey),
    test: state.test || null,
    standings: knownStandings(),
    league: leaguePublic(state),
    social: { ...socialPublic(state), ...chatPublic(state), syndicates: syndicatesPublic(state) },
    nursery: nurseryPublic(state),
    game: gamePublic(state),
    chair: chairPublic(state),
    research: researchPublic(state),
    alchemy: alchemyPublic(state),
    rare: rarePublic(state),
  };
}

/**
 * Model numbers for the match page: Elo win/draw/loss and ratings, Poisson
 * expected goals, a 6x6 score matrix and derived markets, and recent form.
 */
export function matchInsights(matches) {
  const out = {};
  // The scouts' report, also for matches without model numbers.
  for (const m of matches) {
    if (Date.parse(m.commence_time) < Date.now() - 3 * HOUR) continue;
    const scout = scoutReport(state, m);
    if (scout.move || scout.lineup || scout.rest) out[m.id] = { scout };
  }
  if (!models) return out;
  const r4 = v => Math.round(v * 10000) / 10000;
  const names = new Map(matches.flatMap(m => [[m.homeId, m.home_team], [m.awayId, m.away_team]]));
  const form = id => (models.form.get(id) || []).map(g => ({ ...g, opp: names.get(g.opp) || null,
    res: g.gf > g.ga ? 'W' : g.gf < g.ga ? 'L' : 'D' }));
  for (const m of matches) {
    if (Date.parse(m.commence_time) < Date.now() - 3 * HOUR || !m.homeId) continue;
    const p = predict(models, m);
    if (!p) continue;
    const ins = { ...out[m.id], form: { home: form(m.homeId), away: form(m.awayId) } };
    // What the conclave needs to rebuild REBORN's form check in the browser: last 5 overall and at this venue (no friendlies, max 100 days old).
    const recent = list => (list || []).filter(g => Date.now() - g.date <= 100 * DAY);
    const sum = list => { const g = recent(list); return { n: g.length, won: g.filter(x => x.gf > x.ga).length, diff: g.reduce((t, x) => t + x.gf - x.ga, 0),
      points: g.reduce((t, x) => t + (x.gf > x.ga ? 3 : x.gf === x.ga ? 1 : 0), 0) }; };
    const rec = id => models.records?.get(id);
    ins.facts = { homeLeague: [models.homeLeague?.get(m.homeId) || null, models.homeLeague?.get(m.awayId) || null],
      home: { last: sum(rec(m.homeId)?.last), venue: sum(rec(m.homeId)?.home) }, away: { last: sum(rec(m.awayId)?.last), venue: sum(rec(m.awayId)?.away) } };
    if (p.elo) ins.elo = { home: r4(p.elo.home), draw: r4(p.elo.draw), away: r4(p.elo.away), homeAdvantage: ELO.home,
      homeRating: Math.round(models.elo.ratings.get(m.homeId)), awayRating: Math.round(models.elo.ratings.get(m.awayId)),
      homeGames: models.elo.games.get(m.homeId) || 0, awayGames: models.elo.games.get(m.awayId) || 0 };
    if (p.poisson) {
      const mx = p.poisson.matrix;
      const q = o => r4(marketProbability(mx, o));
      let btts = 0;
      for (let h = 1; h < mx.length; h++) for (let a = 1; a < mx[h].length; a++) btts += mx[h][a];
      ins.poisson = { homeGoals: r4(p.poisson.homeRate), awayGoals: r4(p.poisson.awayRate),
        home: q({ market: 'h2h', side: 'home' }), draw: q({ market: 'h2h', side: 'draw' }), away: q({ market: 'h2h', side: 'away' }),
        over15: q({ market: 'total', side: 'over', line: 1.5 }), over25: q({ market: 'total', side: 'over', line: 2.5 }),
        over35: q({ market: 'total', side: 'over', line: 3.5 }), btts: r4(btts),
        matrix: mx.slice(0, 6).map(row => row.slice(0, 6).map(r4)) };
    }
    out[m.id] = ins;
  }
  return out;
}

export const engineStatus = () => ({ lastTick: state.engine.lastTick || null, error: state.engine.error || null, models: modelInfo });

/* ------------------------------------------------------------ settling --- */

const ymd = ms => new Date(ms).toISOString().slice(0, 10).replaceAll('-', '');

export async function settle(now) {
  const open = state.tickets.filter(t => t.status === 'pending');
  const days = new Set();
  for (const ticket of open) for (const leg of ticket.selections) {
    const start = Date.parse(leg.matchDate || ticket.matchDate || ticket.datePlaced);
    if (!Number.isFinite(start) || start > now) continue;
    // The provider groups games by US date; include the neighbouring days.
    for (const delta of [-1, 0, 1]) days.add(ymd(start + delta * DAY));
  }
  if (!days.size) return [];
  const { results, checked } = await getResults([...days], new Set(open.flatMap(t => t.selections.map(leg => leg.matchId))));
  // Romanian Liga 1 legs from copied tickets settle on TheSportsDB scores.
  const tsdbDays = new Set();
  for (const ticket of open) for (const leg of ticket.selections) {
    const start = Date.parse(leg.matchDate);
    if (isTsdb(leg.matchId) && start <= now) for (const delta of [-1, 0, 1]) tsdbDays.add(ymd(start + delta * DAY));
  }
  const tsdb = tsdbDays.size ? await getTsdbResults([...tsdbDays]) : { results: {}, checked: new Set() };
  Object.assign(results, tsdb.results);
  // Bets placed during a match keep the minute of the goal that decided them (a goal right after the bet is a refund).
  for (const ticket of open) for (const leg of ticket.selections) { const goal = leg.live && decidingGoal(leg, results[leg.matchId]?.goals); if (Number.isFinite(goal)) leg.firstGoal = goal; }
  // Half-time picks: fetch the half-time score once the final score is in, and keep it on the leg.
  for (const ticket of open) for (const leg of ticket.selections) {
    if (!HALF_TIME_MARKETS.has(leg.market) || leg.halfTime || !results[leg.matchId] || results[leg.matchId].void) continue;
    const half = await getHalfTime(leg.matchId);
    // The page can lag behind the final score: "unknown" (a refund) only after a few hours.
    if (half || (half === null && now - Date.parse(leg.matchDate || ticket.matchDate) > 6 * 3600000)) leg.halfTime = half ? half[0] + '–' + half[1] : 'unknown';
  }
  const changed = [];
  for (const ticket of state.tickets) {
    if (ticket.status !== 'pending') continue;
    const known = { ...results };
    // A game still without a result three days after kickoff was postponed, so
    // the leg is refunded. Only when its days were really checked: a failed
    // download (PC offline, feed down) must never refund a bet.
    for (const leg of ticket.selections) {
      const start = Date.parse(leg.matchDate || ticket.matchDate);
      const seen = isTsdb(leg.matchId) ? tsdb.checked : checked;
      const daysChecked = [-1, 0, 1].every(delta => seen.has(ymd(start + delta * DAY)));
      if (!known[leg.matchId] && now - start > 3 * DAY && daysChecked) known[leg.matchId] = { void: true };
      if (leg.halfTime && known[leg.matchId] && !known[leg.matchId].void) {
        const ht = leg.halfTime === 'unknown' ? [null, null] : leg.halfTime.split('–').map(Number);
        known[leg.matchId] = { ...known[leg.matchId], htHome: ht[0], htAway: ht[1] };
      }
    }
    // Council tickets keep each finished score right away, so the chair can report match by match.
    if (ticket.source === 'council') for (const leg of ticket.selections) {
      const r = known[leg.matchId];
      if (r && !r.void && Number.isFinite(r.homeScore)) leg.result = r.homeScore + '–' + r.awayScore;
    }
    const status = grade(ticket, known);
    if (status !== 'pending') {
      ticket.status = status;
      ticket.settledAt = new Date(now).toISOString();
      if (status === 'won' && ticket.selections.some(leg => known[leg.matchId]?.void)) {
        const odds = oddsWithoutVoid(ticket, known);
        ticket.originalOdds = ticket.totalOdds;
        ticket.originalReturn = ticket.potentialReturn;
        ticket.totalOdds = odds;
        ticket.potentialReturn = Math.round(ticket.stake * odds * 100) / 100;
      }
      for (const leg of ticket.selections) {
        const r = known[leg.matchId];
        if (r && !r.void) leg.result = r.homeScore + '–' + r.awayScore;
        else if (r?.void) leg.result = 'cancelled';
      }
      changed.push(ticket);
    }
  }
  return changed;
}

/** Keep updating the price of each open leg until kickoff; the last one is the closing price. */
function trackClosingPrices(matches, now) {
  const byId = new Map(matches.map(m => [m.id, m]));
  for (const ticket of state.tickets) {
    if (ticket.status !== 'pending') continue;
    for (const leg of ticket.selections) {
      if (Date.parse(leg.matchDate) <= now) continue;
      const match = byId.get(leg.matchId);
      if (!match || (match.statusName && match.statusName !== 'STATUS_SCHEDULED')) continue;
      const price = findPrice(match, leg);
      if (price) { leg.closingPrice = price; leg.closingAt = new Date(now).toISOString(); }
    }
  }
}

/* -------------------------------------------------------------- models --- */

export async function refit() {
  if (fitting) return;
  fitting = true;
  try {
    modelInfo = { ...modelInfo, status: models ? 'refreshing' : 'learning' };
    const { results, fetched } = await getHistory();
    const started = Date.now();
    models = buildModels(results);
    models.lab = seasonGames(results);   // league form as the Alchemist's old seasons count it
    lastFit = Date.now();
    modelInfo = { status: 'ready', fittedAt: lastFit, results: results.length, downloadedDays: fetched,
      teams: models.elo.ratings.size, leagues: models.leagues.size, curve: models.elo.curve,
      seconds: Math.round((Date.now() - started) / 100) / 10 };
    log.info('Models fitted: ' + results.length + ' results, ' + models.leagues.size + ' leagues, ' + models.elo.ratings.size + ' teams');
  } catch (error) {
    modelInfo = { ...modelInfo, status: models ? 'ready' : 'failed', error: error.message };
    log.error('Model fit failed: ' + error.message);
  } finally { fitting = false; }
}

/* --------------------------------------------------------------- tick --- */

/** League news on the phone: one message per pass with the new events (joined, up, down, retired, born, new season). */
const LOUD = new Set(['joined', 'promoted', 'relegated', 'retired', 'born', 'season', 'spared', 'awards']);
async function tellLeague(state) {
  const lg = state.league;
  if (!lg?.events?.length) return;
  if (!lg.toldAt) { lg.toldAt = lg.events[0].at; return; }   // first time: no backlog
  const fresh = lg.events.filter(e => e.at > lg.toldAt && LOUD.has(e.kind)).reverse();
  lg.toldAt = lg.events[0].at;
  if (fresh.length) await sendReport('League news', fresh.map(e => e.text).join('\n'), undefined, 3, '/fun?tab=paddock').catch(() => {});
}

const ticketOwner = t => t.source === 'manual' ? 'You' : t.source === 'syndicate' ? 'Syndicate' : ['council', 'daily'].includes(t.source) ? 'The council' : AIS[t.strategy]?.name || t.strategy;
/** Runs until its work is done, once: tickets refunded by mistake after extra time or penalties (corrections.js). */
async function correctRefunds(now) {
  const done = await correctExtended(state, { now, results: getResults, halfTime: getHalfTime });
  if (!done) return;
  log.info('Old refunds checked: ' + done.tickets.length + ' tickets and ' + done.picks + ' council picks corrected');
  const report = correctionReport(done, ticketOwner);
  if (report) await sendReport(report.title, report.body, undefined, 3, '/ai-tickets').catch(() => {});
}

export async function tick({ force = false } = {}) {
  if (busy) return;
  busy = true;
  const now = Date.now();
  const settled = [], placed = [], councilNews = [];
  try {
    if (!fitting && now - lastFit > REFIT_EVERY) refit();
    settled.push(...await settle(now));
    if (settled.length) log.info('Settled ' + settled.length + ' tickets');
    try { await correctRefunds(now); } catch (error) { log.error('Correcting old refunds failed: ' + error.stack); }
    try { councilUpdates(state, now); } catch (error) { log.error('Council updates failed: ' + error.stack); }
    let matches;
    try {
      matches = await getMatches({ force: true });
      state.engine.error = null;
    } catch (error) {
      state.engine.error = 'Fixture feed unavailable · retrying every minute';
      log.warn('Feed error: ' + error.message);
      return;
    }
    trackClosingPrices(matches, Date.now());
    const inTest = await testTick({ state, now: Date.now(), newSeason, walletTickets });
    // After the test the league takes over (league.js): two divisions, four-week seasons.
    const betting = leagueTick(state, { now: Date.now(), newSeason }) || inTest;
    await tellLeague(state);
    applyTopUps(state, { now: Date.now() });
    applyMyBets(state);
    const standings = await getStandings().catch(() => ({}));
    // Days 3-11, only for 60/10 REBORN; the other AIs keep their own window.
    const later = betting ? await getLaterFixtures() : [];
    // Newborn AIs bet with the generic strategy their traits describe; retired ones stop.
    for (const b of state.nursery?.born || []) { if (b.retired) delete AI[b.key]; else AI[b.key] ||= { run: bred(b.genome, b.key) }; }
    // Real first-half prices, only when one of the two AIs that use them is about to look.
    let firstHalf;
    if (['earlyGoal', 'liveGoal'].some(key => state.ais[key].enabled && (force || Date.now() - state.ais[key].lastScan >= SCAN_EVERY))) {
      try { firstHalf = await firstHalfPrices(state, matches, { now: Date.now(), taken: key => new Set(walletTickets(key).flatMap(t => t.selections.map(s => s.matchId))) }); }
      catch (error) { log.error('First-half prices failed: ' + error.stack); }
    }
    // The shots at half-time are kept on every pass; live prices are asked for only when Live Goal is about to look.
    let secondHalf;
    try {
      if (!state.ais.liveGoal.enabled || (!force && Date.now() - state.ais.liveGoal.lastScan < SCAN_EVERY)) rememberBreak(state, matches, Date.now());
      else secondHalf = await secondHalfPrices(state, matches, { now: Date.now(), taken: secondHalfBets(walletTickets('liveGoal')) });
    } catch (error) { log.error('Second-half prices failed: ' + error.stack); }
    for (const [key, ai] of Object.entries(AI)) {
      const wallet = state.ais[key];
      // The AIs that joined straight in the second division were not in the test: they do not wait for its last tickets.
      if (!betting && !AIS[key]?.secondDivision) { wallet.note = 'Test period finished · no new bets. Final results are on the leaderboard.'; continue; }
      if (!wallet.enabled || (!force && Date.now() - wallet.lastScan < SCAN_EVERY)) continue;
      if (['elo', 'poisson', 'reborn', 'rebornScaled', 'rebornPlus'].includes(key) && !models) { wallet.note = 'Learning team ratings from past results…'; continue; }
      try {
        const own = { deposit: wallet.deposit, tickets: walletTickets(key) };
        const tickets = applyTactic(state, key, ai.run(own, matches, { now: Date.now(), models, later, standings, firstHalf, secondHalf, tips: key === 'tester' ? readTips() : undefined, ...(key === 'alchemist' ? { strategies: playing(state) } : {}),
          ...(key === 'rationmeal' ? { messages: messagesOf(state), lessons: teach(state), advice: (coach(state), activeAdvice(state.rationmeal)), teachers: (school(state, Date.now(), { rows: classRows(), messages: messagesOf(state) }), activeTeachers(state.rationmeal)), sitting: dailyState(state).meetings[0] || null } : {}) }), availableFunds(own) / 100)
          .map(t => ({ ...t, season: wallet.season, explanation: explainTicket(t) }));
        wallet.lastScan = Date.now();
        state.tickets.unshift(...tickets);
        placed.push(...tickets);
        wallet.note = tickets.length
          ? 'Placed ' + tickets.length + ' ticket' + (tickets.length > 1 ? 's' : '') + ' at ' + new Date().toISOString().slice(11, 16) + ' UTC'
          : noBetNote(key, matches);
        if (tickets.length) log.info(AIS[key].name + ' placed ' + tickets.length + ' tickets');
      } catch (error) {
        wallet.note = 'Scan failed: ' + error.message;
        log.error(key + ' scan failed: ' + error.stack);
      }
    }
    // Once a week the AIs meet as a council (hidden; see council.js).
    if (betting && models) {
      try {
        const ids = new Set(matches.map(m => m.id));
        const met = await holdCouncil(state, { now: Date.now(), matches: [...matches, ...later.filter(m => !ids.has(m.id))], models, standings, tips: readTips(), readOptions, usage: dailyState(state).ai });
        if (met.length) { log.info('The council placed ' + met.length + ' ticket(s)'); councilNews.push(['AI council', 'The AI council has met and placed its bet for this week. Tap to see the picks.', '/chair']); }
      } catch (error) { log.error('Council failed: ' + error.stack); }
    }
    // The scouts and the daily council (hidden; see scouts.js and daily.js). They run after the test period too.
    try {
      recordPrices(state, matches, { now: Date.now(), models });
      const daily = dailyState(state);
      const first = daily.meetings.slice(0, 2).flatMap(m => m.picks.filter(p => !p.final).map(p => p.matchId));
      await scoutLineups(state, matches, { now: Date.now(), first });
      await scoutInjuries(state, { key: config.apiFootballKey, now: Date.now() });
      await probeApiFootball(state, { key: config.apiFootballKey, now: Date.now() });
      const ctx = { now: Date.now(), matches, models, standings, tips: readTips(), readOptions };
      const sitting = models ? await holdDaily(state, ctx) : null;
      // After the sitting the council may write to the owner (the full bet goes to his phone, his choice).
      const message = sitting && composeMessage(state, sitting, { now: Date.now() });
      if (message?.verdict === 'sent') await sendReport('A message from the AI council', messageText(message, sentRecord(state)), undefined, 4, '/fun?room=council').catch(() => {});
      const bets = await finalChecks(state, { ...ctx, now: Date.now() });
      if (bets.length) {
        log.info('The daily council placed ' + bets.length + ' bet(s)');
        const today = new Date().toISOString().slice(0, 10);
        if (daily.notified !== today) { daily.notified = today; councilNews.push(['AI council', 'The daily council placed its first bets of the day. Details on the council page.', '/council?tab=daily']); }
      }
      await dailyResults(state, Date.now());
      messageResults(state, Date.now());
      await postMortem(state, { now: Date.now() });
    } catch (error) { log.error('Scouts / daily council failed: ' + error.stack); }
    // The AIs' social life: moods, relations and the evening group chats (fun page only).
    try { await socialTick(state, { now: Date.now(), usage: dailyState(state).ai }); } catch (error) { log.error('Social failed: ' + error.stack); }
    // Friends who bet together from a pot of their own (syndicates.js, fun page only).
    try {
      const byId = new Map(matches.map(m => [m.id, m]));
      const { founded, placed: joint } = syndicateTick(state, { now: Date.now(), betting: Boolean(betting), price: l => findPrice(byId.get(l.matchId), l) });
      if (founded) log.info('New syndicate: ' + founded.name);
      if (joint.length) log.info('Syndicates placed ' + joint.length + ' ticket(s)');
    } catch (error) { log.error('Syndicates failed: ' + error.stack); }
    // A price far above the sharp one, seen twice: a private message and a call to the phone (rare.js). Nothing is bet.
    try {
      const social = chatState(state), alert = rareTick(state, social, matches, Date.now());
      // ntfy is not encrypted: no match and no price in it. The page needs a few minutes to get the message.
      if (alert) { log.info('Rare price alert by ' + alert.key); councilNews.push([AIS[alert.key].name + ' wrote to you', 'It thinks it has found a rare price. Tap to read it (it can take a few minutes to appear).', '/fun?room=you-' + alert.key]); }
      await rareResults(state, social, days => getResults(days.map(d => d.replaceAll('-', ''))).then(r => r.results), Date.now());
    } catch (error) { log.error('Rare prices failed: ' + error.stack); }
    // The night school: one experiment a night on past seasons, one season per pass (research.js).
    try { await researchTick(state, chatState(state), { now: Date.now(), usage: dailyState(state).ai }); } catch (error) { log.error('Research failed: ' + error.stack); }
    // The Alchemist: new strategies on old seasons at night, a strict exam once a week (alchemist.js).
    try { const lab = alchemistTick(state, chatState(state), { now: Date.now() }); councilNews.push(...lab.news); } catch (error) { log.error('Alchemist failed: ' + error.stack); }
    // The chats the owner writes in: answers, reactions, polls.
    try { await chatTick(state, { now: Date.now(), usage: dailyState(state).ai, talk: true, ask: { matches, later: later.length ? later : getLaterFixtures, models, standings, tips: readTips(), firstHalf: m => firstHalfOf(state, m) } }); } catch (error) { log.error('Chat failed: ' + error.stack); }
    // You against the AIs: the weekly prediction game (game.js). No money involved.
    try {
      const opened = openWeek(state, [...matches, ...(betting ? later : await getLaterFixtures().catch(() => []))], { now: Date.now(), models });
      if (opened) councilNews.push(['Weekly game', opened.slate.length + ' weekend matches are up. Pick yours on the fun page (Off the record, You vs the AIs) before kick-off.', '/fun?tab=game']);
      const finished = await settleGame(state, { now: Date.now(), results: days => getResults(days.map(d => d.replaceAll('-', ''))).then(r => r.results) });
      for (const w of finished) {
        const place = w.table.findIndex(r => r.key === 'you') + 1, you = w.table[place - 1];
        if (you.picked) councilNews.push(['Weekly game', 'Week of ' + w.id + ': you scored ' + you.points.toFixed(2) + ' points (' + you.right + ' right), place ' + place + ' of ' + w.table.length + '. Winner: ' + (w.table[0].key === 'you' ? 'you' : AIS[w.table[0].key]?.name) + '.', '/fun?tab=game']);
      }
    } catch (error) { log.error('Weekly game failed: ' + error.stack); }
  } finally {
    // Council tickets stay out of the normal notifications. Their own message says only that
    // something happened (ntfy is not encrypted): picks and amounts stay on the council page.
    // The second division's bets stay on the fun page: no phone messages for them either.
    const shown = t => !HIDDEN.has(t.source) && !(t.source === 'ai' && inSecond(state, t.strategy));
    await notifyChanges({ placed: placed.filter(shown), settled: settled.filter(shown), state, now: Date.now() });
    for (const t of settled.filter(t => t.source === 'council')) councilNews.push(['AI council', 'The council ticket ' + (t.status === 'won' ? 'WON' : t.status === 'lost' ? 'lost' : 'was refunded') + '. Tap to see it.', '/ticket/' + t.id]);
    for (const [title, body, to] of councilNews) await sendReport(title, body, undefined, 4, to).catch(() => {});
    state.engine.lastTick = Date.now();
    busy = false;
    save();
  }
}

function noBetNote(key, matches) {
  const now = Date.now();
  const soon = matches.filter(m => Date.parse(m.commence_time) > now && Date.parse(m.commence_time) <= now + 3 * DAY);
  const priced = soon.filter(m => m.bookmakers?.length);
  if (key === 'rationmeal') return 'Waiting for advice the council agrees on: 1 to 3 favourites at odds 2.00 to 3.00.';
  if (key === 'tester') return readTips() ? 'Waiting: this week’s tips are on open tickets, already played, or do not fit a 2.00–3.00 main ticket.' : 'No tips loaded yet.';
  if (LADDERS[key]) {
    const at = ladderAt(walletTickets(key), key), rule = LADDERS[key];
    return 'Ladder ' + at.no + ', step ' + at.step + ' of ' + rule.steps + ': ' + (at.open ? at.stake.toFixed(2) + ' RON on an open ticket.'
      : 'waiting for ' + (rule.legs > 1 ? rule.legs + ' favourites' : 'a favourite') + ' at ' + rule.lo.toFixed(2) + ' to ' + rule.hi.toFixed(2) + ' in the next 36 hours.');
  }
  if (key === 'comeback') return 'Waiting for a favourite with odds in Saudi Arabia or Australia (Japan and China when they play).';
  if (key === 'earlyGoal') return 'Waiting for a match with many goals expected and a fair first-half price, in the two hours before kick-off.';
  if (key === 'liveGoal') return 'Waiting for a live price on a 0-0 in minutes 15 to 30, or on a 2-0, 1-1 or 2-1 in minutes 55 to 75, with at least 2 shots on target in that half.';
  if (key === 'alchemist' && !playing(state).length) return 'No strategy has passed its exam yet, so it does not bet.';
  if (!priced.length) return 'No priced fixtures in the next 72 hours.';
  if (['price', 'skeptic', 'unhinged'].includes(key) && !priced.some(m => m.bookmakers.length > 1)) return 'Waiting for a second bookmaker. Add an Odds API key to switch it on.';
  return 'Checked ' + priced.length + ' priced matches. None met the rules this round.';
}

export function start() {
  if (!config.engineEnabled) { log.info('Engine disabled (ENGINE_ENABLED=false)'); return; }
  tick();
  setInterval(() => tick(), MINUTE).unref();
  log.info('Engine running: settle + closing prices every minute, AI scans every 5 minutes, model refit every 6 hours');
}

/* ------------------------------------------------------ user actions --- */

export function setEnabled(key, enabled) {
  state.ais[key].enabled = enabled;
  state.ais[key].lastScan = 0;
  save();
}

/** The owner's picks for the weekly game (local app, or the online inbox). */
export function submitGame({ week, picks, at = Date.now() } = {}) {
  gameState(state);
  const saved = submitPicks(state, { week, picks, at: Math.min(Number(at) || Date.now(), Date.now()) });
  save();
  return { saved };
}

/** The owner writes, votes or reacts in the chats (local app, or the online inbox). Answers come on the next pass. */
export function chatAction(action) {
  const result = ownerAction(state, action);
  save();
  return result;
}

let answering = Promise.resolve();
/** Answer right away instead of waiting for the next pass (one at a time): the local app, and online the watch between two passes (pages/chat-watch.js). */
export function answerChats() {
  return (answering = answering.then(async () => {
    try {
      let ask;
      if (chatWaiting(state)) {
        if (!models) await refit();
        const [matches, standings] = await Promise.all([getMatches({ maxAge: 5 * MINUTE }).catch(() => []), getStandings().catch(() => ({}))]);
        ask = { matches, later: getLaterFixtures, models, standings, tips: readTips(), firstHalf: m => firstHalfOf(state, m) };
      }
      await chatTick(state, { now: Date.now(), usage: dailyState(state).ai, ask }); save();
    }
    catch (error) { log.error('Chat failed: ' + error.stack); }
  }));
}

export function newSeason(key) {
  const ai = state.ais[key];
  ai.season += 1;
  ai.deposit = STARTING_BALANCE * 100;
  ai.lastScan = 0;
  ai.note = 'New season started';
  save();
}

/** Price a manual slip from the server's own feed; client prices are never trusted. */
export async function placeManual({ stake, selections }) {
  const amount = Math.round(Number(stake) * 100) / 100;
  if (!(amount >= 0.01 && amount <= 100000)) throw new UserError('Enter a stake between 0.01 and 100,000.');
  if (!Array.isArray(selections) || !selections.length || selections.length > 12) throw new UserError('Add between 1 and 12 selections.');
  const matches = await getMatches({ maxAge: 2 * MINUTE });
  const byId = new Map(matches.map(m => [String(m.id), m]));
  const legs = selections.map(s => {
    const match = byId.get(String(s?.matchId));
    if (!match) throw new UserError('A selected fixture is no longer listed.');
    if (!(Date.parse(match.commence_time) > Date.now()) || (match.statusName && match.statusName !== 'STATUS_SCHEDULED')) {
      throw new UserError(match.home_team + ' vs ' + match.away_team + ' has already started.');
    }
    const market = ['h2h', 'total', 'handicap'].includes(s.market) ? s.market : 'h2h';
    const wanted = { market, selection: String(s.selection || '').slice(0, 200), side: s.side, line: Number(s.line) };
    const offers = (match.bookmakers || []).map(b => ({ bookmaker: b.title, price: findPrice(match, { ...wanted, bookmaker: b.title }) }))
      .filter(o => o.price);
    if (!offers.length) throw new UserError('That price is no longer available.');
    const offer = offers.find(o => Math.abs(o.price - Number(s.price)) < 0.005);
    if (!offer) throw new UserError('The price for ' + wanted.selection + ' changed. Refresh and try again.');
    const legBase = { matchId: match.id, matchDate: match.commence_time, matchTitle: match.home_team + ' vs ' + match.away_team,
      teams: [match.home_team, match.away_team], competition: match.sport_title, bookmaker: offer.bookmaker, market, selection: wanted.selection,
      side: market === 'h2h' ? undefined : wanted.side, line: market === 'h2h' ? undefined : wanted.line };
    return { ...legBase, ...legNumbers(match, legBase), price: offer.price, openingPrice: offer.price,
      jointModel: market === 'total' ? jointMarket(match) || undefined : undefined };
  });
  const odds = builderPrice(legs);
  if (!Number.isFinite(odds) || odds <= 1) throw new UserError('These selections cannot be combined.');
  const ticket = { id: crypto.randomUUID(), source: 'manual', status: 'pending', season: state.ais.manual.season,
    datePlaced: new Date().toISOString(), stake: amount, totalOdds: odds, currency: 'RON',
    potentialReturn: Number((amount * odds).toFixed(2)), selections: legs };
  state.tickets.unshift(ticket);
  save();
  return ticket;
}

export class UserError extends Error {}

/* ----------------------------------- copy a Betano / Superbet ticket --- */

const COPY_BOOKS = ['Betano', 'Superbet'];

/** The feed's own price for the same pick (for comparison only). */
function feedOffer(match, leg) {
  for (const b of [...(match.bookmakers || [])].sort((x, y) => Number(Boolean(x.extra)) - Number(Boolean(y.extra)))) {
    const price = findPrice(match, { ...leg, bookmaker: b.title });
    if (price) return { bookmaker: b.title, price };
  }
  return null;
}

/** Read pasted ticket text. Nothing is saved. */
export async function previewCopy({ text }) {
  if (typeof text !== 'string' || !text.trim()) throw new UserError('Paste the ticket text first.');
  const matches = await getCopyFixtures();
  const parsed = parseSlipText(text, matches);
  const byId = new Map(matches.map(m => [m.id, m]));
  for (const leg of parsed.legs) {
    const offer = !leg.problem && feedOffer(byId.get(leg.matchId), leg);
    if (offer) { leg.feedPrice = offer.price; leg.feedBookmaker = offer.bookmaker; }
  }
  return parsed;
}

/**
 * Save a copied ticket as a manual practice bet. The server reads the text
 * again with its own fixtures; the odds are the ones written on the ticket.
 */
export async function placeCopy({ text, stake, bookmaker, skipProblems = false, payout }) {
  const parsed = await previewCopy({ text });
  const book = COPY_BOOKS.includes(bookmaker) ? bookmaker : parsed.bookmaker;
  if (!book) throw new UserError('Choose whether the ticket is from Betano or Superbet.');
  const bad = parsed.legs.find(l => l.problem);
  // Leaving matches out is only done when asked for, and recorded on the ticket.
  if (!skipProblems && parsed.warnings.length) throw new UserError(parsed.warnings[0]);
  if (!skipProblems && bad) throw new UserError(bad.matchTitle + ': ' + bad.problem + '.');
  const kept = parsed.legs.filter(l => !l.problem);
  if (!kept.length) throw new UserError('None of the matches on this ticket can be copied.');
  const leftOut = new Set(parsed.legs.filter(l => l.problem).map(l => l.matchId)).size + parsed.warnings.filter(w => /^Not found/.test(w)).length;
  if (new Set(kept.map(l => l.matchId)).size > 20) throw new UserError('A copied ticket can have at most 20 matches.');
  const amount = Math.round(Number(stake ?? parsed.stake) * 100) / 100;
  if (!(amount >= 0.01 && amount <= 100000)) throw new UserError('Enter a stake between 0.01 and 100,000.');
  const matches = await getCopyFixtures();
  const byId = new Map(matches.map(m => [m.id, m]));
  const legs = kept.map(l => {
    const match = byId.get(l.matchId);
    const base = { matchId: l.matchId, matchDate: l.matchDate, matchTitle: l.matchTitle, teams: l.teams, competition: l.competition,
      bookmaker: book, market: l.market, selection: l.selection, side: l.market === 'h2h' ? undefined : l.side,
      line: l.market === 'h2h' ? undefined : l.line, team: l.team, price: l.price, openingPrice: l.price, feedPrice: l.feedPrice,
      builderId: l.builderId, builderPrice: l.builderPrice };
    const numbers = l.feedBookmaker ? legNumbers(match, { ...base, bookmaker: l.feedBookmaker }) : {};
    return { ...base, ...numbers };
  });
  const odds = parsed.totalOdds;
  const plainReturn = Number((amount * odds).toFixed(2));
  // Betano's payout ("Câștiguri potențiale") includes its multi bonus and the tax.
  // It only applies to the whole ticket, and must be close to stake × odds.
  let potentialReturn = plainReturn;
  if (payout !== undefined && payout !== null && payout !== '') {
    const value = Math.round(Number(payout) * 100) / 100;
    if (leftOut) throw new UserError('The payout from the ticket only fits the whole ticket. Clear it when matches are left out.');
    if (!(value >= plainReturn * 0.7 && value <= plainReturn * 1.6)) {
      throw new UserError('A payout of ' + value + ' lei does not fit a ' + amount + ' lei stake at odds ' + odds + ' (' + plainReturn + ' lei). Check the number.');
    }
    potentialReturn = value;
  }
  const ticket = { id: crypto.randomUUID(), source: 'manual', copiedFrom: book, leftOut: leftOut || undefined, status: 'pending', season: state.ais.manual.season,
    datePlaced: new Date().toISOString(), stake: amount, totalOdds: odds, currency: 'RON', potentialReturn,
    bookAdjustment: potentialReturn !== plainReturn ? Number((potentialReturn - plainReturn).toFixed(2)) : undefined, selections: legs };
  state.tickets.unshift(ticket);
  save();
  return ticket;
}

/**
 * For the bet analysis: the market's fair chance (margin removed) and the
 * model's chance for a manual leg, captured when the bet is placed.
 */
function legNumbers(match, leg) {
  const option = readOptions(match, Date.now()).find(o => o.bookmaker === leg.bookmaker && o.market === leg.market &&
    (o.market === 'h2h' ? o.selection === leg.selection : o.side === leg.side && o.line === leg.line));
  if (!option) return {};
  const out = { marketProbability: option.fair, pickSide: option.side };
  const p = models && predict(models, match);
  if (p?.poisson) out.modelProbability = marketProbability(p.poisson.matrix, option);
  else if (p?.elo && option.market === 'h2h') out.modelProbability = p.elo[option.side];
  return out;
}
