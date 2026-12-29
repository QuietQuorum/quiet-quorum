// Fixtures, prices and results, fetched by the server only.
import fs from 'node:fs';
import path from 'node:path';
import { fixtureDay } from '../src/services/fixtureDay.js';
import { config } from './config.js';
import { log } from './log.js';
import { getRomanianHistory, romanianId } from './romania.js';

const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/soccer/';
const scoreboard = (league, day) => ESPN + league + '/scoreboard?dates=' + day + '&limit=1000';

async function getJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'quiet-quorum/1.0' } });
  if (!response.ok) throw new Error('HTTP ' + response.status);
  return response.json();
}

const american = value => {
  const n = Number(value);
  if (!Number.isFinite(n) || Math.abs(n) < 100) return NaN;
  return Number((1 + (n > 0 ? n / 100 : 100 / -n)).toFixed(2));
};

function readBookmakers(game, home, away) {
  return (Array.isArray(game.odds) ? game.odds : []).flatMap(line => {
    if (!line) return [];
    const quote = q => american(q?.close?.odds ?? q?.current?.odds);
    const outcomes = [['home', home], ['draw', 'Draw'], ['away', away]].map(([side, name]) => {
      const price = quote(line.moneyline?.[side]);
      return Number.isFinite(price) ? { name, price, open: american(line.moneyline?.[side]?.open?.odds) } : null;
    });
    const markets = outcomes.every(Boolean) ? [{ key: 'h2h', outcomes }] : [];
    const total = Number(line.overUnder);
    if (Number.isFinite(total) && total > 0 && total % 1 === 0.5) {
      const sides = ['over', 'under'].map(side => {
        const q = line.total?.[side]?.close;
        const price = american(q?.odds);
        if (!Number.isFinite(price) || Number(String(q?.line).replace(/^[ou]/i, '')) !== total) return null;
        return { name: side + ' ' + total, side, line: total, price };
      });
      if (sides.every(Boolean)) markets.push({ key: 'total', title: 'Total goals', outcomes: sides });
    }
    const handicap = ['home', 'away'].map(side => {
      const q = line.pointSpread?.[side]?.close;
      const points = Number(q?.line), price = american(q?.odds);
      if (Math.abs(points % 1) !== 0.5 || !Number.isFinite(price)) return null;
      return { name: (side === 'home' ? home : away) + ' ' + (points > 0 ? '+' : '') + points, side, line: points, price };
    });
    if (handicap.every(Boolean) && handicap[0].line === -handicap[1].line) markets.push({ key: 'handicap', title: 'Goal handicap', outcomes: handicap });
    return markets.length ? [{ title: line.provider?.name || 'ESPN', markets }] : [];
  });
}

const leagueOf = event => event.uid?.match(/l:(\d+)/)?.[1] || 'unknown';

/** Minute, score and shots of a match in its first half or from half-time on (Live Goal reads them); undefined otherwise. */
function playing(event, home, away, ...names) {
  if (!names.includes(event.status?.type?.name)) return undefined;
  const both = name => [home, away].reduce((sum, c) => sum + Number(c.statistics?.find(s => s.name === name)?.displayValue ?? NaN), 0);
  const stat = name => { const n = both(name); return Number.isFinite(n) ? n : undefined; };
  return { minute: parseInt(event.status.displayClock, 10), home: Number(home.score), away: Number(away.score),
    onTarget: stat('shotsOnTarget'), shots: stat('totalShots'), corners: stat('wonCorners') };
}

