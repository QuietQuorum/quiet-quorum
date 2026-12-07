import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import StakeVotes from './StakeVotes';

const when = iso => new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Bucharest' });
const pct = v => Math.round(v * 100) + '%';
const money = v => v.toFixed(2) + ' RON';
const signed = v => (v > 0 ? '+' : '') + money(v);
const VERDICT = { back: 'Back it', wait: 'Wait for the line-ups', skip: 'Skip' };
const FINAL = { back: 'Bet placed', skip: 'Dropped', missed: 'Missed' };

function wallet(daily) {
  const deposit = daily.deposit / 100;
  let profit = 0, open = 0;
  for (const t of daily.tickets) {
    if (t.status === 'won') profit += t.potentialReturn - t.stake;
    else if (t.status === 'lost') profit -= t.stake;
    else if (t.status === 'pending') open += t.stake;
  }
  return { deposit, profit, balance: deposit + profit, open };
}

/**
 * Every shortlisted pick is followed to the final score, bet or not. One unit on each
 * at the price of the decision: does the chair's "back" beat what it dropped?
 */
export function dailyRecord(meetings) {
  const groups = [
    ['bet', 'Bet (passed the final check)', p => p.final?.decision === 'back'],
    ['dropped', 'Dropped at the final check', p => p.final?.decision === 'skip'],
    ['skipped', 'The chair said skip in the morning', p => p.verdict === 'skip'],
  ];
  return groups.map(([key, label, test]) => {
    const picks = meetings.flatMap(m => m.picks).filter(p => test(p) && p.result && !p.result.void);
    const won = picks.filter(p => p.result.won);
    const price = p => p.final?.price || p.price;
    const profit = picks.reduce((s, p) => s + (p.result.won ? price(p) - 1 : -1), 0);
    const expected = picks.reduce((s, p) => s + (p.final?.chance || p.fair), 0);
    return { key, label, n: picks.length, won: won.length, profit, expected };
  });
}

function lineupText(lineup, title) {
  const teams = title.split(' vs ');
  const out = ['home', 'away'].map((s, i) => lineup[s].missing.length ? teams[i] + ' without ' + lineup[s].missing.join(', ') : null).filter(Boolean);
  return out.length ? out.join('; ') + '.' : 'every regular starts.';
}

function Pick({ p, tickets }) {
  const [open, setOpen] = useState(false);
  const f = p.final;
  return <li className="daily-pick">
    <button type="button" className="daily-pick-head" aria-expanded={open} onClick={() => setOpen(!open)}>
      <span><b>{p.selection}</b> to win · {p.price.toFixed(2)}<small>{p.title} · {p.competition} · {when(p.kickoff)}</small></span>
      <span className={'daily-verdict v-' + (f ? f.decision : p.verdict)}>{f ? FINAL[f.decision] : VERDICT[p.verdict]}</span>
      {p.result && <span className={p.result.void ? 'muted' : p.result.won ? 'status-won' : 'status-lost'}>{p.result.void ? 'called off' : p.result.score}</span>}
    </button>
    {open && <div className="daily-pick-body">
      <p className="muted">Weighted vote {p.yes} for, {p.no} against · market {pct(p.fair)}, council {pct(p.chance)} · the price needs {pct(1 / p.price)}</p>
      <ol className="council-transcript">{p.debate.map((l, i) => <li key={i} className={l.who === 'Chair' ? 'chair' : l.who === 'Scout' ? 'scout' : ''}><b>{l.who}</b><span>{l.text}</span></li>)}
        <li className="chair"><b>Chair{p.by === 'groq' ? '' : ' (rules)'}</b><span>{VERDICT[p.verdict]}. {p.reason}{p.watch && p.verdict !== 'skip' ? ' Watch: ' + p.watch : ''}</span></li>
        {f && <li className="chair"><b>Final check</b><span>{when(f.at)} · {FINAL[f.decision]}. {f.reason}
          {f.price && ' Price ' + f.price.toFixed(2) + ', council ' + pct(f.chance) + (f.shift ? ' (market moved ' + (f.shift > 0 ? '+' : '−') + Math.abs(Math.round(f.shift * 1000) / 10) + ' pts)' : '') + '.'}
          {f.lineup && ' Line-ups: ' + lineupText(f.lineup, p.title)}
        </span></li>}
      </ol>
      {(p.ticketIds || []).map(id => tickets.get(id)).filter(Boolean).map(t => <div key={t.id} className="muted">Single: {money(t.stake)} at {t.totalOdds.toFixed(2)} · <span className={'status-' + t.status}>{t.status === 'pending' ? 'open' : t.status}</span><StakeVotes votes={t.stakeVotes} stake={t.stake} /></div>)}
      <p><Link to={'/match/' + p.matchId}>Match page</Link></p>
    </div>}
  </li>;
}

