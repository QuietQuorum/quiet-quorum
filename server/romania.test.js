import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRomanian, romanianId } from './romania.js';
import { buildModels, predict } from './ai/ratings.js';

test('both sources give a Romanian club the same id', () => {
  for (const [a, b] of [['Univ. Craiova', 'Universitatea Craiova'], ['U. Cluj', 'Universitatea Cluj'], ['Otelul', 'Oțelul Galați'], ['FC Rapid Bucuresti', 'Rapid București'],
    ['Sepsi Sf. Gheorghe', 'Sepsi OSK'], ['Csikszereda M. Ciuc', 'Csíkszereda Miercurea Ciuc'], ['Petrolul', 'Petrolul Ploiești'], ['FC Botosani', 'Botoșani'], ['FC Voluntari', 'Voluntari']])
    assert.equal(romanianId(a), romanianId(b), a + ' / ' + b);
  assert.notEqual(romanianId('U. Cluj'), romanianId('CFR Cluj'));
});

test('the football-data file becomes model results, and the models then rate Liga 1 games', () => {
  const teams = ['FCSB', 'CFR Cluj', 'Univ. Craiova', 'U. Cluj', 'Otelul', 'Petrolul'];
  const rows = ['Country,League,Season,Date,Time,Home,Away,HG,AG,Res,PSCH'];
  const day = Date.UTC(2026, 7, 1);
  let i = 0;
  for (let round = 0; round < 40; round++) for (const h of teams) for (const a of teams) if (h !== a && (round + teams.indexOf(h)) % 5 === 0) {
    const d = new Date(day + (i++ % 120) * 86400000);
    const strong = h === 'FCSB' ? 2 : 1;
    rows.push(['Romania', 'Superliga', '2026/2027', String(d.getUTCDate()).padStart(2, '0') + '/' + String(d.getUTCMonth() + 1).padStart(2, '0') + '/' + d.getUTCFullYear(), '18:00', h, a, strong, (i % 3), 'H', ''].join(','));
  }
  rows.push('Romania,Superliga,2026/2027,21/12/2026,18:00,FCSB,Otelul,,,,');   // not played yet: left out
  const results = parseRomanian(rows.join('\r\n'));
  assert.equal(results.length, rows.length - 2);
  assert.equal(results[0].league, 'rou.1');
  const models = buildModels(results, day + 130 * 86400000);
  const p = predict(models, { league: 'rou.1', homeId: romanianId('FCSB'), awayId: romanianId('Oțelul Galați') });
  assert.ok(p?.poisson, 'the Poisson model knows both teams');
});
