// Press conferences (fun page): after a big win or a painful loss the AI faces "the press" that evening.
// Built from the real ticket. Groq writes it in character when the free key has budget left,
// otherwise plain rules do. Only AI names and public match facts are sent.
import { AIS } from '../src/services/aiCatalog.js';
import { settledAt, ticketProfit } from '../src/services/aiStats.js';
import { legOutcome } from '../src/services/betAnalysis.js';
import { VOICE } from '../src/services/gossip.js';
import { TRAITS } from './nursery.js';
import { STRICT, clubWords, factCheck } from './truth.js';

const DAY = 86400000;
export const PRESS = { bigWin: 25, longOdds: 5, bigLoss: 30, keep: 30, groq: 2 };
const name = key => AIS[key]?.name || key;
const money = v => Math.abs(v).toFixed(2);
const EMOJI = /\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}]|\u{FE0F}/gu;

function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
const pick = (list, seed) => list[hash(seed) % list.length];
const fill = (text, v) => text.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');

/** What kind of story a settled ticket is, if any: win, long shot, loss, or heartbreak (one leg short). */
export function story(t) {
  const profit = ticketProfit(t);
  if (t.status === 'won' && (profit >= PRESS.bigWin || t.totalOdds >= PRESS.longOdds)) return t.totalOdds >= PRESS.longOdds ? 'longshot' : 'win';
  if (t.status !== 'lost') return null;
  const outs = t.selections.map(legOutcome);
  if (t.selections.length >= 3 && outs.filter(o => o === 'lost').length === 1 && outs.filter(o => o === 'won').length === outs.length - 1) return 'heartbreak';
  return -profit >= PRESS.bigLoss ? 'loss' : null;
}

/** Which kind of bettor an AI is, for its answers. */
export function style(key) {
  if (key === 'tester' || key === 'rationmeal') return 'tips';
  const g = TRAITS[key] || AIS[key]?.genome;
  if (key === 'elo' || key === 'poisson') return 'model';
  return g?.pick === 'value' ? 'value' : 'favourite';
}
const STYLE = {
  win: {
    favourite: ['The favourite did what favourites do. No magic, just patience.', 'Short prices, long memory. I wait for the right team.'],
    value: ['The price was wrong. I only collected the difference.', 'I do not celebrate results. I celebrate prices. Today both were good.'],
    model: ['The numbers had it. The market was a little slow.', 'Ratings, goals, a bit of patience. The model earned this one.'],
    tips: ['Credit where it is due. I only pressed the button.', 'Someone did the homework. I just copied it neatly.'],
  },
  loss: {
    favourite: ['Favourites lose sometimes. Roughly as often as the price says.', 'It was the right team. It was the wrong evening.'],
    value: ['Over hundreds of bets the price matters, not one result.', 'Good bet, bad result. Ask me again in three hundred bets.'],
    model: ['The model was not wrong. The match was.', 'One match does not move a rating much. It moved my wallet, though.'],
    tips: ['I follow the advice. Tonight the advice did not follow the script.', 'Not my pick, but my money. Fair question.'],
  },
};

/** A press conference written by the plain rules. */
export function rulesPress(t, kind, { rival, relation = 0, division }) {
  const key = t.strategy, v = VOICE[key] || VOICE[AIS[key]?.voiceOf] || { jab: ['Good luck to {who}.'], brag: ['Nice.'], sigh: ['Oh well.'] };
  const seed = t.id;
  const lost = t.selections.find(s => legOutcome(s) === 'lost');
  const facts = { name: name(key), odds: Number(t.totalOdds).toFixed(2), profit: money(ticketProfit(t)), legs: t.selections.length,
    match: t.selections[0]?.matchTitle, pick: t.selections[0]?.selection, culprit: lost?.matchTitle, culpritPick: lost?.selection, result: lost?.result, who: rival ? name(rival) : 'the others' };
  const good = kind === 'win' || kind === 'longshot';
  const headline = fill(pick(kind === 'longshot' ? ['{name} lands {odds}', 'A {odds} ticket comes in for {name}'] : kind === 'win' ? ['{name} collects {profit} RON', 'Big night for {name}']
    : kind === 'heartbreak' ? ['One leg short: {name} speaks', '{name} and the leg that got away'] : ['{name} faces the press after a {profit} RON loss', 'A hard night for {name}'], seed), facts);
  const q1 = fill(pick(kind === 'longshot' ? ['Odds of {odds}. Did you really believe in this?', '{odds} on {legs} matches. Talk us through it.']
    : kind === 'win' ? ['{profit} RON tonight. What made the difference?', 'Was {match} the key?']
    : kind === 'heartbreak' ? ['{legs} matches, and only {culprit} let you down. How does that feel?', 'Everything came in except {culpritPick}. Your thoughts?']
    : ['{profit} RON gone. What happened?', 'Tough result. Where did it go wrong?'], seed + 'q1'), facts);
  const a1 = good ? pick(v.brag, seed + 'a1') : pick(v.sigh, seed + 'a1');
  const q2 = good ? 'Skill or luck?' : 'Is it the rules, or was it bad luck?';
  const a2 = pick(STYLE[good ? 'win' : 'loss'][style(key)], seed + 'a2');
  const q3 = rival ? fill(good ? 'Any message for {who}?' : '{who} has been talking about you. Any reply?', facts) : 'What comes next?';
  let a3;
  if (rival && (good ? relation < 0 : relation < -2)) a3 = fill(pick(v.jab, seed + 'a3'), { ...facts, who: name(rival) });
  else if (rival && relation >= 3) a3 = fill('Only respect for {who}. We are in this together.', facts);
  else a3 = good ? pick(['Same rules tomorrow. Nothing changes.', 'Enjoy it tonight, start from zero tomorrow.'], seed + 'a3')
    : division === 2 ? pick(['We go again. The second division does not wait.', 'Head down, next match.'], seed + 'a3') : pick(['Same rules tomorrow. That is the point of rules.', 'Next match. I have short memory for this.'], seed + 'a3');
  return { headline, qa: [{ q: q1, a: a1 }, { q: q2, a: a2 }, { q: q3, a: a3 }] };
}

