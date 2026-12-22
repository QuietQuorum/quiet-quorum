import React, { useMemo, useState } from 'react';
import { AIS } from '../../services/aiCatalog';
import { computeAwards, SEALED_FROM, sealedOrder } from '../../services/awards';
import { buildAwardsFilm } from '../../../film/awards.js';
import CeremonyPlayer from './CeremonyPlayer';

// Awards night: one envelope at a time. A rehearsal on the results so far until the test ends;
// then the frozen awards (league.awards), with speeches Groq may have written in character.
const name = key => AIS[key]?.name || key;
const names = keys => keys.map(name).join(' and ');

export default function Awards({ account }) {
  // Every awards night there has been: each league season (newest first), then the end of the test.
  const nights = [...(account.league?.seasonAwards || []), ...(account.league?.awards ? [account.league.awards] : [])];
  const [pick, setPick] = useState(0);
  const frozen = nights[Math.min(pick, nights.length - 1)] || null;
  const rehearsal = useMemo(() => frozen ? null : computeAwards({ tickets: account.tickets, relations: account.social?.relations || {},
    seasons: Object.fromEntries(Object.entries(account.ais || {}).map(([k, v]) => [k, v.season || 1])), keys: Object.keys(AIS).filter(k => account.ais?.[k]) }), [frozen, account]);
  const list = frozen?.list || rehearsal || [];
  const sealed = (frozen?.version || 0) >= SEALED_FROM;
  // The film only changes when the awards do, not on every data refresh (that would restart the ceremony).
  const sig = JSON.stringify([frozen?.at, list]);
  React.useEffect(() => { setAt(0); setOpen(false); setWatch(false); }, [frozen?.at]); // eslint-disable-line react-hooks/exhaustive-deps
  const [at, setAt] = useState(0), [open, setOpen] = useState(false), [all, setAll] = useState(false), [watch, setWatch] = useState(false);
  const film = useMemo(() => watch ? buildAwardsFilm({ at: frozen?.at || new Date().toISOString(), version: frozen?.version, list }, Object.fromEntries(Object.entries(AIS).map(([k, v]) => [k, v.name])), { rehearsal: !frozen, season: frozen?.season || null }) : null, [watch, sig]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!list.length) return <p className="muted">Not enough settled tickets for an awards night yet.</p>;
  const a = list[Math.min(at, list.length - 1)];
  const next = () => { setOpen(false); setAt(i => Math.min(i + 1, list.length - 1)); };
  return <div className="awards">
    <section><h2>{frozen?.season ? 'Awards night · season ' + frozen.season : frozen ? 'Awards night' : 'The rehearsal'}</h2>
      {nights.length > 1 && <div className="chat-rooms" role="group" aria-label="Ceremony">{nights.map((n, i) => <button key={n.at} type="button" aria-pressed={i === pick} onClick={() => setPick(i)}>{n.season ? 'Season ' + n.season : 'End of the test'}</button>)}</div>}
      <p>{frozen?.season ? 'The awards of league season ' + frozen.season + ', both divisions, frozen on ' + new Date(frozen.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) + '.' + (frozen.by === 'groq' ? ' Speeches written in character by the free Groq model.' : '')
        : frozen ? 'The end-of-test awards, frozen on ' + new Date(frozen.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) + ' on the 30-day test season.' + (frozen.by === 'groq' ? ' Speeches written in character by the free Groq model.' : '')
        : 'The real ceremony is on 19 December, when the test ends. Until then this is a rehearsal on the results so far: the envelopes can still change.'}
</p>
      {film ? <CeremonyPlayer film={film} onClose={() => setWatch(false)} />
        : <button type="button" className="ceremony-start" onClick={() => setWatch(true)}>Watch the ceremony · about {Math.round(list.length * 20 / 60 + 1)} min</button>}
      <div className="chat-rooms" role="group" aria-label="View">
        <button type="button" aria-pressed={!all} onClick={() => setAll(false)}>One envelope at a time</button>
        <button type="button" aria-pressed={all} onClick={() => setAll(true)}>Show every award</button></div></section>
    {all ? <div className="award-grid">{list.map(x => <Award key={x.id} a={x} open sealed={sealed} />)}</div> : <>
      <p className="muted">Award {at + 1} of {list.length}</p>
      <Award key={a.id} a={a} open={open} sealed={sealed} />
      <div className="award-nav">
        {!open ? <button type="button" onClick={() => setOpen(true)}>Open the envelope</button>
          : at < list.length - 1 ? <button type="button" onClick={next}>Next award</button> : <span className="muted">That was the last envelope. Thank you, and drive home safely.</span>}
        {at > 0 && <button type="button" className="quiet" onClick={() => { setOpen(false); setAt(0); }}>Start again</button>}
      </div>
    </>}
  </div>;
}

function Award({ a, open, sealed }) {
  const [win, ...rest] = a.nominees;
  // Sealed: until the envelope opens, shuffled names and no numbers. Opened: the ranking with the numbers.
  const shown = sealed && !open ? sealedOrder(a) : a.nominees;
  return <article className={'award' + (open ? ' award-open' : '')}>
    <header><small>{a.for}</small><h3>{a.title}</h3></header>
    <ol className="award-noms">{shown.map((n, i) => <li key={i} className={open && i === 0 ? 'winner' : ''}><b>{names(n.keys)}</b><span>{sealed && !open ? '' : n.value}</span></li>)}</ol>
    {open ? <div className="award-reveal">
      <p className="award-winner">And the award goes to <b>{names(win.keys)}</b></p>
      {a.speech && <blockquote><b>{name(a.speech.who)}:</b> {a.speech.text}</blockquote>}
      {a.heckle && <p className="award-heckle"><b>{name(a.heckle.who)}</b>, from the back: {a.heckle.text}</p>}
      {rest.length > 0 && <small className="muted">Also nominated: {rest.map(n => names(n.keys)).join(', ')}</small>}
    </div> : <div className="award-envelope" aria-label="Sealed envelope"><span>Sealed</span></div>}
  </article>;
}
