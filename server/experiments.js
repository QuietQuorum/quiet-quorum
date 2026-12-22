// The experiments of the AIs' night school (see research.js). Each one reads past seasons (public/sim) one at a
// time and ends in one plain sentence with its numbers. Nothing here is written by a language model.
// Most of them find nothing: many questions are asked, so the bar for "clear" is high.
import { powerDevig } from './ai/math.js';

const pct = (v, d = 1) => (v * 100).toFixed(d) + '%';
const signed = (v, d = 1) => (v > 0 ? '+' : '') + pct(v, d);
const count = n => Math.round(n).toLocaleString('en-US');
const LEAGUES = { E0: 'the Premier League', SP1: 'LaLiga', D1: 'the Bundesliga', I1: 'Serie A', F1: 'Ligue 1', N1: 'the Eredivisie', P1: 'Portugal', B1: 'Belgium', T1: 'Turkey', SC0: 'Scotland', G1: 'Greece' };

/* ------------------------------------------------------ reading a season --- */

const three = (r, i) => [r[i], r[i + 1], r[i + 2]];

/** The games of one season, oldest first, each with what was known before its kick-off. Columns: make-sim-data.js. */
export function readSeason(file) {
  const past = new Map();
  return file.rows.map(r => {
    const [league, t, home, away, hg, ag] = r, ids = [league + '|' + home, league + '|' + away];
    const before = ids.map(id => { const l = past.get(id) || []; return { played: l.length, rest: l.length ? (t - l.at(-1).t) / 1440 : null, last: l.slice(-5) }; });
    ids.forEach((id, i) => { if (!past.has(id)) past.set(id, []); past.get(id).push({ t, gf: i ? ag : hg, ga: i ? hg : ag }); });
    return { league, t, ids, hg, ag, before, result: hg > ag ? 0 : hg === ag ? 1 : 2,
      open: powerDevig(three(r, 14))?.probabilities || null, close: powerDevig(three(r, 21))?.probabilities || null,
      bet365: three(r, 6), best: three(r, 28), average: powerDevig(three(r, 31))?.probabilities || null,
      goals: powerDevig([r[9], r[10]])?.probabilities[0] ?? null };
  });
}

/* ------------------------------------------------------------- counting --- */

const empty = () => ({ n: 0, won: 0, exp: 0, v: 0, back: 0, backN: 0 });
/** Adds one yes/no outcome to a group, in total and in its half of the seasons. */
function add(acc, group, half, won, p, price) {
  const g = acc[group] ||= { all: empty(), halves: [empty(), empty()] };
  for (const s of [g.all, g.halves[half]]) {
    s.n++; s.won += won ? 1 : 0; s.exp += p; s.v += p * (1 - p);
    if (price > 1) { s.back += won ? price - 1 : -1; s.backN++; }
  }
}
const zOf = s => s?.v ? (s.won - s.exp) / Math.sqrt(s.v) : 0;
/** Clear only when it is far outside luck and shows in both halves of the seasons. */
export function verdict(g) {
  const z = zOf(g?.all), halves = (g?.halves || []).map(zOf), same = halves.length === 2 && halves.every(h => Math.sign(h) === Math.sign(z));
  return Math.abs(z) >= 3 && same && halves.every(h => Math.abs(h) >= 1) ? 'clear' : Math.abs(z) >= 2 && same ? 'maybe' : 'nothing';
}
const rate = s => s.won / Math.max(1, s.n), expected = s => s.exp / Math.max(1, s.n), roi = s => s.backN ? s.back / s.backN : 0;
const row = (label, s) => [label, pct(rate(s)) + ' of ' + count(s.n) + ', price said ' + pct(expected(s))];
const LUCK = { clear: 'That is far more than luck, and it shows in the older seasons and in the newer ones.', maybe: 'That could still be luck: odd, but not proof.', nothing: 'That is inside normal luck.' };

