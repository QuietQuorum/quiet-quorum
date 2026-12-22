// Team-strength models learned from past results.
// A result is {date (ms), league, homeId, awayId, homeScore, awayScore}.

const DAY = 86400000;
const sigmoid = x => 1 / (1 + Math.exp(-x));

/* ---------------------------------------------------------------- Elo --- */

// k: 10 since Dec 2026 (night school: speed 10 missed least; 14 simulated seasons: Elo expected -12.6% -> -12.0%).
export const ELO = { start: 1500, k: 10, home: 60 };

function marginMultiplier(goalDifference) {
  const gd = Math.abs(goalDifference);
  return gd <= 1 ? 1 : gd === 2 ? 1.5 : (11 + gd) / 8;
}

/**
 * Walk forward through results in date order. Each game is rated with the
 * ratings known before kickoff, so the calibration below never sees the
 * future. Returns the final ratings plus pre-match differences for fitting.
 */
export function runElo(results) {
  const ratings = new Map();
  const samples = [];
  const games = new Map();
  const get = id => ratings.get(id) ?? ELO.start;
  for (const r of results) {
    const home = get(r.homeId), away = get(r.awayId);
    const diff = home + ELO.home - away;
    const seen = Math.min(games.get(r.homeId) || 0, games.get(r.awayId) || 0);
    if (seen >= 8) samples.push({ diff, outcome: r.homeScore > r.awayScore ? 0 : r.homeScore === r.awayScore ? 1 : 2 });
    const expected = 1 / (1 + 10 ** (-diff / 400));
    const actual = r.homeScore > r.awayScore ? 1 : r.homeScore === r.awayScore ? 0.5 : 0;
    const change = ELO.k * marginMultiplier(r.homeScore - r.awayScore) * (actual - expected);
    ratings.set(r.homeId, home + change);
    ratings.set(r.awayId, away - change);
    games.set(r.homeId, (games.get(r.homeId) || 0) + 1);
    games.set(r.awayId, (games.get(r.awayId) || 0) + 1);
  }
  return { ratings, games, samples };
}

/**
 * Ordered-logit mapping from Elo difference to home/draw/away, fitted by
 * gradient ascent on the walk-forward samples. Three parameters:
 * P(away) = s(a - b*d), P(away or draw) = s(c - b*d), with d = diff / 100.
 */
export function fitOutcomeCurve(samples, iterations = 300) {
  let a = -0.85, c = 0.2, b = 0.35;
  if (samples.length < 200) return { a, c, b, samples: samples.length };
  for (let it = 0; it < iterations; it++) {
    let ga = 0, gc = 0, gb = 0;
    for (const { diff, outcome } of samples) {
      const d = diff / 100;
      const s1 = sigmoid(a - b * d), s2 = sigmoid(c - b * d);
      let du1 = 0, du2 = 0;
      if (outcome === 2) du1 = 1 - s1;
      else if (outcome === 0) du2 = -s2;
      else {
        const p = Math.max(1e-9, s2 - s1);
        du2 = s2 * (1 - s2) / p;
        du1 = -s1 * (1 - s1) / p;
      }
      ga += du1; gc += du2; gb -= d * (du1 + du2);
    }
    const n = samples.length;
    a += 1.5 * ga / n; c += 1.5 * gc / n; b += 1.5 * gb / n;
    if (c < a + 0.05) c = a + 0.05;
  }
  return { a, c, b, samples: samples.length };
}

export function eloProbabilities(model, homeId, awayId) {
  const { ratings, games, curve } = model;
  if ((games.get(homeId) || 0) < 15 || (games.get(awayId) || 0) < 15) return null;
  const d = (ratings.get(homeId) + ELO.home - ratings.get(awayId)) / 100;
  const away = sigmoid(curve.a - curve.b * d);
  const notHome = sigmoid(curve.c - curve.b * d);
  return { home: 1 - notHome, draw: notHome - away, away };
}

/* ---------------------------------------------------- Poisson (Dixon-Coles) --- */

// rho: the low-score correction used until enough games are known; fitRho() can set it again from the results (night school idea, Dec 2026). Off: refitted it moved between -0.01 and -0.07 by season and the 14 simulated seasons came out no better.
export const POISSON = { halfLifeDays: 180, prior: 2, rho: -0.06, fitRho: false, minRhoGames: 2000, minGames: 10, minLeagueGames: 100, maxGoals: 10 };

/**
 * Fit attack and defence strengths for one league with time-weighted Poisson
 * maximum likelihood (coordinate ascent). A small prior shrinks teams with
 * few games toward the league average.
 */
