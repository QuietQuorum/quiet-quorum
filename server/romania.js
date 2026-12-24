// Romanian Liga 1 results for the rating models. ESPN has no Liga 1, so the models knew nothing about these teams
// and TESTER01's Liga 1 tips fell back to a fixed 45/27/28 guess. football-data.co.uk keeps a free file with every
// Liga 1 game since 2012 (updated during the season). Teams get ids "rou-<name>", the same ids TheSportsDB games use.
import fs from 'node:fs';
import path from 'node:path';

const DAY = 86400000;
export const ROU_URL = 'https://www.football-data.co.uk/new/ROU.csv';

// Both sources spell clubs differently ("Univ. Craiova" / "Universitatea Craiova"). One name per club.
const ALIAS = {
  'univ craiova': 'universitatea craiova', 'u craiova': 'universitatea craiova', 'cs universitatea craiova': 'universitatea craiova',
  'u cluj': 'universitatea cluj', 'fc universitatea cluj': 'universitatea cluj',
  'fc rapid bucuresti': 'rapid bucuresti', 'rapid': 'rapid bucuresti',
  'dinamo': 'dinamo bucuresti', 'fc dinamo bucuresti': 'dinamo bucuresti', 'din bucuresti': 'dinamo bucuresti',
  'fc botosani': 'botosani', 'fc voluntari': 'voluntari', 'fc arges': 'arges', 'arges pitesti': 'arges',
  'otelul': 'otelul galati', 'petrolul': 'petrolul ploiesti', 'corvinul': 'corvinul hunedoara',
  'sepsi sf gheorghe': 'sepsi osk', 'sepsi': 'sepsi osk',
  'csikszereda m ciuc': 'csikszereda', 'csikszereda miercurea ciuc': 'csikszereda', 'fk csikszereda': 'csikszereda',
  'farul constanta': 'farul', 'fcv farul constanta': 'farul', 'viitorul constanta': 'farul',
  'cfr cluj': 'cfr cluj', 'fcsb': 'fcsb', 'steaua': 'fcsb', 'fc steaua bucuresti': 'fcsb',
  'uta arad': 'uta arad', 'hermannstadt': 'hermannstadt', 'fc hermannstadt': 'hermannstadt',
  'unirea slobozia': 'unirea slobozia', 'gloria buzau': 'gloria buzau', 'metaloglobus': 'metaloglobus', 'metaloglobus bucuresti': 'metaloglobus', 'metaloglobus bucharest': 'metaloglobus',
  'poli iasi': 'politehnica iasi', 'politehnica iasi': 'politehnica iasi', 'fc politehnica iasi': 'politehnica iasi',
};

