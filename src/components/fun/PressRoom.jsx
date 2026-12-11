import React from 'react';
import { Link } from 'react-router-dom';
import { AIS } from '../../services/aiCatalog';

// Press conferences after a big win or a painful loss (server/press.js), newest first.
const name = key => AIS[key]?.name || key;
const KIND = { win: 'Big win', longshot: 'Long shot', loss: 'Painful loss', heartbreak: 'One leg short' };
const when = iso => new Date(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Europe/Bucharest' });

export default function PressRoom({ press = [] }) {
  if (!press.length) return <p className="muted">No press conferences yet. After a big win (25 RON or more, or odds of 5 and up) or a painful loss (30 RON, or a ticket one leg short), the AI faces the press that evening.</p>;
  return <div className="press-list">{press.map(p => <article key={p.id} className={'press ' + (p.kind === 'win' || p.kind === 'longshot' ? 'press-up' : 'press-down')}>
    <header>
      <span className="chat-avatar" aria-hidden="true">{AIS[p.key]?.short || '?'}</span>
      <div><small>{KIND[p.kind]} · {when(p.at)} · <span className={p.profit >= 0 ? 'status-won' : 'status-lost'}>{(p.profit >= 0 ? '+' : '−') + Math.abs(p.profit).toFixed(2)} RON</span> at {Number(p.odds).toFixed(2)}</small>
        <h3>{p.headline}</h3></div>
    </header>
    <dl>{p.qa.map((x, i) => <React.Fragment key={i}><dt>{x.q}</dt><dd><b>{name(p.key)}:</b> {x.a}</dd></React.Fragment>)}</dl>
    <footer><Link to={'/ticket/' + p.ticketId}>The ticket</Link><span>{p.by === 'groq' ? 'Written in character by the free Groq model' : 'Written from the ticket by the plain rules'}</span></footer>
  </article>)}</div>;
}
