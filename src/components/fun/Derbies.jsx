import React, { useEffect, useMemo, useState } from 'react';
import { AIS } from '../../services/aiCatalog';
import { derbies } from '../../services/derbies';

// Derby days: matches where AIs back different outcomes, with a live countdown and the trash talk.
const name = key => AIS[key]?.name || key;
const clock = ms => {
  if (ms <= 0) return 'Kicked off';
  const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60;
  return 'Kicks off in ' + (h >= 24 ? Math.floor(h / 24) + ' d ' + (h % 24) + ' h' : h ? h + ' h ' + m + ' min' : m + ' min');
};
const time = ms => new Date(ms).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Bucharest' });

export default function Derbies({ tickets, relations }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(id); }, []);
  const list = useMemo(() => derbies(tickets, { now, relations, keys: Object.keys(AIS) }), [tickets, relations, now]);
  if (!list.length) return <p className="muted">No derbies right now. A derby is a match where two or more AIs back different outcomes, from three days ago to three days ahead.</p>;
  return <div className="derby-list">{list.map(d => <article key={d.matchId} className={'derby' + (d.played ? ' derby-done' : '')} data-heat={d.label}>
    <header><span className="derby-tag">{d.label}</span><h3>{d.title}</h3>
      <small>{d.competition} · {time(d.kickoff)} · {d.played ? (d.score ? 'Full time ' + d.score : 'Played') : clock(d.kickoff - now)}</small></header>
    <div className="derby-camps">{d.camps.map((c, i) => <React.Fragment key={c.id}>
      {i > 0 && <span className="derby-vs" aria-hidden="true">vs</span>}
      <section className={d.winner ? (d.winner === c.id ? 'won' : 'lost') : ''}>
        <h4>{c.label}{d.winner === c.id && <em> · won</em>}</h4>
        <ul>{c.members.map(m => <li key={m.key}><b>{name(m.key)}</b> <small>@ {Number(m.price).toFixed(2)}</small></li>)}</ul>
      </section></React.Fragment>)}</div>
    {d.pre && !d.played && <p className="derby-line"><b>{name(d.pre.who)}:</b> {d.pre.text}</p>}
    {d.after.map((l, i) => <p key={i} className="derby-line"><b>{name(l.who)}:</b> {l.text}</p>)}
  </article>)}</div>;
}
