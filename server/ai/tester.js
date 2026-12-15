// TESTER01: bets on the weekly tips of a tipster the owner follows. The tips
// arrive as a list (team names plus the tip: 1, 2, half-time or full-time 1,
// optionally with a goals line), are matched to fixtures from the feed and
// played REBORN-style:
//   main  60 RON, 2-4 tips, combined odds 2.00-3.00, the safest mix, next 72 hours
//   bomb  10 RON, every tip of the week that has not started, once per week
// Prices come from the feed when it has them. Markets the feed does not price
// (half-time or full-time, result plus goals, matches without odds) are
// estimated from the market or the models and marked "estimated".
import { availableFunds } from '../../src/services/practice.js';
import { norm } from '../../src/services/copySlip.js';
import { predict } from './ratings.js';

const HOUR = 3600000;

export const TESTER = {
  main: { stake: 60, minLegs: 2, maxLegs: 4, minOdds: 2.00, maxOdds: 3.00, target: 2.40, hours: 72 },
  bomb: { stake: 10, minLegs: 2 },
  margin: 1.07,        // margin assumed on an estimated single price
  builderMargin: 1.04, // extra margin on an estimated Bet Builder
  goals: 2.7,          // goals per game when the feed has no goals line
  firstHalf: 0.45,     // share of the goals scored before half-time
};

// Names the tipster (or Romanian bookmakers) use that the feed spells differently.
const ALIAS = {
  'inter': 'internazionale', 'man utd': 'manchester united', 'man united': 'manchester united', 'man city': 'manchester city', 'manchester utd': 'manchester united',
  'fcsb': 'fcsb', 'steaua': 'fcsb', 'miercurea ciuc': 'csikszereda', 'csikszereda miercurea ciuc': 'csikszereda',
  'bayern': 'bayern munich', 'bayern munchen': 'bayern munich', 'atletico': 'atletico madrid', 'bodo glimt': 'bodo glimt',
  'copenhagen': 'kobenhavn', 'copenhaga': 'kobenhavn', 'psg': 'paris saint germain', 'spurs': 'tottenham hotspur', 'wolves': 'wolverhampton wanderers',
};
const STOP = new Set(['fc', 'cf', 'sc', 'ac', 'afc', 'fk', 'sk', 'cfr', 'the', 'de', '07', '1899', '1909']);
const words = s => { const n = norm(s); return (ALIAS[n] || n).split(' ').filter(w => w && !STOP.has(w)); };

/** True when one name's words are all inside the other's (Leeds / Leeds United, Paderborn / SC Paderborn 07). */
export function sameTeam(a, b) {
  const x = words(a), y = words(b);
  if (!x.length || !y.length) return false;
  const inside = (p, q) => p.every(w => q.some(v => v === w || (w.length >= 4 && v.startsWith(w))));
  return inside(x, y) || inside(y, x);
}

/** The fixture a tip is about, or null. Only fixtures from the tip week's start onwards. */
export function findFixture(tip, matches, from) {
  return matches.find(m => Date.parse(m.commence_time) >= from &&
    sameTeam(tip.home, m.home_team) && sameTeam(tip.away, m.away_team)) || null;
}

/* -------------------------------------------------------- chances --- */

const pmf = (rate, max = 12) => { const p = [Math.exp(-rate)]; for (let k = 1; k <= max; k++) p.push(p[k - 1] * rate / k); return p; };

/** Goals per game that gives `fairOver` of going over `line`. */
function goalsFor(line, fairOver) {
  const below = m => pmf(m).slice(0, Math.floor(line) + 1).reduce((s, v) => s + v, 0);
  let lo = 0.2, hi = 8;
  for (let i = 0; i < 50; i++) { const mid = (lo + hi) / 2; 1 - below(mid) < fairOver ? (lo = mid) : (hi = mid); }
  return (lo + hi) / 2;
}

/**
 * A simple score model for one match: two independent Poisson goal counts with
 * the total from the goals line and the split that reproduces the home or away
 * win chance. Returns the goal means.
 */
function fitMeans(fair, total) {
  const homeWin = share => { const h = pmf(total * share), a = pmf(total * (1 - share)); let p = 0; for (let i = 0; i < h.length; i++) for (let j = 0; j < i; j++) p += h[i] * a[j]; return p; };
  const awayWin = share => homeWin(1 - share);
  const strong = fair.home >= fair.away ? 'home' : 'away';
  const f = strong === 'home' ? homeWin : awayWin, target = fair[strong];
  let lo = 0.03, hi = 0.97;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2, v = f(mid);
    if (strong === 'home' ? v < target : v > target) lo = mid; else hi = mid;
  }
  const share = (lo + hi) / 2;
  return { home: total * share, away: total * (1 - share) };
}

