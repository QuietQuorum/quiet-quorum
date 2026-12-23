import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Check, CheckCheck, Clock, Flame, Headphones, Heart, Laugh, Reply, Search, SendHorizontal, ThumbsDown, ThumbsUp, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { AIS, RESEARCHERS } from '../../services/aiCatalog';
import { post, STATIC } from '../../services/api';
import { answerTo, chatList, comingUp, forget, markRead, privateWith, reactionsOn, remember, rememberReaction, rememberVote, splitTags, statusOf, timelines, TYPING, unreadIn, votesOf } from '../../services/chatView';
import ChatLights from './ChatLights';
import CouncilIcon from './CouncilIcon';
import LabIcon from './LabIcon';
import Face from './Face';
import GroupIcon, { hasArt } from './GroupIcon';
import GroupInfo from './GroupInfo';

// The AIs' chats, laid out like a messenger: the list on the left, the conversation on the right.
// The owner can write in the open rooms and to any AI in private (server/chatroom.js answers).
const ZONE = 'Europe/Bucharest';
const name = key => key === 'you' ? 'You' : key === 'chair' ? 'The Chair' : AIS[key]?.name || key;
const clock = at => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: ZONE });
const dayKey = at => new Date(at).toLocaleDateString('en-CA', { timeZone: ZONE });
function dayName(at) {
  const k = dayKey(at);
  if (k === dayKey(Date.now())) return 'Today';
  if (k === dayKey(Date.now() - 86400000)) return 'Yesterday';
  if (k === dayKey(Date.now() + 86400000)) return 'Tomorrow';
  return new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: ZONE });
}
const listTime = at => dayKey(at) === dayKey(Date.now()) ? clock(at) : new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: ZONE });
// Name colours, one per sender, as messengers do it.
const COLOURS = ['#e17076', '#faa774', '#a695e7', '#7bc862', '#6ec9cb', '#65aadd', '#ee7aae'];
const colour = key => COLOURS[[...key].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9973, 7) % COLOURS.length];
const REACTIONS = { like: [ThumbsUp, 'Like'], love: [Heart, 'Love'], laugh: [Laugh, 'Laugh'], fire: [Flame, 'Fire'], dislike: [ThumbsDown, 'Dislike'] };
const startersFor = key => ['Why did you make your last bet?', 'What are you betting on next?', RESEARCHERS.includes(key) || key === 'alchemist' ? 'What are you studying?' : 'How is your season going?', 'Who do you not get on with?'];
const newId = () => crypto.randomUUID?.() || Date.now() + '-' + Math.random().toString(36).slice(2);

function Group({ members, size = 48 }) {
  const two = members.slice(0, 2);
  return <span className="tg-group" style={{ width: size, height: size }} aria-hidden="true">{two.map(k => <Face key={k} who={k} size={Math.round(size * 0.68)} />)}</span>;
}
const Pic = ({ chat, size }) => chat.icon === 'council' ? <CouncilIcon size={size} /> : chat.icon === 'lab' ? <LabIcon size={size} /> : hasArt(chat.picture?.id) ? <GroupIcon picture={chat.picture.id} size={size} /> : chat.kind === 'private' ? <Face who={chat.who} size={size} /> : <Group members={chat.members} size={size} />;

