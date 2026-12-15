import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { AIS } from '../services/aiCatalog';

const when = iso => new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Bucharest' });
const pct = v => Math.round(v * 100) + '%';
const name = key => AIS[key]?.name || key;

const OUTCOME = {
  best: p => 'Best bet #' + p.rank,
  struck: () => 'Struck by the chair',
  reserve: () => 'Carried, not in the best six',
  other: () => 'Carried, but ranked lower',
  failed: () => 'Did not carry',
};
const FILTERS = [['all', 'All'], ['carried', 'Carried'], ['failed', 'Did not carry'], ['cup', 'European cups']];

/** Everything the weekly meeting looked at: each pick with two or more voices for it, its numbers, every vote and what became of it. */
export default function LookedAt({ meeting }) {
  const [filter, setFilter] = useState('all');
  const list = meeting.looked;
  if (!list) return <section className="looked">
    <h2>Everything they looked at</h2>
    <p className="muted">The full list is kept from 15 December on. Older meetings only show the best bets and the picks the chair struck.</p>
  </section>;
  const shown = list.filter(p => filter === 'all' || (filter === 'carried' ? p.outcome !== 'failed' : filter === 'failed' ? p.outcome === 'failed' : p.cup));
  const count = f => list.filter(p => f === 'all' || (f === 'carried' ? p.outcome !== 'failed' : f === 'failed' ? p.outcome === 'failed' : p.cup)).length;
  return <section className="looked">
    <h2>Everything they looked at</h2>
    <p className="muted">Every pick with at least two AIs for it, best first. Tap one to see every vote and the reason behind it.
      {meeting.quiet ? ' Another ' + meeting.quiet + ' possible picks had fewer than two AIs for them and were not discussed.' : ''}</p>
    <div className="looked-filters" role="group" aria-label="Show">
      {FILTERS.map(([k, label]) => <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)}>{label} <span>{count(k)}</span></button>)}
    </div>
    {!shown.length ? <p className="muted">Nothing here.</p> : <ol className="looked-list">{shown.map(p => <li key={p.matchId + p.side}>
      <details>
        <summary>
          <span className="looked-match"><b>{p.title}</b><small>{p.competition} · {when(p.kickoff)}</small></span>
          <span className="looked-pick">{p.selection} <b>{p.price.toFixed(2)}</b></span>
          <span className="looked-numbers">needs {pct(1 / p.price)} · council {pct(p.chance)} · market {pct(p.fair)}</span>
          <span className="looked-vote">{p.families} {p.families === 1 ? 'family' : 'families'} · {p.yes.toFixed(2)} for / {p.no.toFixed(2)} against</span>
          <span className={'looked-outcome looked-' + p.outcome}>{OUTCOME[p.outcome](p)}</span>
        </summary>
        <div className="looked-body">
          {p.why.length > 0 && <ul className="looked-why">{p.why.map((w, i) => <li key={i}>{w}</li>)}</ul>}
          <p className="muted">{p.books > 1 ? p.books + ' bookmakers in the feed, best price from ' + p.bookmaker + '.' : 'Only one bookmaker in the feed (' + p.bookmaker + '), so the price hunters cannot compare.'}
            {' '}Council chance = the voices with a view, by weight; an AI without its own number uses the market’s.</p>
          <table className="stats-table looked-votes">
            <thead><tr><th scope="col">AI</th><th scope="col">Vote</th><th scope="col">Weight</th><th scope="col">Its chance</th><th scope="col">Why</th></tr></thead>
            <tbody>{p.votes.map(v => <tr key={v.key}>
              <th scope="row">{name(v.key)}</th>
              <td className={v.vote > 0 ? 'looked-for' : 'looked-against'}>{v.vote > 0 ? 'For' : 'Against'}</td>
              <td>{v.weight.toFixed(2)}</td><td>{v.p !== undefined ? pct(v.p) : 'market'}</td><td>{v.why}</td>
            </tr>)}</tbody>
          </table>
          {p.silent.length > 0 && <p className="muted">No view: {p.silent.map(name).join(', ')}.</p>}
          <Link to={'/match/' + p.matchId}>Open the match</Link>
        </div>
      </details>
    </li>)}</ol>}
  </section>;
}
