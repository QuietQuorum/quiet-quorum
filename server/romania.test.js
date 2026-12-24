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

test('the Liga 1 table: newest season, one name per club, the split after 30 rounds', async () => {
  const { romanianTable } = await import('./romania.js');
  const head = 'Country,League,Season,Date,Time,Home,Away,HG,AG,Res';
  const row = (season, day, h, a, hg, ag) => ['Romania', 'Superliga', season, day, '18:00', h, a, hg, ag, ''].join(',');
  const t = romanianTable([head, row('2025/2026', '01/08/2025', 'FCSB', 'Otelul', 1, 0), row('2026/2027', '01/08/2026', 'Univ. Craiova', 'Din. Bucuresti', 6, 0),
    row('2026/2027', '08/08/2026', 'Dinamo Bucuresti', 'FCSB', 2, 2)].join('\n'));
  assert.equal(t.season, '2026/2027');
  assert.deepEqual(t.rows.map(r => [r.name, r.points, r.played]), [['Universitatea Craiova', 3, 1], ['FCSB', 1, 1], ['Dinamo Bucuresti', 1, 2]]);
  // Eight clubs, 30 regular games each (a double round of 7 games, done a few times), then the split.
  const clubs = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'], lines = [head];
  let day = 0;
  const date = () => { const d = new Date(Date.UTC(2026, 6, 1) + (day++) * 86400000); return [d.getUTCDate(), d.getUTCMonth() + 1].map(n => String(n).padStart(2, '0')).join('/') + '/' + d.getUTCFullYear(); };
  while (lines.length - 1 < 120) for (let i = 0; i < 8; i += 2) lines.push(row('2026/2027', date(), clubs[i], clubs[i + 1], i === 0 ? 3 : 1, 0));
  lines.push(row('2026/2027', date(), 'A', 'C', 0, 1), row('2026/2027', date(), 'G', 'H', 1, 1));
  const s = romanianTable(lines.join('\n'));
  assert.equal(s.split, true);
  assert.equal(s.rows[0].note, 'Play-off, 45 points carried over');
  assert.equal(s.rows.filter(r => r.note.startsWith('Play-off')).length, 6);
  assert.equal(s.rows.find(r => r.name === 'C').played, 1, 'only the games after the split count in the group');
});
