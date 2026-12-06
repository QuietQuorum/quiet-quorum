// The signal lab: do the scouts' warnings mean anything? Tested on every season
// in public/sim (football-data, opening and closing sharp prices, 11 leagues).
// For each warning: how often the favourite won, against what the opening and the
// closing price said. If favourites with a warning still win as often as the closing
// price says, the market already knew, and the warning only helps when you see it
// before the price moves.
//   node server/scripts/signal-lab.js      -> server/ai/signals.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const simDir = path.join(root, 'public/sim');
// Row columns (server/scripts/make-sim-data.js).
const C = { league: 0, t: 1, home: 2, away: 3, hg: 4, ag: 5, b365: [6, 7, 8], open: [14, 15, 16], close: [21, 22, 23], max: [28, 29, 30] };
const DAY = 1440; // the time column is in minutes

const fair = prices => { const inv = prices.map(p => 1 / p), s = inv.reduce((a, b) => a + b, 0); return inv.map(x => x / s); };
const files = fs.readdirSync(simDir).filter(f => /^\d{4}\.json$/.test(f)).sort();
const SIGNALS = {
  all: 'Every favourite (50%+ at the close)',
  none: 'Favourites with no warning',
  drift: 'The favourite drifted: chance down 3+ points from the opening price',
  drift6: 'The favourite drifted 6+ points',
  steam: 'Money on the underdog: its chance up 3+ points',
  shortened: 'The favourite shortened 3+ points',
  rest: 'The favourite had 3.5 days of rest or less, 2+ days less than the opponent (league games only)',
};
const stats = Object.fromEntries(Object.keys(SIGNALS).map(k => [k, { n: 0, won: 0, closeExpected: 0, openExpected: 0, variance: 0, b365: 0, b365n: 0, max: 0, maxn: 0 }]));
const seasons = [];
let lastGame = new Map();

for (const file of files) {
  const { season, rows } = JSON.parse(fs.readFileSync(path.join(simDir, file), 'utf8'));
  seasons.push(season);
  lastGame = new Map();
  for (const r of rows) {
    const restOf = team => { const prev = lastGame.get(r[C.league] + '|' + team); return prev === undefined ? null : (r[C.t] - prev) / DAY; };
    const rest = [restOf(r[C.home]), restOf(r[C.away])];
    lastGame.set(r[C.league] + '|' + r[C.home], r[C.t]); lastGame.set(r[C.league] + '|' + r[C.away], r[C.t]);
    const open = C.open.map(i => r[i]), close = C.close.map(i => r[i]);
    if (!open.every(p => p > 1) || !close.every(p => p > 1)) continue;
    const o = fair(open), c = fair(close);
    const side = c[0] >= c[2] ? 0 : 2, other = 2 - side;
    if (c[side] < 0.5) continue;
    const won = side === 0 ? r[C.hg] > r[C.ag] : r[C.ag] > r[C.hg];
    const move = c[side] - o[side], underdog = c[other] - o[other];
    const mine = rest[side === 0 ? 0 : 1], theirs = rest[side === 0 ? 1 : 0];
    const tired = mine !== null && theirs !== null && mine <= 3.5 && theirs - mine >= 2;
    const kinds = ['all'];
    if (move <= -0.03) kinds.push('drift');
    if (move <= -0.06) kinds.push('drift6');
    if (underdog >= 0.03) kinds.push('steam');
    if (move >= 0.03) kinds.push('shortened');
    if (tired) kinds.push('rest');
    if (!kinds.some(k => ['drift', 'steam', 'rest'].includes(k))) kinds.push('none');
    for (const k of kinds) {
      const s = stats[k];
      s.n++; s.won += won; s.closeExpected += c[side]; s.openExpected += o[side]; s.variance += c[side] * (1 - c[side]);
      const b = r[C.b365[side]], m = r[C.max[side]];
      if (b > 1) { s.b365 += won ? b - 1 : -1; s.b365n++; }
      if (m > 1) { s.max += won ? m - 1 : -1; s.maxn++; }
    }
  }
}

const r3 = v => Math.round(v * 1000) / 1000;
const out = {
  generatedAt: new Date().toISOString(), seasons: seasons[0] + '–' + seasons.at(-1),
  note: 'Favourite = the side with 50%+ at the closing sharp price (Pinnacle; Betfair Exchange from 2025/26). z = (wins - closing expectation) / standard deviation: beyond ±2 the price missed something.',
  signals: Object.entries(stats).map(([key, s]) => ({ key, label: SIGNALS[key], n: s.n, won: s.won, closeExpected: r3(s.closeExpected), openExpected: r3(s.openExpected),
    z: s.variance ? r3((s.won - s.closeExpected) / Math.sqrt(s.variance)) : 0,
    roiB365: s.b365n ? r3(s.b365 / s.b365n) : null, roiBest: s.maxn ? r3(s.max / s.maxn) : null })),
};
fs.writeFileSync(path.join(root, 'server/ai/signals.json'), JSON.stringify(out, null, 1) + '\n');
for (const s of out.signals) console.log(s.key.padEnd(10), String(s.n).padStart(6), 'won', (s.won / s.n * 100).toFixed(1) + '%', 'close', (s.closeExpected / s.n * 100).toFixed(1) + '%',
  'open', (s.openExpected / s.n * 100).toFixed(1) + '%', 'z', s.z, 'ROI b365', s.roiB365, 'best', s.roiBest);
