import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { X } from 'lucide-react';
import Overlay from './Overlay';
import { useBetContext } from '../context/BetContext';
import { SPRING } from '../services/motion';

const pct = v => Math.round(v * 100) + '%';
const when = iso => new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Bucharest' });

/** The conclave sits on one match (hidden: opened from the Analytics page). */
export default function Conclave({ query, onClose }) {
  const { account, oddsFeed } = useBetContext();
  const [lib, setLib] = useState(null);
  const [text, setText] = useState(query || '');
  const [error, setError] = useState('');
  useEffect(() => { import('../services/conclave').then(setLib).catch(e => setError(e.message)); }, []);
  const match = useMemo(() => lib && text ? lib.findMatch(text, oddsFeed.matches || []) : null, [lib, text, oddsFeed.matches]);
  const sitting = useMemo(() => {
    if (!lib || !match) return null;
    try { return lib.conclave(match, { state: account, insight: oddsFeed.insights?.[match.id] }); } catch (e) { return { failed: e.message }; }
  }, [lib, match, account, oddsFeed.insights]);

  return <Overlay label="The conclave" onClose={onClose}>
    <div className="craft-root">
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} onClick={onClose} className="craft-scrim" />
      <motion.div data-grow initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} transition={SPRING} className="craft-panel conclave">
        <header>
          <div><h2>The conclave sits.</h2>
            <p>{sitting && !sitting.failed ? sitting.match.home_team + ' vs ' + sitting.match.away_team + ' · ' + (sitting.match.sport_title || '') + ' · ' + when(sitting.match.commence_time) : 'Name a match and every AI will speak.'}</p></div>
          <button type="button" aria-label="Close the conclave" className="craft-close" onClick={onClose}><X size={20} /></button>
        </header>
        <div className="craft-body">
          <label className="conclave-ask">Which match?
            <input type="text" value={text} autoFocus={!query} placeholder="e.g. Roma Bologna" onChange={e => setText(e.target.value)} /></label>
          {(error || sitting?.failed) && <p className="craft-empty">The conclave could not sit: {error || sitting.failed}</p>}
          {!lib && !error && <p className="muted">The AIs are taking their seats…</p>}
          {lib && text.trim().length > 2 && !match && <p className="craft-empty">No upcoming match by that name. The dashboard knows the games of the next three days or so.</p>}
          {sitting && !sitting.failed && <>
            <section className="conclave-chair">{sitting.chair.map((line, i) => <p key={i}><b>{i === 0 ? 'Chair' : ''}</b>{line}</p>)}</section>

            <section className="conclave-outcomes">{sitting.outcomes.map(o => <article key={o.side} data-side={o.side}>
              <div className="conclave-head"><h3>{o.label}</h3><strong>{o.price.toFixed(2)}</strong></div>
              <dl>
                <div><dt>Market</dt><dd>{pct(o.fair)}</dd></div>
                {o.elo !== null && <div><dt>Elo</dt><dd>{pct(o.elo)}</dd></div>}
                {o.poisson !== null && <div><dt>Poisson</dt><dd>{pct(o.poisson)}</dd></div>}
                <div><dt>Conclave</dt><dd><b>{pct(o.chance)}</b></dd></div>
              </dl>
              <ul>{o.opinions.filter(v => v.vote !== 0).sort((a, b) => b.vote - a.vote || b.weight - a.weight).map(v =>
                <li key={v.key} data-vote={v.vote > 0 ? 'for' : 'against'}><span>{v.vote > 0 ? 'For' : 'Against'}</span><b>{v.name}</b> {v.why}</li>)}
                {!o.opinions.some(v => v.vote !== 0) && <li className="muted">Nobody has a view on this one.</li>}</ul>
              <p className="conclave-verdict">Weighted {o.yes.toFixed(2)} for, {o.no.toFixed(2)} against. {o.verdict}</p>
            </article>)}</section>

            <section className="conclave-members">
              <h3>{sitting.nobody ? 'Why nobody picked it' : 'Who picked it, and why the others did not'}</h3>
              <ul>{sitting.members.map(m => <li key={m.key}>
                <b>{m.name}</b>{m.muted && <small> muted: {m.muted}</small>}
                <span>{m.picked.length ? 'Picked it: ' + m.picked.map(p => p.selections.join(' + ') + (p.status === 'pending' ? ' (open)' : ' (' + (p.status === 'void' ? 'refunded' : p.status) + ')')).join('; ') : m.why}</span>
              </li>)}</ul>
            </section>
          </>}
        </div>
        <footer><small>Reasons rebuilt from each AI’s main rules. The engine also has limits on money, open tickets and ticket size. Muted AIs explain themselves but do not vote.</small></footer>
      </motion.div>
    </div>
  </Overlay>;
}
