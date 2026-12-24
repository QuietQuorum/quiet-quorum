/** The 11 leagues of the old seasons (football-data codes) and the same leagues at ESPN. */
export const SIM_LEAGUES = {
  E0: { id: '700', slug: 'eng.1', title: 'English Premier League' }, SP1: { id: '740', slug: 'esp.1', title: 'LALIGA' },
  D1: { id: '720', slug: 'ger.1', title: 'Bundesliga' }, I1: { id: '730', slug: 'ita.1', title: 'Serie A' },
  F1: { id: '710', slug: 'fra.1', title: 'Ligue 1' }, N1: { id: '725', slug: 'ned.1', title: 'Eredivisie' },
  P1: { id: '715', slug: 'por.1', title: 'Liga Portugal' }, B1: { id: '3901', slug: 'bel.1', title: 'Belgian Pro League' },
  T1: { id: '3946', slug: 'tur.1', title: 'Turkish Super Lig' }, SC0: { id: '735', slug: 'sco.1', title: 'Scottish Premiership' },
  G1: { id: '3955', slug: 'gre.1', title: 'Greek Super League' },
};

/** Liga 1 (Romania): in its own files (public/sim/rou-<season>.json), closing prices only. Never part of SIM_LEAGUES. */
export const ROU_LEAGUE = { ROU: { id: 'rou.1', slug: 'rou.1', title: 'Liga 1 (Romania)' } };
