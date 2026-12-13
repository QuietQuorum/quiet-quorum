// The council's room in the fun page's chats (the owner asked for it on 13 Dec 2026): the debate about the
// daily message to the owner, the bet itself as a card, RATIONMEAL's answer and the result. The owner can write there.
// Only what was written to the owner: a bet the council held back is mentioned, never shown (that stays on the council page).
import { AIS, COUNCIL_KEYS } from '../src/services/aiCatalog.js';
import { messagesOf, recordLine, sentRecord } from './messages.js';

export const COUNCIL_ROOM = 'council';
const list = xs => xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs.at(-1);

/** The room itself: the AIs that vote, plus RATIONMEAL, who bets the messages. */
export function councilRoom(state) {
  return { id: COUNCIL_ROOM, title: 'The council', icon: 'council', note: 'One bet a day at most, debated first. Write back: they answer.',
    empty: 'No message yet. The council decides after each morning sitting whether to write to you.',
    record: sentRecord(state), members: [...COUNCIL_KEYS, 'rationmeal'].filter(k => AIS[k] && state.ais[k]) };
}

/** What a speaker said about the latest bet sent to the owner, for a "why?" in this room. */
export function councilReason(state, key) {
  const m = messagesOf(state).find(x => x.verdict === 'sent');
  return (key === 'rationmeal' ? m?.rationmeal?.reason : m?.debate.find(l => l.who === key)?.text) || null;
}
/** Those who spoke in the latest debate. */
export const councilSpeakers = state => [...new Set((messagesOf(state).find(x => x.verdict === 'sent')?.debate || []).map(l => l.who).filter(k => k !== 'chair'))];

/** Puts what is new into the room. Every line has a fixed id, so nothing is written twice. Returns the number of new lines. */
export function postCouncil(state, social) {
  const have = new Map(social.live.map(m => [m.id, m]));
  let added = 0;
  // Messages that fell off the end of the long chat history are not brought back.
  const oldest = social.councilFrom || 0;
  const put = (id, at, who, text, extra = {}) => {
    if (have.has(id) || at <= oldest) return false;
    social.live.push({ id, room: COUNCIL_ROOM, who, at: new Date(at).toISOString(), text, by: 'rules', ...extra });
    added++; return true;
  };
  for (const m of [...messagesOf(state)].reverse()) {
    const at = Date.parse(m.at), id = 'council:' + m.id;
    if (m.verdict === 'silent') { put(id + ':0', at, 'chair', m.debate.at(-1)?.text || 'No message today.'); continue; }
    if (m.verdict === 'held') { put(id + ':0', at, 'chair', 'We had a bet on the table for you today and held it back: ' + m.yes + ' for, ' + m.no + ' against, weighted. No message is better than a doubtful one.'); continue; }
    const talk = m.debate.slice(0, -1), card = id + ':bet';
    talk.forEach((l, i) => put(id + ':' + i, at - (talk.length - i) * 40000, l.who, l.text));
    const bet = { legs: m.legs.map(l => ({ matchId: l.matchId, title: l.title, competition: l.competition, kickoff: l.kickoff, selection: l.selection, price: l.price, wait: l.verdict === 'wait' || undefined })),
      odds: m.odds, chance: m.chance, yes: m.yes, no: m.no, result: m.result?.status || null, scores: m.scores || null };
    const kind = m.legs.length === 1 ? 'A single' : m.legs.length === 2 ? 'A double' : 'A treble';
    if (put(card, at, 'chair', kind + ' at ' + m.odds.toFixed(2) + ': ' + list(m.legs.map(l => l.selection)), { bet })) {
      // The council's vote shows as thumbs on the card.
      const up = Object.keys(m.votes || {}).filter(k => m.votes[k] > 0), down = Object.keys(m.votes || {}).filter(k => m.votes[k] < 0);
      if (up.length || down.length) social.reacts[card] = { ...(up.length ? { like: up } : {}), ...(down.length ? { dislike: down } : {}) };
    } else if (have.has(card)) have.get(card).bet = bet;
    if (m.rationmeal) put(id + ':rationmeal', Math.max(at + 1000, Date.parse(m.rationmeal.at)), 'rationmeal', (m.rationmeal.decision === 'followed' ? 'I am in. ' : 'Not for me. ') + m.rationmeal.reason, { reply: card });
    if (m.result) {
      const scores = (m.scores || []).map((s, i) => s && s !== 'void' ? m.legs[i].title + ' ' + s : null).filter(Boolean).join(', ');
      const record = m.result.status !== 'void' && sentRecord(state, Date.parse(m.result.at));
      put(id + ':result', Math.max(at + 2000, Date.parse(m.result.at)), 'chair', (m.result.status === 'won' ? 'It came in at ' + (m.result.odds || m.odds).toFixed(2) + '.' : m.result.status === 'lost' ? 'It lost. Same stake next time, no chasing.' : 'Refunded: the matches did not count.') + (scores ? ' ' + scores + '.' : '') + (record ? ' Bets sent to you so far: ' + recordLine(record) + '.' : ''), { reply: card });
    }
  }
  return added;
}
