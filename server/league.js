// The league (owner, 11 Dec 2026): after the 30-day test the weakest AIs drop to a second division.
// They keep betting with their own rules, but their tickets show only on the fun page and, one AI at a time, in AI tickets.
// Seasons last four weeks; every AI starts a season with a fresh 200 RON wallet. At the end the best
// second-division AI (in profit, enough tickets) goes up and the worst first-division AI goes down.
// A second-division AI may change its tactics after a losing week to find its form: the tactics only
// reshape the tickets its own rules produce (stake size, ticket length, price range); they never invent picks.
import { AIS } from '../src/services/aiCatalog.js';
import { settledAt, ticketProfit } from '../src/services/aiStats.js';
import { alive, birth, nurseryState } from './nursery.js';
import { computeAwards } from '../src/services/awards.js';

const DAY = 86400000;
export const LEAGUE = {
  start: Date.parse('2026-12-19T12:00:00Z'),   // used when there is no test period (local app)
  seasonDays: 28,
  // The six the review council voted to retire. Each drops unless it finished the test in profit.
  candidates: ['slips', 'slipsScaled', 'elo', 'poisson', 'rebornPlus', 'unhinged'],
  minSettled: 5,                               // fewer settled tickets in a season: cannot go up or down
  // The owner's decisions after the test (22 Dec 2026), each applied once: a move to a division, or retirement for good.
  decisions: [
    { id: '2026-12-22-favorites', key: 'favorites', to: 2, text: 'Favorites goes down to the second division: the same favourites as Favorites singles, but tied together, lost five times faster over 14 seasons.' },
    { id: '2026-12-22-slips', key: 'slips', retire: true, text: '60 / 10 slips retires for good. A 60 RON stake on a 200 RON wallet went broke in every one of 14 seasons; 60 / 10 scaled carries the rules on.' },
  ],
};

// Ways a second-division AI can play its own picks. Rotated after a losing week.
export const TACTICS = {
  base: { label: 'Its usual game', note: 'Plays its own rules unchanged.' },
  steady: { label: 'Half stakes', note: 'Same picks, half the stake, to stop the bleeding.' },
  short: { label: 'Short prices only', note: 'Skips tickets with total odds above 3.50.' },
  pairs: { label: 'Two legs at most', note: 'Cuts longer tickets down to their two shortest legs.' },
  long: { label: 'Swing for it', note: 'Only tickets at total odds 2.50 or more, stake up by half.' },
};
const ROTATION = ['base', 'steady', 'short', 'pairs', 'long'];

export function leagueState(state) {
  state.league ||= { started: null, season: 0, seasonStart: null, seasonEnd: null, divisions: {}, history: [], tactics: {}, events: [], testSeasons: null };
  return state.league;
}
// AIs marked `secondDivision` in the catalog join there and keep their own rules: no tactics for them.
/** AIs retired for good: they place no more bets and leave the tables (their old tickets stay in the history). */
export const retiredKeys = state => new Set(state.league?.retired || []);
export const divisionOf = (state, key) => state.league?.divisions?.[key] || (AIS[key]?.secondDivision ? 2 : 1);
export const inSecond = (state, key) => divisionOf(state, key) === 2;

const SETTLED = new Set(['won', 'lost', 'void']);
const settledIn = (tickets, key, from, to) => tickets.filter(t => t.source === 'ai' && t.strategy === key && SETTLED.has(t.status)
  && settledAt(t) >= from && settledAt(t) < to);

/** Table rows for one division over the AIs' current wallet season: profit, staked, settled, ROI. */
export function table(state, division) {
  const retired = new Set([...(state.nursery?.born || []).filter(b => b.retired).map(b => b.key), ...retiredKeys(state)]);
  return Object.keys(AIS).filter(key => state.ais?.[key] && key !== 'manual' && !retired.has(key) && divisionOf(state, key) === division).map(key => {
    const season = state.ais[key].season || 1;
    const all = state.tickets.filter(t => t.source === 'ai' && t.strategy === key && (t.season || 1) === season);
    const done = all.filter(t => SETTLED.has(t.status));
    const profit = done.reduce((s, t) => s + ticketProfit(t), 0), staked = done.filter(t => t.status !== 'void').reduce((s, t) => s + t.stake, 0);
    return { key, profit: Math.round(profit * 100) / 100, staked: Math.round(staked * 100) / 100, settled: done.length, open: all.length - done.length, roi: staked ? profit / staked : 0 };
  }).sort((a, b) => b.profit - a.profit || b.roi - a.roi);
}

