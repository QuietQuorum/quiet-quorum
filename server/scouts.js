// The scouts. They place no bets: they watch what happens to a match before
// kick-off and warn the daily council (server/daily.js).
//   Price scout:   the 1X2 price from the opening line to now (ESPN gives the
//                  bookmaker's opening price; every pass adds a point).
//   Line-up scout: about an hour before kick-off ESPN posts the starting XIs.
//                  A team's regulars are the players who started 3 of its last 5
//                  games; a regular missing from the XI is reported.
//   Rest scout:    days since each team's last game.
// Every Monday the scouts hold a post-mortem of last week: which favourites lost,
// which warnings came before, and a running record per warning (state.scouts.ledger).
import { getResults, getSummary, isTsdb } from './feed.js';
import { log } from './log.js';
import LAB from './ai/signals.json' with { type: 'json' };
import { injuriesFor, injuryFlags } from './injuries.js';

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;

export const SCOUT = {
  keepDays: 12,                 // price and line-up records kept this long after kick-off
  lineupFrom: 80 * MIN,         // ESPN posts line-ups about an hour before kick-off
  lineupUntil: 10 * MIN,        // ...and we stop asking ten minutes after it
  retry: 10 * MIN,              // no line-up yet: ask again after this long
  requests: 40,                 // ESPN summaries per pass at most
  drift: 0.03, bigDrift: 0.06,  // market chance moved by 3 / 6 points
  regular: 3,                   // started 3 of the last 5 = a regular
  missing: 2, manyMissing: 4,   // regulars missing from the XI
  tired: 3.5, restGap: 2,       // 3.5 days or less of rest, 2+ days less than the opponent
};

export function scoutState(state) {
  state.scouts ||= {};
  const s = state.scouts;
  s.prices ||= {}; s.lineups ||= {}; s.teams ||= {}; s.postmortems ||= []; s.ledger ||= {};
  return s;
}

const SIDES = ['home', 'draw', 'away'];
const pct = v => Math.round(v * 100) + '%';
const fairOf = prices => { const inv = prices.map(p => 1 / p), sum = inv.reduce((a, b) => a + b, 0); return inv.map(x => x / sum); };
const teamOf = (m, side) => side === 'home' ? m.home_team : m.away_team;

/** The main bookmaker's 1X2 (not the Odds API books): prices and opening prices, home/draw/away. */
export function h2hPrices(match) {
  for (const book of match.bookmakers || []) {
    if (book.extra) continue;
    const market = book.markets?.find(k => k.key === 'h2h');
    if (!market) continue;
    const get = name => market.outcomes.find(o => o.name === name);
    const outs = [get(match.home_team), get('Draw'), get(match.away_team)];
    if (!outs.every(o => o?.price > 1)) continue;
    const open = outs.map(o => o.open);
    return { book: book.title, prices: outs.map(o => o.price), open: open.every(p => p > 1) ? open : null };
  }
  return null;
}

/* ------------------------------------------------------- price scout --- */

/**
 * Every pass: the current 1X2 price of each upcoming match, a new point only when
 * it changed. Also keeps each team's rest before the game (from the models).
 */
export function recordPrices(state, matches, { now = Date.now(), models } = {}) {
  const s = scoutState(state);
  for (const m of matches) {
    const kickoff = Date.parse(m.commence_time);
    if (!(kickoff > now) || (m.statusName && m.statusName !== 'STATUS_SCHEDULED')) continue;
    const q = h2hPrices(m);
    if (!q) continue;
    const e = s.prices[m.id] ||= { k: kickoff, title: m.home_team + ' vs ' + m.away_team, teams: [m.home_team, m.away_team], ids: [m.homeId, m.awayId], comp: m.sport_title, pts: [] };
    e.k = kickoff;
    if (q.open && !e.open) e.open = q.open;
    const t = Math.round(now / MIN), last = e.pts.at(-1);
    if (!last || q.prices.some((p, i) => p !== last[i + 1])) e.pts.push([t, ...q.prices]);
    if (e.pts.length > 48) e.pts.splice(1, e.pts.length - 48);
    e.seen = t;
    if (models?.records) {
      const lastGame = id => models.records.get(id)?.last?.[0]?.date;
      e.rest = [m.homeId, m.awayId].map(id => { const d = lastGame(id); return d && d < kickoff ? Math.round((kickoff - d) / DAY * 10) / 10 : null; });
    }
  }
  for (const [id, e] of Object.entries(s.prices)) if (e.k < now - SCOUT.keepDays * DAY) delete s.prices[id];
  for (const [id, e] of Object.entries(s.lineups)) if (e.k < now - SCOUT.keepDays * DAY) delete s.lineups[id];
}

