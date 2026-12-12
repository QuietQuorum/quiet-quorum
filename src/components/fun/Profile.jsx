import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, MessageCircle } from 'lucide-react';
import { AIS, AI_GROUPS } from '../../services/aiCatalog';
import { ticketProfit } from '../../services/aiStats';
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

export default function Profile({ account, who, onBack, onWho, onChat, onStory }) {
  const p = useMemo(() => profile(account, who), [account, who]);
  const news = distinct(p.stories);
  const ai = AIS[who], family = AI_GROUPS.find(g => g.ais.includes(who)), born = account.nursery?.born?.find(b => b.key === who);
  const People = ({ title, rows, none }) => <section><h3>{title}</h3>{rows.length ? <ul className="pf-people">{rows.map(r => <li key={r.key}><button type="button" onClick={() => onWho(r.key)}><Face who={r.key} size={40} /><span><b>{name(r.key)}</b><small>{name(who)} {feels(r.to)} it{r.from ? (feels(r.from) === feels(r.to) ? ', and it is mutual' : '; it ' + feels(r.from) + ' ' + name(who)) : ''}.</small></span></button></li>)}</ul> : <p className="muted">{none}</p>}</section>;
  return <article className="pf">
    <button type="button" className="nw-back" onClick={onBack}><ArrowLeft size={17} aria-hidden="true" />Back</button>
    <div className="pf-top"><Face who={who} size={148} mood={p.mood >= 1 ? 'happy' : p.mood <= -2 ? 'sheepish' : undefined} />
      <div><h2>{name(who)}</h2><p>{ai.method}</p><p className="muted">{family?.name}{born ? ' · generation ' + born.generation + ', child of ' + born.parents.map(x => name(x.key)).join(', ') : ''} · {moodWord(p.mood)} today</p>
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
      <section className="pf-wide"><h3>In the news</h3>{news.length ? <ul className="pf-news">{news.slice(0, 12).map(s => <li key={s.id}><button type="button" onClick={() => onStory(s.id)}><small>{DESK[s.kind]} · {day(s.at)}</small><b>{s.headline}</b></button></li>)}</ul> : <p className="muted">It has kept out of the papers so far.</p>}</section>
    </div>
  </article>;
}