export function parseEvent(event, leagueId) {
  const game = event.competitions?.[0];
  const home = game?.competitors?.find(c => c.homeAway === 'home');
  const away = game?.competitors?.find(c => c.homeAway === 'away');
  if (!home?.team || !away?.team || !Number.isFinite(Date.parse(event.date))) return null;
  const live = playing(event, home, away, 'STATUS_FIRST_HALF'), second = playing(event, home, away, 'STATUS_HALFTIME', 'STATUS_SECOND_HALF'), stage = event.status?.type?.state;
  return { id: event.id, league: leagueOf(event), leagueId, sport_title: game.altGameNote || 'Football',
    commence_time: event.date, home_team: home.team.name, away_team: away.team.name,
    homeId: home.team.id, awayId: away.team.id,
    statusLabel: event.status?.type?.shortDetail, statusName: event.status?.type?.name,
    // An abandoned game that will be finished later: still "scheduled", but its clock already ran. Bookmakers do not offer it.
    ...(event.status?.type?.name === 'STATUS_SCHEDULED' && event.status?.clock > 0 && { resumed: true }),
    ...(live && { live }),
    ...(second && { second: { ...second, ...(event.status.type.name === 'STATUS_HALFTIME' && { minute: 45, pause: true }) } }),
    // The score of a match in play or finished (the chats mention it when the owner asks about one).
    ...(['in', 'post'].includes(stage) && home.score !== undefined && { score: { home: Number(home.score), away: Number(away.score), clock: event.status.displayClock, done: stage === 'post' } }),
    bookmakers: readBookmakers(game, home.team.name, away.team.name) };
}

/* ------------------------------------------------------------ fixtures --- */

async function fetchFixtures(now = new Date(), offsets = [-1, 0, 1, 2], europeanOffsets = [0, 1]) {
  const days = offsets.map(offset => fixtureDay(now, offset).replaceAll('-', ''));
  const feeds = days.map(day => ({ league: 'all', day }));
  for (const league of ['uefa.champions', 'uefa.europa', 'uefa.europa.conf']) {
    for (const offset of europeanOffsets) feeds.push({ league, day: fixtureDay(now, offset).replaceAll('-', '') });
  }
  const batches = await Promise.allSettled(feeds.map(async ({ league, day }) => {
    const data = await getJson(scoreboard(league, day));
    return (data.events || []).flatMap(e => {
      const m = parseEvent(e, league === 'all' ? undefined : league);
      // A match that kicked off before midnight stays until it is over.
      return m && (m.live || m.second || fixtureDay(m.commence_time) >= fixtureDay(now)) ? [m] : [];
    });
  }));
  if (batches[1].status === 'rejected') throw new Error('Fixture feed unavailable');
  const fixtures = new Map();
  for (const batch of batches) {
    if (batch.status !== 'fulfilled') continue;
    for (const match of batch.value) {
      const other = fixtures.get(match.id);
      if (other) {
        const books = new Map(other.bookmakers.map(b => [b.title, b]));
        for (const book of match.bookmakers) {
          const markets = new Map((books.get(book.title)?.markets || []).map(m => [m.key, m]));
          book.markets.forEach(m => markets.set(m.key, m));
          books.set(book.title, { ...book, markets: [...markets.values()] });
        }
        match.bookmakers = [...books.values()];
        match.leagueId = match.leagueId || other.leagueId;
      }
      fixtures.set(match.id, match);
    }
  }
  return [...fixtures.values()];
}

/* ------------------------------------------------- optional Odds API --- */
// Free plan: 500 credits a month, 1 credit per league per call (one region, one market).
// Since 24 Dec 2026 (owner) more leagues share the same 500: a league is asked for only when ESPN shows it has a
// match in the next ODDS_PLAN.window hours, at most every ODDS_PLAN.every hours, and the day's share of what is left
// this month goes first to the league whose prices are oldest. A league with no games costs nothing.
// The cache lives on disk so the online engine (a new process every pass) keeps it between passes.
export const ODDS_PLAN = {
  window: 36, every: 3, staleAfter: 12,
  // Odds API key -> ESPN league number, in order of priority when the day's share runs short.
  leagues: { soccer_epl: '700', soccer_spain_la_liga: '740', soccer_italy_serie_a: '730', soccer_germany_bundesliga: '720',
    soccer_france_ligue_one: '710', soccer_uefa_champs_league: '775' },
};