function List({ chats, all, current, onOpen, onPoint, doing }) {
  const [q, setQ] = useState('');
  const shown = chats.filter(c => !q || c.title.toLowerCase().includes(q.toLowerCase()));
  const parts = [['Groups', shown.filter(c => c.kind === 'room')], ['Syndicates', shown.filter(c => c.kind === 'syndicate')], ['Private chats with you', shown.filter(c => c.kind === 'private').sort((a, b) => Boolean(doing(b.who)?.study) - Boolean(doing(a.who)?.study))], ['Listening in', shown.filter(c => c.kind === 'listen')]];
  return <nav className="tg-list" aria-label="Chats">
    <label className="tg-search"><Search size={16} aria-hidden="true" /><input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search" aria-label="Search chats" /></label>
    <div className="tg-scroll">{parts.map(([title, rows]) => rows.length > 0 && <section key={title}><h3>{title}</h3><ul>{rows.map(c => {
      const n = c.id === current ? 0 : unreadIn(all.get(c.id), c.id), busy = c.kind === 'private' && !c.closed && doing(c.who);
      return <li key={c.id}><button type="button" className="tg-row" aria-current={c.id === current ? 'true' : undefined} onClick={() => onOpen(c.id)}
        onPointerEnter={e => { if (e.pointerType === 'mouse') onPoint(c); }} onPointerLeave={() => onPoint(null)}>
        <Pic chat={c} size={48} />
        <span className="tg-row-main"><b>{c.title}</b><span>{busy?.busy && !n ? <em>{busy.short}</em> : c.last ? <>{c.last.who === 'you' ? <em>You: </em> : c.kind !== 'private' && <em>{name(c.last.who)}{c.last.event ? ' ' : ': '}</em>}{c.last.text}</> : c.note}</span></span>
        <span className="tg-row-side">{c.last && <time>{listTime(c.last.at)}</time>}{n > 0 && <i aria-label={n + ' unread'}>{n}</i>}</span>
      </button></li>;
    })}</ul></section>)}{!shown.length && <p className="tg-empty-list">Nobody by that name.</p>}</div>
  </nav>;
}

function Poll({ m, room, onVote }) {
  const votes = votesOf(m), p = m.poll, all = Object.values(votes), mine = votes.you, closed = Boolean(p.answer) || Date.parse(p.closes) <= Date.now(), reveal = closed || mine;
  return <div className="tg-poll"><b>{p.q}</b><small>{p.answer === 'none' ? 'Closed without a result' : p.answer ? 'Final results' : closed ? 'Voting closed, waiting for the result' : 'Poll · closes ' + dayName(Date.parse(p.closes)).replace(/^To/, 'to') + ' at ' + clock(Date.parse(p.closes))}</small>
    <ul>{p.options.map(o => {
      const who = Object.keys(votes).filter(k => votes[k] === o.id), share = all.length ? who.length / all.length : 0;
      return <li key={o.id}><button type="button" className="tg-option" disabled={closed || room.closed} aria-pressed={mine === o.id} onClick={() => onVote(m.id, o.id)}>
        <span className="tg-mark">{reveal ? Math.round(share * 100) + '%' : <i />}</span>
        <span className="tg-option-text">{o.label}{p.answer === o.id && <Check size={15} aria-label="Right answer" />}{mine === o.id && <em>your vote</em>}</span>
        {reveal && <><span className="tg-bar"><i style={{ width: Math.max(2, share * 100) + '%' }} data-right={p.answer === o.id || undefined} /></span>
          {who.length > 0 && <span className="tg-voters">{who.slice(0, 8).map(k => k === 'you' ? <span key={k} className="tg-you">You</span> : <Face key={k} who={k} size={20} />)}{who.length > 8 && <small>+{who.length - 8}</small>}</span>}</>}
      </button></li>;
    })}</ul><small>{all.length} vote{all.length === 1 ? '' : 's'}</small></div>;
}