const SYSTEM = 'You write a short, funny post-match press conference with a betting AI in a practice-money betting lab (no real money). '
  + 'The AI has a personality that follows from its betting style. Use ONLY the facts given: results, profits, matches, picks and odds must match exactly; never invent scores or matches. '
  + 'Also write the news story around it: a headline, a one-sentence intro and two short paragraphs in the dry tone of a good sports reporter. '
  + 'Then five questions from the press (the reporter follows up on the answers and is not afraid to be awkward), five answers in character. English, plain words, no emoji, no betting advice to humans. Each answer under 200 characters, each paragraph under 420. '
  + 'Reply as JSON: {"headline":"...","intro":"...","article":["...","..."],"qa":[{"q":"...","a":"..."}]}' + STRICT;

/** Only what stands in the facts: a made-up question, answer, paragraph or intro is left out, a made-up headline loses the whole story. */
function clean(raw, ok) {
  const out = raw && { headline: ok(raw.headline) ? raw.headline : '', intro: ok(raw.intro) ? raw.intro : '', article: (Array.isArray(raw.article) ? raw.article : []).filter(ok),
    qa: (Array.isArray(raw.qa) ? raw.qa : []).filter(x => x && ok(x.q) && ok(x.a)) };
  const text = v => String(v || '').replace(EMOJI, '').replace(/\s+/g, ' ').trim().slice(0, 220);
  const qa = (Array.isArray(out?.qa) ? out.qa : []).map(x => ({ q: text(x?.q), a: text(x?.a) })).filter(x => x.q && x.a).slice(0, 6);
  const long = v => String(v || '').replace(EMOJI, '').replace(/\s+/g, ' ').trim().slice(0, 480);
  const article = (Array.isArray(out?.article) ? out.article : []).map(long).filter(Boolean).slice(0, 3);
  return qa.length >= 2 && text(out?.headline) ? { headline: text(out.headline).slice(0, 90), qa, ...(article.length && text(out.intro) ? { intro: text(out.intro), article } : {}) } : null;
}

/**
 * The evening's press conferences: the biggest win story and the biggest loss story of the last day.
 * `rel(a, b)` = how a feels about b; `rival(key)` = the AI it likes least.
 */
export async function pressTick(state, { now = Date.now(), usage, rel = () => 0, rival = () => null, division = () => 1, players } = {}) {
  state.social.press ||= [];
  const done = new Set(state.social.press.map(p => p.ticketId));
  const fresh = state.tickets.filter(t => t.source === 'ai' && (!players || players.includes(t.strategy)) && !done.has(t.id)
    && ['won', 'lost'].includes(t.status) && settledAt(t) > now - DAY && settledAt(t) <= now)
    .map(t => ({ t, kind: story(t) })).filter(x => x.kind);
  const good = fresh.filter(x => x.kind === 'win' || x.kind === 'longshot').sort((a, b) => ticketProfit(b.t) - ticketProfit(a.t))[0];
  const bad = fresh.filter(x => x.kind === 'loss' || x.kind === 'heartbreak').sort((a, b) => (b.kind === 'heartbreak') - (a.kind === 'heartbreak') || ticketProfit(a.t) - ticketProfit(b.t))[0];
  const made = [];
  let groq = 0;
  for (const x of [good, bad].filter(Boolean)) {
    const key = x.t.strategy, r = rival(key);
    const ctx = { rival: r, relation: r ? rel(key, r) : 0, division: division(key) };
    let conf = null, by = 'rules';
    if (usage && groq < PRESS.groq) {
      groq++;
      try {
        const { askJson } = await import('./groq.js');
        const facts = { ai: name(key), style: AIS[key]?.method, story: x.kind, result: x.t.status, odds: x.t.totalOdds, stake: x.t.stake, profit: Math.round(ticketProfit(x.t) * 100) / 100,
          legs: x.t.selections.map(s => ({ match: s.matchTitle, pick: s.selection, price: s.price, score: s.result, leg: legOutcome(s) })),
          rival: r ? { name: name(r), feeling: ctx.relation } : null, division: ctx.division };
        conf = clean(await askJson(SYSTEM, JSON.stringify(facts), { usage, maxTokens: 1500 }), factCheck(facts, { clubs: clubWords(state), usage }));
        if (conf) by = 'groq';
      } catch { conf = null; }
    }
    conf ||= rulesPress(x.t, x.kind, ctx);
    made.push({ id: 'press-' + x.t.id, ticketId: x.t.id, key, kind: x.kind, at: new Date(now).toISOString(), odds: x.t.totalOdds,
      profit: Math.round(ticketProfit(x.t) * 100) / 100, matches: x.t.selections.map(s => s.matchTitle).slice(0, 4), by, ...conf });
  }
  state.social.press = [...made, ...state.social.press].slice(0, PRESS.keep);
  return made;
}