const oddsCacheFile = () => path.join(config.dataDir, 'odds-cache.json');
const thisMonth = (now = Date.now()) => new Date(now).toISOString().slice(0, 7);
const today = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

function readOddsCache() {
  try {
    const c = JSON.parse(fs.readFileSync(oddsCacheFile(), 'utf8'));
    // The old cache was one snapshot for all leagues: split it by league.
    if (!c.sports) { c.sports = {}; for (const r of c.data || []) (c.sports[r.sport_key] ||= { at: c.at, data: [] }).data.push(r); }
    return c;
  } catch { return { sports: {}, remaining: null, month: null, day: null, spentToday: 0 }; }
}

/**
 * Which leagues to ask for now, oldest prices first, within the day's share of the month's credits.
 * fixtures: the ESPN matches (league = ESPN number). Pure, for the tests.
 */
export function oddsDue(cache, fixtures, { now = Date.now(), sports = config.oddsApiSports, reserve = config.oddsApiReserve } = {}) {
  const soon = new Set(fixtures.filter(m => { const t = Date.parse(m.commence_time); return t > now && t - now < ODDS_PLAN.window * 3600000; }).map(m => String(m.league)));
  const due = sports.filter(k => soon.has(ODDS_PLAN.leagues[k] || k) && now - (cache.sports?.[k]?.at || 0) >= ODDS_PLAN.every * 3600000)
    .sort((x, y) => (cache.sports?.[x]?.at || 0) - (cache.sports?.[y]?.at || 0) || sports.indexOf(x) - sports.indexOf(y));
  if (cache.month !== thisMonth(now) || cache.remaining === null) return due;          // a new month: the full 500 again
  const d = new Date(now), daysLeft = Math.round((Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) - Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())) / 86400000);
  const spent = cache.day === today(now) ? cache.spentToday || 0 : 0;
  const share = Math.floor((cache.remaining + spent - reserve) / daysLeft) - spent;
  return due.slice(0, Math.max(0, share));
}

async function fetchQuotes(fixtures = []) {
  if (!config.oddsApiKey) return [];
  const cache = readOddsCache(), now = Date.now();
  if (cache.month !== thisMonth(now)) { cache.month = thisMonth(now); cache.remaining = null; }
  if (cache.day !== today(now)) { cache.day = today(now); cache.spentToday = 0; }
  if (cache.remaining !== null && cache.remaining < config.oddsApiReserve) log.warn('Odds API: only ' + cache.remaining + ' requests left this month, pausing until next month.');
  else for (const sport of oddsDue(cache, fixtures, { now })) {
    try {
      const url = 'https://api.the-odds-api.com/v4/sports/' + encodeURIComponent(sport) +
        '/odds/?regions=eu&markets=h2h&oddsFormat=decimal&apiKey=' + encodeURIComponent(config.oddsApiKey);
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      const left = Number(res.headers.get('x-requests-remaining'));
      if (Number.isFinite(left)) cache.remaining = left;
      cache.spentToday = (cache.spentToday || 0) + 1;
      if (!res.ok) { log.warn('Odds API ' + sport + ': HTTP ' + res.status); continue; }
      const rows = await res.json();
      if (Array.isArray(rows)) cache.sports[sport] = { at: now, data: rows.map(r => ({ ...r, sport_key: sport })) };
    } catch (error) {
      log.warn('Odds API request failed for ' + sport + ': ' + error.message);
    }
  }
  // Prices older than staleAfter hours are not used: a stale price could look like value that is not there.
  const data = Object.values(cache.sports).filter(x => now - x.at < ODDS_PLAN.staleAfter * 3600000).flatMap(x => x.data);
  const { data: _old, at: _at, ...keep } = cache;
  try { fs.mkdirSync(config.dataDir, { recursive: true }); fs.writeFileSync(oddsCacheFile(), JSON.stringify(keep)); } catch { /* cache is optional */ }
  return data;
}

