// Replays past seasons with the live AI code, one engine pass per day at 09:00.
// On each simulated day an AI receives only:
//   - matches kicking off in the next 72 hours, with prices and WITHOUT results,
//   - form, tables and models built from games that had already finished.
// Results are kept apart (the `results` map) and used only to settle tickets.
// Used by the Analytics page (in a worker) and by the tests.
import { AI, readOptions } from '../../server/ai/strategies.js';
import { candidates, modelView, opinion, weights } from '../../server/council.js';
import { composeMessage } from '../../server/messages.js';
import { activeAdvice, activeTeachers, coach, school, teach } from '../../server/ai/rationmeal.js';
import { COUNCIL_KEYS } from './aiCatalog.js';
import { buildModels, buildRecords } from '../../server/ai/ratings.js';
import { powerDevig } from '../../server/ai/math.js';
import { aiStats, ticketProfit } from './aiStats.js';
import { explainTicket } from './explainTicket.js';
import { grade } from './practice.js';
import { luckCheck } from './luck.js';
import { builderChance, overOneHalf } from '../../server/ai/reborn.js';

const DAY = 86400000, HOUR = 3600000;

export const SIM_SEASONS = ['1213', '1314', '1415', '1516', '1617', '1718', '1819', '1920', '2021', '2122', '2223', '2324', '2425', '2526', '2627'];
export const seasonName = s => '20' + s.slice(0, 2) + '/' + s.slice(2);
/** Seasons that can be played; the season before each one only trains the models. */
export const SIM_PLAYABLE = SIM_SEASONS.slice(1);
/** What the Analytics page offers. `from` cuts a period out of its seasons; earlier games only train the models. */
export const SIM_PERIODS = [
  { key: 'y2026', name: '2026 so far (January to now)', seasons: ['2526', '2627'], from: Date.UTC(2026, 0, 1) },
  { key: '2627', name: '2026/27 so far', seasons: ['2627'] },
  { key: '2526', name: '2025/26', seasons: ['2526'] }, { key: '2425', name: '2024/25', seasons: ['2425'] }, { key: '2324', name: '2023/24', seasons: ['2324'] },
  { key: 'all', name: 'Everything since 2023/24 (slower)', seasons: ['2324', '2425', '2526', '2627'] },
  // Older seasons, 2022/23 back to 2013/14 (2012/13 only trains the models).
  ...SIM_SEASONS.slice(1, -4).reverse().map(s => ({ key: s, name: seasonName(s), seasons: [s] })),
  { key: 'ten', name: '2013/14 to 2022/23 (10 seasons, a few minutes)', seasons: SIM_SEASONS.slice(1, -4) },
  { key: 'every', name: 'All 14 seasons since 2013/14 (up to 10 minutes)', seasons: SIM_SEASONS.slice(1) },
];

// football-data code -> ESPN league number and slug, as the live engine knows them.
export const SIM_LEAGUES = {
  E0: { id: '700', slug: 'eng.1', title: 'English Premier League' }, SP1: { id: '740', slug: 'esp.1', title: 'LALIGA' },
  D1: { id: '720', slug: 'ger.1', title: 'Bundesliga' }, I1: { id: '730', slug: 'ita.1', title: 'Serie A' },
  F1: { id: '710', slug: 'fra.1', title: 'Ligue 1' }, N1: { id: '725', slug: 'ned.1', title: 'Eredivisie' },
  P1: { id: '715', slug: 'por.1', title: 'Liga Portugal' }, B1: { id: '3901', slug: 'bel.1', title: 'Belgian Pro League' },
  T1: { id: '3946', slug: 'tur.1', title: 'Turkish Super Lig' }, SC0: { id: '735', slug: 'sco.1', title: 'Scottish Premiership' },
  G1: { id: '3955', slug: 'gre.1', title: 'Greek Super League' },
};
export const TOP5 = ['E0', 'SP1', 'D1', 'I1', 'F1'];

