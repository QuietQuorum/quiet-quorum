import React from 'react';
import { useSearchParams } from 'react-router-dom';
import { useBetContext } from '../context/BetContext';
import { TABLE_LEAGUES } from '../services/standings';

const when = ms => new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Bucharest' });

export default function Standings() {
  const { account } = useBetContext();
  const [params, setParams] = useSearchParams();
  const tables = account.standings || {};
  const leagues = TABLE_LEAGUES.filter(([id]) => tables[id]);
  const id = tables[params.get('league')] ? params.get('league') : leagues[0]?.[0];
  const table = tables[id];

  return <div className="desk">
    <header><h1>League<br/><em>standings.</em></h1><div><p>The tables 60/10 REBORN looks at before it backs a team.</p></div></header>
    {!table ? <p className="muted standings-empty">{account.loaded ? 'No tables yet. They appear after the next engine pass.' : 'Loading…'}</p> : <section className="standings">
      <div className="controls"><label>League<select value={id} onChange={e => setParams({ league: e.target.value }, { replace: true })}>
        {leagues.map(([key, , name]) => <option key={key} value={key}>{name}</option>)}
      </select></label></div>
      <div className="table-wrap"><table className="stats-table">
        <caption>{table.name} · updated {when(table.updatedAt)}</caption>
        <thead><tr><th scope="col">Team</th><th scope="col">Points</th><th scope="col">Played</th><th scope="col">Won</th><th scope="col">Drawn</th><th scope="col">Lost</th><th scope="col">Goals</th><th scope="col">Difference</th></tr></thead>
        <tbody>{table.rows.map((r, i) => {
          const diff = r.gf - r.ga;
          return <tr key={r.id}><th scope="row"><span className="standing-rank">{r.rank || i + 1}</span>{r.name}{r.note && <small>{r.note}</small>}</th>
            <td><b>{r.points}</b></td><td>{r.played}</td><td>{r.won}</td><td>{r.drawn}</td><td>{r.lost}</td><td>{r.gf}-{r.ga}</td><td>{diff > 0 ? '+' : diff < 0 ? '−' : ''}{Math.abs(diff)}</td></tr>;
        })}</tbody>
      </table></div>
    </section>}
  </div>;
}
