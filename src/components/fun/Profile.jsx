import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, MessageCircle } from 'lucide-react';
import { AIS, AI_GROUPS } from '../../services/aiCatalog';
import { ticketProfit } from '../../services/aiStats';
import { statusOf } from '../../services/chatView';
import { DESK, distinct, profile } from '../../services/newsroom';
import { feels, moodWord } from '../../../server/social.js';
import Face from './Face';

// One character: who it is, how it is doing, whom it likes, its best and worst nights, its bets and its press.
const name = key => AIS[key]?.name || key;
const ron = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2) + ' RON';
const tone = v => v > 0 ? 'status-won' : v < 0 ? 'status-lost' : '';
const day = at => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Europe/Bucharest' });

const Moment = ({ label, t }) => t && <Link className="pf-moment" to={'/ticket/' + t.id}><small>{label}</small><b className={tone(ticketProfit(t))}>{ron(ticketProfit(t))}</b>
  <span>{t.selections.length > 1 ? t.selections.length + ' picks' : t.selections[0].matchTitle} at {Number(t.totalOdds).toFixed(2)}</span></Link>;

// The Alchemist's notebook: the last ideas it tried at night, in words, with what the old seasons said.
const VERDICT = { few: 'Too few bets to judge', twin: 'Too much like an idea that already sat an exam', lost: 'Lost money', luck: 'Made money, but luck could explain it', ready: 'Good enough to sit an exam' };
const ORIGIN = { new: 'A brand new idea', twist: 'A twist on an earlier idea' };
const roiText = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v * 100).toFixed(1) + '%';
function Notebook({ lab, onWho, onExams }) {
  const c = lab.counts || {}, notebook = lab.notebook || [], all = Object.values(c).reduce((s, v) => s + v, 0), [more, setMore] = useState(false);
  const origin = how => { const k = how.startsWith('borrowed from ') && how.slice(14); return k ? <>Borrowed from <button type="button" className="pf-link" onClick={() => onWho(k)}>{name(k)}</button></> : ORIGIN[how] || how; };
  const shown = more ? notebook : notebook.slice(0, 12);
  return <section className="pf-wide"><h3>From its notebook</h3>
    {all > 0 ? <p className="muted">Since it started counting: {all.toLocaleString('en-GB')} ideas. {[['lost', 'lost money'], ['luck', 'made money that luck could explain'], ['few', 'had too few bets'], ['twin', 'were too much like an examined idea'], ['ready', 'were good enough for an exam']].filter(([k]) => c[k]).map(([k, t]) => c[k].toLocaleString('en-GB') + ' ' + t).join(', ')}. All of this is on ten old seasons (2012/13 to 2021/22), which prove nothing on their own.</p>
      : <p className="muted">It writes down every idea it tries at night. The first page is still empty.</p>}
    {shown.length > 0 && <ul className="pf-study pf-notebook">{shown.map((e, i) => <li key={e.at + i}><small>{day(e.at)} · {origin(e.how)}</small><b>{e.words}</b>
      <p><span>{VERDICT[e.verdict]}</span>{e.roi !== null && <span className={e.roi > 0 ? 'pl-up' : e.roi < 0 ? 'pl-down' : ''}> · {roiText(e.roi)}</span>} <span className="muted">· {e.n.toLocaleString('en-GB')} bets</span></p></li>)}</ul>}
    <p>{notebook.length > 12 && <button type="button" className="pf-link" onClick={() => setMore(m => !m)}>{more ? 'Show fewer' : 'Show all ' + notebook.length + ' recent ideas'}</button>} <button type="button" className="pf-link" onClick={onExams}>Its exams</button></p>
  </section>;
}

