import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, Minus, X } from 'lucide-react';
import { AIS } from '../../services/aiCatalog';
import { ticketProfit } from '../../services/aiStats';
import { legOutcome } from '../../services/betAnalysis';
import { DESK, distinct, editions, isGood, openStory, paper, SECTIONS, stories, weekId, weight } from '../../services/newsroom';
import Face from './Face';
import Interview from './Interview';

// The Paddock: the fun page's newspaper. Every story opens into an article with the ticket, what the
// numbers say and an interview (services/newsroom.js). Mondays bring a weekly front page.
const ZONE = 'Europe/Bucharest', DAY = 86400000;
const name = key => AIS[key]?.name || key;
const ron = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2) + ' RON';
const tone = v => v > 0 ? 'status-won' : v < 0 ? 'status-lost' : '';
const when = at => new Date(at).toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: ZONE });
const short = at => new Date(at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: ZONE });
const range = p => { const f = (t, o) => new Date(t).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' }); return f(p.start, { day: 'numeric', month: 'long' }) + ' to ' + f(p.end - DAY, { day: 'numeric', month: 'long', year: 'numeric' }); };
const guestsOf = s => s.members || (s.kind === 'clash' ? s.sides.map(x => x.key) : s.ai ? [s.ai] : []);

function Teaser({ s, onOpen, size = 'row' }) {
  const guests = guestsOf(s), quote = s.press?.qa?.[0] ? { name: name(s.ai), text: s.press.qa[0].a } : s.quotes?.at(-1);
  return <button type="button" className={'nw-teaser nw-' + size} onClick={() => onOpen(s.id)}>
    <span className="nw-faces">{guests.map(k => <Face key={k} who={k} size={size === 'lead' ? 132 : size === 'card' ? 72 : 48} mood={guests.length > 1 ? undefined : isGood(s.kind) ? 'happy' : 'sheepish'} />)}</span>
    <span className="nw-text"><small>{DESK[s.kind]} · {short(s.at)}</small><strong>{s.headline}</strong>
      {size !== 'row' && s.body && <span>{s.press?.intro || s.body}</span>}{size === 'lead' && quote && <q>{quote.text}</q>}</span>
    {size === 'row' && s.profit !== undefined && <span className={'nw-money ' + tone(s.profit)}>{ron(s.profit)}</span>}
  </button>;
}

function Ticket({ t }) {
  const p = ticketProfit(t);
  return <div className="nw-ticket">
    <header><b>{name(t.strategy)}</b><span>{t.stake.toFixed(2)} RON at {Number(t.totalOdds).toFixed(2)}</span><span className={tone(p)}>{t.status === 'pending' ? 'open' : ron(p)}</span></header>
    <ul>{t.selections.map((s, i) => { const o = legOutcome(s), [Icon, label] = o === 'won' ? [Check, 'Won'] : o === 'lost' ? [X, 'Lost'] : [Minus, o === 'void' ? 'Refunded' : 'No result']; return <li key={i}>
      <Icon size={16} className={o === 'won' ? 'status-won' : o === 'lost' ? 'status-lost' : ''} aria-label={label} />
      <div><b>{s.selection}</b><small>{s.matchTitle}{s.competition ? ' · ' + s.competition : ''}</small></div>
      <span>{Number(s.price).toFixed(2)}</span><span className="nw-score">{s.result || ''}</span></li>; })}</ul>
    <Link to={'/ticket/' + t.id}>Full ticket</Link>
  </div>;
}

function Story({ account, item, more, onOpen, onBack, onWho }) {
  const s = useMemo(() => openStory(account, item), [account.tickets, item]); // eslint-disable-line react-hooks/exhaustive-deps
  const signature = s.qa.map(x => x.a).join('|');
  // The interview keeps its place when the page refreshes its data.
  const stable = useMemo(() => ({ qa: s.qa, guests: s.guests, good: s.good, kind: s.kind }), [s.id, signature]); // eslint-disable-line react-hooks/exhaustive-deps
  return <article className="nw-story">
    <button type="button" className="nw-back" onClick={onBack}><ArrowLeft size={17} aria-hidden="true" />All news</button>
    <small className="nw-kicker">{s.desk} · {when(s.at)}</small>
    <h2>{s.headline}</h2>
    {s.intro && <p className="nw-intro">{s.intro}</p>}
    {stable.qa.length > 0 && <Interview key={s.id} story={stable} />}
    <div className="nw-columns">
      <div className="nw-body">
        {s.paras.map((p, i) => <p key={i}>{p}</p>)}
        {s.qa.length > 0 && <><h3>The interview in full</h3><dl>{s.qa.map((x, i) => <React.Fragment key={i}><dt>{x.q}</dt><dd><Face who={x.who} size={30} /><div>{s.guests.length > 1 && <b>{name(x.who)}</b>}<p>{x.a}</p></div></dd></React.Fragment>)}</dl></>}
        <p className="nw-byline">{s.byline === 'groq' ? 'Story and interview written in character by the free Groq model, from the real ticket.' : 'Written by the paddock’s plain rules.'} Results and numbers are real, the quotes are roleplay. Practice money only.</p>
      </div>
      <aside>
        {s.numbers.length > 0 && <dl className="nw-numbers">{s.numbers.map(([k, v, raw]) => <div key={k}><dt>{k}</dt><dd className={raw === undefined ? '' : tone(raw)}>{v}</dd></div>)}</dl>}
        {s.lessons.length > 0 && <section className="nw-lessons"><h3>What the numbers say</h3>{s.lessons.map(l => <div key={l.title}><b>{l.title}</b><p>{l.text}</p></div>)}</section>}
        {s.tickets.length > 0 && <section><h3>{s.tickets.length > 1 ? 'The tickets' : 'The ticket'}</h3>{s.tickets.map(t => <Ticket key={t.id} t={t} />)}</section>}
        <section className="nw-who">{s.guests.map(k => <button key={k} type="button" onClick={() => onWho(k)}><Face who={k} size={40} /><span><b>{name(k)}</b><small>Who is this?</small></span></button>)}</section>
      </aside>
    </div>
    {more.length > 0 && <section className="nw-more"><h3>More from the paddock</h3>{more.map(m => <Teaser key={m.id} s={m} onOpen={onOpen} />)}</section>}
  </article>;
}

function Weekly({ account, start, all, onOpen, onWeek, onBack }) {
  const p = useMemo(() => paper(account, start), [account.tickets, start]); // eslint-disable-line react-hooks/exhaustive-deps
  const i = all.indexOf(start), paid = p.leagues.filter(l => l.flat > 0).slice(0, 3), cost = p.leagues.filter(l => l.flat < 0).slice(-3).reverse();
  const League = ({ l }) => <li><b>{l.name}</b><span>{l.won} of {l.n} picks right</span><em className={tone(l.flat)}>{ron(l.flat)}</em></li>;
  return <article className="nw-paper">
    <div className="nw-papernav"><button type="button" className="nw-back" onClick={onBack}><ArrowLeft size={17} aria-hidden="true" />All news</button>
      <span><button type="button" disabled={i >= all.length - 1} onClick={() => onWeek(all[i + 1])} aria-label="Older edition"><ArrowLeft size={17} /></button><button type="button" disabled={i <= 0} onClick={() => onWeek(all[i - 1])} aria-label="Newer edition"><ArrowRight size={17} /></button></span></div>
    <div className="nw-masthead"><h2>The Paddock Weekly</h2><p>{range(p)}</p></div>
    {p.lead ? <Teaser s={p.lead} onOpen={onOpen} size="lead" /> : <p className="nw-intro">A quiet week: {p.total.n} tickets settled and nobody did anything worth a headline.</p>}
    {p.others.length > 0 && <div className="nw-cards">{p.others.map(s => <Teaser key={s.id} s={s} onOpen={onOpen} size="card" />)}</div>}
    <div className="nw-sheet">
      <section><h3>The week in numbers</h3><p className="nw-big"><b className={tone(p.total.profit)}>{ron(p.total.profit)}</b> for all the AIs together</p>
        <p>{p.total.won} of {p.total.n} tickets won, {p.total.staked.toFixed(2)} RON staked: a return of {p.total.staked ? (p.total.profit / p.total.staked * 100).toFixed(1) : '0.0'}%.{p.total.beatClose ? ' ' + p.total.beatClose.ahead + ' of ' + p.total.beatClose.n + ' had a better price than the closing one.' : ''}</p></section>
      <section><h3>Who won, who paid</h3><ol className="nw-rank">{p.rows.map(r => <li key={r.key}><span>{name(r.key)}</span><small>{r.won} of {r.n}</small><b className={tone(r.profit)}>{ron(r.profit)}</b></li>)}</ol></section>
      {(paid.length > 0 || cost.length > 0) && <section><h3>Leagues that paid, leagues that cost</h3><ul className="nw-leagues">{paid.map(l => <League key={l.name} l={l} />)}{cost.map(l => <League key={l.name} l={l} />)}</ul><p className="muted">As if each different pick got 1 RON. One week is a small sample.</p></section>}
      {p.quote && <section className="nw-quote"><h3>Quote of the week</h3><blockquote>{p.quote.text}</blockquote><p><Face who={p.quote.who} size={34} />{name(p.quote.who)}</p></section>}
    </div>
  </article>;
}

function Fame({ title, rows }) {
  if (!rows.length) return null;
  return <div className="fame-card"><h3>{title}</h3>
    <ol>{rows.map(r => <li key={r.ticketId}><Link to={'/ticket/' + r.ticketId}><b>{name(r.ai)}</b><span>{r.match} · at {r.odds.toFixed(2)}</span></Link><span className={tone(r.profit)}>{ron(r.profit)}</span></li>)}</ol></div>;
}

export default function Paddock({ account, storyId, week, go, home, onWho }) {
  const [section, setSection] = useState('all'), [shown, setShown] = useState(15);
  const { items, fame } = useMemo(() => { const s = stories(account); return { ...s, items: distinct(s.items) }; }, [account.tickets, account.social]); // eslint-disable-line react-hooks/exhaustive-deps
  const weeks = useMemo(() => editions(account), [account.tickets]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = id => go({ story: id }), back = home;
  // Older stories (from a weekly paper or a profile) are looked up beyond the 30 days of the front page.
  const item = useMemo(() => storyId && (items.find(i => i.id === storyId) || stories(account, { days: 400, max: Infinity }).items.find(i => i.id === storyId)), [storyId, items, account]);
  if (storyId) return item ? <Story account={account} item={item} onOpen={open} onBack={back} onWho={onWho} more={[...items.filter(i => i.id !== item.id && guestsOf(i).some(k => guestsOf(item).includes(k))), ...items.filter(i => i.id !== item.id && !guestsOf(i).some(k => guestsOf(item).includes(k)))].slice(0, 4)} />
    : <div><button type="button" className="nw-back" onClick={back}><ArrowLeft size={17} aria-hidden="true" />All news</button><p className="muted">This story is no longer in the archive.</p></div>;
  const start = weeks.find(w => weekId(w) === week);
  if (start) return <Weekly account={account} start={start} all={weeks} onOpen={open} onWeek={w => go({ week: weekId(w) })} onBack={back} />;

  if (!items.length) return <p className="muted">Quiet in the paddock. News appears once tickets settle.</p>;
  // The front: the biggest story of the last three days, then the next two about somebody else.
  const recent = items.filter(i => i.at > items[0].at - 3 * DAY).sort((a, b) => weight(b) - weight(a)), front = [];
  for (const s of recent) if (front.length < 3 && !front.some(f => f.ai === s.ai)) front.push(s);
  const rest = items.filter(SECTIONS.find(([k]) => k === section)[2]).filter(i => section !== 'all' || !front.includes(i));
  return <div className="nw">
    <div className="nw-front"><Teaser s={front[0]} onOpen={open} size="lead" />
      {front.length > 1 && <div className="nw-cards">{front.slice(1).map(s => <Teaser key={s.id} s={s} onOpen={open} size="card" />)}</div>}</div>
    {weeks.length > 0 && <button type="button" className="nw-edition" onClick={() => go({ week: weekId(weeks[0]) })}><span><b>The Paddock Weekly</b><small>{range({ start: weeks[0], end: weeks[0] + 7 * DAY })}</small></span><span>Read the front page<ArrowRight size={17} aria-hidden="true" /></span></button>}
    <section><div className="chat-rooms" role="group" aria-label="Sections">{SECTIONS.map(([k, label]) => <button key={k} type="button" aria-pressed={section === k} onClick={() => { setSection(k); setShown(15); }}>{label}</button>)}</div>
      <div className="nw-list">{rest.slice(0, shown).map(s => <Teaser key={s.id} s={s} onOpen={open} />)}</div>
      {!rest.length && <p className="muted">Nothing here in the last 30 days.</p>}
      {rest.length > shown && <button type="button" className="news-more" onClick={() => setShown(n => n + 20)}>Show more</button>}</section>
    <section className="fame"><h2>Hall of fame</h2><div className="fame-grid"><Fame title="Biggest wins" rows={fame.biggest} /><Fame title="Longest odds landed" rows={fame.longest} /><Fame title="Worst single loss" rows={fame.worst} /></div>
      {!fame.biggest.length && <p className="muted">No wins yet this season.</p>}</section>
  </div>;
}
