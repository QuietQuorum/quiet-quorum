// League tables, shared by the engine (60/10 REBORN) and the dashboard.
// Keyed by ESPN league number: { name, rows: [{ id, name, rank, played, ... }] }.

/** The leagues shown on the Standings page, in display order: [ESPN number, slug, name]. */
export const TABLE_LEAGUES = [
  ['700', 'eng.1', 'Premier League'], ['740', 'esp.1', 'LaLiga'], ['720', 'ger.1', 'Bundesliga'],
  ['730', 'ita.1', 'Serie A'], ['710', 'fra.1', 'Ligue 1'],
  ['775', 'uefa.champions', 'Champions League'], ['776', 'uefa.europa', 'Europa League'], ['20296', 'uefa.europa.conf', 'Conference League'],
  ['725', 'ned.1', 'Eredivisie'], ['715', 'por.1', 'Liga Portugal'], ['3901', 'bel.1', 'Belgian Pro League'],
  ['3946', 'tur.1', 'Turkish Super Lig'], ['735', 'sco.1', 'Scottish Premiership'], ['3955', 'gre.1', 'Greek Super League'],
  ['3907', 'aut.1', 'Austrian Bundesliga'], ['3913', 'den.1', 'Danish Superliga'],
  ['3945', 'swe.1', 'Allsvenskan'], ['3960', 'nor.1', 'Eliteserien'],
  // Not on ESPN: worked out from the football-data results file (server/romania.js romanianTable).
  ['rou.1', null, 'Liga 1 (Romania)'],
];

/** Reads one ESPN standings response into rows, best first. Null when there is no table. */
export function parseStandings(data) {
  const groups = data?.children?.length ? data.children : data?.standings ? [data] : [];
  // Several groups have separate rankings, which this table cannot show or compare.
  if (groups.length !== 1) return null;
  const rows = (groups[0].standings?.entries || []).flatMap(e => {
    const stat = name => Number(e.stats?.find(s => s.name === name)?.value);
    const row = { id: String(e.team?.id || ''), name: e.team?.displayName || e.team?.name, rank: stat('rank'),
      played: stat('gamesPlayed'), won: stat('wins'), drawn: stat('ties'), lost: stat('losses'),
      gf: stat('pointsFor'), ga: stat('pointsAgainst'), points: stat('points') };
    return row.id && row.name && [row.rank, row.played, row.points].every(Number.isFinite)
      ? [{ ...row, note: e.note?.description || '' }] : [];
  });
  return rows.length ? rows.sort((a, b) => a.rank - b.rank) : null;
}

/** Both teams' rows in the table of the match's own league, or null (cups, missing tables). */
export function tableRows(standings, match) {
  const table = standings?.[String(match.league)];
  const row = id => table?.rows.find(r => r.id === String(id));
  const home = row(match.homeId), away = row(match.awayId);
  return home && away ? { home, away, teams: table.rows.length, name: table.name } : null;
}
