// Liga 1 for the simulator (owner, 24 Dec 2026): public/sim/rou-<season>.json from football-data's ROU.csv.
// Kept in their own files so the 11 European leagues, the night school and The Alchemist never see them.
// The file has CLOSING prices only (no opening price, no goals line, no handicap): in these games the AIs bet at
// the closing price, so "beating the close" means nothing here; only profit counts. Bet365 close is the bookmaker,
// Pinnacle close the sharp reference (Betfair Exchange close when Pinnacle is missing, as in 2026/27).
//   node server/scripts/make-rou-sim.js           from the copy in data/sim-src (downloads it once)
//   node server/scripts/make-rou-sim.js current   downloads it again
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { ROU_URL, romanianName } from '../romania.js';
import { SIM_SEASONS } from '../../src/services/simulate.js';

const src = path.join(config.root, 'data', 'sim-src', 'ROU.csv'), out = path.join(config.root, 'public', 'sim');
fs.mkdirSync(path.dirname(src), { recursive: true });
if (process.argv[2] === 'current' || !fs.existsSync(src)) {
  const res = await fetch(ROU_URL, { headers: { 'user-agent': 'Mozilla/5.0' } });
  if (!res.ok) throw new Error('Download failed: ROU.csv HTTP ' + res.status);
  fs.writeFileSync(src, Buffer.from(await res.arrayBuffer()));
}
const num = v => { const n = Number(v); return v !== '' && v !== undefined && Number.isFinite(n) && n > 1 ? n : 0; };
const [header, ...lines] = fs.readFileSync(src, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.replaceAll(',', ''));
const cols = header.split(',');
const bySeason = new Map();
for (const line of lines) {
  const r = Object.fromEntries(line.split(',').map((v, i) => [cols[i], v]));
  const [d, m, y] = (r.Date || '').split('/'), s = /^(\d{4})\/(\d{4})$/.exec(r.Season || '');
  if (!s || !/^\d+$/.test(r.HG || '') || !/^\d+$/.test(r.AG || '')) continue;
  const season = s[1].slice(2) + s[2].slice(2);
  const kickoff = Date.parse(y + '-' + m + '-' + d + 'T' + (/^\d\d:\d\d$/.test(r.Time) ? r.Time : '15:00') + ':00Z');
  if (!Number.isFinite(kickoff)) continue;
  const bet = ['H', 'D', 'A'].map(k => num(r['B365C' + k]) || num(r['AvgC' + k]));
  const sharp = ['H', 'D', 'A'].map(k => num(r['PSC' + k])), ref = sharp.every(Boolean) ? sharp : ['H', 'D', 'A'].map(k => num(r['BFEC' + k]));
  if (!bet.every(Boolean)) continue;
  // Same row layout as make-sim-data.js; the goals and handicap places stay empty.
  (bySeason.get(season) || bySeason.set(season, []).get(season)).push(['ROU', kickoff / 60000, romanianName(r.Home), romanianName(r.Away), Number(r.HG), Number(r.AG),
    ...bet, 0, 0, null, 0, 0, ...ref, 0, 0, 0, 0, ...ref, 0, 0, 0, 0,
    ...['H', 'D', 'A'].map(k => num(r['MaxC' + k])), ...['H', 'D', 'A'].map(k => num(r['AvgC' + k]))]);
}
for (const season of SIM_SEASONS) {
  const rows = (bySeason.get(season) || []).sort((a, b) => a[1] - b[1]);
  if (!rows.length) continue;
  const file = path.join(out, 'rou-' + season + '.json');
  fs.writeFileSync(file, JSON.stringify({ season, reference: 'Pinnacle', closingOnly: true, rows }));
  console.log(file, rows.length, 'games');
}