/** How the market chance of each outcome moved from the opening line to the latest price (before kick-off). */
export function priceMove(entry) {
  if (!entry?.pts?.length) return null;
  const first = entry.open || entry.pts[0].slice(1), latest = entry.pts.at(-1).slice(1);
  const a = fairOf(first), b = fairOf(latest);
  return Object.fromEntries(SIDES.map((side, i) => [side, { from: a[i], to: b[i], change: b[i] - a[i], open: first[i], price: latest[i] }]));
}

/* ----------------------------------------------------- line-up scout --- */

function starters(summary) {
  const out = {};
  for (const r of summary?.rosters || []) {
    const xi = (r.roster || []).filter(p => p.starter && p.athlete?.id).map(p => [String(p.athlete.id), p.athlete.shortName || p.athlete.displayName]);
    if (xi.length >= 11) out[r.homeAway] = { team: String(r.team?.id || ''), xi };
  }
  return out.home && out.away ? out : null;
}

function remember(s, team, event, at, xi) {
  const t = s.teams[team] ||= { xis: [] };
  if (t.xis.some(x => x.ev === event)) return;
  t.xis.push({ ev: event, at, xi });
  t.xis.sort((a, b) => b.at - a.at);
  t.xis = t.xis.slice(0, 6);
}

/** Players who started at least 3 of the team's last 5 games before `before`. */
export function regulars(s, team, before) {
  const xis = (s.teams[team]?.xis || []).filter(x => x.at < before).slice(0, 5);
  if (xis.length < 4) return null;
  const count = new Map();
  for (const x of xis) for (const [id, name] of x.xi) count.set(id, { name, n: (count.get(id)?.n || 0) + 1 });
  return [...count.entries()].filter(([, v]) => v.n >= SCOUT.regular).map(([id, v]) => ({ id, name: v.name, started: v.n, of: xis.length }));
}

/**
 * Every pass: the starting XIs of matches about to begin, compared with each
 * team's regulars. A team seen for the first time is learned from its last
 * five games (one ESPN request each, once).
 */
export async function scoutLineups(state, matches, { now = Date.now(), first = [] } = {}) {
  const s = scoutState(state);
  let budget = SCOUT.requests;
  const want = matches.filter(m => {
    const k = Date.parse(m.commence_time);
    if (isTsdb(m.id) || !m.homeId || k - now > SCOUT.lineupFrom || now - k > SCOUT.lineupUntil) return false;
    const seen = s.lineups[m.id];
    return !seen?.home && !(seen?.tried > now - SCOUT.retry);
  }).sort((a, b) => (first.includes(b.id) - first.includes(a.id)) || Date.parse(a.commence_time) - Date.parse(b.commence_time));
  for (const m of want) {
    if (budget-- <= 0) break;
    const k = Date.parse(m.commence_time);
    let summary;
    try { summary = await getSummary(m.id); } catch (error) { log.warn('Line-up scout: ' + m.id + ' ' + error.message); continue; }
    const xi = starters(summary);
    if (!xi) { s.lineups[m.id] = { k, tried: now }; continue; }
    const report = { k, at: now };
    for (const side of ['home', 'away']) {
      const team = xi[side].team || String(side === 'home' ? m.homeId : m.awayId);
      // Learn the team's last games once (ESPN lists them on the summary).
      if ((s.teams[team]?.xis || []).filter(x => x.at < k).length < 4) {
        const last = (summary.lastFiveGames || []).find(g => String(g.team?.id) === team)?.events || [];
        for (const ev of last) {
          const at = Date.parse(ev.gameDate);
          if (!(at < k) || s.teams[team]?.xis.some(x => x.ev === String(ev.id)) || budget-- <= 0) continue;
          try {
            const past = starters(await getSummary(ev.id));
            const mine = past && Object.values(past).find(p => p.team === team);
            if (mine) remember(s, team, String(ev.id), at, mine.xi);
          } catch { /* skipped: the record is just shorter */ }
        }
      }
      const regs = regulars(s, team, k);
      const ids = new Set(xi[side].xi.map(([id]) => id));
      report[side] = regs ? { regulars: regs.length, missing: regs.filter(r => !ids.has(r.id)).map(r => r.name) } : { regulars: null, missing: [] };
      remember(s, team, String(m.id), k, xi[side].xi);
    }
    s.lineups[m.id] = report;
  }
}