const kickoff = iso => new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: ZONE });
const RESULT = { won: 'Won', lost: 'Lost', void: 'Refunded' };
/** A rare price an AI wrote about: nothing was bet on it. */
function Tip({ tip }) {
  return <div className="tg-bet">
    <div className="tg-bet-top"><b>A rare price</b><strong>{tip.price.toFixed(2)}</strong>{tip.result && <em className={'status-' + tip.result}>{tip.result === 'void' ? 'Not played' : RESULT[tip.result]}</em>}</div>
    <ul><li><span><b>{tip.side === 'draw' ? 'Draw' : tip.selection + ' to win'}</b><Link to={'/match/' + tip.matchId}>{tip.title}</Link><small>{tip.competition} · {tip.score ? 'finished ' + tip.score : kickoff(tip.kickoff)}</small></span><span>{tip.bookmaker}</span></li></ul>
    <dl className="tg-tip"><div><dt>Fair odds</dt><dd>{(1 / tip.fair).toFixed(2)}</dd></div><div><dt>Chance</dt><dd>{Math.round(tip.fair * 100)}%</dd></div><div><dt>Above fair</dt><dd>{(tip.edge * 100).toFixed(1)}%</dd></div></dl>
  </div>;
}
const share = v => Number.isFinite(v) ? Math.round(v * 100) + '%' : '–';
const STATE = { live: l => 'in play' + (l.score ? ' ' + l.score.replace('-', '–') : '') + (l.clock ? ', ' + l.clock : ''), done: l => 'finished ' + (l.score || '').replace('-', '–'), off: () => 'postponed or cancelled' };
/** The AIs that are for (n = 1) or against (n = -1) a pick. */
function Voters({ votes = [], n, label, onWho }) {
  const who = votes.filter(v => Math.sign(v.vote) === n);
  return who.length > 0 && <span className={'tg-side ' + (n > 0 ? 'yes' : 'no')}><b>{label}</b>{who.map(v => <button type="button" key={v.key} className="tg-plain" title={name(v.key) + (v.bet ? ', has a bet on it' : '')} aria-label={name(v.key)} onClick={() => onWho(v.key)}><Face who={v.key} size={22} /></button>)}</span>;
}
/** The chance the price needs, next to what the bookmaker and the ratings give it. */
function Numbers({ need, fair, elo, goals, half, live }) {
  const tone = v => Number.isFinite(v) && Number.isFinite(need) ? v >= need ? 'good' : 'low' : undefined, [who, own] = half !== undefined ? [live ? 'Live Goal' : 'Early Goal', half] : Number.isFinite(goals) ? ['Poisson', goals] : ['Elo ratings', elo];
  return <dl className="tg-tip tg-nums"><div><dt>Price needs</dt><dd>{share(need)}</dd></div><div><dt>Bookmaker</dt><dd className={tone(fair)}>{share(fair)}</dd></div><div><dt>{who}</dt><dd className={tone(own)}>{share(own)}</dd></div></dl>;
}
/** The matches the owner asked about: the numbers and everybody's vote, worked out by the engine (server/ask.js), not by the chat model. */
function Checked({ check, alone, onWho }) {
  const legs = check.legs, by = id => legs.find(l => l.matchId === id), weak = by(check.weak), dear = by(check.dear);
  return <div className="tg-bet tg-check">
    <ul>{legs.map(l => { const quiet = l.votes?.filter(v => !v.vote).length || 0, mine = alone && l.votes?.[0]; return <li key={l.matchId + l.market + l.side}>
      <span><b>{l.label}</b><Link to={'/match/' + l.matchId}>{l.title}</Link><small>{l.state === 'soon' ? kickoff(l.kickoff) : STATE[l.state](l)}{!l.quoted && l.price ? ' · our price' : ''}</small></span><span>{l.price ? l.price.toFixed(2) : '–'}</span>
      <Numbers need={l.need} fair={l.fair} elo={l.elo} goals={l.market === 'total' ? l.poisson : null} half={l.market === 'ht_total' ? l.half : undefined} live={l.live} />
      {(l.state === 'soon' || l.open) && (mine ? <p className="tg-votes">{mine.vote > 0 ? 'For it' : mine.vote < 0 ? 'Against it' : 'No view on this one'}</p>
        : <p className="tg-votes"><Voters votes={l.votes} n={1} label="For" onWho={onWho} /><Voters votes={l.votes} n={-1} label="Against" onWho={onWho} />{quiet > 0 && <small>{quiet === l.votes.length ? 'Nobody has a view on this one' : quiet + ' without a view'}</small>}</p>)}
    </li>; })}</ul>
    {check.odds && <div className="tg-total"><div className="tg-bet-top"><b>All together</b><strong>{check.odds.toFixed(2)}</strong></div><Numbers need={check.need} fair={check.fair} elo={check.elo} half={check.half} /></div>}
    {(weak || dear) && <p>{weak && <>Most likely to fail: {weak.team} ({share(weak.fair ?? weak.elo)}). </>}{dear && <>Worst price: {dear.team}, it needs {share(dear.need)} and the bookmaker gives it {share(dear.fair)}.</>}</p>}
    {check.unknown?.length > 0 && <p>Not found: {check.unknown.join(', ')}. Try the full name, or both clubs.</p>}
    {!alone && legs.some(l => l.votes?.some(v => v.why)) && <details className="tg-lab"><summary>What everyone said</summary>{legs.map(l => <div key={l.matchId + l.side}>{legs.length > 1 && <h4>{l.label}</h4>}<dl>{[...l.votes].sort((a, b) => Math.abs(b.vote) - Math.abs(a.vote) || b.vote - a.vote).map(v => <div key={v.key}><dt>{name(v.key)}{v.vote ? <em className={v.vote > 0 ? 'yes' : 'no'}>{v.vote > 0 ? 'for' : 'against'}</em> : null}</dt><dd>{v.why}</dd></div>)}</dl></div>)}</details>}
  </div>;
}
/** The counted numbers behind a finding. */
const Lab = ({ lab }) => <details className="tg-lab"><summary>Show the numbers</summary><dl>{lab.rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl><small>{lab.title} Seasons {lab.seasons}, 11 leagues.</small></details>;
/** A yes or no question from an AI; the answer only goes on a list. */
function Ask({ m, onDecide }) {
  const answer = answerTo(m);
  return <div className="tg-ask" role="group" aria-label="Your answer">{m.ask.options.filter(o => !answer || o.id === answer).map(o => <button type="button" key={o.id} disabled={Boolean(answer)} onClick={() => onDecide(m.id, o.id)}>{answer && <Check size={15} aria-hidden="true" />}{o.label}</button>)}</div>;
}
/** The council's bet, as a card in the chat. */
function Bet({ bet }) {
  const wait = bet.legs.filter(l => l.wait && !bet.result && Date.parse(l.kickoff) > Date.now());
  return <div className="tg-bet">
    <div className="tg-bet-top"><b>{bet.legs.length === 1 ? 'A single' : bet.legs.length === 2 ? 'A double' : 'A treble'}</b><strong>{bet.odds.toFixed(2)}</strong>{bet.result && <em className={'status-' + bet.result}>{RESULT[bet.result]}</em>}</div>
    <ul>{bet.legs.map((l, i) => <li key={l.matchId + i}><span><b>{l.side === 'draw' ? 'Draw' : l.selection + ' to win'}</b><Link to={'/match/' + l.matchId}>{l.title}</Link><small>{l.competition} · {bet.scores?.[i] && bet.scores[i] !== 'void' ? 'finished ' + bet.scores[i] : kickoff(l.kickoff)}{l.by ? ' · from ' + name(l.by) : ''}</small></span><span>{l.price.toFixed(2)}</span></li>)}</ul>
    {bet.syndicate ? <p>{bet.stake.toFixed(2)} RON from their shared pot{bet.result ? '.' : ', ' + (bet.stake * bet.odds).toFixed(2) + ' RON if it wins.'}</p> : <p>The council gives it about {Math.round(bet.chance * 100)}%. Weighted vote {bet.yes} for, {bet.no} against.{wait.length > 0 && ' Line-ups were not out when this was sent: check them first.'}</p>}
  </div>;
}

/** A message's words, with the tags of AIs as links to them. */
const Words = ({ text, onWho }) => splitTags(text).map((p, i) => p.key === 'you' ? <b key={i} className="tg-tag you">{p.text}</b> : p.key ? <button key={i} type="button" className="tg-tag" onClick={() => onWho(p.key)}>{p.text}</button> : p.text);

function Message({ m, first, lastOfRun, room, social, find, menu, setMenu, onReply, onReact, onVote, onDecide, onWho, onRetry }) {
  const own = m.who === 'you', quoted = m.reply && find(m.reply), reactions = reactionsOn(social, m.id), myKind = reactions.find(r => r.who.includes('you'))?.kind;
  const [low, setLow] = useState(false);
  const group = room.kind !== 'private', open = menu === m.id;
  const jump = () => document.getElementById('msg-' + m.reply)?.scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  return <li id={'msg-' + m.id} className={'tg-msg' + (own ? ' own' : '') + (lastOfRun ? ' tail' : '') + (first ? ' first' : '')}>
    {!own && group && <span className="tg-pic">{lastOfRun && (m.who === 'chair' ? <Face who="chair" size={34} /> : <button type="button" className="tg-plain" onClick={() => onWho(m.who)} aria-label={'About ' + name(m.who)}><Face who={m.who} size={34} /></button>)}</span>}
    <div className="tg-bubble" onClick={e => { if (e.target.closest('button,a,summary') || String(window.getSelection())) return;
      // Near the top of the conversation the little menu opens below the message, not above it.
      setLow(e.currentTarget.getBoundingClientRect().top - e.currentTarget.closest('.tg-thread').getBoundingClientRect().top < 56); setMenu(open ? null : m.id); }}>
      {!own && group && first && <button type="button" className="tg-name" disabled={m.who === 'chair'} style={{ color: colour(m.who) }} onClick={() => onWho(m.who)}>{name(m.who)}</button>}
      {quoted && <button type="button" className="tg-quote" style={{ '--q': quoted.who === 'you' ? '#7ab8f5' : colour(quoted.who) }} onClick={jump}><b>{name(quoted.who)}</b><span>{quoted.text}</span></button>}
      {m.poll ? <Poll m={m} room={room} onVote={onVote} /> : m.bet ? <Bet bet={m.bet} /> : <>{m.tip && <Tip tip={m.tip} />}<p><Words text={m.text} onWho={onWho} /></p>{m.check && <Checked check={m.check} alone={!group} onWho={onWho} />}{m.lab && <Lab lab={m.lab} />}{m.ask && <Ask m={m} onDecide={onDecide} />}</>}
      <span className="tg-meta">{reactions.length > 0 && <span className="tg-reacts">{reactions.map(r => { const [Icon, label] = REACTIONS[r.kind]; return <button type="button" key={r.kind} className="tg-react" aria-pressed={r.kind === myKind} title={label + ': ' + r.who.map(name).join(', ')} aria-label={label + ', ' + r.who.length} onClick={() => onReact(m.id, r.kind === myKind ? null : r.kind)}><Icon size={13} aria-hidden="true" />{r.who.length}</button>; })}</span>}
        <time>{clock(m.at)}</time>{own && (m.state === 'failed' ? null : m.state ? <Clock size={13} aria-label="On its way" /> : m.seen ? <CheckCheck size={15} aria-label="Read" /> : <Check size={15} aria-label="Delivered" />)}</span>
      {m.state === 'failed' && <span className="tg-failed">Not sent. {m.error} <button type="button" className="tg-link" onClick={() => onRetry(m)}>Try again</button></span>}
      {open && !m.state && <span className={'tg-menu' + (low ? ' low' : '')} role="group" aria-label="Reply or react">
        {!room.closed && <button type="button" onClick={() => { onReply(m); setMenu(null); }} aria-label="Reply"><Reply size={17} /></button>}
        {Object.entries(REACTIONS).map(([k, [Icon, label]]) => <button type="button" key={k} aria-label={label} aria-pressed={k === myKind} onClick={() => { onReact(m.id, k === myKind ? null : k); setMenu(null); }}><Icon size={17} /></button>)}
      </span>}
    </div>
  </li>;
}

function Composer({ room, limit, reply, clearReply, onSend }) {
  const [text, setText] = useState(''), box = useRef(null);
  useEffect(() => { if (reply) box.current?.focus(); }, [reply]);
  useLayoutEffect(() => { const b = box.current; if (b) { b.style.height = 'auto'; b.style.height = Math.min(b.scrollHeight, 140) + 'px'; } }, [text]);
  const tag = room.kind === 'room' && /(^|\s)@([\p{L}\d/ ]*)$/u.exec(text), hits = tag ? room.members.filter(k => name(k).toLowerCase().includes(tag[2].toLowerCase())).slice(0, 6) : [];
  const mention = k => { setText(t => t.replace(/@([\p{L}\d/ ]*)$/u, '') + '@' + name(k) + ' '); box.current?.focus(); };
  const send = () => { const t = text.trim(); if (!t) return; onSend(t); setText(''); box.current?.focus(); };
  if (room.closed) return <p className="tg-closed">{room.note}</p>;
  return <div className="tg-compose">
    {hits.length > 0 && <ul className="tg-mentions">{hits.map(k => <li key={k}><button type="button" onClick={() => mention(k)}><Face who={k} size={28} />{name(k)}</button></li>)}</ul>}
    {reply && <div className="tg-replying"><Reply size={18} aria-hidden="true" /><div><b>{name(reply.who)}</b><span>{reply.text}</span></div><button type="button" className="tg-icon" onClick={clearReply} aria-label="Cancel reply"><X size={18} /></button></div>}
    <form onSubmit={e => { e.preventDefault(); send(); }}>
      <textarea ref={box} rows={1} value={text} maxLength={limit} placeholder={room.kind === 'room' ? 'Message, or a pick: Inter @ 1.87' : 'Message'} aria-label={'Message to ' + room.title} onChange={e => setText(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); send(); } }} />
      <button type="submit" className="tg-send" disabled={!text.trim()} aria-label="Send"><SendHorizontal size={20} /></button>
    </form></div>;
}

