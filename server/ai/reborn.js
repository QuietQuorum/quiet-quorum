// 60/10 REBORN: the owner's own rules, as fixed filters applied BEFORE any
// ticket is built. Clear favourites to win (1 or 2) in European top divisions,
// in good recent form. Two kinds of ticket:
//   main  60 RON, 2-4 matches, combined odds 2.00-3.00, next 72 hours
//   bomb  10 RON, 6-8 matches (10-12 when at least 10 qualify), next 7 days
import { availableFunds } from '../../src/services/practice.js';
import { FRIENDLY } from './ratings.js';
import { tableRows } from '../../src/services/standings.js';

const HOUR = 3600000, DAY = 24 * HOUR;

export const REBORN = {
  minPrice: 1.18, maxPrice: 1.75, maxMargin: 0.10,
  tableGames: 5,      // the table counts once both teams have played this many games
  tiredDays: 3, restGap: 2, // tired: 3 days of rest or fewer, and the opponent had at least 2 more
  europeDays: 4.5,    // a European game this soon after a league match means rotation risk
  main: { stake: 60, minLegs: 2, maxLegs: 4, minOdds: 2.00, maxOdds: 3.00, target: 2.40, hours: 72 },
  bomb: { stake: 10, minLegs: 6, smallMax: 8, bigFrom: 10, maxLegs: 12, hours: 7 * 24 },
};

// ESPN league numbers. European top divisions and UEFA competitions only:
// no second divisions, no cups (except Coppa Italia), nothing outside Europe.
export const REBORN_LEAGUES = new Set([
  '700', '740', '720', '730', '710',            // England, Spain, Germany, Italy, France
  '725', '715', '3901', '3946', '735',          // Netherlands, Portugal, Belgium, Turkey, Scotland
  '3955', '3907', '3913', '3944', '5347',       // Greece, Austria, Denmark, Switzerland, Czechia
  '3945', '3960', '10747',                      // Sweden, Norway, Romania
  '775', '776', '20296',                        // Champions, Europa and Conference League
  '3956',                                       // Coppa Italia
]);
const EUROPE = new Set(['775', '776', '20296']);
const ITALIAN = new Set(['730', '3956']);
const ITALY_OK = new Set(['110', '2572', '112', '104']); // Inter, Como, Lazio, Roma
// Dortmund, Sporting CP, Fenerbahce, Aston Villa, Stuttgart, Atalanta, Getafe, PSV, Tottenham.
const NEVER = new Set(['124', '2250', '436', '362', '134', '105', '2922', '148', '367']);

/** League and team rules. `teamLeague(id)` gives a club's home league number. */
export function rebornMatchAllowed(match, teamLeague = () => undefined) {
  if (!REBORN_LEAGUES.has(String(match.league))) return false;
  const ids = [String(match.homeId), String(match.awayId)];
  if (ids.some(id => NEVER.has(id))) return false;
  if (ITALIAN.has(String(match.league))) return ids.some(id => ITALY_OK.has(id));
  // European cups: other Italian clubs are out too.
  return !ids.some(id => teamLeague(id) === '730' && !ITALY_OK.has(id));
}

const summary = games => ({ n: games.length, won: games.filter(g => g.gf > g.ga).length,
  points: games.reduce((s, g) => s + (g.gf > g.ga ? 3 : g.gf === g.ga ? 1 : 0), 0),
  diff: games.reduce((s, g) => s + g.gf - g.ga, 0) });

/**
 * Form of the backed team, or null when it does not pass: at least 3 wins and a
 * positive goal difference in the last 5 games, more points than the opponent,
 * and at least 60% of the points in its last home (or away) games.
 */
export function rebornForm(records, match, side, now) {
  const recent = games => (games || []).filter(g => now - g.date <= 100 * DAY);
  const id = side === 'home' ? match.homeId : match.awayId;
  const other = side === 'home' ? match.awayId : match.homeId;
  const me = summary(recent(records?.get(id)?.last)), them = summary(recent(records?.get(other)?.last));
  const venue = summary(recent(records?.get(id)?.[side]));
  if (me.n < 5 || them.n < 5 || venue.n < 3) return null;
  if (me.won < 3 || me.diff <= 0 || me.points <= them.points) return null;
  if (venue.points < 0.6 * 3 * venue.n) return null;
  return { me, them, venue };
}

