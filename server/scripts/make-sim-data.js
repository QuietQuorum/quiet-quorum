// Builds the season files used by the Analytics simulator (public/sim/<season>.json)
// from the free football-data.co.uk archives.
//   node server/scripts/make-sim-data.js           all seasons, from the cached downloads
//   node server/scripts/make-sim-data.js current   downloads and rebuilds the running season only
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { SIM_LEAGUES, SIM_SEASONS } from '../../src/services/simulate.js';

const source = path.join(config.root, 'data', 'sim-src');
const out = path.join(config.root, 'public', 'sim');
fs.mkdirSync(source, { recursive: true });
fs.mkdirSync(out, { recursive: true });

const current = process.argv[2] === 'current';
const RUNNING = SIM_SEASONS.at(-1);

const num = v => { const n = Number(v); return v !== '' && v !== undefined && Number.isFinite(n) && n > 1 ? n : 0; };
// The first column that has a price. Seasons before 2019/20 name some columns differently
// (BbMx/BbAv) and have no Bet365 or Pinnacle goals line: the bookmakers' average stands in.
const first = (r, ...keys) => keys.map(k => num(r[k])).find(Boolean) || 0;
const OLD = { 'B365>2.5': 'BbAv>2.5', 'B365<2.5': 'BbAv<2.5', MaxH: 'BbMxH', MaxD: 'BbMxD', MaxA: 'BbMxA', AvgH: 'BbAvH', AvgD: 'BbAvD', AvgA: 'BbAvA' };
const price = (r, k) => first(r, k, OLD[k]);

async function read(league, season) {
  const file = path.join(source, league + '-' + season + '.csv');
  if (current || !fs.existsSync(file) || !fs.statSync(file).size) {
    const res = await fetch('https://www.football-data.co.uk/mmz4281/' + season + '/' + league + '.csv');
    if (!res.ok) throw new Error('Download failed: ' + league + ' ' + season);
    fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  const [header, ...lines] = fs.readFileSync(file, 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter(l => l.replaceAll(',', ''));
  const cols = header.split(',');
  return lines.map(line => Object.fromEntries(line.split(',').map((v, i) => [cols[i], v])));
}

for (const season of current ? [RUNNING] : SIM_SEASONS) {
  // Reference prices: Pinnacle up to 2024/25; football-data's Pinnacle feed is stale
  // in 2025/26 and gone after it, so those seasons use the Betfair Exchange.
  const bfe = season >= '2526';
  const R = bfe ? ['BFEH', 'BFED', 'BFEA', 'BFE>2.5', 'BFE<2.5', 'BFEAHH', 'BFEAHA'] : ['PSH', 'PSD', 'PSA', 'P>2.5', 'P<2.5', 'PAHH', 'PAHA'];
  const C = bfe ? ['BFECH', 'BFECD', 'BFECA', 'BFEC>2.5', 'BFEC<2.5', 'BFECAHH', 'BFECAHA'] : ['PSCH', 'PSCD', 'PSCA', 'PC>2.5', 'PC<2.5', 'PCAHH', 'PCAHA'];
  const rows = [];
  for (const league of Object.keys(SIM_LEAGUES)) {
    let n = 0;
    for (const r of await read(league, season)) {
      const [d, m, y] = (r.Date || '').split('/');
      const kickoff = Date.parse((y?.length === 2 ? '20' + y : y) + '-' + m + '-' + d + 'T' + (r.Time || '15:00') + ':00Z');
      if (!Number.isFinite(kickoff) || !r.HomeTeam || !r.AwayTeam || !/^\d+$/.test(r.FTHG || '') || !/^\d+$/.test(r.FTAG || '')) continue;
      const ah = r.AHh ?? r.BbAHh;
      const line = ah === undefined || ah === '' || !Number.isFinite(Number(ah)) ? null : Number(ah);
      const sameLine = line !== null && r.AHCh !== undefined && r.AHCh !== '' && Number(r.AHCh) === line;
      const close = C.map(k => num(r[k]));
      if (!sameLine) close[5] = close[6] = 0;
      rows.push([league, kickoff / 60000, r.HomeTeam.trim(), r.AwayTeam.trim(), Number(r.FTHG), Number(r.FTAG),
        ...['B365H', 'B365D', 'B365A', 'B365>2.5', 'B365<2.5'].map(k => price(r, k)), line, num(r.B365AHH), num(r.B365AHA),
        ...R.map(k => num(r[k])), ...close,
        // Best and average 1X2 price of all bookmakers.
        ...['MaxH', 'MaxD', 'MaxA', 'AvgH', 'AvgD', 'AvgA'].map(k => price(r, k))]);
      n++;
    }
    console.log(season, league, n);
  }
  rows.sort((a, b) => a[1] - b[1]);
  const file = path.join(out, season + '.json');
  fs.writeFileSync(file, JSON.stringify({ season, reference: bfe ? 'Betfair Exchange' : 'Pinnacle', rows }));
  console.log(file, rows.length, 'games', (fs.statSync(file).size / 1024).toFixed(0) + ' KB');
}
