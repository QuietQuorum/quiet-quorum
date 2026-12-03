// Runs every AI over "2026 so far" once, so the Analytics page can show the
// graphs at once (public/sim/report.json). Without tickets, to stay small.
//   node server/scripts/make-sim-report.js
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { AIS, SIM_KEYS } from '../../src/services/aiCatalog.js';
import { decodeSeason, SIM_PERIODS, SIM_SEASONS, simulate } from '../../src/services/simulate.js';

const dir = path.join(config.root, 'public', 'sim');
const period = SIM_PERIODS[0], start = 200;
const needed = [...new Set(period.seasons.flatMap(s => [SIM_SEASONS[SIM_SEASONS.indexOf(s) - 1], s]))];
const games = needed.flatMap(s => decodeSeason(JSON.parse(fs.readFileSync(path.join(dir, s + '.json'), 'utf8'))));
const run = simulate({ games, seasons: period.seasons, from: period.from, keys: SIM_KEYS, start });
let step;
do step = run.next(); while (!step.done);
const round = v => typeof v === 'number' ? Math.round(v * 10000) / 10000 : v;
const rows = step.value.map(({ tickets, curve, months, luck, highlights, ...r }) => ({ ...Object.fromEntries(Object.entries(r).map(([k, v]) => [k, round(v)])),
  curve: curve.map(p => ({ t: p.t, profit: round(p.profit) })), months: months.map(m => ({ ...m, profit: round(m.profit) })), tickets: [], highlights,
  luck: luck && Object.fromEntries(Object.entries(luck).map(([k, v]) => [k, round(v)])) }));
const last = Math.max(...games.map(g => g.kickoff));
fs.writeFileSync(path.join(dir, 'report.json'), JSON.stringify({ period: period.key, start, upTo: last, rows }));
for (const r of rows) console.log(AIS[r.key].name.padEnd(22), (r.won + '-' + r.lost).padStart(8), r.profit.toFixed(2).padStart(9));