export function fitPoissonLeague(results, now) {
  const teams = new Map();
  const team = id => {
    if (!teams.has(id)) teams.set(id, { attack: 0, defence: 0, games: 0 });
    return teams.get(id);
  };
  const decay = Math.LN2 / (POISSON.halfLifeDays * DAY);
  const games = results.map(r => {
    team(r.homeId).games++; team(r.awayId).games++;
    return { ...r, w: Math.exp(-decay * Math.max(0, now - r.date)) };
  });
  const totalW = games.reduce((s, g) => s + g.w, 0);
  if (games.length < POISSON.minLeagueGames || totalW <= 0) return null;
  let mu = Math.log(Math.max(0.3, games.reduce((s, g) => s + g.w * (g.homeScore + g.awayScore), 0) / (2 * totalW)));
  let home = 0.2;
  const mean = Math.exp(mu);
  for (let it = 0; it < 40; it++) {
    for (const key of ['attack', 'defence']) {
      const num = new Map(), den = new Map();
      for (const g of games) {
        const h = teams.get(g.homeId), a = teams.get(g.awayId);
        if (key === 'attack') {
          add(num, g.homeId, g.w * g.homeScore); add(den, g.homeId, g.w * Math.exp(mu + home + a.defence));
          add(num, g.awayId, g.w * g.awayScore); add(den, g.awayId, g.w * Math.exp(mu + h.defence));
        } else {
          add(num, g.awayId, g.w * g.homeScore); add(den, g.awayId, g.w * Math.exp(mu + home + h.attack));
          add(num, g.homeId, g.w * g.awayScore); add(den, g.homeId, g.w * Math.exp(mu + a.attack));
        }
      }
      for (const [id, t] of teams) {
        const n = (num.get(id) || 0) + POISSON.prior * mean;
        const d = (den.get(id) || 0) + POISSON.prior * mean;
        t[key] = Math.log(n / d);
      }
      const centre = [...teams.values()].reduce((s, t) => s + t[key], 0) / teams.size;
      for (const t of teams.values()) t[key] -= centre;
    }
    let hn = 0, hd = 0, mn = 0, md = 0;
    for (const g of games) {
      const h = teams.get(g.homeId), a = teams.get(g.awayId);
      hn += g.w * g.homeScore; hd += g.w * Math.exp(mu + h.attack + a.defence);
      mn += g.w * (g.homeScore + g.awayScore);
      md += g.w * (Math.exp(home + h.attack + a.defence) + Math.exp(a.attack + h.defence));
    }
    home = Math.max(-0.2, Math.min(0.6, Math.log(hn / hd)));
    mu = Math.log(mn / md);
  }
  return { mu, home, teams, games: games.length };
}

function add(map, key, value) { map.set(key, (map.get(key) || 0) + value); }

function poissonRow(rate, max) {
  const row = [Math.exp(-rate)];
  for (let k = 1; k <= max; k++) row.push(row[k - 1] * rate / k);
  return row;
}

/** Dixon-Coles score matrix with the low-score dependence correction. */
export function scoreMatrix(homeRate, awayRate, rho = POISSON.rho, max = POISSON.maxGoals) {
  const h = poissonRow(homeRate, max), a = poissonRow(awayRate, max);
  const m = h.map(ph => a.map(pa => ph * pa));
  m[0][0] *= 1 - homeRate * awayRate * rho;
  m[0][1] *= 1 + homeRate * rho;
  m[1][0] *= 1 + awayRate * rho;
  m[1][1] *= 1 - rho;
  const total = m.flat().reduce((s, p) => s + p, 0);
  return m.map(row => row.map(p => p / total));
}

/**
 * The Dixon-Coles low-score correction, set from the games themselves: the rho that makes the counted 0-0, 1-0, 0-1 and 1-1
 * results most likely, given every league's fitted scoring rates. One value for all leagues (it is small and noisy per league).
 * The correction leaves the total at 1, so only the four low scores matter. Null when there are too few games.
 */
export function fitRho(byLeague, leagues) {
  const low = [];
  let n = 0;
  for (const [league, games] of byLeague) {
    const fit = leagues.get(league);
    if (!fit) continue;
    for (const g of games) {
      const h = fit.teams.get(g.homeId), a = fit.teams.get(g.awayId);
      if (!h || !a) continue;
      n++;
      if (g.homeScore > 1 || g.awayScore > 1) continue;
      low.push([Math.exp(fit.mu + fit.home + h.attack + a.defence), Math.exp(fit.mu + a.attack + h.defence), g.homeScore, g.awayScore]);
    }
  }
  if (n < POISSON.minRhoGames) return null;
  const tau = (l, m, x, y, r) => x === 0 && y === 0 ? 1 - l * m * r : x === 0 ? 1 + l * r : y === 0 ? 1 + m * r : 1 - r;
  let best = null;
  for (let r = -0.25; r <= 0.15001; r += 0.005) {
    let ll = 0, ok = true;
    for (const [l, m, x, y] of low) { const t = tau(l, m, x, y, r); if (t <= 0) { ok = false; break; } ll += Math.log(t); }
    if (ok && (!best || ll > best.ll)) best = { rho: Math.round(r * 1000) / 1000, ll };
  }
  return best && { rho: best.rho, games: n };
}

