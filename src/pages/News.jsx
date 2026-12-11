import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useBetContext } from '../context/BetContext';
import { AIS } from '../services/aiCatalog';
import { newsFeed } from '../services/gossip';
import { Reveal } from '../components/Reveal';

const when = ms => new Date(ms).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Bucharest' });
const money = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2) + ' RON';
const name = key => AIS[key]?.name || key;
const KIND = { win: 'Big win', loss: 'Ouch', hot: 'Hot streak', cold: 'Cold streak', up: 'Milestone', down: 'Milestone', clash: 'Head to head' };

function Fame({ title, rows }) {
  if (!rows.length) return null;
  return <div className="fame-card">
    <h3>{title}</h3>
    <ol>{rows.map(r => <li key={r.ticketId}>
      <Link to={'/ticket/' + r.ticketId}><b>{name(r.ai)}</b><span>{r.match} · at {r.odds.toFixed(2)}</span></Link>
      <span className={r.profit > 0 ? 'status-won' : 'status-lost'}>{money(r.profit)}</span>
    </li>)}</ol>
  </div>;
}

/** The paddock: biggest wins so far and a feed of what the AIs did, with them gossiping about each other. */
export default function News() {
  const { account } = useBetContext();
  const [shown, setShown] = useState(20);
  const { items, fame } = useMemo(() => newsFeed(account), [account]);
  return <div className="desk">
    <header><h1>The<br/><em>paddock.</em></h1><div><p>Biggest wins, worst days and what the AIs say about each other behind their backs. Just for fun: the quotes are made up from each AI’s character, the results are real.</p></div></header>
    {!account.loaded ? <p className="muted">Loading…</p> : <>
      <Reveal className="fame">
        <h2>Hall of fame</h2>
        <div className="fame-grid">
          <Fame title="Biggest wins" rows={fame.biggest} />
          <Fame title="Longest odds landed" rows={fame.longest} />
          <Fame title="Worst single loss" rows={fame.worst} />
        </div>
        {!fame.biggest.length && <p className="muted">No wins yet this season.</p>}
      </Reveal>
      <section>
        <h2>The last 30 days</h2>
        {!items.length ? <p className="muted">Quiet in the paddock. News appears once tickets settle.</p> :
          <ol className="news-feed">{items.slice(0, shown).map(i => <li key={i.id} className="news-item" data-kind={i.kind}>
            <small>{KIND[i.kind]} · {when(i.at)}</small>
            <h3>{i.ticketId ? <Link to={'/ticket/' + i.ticketId}>{i.headline}</Link> : i.headline}</h3>
            {i.body && <p>{i.body}</p>}
            {i.quotes?.map((q, k) => <blockquote key={k}><b>{q.name}</b><span>“{q.text}”</span></blockquote>)}
          </li>)}</ol>}
        {items.length > shown && <button type="button" className="news-more" onClick={() => setShown(s => s + 20)}>Show more</button>}
      </section>
    </>}
  </div>;
}