/**
 * Table check: the backed team must be above its opponent in the same league
 * table. Returns null when it is not, { gap: 0 } when the table says nothing yet.
 */
export function rebornTable(standings, match, side) {
  const t = tableRows(standings, match);
  if (!t || Math.min(t.home.played, t.away.played) < REBORN.tableGames) return { gap: 0 };
  const me = t[side], them = t[side === 'home' ? 'away' : 'home'];
  return me.rank < them.rank ? { gap: (them.rank - me.rank) / t.teams, me, them } : null;
}

/** Kickoff times of every Champions, Europa and Conference League game per team id. */
export function europeanGames(matches) {
  const out = new Map();
  for (const m of matches) {
    if (!EUROPE.has(String(m.league))) continue;
    for (const id of [m.homeId, m.awayId]) out.set(String(id), [...(out.get(String(id)) || []), Date.parse(m.commence_time)]);
  }
  return out;
}

/** True when the backed team, but not its opponent, plays in Europe within days after this match. */
export function europeNext(games, match, side) {
  if (EUROPE.has(String(match.league))) return false;
  const start = Date.parse(match.commence_time);
  const soon = id => (games.get(String(id)) || []).some(t => t > start && t - start <= REBORN.europeDays * DAY);
  const [me, them] = side === 'home' ? [match.homeId, match.awayId] : [match.awayId, match.homeId];
  return soon(me) && !soon(them);
}

/** Kickoff times of every competitive game in the feed per team id. */
export function feedGames(matches) {
  const out = new Map();
  for (const m of matches) {
    if (FRIENDLY.has(String(m.league))) continue;
    for (const id of [m.homeId, m.awayId]) out.set(String(id), [...(out.get(String(id)) || []), Date.parse(m.commence_time)]);
  }
  return out;
}

/** Days of rest before this match for both teams: { me, them, tired }. Null when unknown. */
export function rebornRest(records, games, match, side) {
  const start = Date.parse(match.commence_time);
  const rest = id => {
    // The last finished game, or a later one that is played before this match.
    const times = [...(records?.get(id)?.last || []).map(g => g.date), ...(games.get(String(id)) || [])].filter(t => t < start - 12 * HOUR);
    return times.length ? Math.round((start - Math.max(...times)) / DAY) : null;
  };
  const [me, them] = side === 'home' ? [rest(match.homeId), rest(match.awayId)] : [rest(match.awayId), rest(match.homeId)];
  if (me === null || them === null) return null;
  return { me, them, tired: me <= REBORN.tiredDays && them - me >= REBORN.restGap };
}

/* ------------------------------------------------ 60/10 REBORN+ extras --- */

// No feed has these two prices, so they are worked out from the ones it has.
export const PLUS = {
  awayMax: 2.60,            // X2 only when the away win itself is priced above 1.75, up to this
  overGames: 4, overAverage: 3,
  builderMargin: 1.04,     // a Bet Builder price is assumed to carry about 4% more margin than the single pick
  // At most this many X2 picks and Bet Builders with over 1.5 goals on each ticket.
  caps: { main: { double: 1, builder: 1 }, bomb: { double: 3, builder: 3 } },
};

/** X2 price: the same as splitting the stake over the draw and the away win. */
export const doublePrice = (draw, away) => Math.floor(100 / (1 / draw + 1 / away) + 1e-9) / 100;

/** Chance of 2 or more goals, from the fair chance of going over `line` (Poisson total). */
export function overOneHalf(line, fairOver) {
  const below = (mean, max) => { let term = Math.exp(-mean), sum = term; for (let k = 1; k <= max; k++) sum += term *= mean / k; return sum; };
  let lo = 0.1, hi = 9;
  for (let i = 0; i < 50; i++) { const mid = (lo + hi) / 2; 1 - below(mid, Math.floor(line)) < fairOver ? (lo = mid) : (hi = mid); }
  return 1 - below((lo + hi) / 2, 1);
}

/** Mean of a Poisson goal count whose chance of going over `line` is `fairOver`. */
function poissonMean(line, fairOver) {
  const below = (mean, max) => { let term = Math.exp(-mean), sum = term; for (let k = 1; k <= max; k++) sum += term *= mean / k; return sum; };
  let lo = 0.1, hi = 9;
  for (let i = 0; i < 50; i++) { const mid = (lo + hi) / 2; 1 - below(mid, Math.floor(line)) < fairOver ? (lo = mid) : (hi = mid); }
  return (lo + hi) / 2;
}