// Clubs named in the 60/10 rules: their ESPN ids, so the same rules apply.
const CLUBS = { 'I1|Inter': ['110', 'Internazionale'], 'I1|Como': ['2572', 'Como'], 'I1|Lazio': ['112', 'Lazio'], 'I1|Roma': ['104', 'AS Roma'],
  'I1|Atalanta': ['105', 'Atalanta'], 'D1|Dortmund': ['124', 'Borussia Dortmund'], 'D1|Stuttgart': ['134', 'VfB Stuttgart'],
  'E0|Aston Villa': ['362', 'Aston Villa'], 'E0|Tottenham': ['367', 'Tottenham Hotspur'], 'SP1|Getafe': ['2922', 'Getafe'],
  'N1|PSV Eindhoven': ['148', 'PSV Eindhoven'], 'P1|Sp Lisbon': ['2250', 'Sporting CP'], 'T1|Fenerbahce': ['436', 'Fenerbahce'] };
const club = (league, name) => CLUBS[league + '|' + name] || [league + ':' + name, name];

function book(title, home, away, [h, d, a, over, under], line, ahH, ahA, extra) {
  const markets = [];
  if (h && d && a) markets.push({ key: 'h2h', outcomes: [{ name: home, price: h }, { name: 'Draw', price: d }, { name: away, price: a }] });
  if (over && under) markets.push({ key: 'total', title: 'Total goals', outcomes: [
    { name: 'over 2.5', side: 'over', line: 2.5, price: over }, { name: 'under 2.5', side: 'under', line: 2.5, price: under }] });
  if (line !== null && Math.abs(line % 1) === 0.5 && ahH && ahA) markets.push({ key: 'handicap', title: 'Goal handicap', outcomes: [
    { name: home + ' ' + (line > 0 ? '+' : '') + line, side: 'home', line, price: ahH },
    { name: away + ' ' + (-line > 0 ? '+' : '') + -line, side: 'away', line: -line, price: ahA }] });
  return markets.length ? [{ title, markets, ...(extra ? { extra: true } : {}) }] : [];
}

/** Season file -> { match (what AIs see), result, close }. The three parts never mix. */
export function decodeSeason(file, leagues = Object.keys(SIM_LEAGUES)) {
  const allowed = new Set(leagues);
  return file.rows.filter(r => allowed.has(r[0])).map(r => {
    const [code, minutes, h, a, homeScore, awayScore, ...o] = r;
    const league = SIM_LEAGUES[code];
    const [homeId, home] = club(code, h), [awayId, away] = club(code, a);
    const kickoff = minutes * 60000, line = o[5];
    return { kickoff, season: file.season,
      match: { id: file.season + '|' + code + '|' + minutes + '|' + h, league: league.id, leagueId: league.slug, sport_title: league.title,
        commence_time: new Date(kickoff).toISOString(), home_team: home, away_team: away, homeId, awayId, statusName: 'STATUS_SCHEDULED',
        // Only The Skeptic reads this; the other AIs see the two bookmakers below.
        ...(o.slice(22, 28).length === 6 && o.slice(22, 28).every(Boolean) ? { archive: { best: o.slice(22, 25), average: o.slice(25, 28) } } : {}),
        bookmakers: [...book('Bet365', home, away, o.slice(0, 5), line, o[6], o[7]),
          // The sharp reference is for the price-comparison AIs only, as in the live engine.
          ...book(file.reference === 'Pinnacle' ? 'Pinnacle' : file.reference + ' (as Pinnacle)', home, away, o.slice(8, 13), line, o[13], o[14], true)] },
      result: { homeTeam: home, awayTeam: away, homeScore, awayScore, winningSelection: homeScore > awayScore ? home : homeScore < awayScore ? away : 'Draw' },
      close: { h2h: o.slice(15, 18), total: o.slice(18, 20), handicap: o.slice(20, 22) } };
  });
}

