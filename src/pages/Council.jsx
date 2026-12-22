import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Fingerprint, Lock } from 'lucide-react';
import { STATIC, councilBox, currentCouncilKey, listCouncilFilms, loadCouncil, openCouncilFilm, openCouncilFromDashboard, openCouncilWithKey } from '../services/api';
import { COUNCIL_STORES, enrollPasskey, forgetPasskey, hasPasskey, passkeySkipped, passkeySupported, recallKey, rememberKey, skipPasskey, unlockWithPasskey } from '../services/vault';
import { AIS } from '../services/aiCatalog';
import DailyCouncil from '../components/DailyCouncil';
import PostMortem from '../components/PostMortem';
import CouncilMessages from '../components/CouncilMessages';
import StakeVotes from '../components/StakeVotes';
import LookedAt from '../components/LookedAt';

const when = iso => new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Bucharest' });
const pct = v => Math.round(v * 100) + '%';
const money = v => v.toFixed(2) + ' RON';

/** Profit of the council's hidden wallet from its settled tickets. */
function wallet(data) {
  const deposit = (data.council?.deposit || 20000) / 100;
  let profit = 0, open = 0;
  for (const t of data.tickets) {
    if (t.status === 'won') profit += t.potentialReturn - t.stake;
    else if (t.status === 'lost') profit -= t.stake;
    else if (t.status === 'pending') open += t.stake;
  }
  return { deposit, profit, balance: deposit + profit, open };
}

/**
 * The council's lock. The code once per device; after that the fingerprint (passkey, same as the dashboard's),
 * and within one tab not even that. The code itself is never stored: only the key, encrypted by the passkey.
 */
function Unlock({ onOpen }) {
  const [code, setCode] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [salt, setSalt] = useState(null), [saved, setSaved] = useState(false), [canPasskey, setCanPasskey] = useState(false), [offer, setOffer] = useState(null);
  React.useEffect(() => {
    let active = true;
    councilBox().then(async box => {
      if (!active) return;
      setSalt(box.salt); setSaved(hasPasskey(box.salt, COUNCIL_STORES.passkey));
      passkeySupported().then(ok => active && setCanPasskey(ok));
      const key = await recallKey(box.salt, COUNCIL_STORES.session);     // opened earlier in this tab
      if (key && active) { try { onOpen(await openCouncilWithKey(key)); } catch { /* the code changed */ } }
    }, () => {});
    return () => { active = false; };
  }, [onOpen]);
  const opened = async data => {
    const key = currentCouncilKey();
    if (key && salt) await rememberKey(key, salt, COUNCIL_STORES.session);
    if (canPasskey && salt && !hasPasskey(salt, COUNCIL_STORES.passkey) && !passkeySkipped(COUNCIL_STORES.skip)) setOffer(data);
    else onOpen(data);
  };
  const submit = async e => {
    e.preventDefault(); setBusy(true); setError('');
    try { await opened(await loadCouncil(code)); } catch (err) { setError(err.message); } finally { setBusy(false); setCode(''); }
  };
  const fingerprint = async () => {
    setBusy(true); setError('');
    try { const key = await unlockWithPasskey(salt, COUNCIL_STORES.passkey); await opened(await openCouncilWithKey(key)); }
    catch (err) {
      if (err?.name === 'NotAllowedError') setError('Fingerprint cancelled. Try again, or use the code.');
      else if (/Wrong code/.test(err?.message)) { forgetPasskey(COUNCIL_STORES.passkey); setSaved(false); setError('The council code has changed. Type the new one once.'); }
      else setError(err.message);
    } finally { setBusy(false); }
  };
  const enroll = async () => {
    setBusy(true); setError('');
    try { await enrollPasskey(currentCouncilKey(), salt, COUNCIL_STORES.passkey); }
    catch (err) { if (err?.name !== 'NotAllowedError') skipPasskey(COUNCIL_STORES.skip); }
    finally { setBusy(false); onOpen(offer); }
  };
  if (offer) return <div className="council-lock">
    <Fingerprint size={22} strokeWidth={1.75} aria-hidden="true" />
    <p>Open the council with your fingerprint next time, instead of the code?</p>
    <button type="button" onClick={enroll} disabled={busy}>{busy ? 'Waiting for the fingerprint…' : 'Use my fingerprint'}</button>
    <button type="button" className="council-lock-secondary" onClick={() => { skipPasskey(COUNCIL_STORES.skip); onOpen(offer); }}>Not now</button>
  </div>;
  return <form className="council-lock" onSubmit={submit}>
    {saved && <button type="button" className="council-lock-fingerprint" onClick={fingerprint} disabled={busy}><Fingerprint size={18} strokeWidth={1.75} aria-hidden="true" /> Open with fingerprint</button>}
    <Lock size={20} strokeWidth={1.75} aria-hidden="true" />
    <label>Council code<input type="password" autoComplete="off" value={code} onChange={e => setCode(e.target.value)} required minLength={12} /></label>
    <button type="submit" disabled={busy}>{busy ? 'Decrypting…' : 'Open'}</button>
    {error && <p role="alert" className="status-lost">{error}</p>}
  </form>;
}