/* ------------------------------------------------------------ report --- */

/** What 14 seasons say about a warning (server/scripts/signal-lab.js), as one sentence, or null. */
export function labNote(kind) {
  const r = LAB.signals?.find(x => x.key === kind);
  if (!r || !r.n) return null;
  const lead = kind === 'steam' ? 'In ' + r.n + ' past games where money came in on the underdog like this, the favourite still won '
    : 'In ' + r.n + ' past games like this the favourite won ';
  return lead + pct(r.won / r.n) + '; the opening price said ' + pct(r.openExpected / r.n) +
    ', the closing price ' + pct(r.closeExpected / r.n) + '. ' + (r.z >= 2 ? 'The market overreacted a little.' : r.z <= -2 ? 'Even the closing price missed it.' : 'The latest price already has it right.');
}

/**
 * Everything the scouts know about a match: price moves, line-ups, rest, and
 * the warnings that follow from them. Each warning: { kind, side (the team it is about),
 * against (true = bad for that team), severity 1 or 2, text }.
 */
export function scoutReport(state, match) {
  const s = scoutState(state);
  const entry = s.prices[match.id], lineup = s.lineups[match.id];
  const move = priceMove(entry);
  const flags = [];
  if (move) for (const side of ['home', 'away']) {
    const d = move[side], team = teamOf(match, side);
    if (d.change <= -SCOUT.drift) flags.push({ kind: 'drift', side, against: true, severity: d.change <= -SCOUT.bigDrift ? 2 : 1,
      text: team + ' drifted from ' + d.open.toFixed(2) + ' to ' + d.price.toFixed(2) + ': the market now gives ' + pct(d.to) + ', it opened at ' + pct(d.from) + '. Money is going the other way.' });
    else if (d.change >= SCOUT.drift) flags.push({ kind: 'steam', side, against: false, severity: d.change >= SCOUT.bigDrift ? 2 : 1,
      text: team + ' shortened from ' + d.open.toFixed(2) + ' to ' + d.price.toFixed(2) + ' (' + pct(d.from) + ' to ' + pct(d.to) + '). Money is coming in on them.' });
  }
  if (lineup?.home) for (const side of ['home', 'away']) {
    const l = lineup[side], n = l.missing.length;
    if (l.regulars && n >= SCOUT.missing) flags.push({ kind: 'lineup', side, against: true, severity: n >= SCOUT.manyMissing ? 2 : 1,
      text: teamOf(match, side) + ' start without ' + n + ' of their ' + l.regulars + ' regulars: ' + l.missing.join(', ') + '.' });
  }
  const rest = entry?.rest;
  if (rest && rest.every(Number.isFinite)) for (const [i, side] of [[0, 'home'], [1, 'away']]) {
    const mine = rest[i], theirs = rest[1 - i];
    if (mine <= SCOUT.tired && theirs - mine >= SCOUT.restGap) flags.push({ kind: 'rest', side, against: true, severity: 1,
      text: teamOf(match, side) + ' had ' + Math.round(mine) + ' days of rest, the opponent ' + Math.round(theirs) + '.' });
  }
  flags.push(...injuryFlags(state, match));
  for (const f of flags) { const note = labNote(f.kind); if (note) f.lab = note; }
  const hurt = { home: injuriesFor(state, match, 'home'), away: injuriesFor(state, match, 'away') };
  return { move, lineup: lineup?.home ? { home: lineup.home, away: lineup.away, at: lineup.at } : null, rest: rest || null, flags,
    injuries: hurt.home.length || hurt.away.length ? hurt : null,
    pts: entry?.pts?.length || 0 };
}

