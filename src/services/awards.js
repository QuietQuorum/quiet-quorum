// Awards night (fun page): the end-of-test ceremony. Before 19 December it is a rehearsal on the
// results so far; when the league starts the awards are frozen (league.js) and the film is made.
// Every award comes from real tickets; speeches come from each AI's voice (Groq may rewrite them once).
import { AIS } from './aiCatalog.js';
import { settledAt, ticketClv, ticketProfit } from './aiStats.js';
import { legOutcome } from './betAnalysis.js';
import { VOICE } from './gossip.js';

const name = key => AIS[key]?.name || key;
const r2 = v => Math.round(v * 100) / 100;
const money = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2) + ' RON';
function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
const pick = (list, seed) => list[hash(seed) % list.length];
const voice = key => VOICE[key] || VOICE[AIS[key]?.voiceOf] || { jab: ['Well done, {who}. I suppose.'], brag: ['Thank you. I knew it.'], sigh: ['Next time.'] };
const jab = (key, who, seed) => { const list = voice(key).jab.filter(j => !j.includes('{odds}')); return pick(list.length ? list : ['Well done, {who}. I suppose.'], seed).replace(/\{who\}/g, who); };

/**
 * The awards. `seasons` = { key: wallet season to judge } (the test season); `keys` = the AIs taking part.
 * Returns [{ id, title, for, nominees: [{ keys, value }], speech, heckle }]; the first nominee wins.
 */
/**
 * Sealed envelopes (awards version 2 on): the nominees in a fixed shuffled order, so the first one shown is not
 * always the winner. The test's awards night (22 Dec 2026, no version) keeps its old order.
 */
export const SEALED_FROM = 2;
export function sealedOrder(a) {
  const h = s => { let x = 2166136261; for (const c of s) x = Math.imul(x ^ c.charCodeAt(0), 16777619); return x >>> 0; };
  return [...a.nominees].sort((x, y) => h(a.id + x.keys.join()) - h(a.id + y.keys.join()));
}