/**
 * Chance that a pick AND 2+ goals both happen, for a Bet Builder. Goals are two
 * independent Poisson counts with the total that matches the goals line and the
 * split that matches the pick's own fair chance. The only ways the pick wins
 * with fewer than 2 goals: 1-0 (home), 0-1 (away), 0-0 or 0-1 (away or draw).
 */
export function builderChance(side, fairPick, line, fairOver) {
  const m = poissonMean(line, fairOver);
  const pmf = rate => { const p = [Math.exp(-rate)]; for (let k = 1; k <= 15; k++) p.push(p[k - 1] * rate / k); return p; };
  const homeWin = share => {
    const h = pmf(m * share), a = pmf(m * (1 - share));
    let p = 0;
    for (let i = 0; i < h.length; i++) for (let j = 0; j < i && j < a.length; j++) p += h[i] * a[j];
    return p;
  };
  const awayWin = share => homeWin(1 - share);
  // Split of the goals that reproduces the pick's chance.
  const target = side === 'home' ? fairPick : side === 'away' ? fairPick : 1 - fairPick;
  const f = side === 'away' ? awayWin : homeWin;
  let lo = 0.02, hi = 0.98;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2, v = f(mid);
    if (side === 'away' ? v < target : v < target) (side === 'away' ? (hi = mid) : (lo = mid)); else (side === 'away' ? (lo = mid) : (hi = mid));
  }
  const share = (lo + hi) / 2, home = m * share, away = m * (1 - share);
  const fewGoals = side === 'home' ? home * Math.exp(-m) : side === 'away' ? away * Math.exp(-m) : Math.exp(-m) * (1 + away);
  return Math.max(0.01, fairPick - fewGoals);
}

/** The last 5 games of both teams: an open game has 2+ goals in 4 of them for each, and 3+ goals a game on average. */
function openGame(records, match, now) {
  const last = [match.homeId, match.awayId].map(id => (records.get(id)?.last || []).filter(g => now - g.date <= 100 * DAY));
  const high = last.map(l => l.filter(g => g.gf + g.ga >= 2).length);
  if (last.some(l => l.length < 5) || high.some(n => n < PLUS.overGames)) return null;
  const average = last.flat().reduce((s, g) => s + g.gf + g.ga, 0) / last.flat().length;
  return average >= PLUS.overAverage ? { high, average } : null;
}

/** Keeps picks in order while each extra market stays within its limit. */
const within = (legs, caps) => Object.entries(caps).every(([kind, max]) => legs.filter(c => kind === 'builder' ? c.builder : c.option.market === kind).length <= max);

function candidates(matches, { now, models, standings, europe, games, main, readOptions, hours, used, plus }) {
  const out = [];
  for (const match of matches) {
    const kickoff = Date.parse(match.commence_time);
    if (used.has(match.id) || match.archived || !(kickoff > now + 5 * 60000 && kickoff <= now + hours * HOUR)) continue;
    if ((match.statusName && match.statusName !== 'STATUS_SCHEDULED') || match.resumed) continue;   // resumed games cannot be bet at Betano/Superbet
    if (!rebornMatchAllowed(match, id => models.homeLeague.get(id))) continue;
    const options = readOptions(match, now, { includeExtra: false });
    for (const o of options) {
      if (o.market !== 'h2h' || o.side === 'draw' || o.margin > REBORN.maxMargin) continue;
      // REBORN+: the better team plays away at a longer price, so the draw is covered too.
      const draw = plus && o.side === 'away' && o.price > REBORN.maxPrice && o.price <= PLUS.awayMax &&
        options.find(x => x.market === 'h2h' && x.side === 'draw' && x.bookmaker === o.bookmaker);
      const use = draw ? { ...o, market: 'double', side: 'drawAway', price: doublePrice(draw.price, o.price), fair: o.fair + draw.fair,
        selection: match.away_team + ' or draw' } : o;
      if (use.price < REBORN.minPrice || use.price > REBORN.maxPrice) continue;
      const form = rebornForm(models.records, match, o.side, now);
      if (!form) continue;
      const table = rebornTable(standings, match, o.side);
      if (!table) continue;
      // Rotation risk: never on the main ticket, and ranked lower for the bomb.
      const rotation = europeNext(europe, match, o.side);
      const rest = rebornRest(models.records, games, match, o.side);
      const tired = Boolean(rest?.tired);
      if ((rotation || tired) && main) continue;
      // REBORN+: in an open game the pick goes into a Bet Builder with over 1.5 goals.
      const goals = plus && openGame(models.records, match, now);
      const line = goals && options.find(x => x.market === 'total' && x.side === 'over' && x.margin <= REBORN.maxMargin);
      let builder = null, pick = use;
      if (line) {
        const joint = builderChance(use.side, use.fair, line.line, line.fair);
        const price = Math.floor(100 * use.price * (use.fair / joint) / PLUS.builderMargin) / 100;
        if (price > use.price) {
          builder = { joint, price, single: use, line: line.line, ...goals };
          pick = { ...use, price, fair: joint };
        }
      }
      out.push({ match, option: pick, fair: pick.fair, builder, form, table, rotation, rest, side: o.side,
        score: use.fair + (form.me.points - form.them.points) / 15 * 0.5 + form.venue.points / (3 * form.venue.n) * 0.25 +
          table.gap * 0.2 - (rotation ? 0.25 : 0) - (tired ? 0.25 : 0) });
    }
  }
  // Best first, every team at most once.
  const seen = new Set();
  return out.sort((a, b) => b.score - a.score).filter(c => {
    const teams = [c.match.homeId, c.match.awayId];
    if (teams.some(t => seen.has(t))) return false;
    teams.forEach(t => seen.add(t));
    return true;
  });
}