// These AIs use form, tables or prices only, so fitting the rating models can be skipped.
const NO_MODELS = new Set(['reborn', 'rebornScaled', 'rebornPlus', 'price', 'sharpSingles', 'skeptic', 'unhinged']);

/**
 * A plain morning sitting for the simulator, so RATIONMEAL has messages to follow in past seasons:
 * the same votes as the live daily council (weights from the long tests only, the same carry rule),
 * but no chair, no scouts and no line-ups, so every carried pick counts as "back".
 */
export function simSitting(matches, ctx) {
  const now = ctx.now, votes = weights({}), view = { ...ctx, model: modelView(ctx.models) };
  const to = Math.floor(now / DAY) * DAY + 2 * DAY + 10 * HOUR;     // until 10:00 UTC two days on, like the live sitting
  const picks = [];
  for (const c of candidates(matches, { now, readOptions }, { from: now + 2 * HOUR, to, minPrice: 1.2, maxPrice: 2.2 })) {
    const opinions = COUNCIL_KEYS.map(key => ({ key, weight: votes[key].weight, ...opinion(key, c, view) })).filter(o => o.vote !== 0);
    const backers = opinions.filter(o => o.vote > 0), yes = backers.reduce((s, o) => s + o.weight, 0);
    const no = opinions.filter(o => o.vote < 0).reduce((s, o) => s + o.weight, 0), total = yes + no;
    const chance = total ? opinions.reduce((s, o) => s + o.weight * (o.p ?? c.fair), 0) / total : c.fair;
    // Same carry rule as the live sitting (daily.js DAILY.minFor 3, minValue -0.06).
    if (backers.length < 3 || yes < 1.5 * no || chance * c.price - 1 <= -0.06) continue;
    picks.push({ id: c.match.id + '|' + c.side, matchId: c.match.id, title: c.match.home_team + ' vs ' + c.match.away_team, competition: c.match.sport_title,
      kickoff: c.match.commence_time, side: c.side, selection: c.side === 'home' ? c.match.home_team : c.match.away_team, price: c.price, bookmaker: c.bookmaker,
      fair: c.fair, chance, verdict: 'back', opinions, score: (yes - no) / 3 + chance + 2 * (chance * c.price - 1) });
  }
  return { day: new Date(now).toISOString().slice(0, 10), members: COUNCIL_KEYS.map(key => ({ key, weight: votes[key].weight, muted: null })),
    picks: picks.sort((a, b) => b.score - a.score).slice(0, 10) };
}

/** Value of a leg at the fair closing price (positive = better than the market's last price). */
function closingValue(game, leg) {
  // The archive has closing prices for the 2.5 line only.
  if (leg.market === 'total' && leg.line !== 2.5) return null;
  const prices = game.close[leg.market || 'h2h'];
  if (!prices?.length || prices.some(p => !p)) return null;
  const fair = powerDevig(prices)?.probabilities;
  if (!fair) return null;
  const i = leg.market === 'total' ? (leg.side === 'over' ? 0 : 1) : leg.market === 'handicap' ? (leg.side === 'home' ? 0 : 1)
    : [game.match.home_team, 'Draw', game.match.away_team].indexOf(leg.selection);
  return i < 0 ? null : fair[i] * leg.price - 1;
}

/**
 * The market's fair chance that a leg wins, from the closing prices (the best
 * estimate there is). Falls back to the chance the AI itself used.
 */
