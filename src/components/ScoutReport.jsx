import React from 'react';
import { Reveal } from './Reveal';

const pct = v => Math.round(v * 100) + '%';
const points = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(Math.round(v * 1000) / 10) + ' pts';

/** What the scouts saw before kick-off: price moves, line-ups, rest, and their warnings (server/scouts.js). */
export default function ScoutReport({ match, scout }) {
  if (!scout || (!scout.move && !scout.lineup && !scout.rest)) return null;
  const names = { home: match.home_team, draw: 'Draw', away: match.away_team };
  return <Reveal>
    <h2>The scouts</h2>
    <p className="muted">They place no bets. They watch the price, the line-ups (about an hour before kick-off) and the rest days, and warn the council.</p>
    {scout.move && <div className="table-wrap"><table className="stats-table">
      <caption>Price since it opened</caption>
      <thead><tr><th scope="col">Outcome</th><th scope="col">Opened</th><th scope="col">Now</th><th scope="col">Market chance</th><th scope="col">Move</th></tr></thead>
      <tbody>{['home', 'draw', 'away'].map(side => { const d = scout.move[side]; return <tr key={side}>
        <th scope="row">{names[side]}</th><td>{d.open.toFixed(2)}</td><td>{d.price.toFixed(2)}</td><td>{pct(d.from)} → {pct(d.to)}</td><td>{points(d.change)}</td>
      </tr>; })}</tbody>
    </table></div>}
    <div className="stat-tiles">
      {['home', 'away'].map((side, i) => <div key={side}><small>{names[side]}</small>
        <strong>{scout.lineup ? (scout.lineup[side].missing.length ? scout.lineup[side].missing.length + ' missing' : 'Full strength') : 'XI not out'}</strong>
        <small>{scout.lineup ? (scout.lineup[side].regulars ? (scout.lineup[side].missing.join(', ') || 'every regular starts') : 'too few past line-ups to compare') : 'Line-ups come about an hour before kick-off'}
          {scout.rest?.[i] != null && ' · ' + Math.round(scout.rest[i]) + ' days of rest'}</small></div>)}
    </div>
    {scout.flags.length > 0 ? <ul className="scout-flags">{scout.flags.map((f, i) => <li key={i} data-severity={f.severity}>
      <span>{f.text}</span>{f.lab && <small>{f.lab}</small>}</li>)}</ul>
      : <p className="muted">No warnings.</p>}
  </Reveal>;
}
