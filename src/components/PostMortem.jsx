import React, { useState } from 'react';
import { Link } from 'react-router-dom';

const pct = v => Math.round(v * 100) + '%';
const day = ms => new Date(ms).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/Bucharest' });
const LABEL = { all: 'Every favourite', none: 'No warning', drift: 'Favourite drifted', steam: 'Money on the underdog', lineup: 'Regulars missing', rest: 'Less rest' };

/** Monday's look back at last week (server/scouts.js postMortem) and what 14 seasons say about each warning. */
export default function PostMortem({ scouts }) {
  const [index, setIndex] = useState(0);
  const pms = scouts?.postmortems || [], pm = pms[index];
  const ledger = Object.entries(scouts?.ledger || {}).sort((a, b) => b[1].n - a[1].n);
  const lab = scouts?.lab?.signals || [];
  return <>
    <section>
      <h2>Last week, looked at again</h2>
      <p className="muted">Every Monday the scouts go back over last week’s favourites (50% or more at the last price): which lost, and which warnings came before.</p>
      {!pm ? <p className="muted">The first post-mortem comes on Monday, after a week of scouting.</p> : <>
        {pms.length > 1 && <div className="controls"><label>Week<select value={index} onChange={e => setIndex(Number(e.target.value))}>
          {pms.map((p, i) => <option key={p.week} value={i}>Week of {p.week}</option>)}</select></label></div>}
        <div className="council-wallet">
          <div><span>Favourites</span><b>{pm.favourites}</b></div>
          <div><span>Lost or drew</span><b>{pm.lost}</b></div>
          <div><span>Prices expected</span><b>{pm.expectedLost}</b></div>
          <div><span>Verdict</span><b>{pm.lost > pm.expectedLost * 1.3 ? 'A bad week' : pm.lost < pm.expectedLost * 0.7 ? 'A kind week' : 'A normal week'}</b></div>
        </div>
        {pm.upsets.length > 0 && <div className="table-wrap"><table className="stats-table">
          <caption>Favourites that did not win</caption>
          <thead><tr><th scope="col">Match</th><th scope="col">Favourite</th><th scope="col">Chance</th><th scope="col">Score</th><th scope="col">Warnings before kick-off</th></tr></thead>
          <tbody>{pm.upsets.map(u => <tr key={u.id}><th scope="row"><Link to={'/match/' + u.id}>{u.title}</Link><small>{u.comp} · {day(u.k)}</small></th>
            <td>{u.team} {u.price.toFixed(2)}</td><td>{pct(u.chance)}</td><td>{u.score}</td>
            <td>{u.warnings.length ? u.warnings.map(w => w.text).join(' ') : <span className="muted">none</span>}</td></tr>)}</tbody>
        </table></div>}
      </>}
    </section>
    <section>
      <h2>Do the warnings work? Live</h2>
      <p className="muted">Every favourite since the scouts started. If a warning means something, favourites with it win less often than their price said.</p>
      {!ledger.length ? <p className="muted">Nothing yet.</p> : <div className="table-wrap"><table className="stats-table">
        <thead><tr><th scope="col">Warning</th><th scope="col">Favourites</th><th scope="col">Won</th><th scope="col">Prices said</th></tr></thead>
        <tbody>{ledger.map(([k, l]) => <tr key={k}><th scope="row">{LABEL[k] || k}</th><td>{l.n}</td><td>{pct(l.won / l.n)}</td><td>{pct(l.expected / l.n)}</td></tr>)}</tbody>
      </table></div>}
    </section>
    {lab.length > 0 && <section>
      <h2>Do the warnings work? 14 seasons</h2>
      <p className="muted">{scouts.lab.seasons}, 11 leagues. {scouts.lab.note} “Bet365” = backing every such favourite at Bet365’s early price.</p>
      <div className="table-wrap"><table className="stats-table">
        <thead><tr><th scope="col">Favourites</th><th scope="col">Games</th><th scope="col">Won</th><th scope="col">Opening price said</th><th scope="col">Closing price said</th><th scope="col">z</th><th scope="col">Bet365</th></tr></thead>
        <tbody>{lab.map(s => <tr key={s.key}><th scope="row">{s.label}</th><td>{s.n}</td><td>{pct(s.won / s.n)}</td><td>{pct(s.openExpected / s.n)}</td><td>{pct(s.closeExpected / s.n)}</td><td>{s.z.toFixed(1)}</td>
          <td className={s.roiB365 > 0 ? 'status-won' : s.roiB365 < 0 ? 'status-lost' : ''}>{s.roiB365 === null ? '–' : (s.roiB365 > 0 ? '+' : '') + (s.roiB365 * 100).toFixed(1) + '%'}</td></tr>)}</tbody>
      </table></div>
      <p className="muted">How to read it: a drifting favourite won 63%, its opening price said 66%, its closing price 61%. The move was real news and the latest price had it right, so the lesson is to check the price late, not to fight it. Line-ups cannot be tested on old seasons; their live record above will tell.</p>
    </section>}
  </>;
}