/** The daily sitting on the council page. */
export default function DailyCouncil({ daily }) {
  const [index, setIndex] = useState(0);
  if (!daily) return <p className="muted">The daily council starts on the next engine pass after 09:00 (Romanian time).</p>;
  const meetings = daily.meetings || [], meeting = meetings[index];
  const w = wallet(daily);
  const tickets = new Map(daily.tickets.map(t => [t.id, t]));
  const record = dailyRecord(meetings);
  const combos = meeting ? ['main', 'bomb'].map(k => tickets.get(meeting.tickets?.[k])).filter(Boolean) : [];
  return <>
    <section className="council-wallet" aria-label="Daily council wallet">
      <div><span>Balance</span><b>{money(w.balance)}</b></div>
      <div><span>Profit</span><b className={w.profit > 0 ? 'status-won' : w.profit < 0 ? 'status-lost' : ''}>{signed(w.profit)}</b></div>
      <div><span>On open bets</span><b>{money(w.open)}</b></div>
      <div><span>The chair thinks with</span><b>{daily.chairReady ? 'Groq (free)' : 'Fixed rules'}</b></div>
    </section>
    {!daily.chairReady && <p className="muted">Add a free Groq key as the GROQ_API_KEY secret and the chair writes the debate and decides itself. Until then it follows fixed rules.</p>}
    {daily.ai?.lastError && <p className="muted">Last problem with the thinking chair: {daily.ai.lastError}</p>}
    {daily.chairReady && daily.ai?.calls > 0 && <p className="muted">The chair used {daily.ai.calls} of its 80 daily questions{daily.ai.tokens ? ' (' + daily.ai.tokens.toLocaleString() + ' tokens)' : ''} on {daily.ai.day}.</p>}
    {!meeting ? <p className="muted">No sitting yet. The council meets every morning on the first engine pass after 09:00 (Romanian time).</p> : <>
      {meetings.length > 1 && <div className="controls"><label>Day<select value={index} onChange={e => setIndex(Number(e.target.value))}>
        {meetings.map((m, i) => <option key={m.day} value={i}>{m.day}</option>)}</select></label></div>}
      <section>
        <h2>The sitting of {meeting.day}</h2>
        <p className="muted">{meeting.discussed} picks had at least two AIs behind them; {meeting.picks.length} made the shortlist. Each gets a final check 20 to 100 minutes before kick-off: line-ups and price again, then the bet. Held {when(meeting.heldAt)}.{meeting.chairNote ? ' ' + meeting.chairNote : ''}</p>
        {!meeting.picks.length ? <p className="muted">Nothing had enough support today.</p> : <ul className="daily-picks">{meeting.picks.map(p => <Pick key={p.id} p={p} tickets={tickets} />)}</ul>}
      </section>
      {combos.map(t => <section key={t.id} className="council-ticket">
        <h2>{t.tier === 'main' ? 'The day’s ticket' : 'The day’s long shot'}</h2>
        <p>{t.rationale}</p>
        <ul>{t.selections.map(s => <li key={s.matchId}><span>{s.matchTitle}</span><span>{s.selection} at {s.price.toFixed(2)}</span>{s.result && <span className="muted">{s.result}</span>}</li>)}</ul>
        <p><b>{money(t.stake)}</b> at {t.totalOdds.toFixed(2)} pays {money(t.potentialReturn)} · <span className={'status-' + t.status}>{t.status === 'pending' ? 'open' : t.status === 'void' ? 'refunded' : t.status}</span></p>
        <StakeVotes votes={t.stakeVotes} stake={t.stake} />
      </section>)}
      {meeting.notes?.length > 0 && <section>
        <h2>After the games</h2>
        <ol className="council-transcript">{[...meeting.notes].reverse().map((l, i) => <li key={i} className="chair"><b>{when(l.at)}</b><span>{l.text}</span></li>)}</ol>
      </section>}
    </>}
    <section>
      <h2>Does thinking help?</h2>
      <p className="muted">Every shortlisted pick is followed to the end, bet or not: 1 RON on each at the price of the decision. If the chair is any good, what it bet should do better than what it dropped.</p>
      <div className="table-wrap"><table className="stats-table">
        <thead><tr><th scope="col">Group</th><th scope="col">Picks</th><th scope="col">Won</th><th scope="col">Prices said</th><th scope="col">1 RON each</th></tr></thead>
        <tbody>{record.map(r => <tr key={r.key}><th scope="row">{r.label}</th><td>{r.n}</td><td>{r.n ? pct(r.won / r.n) : '–'}</td><td>{r.n ? pct(r.expected / r.n) : '–'}</td>
          <td className={r.profit > 0 ? 'status-won' : r.profit < 0 ? 'status-lost' : ''}>{r.n ? signed(r.profit) : '–'}</td></tr>)}</tbody>
      </table></div>
      <p className="muted">Small numbers mean little: give it a few weeks.</p>
    </section>
  </>;
}
