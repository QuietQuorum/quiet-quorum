// The council's messages to the owner (hidden, council page only). After each morning sitting the
// AIs debate whether to write to him, with a bet of the kind the council backs for a person: the
// owner's own rules from the review of his tickets (11 Dec 2026): 1 to 3 matches, total odds 2.00 to
// 3.00, favourites only, a fixed stake, no cash-out. At most one message a day, and only from
// picks the chair did not skip ("back" first; "wait" = still waiting for the line-ups) that kick off
// at least two hours later, so there is time to place it.
// The owner chose to get the full bet on his phone too (ntfy is not encrypted).
// RATIONMEAL (server/ai/rationmeal.js) bets every message it agrees with.
import { AIS } from '../src/services/aiCatalog.js';
import { families } from './council.js';

// Same shape as daily.js dailyState (not imported: daily.js is server-only and the simulator runs this in the browser).
const dailyState = state => { state.daily ||= { deposit: 20000, meetings: [], ai: {} }; state.daily.meetings ||= []; return state.daily; };

const MIN = 60000, HOUR = 60 * MIN;

export const MESSAGE = {
  minLegs: 1, maxLegs: 3, minOdds: 2.00, maxOdds: 3.00, target: 2.40,
  minLegPrice: 1.20, maxLegPrice: 2.20,   // favourites only: no underdog, no draw
  lead: 2 * HOUR,                         // time to place it before the first kick-off
  minFor: 3,                              // families in favour of sending (two AIs of one family are one voice)
  ratio: 1.5,                             // weighted voices for, at least 1.5 x against
  minValue: -0.05,                        // the council's chance x odds - 1
  keep: 40,
};

const pct = v => Math.round(v * 100) + '%';
const r2 = v => Math.round(v * 100) / 100;
const r4 = v => Math.round(v * 10000) / 10000;
const name = key => AIS[key]?.name || key;
const list = xs => xs.length <= 1 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs.at(-1);

export function messagesOf(state) {
  const d = dailyState(state);
  d.messages ||= [];
  return d.messages;
}

/** Every bet sent to the owner and how it ended. Kept for good: the messages themselves are dropped after a while. */
function sentBets(state) {
  const d = dailyState(state);
  d.sentBets ||= [];
  for (const m of [...messagesOf(state)].reverse()) if (m.verdict === 'sent' && m.result && !d.sentBets.some(b => b.id === m.id))
    d.sentBets.push({ id: m.id, at: m.result.at, status: m.result.status, odds: m.result.odds || m.odds, chance: m.chance });
  return d.sentBets;
}

/** The win rate of the bets sent to the owner (refunds left out), or null before the first result. expected = wins our own chances promised; needed = win rate that breaks even. */
export function sentRecord(state, until = Infinity) {
  const done = sentBets(state).filter(b => b.status !== 'void' && Date.parse(b.at) <= until), n = done.length;
  if (!n) return null;
  const won = done.filter(b => b.status === 'won'), expected = done.reduce((s, b) => s + b.chance, 0);
  return { n, won: won.length, rate: r4(won.length / n), expected: r2(expected), chance: r4(expected / n), needed: r4(n / done.reduce((s, b) => s + b.odds, 0)),
    units: r2(won.reduce((s, b) => s + b.odds - 1, 0) - (n - won.length)) };
}
export const recordLine = r => r.won + ' of ' + r.n + ' won (' + pct(r.rate) + ')';
/** Below this many results a win rate says more about luck than about the council. */
export const ENOUGH = 30;

/** The best 1-3 pick combination at total odds 2.00-3.00 (shorter is preferred). */
export function bestCombo(picks, rule = MESSAGE) {
  let best = null, bestScore = -Infinity;
  const walk = (legs, start) => {
    const odds = legs.reduce((x, l) => x * l.price, 1);
    if (odds > rule.maxOdds) return;
    if (legs.length >= rule.minLegs && odds >= rule.minOdds) {
      const score = legs.reduce((s, l) => s + Math.log(l.chance * l.price) + (l.verdict === 'back' ? 0.05 : 0), 0) - 0.3 * Math.abs(Math.log(odds / rule.target)) - 0.04 * (legs.length - 1);
      if (score > bestScore) { best = legs; bestScore = score; }
    }
    if (legs.length === rule.maxLegs) return;
    for (let i = start; i < picks.length; i++) walk([...legs, picks[i]], i + 1);
  };
  walk([], 0);
  return best;
}