/** The week's film, made and encrypted by GitHub Actions (film/make.mjs). Online only. */
function Film({ week, title = 'The film of the week' }) {
  const [films, setFilms] = useState([]), [url, setUrl] = useState(''), [state, setState] = useState('');
  React.useEffect(() => { listCouncilFilms().then(setFilms, () => setFilms([])); }, []);
  React.useEffect(() => () => url && URL.revokeObjectURL(url), [url]);
  const film = films.find(f => f.week === week);
  if (!film) return null;
  const play = async () => {
    setState('loading');
    try { setUrl(await openCouncilFilm(film)); setState(''); } catch (e) { setState(e.message); }
  };
  return <section className="council-film">
    <h2>{title}</h2>
    <p className="muted">{week === 'awards' ? 'The end-of-test ceremony, every envelope opened by the Chair.' : week.startsWith('season-') ? 'The end-of-season ceremony, both divisions, every envelope opened by the Chair.' : film.cut === 'first' ? 'First cut, made right after the meeting. The final cut, with the results, replaces it once every bet has settled.' : 'Final cut, with the results.'}</p>
    {url ? <video src={url} controls autoPlay playsInline />
      : <button type="button" onClick={play} disabled={state === 'loading'}>{state === 'loading' ? 'Decrypting…' : 'Play the film · ' + Math.round(film.seconds / 60 * 10) / 10 + ' min'}</button>}
    {state && state !== 'loading' && <p role="alert" className="status-lost">{state}</p>}
  </section>;
}