export function poissonPrediction(fit, homeId, awayId) {
  const h = fit?.teams.get(homeId), a = fit?.teams.get(awayId);
  if (!h || !a || h.games < POISSON.minGames || a.games < POISSON.minGames) return null;
  const homeRate = Math.exp(fit.mu + fit.home + h.attack + a.defence);
  const awayRate = Math.exp(fit.mu + a.attack + h.defence);
  return { homeRate, awayRate, matrix: scoreMatrix(homeRate, awayRate, fit.rho ?? POISSON.rho) };
}

/** Probability of a market outcome under a score matrix. */
export function marketProbability(matrix, { market, side, line }) {
  let p = 0;
  for (let h = 0; h < matrix.length; h++) for (let a = 0; a < matrix[h].length; a++) {
    let hit;
    if (market === 'h2h') hit = side === 'home' ? h > a : side === 'away' ? a > h : h === a;
    else if (market === 'total') hit = side === 'over' ? h + a > line : h + a < line;
    else if (market === 'handicap') hit = (side === 'home' ? h - a : a - h) + line > 0;
    if (hit) p += matrix[h][a];
  }
  return p;
}

/* ---------------------------------------------------------- Combined --- */

// Club and international friendlies do not count as form.
export const FRIENDLY = new Set(['19834', '3922']);

/** Last five competitive results per team: overall, at home and away (60/10 REBORN). Expects results oldest first. */
export function buildRecords(sorted) {
  const records = new Map();
  for (let i = sorted.length - 1; i >= 0; i--) {
    const r = sorted[i];
    if (FRIENDLY.has(String(r.league))) continue;
    for (const [id, side] of [[r.homeId, 'home'], [r.awayId, 'away']]) {
      if (!records.has(id)) records.set(id, { last: [], home: [], away: [] });
      const own = records.get(id);
      const game = { date: r.date, gf: side === 'home' ? r.homeScore : r.awayScore, ga: side === 'home' ? r.awayScore : r.homeScore };
      if (own.last.length < 5) own.last.push(game);
      if (own[side].length < 5) own[side].push(game);
    }
  }
  return records;
}

/** Build every model from the cached results. */
export function buildModels(results, now = Date.now()) {
  const sorted = [...results].sort((x, y) => x.date - y.date);
  const elo = runElo(sorted);
  const curve = fitOutcomeCurve(elo.samples);
  const recent = sorted.filter(r => now - r.date <= 400 * DAY);
  const byLeague = new Map();
  const leagueCount = new Map();
  for (const r of recent) {
    if (!byLeague.has(r.league)) byLeague.set(r.league, []);
    byLeague.get(r.league).push(r);
    for (const id of [r.homeId, r.awayId]) {
      if (!leagueCount.has(id)) leagueCount.set(id, new Map());
      add(leagueCount.get(id), r.league, 1);
    }
  }
  const leagues = new Map();
  for (const [league, games] of byLeague) {
    const fit = fitPoissonLeague(games, now);
    if (fit) leagues.set(league, fit);
  }
  const rho = POISSON.fitRho ? fitRho(byLeague, leagues) : null;
  if (rho) for (const fit of leagues.values()) fit.rho = rho.rho;
  // A team's home league is where it played most of its recent games.
  const homeLeague = new Map();
  for (const [id, counts] of leagueCount) {
    homeLeague.set(id, [...counts.entries()].sort((x, y) => y[1] - x[1])[0][0]);
  }
  // Last six results per team, newest first, for the match page.
  const form = new Map();
  for (let i = sorted.length - 1; i >= 0; i--) {
    const r = sorted[i];
    for (const [id, home] of [[r.homeId, true], [r.awayId, false]]) {
      if (!form.has(id)) form.set(id, []);
      const list = form.get(id);
      if (list.length < 6) list.push({ date: r.date, home, opp: home ? r.awayId : r.homeId,
        gf: home ? r.homeScore : r.awayScore, ga: home ? r.awayScore : r.homeScore });
    }
  }
  return {
    fittedAt: now, results: results.length, form, records: buildRecords(sorted),
    elo: { ratings: elo.ratings, games: elo.games, curve },
    leagues, homeLeague, rho: rho?.rho ?? POISSON.rho,
  };
}

/** Model probabilities for one fixture, or null if the teams are unknown. */
export function predict(models, match) {
  if (!models || !match.homeId || !match.awayId) return null;
  const elo = eloProbabilities(models.elo, match.homeId, match.awayId);
  let fit = models.leagues.get(match.league);
  let poisson = poissonPrediction(fit, match.homeId, match.awayId);
  if (!poisson) {
    // Cup games: fall back to the shared domestic league when both teams play in it.
    const shared = models.homeLeague.get(match.homeId);
    if (shared && shared === models.homeLeague.get(match.awayId)) {
      fit = models.leagues.get(shared);
      poisson = poissonPrediction(fit, match.homeId, match.awayId);
    }
  }
  if (!elo && !poisson) return null;
  return { elo, poisson };
}