/** Each AI's stance on sending these legs: for if it backs one and opposes none, against if it opposes any. */
function stances(legs, members) {
  const weight = Object.fromEntries(members.filter(m => !m.muted).map(m => [m.key, m.weight]));
  const out = new Map();
  for (const l of legs) for (const o of l.opinions || []) {
    if (!(o.key in weight)) continue;
    const s = out.get(o.key) || { key: o.key, weight: weight[o.key], for: [], against: [] };
    (o.vote > 0 ? s.for : s.against).push({ leg: l, why: o.why });
    out.set(o.key, s);
  }
  return [...out.values()].map(s => ({ ...s, vote: s.against.length ? -1 : s.for.length ? 1 : 0 }));
}

/**
 * After the morning sitting: debate one message to the owner and record it ('sent', 'held' or
 * 'silent'). Returns the message, or null when this sitting already has one.
 */
export function composeMessage(state, meeting, { now = Date.now() } = {}) {
  const messages = messagesOf(state);
  if (!meeting || messages.some(m => m.day === meeting.day)) return null;
  const base = { id: crypto.randomUUID(), day: meeting.day, at: new Date(now).toISOString() };
  const usable = meeting.picks.filter(p => ['back', 'wait'].includes(p.verdict) && Date.parse(p.kickoff) - now >= MESSAGE.lead &&
    p.price >= MESSAGE.minLegPrice && p.price <= MESSAGE.maxLegPrice);
  const combo = bestCombo(usable);
  const keep = m => { messages.unshift(m); messages.splice(MESSAGE.keep); return m; };
  if (!combo) {
    return keep({ ...base, verdict: 'silent', debate: [{ who: 'chair', text: usable.length
      ? 'Our backed favourites do not make a ticket of 1 to 3 matches at odds 2.00 to 3.00 today. We stay quiet: no message is better than a bad one.'
      : 'Nothing we backed this morning is a favourite kicking off late enough for the owner to place it. No message today.' }] });
  }
  const legs = combo.map(p => ({ pickId: p.id, matchId: p.matchId, title: p.title, competition: p.competition, kickoff: p.kickoff, side: p.side,
    selection: p.selection, price: p.price, bookmaker: p.bookmaker, chance: p.chance, fair: p.fair, verdict: p.verdict }));
  const odds = r2(legs.reduce((x, l) => x * l.price, 1));
  const chance = legs.reduce((x, l) => x * l.chance, 1), value = chance * odds - 1;
  const views = stances(combo, meeting.members);
  const yes = views.filter(v => v.vote > 0), no = views.filter(v => v.vote < 0);
  const wYes = yes.reduce((s, v) => s + v.weight, 0), wNo = no.reduce((s, v) => s + v.weight, 0);
  const send = families(yes) >= MESSAGE.minFor && wYes >= MESSAGE.ratio * wNo && value > MESSAGE.minValue;

  // The debate: the proposal, the strongest voices on each side, the vote.
  const title = legs.length === 1 ? 'a single' : legs.length === 2 ? 'a double' : 'a treble';
  const debate = [{ who: 'chair', text: 'Shall we write to the owner today? The proposal: ' + title + ', ' + list(legs.map(l => l.selection + ' at ' + l.price.toFixed(2))) +
    ', total odds ' + odds.toFixed(2) + '. By our own numbers it comes in about ' + pct(chance) + ' of the time.' }];
  const speak = (vs, side) => [...vs].sort((a, b) => b.weight - a.weight).slice(0, side > 0 ? 3 : 2).forEach(v => {
    const said = (side > 0 ? v.for : v.against)[0];
    debate.push({ who: v.key, text: (legs.length > 1 ? said.leg.selection + ': ' : '') + said.why, ...(side < 0 ? { mood: 'against' } : {}) });
  });
  speak(yes, 1); speak(no, -1);
  if (legs.length > 1) debate.push({ who: 'rebornScaled', text: (legs.length === 3 ? 'Three matches, the most we ever send him.' : 'Two matches, well inside our limit of three.') + ' Short tickets were the part of his record that worked.' });
  const record = sentRecord(state);
  if (record) debate.push({ who: 'chair', text: 'Our record with the owner so far: ' + recordLine(record) + '. Our own chances promised ' + pct(record.chance) + '. ' +
    (record.n < ENOUGH ? 'Too few bets to prove anything, good or bad.' : record.rate < record.needed ? 'That is below the ' + pct(record.needed) + ' these odds need. We should be humble today.' : 'That is above the ' + pct(record.needed) + ' these odds need.') });
  debate.push({ who: 'chair', text: send
    ? 'Weighted vote ' + r2(wYes) + ' for, ' + r2(wNo) + ' against. Sent. Same stake as always, and no cash-out: decide before kick-off, then leave it.'
    : 'Weighted vote ' + r2(wYes) + ' for, ' + r2(wNo) + ' against. ' + (families(yes) < MESSAGE.minFor ? 'Too few of us back it.' : value <= MESSAGE.minValue ? 'The price is too short for what we think.' : 'Too many doubts.') + ' We hold it.' });
  return keep({ ...base, verdict: send ? 'sent' : 'held', legs, odds, chance: r4(chance), value: r4(value), yes: r2(wYes), no: r2(wNo),
    votes: Object.fromEntries(views.filter(v => v.vote).map(v => [v.key, v.vote])), debate, result: null });
}