/** Counts for status.json: leagues with fresh prices, credits left, spent today. */
export function oddsStatus(now = Date.now()) {
  const c = readOddsCache();
  return { leagues: Object.entries(c.sports || {}).filter(([, x]) => now - x.at < ODDS_PLAN.staleAfter * 3600000).map(([k]) => k), remaining: c.remaining, spentToday: c.day === today(now) ? c.spentToday || 0 : 0 };
}

const STOP = new Set(['fc', 'afc', 'cf', 'sc', 'ac', 'ssc', 'the', 'club', 'de', 'cd', 'ud', 'rc', 'sv', 'vfb', 'vfl', 'calcio', 'football']);
const tokens = name => name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ')
  .split(/[^a-z0-9]+/).filter(t => t && !STOP.has(t));
function sameTeam(a, b) {
  const x = tokens(a), y = tokens(b);
  if (x.join('') === y.join('')) return true;
  return x.some(t => t.length >= 4 && y.some(u => u.startsWith(t) || t.startsWith(u)));
}

/**
 * Attach Odds API bookmakers to the matching ESPN fixtures (kickoff within 90
 * minutes, both team names alike). Their outcome names are rewritten to the
 * fixture's names, and the books are tagged `extra` so only the price-comparison
 * AIs use them (the others keep the single-book view they started the test with).
 */
export function mergeQuotes(fixtures, quotes) {
  const out = fixtures.map(f => ({ ...f }));
  for (const q of quotes) {
    const t = Date.parse(q.commence_time);
    const f = out.find(m => Math.abs(Date.parse(m.commence_time) - t) <= 90 * 60000 &&
      sameTeam(m.home_team, q.home_team) && sameTeam(m.away_team, q.away_team));
    if (!f) continue;
    const rename = n => n === q.home_team ? f.home_team : n === q.away_team ? f.away_team : n;
    const books = (q.bookmakers || []).map(b => ({ title: b.title, last_update: b.last_update, extra: true,
      markets: (b.markets || []).map(m => ({ ...m, outcomes: (m.outcomes || []).map(o => ({ ...o, name: rename(o.name) })) })) }));
    f.bookmakers = [...books, ...(f.bookmakers || [])];
  }
  return out;
}

/* ------------------------------------------------------- merged feed --- */

let cache = { at: 0, matches: [], error: null };
let pending = null;

/** The match list, handed from one engine process to the next (online each pass and each chat answer is its own process). */
export function keepMatches(file) { if (cache.at) fs.writeFileSync(file, JSON.stringify({ at: cache.at, matches: cache.matches })); }
export function recallMatches(file) {
  try { const kept = JSON.parse(fs.readFileSync(file, 'utf8')); if (kept.at > cache.at && kept.at <= Date.now() && Array.isArray(kept.matches)) cache = { at: kept.at, matches: kept.matches, error: null }; } catch { /* nothing kept yet */ }
}

export function getMatches({ force = false, maxAge = 60000 } = {}) {
  if (pending) return pending;
  if (!force && Date.now() - cache.at < maxAge) return Promise.resolve(cache.matches);
  // The fixtures first: they say which leagues have games soon, so only those leagues' prices are asked for.
  pending = fetchFixtures().then(async fixtures => [fixtures, await fetchQuotes(fixtures).catch(() => [])]).then(([fixtures, extra]) => {
    cache = { at: Date.now(), error: null,
      matches: mergeQuotes(fixtures, extra).sort((a, b) => Date.parse(a.commence_time) - Date.parse(b.commence_time)) };
    return cache.matches;
  }).catch(error => {
    cache = { ...cache, error: error.message };
    throw error;
  }).finally(() => { pending = null; });
  return pending;
}

/* ------------------------------------- Romanian Liga 1 (TheSportsDB) --- */
// ESPN has no Romanian Liga 1 games, so copied tickets with them use
// TheSportsDB's free public API (fixtures and final scores, no odds, no
// half-time scores). Only fetched when a ticket is copied or has such a game.

