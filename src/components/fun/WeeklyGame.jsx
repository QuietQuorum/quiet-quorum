import React, { useMemo, useState } from 'react';
import { AIS } from '../../services/aiCatalog';
import { post, STATIC } from '../../services/api';
import { score, weekTable } from '../../../server/game.js';

// You against the AIs: ten weekend matches every Thursday, no money. A right pick scores its fair odds.
const SIDES = ['home', 'draw', 'away'];
const name = key => key === 'you' ? 'You' : AIS[key]?.name || key;
const time = iso => new Date(iso).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Bucharest' });
const label = (m, side) => side === 'home' ? m.home : side === 'away' ? m.away : 'Draw';
const sentKey = week => 'abm-game-' + week;
function readSent(week) { try { return JSON.parse(localStorage.getItem(sentKey(week)) || '{}'); } catch { return {}; } }

function Slate({ week, refresh }) {
  const now = Date.now();
  const sent = readSent(week.id);
  const [draft, setDraft] = useState({});   // changes not sent yet
  const [busy, setBusy] = useState(false), [note, setNote] = useState(null);
  const open = m => Date.parse(m.kickoff) > now;
  const shown = m => draft[m.matchId] || week.you[m.matchId] || sent[m.matchId];
  const changed = week.slate.filter(m => open(m) && draft[m.matchId] && draft[m.matchId] !== (week.you[m.matchId] || sent[m.matchId]));
  async function send() {
    setBusy(true); setNote(null);
    const picks = Object.fromEntries(changed.map(m => [m.matchId, draft[m.matchId]]));
    try {
      const r = await post('/api/game', { week: week.id, picks });
      localStorage.setItem(sentKey(week.id), JSON.stringify({ ...readSent(week.id), ...picks }));
      setDraft({});
      setNote(r.queued ? 'Sent. Your picks count from now; they show as saved after the next engine pass (up to 15 minutes).' : 'Saved ' + r.saved + ' pick' + (r.saved === 1 ? '' : 's') + '.');
      refresh?.();
    } catch (e) { setNote(e.message); }
    setBusy(false);
  }
  return <>
    <ol className="game-slate">{week.slate.map(m => {
      const mine = shown(m), saved = week.you[m.matchId], pending = !saved && sent[m.matchId];
      const revealed = Boolean(saved || pending) || !open(m);
      const votes = SIDES.map(s => Object.values(week.ai).filter(p => p[m.matchId] === s).length);
      return <li key={m.matchId} className={m.result ? 'played' : ''}>
        <div className="game-match"><small>{m.competition} · {time(m.kickoff)}{m.score ? ' · ' + m.score : ''}</small><b>{m.home}</b><b>{m.away}</b></div>
        <div className="game-picks" role="group" aria-label={'Your pick for ' + m.title}>{SIDES.map((s, i) => <button key={s} type="button" disabled={!open(m)} aria-pressed={mine === s}
          className={m.result ? (m.result === s ? 'right' : '') : ''} onClick={() => setDraft(d => ({ ...d, [m.matchId]: s }))}>
          <span>{s === 'home' ? '1' : s === 'draw' ? 'X' : '2'}</span><strong>{m.points[i].toFixed(2)}</strong><small>points</small></button>)}</div>
        <p className="game-ais">{revealed ? 'The AIs: ' + SIDES.map((s, i) => votes[i] + ' ' + (s === 'draw' ? 'draw' : label(m, s))).join(', ') : 'Pick first to see what the AIs picked.'}
          {pending && !saved && <em> · sent, waiting for the engine</em>}</p>
      </li>;
    })}</ol>
    {changed.length > 0 && <div className="game-send"><button type="button" disabled={busy} onClick={send}>{busy ? 'Sending…' : 'Send ' + changed.length + ' pick' + (changed.length === 1 ? '' : 's')}</button>
      {STATIC && <small>Picks travel encrypted to the engine, like a copied ticket.</small>}</div>}
    {note && <p className="muted" role="status">{note}</p>}
  </>;
}

function Table({ rows, title }) {
  return <div className="league-table"><table>
    <thead><tr><th>#</th><th>{title}</th><th>Points</th><th>Right</th></tr></thead>
    <tbody>{rows.map((r, i) => <tr key={r.key} className={r.key === 'you' ? 'game-you' : ''}><td>{i + 1}</td><th scope="row">{name(r.key)}</th><td>{r.points.toFixed(2)}</td><td>{r.right} of {r.played}</td></tr>)}</tbody>
  </table></div>;
}

export default function WeeklyGame({ game, refresh }) {
  const weeks = game?.weeks || [];
  const current = weeks[0];
  const table = useMemo(() => current ? weekTable(current) : [], [current]);
  const you = current ? score(current, current.you) : null;
  return <div className="game">
    <section><h2>You vs the AIs</h2>
      <p>Every Thursday ten weekend matches go up. Pick home, draw or away before kick-off; every AI picks too, in its own style. A right pick scores its fair odds (the price without the bookmaker’s margin), so a favourite is worth less than an outsider. On average every pick is worth the same: you only get ahead by knowing better than the market. No money involved.</p></section>
    {!current ? <p className="muted">The first slate opens on Thursday morning.</p> : <>
      <section><h3 className="lb-sub">Weekend of {new Date(Date.parse(current.id + 'T12:00:00Z') + 5 * 86400000).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}</h3>
        <Slate key={current.id} week={current} refresh={refresh} /></section>
      <section><h3 className="lb-sub">This week{you ? ' · you have ' + you.points.toFixed(2) + ' points' : ''}</h3><Table rows={table} title="Player" /></section>
    </>}
    {game?.season?.length > 0 && weeks.length > 1 && <section><h3 className="lb-sub">All weeks</h3>
      <Table rows={game.season} title="Player" />
      <p className="muted">{game.season.filter(r => r.won).map(r => name(r.key) + ' ' + r.won + ' week' + (r.won === 1 ? '' : 's') + ' won').join(' · ')}</p></section>}
  </div>;
}
