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
  'dinamo': 'dinamo bucuresti', 'fc dinamo bucuresti': 'dinamo bucuresti',
  'fc botosani': 'botosani', 'fc voluntari': 'voluntari', 'fc arges': 'arges', 'arges pitesti': 'arges',
  'otelul': 'otelul galati', 'petrolul': 'petrolul ploiesti', 'corvinul': 'corvinul hunedoara',
  'sepsi sf gheorghe': 'sepsi osk', 'sepsi': 'sepsi osk',
  'csikszereda m ciuc': 'csikszereda', 'csikszereda miercurea ciuc': 'csikszereda', 'fk csikszereda': 'csikszereda',
  'farul constanta': 'farul', 'fcv farul constanta': 'farul', 'viitorul constanta': 'farul',
  'cfr cluj': 'cfr cluj', 'fcsb': 'fcsb', 'steaua': 'fcsb', 'fc steaua bucuresti': 'fcsb',
  'uta arad': 'uta arad', 'hermannstadt': 'hermannstadt', 'fc hermannstadt': 'hermannstadt',
  'unirea slobozia': 'unirea slobozia', 'gloria buzau': 'gloria buzau', 'metaloglobus': 'metaloglobus', 'metaloglobus bucuresti': 'metaloglobus',
  'poli iasi': 'politehnica iasi', 'politehnica iasi': 'politehnica iasi', 'fc politehnica iasi': 'politehnica iasi',
};

/** Plain lower-case name: no accents, dots or extra spaces. */
export const plain = name => String(name || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[.'’]/g, ' ').replace(/\s+/g, ' ').trim();

/** The id a Romanian club has in the models, whichever source spelled its name. */
export function romanianId(name) {
  const p = plain(name);
  return 'rou-' + (ALIAS[p] || p).replace(/ /g, '-');
}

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