const TSDB_DAY = day => 'https://www.thesportsdb.com/api/v1/json/123/eventsday.php?l=4691&d=' + day;
export const isTsdb = id => String(id).startsWith('tsdb-');

/** ESPN's match summary (line-ups, each team's last five games), for the scouts. Not for TheSportsDB games. */
export async function getSummary(id) {
  if (isTsdb(id)) return null;
  return getJson(ESPN + 'all/summary?event=' + encodeURIComponent(id));
}

function parseTsdb(e) {
  const time = Date.parse(String(e.strTimestamp || '').replace(/(\d)$/, '$1Z'));
  if (!e.idEvent || !e.strHomeTeam || !e.strAwayTeam || !Number.isFinite(time)) return null;
  const finished = /^(FT|AET|PEN|AP)$/i.test(e.strStatus || '');
  const postponed = /yes/i.test(e.strPostponed || '') || /^(PST|CANC|ABD|postponed|cancelled)/i.test(e.strStatus || '');
  return { id: 'tsdb-' + e.idEvent, league: 'rou.1', sport_title: 'Romanian Liga I', commence_time: new Date(time).toISOString(),
    home_team: e.strHomeTeam, away_team: e.strAwayTeam, homeId: romanianId(e.strHomeTeam), awayId: romanianId(e.strAwayTeam),
    statusName: postponed ? 'STATUS_POSTPONED' : finished ? 'STATUS_FULL_TIME' : /^(NS|TBD|)$/i.test(e.strStatus || '') ? 'STATUS_SCHEDULED' : 'STATUS_IN_PROGRESS',
    bookmakers: [], tsdb: { finished, postponed, home: Number(e.intHomeScore), away: Number(e.intAwayScore) } };
}

// The free API allows about 30 requests a minute: each day is cached for 10
// minutes, and a stale copy is used when a request is refused.
const tsdbCache = new Map();
async function tsdbDay(day) {
  const hit = tsdbCache.get(day);
  if (hit && Date.now() - hit.at < 10 * 60000) return hit.matches;
  try {
    const data = await getJson(TSDB_DAY(day));
    const matches = (data.events || []).map(parseTsdb).filter(Boolean);
    tsdbCache.set(day, { at: Date.now(), matches });
    if (tsdbCache.size > 60) tsdbCache.delete(tsdbCache.keys().next().value);
    return matches;
  } catch (error) {
    if (hit) return hit.matches;
    throw error;
  }
}

/** Final scores of Liga 1 games on the given YYYYMMDD days, shaped like getResults. */
export async function getTsdbResults(days) {
  const results = {};
  const checked = new Set();
  for (const day of days) {
    try {
      for (const m of await tsdbDay(day.slice(0, 4) + '-' + day.slice(4, 6) + '-' + day.slice(6))) {
        if (m.tsdb.postponed) { results[m.id] = { void: true }; continue; }
        if (!m.tsdb.finished || !Number.isFinite(m.tsdb.home) || !Number.isFinite(m.tsdb.away)) continue;
        const { home, away } = m.tsdb;
        results[m.id] = { homeTeam: m.home_team, awayTeam: m.away_team, homeScore: home, awayScore: away,
          winningSelection: home > away ? m.home_team : home < away ? m.away_team : 'Draw' };
      }
      checked.add(day);
    } catch { /* retried on the next tick */ }
  }
  return { results, checked };
}

/**
 * Half-time score of a finished ESPN game: [home, away], null when ESPN has
 * none for it (the leg is then refunded), or undefined when the download failed.
 */
export async function getHalfTime(id) {
  if (isTsdb(id)) return null;
  try { const p = await getPeriods(id); return p ? [p.home[0], p.away[0]] : null; } catch { return undefined; }
}

/**
 * Goals per period from the match page, without the shoot-out: { home: [1, 1, 0, 0], away: [0, 2, 0, 0] }. ESPN writes zeros
 * where it does not know them, so they must add up to the final score; otherwise null. Throws when the download failed.
 */
