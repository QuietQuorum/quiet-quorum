import test from 'node:test';
import assert from 'node:assert/strict';
import { buildModels, POISSON, scoreMatrix } from './ratings.js';
POISSON.fitRho = true;   // off in the live models; these tests check the fit itself

// Draw scores from a known Dixon-Coles matrix, then check that fitRho finds roughly the same correction.
function league(rho, n, seed = 7) {
  let s = seed; const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const m = scoreMatrix(1.45, 1.15, rho, 8), cells = m.flatMap((row, h) => row.map((p, a) => [p, h, a]));
  const teams = Array.from({ length: 20 }, (_, i) => 't' + i), now = Date.UTC(2026, 11, 1), out = [];
  for (let i = 0; i < n; i++) {
    let u = rand(), k = 0; while (k < cells.length - 1 && (u -= cells[k][0]) > 0) k++;
    const h = teams[i % 20], a = teams[(i * 7 + 3) % 20 === i % 20 ? (i + 1) % 20 : (i * 7 + 3) % 20];
    out.push({ date: now - (i % 300) * 86400000, league: 'x', homeId: h, awayId: a, homeScore: cells[k][1], awayScore: cells[k][2] });
  }
  return { out, now };
}

test('the low-score correction is set again from the games', () => {
  for (const rho of [-0.15, 0.05]) {
    const { out, now } = league(rho, 6000);
    const fitted = buildModels(out, now).rho;
    assert.ok(Math.abs(fitted - rho) < 0.06, 'true ' + rho + ', fitted ' + fitted);
  }
});

test('too few games keep the old correction', () => {
  const { out, now } = league(-0.15, 500);
  assert.equal(buildModels(out, now).rho, -0.06);
});
