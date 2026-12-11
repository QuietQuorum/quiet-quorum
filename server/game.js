// You against the AIs (fun page): a weekly prediction game, no money involved.
// Every Thursday ten weekend matches go up. The owner picks home, draw or away for each (until kick-off);
// every AI picks too, in its own style, the moment the slate opens (so nobody sees the results first).
// A correct pick scores its fair odds (the bookmaker's price without the margin): a favourite at 60% is
// worth 1.67 points, a 25% outsider 4.00. On average every pick is worth the same, so you only get ahead
// by knowing better than the market.
import { AIS } from '../src/services/aiCatalog.js';
import { median, powerDevig } from './ai/math.js';
import { predict } from './ai/ratings.js';
import { traitsOf } from './nursery.js';

const DAY = 86400000, HOUR = 3600000;
export const GAME = { size: 10, perLeague: 3, opensOn: 4 /* Thursday, UTC */, keepWeeks: 26 };
// Big leagues first; the slate takes at most three games from one league.
// ESPN league numbers: Premier League, LaLiga, Bundesliga, Serie A, Ligue 1, Champions League, Eredivisie,
// Primeira Liga, Romanian Liga I (TheSportsDB), Championship, Super Lig, Belgian Pro League, Scottish Premiership.
const LEAGUES = ['700', '740', '720', '730', '710', '775', '725', '715', 'rou.1', '3914', '3946', '3901', '735'];
const SIDES = ['home', 'draw', 'away'];
const r2 = v => Math.round(v * 100) / 100;

export function gameState(state) {
  state.game ||= { weeks: [] };
  return state.game;
}

/** Monday (UTC) of the week a moment belongs to, as YYYY-MM-DD. */
export function weekOf(ms) {
  const d = new Date(ms), day = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day)).toISOString().slice(0, 10);
}

/** Fair chances of home, draw and away from the feed's 1X2 prices (median over books). */
function fairOf(match) {
  const rows = [];
  for (const book of match.bookmakers || []) {
    const h2h = (book.markets || []).find(m => m.key === 'h2h');
    if (!h2h) continue;
    const names = [match.home_team, 'Draw', match.away_team];
    const prices = names.map(n => Number(h2h.outcomes?.find(o => o.name === n)?.price));
    if (prices.every(p => p > 1)) rows.push({ prices, fair: powerDevig(prices)?.probabilities });
  }
  const ok = rows.filter(r => r.fair);
  if (!ok.length) return null;
  const fair = SIDES.map((_, i) => median(ok.map(r => r.fair[i])));
  const sum = fair.reduce((s, v) => s + v, 0);
  return { fair: fair.map(v => v / sum), price: SIDES.map((_, i) => Math.max(...ok.map(r => r.prices[i]))) };
}

const argmax = (values, allowed = [0, 1, 2]) => allowed.reduce((best, i) => values[i] > values[best] ? i : best, allowed[0]);

/** How each AI picks, from its traits (and its model for Elo and Poisson). Deterministic. */
export function aiPick(state, key, m) {
  const fair = m.fair, model = m.model || {};
  const blendOf = src => { const p = model[src]; return p ? fair.map((f, i) => (f + p[i]) / 2) : fair; };
  if (key === 'elo' && model.elo) return SIDES[argmax(model.elo)];
  if (key === 'poisson' && model.poisson) return SIDES[argmax(model.poisson)];
  if (key === 'unhinged') return SIDES[argmax(m.price, [0, 1, 2].filter(i => fair[i] >= 0.22))];
  const g = traitsOf(state, key);
  if (g?.pick === 'value') {
    const p = blendOf(g.source === 'elo' ? 'elo' : 'poisson');
    return SIDES[argmax(p.map((v, i) => v * m.price[i] / (1 + 0.04)), [0, 1, 2].filter(i => fair[i] >= 0.2))];
  }
  return SIDES[argmax(fair, [0, 2])];   // favourite pickers never back the draw
}

/** Choose the weekend's ten matches: big leagues first, no more than three per league, by kick-off. */
export function chooseSlate(matches, from, to) {
  const seen = new Set();
  const pool = matches.filter(m => {
    const k = Date.parse(m.commence_time);
    if (seen.has(m.id) || !(k >= from && k < to) || !LEAGUES.includes(String(m.league))) return false;
    seen.add(m.id);
    return Boolean(fairOf(m));
  }).sort((a, b) => LEAGUES.indexOf(String(a.league)) - LEAGUES.indexOf(String(b.league)) || Date.parse(a.commence_time) - Date.parse(b.commence_time));
  const per = new Map(), out = [];
  for (const m of pool) {
    if ((per.get(m.league) || 0) >= GAME.perLeague) continue;
    per.set(m.league, (per.get(m.league) || 0) + 1);
    out.push(m);
    if (out.length === GAME.size) break;
  }
  return out.sort((a, b) => Date.parse(a.commence_time) - Date.parse(b.commence_time));
}

/** The players: every AI that is betting (newborns too, retired ones not). */
function players(state) {
  const retired = new Set((state.nursery?.born || []).filter(b => b.retired).map(b => b.key));
  return Object.keys(AIS).filter(k => state.ais?.[k] && !retired.has(k));
}

