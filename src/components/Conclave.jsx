import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { X } from 'lucide-react';
import Overlay from './Overlay';
import { useBetContext } from '../context/BetContext';
import { SPRING } from '../services/motion';
import { AIS, COUNCIL_KEYS } from '../services/aiCatalog';
import { legOutcome } from '../services/betAnalysis';
import YourPrice from './YourPrice';

const SEATS = COUNCIL_KEYS;

const EASE = [0.76, 0, 0.24, 1];

/** The opening: the room goes dark, one seat lights up per AI, then the doors part. Tap or any key skips it. */
function Opening({ title, phase, onDone }) {
  const from = v => phase === 'doors' ? false : v;   // the doors show the finished ring, not a replay
  const ring = <div className="conclave-ring" aria-hidden="true">
    <motion.svg viewBox="0 0 200 200" initial={from()} animate={{ rotate: 0 }} transition={{ duration: 1.4, ease: EASE }}>
      <motion.circle cx="100" cy="100" r="88" fill="none" stroke="#e7e5e0" strokeOpacity=".22" strokeWidth=".6"
        initial={from()} animate={{ pathLength: 1 }} transition={{ duration: 1.1, ease: EASE }} />
    </motion.svg>
    {SEATS.map((key, i) => {
      const a = (i / SEATS.length) * Math.PI * 2 - Math.PI / 2;
      return <motion.i key={key} style={{ left: 50 + 44 * Math.cos(a) + '%', top: 50 + 44 * Math.sin(a) + '%' }}
        initial={from()} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.15 + i * 0.055, duration: 0.3, ease: 'easeOut' }} />;
    })}
    <div className="conclave-ring-text">
      <motion.small initial={from()} animate={{ opacity: 1 }} transition={{ delay: 0.3, duration: 0.4 }}>The conclave</motion.small>
      <motion.b initial={from()} animate={{ opacity: 1, letterSpacing: '-0.02em', filter: 'blur(0px)' }}
        transition={{ delay: 0.45, duration: 0.8, ease: EASE }}>{title || 'is called.'}</motion.b>
    </div>
  </div>;
  if (phase === 'ring') return <motion.div className="conclave-opening" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.25 }} onClick={onDone}>{ring}</motion.div>;
  // The doors: two halves of the dark room slide apart.
  return <div className="conclave-opening is-doors" aria-hidden="true">
    {['left', 'right'].map(side => <motion.div key={side} className={'conclave-door ' + side} initial={{ x: 0 }} animate={{ x: side === 'left' ? '-101%' : '101%' }}
      transition={{ duration: 0.6, ease: EASE }} onAnimationComplete={side === 'left' ? onDone : undefined}>
      <div className="conclave-door-inner">{ring}</div>
    </motion.div>)}
    <motion.span className="conclave-seam" initial={{ scaleY: 0, opacity: 1 }} animate={{ scaleY: 1, opacity: 0 }} transition={{ duration: 0.5, ease: 'easeOut' }} />
  </div>;
}

const pct = v => (v < 0.1 ? (v * 100).toFixed(1) : Math.round(v * 100)) + '%';
const when = iso => new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Bucharest' });