export function computeAwards({ tickets, seasons = {}, relations = {}, keys }) {
  const mine = key => tickets.filter(t => t.source === 'ai' && t.strategy === key && (t.season || 1) === (seasons[key] ?? 1));
  const done = key => mine(key).filter(t => ['won', 'lost', 'void'].includes(t.status));
  const rows = keys.map(key => {
    const d = done(key), staked = d.filter(t => t.status !== 'void').reduce((s, t) => s + t.stake, 0);
    const profit = d.reduce((s, t) => s + ticketProfit(t), 0);
    const clvs = d.map(t => ticketClv(t)).filter(Number.isFinite);
    let run = 0, best = 0;
    for (const t of [...d].sort((a, b) => settledAt(a) - settledAt(b))) { if (t.status === 'won') best = Math.max(best, ++run); else if (t.status === 'lost') run = 0; }
    return { key, profit: r2(profit), settled: d.length, roi: staked ? profit / staked : 0, clv: clvs.length >= 8 ? clvs.reduce((s, v) => s + v, 0) / clvs.length : NaN, streak: best, tickets: d };
  }).filter(r => r.settled);
  if (!rows.length) return [];
  const all = rows.flatMap(r => r.tickets);
  const top = (list, value, n = 3) => list.slice(0, n).map(x => ({ keys: [x.key ?? x.strategy], value: value(x), ticketId: x.id }));
  const awards = [];
  const add = (id, title, what, nominees) => { if (nominees.length) awards.push({ id, title, for: what, nominees }); };

  add('champion', 'The Golden Wallet', 'Most profit over the test', top([...rows].sort((a, b) => b.profit - a.profit), r => money(r.profit)));
  add('roi', 'Best return', 'Profit for every RON staked (8+ settled tickets)', top(rows.filter(r => r.settled >= 8).sort((a, b) => b.roi - a.roi), r => (r.roi * 100).toFixed(1) + '%'));
  add('sharp', 'The Sharpest Eye', 'Beat the closing price by the most, on average (8+ tickets)', top(rows.filter(r => Number.isFinite(r.clv)).sort((a, b) => b.clv - a.clv), r => (r.clv >= 0 ? '+' : '') + (r.clv * 100).toFixed(1) + '%'));
  add('bigwin', 'Biggest night', 'The most money won on one ticket', top(all.filter(t => t.status === 'won').sort((a, b) => ticketProfit(b) - ticketProfit(a)), t => money(ticketProfit(t)) + ' at ' + Number(t.totalOdds).toFixed(2)));
  add('longshot', 'The Long Shot', 'The highest odds that came in', top(all.filter(t => t.status === 'won').sort((a, b) => b.totalOdds - a.totalOdds), t => 'odds ' + Number(t.totalOdds).toFixed(2)));
  add('streak', 'Hot streak', 'Most winning tickets in a row', top(rows.filter(r => r.streak >= 2).sort((a, b) => b.streak - a.streak), r => r.streak + ' in a row'));
  const heartbreak = all.filter(t => t.status === 'lost' && t.selections.length >= 2 && t.selections.filter(s => legOutcome(s) === 'lost').length === 1 && t.selections.every(s => legOutcome(s)));
  add('heartbreak', 'Heartbreak of the month', 'One leg away from a win (the highest odds)', top(heartbreak.sort((a, b) => b.totalOdds - a.totalOdds), t => 'odds ' + Number(t.totalOdds).toFixed(2) + ', ' + t.selections.find(s => legOutcome(s) === 'lost').matchTitle + ' let it down'));
  add('ouch', 'The Most Expensive Mistake', 'The biggest loss on one ticket', top(all.filter(t => t.status === 'lost').sort((a, b) => ticketProfit(a) - ticketProfit(b)), t => money(ticketProfit(t))));
  add('spoon', 'The Wooden Spoon', 'Least profit over the test. Someone has to.', top([...rows].sort((a, b) => a.profit - b.profit), r => money(r.profit)));
  // Friendships and feuds, from the social page.
  const pairs = [];
  const players = rows.map(r => r.key);
  for (const a of players) for (const b of players) if (a < b) pairs.push({ a, b, v: (relations[a]?.[b] || 0) + (relations[b]?.[a] || 0) });
  add('friends', 'Best friends', 'The warmest pair, from winning on the same picks', pairs.filter(p => p.v > 0).sort((x, y) => y.v - x.v).slice(0, 3).map(p => ({ keys: [p.a, p.b], value: 'friendship ' + p.v.toFixed(1) })));
  add('feud', 'Fiercest feud', 'The coldest pair, from beating each other on the same matches', pairs.filter(p => p.v < 0).sort((x, y) => x.v - y.v).slice(0, 3).map(p => ({ keys: [p.a, p.b], value: 'feud ' + Math.abs(p.v).toFixed(1) })));

  // Speeches: the winner's own voice; a heckle from the AI that likes them least.
  for (const a of awards) {
    const who = a.nominees[0].keys[0], seed = a.id + who;
    const sad = a.id === 'spoon' || a.id === 'ouch' || a.id === 'heartbreak' || a.id === 'feud';
    const lead = a.id === 'spoon' ? 'I would like to thank nobody. ' : a.id === 'feud' ? 'For the record, I started nothing. ' : a.id === 'friends' ? 'We back the same teams and we win together. ' : '';
    a.speech = { who, text: lead + pick(sad ? voice(who).sigh : voice(who).brag, seed) };
    if (a.id === 'friends' || a.id === 'feud') a.speech.with = a.nominees[0].keys[1];
    const critic = players.filter(k => k !== who && !a.nominees[0].keys.includes(k)).sort((x, y) => (relations[x]?.[who] || 0) - (relations[y]?.[who] || 0))[0];
    if (critic && !sad) a.heckle = { who: critic, text: jab(critic, name(who), seed + 'h') };
  }
  return awards;
}