async function getPeriods(id) {
  const teams = (await getJson(ESPN + 'all/summary?event=' + encodeURIComponent(id))).header?.competitions?.[0]?.competitors || [];
  const of = side => { const t = teams.find(c => c.homeAway === side), goals = (t?.linescores || []).slice(0, 4).map(l => Number(l.displayValue)); return goals.length && goals.reduce((x, y) => x + y, 0) === Number(t.score) ? goals : null; };
  const home = of('home'), away = of('away');
  return home && away ? { home, away } : null;
}

/* ------------------------------------------------- first-half prices --- */

/**
 * The prices of a goal / no goal before half-time in ESPN's list of special bets, or null. ESPN names every price "over":
 * the list holds the overs of all lines first, then the unders in the same order.
 */
export function readFirstHalf(items) {
  const rows = (items || []).filter(x => x.type?.name === '1st Half Total').map(x => ({ line: x.current?.target?.value, price: x.current?.over?.decimal }));
  if (!rows.length || rows.length % 2) return null;
  const at = list => list.find(r => r.line === 0.5)?.price, over = at(rows.slice(0, rows.length / 2)), under = at(rows.slice(rows.length / 2));
  const margin = 1 / over + 1 / under;
  return over > 1 && under > 1 && margin > 1 && margin < 1.25 ? { over, under } : null;
}

const CORE = 'https://sports.core.api.espn.com/v2/sports/soccer/leagues/all/events/';
/** DraftKings' first-half price for one match, with its full-match goals line; `live`: the price during the match. Null when there is none. */
export async function getFirstHalfPrice(id, { live = false } = {}) {
  const event = encodeURIComponent(id);
  const books = ((await getJson(CORE + event + '/competitions/' + event + '/odds')).items || []).filter(b => b.propBets?.$ref);
  const isLive = b => /live/i.test(b.provider?.name || ''), main = books.find(b => !isLive(b)), book = live ? books.find(isLive) : main;
  if (!main || !book) return null;
  const list = new URL(book.propBets.$ref);
  if (list.hostname !== new URL(CORE).hostname) return null;
  list.protocol = 'https:';
  list.searchParams.set('limit', '300');
  const price = readFirstHalf((await getJson(list.href)).items);
  return price && { ...price, goalsLine: { line: Number(main.overUnder), over: american(main.overOdds), under: american(main.underOdds) } };
}

/** DraftKings' live goals line of a match in play, with its line from before kick-off: { line, over, under, goalsLine }, or null. One request. */
export async function getLatePrice(id) {
  const event = encodeURIComponent(id), read = b => ({ line: Number(b.overUnder), over: american(b.overOdds), under: american(b.underOdds) });
  const books = ((await getJson(CORE + event + '/competitions/' + event + '/odds')).items || []).filter(b => /draftkings/i.test(b.provider?.name || ''));
  const isLive = b => /live/i.test(b.provider.name), live = books.find(isLive), main = books.find(b => !isLive(b));
  return live && main ? { ...read(live), goalsLine: read(main) } : null;
}

/**
 * For copying a betslip: the normal feed plus fixtures up to ten days ahead
 * (tickets often hold later games, e.g. next week's Champions League).
 * Fetched only when someone copies a ticket, and cached for 15 minutes.
 */
let later = { at: 0, matches: [] };
export async function getCopyFixtures() {
  const near = await getMatches({ maxAge: 2 * 60000 });
  if (Date.now() - later.at > 15 * 60000) {
    const offsets = [3, 4, 5, 6, 7, 8, 9, 10];
    let espn = later.matches.filter(m => !isTsdb(m.id));
    try { espn = await fetchFixtures(new Date(), offsets, offsets); }
    catch (error) { log.warn('Later fixtures unavailable: ' + error.message); }
    // Romanian Liga 1, today and the next ten days (one small request per day).
    const romanian = [];
    for (let offset = 0; offset <= 10; offset++) {
      try { romanian.push(...await tsdbDay(fixtureDay(new Date(), offset))); } catch { /* skipped this round */ }
    }
    later = { at: Date.now(), matches: [...espn, ...romanian] };
  }
  const ids = new Set(near.map(m => m.id));
  return [...near, ...later.matches.filter(m => !ids.has(m.id))];
}

