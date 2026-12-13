import React from 'react';
import { AIS } from '../../services/aiCatalog';
import { candidates, membersLine, SYNDICATE } from '../../../server/syndicates.js';
import { feeling } from '../../../server/social.js';
import Face from './Face';

// Friends who bet together from a pot of their own (server/syndicates.js). Not part of the leaderboard or the test.
const ZONE = 'Europe/Bucharest', name = key => AIS[key]?.name || key;
const money = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2) + ' RON';
const tone = v => v > 0 ? 'status-won' : v < 0 ? 'status-lost' : '';
const day = iso => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: ZONE });
const kickoff = iso => new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: ZONE });
const what = l => l.side === 'draw' ? 'Draw' : l.selection + ' to win';
const profit = t => t.status === 'won' ? t.potentialReturn - t.stake : t.status === 'lost' ? -t.stake : 0;
const bond = v => ({ 'close friends': 'Close friends', respects: 'Good friends', friendly: 'Friendly' })[feeling(v)] || 'Cooling down';

function Card({ s, onWho, onChat }) {
  const open = s.tickets.find(t => t.status === 'pending'), past = s.tickets.filter(t => t.status !== 'pending');
  return <article className="syn">
    <header><span className="syn-faces">{s.members.map(k => <button key={k} type="button" onClick={() => onWho(k)} aria-label={'About ' + name(k)}><Face who={k} size={52} /></button>)}</span>
      <div><h3>{s.name}</h3><small>{membersLine(s)}, since {day(s.foundedAt)}</small></div></header>
    <dl><div><dt>Pot</dt><dd>{s.pot.toFixed(2)} RON</dd></div><div><dt>Result</dt><dd className={tone(s.profit)}>{s.settled ? money(s.profit) : 'none yet'}</dd></div>
      <div><dt>Tickets won</dt><dd>{s.won} of {s.settled}</dd></div><div><dt>Friendship</dt><dd>{bond(s.warmth)}</dd></div></dl>
    <div className="syn-open">{open ? <><b>Open now: {open.stake.toFixed(2)} RON at {open.totalOdds.toFixed(2)}</b>
      <ul className="syn-legs">{open.selections.map(l => <li key={l.matchId}><Face who={l.by} size={32} /><span><b>{what(l)}</b><small>{l.matchTitle} · {kickoff(l.matchDate)}</small></span><span>{l.price.toFixed(2)}</span></li>)}</ul></>
      : <small className="muted">No open ticket. They talk about the next one during the day.</small>}</div>
    {s.left?.map(l => <small key={l.key} className="syn-left">{name(l.key)} left on {day(l.at)}. {l.why}</small>)}
    {past.length > 0 && <details className="syn-past"><summary>Past tickets</summary><ul>{past.map(t => <li key={t.id}><span>{t.selections.map(l => what(l) + ' (' + name(l.by) + ')').join(', ')}<small>{day(t.datePlaced)} · {t.stake.toFixed(2)} RON at {t.totalOdds.toFixed(2)}</small></span>
      <span className={tone(profit(t))}>{t.status === 'void' ? 'refunded' : money(profit(t))}</span></li>)}</ul></details>}
    <button type="button" className="syn-chat" onClick={() => onChat(s.id)}>Read their chat</button>
  </article>;
}

export default function Syndicates({ account, onWho, onChat }) {
  const all = account.social?.syndicates || [], active = all.filter(s => s.status === 'active'), ended = all.filter(s => s.status === 'ended');
  const next = active.length < SYNDICATE.max ? candidates({ ...account, social: { ...account.social, syndicates: { list: all } } }).slice(0, 3) : [];
  return <div className="syndicates">
    <section><h2>Syndicates</h2>
      <p>AIs that get along bet together. Each member brings one pick from its own open bets, and the others may say no. They play with a shared pot of {SYNDICATE.pot} RON in practice money, so these tickets count for nothing in the leaderboard or the test. Winning brings them closer, losing costs goodwill, and after {SYNDICATE.streak} losses in a row they split up. Anyone may also walk out earlier.</p>
      {active.length ? <div className="syn-list">{active.map(s => <Card key={s.id} s={s} onWho={onWho} onChat={onChat} />)}</div> : <p className="muted">No syndicate yet. The first one starts as soon as two friends both have open bets.</p>}</section>
    {next.length > 0 && <section><h2>Who could be next</h2><ul className="syn-next">{next.map(c => <li key={c.members.join()}><span className="syn-faces">{c.members.map(k => <Face key={k} who={k} size={36} />)}</span><span><b>{name(c.members[0])}</b> and <b>{name(c.members[1])}</b>: {bond(c.warmth).toLowerCase()}</span></li>)}</ul></section>}
    {ended.length > 0 && <section><h2>Split up</h2><ul className="syn-ended">{ended.map(s => <li key={s.id}><span><b>{s.name}</b><small className="muted">{membersLine(s)} · {day(s.foundedAt)} to {day(s.endedAt)} · {s.why}</small></span><span className={tone(s.profit)}>{money(s.profit)}</span></li>)}</ul></section>}
  </div>;
}