export function closingChance(game, leg) {
  const fair = prices => prices?.length && prices.every(Boolean) ? powerDevig(prices)?.probabilities : null;
  const h2h = fair(game.close.h2h);
  if (h2h) {
    if (leg.market === 'double') return leg.side === 'drawAway' ? h2h[1] + h2h[2] : leg.side === 'homeDraw' ? h2h[0] + h2h[1] : h2h[0] + h2h[2];
    if (!leg.market || leg.market === 'h2h') { const i = [game.match.home_team, 'Draw', game.match.away_team].indexOf(leg.selection); if (i >= 0) return h2h[i]; }
  }
  const total = fair(game.close.total);
  // Over 1.5 inside a Bet Builder: its chance given the pick won.
  if (leg.market === 'total' && leg.builderWith && total && h2h) {
    const pick = leg.builderWith === 'home' ? h2h[0] : leg.builderWith === 'away' ? h2h[2] : h2h[1] + h2h[2];
    return builderChance(leg.builderWith, pick, 2.5, total[0]) / pick;
  }
  if (leg.market === 'total' && total) {
    const over = leg.line === 2.5 ? total[0] : leg.line === 1.5 ? overOneHalf(2.5, total[0]) : null;
    if (over !== null) return leg.side === 'over' ? over : 1 - over;
  }
  const hcp = fair(game.close.handicap);
  if (leg.market === 'handicap' && hcp && closingValue(game, leg) !== null) return leg.side === 'home' ? hcp[0] : hcp[1];
  return [leg.probability, leg.referenceProbability, leg.marketProbability].find(Number.isFinite) ?? 1 / leg.price;
}

/**
 * The tickets worth remembering: the most money won, the highest odds that came
 * in, and the biggest stake lost (the most likely one of those, if several).
 * Small copies, so the ready-made report stays light.
 */
export function highlights(settled, byId) {
  const slim = t => t && { datePlaced: t.datePlaced, stake: Number(t.stake), totalOdds: Number(t.totalOdds), profit: ticketProfit(t), tier: t.tier,
    legs: t.selections.map(s => ({ matchTitle: s.matchTitle, selection: s.selection, price: Number(s.price), result: s.result,
      won: grade({ selections: [s] }, { [s.matchId]: byId.get(s.matchId)?.result }) === 'won' })) };
  const won = settled.filter(t => t.status === 'won'), lost = settled.filter(t => t.status === 'lost');
  const top = (list, better) => list.reduce((a, b) => (a && !better(b, a) ? a : b), null);
  return {
    mostMoney: slim(top(won, (a, b) => ticketProfit(a) > ticketProfit(b))),
    highestOdds: slim(top(won, (a, b) => Number(a.totalOdds) > Number(b.totalOdds))),
    worstLoss: slim(top(lost, (a, b) => Number(a.stake) > Number(b.stake) || (Number(a.stake) === Number(b.stake) && Number(a.totalOdds) < Number(b.totalOdds)))),
  };
}

/** League tables from finished games only; a league starts again with each season. */
function makeTables() {
  const leagues = new Map();
  return {
    add(g) {
      let t = leagues.get(g.match.league);
      if (!t || t.season !== g.season) leagues.set(g.match.league, t = { season: g.season, teams: new Map() });
      const put = (id, name, gf, ga) => {
        const r = t.teams.get(id) || { id, name, played: 0, points: 0, gf: 0, ga: 0 };
        t.teams.set(id, { ...r, played: r.played + 1, points: r.points + (gf > ga ? 3 : gf === ga ? 1 : 0), gf: r.gf + gf, ga: r.ga + ga });
      };
      put(g.match.homeId, g.match.home_team, g.result.homeScore, g.result.awayScore);
      put(g.match.awayId, g.match.away_team, g.result.awayScore, g.result.homeScore);
    },
    // A finished season's table must not be used for the next season's first games.
    view(season) {
      return Object.fromEntries([...leagues].filter(([, t]) => t.season === season).map(([id, t]) => {
        const rows = [...t.teams.values()].sort((a, b) => b.points - a.points || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf)
          .map((r, i) => ({ ...r, rank: i + 1 }));
        return [id, { name: '', rows }];
      }));
    },
  };
}