const product = legs => legs.reduce((p, c) => p * c.option.price, 1);

/**
 * Only the best `max` Bet Builders stay builders; any later one is played as the
 * plain pick (the match stays on the ticket, without the goals).
 */
function limitBuilders(pool, max) {
  let kept = 0;
  return pool.map(c => {
    if (!c.builder) return c;
    if (kept < max) { kept++; return c; }
    const single = c.builder.single;
    return { ...c, builder: null, option: single, fair: single.fair };
  });
}

function bestMain(pool, caps) {
  const rule = REBORN.main, top = pool.slice(0, 14);
  let best = null, bestScore = -Infinity;
  const extend = (legs, start) => {
    const odds = Number(product(legs).toFixed(2));
    if (odds > rule.maxOdds || (caps && !within(legs, caps))) return;
    if (legs.length >= rule.minLegs && odds >= rule.minOdds) {
      const score = legs.reduce((s, c) => s + c.score, 0) / legs.length - 0.5 * Math.abs(Math.log(odds / rule.target));
      if (score > bestScore) { best = legs; bestScore = score; }
    }
    if (legs.length === rule.maxLegs) return;
    for (let i = start; i < top.length; i++) extend([...legs, top[i]], i + 1);
  };
  extend([], 0);
  return best;
}

function bestBomb(pool, caps) {
  const rule = REBORN.bomb;
  if (caps) pool = pool.reduce((kept, c) => within([...kept, c], caps) ? [...kept, c] : kept, []);
  if (pool.length < rule.minLegs) return null;
  return pool.slice(0, pool.length >= rule.bigFrom ? rule.maxLegs : rule.smallMax);
}

/** Shares of the bankroll for 60/10 REBORN scaled. Main 10% until 22 Dec 2026, then 5% (owner, after the test: smaller falls). */
export const SCALED = { main: 0.05, bomb: 0.01 };
/** Stake for 60/10 REBORN scaled: a share of the bankroll, at least 1 RON (in cents). */
export const scaledStake = (tier, bankroll) => Math.max(100, Math.floor(bankroll * (tier === 'main' ? SCALED.main : SCALED.bomb)));

/**
 * The legs a pick puts on a ticket: one, or for a Bet Builder the pick and over 1.5
 * goals on the same match. The over leg carries the extra price, so the two legs
 * multiply to the builder price, and its chance is the chance given the pick won.
 */
