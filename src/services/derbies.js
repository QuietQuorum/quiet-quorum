// Derby days (fun page): a match where AIs back different outcomes. Built from their real tickets,
// so it is worked out here in the page. Pre-match trash talk and post-match lines come from each AI's voice.
import { AIS } from './aiCatalog.js';
import { legOutcome } from './betAnalysis.js';
import { VOICE } from './gossip.js';

const DAY = 86400000;
const name = key => AIS[key]?.name || key;
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
const pick = (list, seed) => list[hash(seed) % list.length];
const voice = key => VOICE[key] || VOICE[AIS[key]?.voiceOf] || { jab: ['Good luck, {who}. You will need it.'], brag: ['Told you.'], sigh: ['Fair play.'] };


const BAD = ['{pick}? Of course you did, {who}. See you at full time.', 'I have waited all week for this one, {who}.', 'When this is over, {who}, I expect an apology in the group chat.', 'Enjoy the next ninety minutes, {who}. They are your last happy ones.'];
const NEEDLE = ['{pick}, {who}? Bold. Wrong, but bold.', 'See you at full time, {who}.', 'Somebody here is about to pay for my dinner, {who}.', 'No hard feelings, {who}. Yet.'];
const WARM = ['Good luck, {who}. Only one of us buys the drinks tonight.', 'Friends on every other day, {who}. Not this one.', 'May the better pick win, {who}. It is mine.'];

/** The outcome a leg backs, comparable across AIs: h2h side, or totals side and line. */
function outcome(leg) {
  if ((leg.market || 'h2h') === 'h2h') return { group: 'h2h', id: 'h2h:' + leg.selection, label: leg.selection === 'Draw' ? 'The draw' : leg.selection };
  if (leg.market === 'total') return { group: 'total:' + leg.line, id: 'total:' + leg.side + ':' + leg.line, label: (leg.side === 'over' ? 'over ' : 'under ') + leg.line + ' goals' };
  return null;
}

/**
 * Every derby from three days back to three days ahead. `relations[a][b]` = how a feels about b.
 * Each derby: the match, the camps (who backs what), the heat, and (once played) the winning camp.
 */
export function derbies(tickets, { now = Date.now(), relations = {}, keys } = {}) {
  const rel = (a, b) => relations[a]?.[b] || 0;
  const byMatch = new Map();
  for (const t of tickets) {
    if (t.source !== 'ai' || (keys && !keys.includes(t.strategy))) continue;
    for (const leg of t.selections || []) {
      const kickoff = Date.parse(leg.matchDate);
      if (!leg.matchId || !(kickoff > now - 3 * DAY && kickoff < now + 3 * DAY)) continue;
      const o = outcome(leg);
      if (!o) continue;
      if (!byMatch.has(leg.matchId)) byMatch.set(leg.matchId, { matchId: leg.matchId, title: leg.matchTitle, competition: leg.competition, kickoff, groups: new Map() });
      const m = byMatch.get(leg.matchId);
      if (!m.groups.has(o.group)) m.groups.set(o.group, new Map());
      const camps = m.groups.get(o.group);
      if (!camps.has(o.id)) camps.set(o.id, { id: o.id, label: o.label, members: [], result: null });
      const camp = camps.get(o.id);
      if (!camp.members.some(x => x.key === t.strategy)) camp.members.push({ key: t.strategy, price: leg.price, stake: t.stake, ticketId: t.id });
      camp.result ||= legOutcome(leg);
      if (leg.result) m.score = leg.result;
    }
  }
  const out = [];
  for (const m of byMatch.values()) {
    // The market where the AIs disagree most; a match can only be one derby.
    const split = [...m.groups.values()].map(c => [...c.values()]).filter(c => c.length >= 2).sort((a, b) => b.length - a.length || count(b) - count(a))[0];
    if (!split) continue;
    let heat = 0, pairs = 0, worst = null;
    for (const a of split) for (const b of split) if (a !== b) for (const x of a.members) for (const y of b.members) {
      const v = rel(x.key, y.key); heat += v; pairs++;
      if (!worst || v < worst.v) worst = { from: x.key, to: y.key, v };
    }
    const mood = pairs ? heat / pairs : 0;
    const winner = split.find(c => c.result === 'won') || null;
    const played = split.some(c => c.result);
    const seed = m.matchId;
    // Before kick-off: a line that fits how the two feel about each other.
    const theirs = worst && split.find(c => c.members.some(x => x.key === worst.to))?.label;
    const lines = !worst ? [] : worst.v <= -3 ? BAD : worst.v >= 2 ? WARM : NEEDLE;
    const pre = worst ? { who: worst.from, text: pick(lines, seed + 'pre').replace(/\{who\}/g, name(worst.to)).replace(/\{pick\}/g, theirs || 'that') } : null;
    const after = [];
    if (winner) {
      const top = winner.members[0], loser = split.find(c => c !== winner)?.members[0];
      after.push({ who: top.key, text: pick(voice(top.key).brag, seed + 'won') });
      if (loser) after.push({ who: loser.key, text: pick(voice(loser.key).sigh, seed + 'lost') });
    }
    out.push({ ...m, groups: undefined, camps: split.map(c => ({ ...c, members: c.members })), heat: Math.round(mood * 10) / 10,
      label: mood <= -3 ? 'Bad blood' : mood < -0.5 ? 'Needle match' : mood >= 3 ? 'Friendly' : 'Derby', played, winner: winner?.id || null, pre, after });
  }
  return out.sort((a, b) => (a.played - b.played) || (a.played ? b.kickoff - a.kickoff : a.kickoff - b.kickoff));
}
const count = camps => camps.reduce((s, c) => s + c.members.length, 0);