export default function Profile({ account, who, onBack, onWho, onChat, onStory, onExams }) {
  const p = useMemo(() => profile(account, who), [account, who]);
  const news = distinct(p.stories);
  const doing = !account.nursery?.born?.find(b => b.key === who)?.retired && statusOf(account, who), studies = (account.research?.findings || []).filter(f => f.key === who), ideas = (account.research?.ideas || []).filter(i => i.by === who);
  const rare = (account.rare?.alerts || []).filter(a => a.key === who), score = account.rare?.score;
  const ai = AIS[who], family = AI_GROUPS.find(g => g.ais.includes(who)), born = account.nursery?.born?.find(b => b.key === who);
  const People = ({ title, rows, none }) => <section><h3>{title}</h3>{rows.length ? <ul className="pf-people">{rows.map(r => <li key={r.key}><button type="button" onClick={() => onWho(r.key)}><Face who={r.key} size={40} /><span><b>{name(r.key)}</b><small>{name(who)} {feels(r.to)} it{r.from ? (feels(r.from) === feels(r.to) ? ', and it is mutual' : '; it ' + feels(r.from) + ' ' + name(who)) : ''}.</small></span></button></li>)}</ul> : <p className="muted">{none}</p>}</section>;
  return <article className="pf">
    <button type="button" className="nw-back" onClick={onBack}><ArrowLeft size={17} aria-hidden="true" />Back</button>
    <div className="pf-top"><Face who={who} size={148} mood={p.mood >= 1 ? 'happy' : p.mood <= -2 ? 'sheepish' : undefined} />
      <div><h2>{name(who)}</h2><p>{ai.method}</p><p className="muted">{family?.name}{born ? ' · generation ' + born.generation + ', child of ' + born.parents.map(x => name(x.key)).join(', ') : ''} · {moodWord(p.mood)} today</p>
        {doing && <p className="pf-doing" data-busy={doing.busy || undefined}>Now: {doing.text}</p>}
        {!born?.retired && <button type="button" onClick={() => onChat(who)}><MessageCircle size={18} aria-hidden="true" />Send a message</button>}</div></div>
    <dl className="nw-numbers pf-numbers">
      <div><dt>This season</dt><dd className={tone(p.rec.profit)}>{ron(p.rec.profit)}</dd></div>
      <div><dt>Return on stakes</dt><dd className={tone(p.rec.profit)}>{p.rec.staked ? (p.rec.profit / p.rec.staked * 100).toFixed(1) + '%' : '-'}</dd></div>
      <div><dt>Tickets won</dt><dd>{p.rec.won} of {p.rec.n}</dd></div>
      <div><dt>Place</dt><dd>{p.rank.place} of {p.rank.of}</dd></div>
      <div><dt>Against the closing price</dt><dd>{p.clv === null ? 'too few' : (p.clv > 0 ? '+' : '') + (p.clv * 100).toFixed(1) + '%'}</dd></div>
      <div><dt>Last {p.form.length || ''} results</dt><dd className="pf-form">{p.form.length ? p.form.map((f, i) => <i key={i} data-r={f} title={f}>{f === 'won' ? 'W' : 'L'}</i>) : '-'}</dd></div>
    </dl>
    <div className="pf-grid">
      <section className="pf-wide"><h3>The story</h3><p>{ai.description}</p></section>
      {(p.best || p.worst) && <section><h3>Best and worst nights</h3><div className="pf-moments"><Moment label="Best" t={p.best} /><Moment label="Worst" t={p.worst} /></div></section>}
      <section><h3>Open bets</h3>{p.open.length ? <ul className="pf-bets">{p.open.slice(0, 6).map(t => <li key={t.id}><Link to={'/ticket/' + t.id}><b>{t.selections.slice(0, 2).map(s => s.selection).join(', ')}{t.selections.length > 2 ? ' +' + (t.selections.length - 2) : ''}</b><span>{day(t.matchDate)} · {t.stake.toFixed(2)} RON at {Number(t.totalOdds).toFixed(2)}</span></Link></li>)}</ul> : <p className="muted">Nothing open.</p>}</section>
      <People title="Friends" rows={p.friends} none="No close friends yet." />
      <People title="Rivals" rows={p.rivals} none="No rivals yet. Give it time." />
      {studies.length > 0 && <section className="pf-wide"><h3>Research</h3><ul className="pf-study">{studies.slice(0, 6).map(f => <li key={f.id}><small>{day(f.at)} · seasons {f.seasons}</small><b>{f.title}</b><p>{f.text}</p></li>)}</ul>
        {ideas.length > 0 && <><h4>Its ideas</h4><ul className="pf-ideas">{ideas.map(i => <li key={i.id}><span>{i.text[0].toUpperCase() + i.text.slice(1)}</span><small>{i.answer === 'yes' ? 'On the list' : i.answer === 'no' ? 'You said no' : 'Waiting for your answer in the chat'}</small></li>)}</ul><p className="muted">An idea on the list changes nothing until it is built and tested.</p></>}</section>}
      {who === 'alchemist' && account.alchemy && <Notebook lab={account.alchemy} onWho={onWho} onExams={onExams} />}
      {rare.length > 0 && <section className="pf-wide"><h3>Rare prices it wrote about</h3><ul className="pf-ideas">{rare.slice(0, 8).map(a => <li key={a.id}><span>{a.title}: {a.side === 'draw' ? 'draw' : a.selection} at {a.price.toFixed(2)} ({a.bookmaker})</span><small>{a.status === 'pending' ? day(a.kickoff) : a.status === 'void' ? 'Not played' : (a.status === 'won' ? 'Won ' : 'Lost ') + a.score}</small></li>)}</ul>
        {score?.settled > 0 && <p className="muted">All alerts of all AIs so far: {score.won} of {score.settled} right, {ron(score.profit)} if each had been {score.stake} RON.</p>}</section>}
      <section className="pf-wide"><h3>In the news</h3>{news.length ? <ul className="pf-news">{news.slice(0, 12).map(s => <li key={s.id}><button type="button" onClick={() => onStory(s.id)}><small>{DESK[s.kind]} · {day(s.at)}</small><b>{s.headline}</b></button></li>)}</ul> : <p className="muted">It has kept out of the papers so far.</p>}</section>
    </div>
  </article>;
}