/**
 * Generator: yields progress (0..1) and returns the report.
 *   games    decoded games of the played seasons AND the season before them
 *   seasons  seasons to bet on; keys: which AIs; start: RON per wallet
 *   from     optional start (ms): earlier games of the played seasons are not bet on
 *   refill   true = add the starting amount again when a wallet is empty
 */
export function* simulate({ games, seasons, keys, start = 200, refill = false, from = 0, ai = AI, refitDays = 3 }) {
  const all = [...games].sort((a, b) => a.kickoff - b.kickoff);
  const inPlay = g => seasons.includes(g.season) && g.kickoff >= from;
  const played = all.filter(inPlay);
  if (!played.length) throw new Error('No games for this choice.');
  const byId = new Map(all.map(g => [g.match.id, g]));
  const wallets = Object.fromEntries(keys.map(k => [k, { deposit: start * 100, tickets: [], open: [], refills: 0, brokeOn: null }]));
  const first = Math.floor(played[0].kickoff / DAY) * DAY, last = Math.floor(played.at(-1).kickoff / DAY) * DAY + 4 * DAY;
  const tables = makeTables(), known = [];
  // RATIONMEAL's world: the simplified sittings, their messages, its lessons and the council's advice.
  const rational = keys.includes('rationmeal') ? { daily: { meetings: [], messages: [] }, tickets: wallets.rationmeal.tickets } : null;
  let pointer = 0, models = null, lastFit = 0, lastYield = 0;

  for (let day = first; day <= last; day += DAY) {
    const now = day + 9 * HOUR;
    // Everything learned so far: only games that finished before this pass.
    while (pointer < all.length && all[pointer].kickoff + 3 * HOUR <= now) {
      const g = all[pointer++];
      tables.add(g);
      known.push({ date: g.kickoff, league: g.match.league, homeId: g.match.homeId, awayId: g.match.awayId, homeScore: g.result.homeScore, awayScore: g.result.awayScore });
    }
    for (const w of Object.values(wallets)) {
      w.open = w.open.filter(t => {
        if (t.selections.some(s => byId.get(s.matchId).kickoff + 3 * HOUR > now)) return true;
        t.status = grade(t, Object.fromEntries(t.selections.map(s => [s.matchId, byId.get(s.matchId).result])));
        t.settledAt = new Date(now).toISOString();
        for (const s of t.selections) {
          const g = byId.get(s.matchId), r = g.result; s.result = r.homeScore + '–' + r.awayScore;
          // RATIONMEAL's report card grades the price against the close (the live engine records it too).
          const i = [g.match.home_team, 'Draw', g.match.away_team].indexOf(s.selection);
          if (t.strategy === 'rationmeal' && (s.market || 'h2h') === 'h2h' && g.close.h2h?.[i] > 1) s.closingPrice = g.close.h2h[i];
        }
        return t.status === 'pending';
      });
    }
    const upcoming = all.filter(g => g.kickoff > now && g.kickoff <= now + 72 * HOUR && inPlay(g));
    if (upcoming.length) {
      if (now - lastFit >= refitDays * DAY) {
        // One rolling year, like the live engine.
        models = keys.every(k => NO_MODELS.has(k)) ? { homeLeague: new Map() }
          : buildModels(known.filter(r => now - r.date <= 365 * DAY), now);
        lastFit = now;
      }
      const context = { now, standings: tables.view(upcoming[0].season), later: [],
        models: { ...models, records: buildRecords(known.filter(r => now - r.date <= 365 * DAY)) } };
      if (rational) {
        // Follow every message to the end, so the school knows what a teacher's lesson cost.
        for (const m of rational.daily.messages) {
          if (m.result || !m.legs || m.legs.some(l => byId.get(l.matchId).kickoff + 3 * HOUR > now)) continue;
          const won = m.legs.every(l => byId.get(l.matchId).result.winningSelection === l.selection);
          m.result = { status: won ? 'won' : 'lost', odds: m.odds };
        }
        const sitting = simSitting(upcoming.map(g => g.match), context);
        rational.daily.meetings.unshift(sitting); rational.daily.meetings.splice(3);
        composeMessage(rational, sitting, { now });
        coach(rational, now);
        school(rational, now, { rows: keys.filter(k => k !== 'rationmeal' && COUNCIL_KEYS.includes(k)).map(k => ({ key: k, tickets: wallets[k].tickets.filter(t => now - Date.parse(t.datePlaced) <= 270 * DAY) })), messages: rational.daily.messages });
      }
      for (const key of keys) {
        const w = wallets[key];
        if (!w.open.length) {
          const cash = start * (1 + w.refills) + w.tickets.reduce((s, t) => s + ticketProfit(t), 0);
          if (cash < 10) {
            if (refill) { w.refills++; w.deposit += start * 100; }
            else { w.brokeOn ||= new Date(now).toISOString().slice(0, 10); continue; }
          }
        }
        const extra = key === 'rationmeal' ? { messages: rational.daily.messages, lessons: teach(rational, now), advice: activeAdvice(rational.rationmeal, now), teachers: activeTeachers(rational.rationmeal), sitting: rational.daily.meetings[0] } : {};
        const tickets = ai[key].run({ deposit: w.deposit, tickets: w.tickets }, upcoming.map(g => g.match), { ...context, ...extra });
        for (const t of tickets) t.explanation = explainTicket(t);
        w.tickets.unshift(...tickets);
        w.open.push(...tickets);
      }
    }
    const progress = (day - first) / (last - first || 1);
    if (progress - lastYield >= 0.01) { lastYield = progress; yield progress; }
  }

  return keys.map(key => {
    const w = wallets[key];
    const s = aiStats(w.tickets, w.deposit / 100, last);
    const settled = w.tickets.filter(t => t.status === 'won' || t.status === 'lost');
    const clv = w.tickets.map(t => {
      const v = t.selections.map(l => closingValue(byId.get(l.matchId), l));
      return v.every(x => x !== null) ? v.reduce((p, x) => p * (1 + x), 1) - 1 : null;
    }).filter(v => v !== null);
    // Rough 95% range of the ROI, from how much the tickets vary.
    const spread = s.staked ? 1.96 * Math.sqrt(settled.reduce((x, t) => x + (ticketProfit(t) - s.roi * t.stake) ** 2, 0)) / s.staked : 0;
    const months = new Map();
    for (const t of settled) {
      const m = t.settledAt.slice(0, 7), row = months.get(m) || { month: m, tickets: 0, won: 0, profit: 0 };
      months.set(m, { ...row, tickets: row.tickets + 1, won: row.won + (t.status === 'won' ? 1 : 0), profit: row.profit + ticketProfit(t) });
    }
    return { key, ...(key === 'rationmeal' && rational ? { school: rational.rationmeal?.school || [] } : {}), tickets: w.tickets, settled: s.settled, won: s.won, lost: s.lost, staked: s.staked, profit: s.profit, roi: s.roi, spread,
      winRate: s.winRate, drawdown: s.drawdown, balance: s.balance, deposit: w.deposit / 100, refills: w.refills, brokeOn: w.brokeOn,
      averageOdds: s.averageOdds, breakEven: settled.length ? settled.reduce((x, t) => x + 1 / t.totalOdds, 0) / settled.length : 0, clv: clv.length ? clv.reduce((a, b) => a + b, 0) / clv.length : null,
      // Running profit, so a top-up never looks like a win.
      curve: s.curve.map(p => ({ t: p.t, profit: p.balance - w.deposit / 100 })),
      months: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)),
      highlights: highlights(settled, byId),
      luck: luckCheck(settled, t => t.selections.reduce((p, l) => p * closingChance(byId.get(l.matchId), l), 1)) };
  }).sort((a, b) => b.profit - a.profit);
}
