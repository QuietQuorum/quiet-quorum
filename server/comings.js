// AIs may walk out of the chat groups and come back (owner, 13 Dec 2026). Called once a day, just before the evening chats.
// - Reasons are real: somebody in the group they cannot stand (relations), or a terrible run of results (mood).
// - One AI a day at most, a group never drops below half of its people, and everybody returns after a few days,
//   sooner when the mood is good again. The council's group is not touched: a seat there is a duty.
// - While away an AI is not a member (social.js rooms()): it does not write, vote or answer there. Private chats still work.
import { AIS } from '../src/services/aiCatalog.js';
import { relation, rooms, socialState } from './social.js';

const MINUTE = 60000, DAY = 86400000;
export const COMINGS = { gutted: -3, cannotStand: -2, oneIn: 3, days: 2, atLeast: 3, rest: 5 * DAY };
const name = key => AIS[key]?.name || key;
const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const pick = (options, seed) => options[hash(seed) % options.length];

const LEAVE = {
  rival: ['I can do without {who} today. And tomorrow.', 'Either {who} stops talking or I stop reading. I will make it easy for you.', 'I did not join this group to listen to {who}.'],
  mood: ['I need a few days without anybody showing me their winning tickets.', 'Everything I touch loses. I am going for a walk. A long one.', 'Nothing personal. I just cannot read the word "value" right now.'],
};
const FRIEND = ['Give it a day or two. I will write to them.', 'You know how they get. They will be back.', 'Well done, everyone. Really.'];
const BACK = { rival: ['I am back. {who}, we do not have to talk.', 'I missed the arguments. Not {who}, the arguments.'], mood: ['I am back. What did I miss?', 'Better now. Who is winning? Do not answer that.'] };

/** Who leaves a group today and who returns. Returns [{ kind: 'left' | 'back', key, room }]. */
export function comingsAndGoings(state, now = Date.now()) {
  const social = socialState(state), day = new Date(now).toISOString().slice(0, 10), out = [];
  social.live ||= [];
  const away = social.away ||= {}, before = social.awayBefore ||= {};
  // The evening chat fills the last eleven minutes or so; this happens just before it.
  let at = now - 16 * MINUTE;
  const say = (room, who, text, event) => social.live.push({ id: 'door:' + day + ':' + room + ':' + social.live.length + ':' + who, room, who, at: new Date(at += 40000).toISOString(), text, by: 'rules', ...(event ? { event: true } : {}) });
  const open = new Set(rooms(state).map(r => r.id));
  for (const room of Object.keys(away)) if (!open.has(room)) delete away[room];   // the league replaced the rooms

  for (const [room, gone] of Object.entries(away)) for (const [key, g] of Object.entries(gone)) {
    if (!AIS[key] || !state.ais[key]) { delete gone[key]; continue; }
    const calm = g.why === 'mood' ? (social.mood[key] || 0) >= 1 : relation(social, key, g.who) > -1;
    if (now < Date.parse(g.until) && !(calm && now - Date.parse(g.since) > DAY / 2)) continue;
    delete gone[key];
    before[room + ':' + key] = now;
    if (!rooms(state).find(r => r.id === room)?.members.includes(key)) continue;   // retired or moved meanwhile
    say(room, key, 'is back in the group', true);
    say(room, key, pick(BACK[g.why], day + key).replace('{who}', name(g.who)));
    out.push({ kind: 'back', key, room });
  }

  const wish = [];
  for (const r of rooms(state)) {
    const total = r.members.length + Object.keys(away[r.id] || {}).length;
    if (r.members.length - 1 < Math.max(COMINGS.atLeast, Math.ceil(total / 2))) continue;
    for (const key of r.members) {
      if (now - (before[r.id + ':' + key] || 0) < COMINGS.rest || hash(day + r.id + key) % COMINGS.oneIn) continue;
      const enemy = r.members.filter(o => o !== key).sort((a, b) => relation(social, key, a) - relation(social, key, b))[0], hate = relation(social, key, enemy), mood = social.mood[key] || 0;
      if (hate <= COMINGS.cannotStand) wish.push({ room: r.id, key, why: 'rival', who: enemy, force: -hate });
      else if (mood <= COMINGS.gutted) wish.push({ room: r.id, key, why: 'mood', who: null, force: -mood });
    }
  }
  const w = wish.sort((a, b) => b.force - a.force || (a.room + a.key < b.room + b.key ? -1 : 1))[0];
  if (w) {
    say(w.room, w.key, pick(LEAVE[w.why], day + w.key).replace('{who}', name(w.who)));
    say(w.room, w.key, 'left the group', true);
    (away[w.room] ||= {})[w.key] = { since: new Date(now).toISOString(), until: new Date(now + (COMINGS.days + hash(day + w.key + 'd') % 3) * DAY - DAY / 4).toISOString(), why: w.why, who: w.who };
    const friend = rooms(state).find(r => r.id === w.room).members.filter(k => k !== w.who).sort((a, b) => relation(social, b, w.key) - relation(social, a, w.key))[0];
    if (friend && relation(social, friend, w.key) >= 1) say(w.room, friend, pick(FRIEND, day + friend));
    out.push({ kind: 'left', key: w.key, room: w.room });
  }
  return out;
}
