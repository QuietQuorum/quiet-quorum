import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';

const Conclave = lazy(() => import('./Conclave'));

const words = text => String(text).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter(Boolean);

/** The phrase when the text is one phrase typed 5 or more times in a row ("roma bologna roma bologna ..."), else null. */
export function repeated(text) {
  const w = words(text);
  for (let n = 1; n * 5 <= w.length; n++) {
    if (w.length % n) continue;
    if (w.every((x, i) => x === w[i % n])) return w.slice(0, n).join(' ');
  }
  return null;
}

/**
 * Hidden way into the conclave: a quiet box at the bottom of a page. Type "conclave"
 * (or, on a keyboard, just type it anywhere on the page), or the same match 5 times.
 * matchId / choices: the match(es) of this page, used when "conclave" is typed.
 */
export default function ConclaveTrigger({ matchId, choices, ticket }) {
  const [open, setOpen] = useState(null);       // null = closed, else { query } or { matchId }
  const [note, setNote] = useState('');
  const [said, setSaid] = useState({ text: '', times: 0 });
  const typed = useRef('');
  const summon = () => setOpen(ticket ? { matchId: 'ticket' } : matchId || choices?.length ? { matchId: matchId || choices[0].id } : { query: '' });
  useEffect(() => {
    const onKey = e => {
      if (e.target.closest?.('input, textarea, select') || e.key.length !== 1) return;
      typed.current = (typed.current + e.key.toLowerCase()).slice(-8);
      if (typed.current === 'conclave') { typed.current = ''; summon(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  function onNote(value) {
    setNote(value);
    if (/conclave/i.test(value)) { setNote(''); summon(); return; }
    const phrase = repeated(value);
    if (phrase) { setNote(''); setSaid({ text: '', times: 0 }); setOpen({ query: phrase }); }
  }
  function submit(e) {
    e.preventDefault();
    const text = words(note).join(' ');
    if (!text) return;
    const times = said.text === text ? said.times + 1 : 1;
    setNote('');
    if (times >= 5) { setSaid({ text: '', times: 0 }); setOpen({ query: text }); } else setSaid({ text, times });
  }
  return <>
    <form className="quiet-note" onSubmit={submit}>
      <input type="text" aria-label="Note" placeholder="…" autoComplete="off" value={note} onChange={e => onNote(e.target.value)} />
      <span aria-hidden="true">{'·'.repeat(said.times)}</span>
    </form>
    {open && <Suspense fallback={null}><Conclave query={open.query} matchId={open.matchId} choices={choices} ticket={ticket} onClose={() => setOpen(null)} /></Suspense>}
  </>;
}