/** An experiment that sorts bets into groups and compares what happened with what the price said. */
const groups = ({ each, say, ...rest }) => ({ ...rest, start: () => ({}), season(acc, games, half) { for (const g of games) each(g, (group, won, p, price) => add(acc, group, half, won, p, price)); }, finish: say });
/** The closing-price favourite at 50% or more: its side, or null. */
const favourite = g => { if (!g.close) return null; const i = g.close[0] >= g.close[2] ? 0 : 2; return g.close[i] >= 0.5 ? i : null; };
const versus = s => pct(rate(s)) + ' came in, against the ' + pct(expected(s)) + ' the price expected, over ' + count(s.n) + ' cases';

/** The group furthest from its price, as a finding. */
function furthest(acc, labels, intro, idea) {
  const big = Object.entries(acc).filter(([, g]) => g.all.n >= 200).sort((a, b) => zOf(a[1].all) - zOf(b[1].all));
  if (!big.length) return null;
  const [key, g] = [big[0], big.at(-1)].sort((a, b) => Math.abs(zOf(b[1].all)) - Math.abs(zOf(a[1].all)))[0], v = verdict(g), name = k => labels[k] || k;
  return { verdict: v, text: intro + ' ' + (v === 'nothing' ? 'Nothing worth a headline. The biggest gap was ' : 'One stands out: ') + name(key) + ': ' + versus(g.all) + '. ' + LUCK[v],
    rows: (big.length > 4 ? [...big.slice(0, 2), ...big.slice(-2)] : big).map(([k, x]) => row(name(k), x.all)), idea: v === 'clear' ? idea(name(key), zOf(g.all) > 0) : null };
}

/* ------------------------------------------------------- Elo, replayed --- */

/** Replays Elo with several settings at once and measures how far each was from the results (the average miss, lower is better). The first is today's. */
function eloTrial({ settings, describe, change, ...rest }) {
  return { ...rest,
    start: () => ({ runs: settings.map(() => ({ ratings: {}, loss: 0, d: 0, d2: 0, halves: [0, 0] })), n: 0 }),
    season(acc, games, half) {
      const warm = Object.keys(acc.runs[0].ratings).length > 0;   // the first season only builds ratings
      settings.forEach((s, i) => { const all = acc.runs[i].ratings; if (s.pull) for (const k of Object.keys(all)) all[k] = 1500 + (all[k] - 1500) * (1 - s.pull); });
      for (const g of games) {
        const actual = [1, 0.5, 0][g.result], gap = Math.abs(g.hg - g.ag); let base = 0;
        settings.forEach((s, i) => {
          const run = acc.runs[i], h = run.ratings[g.ids[0]] ?? 1500, a = run.ratings[g.ids[1]] ?? 1500;
          const e = 1 / (1 + 10 ** (-(h + s.home - a) / 400)), wide = s.flat || gap <= 1 ? 1 : gap === 2 ? 1.5 : (11 + gap) / 8;
          if (warm) { const loss = (actual - e) ** 2; if (!i) base = loss; run.loss += loss; run.d += base - loss; run.d2 += (base - loss) ** 2; run.halves[half] += base - loss; }
          const move = s.k * wide * (actual - e);
          run.ratings[g.ids[0]] = Math.round((h + move) * 100) / 100; run.ratings[g.ids[1]] = Math.round((a - move) * 100) / 100;
        });
        if (warm) acc.n++;
      }
    },
    finish(acc) {
      const best = acc.runs.reduce((b, r, i) => r.loss < acc.runs[b].loss ? i : b, 0), r = acc.runs[best];
      const z = best ? r.d / Math.sqrt(Math.max(1e-12, r.d2)) : 0, v = z >= 3 && r.halves.every(h => h > 0) ? 'clear' : z >= 2 ? 'maybe' : 'nothing';
      return { verdict: v, text: 'I replayed ' + count(acc.n) + ' games with ' + describe + '. ' + (!best ? 'What I use today came out best. I am going to be insufferable about it.'
        : 'The best was "' + settings[best].name + '", with ' + pct(1 - r.loss / acc.runs[0].loss, 2) + ' smaller misses than what I use today. ' + (v === 'clear' ? 'Small, but it holds in the older and the newer seasons.' : 'Too small to be sure of, so I would leave me alone.')),
        rows: settings.map((s, i) => [s.name + (i ? '' : ' (today)'), 'average miss ' + (acc.runs[i].loss / Math.max(1, acc.n)).toFixed(4)]), idea: v === 'clear' ? change(settings[best]) : null };
    } };
}
const NOW = { k: 10, home: 60 };   // ratings.js ELO (speed 20 until Dec 2026)