/* ------------------------------------------------------- post-mortem --- */

const ymd = ms => new Date(ms).toISOString().slice(0, 10).replaceAll('-', '');
export function mondayOf(now) {
  const d = new Date(now); d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.getTime();
}

/**
 * Once a week (Monday): last week's favourites (market chance 50%+ at the last
 * price before kick-off), which of them lost, and which warnings came before.
 * Adds every favourite to a running record per warning, so over the weeks it shows
 * whether favourites with a warning lose more often than their price said.
 */
export async function postMortem(state, { now = Date.now(), force = false } = {}) {
  const s = scoutState(state);
  const monday = mondayOf(now), week = new Date(monday - 7 * DAY).toISOString().slice(0, 10);
  if (!force && (s.postmortems[0]?.week === week || now - monday < 6 * HOUR)) return null;
  const games = Object.entries(s.prices).filter(([, e]) => e.k >= monday - 7 * DAY && e.k < monday);
  if (!games.length) return null;
  const days = new Set();
  for (const [, e] of games) for (const d of [-1, 0, 1]) days.add(ymd(e.k + d * DAY));
  const { results, checked } = await getResults([...days]);
  if (checked.size < days.size) return null;      // try again next pass
  const rows = [];
  for (const [id, e] of games) {
    const r = results[id];
    if (!r || r.void || !Number.isFinite(r.homeScore)) continue;
    const move = priceMove(e);
    const side = move.home.to >= move.away.to ? 'home' : 'away';
    if (move[side].to < 0.5) continue;
    const won = side === 'home' ? r.homeScore > r.awayScore : r.awayScore > r.homeScore;
    const match = { id, home_team: e.teams[0], away_team: e.teams[1] };
    const flags = scoutReport(state, match).flags;
    const against = flags.filter(f => f.side === side ? f.against : !f.against);
    rows.push({ id, title: e.title, comp: e.comp, k: e.k, side, team: e.teams[side === 'home' ? 0 : 1], price: move[side].price, chance: move[side].to,
      open: move[side].from, won, score: r.homeScore + '–' + r.awayScore, warnings: against.map(f => ({ kind: f.kind, severity: f.severity, text: f.text })) });
  }
  if (!rows.length) return null;
  const add = (key, row) => {
    const l = s.ledger[key] ||= { n: 0, won: 0, expected: 0 };
    l.n++; l.won += row.won ? 1 : 0; l.expected = Math.round((l.expected + row.chance) * 1000) / 1000;
  };
  const summary = {};
  for (const row of rows) {
    const kinds = new Set(row.warnings.map(w => w.kind));
    add('all', row);
    if (!kinds.size) add('none', row);
    for (const k of kinds) add(k, row);
    for (const k of ['all', 'none', ...kinds]) {
      if (k === 'none' && kinds.size) continue;
      const w = summary[k] ||= { n: 0, won: 0, expected: 0 };
      w.n++; w.won += row.won ? 1 : 0; w.expected += row.chance;
    }
  }
  const upsets = rows.filter(r => !r.won).sort((a, b) => b.chance - a.chance);
  const pm = { week, at: new Date(now).toISOString(), favourites: rows.length, lost: upsets.length,
    expectedLost: Math.round(rows.reduce((t, r) => t + 1 - r.chance, 0) * 10) / 10,
    summary, upsets: upsets.slice(0, 15), warnedWon: rows.filter(r => r.won && r.warnings.length).slice(0, 8) };
  s.postmortems.unshift(pm);
  s.postmortems = s.postmortems.slice(0, 12);
  return pm;
}