/** Plain lower-case name: no accents, dots or extra spaces. */
export const plain = name => String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[.'’]/g, ' ').replace(/\s+/g, ' ').trim();

/** The id a Romanian club has in the models, whichever source spelled its name. */
export function romanianId(name) {
  const p = plain(name);
  return 'rou-' + (ALIAS[p] || p).replace(/ /g, '-');
}

/** A club's name for the table, the same whichever source spelled it: "Universitatea Craiova", "FCSB". */
const CAPS = new Set(['fcsb', 'cfr', 'uta', 'osk']);
export const romanianName = name => romanianId(name).slice(4).split('-').map(w => CAPS.has(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

/** Liga 1 games from the football-data file, newest window only, as model results. */
export function parseRomanian(csv, since = 0) {
  const lines = String(csv).replace(/^\uFEFF/, '').split(/\r?\n/);
  const head = lines.shift().split(',');
  const col = name => head.indexOf(name);
  const [d, t, h, a, hg, ag] = ['Date', 'Time', 'Home', 'Away', 'HG', 'AG'].map(col);
  const out = [];
  for (const line of lines) {
    const c = line.split(',');
    const day = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(c[d] || '');
    if (!day || c[hg] === '' || c[ag] === '' || !c[h] || !c[a]) continue;
    const [hh, mm] = /^\d\d:\d\d$/.test(c[t] || '') ? c[t].split(':').map(Number) : [12, 0];
    // The file gives UK time; one hour either way does not matter to the models.
    const date = Date.UTC(+day[3], +day[2] - 1, +day[1], hh, mm);
    if (date < since || !Number.isFinite(+c[hg]) || !Number.isFinite(+c[ag])) continue;
    out.push({ date, league: 'rou.1', homeId: romanianId(c[h]), awayId: romanianId(c[a]), homeScore: +c[hg], awayScore: +c[ag] });
  }
  return out;
}

/**
 * The Liga 1 table of the newest season in the file (owner, 24 Dec 2026), in the same shape as the ESPN tables.
 * Ties: points, goal difference, goals scored (the real league uses head-to-head first; close enough here).
 * After 30 rounds the league splits: the top 6 play for the title, the rest to stay up, each starting from half
 * its points (rounded up). Then the rows are the two groups, play-off first, with a note on each.
 */
export const ROU_REGULAR = 30, ROU_PLAYOFF = 6;
export function romanianTable(csv) {
  const lines = String(csv).replace(/^\uFEFF/, '').split(/\r?\n/);
  const head = lines.shift().split(','), col = n => head.indexOf(n);
  const [se, d, h, a, hg, ag] = ['Season', 'Date', 'Home', 'Away', 'HG', 'AG'].map(col);
  const games = [];
  for (const line of lines) {
    const c = line.split(','), day = /^(\d\d)\/(\d\d)\/(\d{4})$/.exec(c[d] || '');
    if (!day || !c[h] || !c[a] || c[hg] === '' || c[ag] === '' || !Number.isFinite(+c[hg]) || !Number.isFinite(+c[ag])) continue;
    games.push({ season: c[se], date: Date.UTC(+day[3], +day[2] - 1, +day[1]), home: c[h], away: c[a], hs: +c[hg], as: +c[ag] });
  }
  const season = games.map(g => g.season).sort().pop();
  if (!season) return null;
  const mine = games.filter(g => g.season === season).sort((x, y) => x.date - y.date);
  const names = {};
  const blank = id => ({ id, name: names[id], played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, points: 0 });
  const add = (rows, g) => {
    for (const [id, f, ag2] of [[romanianId(g.home), g.hs, g.as], [romanianId(g.away), g.as, g.hs]]) {
      const r = rows[id] ||= blank(id);
      r.played++; r.gf += f; r.ga += ag2;
      if (f > ag2) { r.won++; r.points += 3; } else if (f === ag2) { r.drawn++; r.points++; } else r.lost++;
    }
  };
  const order = list => list.sort((x, y) => y.points - x.points || (y.gf - y.ga) - (x.gf - x.ga) || y.gf - x.gf || x.name.localeCompare(y.name));
  for (const g of mine) { names[romanianId(g.home)] = romanianName(g.home); names[romanianId(g.away)] = romanianName(g.away); }
  // Regular season: each team's first 30 games.
  const regular = {}, count = {}, later = [];
  for (const g of mine) {
    const hi = romanianId(g.home), ai = romanianId(g.away);
    if ((count[hi] || 0) < ROU_REGULAR && (count[ai] || 0) < ROU_REGULAR) { add(regular, g); count[hi] = (count[hi] || 0) + 1; count[ai] = (count[ai] || 0) + 1; } else later.push(g);
  }
  const table = order(Object.values(regular));
  if (!later.length) return { season, rows: table.map((r, i) => ({ ...r, rank: i + 1, note: '' })), lastGame: mine.at(-1)?.date ?? null };
  // The split: half the points, rounded up, then the group games on top.
  const groups = [table.slice(0, ROU_PLAYOFF), table.slice(ROU_PLAYOFF)].map((rows, gi) => {
    const now = Object.fromEntries(rows.map(r => [r.id, { ...blank(r.id), points: Math.ceil(r.points / 2), carried: Math.ceil(r.points / 2) }]));
    for (const g of later) if (now[romanianId(g.home)] && now[romanianId(g.away)]) add(now, g);
    return order(Object.values(now)).map((r, i) => ({ ...r, note: (gi ? 'Play-out' : 'Play-off') + ', ' + r.carried + ' points carried over', group: gi }));
  });
  let rank = 0;
  return { season, split: true, rows: groups.flat().map(({ carried, group, ...r }) => ({ ...r, rank: ++rank })), lastGame: mine.at(-1)?.date ?? null };
}

/**
 * The last `daysBack` days of Liga 1. Downloaded at most once a day (the copy on disk is used in between,
 * and when the site cannot be reached). Never throws: without the file the models simply have no Liga 1.
 */
export async function getRomanianHistory(dataDir, daysBack, { fetchText = url => fetch(url, { headers: { 'user-agent': 'Mozilla/5.0' } }).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); }), now = Date.now(), log } = {}) {
  const file = path.join(dataDir, 'romania.csv');
  let csv = null;
  try { if (now - fs.statSync(file).mtimeMs < DAY) csv = fs.readFileSync(file, 'utf8'); } catch { /* not cached yet */ }
  if (!csv) {
    try { csv = await fetchText(ROU_URL); if (!/^\uFEFF?Country,League/.test(csv)) throw new Error('not the expected file'); fs.writeFileSync(file, csv); }
    catch (error) { log?.warn?.('Romanian league file: ' + error.message); try { csv = fs.readFileSync(file, 'utf8'); } catch { return []; } }
  }
  return parseRomanian(csv, now - daysBack * DAY);
}
