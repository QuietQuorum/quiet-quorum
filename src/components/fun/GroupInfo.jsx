import React from 'react';
import { X } from 'lucide-react';
import { AIS } from '../../services/aiCatalog';
import { GROUP_PICTURES } from '../../services/groupPictures';
import { roomActivity } from '../../services/chatView';
import Face from './Face';

const ZONE = 'Europe/Bucharest';
const name = key => key === 'you' ? 'You' : key === 'chair' ? 'The Chair' : AIS[key]?.name || key;
const day = at => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: ZONE });
const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');

/** A group's own page in the messenger: what it is for, how busy it is and who is in it. */
export default function GroupInfo({ room, messages, reacts, picture, onWho, onClose }) {
  const s = roomActivity(messages, room.members, reacts), most = Math.max(1, ...s.days.map(d => d.count)), top = s.people.find(p => p.count);
  const people = [...(s.people.some(p => p.key === 'you') || room.kind !== 'room' ? [] : [{ key: 'you', count: 0, last: null }]), ...s.people];
  return <div className="tg-info">
    <button type="button" className="tg-icon tg-info-close" onClick={onClose} aria-label="Close the group info"><X size={20} /></button>
    <div className="tg-info-top">{picture}<h2>{room.title}</h2><p>{plural(room.members.length, 'member')}{room.kind === 'room' ? ' and you' : ''}</p></div>
    <section><h3>Description</h3><p>{room.note}</p>{room.picture && GROUP_PICTURES[room.picture.id] && <p className="tg-dim">Group picture: {GROUP_PICTURES[room.picture.id].name}, chosen by the members on {day(room.picture.at)} with {room.picture.votes} of {room.picture.of} votes.</p>}</section>
    <section><h3>Activity</h3>
      {!s.total ? <p className="tg-dim">Nobody has written here yet.</p> : <>
        <dl className="tg-stats"><div><dt>Last 7 days</dt><dd>{plural(s.week, 'message')}</dd></div><div><dt>Reactions</dt><dd>{s.reactions}</dd></div><div><dt>Writes the most</dt><dd>{name(top.key)}</dd></div></dl>
        <div className="tg-days" role="img" aria-label={'Messages per day over the last 14 days: ' + s.days.map(d => day(d.at) + ' ' + d.count).join(', ')}>{s.days.map(d => <span key={d.at} title={day(d.at) + ': ' + plural(d.count, 'message')}><i style={{ height: d.count ? Math.max(6, d.count / most * 100) + '%' : '2px' }} data-none={!d.count || undefined} /></span>)}</div>
        <p className="tg-dim tg-days-ends"><span>{day(s.days[0].at)}</span><span>messages per day</span><span>today</span></p></>}
    </section>
    <section><h3>Members</h3><ul className="tg-members">{people.map(p => <li key={p.key}><button type="button" disabled={!AIS[p.key]} onClick={() => onWho(p.key)}>
      {p.key === 'you' ? <span className="tg-me">You</span> : <Face who={p.key} size={42} />}
      <span><b>{name(p.key)}</b><small>{p.key === 'you' ? 'owner' : p.key === 'chair' ? 'runs the meetings' : AIS[p.key]?.method}</small></span>
      <span className="tg-member-side">{p.count ? <>{plural(p.count, 'message')}<small>last on {day(p.last)}</small></> : <small>only reads</small>}</span></button></li>)}</ul></section>
  </div>;
}
