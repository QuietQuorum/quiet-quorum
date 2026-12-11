import React from 'react';
import { Link } from 'react-router-dom';
import { AIS } from '../services/aiCatalog';

const when = iso => new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Bucharest' });
const pct = v => Math.round(v * 100) + '%';
const money = v => v.toFixed(2) + ' RON';
const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2);
const who = key => key === 'chair' ? 'The Chair' : AIS[key]?.name || key;
const VERDICT = { sent: 'Sent to you', held: 'Held back', silent: 'No message' };

/** One unit on every message: did the ones the council sent beat the ones it held back? */
export function messageRecord(messages) {
  return ['sent', 'held'].map(v => {
    const done = messages.filter(m => m.verdict === v && m.result && m.result.status !== 'void');
    const won = done.filter(m => m.result.status === 'won');
    return { verdict: v, n: done.length, won: won.length, profit: won.reduce((s, m) => s + (m.result.odds || m.odds) - 1, 0) - (done.length - won.length) };
  });
}

function Message({ m, ticket }) {
  const status = m.result?.status;
  return <section className="council-ticket council-message">
    <h2>{m.day} · <span className={m.verdict === 'sent' ? '' : 'muted'}>{VERDICT[m.verdict]}</span></h2>
    {m.legs && <>
      <ul>{m.legs.map((l, i) => <li key={l.pickId}>
        <span><Link to={'/match/' + l.matchId}>{l.title}</Link> <small className="muted">{l.competition} · {when(l.kickoff)}</small></span>
        <span>{l.selection} to win at {l.price.toFixed(2)}</span>
        {m.scores?.[i] && <span className="muted">{m.scores[i]}</span>}
      </li>)}</ul>
      <p>Total odds <b>{m.odds.toFixed(2)}</b> · council chance about {pct(m.chance)} · weighted vote {m.yes} for, {m.no} against
        {status && <> · <span className={'status-' + status}>{status === 'won' ? (m.verdict === 'sent' ? 'won' : 'would have won') : status === 'lost' ? (m.verdict === 'sent' ? 'lost' : 'would have lost') : 'refunded'}</span></>}</p>
    </>}
    {m.rationmeal && <p className="muted"><b>RATIONMEAL:</b> {m.rationmeal.reason}{ticket && <> · <span className={'status-' + ticket.status}>{ticket.status === 'pending' ? 'open' : ticket.status}</span></>}</p>}
    <details className="fold" open={m.verdict === 'sent'}>
      <summary>The discussion</summary>
      <ol className="council-transcript">{m.debate.map((l, i) => <li key={i} className={l.who === 'chair' ? 'chair' : ''}><b>{who(l.who)}</b><span>{l.text}</span></li>)}</ol>
    </details>
  </section>;
}

export default function CouncilMessages({ daily, rationmeal }) {
  const messages = daily?.messages || [];
  const tickets = rationmeal?.tickets || [];
  const byMessage = new Map(tickets.map(t => [t.messageId, t]));
  const record = messageRecord(messages);
  const done = tickets.filter(t => ['won', 'lost'].includes(t.status));
  const profit = done.reduce((s, t) => s + (t.status === 'won' ? t.potentialReturn - t.stake : -t.stake), 0);
  return <div className="council-messages">
    <p className="muted">After each morning sitting the council debates whether to write to you: one bet of the kind it backs for a person, never more than 3 favourites at total odds 2.00 to 3.00.
      A sent message also goes to your phone. Held messages are followed too, so you can see whether holding back was right.</p>
    <div className="table-wrap"><table className="stats-table">
      <thead><tr><th scope="col">Messages</th><th scope="col">Settled</th><th scope="col">Won</th><th scope="col">1 unit on each</th></tr></thead>
      <tbody>{record.map(r => <tr key={r.verdict}><th scope="row">{VERDICT[r.verdict]}</th><td>{r.n}</td><td>{r.n ? r.won + ' (' + pct(r.won / r.n) + ')' : '–'}</td>
        <td className={r.profit > 0 ? 'status-won' : r.profit < 0 ? 'status-lost' : ''}>{r.n ? signed(r.profit) : '–'}</td></tr>)}</tbody>
    </table></div>
    {!messages.length ? <p className="muted">No message yet. The first one can come after the next morning sitting.</p>
      : messages.map(m => <Message key={m.id} m={m} ticket={byMessage.get(m.id)} />)}
    {rationmeal?.coaching?.length > 0 && <section>
      <h2>After a bad week</h2>
      <p className="muted">When RATIONMEAL’s week loses money, the council sits down with it on Monday and gives it advice for the next seven days. A good week brings no advice.</p>
      {rationmeal.coaching.map(c => <div key={c.at} className="coaching">
        <h3>Week of {c.week} · {c.settled} tickets, {c.lost} lost, <span className="status-lost">{signed(c.profit)} RON</span>{Date.parse(c.until) > Date.now() ? ' · in force until ' + when(c.until) : ''}</h3>
        <ol className="council-transcript">{c.advice.map((a, i) => <li key={i}><b>{who(a.teacher)}</b><span>{a.text} <small className="muted">{a.evidence}</small></span></li>)}</ol>
      </div>)}
    </section>}
    <section>
      <h2>RATIONMEAL’s lessons</h2>
      <p className="muted">RATIONMEAL bets the messages it agrees with, calmly: a fixed stake and no cash-out. The council redraws its lessons every week from your tickets and from its own.
        {rationmeal?.taughtAt ? ' Last lesson: ' + when(new Date(rationmeal.taughtAt).toISOString()) + '.' : ''}
        {done.length ? ' So far: ' + done.length + ' settled tickets, ' + signed(profit) + ' RON.' : ''}</p>
      {!rationmeal?.lessons?.length ? <p className="muted">No lessons yet: they are drawn at its first scan.</p>
        : <ol className="council-transcript">{rationmeal.lessons.map(l => <li key={l.key}><b>{who(l.teacher)}</b><span>{l.text} <small className="muted">{l.evidence}</small></span></li>)}</ol>}
    </section>
  </div>;
}