/** Fixtures 3-11 days ahead (60/10 REBORN: bombs and the European games after them), cached for 15 minutes; empty when unavailable. */
let ahead = { at: 0, matches: [] };
export async function getLaterFixtures() {
  if (Date.now() - ahead.at > 15 * 60000) {
    try { ahead = { at: Date.now(), matches: await fetchFixtures(new Date(), [3, 4, 5, 6, 7, 8, 9, 10, 11], []) }; }
    catch (error) { log.warn('Fixtures 3-11 days ahead unavailable: ' + error.message); return []; }
  }
  return ahead.matches;
}

export const feedStatus = () => ({ updatedAt: cache.at || null, error: cache.error, count: cache.matches.length });

/* ------------------------------------------------------------ results --- */

/** The minutes of the goals, in order. */
const goalMinutes = game => (game.details || []).filter(d => d.scoringPlay && !d.shootout).map(d => parseInt(d.clock?.displayValue, 10)).filter(Number.isFinite).sort((a, b) => a - b);
/** Minute of the first goal, null for a match without goals, undefined when ESPN does not list the goals. */
function firstGoal(game) {
  const goals = goalMinutes(game);
  if (goals.length) return goals[0];
  return game.competitors.every(c => Number(c.score) === 0) ? null : undefined;
}

// Bets settle on 90 minutes, so extra time and penalties are left out.
const beyondNinety = ({ period, type }) => period > 2 || /extra|penalt|AET|pens/i.test(type?.detail + ' ' + type?.shortDetail);
/**
 * The score after 90 minutes of a game that went on longer, counted from its goals. The goals (without the shoot-out) must
 * add up to the final score, otherwise the list is incomplete and nothing is returned: [home, away] or null.
 */
function ninetyMinutes(game, home, away) {
  const goals = (game.details || []).filter(d => d.scoringPlay && !d.shootout), of = (c, list) => list.filter(g => g.team?.id === c.team.id).length;
  if (![home, away].every(c => /^\d+$/.test(String(c.score)) && of(c, goals) === Number(c.score))) return null;
  const minutes = goals.map(g => parseInt(g.clock?.displayValue, 10));   // "90'+4'" is 90, extra time starts at 91
  if (!minutes.every(Number.isFinite)) return null;
  const inTime = goals.filter((g, i) => minutes[i] <= 90);
  return [of(home, inTime), of(away, inTime)];
}
function parseResult(event, periods) {
  const type = event.status?.type;
  if (['STATUS_CANCELED', 'STATUS_CANCELLED', 'STATUS_ABANDONED', 'STATUS_POSTPONED'].includes(type?.name)) {
    return type.name === 'STATUS_POSTPONED' ? null : { void: true };
  }
  if (!type?.completed) return null;
  const game = event.competitions?.[0];
  const home = game?.competitors?.find(c => c.homeAway === 'home');
  const away = game?.competitors?.find(c => c.homeAway === 'away');
  if (!home?.team || !away?.team) return null;
  const final = c => /^\d+$/.test(String(c.score)) ? Number(c.score) : NaN, halves = side => periods?.[side]?.length > 1 ? periods[side][0] + periods[side][1] : NaN;
  const [homeScore, awayScore] = !beyondNinety(event.status) ? [final(home), final(away)] : ninetyMinutes(game, home, away) || [halves('home'), halves('away')];
  if (!Number.isFinite(homeScore) || !Number.isFinite(awayScore)) return null;
  return { homeTeam: home.team.name, awayTeam: away.team.name, homeId: home.team.id, awayId: away.team.id,
    homeScore, awayScore, league: leagueOf(event), date: Date.parse(event.date), firstGoal: firstGoal(game), goals: goalMinutes(game), ...(beyondNinety(event.status) && { extended: true }),
    winningSelection: homeScore > awayScore ? home.team.name : homeScore < awayScore ? away.team.name : 'Draw' };
}