function legsOf(c) {
  if (!c.builder) return [c];
  const b = c.builder, id = c.match.id + '-builder';
  const shared = { builderId: id, builderPrice: b.price };
  return [{ ...c, option: b.single, fair: b.single.fair, extra: shared },
    { ...c, fair: b.joint / b.single.fair, option: { ...b.single, market: 'total', side: 'over', line: 1.5, selection: 'Total goals - over 1.5', price: Number((b.price / b.single.price).toFixed(3)) },
      extra: { ...shared, builderWith: b.single.side },
      why: 'Bet Builder with ' + b.single.selection + ': 2+ goals in ' + b.high[0] + ' and ' + b.high[1] + ' of the last 5 games of the two teams, ' +
        b.average.toFixed(1) + ' goals a game · builder price ' + b.price.toFixed(2) + ' estimated from the result and over ' + b.line + ' odds' }];
}

/**
 * Returns the new tickets: at most one main and one bomb, and one of each open at a time.
 * `stakeFor(tier, bankroll)` (cents) replaces the fixed 60 / 10 RON; the picks stay the same.
 */
export function reborn(wallet, matches, { now, models, later = [], standings = {}, readOptions, key = 'reborn', stakeFor, plus = false }) {
  if (!models?.records) return [];
  const mine = wallet.tickets.filter(t => t.autoRun);
  const used = new Set(mine.flatMap(t => t.selections.map(s => s.matchId)));
  const ids = new Set(matches.map(m => m.id));
  const all = [...matches, ...later.filter(m => !ids.has(m.id))];
  const europe = europeanGames(all), games = feedGames(all);
  let cash = availableFunds(wallet);
  // Money in hand plus money on open tickets, so an open ticket does not shrink the next stake.
  const bankroll = cash + mine.filter(t => t.status === 'pending').reduce((s, t) => s + Math.round(t.stake * 100), 0);
  const tickets = [];
  for (const [tier, pick] of [['main', bestMain], ['bomb', bestBomb]]) {
    const rule = REBORN[tier], cents = stakeFor ? stakeFor(tier, bankroll) : rule.stake * 100;
    if (cash < cents || mine.some(t => t.status === 'pending' && t.tier === tier)) continue;
    let pool = candidates(all, { now, models, standings, europe, games, main: tier === 'main', readOptions, hours: rule.hours, used, plus });
    if (plus) pool = limitBuilders(pool, PLUS.caps[tier].builder);
    const legs = pick(pool, plus ? PLUS.caps[tier] : undefined);
    if (!legs) continue;
    legs.forEach(c => used.add(c.match.id));
    cash -= cents;
    const odds = Number(product(legs).toFixed(2));
    const chance = legs.reduce((p, c) => p * c.fair, 1);
    tickets.push({ id: crypto.randomUUID(), autoRun: true, source: 'ai', strategy: key, tier, currency: 'RON',
      status: 'pending', datePlaced: new Date(now).toISOString(),
      matchDate: new Date(Math.min(...legs.map(c => Date.parse(c.match.commence_time)))).toISOString(),
      stake: cents / 100, totalOdds: odds, potentialReturn: Math.floor(cents * odds) / 100,
      rationale: (tier === 'main' ? 'Main ticket' : 'Bomb') + ': ' + legs.length + ' matches at ' + odds.toFixed(2) +
        ' · about ' + (chance * 100).toFixed(chance < 0.1 ? 1 : 0) + '% chance',
      selections: legs.flatMap(c => legsOf(c)).map(c => ({ competition: c.match.sport_title, matchId: c.match.id, matchDate: c.match.commence_time,
        teams: [c.match.home_team, c.match.away_team], matchTitle: c.match.home_team + ' vs ' + c.match.away_team,
        bookmaker: c.option.bookmaker, market: c.option.market, ...(c.option.market === 'total' ? { line: c.option.line } : {}), selection: c.option.selection, side: c.option.side,
        price: c.option.price, openingPrice: c.option.price, marketProbability: c.fair, probability: c.fair, ...c.extra,
        rationale: c.why || 'Won ' + c.form.me.won + ' of the last 5 (' + c.form.me.points + ' points, opponent ' + c.form.them.points +
          '), ' + c.form.venue.points + ' of ' + 3 * c.form.venue.n + ' points ' + (c.side === 'home' ? 'at home' : 'away') +
          (c.table.me ? ' · table: ' + c.table.me.rank + ' against ' + c.table.them.rank : '') +
          (c.rest ? ' · rest: ' + c.rest.me + ' days against ' + c.rest.them : '') +
          (c.rotation ? ' · European game a few days later' : '') +
          (c.option.market === 'double' ? ' · plays away, so the draw is covered; price worked out from the draw and away odds' : '') })) });
  }
  return tickets;
}