/** Chance of `test(h, a)` at full time, and of `testHalf(htH, htA, h, a)` when half-time matters. */
function chanceOf(means, test) {
  const h = pmf(means.home), a = pmf(means.away);
  let p = 0;
  for (let i = 0; i < h.length; i++) for (let j = 0; j < a.length; j++) if (test(i, j)) p += h[i] * a[j];
  return p;
}

/** Chance the team leads at half-time or wins the match (the two halves are independent Poisson counts). */
function halfOrFull(means, side) {
  const f = TESTER.firstHalf;
  const h1 = pmf(means.home * f), a1 = pmf(means.away * f), h2 = pmf(means.home * (1 - f)), a2 = pmf(means.away * (1 - f));
  let p = 0;
  for (let i = 0; i < h1.length; i++) for (let j = 0; j < a1.length; j++) {
    const first = h1[i] * a1[j];
    if (!(first > 1e-9)) continue;
    const leads = side === 'home' ? i > j : j > i;
    if (leads) { p += first; continue; }
    for (let k = 0; k < h2.length; k++) for (let l = 0; l < a2.length; l++) {
      const H = i + k, A = j + l;
      if (side === 'home' ? H > A : A > H) p += first * h2[k] * a2[l];
    }
  }
  return p;
}

const floor2 = v => Math.floor(v * 100) / 100;
const estimate = p => Math.max(1.01, floor2(1 / (p * TESTER.margin)));

/**
 * What the market (or, without odds, the models) says about one match:
 * fair 1X2 chances, the best feed price for each side and the goal means.
 */
function readMatch(match, { now, models, readOptions }) {
  const options = readOptions(match, now, { includeExtra: false });
  const h2h = options.filter(o => o.market === 'h2h');
  const best = side => h2h.filter(o => o.side === side).sort((a, b) => b.price - a.price)[0];
  let fair = null, source = 'market';
  if (best('home') && best('away')) {
    const book = best('home').bookmaker, of = side => h2h.find(o => o.bookmaker === book && o.side === side)?.fair;
    fair = { home: of('home'), draw: of('draw'), away: of('away') };
  }
  if (!fair || ![fair.home, fair.away].every(Number.isFinite)) {
    const model = predict(models, match);
    if (model?.poisson) {
      const m = model.poisson.matrix; let home = 0, away = 0, draw = 0;
      m.forEach((row, i) => row.forEach((v, j) => { if (i > j) home += v; else if (j > i) away += v; else draw += v; }));
      fair = { home, draw, away }; source = 'model';
    } else if (model?.elo) { fair = model.elo; source = 'model'; }
    else { fair = { home: 0.45, draw: 0.27, away: 0.28 }; source = 'default'; }
  }
  const line = options.filter(o => o.market === 'total' && o.side === 'over').sort((a, b) => Math.abs(a.fair - 0.5) - Math.abs(b.fair - 0.5))[0];
  const total = line ? goalsFor(line.line, line.fair) : TESTER.goals;
  return { fair, source, best, means: fitMeans(fair, total), goalsFrom: line ? 'the goals line ' + line.line : 'an average of ' + TESTER.goals + ' goals' };
}

const SIDE = { '1': 'home', '2': 'away' };
// Double chance: which results win, and how to say it.
const DOUBLE = { '1x': { side: 'homeDraw', ok: (h, a) => h >= a }, 'x2': { side: 'drawAway', ok: (h, a) => a >= h } };

/**
 * One tip as a "unit" on a ticket: one leg, or two legs on the same match when the
 * tip adds a goals line (played as a Bet Builder). Null when the tip cannot be read.
 */