/** The profit of each AI over the current wallet season (used once, at the end of the test). */
function seasonProfit(state, key) {
  const season = state.ais[key]?.season || 1;
  return state.tickets.filter(t => t.source === 'ai' && t.strategy === key && (t.season || 1) === season && SETTLED.has(t.status))
    .reduce((s, t) => s + ticketProfit(t), 0);
}

function event(lg, now, kind, text, keys = []) {
  lg.events.unshift({ at: new Date(now).toISOString(), kind, text, keys });
  lg.events.length = Math.min(lg.events.length, 60);
}

/** Whether the league has begun: online when the test period has finished, locally from LEAGUE.start. */
export function leagueDue(state, now) {
  if (state.league?.started) return true;
  if (state.test) return Boolean(state.test.finished);
  return now >= LEAGUE.start;
}

/**
 * Called once per engine pass. Starts the league, ends seasons, rotates tactics.
 * Returns true while the league runs (new bets allowed). `newSeason(key)` resets a wallet.
 */
export function leagueTick(state, { now = Date.now(), newSeason }) {
  if (!leagueDue(state, now)) return false;
  const lg = leagueState(state);
  if (!lg.started) {
    const down = LEAGUE.candidates.filter(key => state.ais[key] && seasonProfit(state, key) <= 0);
    const spared = LEAGUE.candidates.filter(key => state.ais[key] && !down.includes(key));
    const testRows = table(state, 1);   // everyone is still in one division here
    lg.testSeasons = Object.fromEntries(Object.keys(state.ais).map(key => [key, state.ais[key].season || 1]));
    // Awards night: frozen now, on the test season, before every wallet starts again.
    lg.awards = { at: new Date(now).toISOString(), by: 'rules', version: 2, list: computeAwards({ tickets: state.tickets, seasons: lg.testSeasons, relations: state.social?.relations || {},
      keys: Object.keys(AIS).filter(k => state.ais[k] && !AIS[k].secondDivision) }) };
    lg.divisions = Object.fromEntries(Object.keys(AIS).filter(key => !AIS[key].secondDivision).map(key => [key, down.includes(key) ? 2 : 1]));
    for (const key of down) lg.tactics[key] = { name: 'base', since: new Date(now).toISOString(), tried: ['base'], history: [] };
    lg.started = new Date(now).toISOString();
    startSeason(state, lg, now, newSeason);
    newborn(state, lg, now, testRows, 0);
    event(lg, now, 'relegated', down.length ? down.map(k => AIS[k].name).join(', ') + ' drop to the second division after the test.' : 'Nobody drops: every candidate finished the test in profit.', down);
    if (spared.length) event(lg, now, 'spared', spared.map(k => AIS[k].name).join(', ') + ' finished the test in profit and stay up.', spared);
    joining(state, lg, now);
    return true;
  }
  joining(state, lg, now);
  decide(state, lg, now);
  if (now >= lg.seasonEnd) endSeason(state, lg, now, newSeason);
  rotateTactics(state, lg, now);
  return true;
}

/** The owner's decisions (LEAGUE.decisions), once each, while the league runs. */
function decide(state, lg, now) {
  lg.decided ||= []; lg.retired ||= [];
  for (const d of LEAGUE.decisions) {
    if (lg.decided.includes(d.id) || !state.ais[d.key]) continue;
    lg.decided.push(d.id);
    if (d.retire) {
      if (!lg.retired.includes(d.key)) lg.retired.push(d.key);
      state.ais[d.key].enabled = false;
      state.ais[d.key].note = 'Retired for good on ' + new Date(now).toISOString().slice(0, 10) + '. Open tickets still settle.';
      delete lg.tactics[d.key];
      event(lg, now, 'retired', d.text, [d.key]);
    } else {
      lg.divisions[d.key] = d.to;
      if (d.to === 2 && !AIS[d.key].secondDivision) lg.tactics[d.key] ||= { name: 'base', since: new Date(now).toISOString(), tried: ['base'], history: [] };
      if (d.to === 1) delete lg.tactics[d.key];
      event(lg, now, d.to === 2 ? 'relegated' : 'promoted', d.text, [d.key]);
    }
  }
}