/** The phone text: the full bet, as the owner asked. Romanian time. */
export function messageText(m, record = null) {
  const t = iso => new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Bucharest' });
  return [
    (m.legs.length === 1 ? 'A single' : m.legs.length === 2 ? 'A double' : 'A treble') + ' the council backs, total odds about ' + m.odds.toFixed(2) + ':',
    ...m.legs.map(l => '- ' + l.selection + ' to win, ' + l.title + ', ' + t(l.kickoff) + ', about ' + l.price.toFixed(2)),
    'Council chance about ' + pct(m.chance) + '. Weighted vote ' + m.yes + ' for, ' + m.no + ' against.',
    ...(m.legs.some(l => l.verdict === 'wait') ? ['Line-ups were not out yet for ' + list(m.legs.filter(l => l.verdict === 'wait').map(l => l.selection)) + ': check them before you bet.'] : []),
    ...(record ? ['Bets sent to you so far: ' + recordLine(record) + '.'] : []),
    'Your usual fixed stake. Decide before kick-off, no cash-out. Skip it if the price at your bookmaker is much lower.',
  ].join('\n');
}

/** Each sent message gets its result once its matches are known (from the sitting's own record). */
export function messageResults(state, now = Date.now()) {
  const picks = new Map(dailyState(state).meetings.flatMap(m => m.picks).map(p => [p.id, p]));
  for (const m of messagesOf(state)) {
    if (m.verdict !== 'sent' && m.verdict !== 'held' || m.result) continue;
    const res = m.legs.map(l => picks.get(l.pickId)?.result);
    if (res.some(r => r && !r.void && !r.won)) m.result = { status: 'lost', at: new Date(now).toISOString() };
    else if (res.every(r => r)) {
      const live = m.legs.filter((l, i) => !res[i].void);
      m.result = live.length ? { status: 'won', odds: r2(live.reduce((x, l) => x * l.price, 1)), at: new Date(now).toISOString() } : { status: 'void', at: new Date(now).toISOString() };
    }
    if (m.result) m.scores = res.map(r => r?.score || (r?.void ? 'void' : null));
  }
  sentBets(state);
}