export function priceTip(tip, match, ctx) {
  const info = readMatch(match, ctx);
  const dc = DOUBLE[tip.pick];
  const side = dc ? (tip.pick === '1x' ? 'home' : 'away') : SIDE[tip.pick] || (tip.pick === 'ht1' ? 'home' : tip.pick === 'ht2' ? 'away' : null);
  if (!side) return null;
  const team = side === 'home' ? match.home_team : match.away_team;
  const scale = dc ? 1 : info.fair[side] / chanceOf(info.means, (h, a) => side === 'home' ? h > a : a > h);
  const winTest = dc ? dc.ok : (h, a) => side === 'home' ? h > a : a > h;
  const from = info.source === 'market' ? 'market chances without the margin' : info.source === 'model' ? 'our Poisson / Elo model (no odds in the feed)' : 'a rough default (no odds and no model)';
  let leg;
  if (dc) {
    // Bookmakers price double chance; the feed does not, so it comes from the 1X2 chances.
    const p = Math.min(0.97, info.fair[side] + info.fair.draw);
    const label = tip.pick === '1x' ? match.home_team + ' or draw' : 'Draw or ' + match.away_team;
    leg = { market: 'double', side: dc.side, selection: 'Double chance - ' + label, price: estimate(p), fair: p, estimated: true, why: 'estimated price: chance worked out from ' + from };
  } else if (tip.pick === 'ht1' || tip.pick === 'ht2') {
    const p = Math.min(0.97, halfOrFull(info.means, side) * scale);
    leg = { market: 'half_or_full', team: side, side, selection: team + ' at half-time or full-time', price: estimate(p), fair: p, estimated: true,
      why: 'estimated price: chance worked out from ' + from + ' and ' + info.goalsFrom };
  } else {
    const quote = info.source === 'market' && info.best(side);
    const p = info.fair[side];
    leg = quote
      ? { market: 'h2h', side, selection: team, price: quote.price, bookmaker: quote.bookmaker, fair: p, estimated: false, why: 'feed price from ' + quote.bookmaker + ', market chance ' + (p * 100).toFixed(0) + '%' }
      : { market: 'h2h', side, selection: team, price: estimate(p), fair: p, estimated: true, why: 'estimated price: chance from ' + from };
  }
  const legs = [leg];
  // A second part on the same match, played as a Bet Builder: total goals, or one team to score.
  const extra = tip.goals ? { hit: (h, a) => tip.goals.side === 'over' ? h + a > tip.goals.line : h + a < tip.goals.line, leg: { market: 'total', side: tip.goals.side, line: tip.goals.line, selection: 'Total goals - ' + tip.goals.side + ' ' + tip.goals.line } }
    : tip.scores ? { hit: (h, a) => (tip.scores === 'home' ? h : a) > 0, leg: { market: 'team_total', team: tip.scores, side: 'over', line: 0.5, selection: (tip.scores === 'home' ? match.home_team : match.away_team) + ' to score' } } : null;
  if (extra) {
    const hit = extra.hit;
    const winsToo = leg.market === 'half_or_full'
      ? null
      : chanceOf(info.means, (h, a) => winTest(h, a) && hit(h, a)) * scale;
    // Chance of both happening; for half-time or full-time a plain product is close enough.
    const joint = Math.min(leg.fair, winsToo ?? leg.fair * chanceOf(info.means, hit));
    const price = Math.max(leg.price + 0.01, floor2(leg.price * (leg.fair / joint) / TESTER.builderMargin));
    const id = match.id + '-tester';
    leg.builderId = id; leg.builderPrice = price;
    legs.push({ ...extra.leg, price: Number((price / leg.price).toFixed(3)),
      fair: joint / leg.fair, estimated: true, builderId: id, builderPrice: price, builderWith: side,
      why: 'Bet Builder with ' + leg.selection + ': estimated builder price ' + price.toFixed(2) + ' from the result and goals chances' });
  }
  const price = legs.reduce((p, l) => p * l.price, 1);
  const fair = legs.reduce((p, l) => p * l.fair, 1);
  return { tip, match, legs, price, fair, estimated: legs.some(l => l.estimated) };
}

/* -------------------------------------------------------- tickets --- */

const product = units => units.reduce((p, u) => p * u.price, 1);

/** The 2-4 tips with combined odds 2.00-3.00 that are most likely to all win (closest to 2.40 on a tie). */
export function safestMain(units) {
  const rule = TESTER.main;
  let best = null, bestScore = -Infinity;
  const extend = (picked, start) => {
    const odds = Number(product(picked).toFixed(2));
    if (odds > rule.maxOdds) return;
    if (picked.length >= rule.minLegs && odds >= rule.minOdds) {
      const score = Math.log(picked.reduce((p, u) => p * u.fair, 1)) - 0.05 * Math.abs(Math.log(odds / rule.target));
      if (score > bestScore) { best = picked; bestScore = score; }
    }
    if (picked.length === rule.maxLegs) return;
    for (let i = start; i < units.length; i++) extend([...picked, units[i]], i + 1);
  };
  extend([], 0);
  return best;
}