export default function Council() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  // Online the dashboard's unlock opens the council too; the code form shows only when the data has no council key yet.
  React.useEffect(() => {
    (STATIC ? openCouncilFromDashboard() : loadCouncil()).then(d => d && setData(d), e => setError(e.message)).finally(() => setLoading(false));
  }, []);

  const [params] = useSearchParams();   // a tapped notification says which tab it is about
  const meetings = data?.council?.meetings || [];
  const [index, setIndex] = useState(0);
  const [tab, setTab] = useState(() => ['daily', 'messages', 'post', 'week'].includes(params.get('tab')) ? params.get('tab') : 'daily');
  const meeting = meetings[index];
  const w = data && wallet(data);
  const byId = new Map((data?.tickets || []).map(t => [t.id, t]));

  return <div className="desk council">
    <header><h1>The AI<br/><em>council.</em></h1><div><p>Every morning the AIs vote, the scouts report and the chair weighs it all; just before kick-off the line-ups and the price are checked again, and only then does the council bet. Once a week they also hold the big meeting. Families count equally, so five versions of one idea cannot outvote the rest.</p></div></header>
    {!data ? (loading ? <p className="muted">Loading…</p> : error ? <p className="status-lost">{error}</p> : <Unlock onOpen={setData} />) : <>
      <div className="council-tabs" role="tablist">{[['daily', 'Daily sitting'], ['messages', 'Messages'], ['post', 'Post-mortem'], ['week', 'Weekly meeting']].map(([k, label]) =>
        <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}>{label}</button>)}</div>
      {tab === 'daily' && <DailyCouncil daily={data.daily} />}
      {tab === 'messages' && <CouncilMessages daily={data.daily} rationmeal={data.rationmeal} />}
      {tab === 'post' && <PostMortem scouts={data.scouts} />}
      {tab === 'week' && <>
        {(data.seasonAwards || []).map(a => <Film key={a.id} week={a.id} title={'Awards night · season ' + a.season} />)}
        <Film week="awards" title="Awards night" />
      <section className="council-wallet" aria-label="Council wallet">
        <div><span>Balance</span><b>{money(w.balance)}</b></div>
        <div><span>Profit</span><b className={w.profit > 0 ? 'status-won' : w.profit < 0 ? 'status-lost' : ''}>{(w.profit > 0 ? '+' : '') + money(w.profit)}</b></div>
        <div><span>On open tickets</span><b>{money(w.open)}</b></div>
        <div><span>Meetings</span><b>{meetings.length}</b></div>
      </section>
      {!meeting ? <p className="muted">No meeting yet. The first one happens on the next engine pass with the models ready.</p> : <>
        {meetings.length > 1 && <div className="controls"><label>Week<select value={index} onChange={e => setIndex(Number(e.target.value))}>
          {meetings.map((m, i) => <option key={m.week} value={i}>Week of {m.week}</option>)}</select></label></div>}
        <Film key={meeting.week} week={meeting.week} />
        <section>
          <h2>Best bets · week of {meeting.week}</h2>
          <p className="muted">{meeting.discussedCount} picks were debated; the best that carried are below, and the full list further down. Held {when(meeting.heldAt)}.</p>
          {!meeting.picks.length ? <p className="muted">Nothing got enough support this week.</p> : <div className="table-wrap"><table className="stats-table">
            <thead><tr><th scope="col">#</th><th scope="col">Match</th><th scope="col">Pick</th><th scope="col">Price</th><th scope="col">Market chance</th><th scope="col">Council chance</th><th scope="col">Vote for / against</th></tr></thead>
            <tbody>{meeting.picks.map(p => <tr key={p.matchId}>
              <td>{p.rank}</td>
              <th scope="row"><Link to={'/match/' + p.matchId}>{p.title}</Link><small>{p.competition} · {when(p.kickoff)}</small></th>
              <td>{p.selection}</td><td>{p.price.toFixed(2)}</td><td>{pct(p.chance)}</td>
              <td>{p.councilChance ? pct(p.councilChance) : '–'}</td>
              <td>{p.yes !== undefined ? p.yes.toFixed(2) + ' / ' + p.no.toFixed(2) : p.opinions.filter(o => o.vote > 0).length + ' / ' + p.opinions.filter(o => o.vote < 0).length}</td>
            </tr>)}</tbody>
          </table></div>}
          {meeting.chairSummary && <p><b>The chair{meeting.chair === 'groq' ? ' (Groq)' : ''}:</b> {meeting.chairSummary}</p>}
          {meeting.struck?.length > 0 && <>
            <h3>Struck by the chair</h3>
            <p className="muted">These carried the vote, but the chair took them out before the best bets and the tickets.</p>
            <div className="table-wrap"><table className="stats-table">
              <thead><tr><th scope="col">Match</th><th scope="col">Pick</th><th scope="col">Price</th><th scope="col">Vote for / against</th><th scope="col">Why the chair struck it</th></tr></thead>
              <tbody>{meeting.struck.map(p => <tr key={p.matchId}>
                <th scope="row"><Link to={'/match/' + p.matchId}>{p.title}</Link><small>{p.competition} · {when(p.kickoff)}</small></th>
                <td>{p.selection}</td><td>{p.price.toFixed(2)}</td><td>{p.yes.toFixed(2)} / {p.no.toFixed(2)}</td><td className="struck-reason">{p.reason}</td>
              </tr>)}</tbody>
            </table></div>
          </>}
        </section>
        {meeting.tickets.map(id => byId.get(id)).filter(Boolean).map(t => <section key={t.id} className="council-ticket">
          <h2>{t.tier === 'bomb' ? 'The council’s long shot' : 'The council’s ticket'}</h2>
          <p>{t.rationale}</p>
          <ul>{t.selections.map(s => <li key={s.matchId}><span>{s.matchTitle}</span><span>{s.selection} at {s.price.toFixed(2)}</span>{s.result && <span className="muted">{s.result}</span>}</li>)}</ul>
          <p><b>{money(t.stake)}</b> at {t.totalOdds.toFixed(2)} pays {money(t.potentialReturn)} · <span className={'status-' + t.status}>{t.status === 'pending' ? 'open' : t.status === 'void' ? 'refunded' : t.status}</span></p>
          <StakeVotes votes={t.stakeVotes} stake={t.stake} />
        </section>)}
        <LookedAt meeting={meeting} />
        {meeting.updates?.length > 0 && <section>
          <h2>From the chair</h2>
          <ol className="council-transcript">{[...meeting.updates].reverse().map((l, i) => <li key={i} className="chair"><b>{when(l.at)}</b><span>{l.text}</span></li>)}</ol>
        </section>}
        <section>
          <h2>The discussion</h2>
          <ol className="council-transcript">{meeting.transcript.map((l, i) => <li key={i} className={l.who === 'Chair' ? 'chair' : ''}><b>{l.who}</b><span>{l.text}</span></li>)}</ol>
        </section>
        <section>
          <h2>Who gets a vote</h2>
          <p className="muted">Weight = what the long tests showed about the AI, times its live record. An AI that lost 25% of what it staked over 8+ tickets, or kept under 30% of its money, loses its vote.</p>
          <div className="table-wrap"><table className="stats-table">
            <thead><tr><th scope="col">AI</th><th scope="col">Vote</th><th scope="col">Settled tickets</th><th scope="col">Won</th><th scope="col">Return on stakes</th></tr></thead>
            <tbody>{[...meeting.members].sort((a, b) => b.weight - a.weight).map(m => <tr key={m.key}>
              <th scope="row">{AIS[m.key]?.name || m.name}{m.muted && <small>{m.muted}</small>}</th><td>{m.muted ? <span className="status-lost">Muted</span> : m.weight.toFixed(2)}</td><td>{m.settled}</td><td>{m.winRate === null || m.winRate === undefined ? '–' : pct(m.winRate)}</td>
              <td className={m.roi > 0 ? 'status-won' : m.roi < 0 ? 'status-lost' : ''}>{m.settled ? (m.roi > 0 ? '+' : '') + (m.roi * 100).toFixed(1) + '%' : '–'}</td>
            </tr>)}</tbody>
          </table></div>
        </section>
      </>}
      </>}
    </>}
  </div>;
}