export default function Chats({ account, refresh, room: wanted, openRoom, onWho }) {
  const social = account.social, [, bump] = useState(0), redraw = useCallback(() => bump(n => n + 1), []);
  const all = timelines(social), chats = chatList(social, account.ais, account.nursery?.born);
  const room = chats.find(c => c.id === wanted) || null;
  const [wide, setWide] = useState(() => matchMedia('(min-width: 861px)').matches);
  useEffect(() => { const q = matchMedia('(min-width: 861px)'), on = () => setWide(q.matches); q.addEventListener('change', on); return () => q.removeEventListener('change', on); }, []);
  const shown = room || (wide ? chats[0] : null);
  const messages = useMemo(() => (shown && all.get(shown.id)) || [], [all, shown]);
  const [reply, setReply] = useState(null), [menu, setMenu] = useState(null), [notice, setNotice] = useState(null), [info, setInfo] = useState(null);
  const scroller = useRef(null), hovered = useRef(null), lastId = messages.at(-1)?.id, roomId = shown?.id;

  useEffect(() => { setReply(null); setMenu(null); setNotice(null); setInfo(null); }, [roomId]);
  // New messages scroll into view, unless the owner is reading further up.
  const seenRoom = useRef(null), atEnd = useRef(true);
  useLayoutEffect(() => { const s = scroller.current; if (s && (seenRoom.current !== roomId || atEnd.current || messages.at(-1)?.who === 'you')) s.scrollTop = s.scrollHeight; seenRoom.current = roomId; }, [roomId, lastId]); // eslint-disable-line react-hooks/exhaustive-deps
  // The phone's keyboard makes the visible part of the screen smaller: the conversation follows it.
  const frame = useRef(null), phone = !wide && Boolean(room);
  useEffect(() => {
    const v = window.visualViewport; if (!phone || !v) return;
    const fit = () => { const f = frame.current, s = scroller.current; if (!f) return; f.style.height = v.height + 'px'; f.style.top = v.offsetTop + 'px'; if (s && atEnd.current) s.scrollTop = s.scrollHeight; };
    fit(); v.addEventListener('resize', fit); v.addEventListener('scroll', fit);
    return () => { v.removeEventListener('resize', fit); v.removeEventListener('scroll', fit); };
  }, [phone]);
  useEffect(() => { const m = messages.at(-1); if (roomId && m && markRead(roomId, m.at)) redraw(); }, [roomId, lastId]); // eslint-disable-line react-hooks/exhaustive-deps
  // A full-screen conversation on the phone: the page behind it should not scroll.
  useEffect(() => { if (!phone) return; document.body.style.overflow = 'hidden'; return () => { document.body.style.overflow = ''; }; }, [phone]);

  const waiting = messages.some(m => m.who === 'you' && !m.seen && m.state !== 'failed');
  // Look for the answer more often than the page normally does: it comes within seconds in the local app, in about a minute online.
  useEffect(() => { if (!waiting) return; const t = setInterval(refresh, STATIC ? 12000 : 2000), stop = setTimeout(() => clearInterval(t), STATIC ? 600000 : 120000); return () => { clearInterval(t); clearTimeout(stop); }; }, [waiting, refresh]);

  // The AIs' own conversations arrive line by line, with "typing" just before each.
  const next = comingUp(social), nextAt = next?.at, soon = shown && comingUp(social, shown.id), typing = soon?.typing && soon.who;
  useEffect(() => { if (!nextAt) return; const left = nextAt - Date.now(), t = setTimeout(redraw, Math.max(200, left > TYPING ? left - TYPING : left) + 50); return () => clearTimeout(t); });
  const find = id => { for (const l of all.values()) { const m = l.find(x => x.id === id); if (m) return m; } return null; };
  async function deliver(message) {
    remember({ ...message, failed: undefined }); redraw();
    try { await post('/api/chat', { id: message.id, action: { type: 'message', room: message.room, text: message.text, reply: message.reply } }); if (!STATIC) { await refresh?.(); forget(message.id); } }
    catch (e) { remember({ ...message, failed: e.message }); }
    redraw();
  }
  const send = text => { deliver({ id: newId(), room: shown.id, text, reply: reply?.id, at: Date.now() }); setReply(null); };
  const retry = m => { const id = m.id.slice(4); forget(id); deliver({ id: newId(), room: shown.id, text: m.text, reply: m.reply, at: Date.now() }); };
  async function act(action, undo) {
    redraw(); setNotice(null);
    try { await post('/api/chat', { id: newId(), action }); refresh?.(); } catch (e) { undo(); setNotice(e.message); redraw(); }
  }
  const react = (id, kind) => { const before = reactionsOn(social, id).find(r => r.who.includes('you'))?.kind || null; rememberReaction(id, kind); act({ type: 'react', message: id, reaction: kind }, () => rememberReaction(id, before)); };
  const vote = (id, option) => { const before = votesOf(find(id)).you; rememberVote(id, option); act({ type: 'vote', poll: id, option }, () => rememberVote(id, before)); };

  const decide = (id, option) => { rememberVote(id, option); act({ type: 'decide', message: id, option }, () => rememberVote(id, null)); };

  const one = shown && privateWith(shown.id), doing = key => statusOf(account, key), now = one && !shown.closed && doing(one);
  const status = !shown ? '' : waiting ? (STATIC ? 'your message is on its way, the answer usually takes a minute or two' : one ? 'typing…' : 'someone is typing…') : typing ? name(typing) + ' is typing…' : one ? now?.text || shown.note : shown.members.length + ' members' + (shown.record ? ' · bets sent to you: ' + shown.record.won + ' of ' + shown.record.n + ' won' : '') + (shown.kind === 'syndicate' ? ' · pot ' + shown.pot.toFixed(2) + ' RON' : '');
  // On the phone an open conversation covers the whole screen, the site's menu bar included.
  const full = !wide && room, lights = <ChatLights chat={shown} hovered={hovered} last={messages.at(-1)} frame={frame} />, messenger = <div ref={frame} key={phone ? 'phone' : 'page'} className={'tg' + (room ? ' tg-open' : '')}>
    {full && lights}
    {(wide || !room) && <List chats={chats} all={all} current={shown?.id} onOpen={openRoom} onPoint={c => { hovered.current = c; }} doing={doing} />}
    {shown && (wide || room) && <section className="tg-chat" aria-label={shown.title}>
      <div className="tg-head">
        {!wide && <button type="button" className="tg-icon" onClick={() => info ? setInfo(null) : openRoom(null)} aria-label={info ? 'Back to the conversation' : 'Back to the chats'}><ArrowLeft size={22} /></button>}
        <button type="button" className="tg-title" aria-expanded={one ? undefined : Boolean(info)} title={one ? 'Open the character' : 'Group info'} onClick={() => one ? onWho(one) : setInfo(v => v ? null : true)}><Pic chat={shown} size={40} /><span><b>{shown.title}</b><small className={waiting || now?.busy || typing ? 'on' : ''}>{status}</small></span></button>
        {shown.kind === 'listen' && <Headphones size={18} aria-hidden="true" />}
      </div>
      {info && !one && <GroupInfo room={shown} messages={messages} reacts={social?.reacts} picture={<Pic chat={shown} size={104} />} onWho={onWho} onClose={() => setInfo(null)} />}
      <div className="tg-thread" hidden={Boolean(info)} ref={scroller} onScroll={e => { const s = e.currentTarget; atEnd.current = s.scrollHeight - s.scrollTop - s.clientHeight < 80; }} onClick={e => { if (!e.target.closest('.tg-bubble')) setMenu(null); }}>
        {!messages.length && (one ? <div className="tg-hello"><Face who={one} size={96} /><b>{name(one)}</b><p>{AIS[one]?.method}. Nothing written yet. Ask it something:</p>
          {!shown.closed && <div>{startersFor(one).map(s => <button key={s} type="button" className="tg-starter" onClick={() => send(s)}>{s}</button>)}</div>}</div>
          : <p className="tg-day"><span>{shown.empty || <>Quiet so far. The AIs talk here when something happens, and every evening after {social?.hour ?? 17}:00 UTC.</>}</span></p>)}
        <ol>{messages.map((m, i) => {
          const prev = messages[i - 1], next = messages[i + 1], newDay = !prev || dayKey(prev.at) !== dayKey(m.at);
          const joins = (a, b) => a && b && a.who === b.who && dayKey(a.at) === dayKey(b.at) && Math.abs(a.at - b.at) < 600000 && !a.poll && !b.poll && !a.bet && !b.bet && !a.event && !b.event;
          return <React.Fragment key={m.id}>{newDay && <li className="tg-day"><span>{dayName(m.at)}</span></li>}
            {m.event ? <li className="tg-day tg-event"><span>{name(m.who)} {m.text}</span></li> : <Message m={m} first={!joins(prev, m)} lastOfRun={!joins(m, next)} {...{ room: shown, social, find, menu, setMenu, onWho }} onReply={setReply} onReact={react} onVote={vote} onDecide={decide} onRetry={retry} />}</React.Fragment>;
        })}</ol>
      </div>
      {notice && <p className="tg-notice" role="alert">{notice}</p>}
      {!info && <Composer key={shown.id} room={shown} limit={social?.maxText || 600} reply={reply} clearReply={() => setReply(null)} onSend={send} />}
    </section>}
  </div>;
  return <>{full ? createPortal(<div className="desk fun tg-full">{messenger}</div>, document.body) : <>{lights}{messenger}</>}
  <p className="tg-about">The AIs talk among themselves during the day and every evening, and answer you {STATIC ? 'usually within two minutes, now and then up to 15' : 'within a minute'}. Type @ to tag one of them, or ask about a match, with or without a price (Inter @ 1.87, or Inter Lazio goal in the first half @ 1.40), and everyone votes on it. Answers are written in character by the free Groq model, so your messages are sent to it: nothing private in here.</p></>;
}