function ticket(units, { tier, cents, now, week, note }) {
  const odds = Number(product(units).toFixed(2));
  const chance = units.reduce((p, u) => p * u.fair, 1);
  const estimated = units.filter(u => u.estimated).length;
  return {
    id: crypto.randomUUID(), autoRun: true, source: 'ai', strategy: 'tester', tier, tipsWeek: week, currency: 'RON',
    status: 'pending', datePlaced: new Date(now).toISOString(),
    matchDate: new Date(Math.min(...units.map(u => Date.parse(u.match.commence_time)))).toISOString(),
    stake: cents / 100, totalOdds: odds, potentialReturn: Math.floor(cents * odds) / 100, estimatedPrice: estimated > 0,
    rationale: (tier === 'main' ? 'Main ticket' : 'Bomb') + ': ' + units.length + ' tips at ' + odds.toFixed(2) +
      ' · about ' + (chance * 100).toFixed(chance < 0.1 ? 1 : 0) + '% chance' + (estimated ? ' · ' + estimated + ' estimated price' + (estimated > 1 ? 's' : '') : '') + (note || ''),
    selections: units.flatMap(u => u.legs.map(l => ({
      competition: u.match.sport_title, matchId: u.match.id, matchDate: u.match.commence_time,
      teams: [u.match.home_team, u.match.away_team], matchTitle: u.match.home_team + ' vs ' + u.match.away_team,
      bookmaker: l.bookmaker || (l.estimated ? 'Estimated' : undefined), market: l.market, ...(l.line !== undefined ? { line: l.line } : {}),
      ...(l.team ? { team: l.team } : {}), selection: l.selection, side: l.side, price: l.price, openingPrice: l.price,
      marketProbability: l.fair, probability: l.fair, estimated: l.estimated,
      ...(l.builderId ? { builderId: l.builderId, builderPrice: l.builderPrice } : {}), ...(l.builderWith ? { builderWith: l.builderWith } : {}),
      rationale: 'Tip ' + u.tip.n + ' of week ' + week + ': "' + u.tip.text + '" · ' + l.why,
    }))),
  };
}

/**
 * The new tickets for this pass. `tips` = { week, from, tips: [{ n, home, away, pick, goals?, text }] }.
 * At most one open main ticket at a time; one bomb per tips week.
 */
export function tester(wallet, matches, { now, models, later = [], tips, readOptions }) {
  if (!tips?.tips?.length) return [];
  const mine = wallet.tickets.filter(t => t.autoRun);
  const ids = new Set(matches.map(m => m.id));
  const all = [...matches, ...later.filter(m => !ids.has(m.id))];
  const from = Date.parse(tips.from);
  const open = (m, hours) => {
    const kickoff = Date.parse(m.commence_time);
    return !m.archived && kickoff > now + 5 * 60000 && kickoff <= now + hours * HOUR && (!m.statusName || m.statusName === 'STATUS_SCHEDULED');
  };
  const units = [];
  for (const tip of tips.tips) {
    const match = findFixture(tip, all, from);
    if (!match || !open(match, 8 * 24)) continue;
    const unit = priceTip(tip, match, { now, models, readOptions });
    if (unit) units.push(unit);
  }
  let cash = availableFunds(wallet);
  const out = [];
  // Main: tips not yet on a main ticket, kicking off in the next 72 hours.
  const onMain = new Set(mine.filter(t => t.tier === 'main').flatMap(t => t.selections.map(s => s.matchId)));
  if (cash >= TESTER.main.stake * 100 && !mine.some(t => t.status === 'pending' && t.tier === 'main')) {
    const pool = units.filter(u => !onMain.has(u.match.id) && open(u.match, TESTER.main.hours));
    const pick = safestMain(pool);
    if (pick) { out.push(ticket(pick, { tier: 'main', cents: TESTER.main.stake * 100, now, week: tips.week })); cash -= TESTER.main.stake * 100; }
  }
  // Bomb: every tip that has not started, once per tips week.
  if (cash >= TESTER.bomb.stake * 100 && !mine.some(t => t.tier === 'bomb' && t.tipsWeek === tips.week) && units.length >= TESTER.bomb.minLegs) {
    const missing = tips.tips.length - units.length;
    out.push(ticket(units, { tier: 'bomb', cents: TESTER.bomb.stake * 100, now, week: tips.week,
      note: missing ? ' · ' + missing + ' tip' + (missing > 1 ? 's' : '') + ' already played or not in the feed' : '' }));
  }
  return out;
}