/** New AIs that start in the second division: once each, also when the league is already running. */
function joining(state, lg, now) {
  const keys = Object.keys(AIS).filter(key => AIS[key].secondDivision && state.ais[key] && !lg.divisions[key]);
  if (!keys.length) return;
  for (const key of keys) lg.divisions[key] = 2;
  const names = keys.map(key => AIS[key].name);
  event(lg, now, 'joined', (names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names.at(-1) + ' join' : names[0] + ' joins') + ' the league in the second division.', keys);
}

function startSeason(state, lg, now, newSeason) {
  lg.season += 1;
  lg.seasonStart = now;
  lg.seasonEnd = now + LEAGUE.seasonDays * DAY;
  // The AIs that joined in the second division may already be playing when the league starts: their first wallet
  // is only days old, and a reset would throw away a ladder halfway up.
  for (const key of Object.keys(AIS)) if (state.ais[key] && key !== 'manual' && !(lg.season === 1 && AIS[key].secondDivision)) newSeason(key);
  event(lg, now, 'season', 'Season ' + lg.season + ' kicks off. Everyone starts again at 200 RON.');
}

function endSeason(state, lg, now, newSeason) {
  const one = table(state, 1), two = table(state, 2);
  const everyone = [...one, ...two], season = lg.season;
  // Awards night for the season (owner, 22 Dec 2026): frozen now, before the wallets start again. Both divisions take part.
  lg.seasonAwards ||= [];
  lg.seasonAwards.unshift({ id: 'season-' + season, season, at: new Date(now).toISOString(), by: 'rules', version: 2,
    list: computeAwards({ tickets: state.tickets, seasons: Object.fromEntries(everyone.map(r => [r.key, state.ais[r.key].season || 1])), relations: state.social?.relations || {}, keys: everyone.map(r => r.key) }) });
  lg.seasonAwards.length = Math.min(lg.seasonAwards.length, 12);
  event(lg, now, 'awards', 'Season ' + season + ' awards night: the envelopes are ready.', []);
  const up = two.find(r => r.settled >= LEAGUE.minSettled && r.profit > 0);
  const down = up && [...one].reverse().find(r => r.settled >= LEAGUE.minSettled);
  lg.history.unshift({ season: lg.season, from: new Date(lg.seasonStart).toISOString(), to: new Date(lg.seasonEnd).toISOString(), one, two,
    promoted: up && down ? up.key : null, relegated: up && down ? down.key : null });
  lg.history.length = Math.min(lg.history.length, 24);
  if (up && down) {
    lg.divisions[up.key] = 1; lg.divisions[down.key] = 2;
    delete lg.tactics[up.key];
    if (!AIS[down.key].secondDivision) lg.tactics[down.key] = { name: 'base', since: new Date(now).toISOString(), tried: ['base'], history: [] };
    event(lg, now, 'promoted', AIS[up.key].name + ' wins the second division (' + (up.profit >= 0 ? '+' : '') + up.profit.toFixed(2) + ' RON) and goes up.', [up.key]);
    event(lg, now, 'relegated', AIS[down.key].name + ' finishes bottom of the first division and goes down.', [down.key]);
  } else {
    event(lg, now, 'stay', 'Season ' + lg.season + ' ends with no swap: nobody in the second division made a profit over ' + LEAGUE.minSettled + '+ tickets.');
  }
  startSeason(state, lg, now, newSeason);
  newborn(state, lg, now, everyone, season);
}