/** Scoring rates that fit a match's fair prices: total goals from the goals line, the split from the win chances. */
export function ratesFrom(over, win) {
  const row9 = m => { const out = [Math.exp(-m)]; for (let i = 1; i < 9; i++) out.push(out[i - 1] * m / i); return out; };
  let lo = 0.8, hi = 6;
  for (let i = 0; i < 25; i++) { const m = (lo + hi) / 2; if (1 - Math.exp(-m) * (1 + m + m * m / 2) < over) lo = m; else hi = m; }
  const total = (lo + hi) / 2, edge = win[0] - win[2];
  lo = 0.05; hi = 0.95;
  for (let i = 0; i < 14; i++) {
    const s = (lo + hi) / 2, h = row9(total * s), a = row9(total * (1 - s)); let d = 0;
    for (let x = 0; x < 9; x++) for (let y = 0; y < 9; y++) if (x !== y) d += (x > y ? 1 : -1) * h[x] * a[y];
    if (d < edge) lo = s; else hi = s;
  }
  const s = (lo + hi) / 2;
  return [total * s, total * (1 - s)];
}

/* --------------------------------------------------------- experiments --- */

/** Every price of all bookmakers' best that beats the sharp one by `min` (over 15% is taken for a mistake). */
const edges = (g, min, use) => { if (g.open && g.average) g.best.forEach((price, i) => { const e = price > 1 ? g.open[i] * price - 1 : -1; if (e >= min && e <= 0.15 && price <= 6) use(i, e, price); }); };
const returns = (labels, acc) => Object.keys(labels).filter(k => acc[k]).map(k => [labels[k], count(acc[k].all.n) + ' bets, returned ' + signed(roi(acc[k].all))]);
const byReturn = acc => Object.keys(acc).filter(k => acc[k].all.n >= 50).sort((a, b) => roi(acc[b].all) - roi(acc[a].all));