/** The conclave sits on one match (hidden: opened from the Analytics page). */
export default function Conclave({ query, matchId, choices, ticket, onClose }) {
  const { account, oddsFeed } = useBetContext();
  const [lib, setLib] = useState(null);
  const [text, setText] = useState(query || '');
  const [pickId, setPickId] = useState(query ? null : matchId || null);   // a match chosen by id (match page, ticket) instead of by name
  const [error, setError] = useState('');
  const still = useReducedMotion();
  const [phase, setPhase] = useState(still ? 'done' : 'ring');   // ring -> doors -> done
  useEffect(() => {
    if (phase !== 'ring') return;
    const skip = () => setPhase('doors');
    const timer = setTimeout(skip, 1500);
    window.addEventListener('keydown', skip, { once: true });
    return () => { clearTimeout(timer); window.removeEventListener('keydown', skip); };
  }, [phase]);
  useEffect(() => { import('../services/conclave').then(setLib).catch(e => setError(e.message)); }, []);
  const whole = pickId === 'ticket' && ticket;
  const match = useMemo(() => whole ? null : pickId ? (oddsFeed.matches || []).find(m => String(m.id) === String(pickId)) || null
    : lib && text ? lib.findMatch(text, oddsFeed.matches || []) : null, [lib, text, pickId, whole, oddsFeed.matches]);
  const board = useMemo(() => {
    if (!lib || !whole) return null;
    try { return lib.ticketSitting(ticket, { state: account, insights: oddsFeed.insights || {}, matches: oddsFeed.matches || [], legOutcome }); } catch (e) { return { failed: e.message }; }
  }, [lib, whole, ticket, account, oddsFeed.matches, oddsFeed.insights]);
  const ticketTitle = ticket ? (ticket.source === 'manual' ? 'Your ticket' : (AIS[ticket.strategy]?.name || ticket.strategy) + '’s ticket') : '';
  const sitting = useMemo(() => {
    if (!lib || !match) return null;
    try { return lib.conclave(match, { state: account, insight: oddsFeed.insights?.[match.id] }); } catch (e) { return { failed: e.message }; }
  }, [lib, match, account, oddsFeed.insights]);

  return <Overlay label="The conclave" onClose={onClose}>
    <div className="craft-root">
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} onClick={onClose} className="craft-scrim" />
      <motion.div initial={{ opacity: 0, scale: 0.94, y: 12 }} animate={phase === 'ring' ? { opacity: 0, scale: 0.94, y: 12 } : { opacity: 1, scale: 1, y: 0 }}
        transition={{ ...SPRING, delay: phase === 'doors' ? 0.15 : 0 }} className="craft-panel conclave">
        <header>
          <div><h2>The conclave sits.</h2>
            <p>{whole ? ticketTitle + ' · ' + new Set(ticket.selections.map(l => l.matchId)).size + ' matches at ' + Number(ticket.totalOdds).toFixed(2) : sitting && !sitting.failed ? sitting.match.home_team + ' vs ' + sitting.match.away_team + ' · ' + (sitting.match.sport_title || '') + ' · ' + when(sitting.match.commence_time) : 'Name a match and every AI will speak.'}</p></div>
          <button type="button" aria-label="Close the conclave" className="craft-close" onClick={onClose}><X size={20} /></button>
        </header>
        <div className="craft-body">
          {!whole && <label className="conclave-ask">Which match?
            <input type="text" value={text} autoFocus={!query && !pickId} placeholder={pickId && match ? match.home_team + ' ' + match.away_team : 'e.g. Roma Bologna'} onChange={e => { setText(e.target.value); setPickId(null); }} /></label>}
          {(ticket || choices?.length > 1) && <div className="conclave-choices" role="group" aria-label="Matches on this ticket">{[...(ticket ? [{ id: 'ticket', title: 'Whole ticket' }] : []), ...(choices || [])].map(c =>
            <button type="button" key={c.id} aria-pressed={String(pickId) === c.id} onClick={() => { setPickId(c.id); setText(''); }}>{c.title}</button>)}</div>}
          {(error || sitting?.failed || board?.failed) && <p className="craft-empty">The conclave could not sit: {error || sitting?.failed || board.failed}</p>}
          {board && !board.failed && <>
            <section className="conclave-chair">{board.chair.map((line, i) => <p key={i}><b>{i === 0 ? 'Chair' : ''}</b>{line}</p>)}</section>
            {board.ruling && <section className="conclave-ruling" data-grade={board.ruling.grade}><small>The chair’s verdict · {board.ruling.grade} bet</small><h3>{board.ruling.headline}</h3><p>{board.ruling.detail}</p></section>}
            <section className="conclave-ticket"><ol>{board.units.map((u, i) => <li key={i} data-outcome={u.outcome || (u.started ? 'started' : 'open')}>
              <div className="conclave-head"><h3>{u.title}</h3><strong>{u.price.toFixed(2)}</strong></div>
              <p className="conclave-leg"><b>{u.pick}</b>{u.builderId ? ' · Bet Builder' : ''} · {u.source === 'conclave' ? 'conclave ' : u.source === 'market' ? 'market ' : 'price says '}{pct(u.chance)}
                {' · '}{u.outcome === 'won' ? 'won' + (u.result ? ' ' + u.result : '') : u.outcome === 'lost' ? 'lost' + (u.result ? ' ' + u.result : '') : u.outcome === 'cancelled' ? 'cancelled, counts at 1.00' : u.started ? 'started or played' : 'to come, ' + when(u.kickoff)}</p>
              {(u.backers.length > 0 || u.doubters.length > 0) && <div className="conclave-votes">
                <div><h4>For · {u.backers.length}</h4><ul>{u.backers.map(v => <li key={v.key} data-vote="for"><b>{v.name}</b> {v.why}</li>)}{!u.backers.length && <li className="muted">Nobody.</li>}</ul></div>
                <div><h4>Against · {u.doubters.length}</h4><ul>{u.doubters.map(v => <li key={v.key} data-vote="against"><b>{v.name}</b> {v.why}</li>)}{!u.doubters.length && <li className="muted">Nobody.</li>}</ul></div>
              </div>}
              {u.source === 'conclave' && <p className="conclave-verdict">Weighted {u.yes.toFixed(2)} for, {u.no.toFixed(2)} against. {u.verdict} {u.value >= 0 ? 'Price: fair or better.' : 'Price: ' + (1 + u.value).toFixed(2) + ' back per 1 RON.'}</p>}
              {u.source !== 'conclave' && !u.started && <p className="muted conclave-note">No votes here: the AIs only vote on match winners, and only once a match is in the feed (about 3 days ahead). The market speaks for this pick.</p>}
            </li>)}</ol></section>
            <section className="conclave-sum"><dl>
              <div><dt>Ticket odds</dt><dd>{board.odds.toFixed(2)}</dd></div>
              <div><dt>All win</dt><dd><b>{pct(board.before)}</b></dd></div>
              <div><dt>Price needs</dt><dd>{pct(1 / board.odds)}</dd></div>
              <div><dt>Back per 1 RON</dt><dd>{(1 + board.value).toFixed(2)}</dd></div>
            </dl></section>
          </>}
          {!lib && !error && <p className="muted">The AIs are taking their seats…</p>}
          {lib && text.trim().length > 2 && !pickId && !match && <p className="craft-empty">No upcoming match by that name. The dashboard knows the games of the next three days or so.</p>}
          {pickId && !whole && !match && <p className="craft-empty">This match is no longer in the feed: it has started or been played. The conclave only sits on matches still to come.</p>}
          {sitting && !sitting.failed && <>
            <section className="conclave-chair">{sitting.chair.map((line, i) => <p key={i}><b>{i === 0 ? 'Chair' : ''}</b>{line}</p>)}</section>
            {sitting.ruling && <section className="conclave-ruling" data-grade={sitting.ruling.grade}><small>The chair’s verdict · {sitting.ruling.grade} bet</small><h3>{sitting.ruling.headline}</h3><p>{sitting.ruling.detail}</p></section>}

            {lib.priceCheck && <YourPrice outcomes={sitting.outcomes} check={lib.priceCheck} />}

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
      <AnimatePresence>{phase !== 'done' && <Opening key="opening" phase={phase} onDone={() => setPhase(phase === 'ring' ? 'doors' : 'done')}
        title={whole ? ticketTitle : sitting && !sitting.failed ? sitting.match.home_team + ' vs ' + sitting.match.away_team : query} />}</AnimatePresence>
    </div>
  </Overlay>;
}