/** Once a month (each season end, and at the start of the league): a newborn bred from the winners. */
function newborn(state, lg, now, rows, season) {
  const { born, note } = birth(state, rows, now, season);
  if (!born) { event(lg, now, 'nobirth', note); return; }
  state.ais[born.key] = { season: 1, deposit: 20000, enabled: true, lastScan: 0, note: 'Just born. Starts in the second division.' };
  lg.divisions[born.key] = 2;
  lg.tactics[born.key] = { name: 'base', since: new Date(now).toISOString(), tried: ['base'], history: [] };
  const parents = born.parents.map(p => AIS[p.key]?.name || p.key);
  event(lg, now, 'born', born.name + ' is born, bred from ' + (parents.length > 1 ? parents.slice(0, -1).join(', ') + ' and ' + parents.at(-1) : parents[0] + ' alone') + '. Starts in the second division.', [born.key, ...born.parents.map(p => p.key)]);
  if (born.replaced) {
    const old = born.replaced;
    if (state.ais[old]) { state.ais[old].enabled = false; state.ais[old].note = 'Retired to make room for a newborn.'; }
    event(lg, now, 'retired', (AIS[old]?.name || old) + ' retires to make room. Its tickets stay on record.', [old]);
  }
  nurseryState(state);
  return alive(state);
}

/** Mondays: a second-division AI that lost money over the last seven days tries the next tactic. */
function rotateTactics(state, lg, now) {
  const monday = new Date(now).getUTCDay() === 1, day = new Date(now).toISOString().slice(0, 10);
  if (!monday || lg.tacticsDay === day) return;
  lg.tacticsDay = day;
  for (const [key, t] of Object.entries(lg.tactics)) {
    if (divisionOf(state, key) !== 2) continue;
    const week = settledIn(state.tickets, key, now - 7 * DAY, now);
    if (!week.length) continue;
    const profit = Math.round(week.reduce((s, x) => s + ticketProfit(x), 0) * 100) / 100;
    t.history.unshift({ name: t.name, to: day, profit });
    t.history.length = Math.min(t.history.length, 12);
    if (profit >= 0) continue;
    const next = ROTATION.find(n => !t.tried.includes(n)) || ROTATION[(ROTATION.indexOf(t.name) + 1) % ROTATION.length];
    if (!t.tried.includes(next)) t.tried.push(next);
    t.name = next; t.since = new Date(now).toISOString();
    event(lg, now, 'tactics', AIS[key].name + ' lost ' + Math.abs(profit).toFixed(2) + ' RON last week and switches to: ' + TACTICS[next].label.toLowerCase() + '.', [key]);
  }
}

const round2 = v => Math.round(v * 100) / 100;

/** Reshape a second-division AI's new tickets with its current tactic. `cash` = money free in its wallet. */
export function applyTactic(state, key, tickets, cash = Infinity) {
  const name = state.league?.tactics?.[key]?.name;
  if (!inSecond(state, key) || !name || name === 'base') return tickets;
  const out = [];
  for (const t0 of tickets) {
    let t = { ...t0, tactic: name };
    if (name === 'steady') t.stake = Math.max(1, round2(t.stake / 2));
    if (name === 'short' && t.totalOdds > 3.5) continue;
    if (name === 'long') { if (t.totalOdds < 2.5) continue; t.stake = round2(Math.min(t.stake * 1.5, Math.max(t.stake, cash))); }
    if (name === 'pairs' && t.selections.length > 2 && !t.selections.some(s => s.builderId)) {
      const keep = [...t.selections].sort((a, b) => a.price - b.price).slice(0, 2);
      t.selections = t.selections.filter(s => keep.includes(s));
      t.totalOdds = round2(t.selections.reduce((p, s) => p * s.price, 1));
    }
    if (cash < t.stake) continue;
    cash -= t.stake;
    t.potentialReturn = round2(t.stake * t.totalOdds);
    out.push(t);
  }
  return out;
}

/** What the dashboard sees. */
export function leaguePublic(state, now = Date.now()) {
  const lg = state.league;
  const at = { candidates: LEAGUE.candidates, start: state.test ? state.test.end : LEAGUE.start, seasonDays: LEAGUE.seasonDays, minSettled: LEAGUE.minSettled, tactics: TACTICS };
  if (!lg?.started) return { ...at, started: null };
  return { ...at, started: lg.started, season: lg.season, seasonStart: lg.seasonStart, seasonEnd: lg.seasonEnd, divisions: lg.divisions,
    retired: lg.retired || [], history: lg.history, tactics: lg.tactics, events: lg.events, testSeasons: lg.testSeasons, awards: lg.awards || null, seasonAwards: lg.seasonAwards || [], now };
}