export const EXPERIMENTS = [
  /* Poisson model: goals */
  { id: 'poi-home', key: 'poisson', title: 'Is home advantage fading?', doing: 'counting home and away goals',
    start: () => ({ s: [] }), season(acc, games) { acc.s.push([games.reduce((t, g) => t + g.hg, 0), games.reduce((t, g) => t + g.ag, 0), games.length]); },
    finish(acc) {
      const full = acc.s.filter(s => s[2] > 1500), sum = l => l.reduce((t, s) => t.map((x, i) => x + s[i]), [0, 0, 0]), gap = s => (s[0] - s[1]) / s[2];
      if (full.length < 10) return null;
      const a = sum(full.slice(0, 5)), b = sum(full.slice(-5)), z = (gap(b) - gap(a)) / Math.sqrt((a[0] + a[1]) / a[2] ** 2 + (b[0] + b[1]) / b[2] ** 2);
      const v = Math.abs(z) >= 3 ? 'clear' : Math.abs(z) >= 2 ? 'maybe' : 'nothing';
      return { verdict: v, text: 'In the first five seasons I have, home teams scored ' + gap(a).toFixed(2) + ' goals a game more than their visitors. In the last five full ones it was ' + gap(b).toFixed(2) + '. ' + (v === 'nothing' ? 'No real change: home is still home.' : (gap(b) < gap(a) ? 'It is shrinking, ' : 'It is growing, ') + (v === 'clear' ? 'and that is more than luck.' : 'though it might still be luck.')),
        rows: [['First five seasons', '+' + gap(a).toFixed(2) + ' goals a game'], ['Last five full seasons', '+' + gap(b).toFixed(2) + ' goals a game']], idea: v === 'clear' ? 'check that my home advantage only looks at recent seasons' : null };
    } },
  groups({ id: 'poi-low', key: 'poisson', title: 'Do 0-0 and 1-1 come up more often than plain goal maths says?', doing: 'counting 0-0 and 1-1 games',
    each(g, put) {
      if (!g.close || g.goals === null) return;
      const [h, a] = ratesFrom(g.goals, g.close);
      put('nil', g.hg + g.ag === 0, Math.exp(-h - a)); put('one', g.hg === 1 && g.ag === 1, h * a * Math.exp(-h - a));
    },
    say(acc) {
      if (!acc.nil) return null;
      const v = [verdict(acc.nil), verdict(acc.one)], top = v.includes('clear') ? 'clear' : v.includes('maybe') ? 'maybe' : 'nothing', more = zOf(acc.nil.all) + zOf(acc.one.all) > 0;
      const line = (k, t) => t + ' came up in ' + pct(rate(acc[k].all)) + ' of games, plain maths says ' + pct(expected(acc[k].all));
      return { verdict: top, text: 'I counted the two low draws in ' + count(acc.nil.all.n) + ' games. ' + line('nil', '0-0') + '. ' + line('one', '1-1') + '. ' + (top === 'nothing' ? 'Plain maths does fine.' : more ? 'So there are more low draws than plain maths thinks, which is why I carry a correction for them.' : 'So my correction for low scores may push the wrong way.'),
        rows: [['0-0', pct(rate(acc.nil.all)) + ' seen, ' + pct(expected(acc.nil.all)) + ' by maths'], ['1-1', pct(rate(acc.one.all)) + ' seen, ' + pct(expected(acc.one.all)) + ' by maths']], idea: top === 'clear' ? 'set my low-score correction again from these counts' : null };
    } }),
  groups({ id: 'poi-form', key: 'poisson', title: 'Do teams in wild form beat the goals price?', doing: 'comparing goal form with the goals price',
    each(g, put) {
      if (g.goals === null || g.before.some(b => b.last.length < 5)) return;
      const avg = g.before.reduce((s, b) => s + b.last.reduce((t, x) => t + x.gf + x.ga, 0) / 5, 0) / 2;
      if (avg >= 3.4) put('wild', g.hg + g.ag > 2, g.goals); else if (avg <= 2) put('quiet', g.hg + g.ag > 2, g.goals);
    },
    say(acc) {
      if (!acc.wild || !acc.quiet) return null;
      const s = acc.wild.all, v = verdict(acc.wild);
      return { verdict: v, text: 'I took games where the last five of both teams averaged 3.4 goals or more. For over 2.5 goals, ' + versus(s) + '. ' + (v === 'nothing' ? 'The bookmakers read the same results I do. No gold here.' : LUCK[v]),
        rows: [row('Wild form, over 2.5', s), row('Quiet form, over 2.5', acc.quiet.all)], idea: v === 'clear' ? 'give the last five games ' + (zOf(s) > 0 ? 'more' : 'less') + ' weight in my goal rates' : null };
    } }),
  groups({ id: 'poi-late', key: 'poisson', title: 'Does the goals price miss a part of the season?', doing: 'counting goals through the season',
    each(g, put) { if (g.goals === null) return; const n = Math.min(...g.before.map(b => b.played)); put(n < 6 ? 'start' : n >= 28 ? 'end' : 'middle', g.hg + g.ag > 2, g.goals); },
    say: acc => furthest(acc, { start: 'over 2.5 in the first six rounds', middle: 'over 2.5 in mid-season', end: 'over 2.5 in the last rounds' }, 'I split the seasons into start, middle and end and compared over 2.5 goals with its price.', (w, up) => 'look at pricing ' + w + ' a little ' + (up ? 'higher' : 'lower')) }),

  /* Elo ratings */
  eloTrial({ id: 'elo-home', key: 'elo', title: 'How many points is playing at home worth?', doing: 'replaying seasons with other home bonuses',
    settings: [{ ...NOW, name: '60 points' }, ...[30, 45, 75].map(home => ({ ...NOW, home, name: home + ' points' }))], describe: 'four sizes of home bonus', change: s => 'change my home bonus from 60 to ' + s.home + ' points' }),
  eloTrial({ id: 'elo-speed', key: 'elo', title: 'Do my ratings react too fast or too slowly?', doing: 'replaying seasons at other speeds',
    settings: [{ ...NOW, name: 'speed 10' }, ...[5, 15, 20].map(k => ({ ...NOW, k, name: 'speed ' + k }))], describe: 'four speeds of learning', change: s => 'change the speed my ratings move at from 10 to ' + s.k }),
  eloTrial({ id: 'elo-summer', key: 'elo', title: 'Should I forget a little every summer?', doing: 'replaying seasons with a summer reset',
    settings: [{ ...NOW, name: 'forget nothing' }, ...[0.15, 0.3, 0.45].map(pull => ({ ...NOW, pull, name: 'forget ' + pct(pull, 0) }))], describe: 'ratings that drift back to the average every summer', change: s => s.name + ' of every rating each summer' }),
  eloTrial({ id: 'elo-wide', key: 'elo', title: 'Should a 5-0 count for more than a 1-0?', doing: 'replaying seasons without extra points for big wins',
    settings: [{ ...NOW, name: 'big wins count more' }, { ...NOW, flat: true, name: 'a win is a win' }], describe: 'and without extra points for big wins', change: () => 'stop giving extra points for big wins' }),

  /* Sharp singles: the best price of all bookmakers against the sharp one */
  groups({ id: 'shp-size', key: 'sharpSingles', title: 'Is a bigger edge really a better bet?', doing: 'sorting old prices by their edge',
    each(g, put) { edges(g, 0.01, (i, e, price) => put(e < 0.03 ? 'small' : e < 0.06 ? 'mid' : 'big', g.result === i, g.open[i], price)); },
    say(acc) {
      if (!acc.small || !acc.mid || !acc.big) return null;
      const r = k => roi(acc[k].all);
      return { verdict: 'nothing', text: 'I took the best price of all bookmakers whenever it beat the sharp one. An edge of 1 to 3% returned ' + signed(r('small')) + ', 3 to 6% returned ' + signed(r('mid')) + ', and 6 to 15% returned ' + signed(r('big')) + '. '
        + (r('big') > r('mid') && r('mid') > r('small') ? 'Bigger was better, in that order.' : 'So bigger is not simply better.') + ' The catch: it takes an account at every bookmaker, and the best price is often gone when you get there.', rows: returns({ small: 'Edge 1 to 3%', mid: 'Edge 3 to 6%', big: 'Edge 6 to 15%' }, acc) };
    } }),
  groups({ id: 'shp-league', key: 'sharpSingles', title: 'Where do good prices hide: big leagues or small ones?', doing: 'looking for good prices league by league',
    each(g, put) { edges(g, 0.02, (i, e, price) => put(['E0', 'SP1', 'D1', 'I1', 'F1'].includes(g.league) ? 'big' : 'small', g.result === i, g.open[i], price)); },
    say(acc) {
      if (!acc.big || !acc.small) return null;
      const b = acc.big.all, s = acc.small.all;
      return { verdict: 'nothing', text: 'Prices at least 2% above the sharp one: the five big leagues gave ' + count(b.n) + ' and returned ' + signed(roi(b)) + '. The six smaller ones gave ' + count(s.n) + ' and returned ' + signed(roi(s)) + '. Today I only see sharp prices for two leagues, so most of this is out of my sight.', rows: returns({ big: 'Five big leagues', small: 'Six smaller leagues' }, acc) };
    } }),
  groups({ id: 'shp-close', key: 'sharpSingles', title: 'When I find a good price, does the market agree by kick-off?', doing: 'following old prices until kick-off',
    each(g, put) { if (g.close) edges(g, 0.02, (i, e, price) => put('kept', g.close[i] * price > 1, 0.5, price)); },
    say(acc) {
      if (!acc.kept) return null;
      const s = acc.kept.all;
      return { verdict: verdict(acc.kept), text: 'I followed ' + count(s.n) + ' good prices up to kick-off. In ' + pct(rate(s)) + ' of them the price I had was still better than fair at the end. ' + (rate(s) > 0.5 ? 'So the market mostly did not move away from me. I will be quoting this for weeks.' : 'So the market mostly moved away from me. Humbling.'), rows: [['Still better than fair at kick-off', pct(rate(s)) + ' of ' + count(s.n)]] };
    } }),

  /* Value hunter */
  groups({ id: 'val-side', key: 'price', title: 'Which good prices pay: home, draw or away?', doing: 'sorting good prices by side',
    each(g, put) { edges(g, 0.03, (i, e, price) => put(['home', 'draw', 'away'][i], g.result === i, g.open[i], price)); },
    say(acc) {
      const l = { home: 'Home wins', draw: 'Draws', away: 'Away wins' }, best = byReturn(acc); if (best.length < 2) return null;
      const s = k => signed(roi(acc[k].all)) + ' over ' + count(acc[k].all.n) + ' bets';
      return { verdict: 'nothing', text: 'I sorted prices at least 3% above the sharp one by side. ' + l[best[0]] + ' returned the most, ' + s(best[0]) + '. ' + l[best.at(-1)] + ' returned the least, ' + s(best.at(-1)) + '. Returns swing a lot, so I am not picking a favourite yet.', rows: returns(l, acc) };
    } }),
  groups({ id: 'val-odds', key: 'price', title: 'Are good prices better on favourites or on outsiders?', doing: 'sorting good prices by odds',
    each(g, put) { edges(g, 0.03, (i, e, price) => put(price < 2 ? 'short' : price < 3.2 ? 'mid' : 'long', g.result === i, g.open[i], price)); },
    say(acc) {
      const l = { short: 'Odds under 2.00', mid: 'Odds 2.00 to 3.20', long: 'Odds 3.20 to 6.00' }, have = Object.keys(l).filter(k => acc[k]); if (have.length < 2) return null;
      return { verdict: 'nothing', text: 'I sorted prices at least 3% above the sharp one by their odds. ' + have.map(k => l[k] + ' returned ' + signed(roi(acc[k].all)) + '.').join(' ') + ' The long ones swing the most, so trust their number the least.', rows: returns(l, acc) };
    } }),
  groups({ id: 'val-one', key: 'price', title: 'Can one bookmaker alone be beaten?', doing: 'checking one bookmaker against the sharp price',
    each(g, put) { if (g.open) g.bet365.forEach((price, i) => { if (price > 1) put(g.open[i] * price >= 1.02 ? 'good' : 'rest', g.result === i, g.open[i], price); }); },
    say(acc) {
      const s = acc.good?.all || empty(), all = s.n + (acc.rest?.all.n || 0); if (!all) return null;
      return { verdict: 'nothing', text: 'I checked ' + count(all) + ' prices of one big bookmaker. Only ' + count(s.n) + ' of them, ' + pct(s.n / all, 2) + ', were at least 2% better than fair' + (s.n ? ', and those returned ' + signed(roi(s)) : '') + '. With a single account there is almost nothing to hunt.', rows: returns({ good: 'At least 2% better than fair', rest: 'All the others' }, acc) };
    } }),

  /* The Skeptic */
  groups({ id: 'skp-draw', key: 'skeptic', title: 'Are draws priced honestly?', doing: 'checking draws against their price',
    each(g, put) { if (g.close) put(g.close[1] >= 0.29 ? 'tight' : g.close[1] >= 0.24 ? 'normal' : 'unlikely', g.result === 1, g.close[1], g.bet365[1]); },
    say: acc => furthest(acc, { tight: 'draws priced at 29% or more', normal: 'draws priced at 24 to 29%', unlikely: 'draws priced under 24%' }, 'Everyone says nobody bets on draws, so they must be cheap. I checked.', (w, up) => 'look at ' + w + ' as ' + (up ? 'better' : 'worse') + ' than their price') }),
  groups({ id: 'skp-long', key: 'skeptic', title: 'Do outsiders win as often as their price says?', doing: 'checking outsiders against their price',
    each(g, put) { if (g.close) for (const i of [0, 2]) { const p = g.close[i]; if (p < 0.35) put(p < 0.12 ? 'huge' : p < 0.2 ? 'long' : 'mild', g.result === i, p, g.bet365[i]); } },
    say: acc => furthest(acc, { huge: 'outsiders under 12%', long: 'outsiders at 12 to 20%', mild: 'outsiders at 20 to 35%' }, 'I went looking for outsiders whose price lies.', (w, up) => 'look at ' + w + ' as ' + (up ? 'better' : 'worse') + ' than their price') }),
  groups({ id: 'skp-move', key: 'skeptic', title: 'When a price moves, who was right: before or after?', doing: 'following prices that moved',
    each(g, put) { if (g.open && g.close) for (const i of [0, 2]) if (g.close[i] - g.open[i] >= 0.04) { put('after', g.result === i, g.close[i]); put('before', g.result === i, g.open[i]); } },
    say(acc) {
      if (!acc.after) return null;
      const a = acc.after.all, b = acc.before.all, late = Math.abs(rate(a) - expected(a)) < Math.abs(rate(a) - expected(b));
      return { verdict: verdict(acc.before), text: 'I took ' + count(a.n) + ' teams whose chance rose by 4 points or more before kick-off. The first price said ' + pct(expected(b)) + ', the last one ' + pct(expected(a)) + ', and they won ' + pct(rate(a)) + '. ' + (late ? 'The last price was closer. The crowd knew something, annoyingly.' : 'The first price was closer. The crowd overdid it.'),
        rows: [['First price', pct(expected(b))], ['Last price', pct(expected(a))], ['Really won', pct(rate(a))]] };
    } }),

  /* Favorites */
  groups({ id: 'fav-league', key: 'favorites', title: 'In which league do favourites let you down?', doing: 'grading favourites league by league',
    each(g, put) { const i = favourite(g); if (i !== null) put(g.league, g.result === i, g.close[i], g.bet365[i]); },
    say: acc => furthest(acc, Object.fromEntries(Object.entries(LEAGUES).map(([k, v]) => [k, 'favourites in ' + v])), 'I graded every favourite at 50% or more, league by league.', (w, up) => (up ? 'trust a little more ' : 'be more careful with ') + w) }),
  groups({ id: 'fav-rest', key: 'favorites', title: 'Do tired favourites lose more than the price says?', doing: 'checking the rest days of favourites',
    each(g, put) {
      const i = favourite(g); if (i === null) return;
      const me = g.before[i ? 1 : 0].rest, they = g.before[i ? 0 : 1].rest; if (me === null || they === null) return;
      put(me <= 4 && they - me >= 2 ? 'tired' : they <= 4 && me - they >= 2 ? 'fresh' : 'even', g.result === i, g.close[i], g.bet365[i]);
    },
    say(acc) {
      if (!acc.tired) return null;
      const s = acc.tired.all, v = verdict(acc.tired), l = { tired: 'Tired favourites', fresh: 'Fresh favourites', even: 'No real difference' };
      return { verdict: v, text: 'Favourites with four days of rest or less, against a team with at least two days more, won ' + pct(rate(s)) + ' of ' + count(s.n) + ' games. The price expected ' + pct(expected(s)) + '. ' + (v === 'nothing' ? 'That is inside normal luck, so the price already knows they are tired.' : LUCK[v]) + ' I only see league games here, not European nights.',
        rows: Object.keys(l).filter(k => acc[k]).map(k => row(l[k], acc[k].all)), idea: v === 'clear' ? (zOf(s) < 0 ? 'skip' : 'stop fearing') + ' favourites with that little rest' : null };
    } }),
  groups({ id: 'fav-when', key: 'favorites', title: 'Is there a bad month for favourites?', doing: 'grading favourites month by month',
    each(g, put) { const i = favourite(g); if (i !== null) put('m' + new Date(g.t * 60000).getUTCMonth(), g.result === i, g.close[i], g.bet365[i]); },
    say: acc => furthest(acc, Object.fromEntries(['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].map((m, i) => ['m' + i, 'favourites in ' + m])), 'I graded favourites month by month.', (w, up) => (up ? 'trust a little more ' : 'be more careful with ') + w) }),

  /* Favorites singles */
  groups({ id: 'one-home', key: 'favSingles', title: 'Home favourites or away favourites?', doing: 'comparing home and away favourites',
    each(g, put) { const i = favourite(g); if (i !== null) put(i ? 'away' : 'home', g.result === i, g.close[i], g.bet365[i]); },
    say: acc => furthest(acc, { home: 'home favourites', away: 'away favourites' }, 'Same chance on paper, home or away. Does it hold?', (w, up) => (up ? 'prefer ' : 'be more careful with ') + w) }),
  groups({ id: 'one-band', key: 'favSingles', title: 'Which favourites cost the least to back?', doing: 'working out what each favourite costs',
    each(g, put) { if (g.close) for (const i of [0, 2]) { const p = g.bet365[i]; if (p >= 1.05 && p < 2.1) put(p < 1.35 ? 'a' : p < 1.5 ? 'b' : p < 1.75 ? 'c' : 'd', g.result === i, g.close[i], p); } },
    say(acc) {
      const l = { a: 'Odds 1.05 to 1.35', b: 'Odds 1.35 to 1.50', c: 'Odds 1.50 to 1.75', d: 'Odds 1.75 to 2.10' }, s = byReturn(acc); if (s.length < 2) return null;
      return { verdict: 'nothing', text: 'I backed every favourite at one big bookmaker. ' + l[s[0]] + ' did best, ' + signed(roi(acc[s[0]].all)) + ' per bet. ' + l[s.at(-1)] + ' did worst, ' + signed(roi(acc[s.at(-1)].all)) + '. ' + (roi(acc[s[0]].all) < 0 ? 'None of them made money. That is the part people skip.' : 'Returns swing a lot, so do not get excited.'), rows: returns(l, acc) };
    } }),
  groups({ id: 'one-after', key: 'favSingles', title: 'Does a favourite bounce back after a defeat?', doing: 'looking at favourites after a defeat',
    each(g, put) { const i = favourite(g); if (i === null) return; const last = g.before[i ? 1 : 0].last.at(-1); if (last) put(last.gf < last.ga ? 'lost' : last.gf > last.ga ? 'won' : 'drew', g.result === i, g.close[i], g.bet365[i]); },
    say: acc => furthest(acc, { lost: 'favourites that had just lost', won: 'favourites that had just won', drew: 'favourites that had just drawn' }, 'I checked what favourites do after their last result.', (w, up) => (up ? 'prefer ' : 'be more careful with ') + w) }),
];