/** Open this week's slate (Thursday onwards). Returns the new week or null. */
export function openWeek(state, matches, { now = Date.now(), models } = {}) {
  const game = gameState(state);
  const day = new Date(now).getUTCDay();
  if (day !== GAME.opensOn && day !== 5 && day !== 6) return null;           // Thursday to Saturday
  const id = weekOf(now);
  if (game.weeks.some(w => w.id === id)) return null;
  const monday = Date.parse(id + 'T00:00:00Z');
  const chosen = chooseSlate(matches, Math.max(now + HOUR, monday + 4 * DAY), monday + 8 * DAY);   // Friday to Monday night
  if (chosen.length < 5) return null;
  const slate = chosen.map(match => {
    const { fair, price } = fairOf(match);
    const p = models ? predict(models, match) : null;
    const model = {};
    if (p?.elo) model.elo = SIDES.map(s => r2(p.elo[s]));
    if (p?.poisson?.matrix) {
      let h = 0, d = 0, a = 0;
      p.poisson.matrix.forEach((row, i) => row.forEach((v, j) => { if (i > j) h += v; else if (i === j) d += v; else a += v; }));
      const s = h + d + a; if (s > 0) model.poisson = [h, d, a].map(v => r2(v / s));
    }
    return { matchId: match.id, title: match.home_team + ' vs ' + match.away_team, home: match.home_team, away: match.away_team, competition: match.sport_title,
      league: match.league, kickoff: match.commence_time, fair: fair.map(r2), price: price.map(r2), points: fair.map(f => r2(1 / f)), model, result: null, score: null };
  });
  const week = { id, opened: new Date(now).toISOString(), slate, ai: {}, you: {}, youAt: {}, done: false };
  for (const key of players(state)) week.ai[key] = Object.fromEntries(slate.map(m => [m.matchId, aiPick(state, key, m)]));
  game.weeks = [week, ...game.weeks].slice(0, GAME.keepWeeks);
  return week;
}

/**
 * The owner's picks: { week, picks: { matchId: 'home'|'draw'|'away' }, at }.
 * A pick counts only if it was made before kick-off. Returns how many were saved.
 */
export function submitPicks(state, { week, picks = {}, at = Date.now() } = {}) {
  const w = gameState(state).weeks.find(x => x.id === week);
  if (!w) throw new Error('That week is not open.');
  let saved = 0;
  for (const m of w.slate) {
    const side = picks[m.matchId];
    if (!SIDES.includes(side) || !(Number(at) < Date.parse(m.kickoff))) continue;
    w.you[m.matchId] = side; w.youAt[m.matchId] = new Date(Number(at)).toISOString();
    saved++;
  }
  return saved;
}

/** Points of one player's picks in a week. */
export function score(week, picks = {}) {
  let points = 0, right = 0, played = 0;
  for (const m of week.slate) {
    if (!m.result || m.result === 'void' || !picks[m.matchId]) continue;
    played++;
    if (picks[m.matchId] === m.result) { right++; points += m.points[SIDES.indexOf(m.result)]; }
  }
  return { points: r2(points), right, played };
}

/** The week's table: you and every AI, best first. */
export function weekTable(week) {
  const rows = [{ key: 'you', ...score(week, week.you), picked: Object.keys(week.you).length }];
  for (const [key, picks] of Object.entries(week.ai)) rows.push({ key, ...score(week, picks), picked: Object.keys(picks).length });
  return rows.sort((a, b) => b.points - a.points || b.right - a.right);
}

/**
 * Results: `results(days)` returns { [matchId]: { homeScore, awayScore } | { void: true } } (the feed's getResults).
 * Returns the weeks that finished on this call.
 */
export async function settleGame(state, { now = Date.now(), results } = {}) {
  const game = gameState(state), finished = [];
  for (const w of game.weeks.filter(x => !x.done)) {
    const due = w.slate.filter(m => !m.result && Date.parse(m.kickoff) + 2.5 * HOUR < now);
    if (due.length && results) {
      const days = [...new Set(due.flatMap(m => [-1, 0, 1].map(d => new Date(Date.parse(m.kickoff) + d * DAY).toISOString().slice(0, 10))))];
      const known = await results(days).catch(() => ({}));
      for (const m of due) {
        const r = known[m.matchId];
        if (r?.void || (!r && now - Date.parse(m.kickoff) > 3 * DAY)) m.result = 'void';
        else if (r && Number.isFinite(r.homeScore)) { m.result = r.homeScore > r.awayScore ? 'home' : r.homeScore < r.awayScore ? 'away' : 'draw'; m.score = r.homeScore + '–' + r.awayScore; }
      }
    }
    if (w.slate.every(m => m.result)) { w.done = new Date(now).toISOString(); w.table = weekTable(w); finished.push(w); }
  }
  return finished;
}

/** Over all weeks: total points, weeks won, for you and each AI. */
export function seasonTable(state) {
  const rows = new Map();
  for (const w of gameState(state).weeks) {
    const t = w.table || weekTable(w);
    t.forEach((r, i) => {
      const x = rows.get(r.key) || { key: r.key, points: 0, right: 0, played: 0, weeks: 0, won: 0 };
      x.points = r2(x.points + r.points); x.right += r.right; x.played += r.played;
      if (w.done) { x.weeks++; if (i === 0 && r.points > 0) x.won++; }
      rows.set(r.key, x);
    });
  }
  return [...rows.values()].sort((a, b) => b.points - a.points);
}

/** What the fun page sees. */
export function gamePublic(state) {
  const game = state.game;
  return { weeks: (game?.weeks || []).slice(0, 8), season: game ? seasonTable(state) : [], rules: GAME };
}