/**
 * Final results keyed by event id for the given YYYYMMDD days, plus the set
 * of days that downloaded successfully (a missing game only means something
 * when its day was actually checked). `wanted` = ids with an open bet: when the list does not tell their score after 90
 * minutes, the match page is asked.
 */
export async function getResults(days, wanted = new Set()) {
  const results = {};
  const checked = new Set();
  await Promise.all(days.map(async day => {
    try {
      const data = await getJson(scoreboard('all', day));
      for (const event of data.events || []) {
        let r = parseResult(event);
        if (!r && !results[event.id] && event.status?.type?.completed && wanted.has(event.id)) r = parseResult(event, await getPeriods(event.id).catch(() => null));
        if (r) results[event.id] = r;
      }
      checked.add(day);
    } catch { /* retried on the next tick */ }
  }));
  return { results, checked };
}

/* ------------------------------------------------------------ history --- */

/**
 * A rolling year of completed games for the rating models. Each finished day
 * is cached on disk, so after the first run only new days are downloaded.
 */
export async function getHistory(daysBack = config.historyDays) {
  const dir = path.join(config.dataDir, 'history');
  fs.mkdirSync(dir, { recursive: true });
  const today = new Date();
  const days = [];
  for (let i = 1; i <= daysBack; i++) days.push(fixtureDay(today, -i).replaceAll('-', ''));
  const results = [];
  let fetched = 0;
  const queue = [...days];
  async function worker() {
    while (queue.length) {
      const day = queue.shift();
      const file = path.join(dir, day + '.json');
      // Recent days can still change (late results), so refresh the last three.
      const fresh = days.indexOf(day) < 3;
      if (!fresh && fs.existsSync(file)) {
        try { results.push(...JSON.parse(fs.readFileSync(file, 'utf8'))); continue; } catch { /* refetch */ }
      }
      try {
        const data = await getJson(scoreboard('all', day));
        const games = (data.events || []).map(e => parseResult(e)).filter(r => r && !r.void)
          .map(r => ({ date: r.date, league: r.league, homeId: r.homeId, awayId: r.awayId, homeScore: r.homeScore, awayScore: r.awayScore }));
        fs.writeFileSync(file, JSON.stringify(games));
        results.push(...games);
        fetched++;
      } catch (error) {
        log.warn('History download failed for ' + day + ': ' + error.message);
        // Offline: keep the older cached copy of this day if there is one.
        try { results.push(...JSON.parse(fs.readFileSync(file, 'utf8'))); } catch { /* none cached */ }
      }
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  // Remove cached days that fell out of the window.
  const keep = new Set(days.map(d => d + '.json'));
  for (const name of fs.readdirSync(dir)) if (!keep.has(name)) fs.rmSync(path.join(dir, name), { force: true });
  // ESPN has no Romanian Liga 1: its games come from football-data.co.uk (one file, refreshed daily).
  results.push(...await getRomanianHistory(config.dataDir, daysBack, { log }));
  return { results, fetched };
}

/** Find the current price for a ticket leg in the live feed. */
export function findPrice(match, leg) {
  const book = match?.bookmakers?.find(b => b.title === leg.bookmaker);
  if (!book) return null;
  const market = book.markets?.find(m => m.key === (leg.market || 'h2h'));
  if (!market) return null;
  const outcome = (leg.market || 'h2h') === 'h2h'
    ? market.outcomes.find(o => o.name === leg.selection)
    : market.outcomes.find(o => o.side === leg.side && o.line === leg.line);
  return outcome && Number.isFinite(outcome.price) ? outcome.price : null;
}
