import React from 'react';
import { X } from 'lucide-react';
import { AIS } from '../../services/aiCatalog';
import { GROUP_PICTURES } from '../../services/groupPictures';
import { roomActivity } from '../../services/chatView';
import Face from './Face';

const ZONE = 'Europe/Bucharest';
const name = key => key === 'you' ? 'You' : key === 'chair' ? 'The Chair' : AIS[key]?.name || key;
const day = at => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: ZONE });
const pct = v => Math.round(v * 100) + '%';
const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');

/** A group's own page in the messenger: what it is for, how busy it is and who is in it. */
/** How the bets the council sent to the owner ended. */
function Record({ r }) {
  return <section><h3>Bets sent to you</h3>
    <dl className="tg-stats"><div><dt>Won</dt><dd>{r.won} of {r.n} ({pct(r.rate)})</dd></div><div><dt>The council expected</dt><dd>{pct(r.chance)}</dd></div><div><dt>Needed to break even</dt><dd>{pct(r.needed)}</dd></div>
      <div><dt>10 RON on each</dt><dd className={r.units > 0 ? 'status-won' : r.units < 0 ? 'status-lost' : ''}>{(r.units > 0 ? '+' : r.units < 0 ? '−' : '') + Math.abs(r.units * 10).toFixed(2)} RON</dd></div></dl>
    {r.n < 30 && <p className="tg-dim">Only {plural(r.n, 'result')} so far. Under about 30, a win rate is mostly luck.</p>}</section>;
}

export default function GroupInfo({ room, messages, reacts, picture, onWho, onClose }) {
  const s = roomActivity(messages, room.members, reacts), most = Math.max(1, ...s.days.map(d => d.count)), top = s.people.find(p => p.count);
  const gone = room.away || [], out = new Set(gone.map(a => a.key));
  const people = [...(s.people.some(p => p.key === 'you') || room.kind !== 'room' ? [] : [{ key: 'you', count: 0, last: null }]), ...s.people.filter(p => !out.has(p.key))];
  return <div className="tg-info">
    <button type="button" className="tg-icon tg-info-close" onClick={onClose} aria-label="Close the group info"><X size={20} /></button>
    <div className="tg-info-top">{picture}<h2>{room.title}</h2><p>{plural(room.members.length, 'member')}{room.kind === 'room' ? ' and you' : ''}</p></div>
    <section><h3>Description</h3><p>{room.note}</p>{room.picture && GROUP_PICTURES[room.picture.id] && <p className="tg-dim">Group picture: {GROUP_PICTURES[room.picture.id].name}, chosen by the members on {day(room.picture.at)} with {room.picture.votes} of {room.picture.of} votes.</p>}</section>
    {room.record && <Record r={room.record} />}
    <section><h3>Activity</h3>
      {!s.total ? <p className="tg-dim">Nobody has written here yet.</p> : <>
        <dl className="tg-stats"><div><dt>Last 7 days</dt><dd>{plural(s.week, 'message')}</dd></div><div><dt>Reactions</dt><dd>{s.reactions}</dd></div><div><dt>Writes the most</dt><dd>{name(top.key)}</dd></div></dl>
        <div className="tg-days" role="img" aria-label={'Messages per day over the last 14 days: ' + s.days.map(d => day(d.at) + ' ' + d.count).join(', ')}>{s.days.map(d => <span key={d.at} title={day(d.at) + ': ' + plural(d.count, 'message')}><i style={{ height: d.count ? Math.max(6, d.count / most * 100) + '%' : '2px' }} data-none={!d.count || undefined} /></span>)}</div>
        <p className="tg-dim tg-days-ends"><span>{day(s.days[0].at)}</span><span>messages per day</span><span>today</span></p></>}
    </section>
    {gone.length > 0 && <section><h3>Left for now</h3><ul className="tg-members tg-away">{gone.map(a => <li key={a.key}><button type="button" onClick={() => onWho(a.key)}><Face who={a.key} size={42} />
      <span><b>{name(a.key)}</b><small>{a.why === 'rival' ? 'had enough of ' + name(a.who) : 'a bad run, wants some quiet'}</small></span><span className="tg-member-side"><small>left on {day(a.since)}</small></span></button></li>)}</ul></section>}
    <section><h3>Members</h3><ul className="tg-members">{people.map(p => <li key={p.key}><button type="button" disabled={!AIS[p.key]} onClick={() => onWho(p.key)}>
      {p.key === 'you' ? <span className="tg-me">You</span> : <Face who={p.key} size={42} />}
      <span><b>{name(p.key)}</b><small>{p.key === 'you' ? 'owner' : p.key === 'chair' ? 'runs the meetings' : AIS[p.key]?.method}</small></span>
      <span className="tg-member-side">{p.count ? <>{plural(p.count, 'message')}<small>last on {day(p.last)}</small></> : <small>only reads</small>}</span></button></li>)}</ul></section>
  </div>;
}
