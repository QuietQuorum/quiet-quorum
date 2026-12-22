// The injury scout: who is out, from API-Football (free plan, 100 requests a day, key in the API_FOOTBALL_KEY secret).
// Twice a day it asks for the injury list of today's and tomorrow's games (2 requests each time, about 4 a day),
// and scoutReport() warns when a team misses several players. Severity 1 only: this warning has no record yet,
// so it informs the daily council but never stops a bet on its own. The post-mortem ledger keeps its record.
import { plain } from './romania.js';

const HOUR = 3600000, DAY = 24 * HOUR;
export const INJURY = { url: 'https://v3.football.api-sports.io', every: 12 * HOUR, firstHour: 5, out: 3, keepDays: 3 };

// Words that one source puts in a club's name and the other leaves out.
const FILLER = new Set(['fc', 'cf', 'afc', 'ac', 'sc', 'sv', 'fk', 'sk', 'cd', 'ud', 'rc', 'ss', 'as', 'us', 'club', 'de', 'calcio', 'football', '1', '1899', '1900', '1904', '1909']);
/** A club's name as both sources can agree on: no accents, no "FC" and the like. */
export const teamKey = name => plain(name).replace(/[-/&]/g, ' ').split(' ').filter(w => w && !FILLER.has(w)).join(' ');

export function injuryState(state) {
  state.scouts ||= {};
  return state.scouts.injuries ||= { at: 0, teams: {}, error: null, calls: 0, day: null };
}

const ymd = ms => new Date(ms).toISOString().slice(0, 10);

/** Fetch the lists when due. Never throws; problems are kept in s.error (shown, as a yes/no, in status.json). */
export async function scoutInjuries(state, { key, now = Date.now(), fetchJson } = {}) {
  const s = injuryState(state);
  if (!key) return s;
  if (now - s.at < INJURY.every || new Date(now).getUTCHours() < INJURY.firstHour) return s;
  const get = fetchJson || (async path => {
    const res = await fetch(INJURY.url + path, { headers: { 'x-apisports-key': key } });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  });
  s.at = now;
  if (s.day !== ymd(now)) { s.day = ymd(now); s.calls = 0; }
  const teams = {};
  const errors = [];
  for (const day of [ymd(now), ymd(now + DAY)]) {
    try {
      const data = await get('/injuries?date=' + day);
      s.calls++;
      const err = data.errors && (Array.isArray(data.errors) ? data.errors.join('; ') : Object.values(data.errors).join('; '));
      if (err) { errors.push(err); continue; }
      for (const r of data.response || []) {
        const k = teamKey(r.team?.name), at = Date.parse(r.fixture?.date);
        if (!k || !Number.isFinite(at) || !r.player?.name) continue;
        const list = teams[k] ||= [];
        if (!list.some(p => p.name === r.player.name && p.at === at)) list.push({ name: r.player.name, type: r.player.type || '', reason: r.player.reason || '', at, team: r.team.name });
      }
    } catch (error) { errors.push(error.message); }
  }
  // Keep the last good list when this round failed completely.
  if (Object.keys(teams).length || !errors.length) s.teams = teams;
  s.error = errors.length ? errors.join(' | ').slice(0, 300) : null;
  s.okAt = errors.length ? s.okAt || null : now;
  for (const [k, list] of Object.entries(s.teams)) { s.teams[k] = list.filter(p => now - p.at < INJURY.keepDays * DAY); if (!s.teams[k].length) delete s.teams[k]; }
  return s;
}

/** Players listed out of this match for one team (same game: within 6 hours of the kick-off). */
export function injuriesFor(state, match, side) {
  const s = state.scouts?.injuries;
  if (!s?.teams) return [];
  const name = teamKey(side === 'home' ? match.home_team : match.away_team), kick = Date.parse(match.commence_time);
  const list = s.teams[name] || Object.entries(s.teams).find(([k]) => k.length > 3 && name.length > 3 && (k.includes(name) || name.includes(k)))?.[1] || [];
  return list.filter(p => Math.abs(p.at - kick) < 6 * HOUR);
}

/** The scouts' warning: several players certain to miss the game. */
export function injuryFlags(state, match) {
  const flags = [];
  for (const side of ['home', 'away']) {
    const all = injuriesFor(state, match, side), out = all.filter(p => /missing/i.test(p.type));
    if (out.length >= INJURY.out) flags.push({ kind: 'injuries', side, against: true, severity: 1,
      text: (side === 'home' ? match.home_team : match.away_team) + ' miss ' + out.length + ' players: ' + out.slice(0, 6).map(p => p.name + (p.reason ? ' (' + p.reason.toLowerCase() + ')' : '')).join(', ') + (out.length > 6 ? ' and more' : '') + '.' +
        (all.length > out.length ? ' ' + (all.length - out.length) + ' more are doubtful.' : '') });
  }
  return flags;
}
