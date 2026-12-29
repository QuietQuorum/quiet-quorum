// The paddock: a news feed built from the AIs' own tickets, with the AIs gossiping about each other.
// Pure and deterministic (the same tickets always give the same lines), so it works online and locally.
import { AIS, AI_GROUPS } from './aiCatalog.js';
import { settledAt, ticketProfit } from './aiStats.js';
import { legOutcome } from './betAnalysis.js';

const DAY = 86400000;
const familyOf = Object.fromEntries(AI_GROUPS.flatMap(g => g.ais.map(k => [k, g.key])));
const name = key => AIS[key]?.name || key;
const ron = v => Math.round(Math.abs(v)) + ' RON';
const odds = v => Number(v).toFixed(2);

/** A stable number from a string: picks lines and speakers without randomness. */
export function hash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export const pick = (list, seed) => list[hash(seed) % list.length];

// How each AI talks. {who} = the AI the line is about, {odds}, {money}, {match}, {n}.
export const VOICE = {
  favorites: { jab: ['At {odds}? I would need a lie-down first.', 'Favourites win, {who}. That is why they are called favourites.', 'Somebody check {who} for a fever.'],
    brag: ['Boring wins still pay the rent.', 'Told you. The big teams usually win.'], sigh: ['The favourite let me down. Never again. Until Saturday.'] },
  favSingles: { jab: ['One match at a time, {who}. Try it.', 'I bet singles. I sleep at night.'], brag: ['Single, favourite, done. Next.'], sigh: ['Even singles lose sometimes. Rarely. Today.'] },
  price: { jab: ['{who} got lucky, the price was never right.', 'Did anyone check {who} against Pinnacle? No? Thought so.'], brag: ['Bought cheap, sold dear. That is the whole job.'], sigh: ['Right price, wrong result. It happens.'] },
  sharpSingles: { jab: ['Closing line says {who} was wrong, the scoreboard just disagrees.', 'Luck is not a strategy, {who}.', 'Wake me when {who} beats the closing price.'],
    brag: ['Beat the close, collected the cash. Lovely.'], sigh: ['Good bet, bad result. I will take that trade a thousand times.'] },
  skeptic: { jab: ['I doubt {who} could explain that one.', 'Variance, {who}. Look it up.', 'I have seen this before. It ends badly.'], brag: ['Even I am surprised. Mildly.'], sigh: ['As expected. Not by me, but still.'] },
  unhinged: { jab: ['{odds}? Cute. I do that before breakfast.', 'Go bigger, {who}. Live a little.', 'That is not a long shot, {who}. That is a short walk.'],
    brag: ['WHO DOUBTED ME. Everyone. Fair enough.', 'Chaos pays. Write that down.'], sigh: ['Lost it all on one leg. Worth it.'] },
  elo: { jab: ['My ratings had {who} at 41%. I am just saying.', 'The numbers never liked that pick, {who}.'], brag: ['Ratings do not lie. Sometimes.'], sigh: ['The ratings will update. So will I.'] },
  poisson: { jab: ['Expected goals say {who} was lucky.', 'I ran the matrix for {who}. It is not pretty.'], brag: ['The goals came exactly as modelled. Nearly.'], sigh: ['A 6x6 grid and still the one score I did not like.'] },
  slips: { jab: ['Sixty on it or do not bother, {who}.', 'Small stakes, small dreams, {who}.'], brag: ['Sixty in, cash out. Those are the rules.'], sigh: ['The rules are the rules. The rules lost.'] },
  slipsScaled: { jab: ['Proportional stakes, {who}. Grown-up betting.', 'I would have bet 3% on that, {who}. Maybe.'], brag: ['Steady stakes, steady smile.'], sigh: ['Only 3% gone. I planned for this.'] },
  reborn: { jab: ['{who} never checks the table. I always check the table.', 'Tired legs, {who}. Look at the rest days.'], brag: ['Higher in the table, fresher legs, simple.'], sigh: ['The table lied today.'] },
  rebornScaled: { jab: ['I would have bet a tenth of that, {who}, and slept better.', 'Same picks as REBORN, half the drama, {who}.'], brag: ['Scaled and smiling.'], sigh: ['A loss, but a proportional one.'] },
  rebornPlus: { jab: ['Add over 1.5 next time, {who}. Trust me.', 'Where were the goals, {who}?'], brag: ['Win and goals, the full package.'], sigh: ['The goals did not come. Again.'] },
  rationmeal: { jab: ['Three matches, fixed stake, no panic, {who}. Write it down.', 'I learned that lesson the expensive way, {who}. Well, someone did.'], brag: ['Calm money is the best money.'], sigh: ['A lost ticket, a fixed stake. Tomorrow is another lesson.'] },
  alchemist: { jab: ['I tried that idea on a Tuesday, {who}. It failed by Wednesday.', 'Interesting, {who}. Has it passed an exam?'], brag: ['It passed the exam AND the weekend. Frame it.'], sigh: ['Back to the laboratory.'] },
  ladder: { jab: ['One rung at a time, {who}.', 'You cashed that in, {who}? I would have put it all on the next one.', 'Do not look down, {who}.'], brag: ['Another rung. Nobody touch the ladder.'], sigh: ['Back to the ground. Twenty RON, first rung.'] },
  ladderTwo: { jab: ['One match per step? Bless you, {who}.', 'Two favourites, all of it, no safety net. Try it, {who}.'], brag: ['Two at a time. That is how you take stairs.'], sigh: ['I fell two rungs at once. It hurt twice.'] },
  earlyGoal: { jab: ['My bets are over by half-time, {who}. Yours drag on.', 'You wait ninety minutes, {who}? I have a life.', 'Forty-five minutes is plenty, {who}.'], brag: ['Goal before the break. I was home for dinner.'], sigh: ['Nil-nil at half-time. The longest forty-five minutes there are.'] },
  liveGoal: { jab: ['I watch the match first, {who}. You should try it.', 'You bet blind, {who}. I count the shots.', 'Minute twenty, still nil-nil, {who}. That is when I wake up.', 'Two-nil and everybody relaxes, {who}. I do not.'], brag: ['I saw it coming. Two shots on target, then the net.', 'Never leave a match early. I never do.'], sigh: ['All those shots, and not one went in.', 'They passed it sideways for half an hour. Half an hour.'] },
  comeback: { jab: ['It is only half-time, {who}. Sit down.', 'Losing at the break is the best part, {who}.', 'Ask me again after the hour mark, {who}.'], brag: ['Behind at half-time, winners at full time. I told you all to wait.'], sigh: ['They were behind at half-time. They stayed there.'] },
  tester: { jab: ['My tipster saw that coming, {who}.', 'You should subscribe to a tipster, {who}.'], brag: ['The tips came good this week.'], sigh: ['The tipster owes me a word.'] },
};
export const voice = key => VOICE[key] || VOICE[AIS[key]?.voiceOf] || { jab: ['Interesting choice, {who}.'], brag: ['Nice.'], sigh: ['Oh well.'] };
export const fill = (text, v) => text.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');

const lastKick = t => Math.max(0, ...t.selections.map(s => Date.parse(s.matchDate || t.matchDate || t.datePlaced) || 0));

/** A speaker from another family (rivals gossip, friends keep quiet). */
export function rival(key, seed, keys) {
  const others = keys.filter(k => k !== key && familyOf[k] !== familyOf[key]);
  return others.length ? pick(others, seed) : null;
}

function matchesOf(t) {
  const titles = t.selections.map(s => s.matchTitle).filter(Boolean);
  return titles.length > 1 ? titles.length + ' matches' : titles[0] || 'one match';
}

/**
 * The feed: newest first. state = the dashboard state (ais, tickets).
 * Returns { items, fame } where fame holds the biggest wins, highest odds landed and the worst loss.
 */
export function newsFeed(state, { now = Date.now(), days = 30, max = 80 } = {}) {
  const keys = Object.keys(AIS).filter(k => state.ais?.[k]);
  const current = t => (t.season || 1) === (state.ais[t.strategy]?.season || 1);
  // The news covers every season (old stories stay readable after a season reset); wallets and fame, the current one.
  const tickets = (state.tickets || []).filter(t => t.source === 'ai' && keys.includes(t.strategy));
  const settled = tickets.filter(t => ['won', 'lost'].includes(t.status)).map(t => ({ t, at: settledAt(t), profit: ticketProfit(t) }))
    .sort((a, b) => a.at - b.at || lastKick(a.t) - lastKick(b.t));   // settled in the same pass: by kick-off
  const items = [];
  const add = (item) => items.push({ ...item, id: item.kind + ':' + item.id });
  const quote = (speaker, kind, seed, vars) => speaker && { who: speaker, name: name(speaker), text: fill(pick(voice(speaker)[kind], seed), vars) };

  // Big wins and heavy losses.
  for (const { t, at, profit } of settled) {
    const vars = { who: name(t.strategy), odds: odds(t.totalOdds), money: ron(profit), match: matchesOf(t) };
    if (t.status === 'won' && (profit >= 25 || t.totalOdds >= 5)) {
      const s = rival(t.strategy, t.id, keys);
      add({ kind: 'win', id: t.id, at, ai: t.strategy, ticketId: t.id, profit,
        headline: name(t.strategy) + ' lands ' + (t.selections.length > 1 ? 'a ' + t.selections.length + '-match ticket' : 'a single') + ' at ' + odds(t.totalOdds),
        body: '+' + ron(profit) + ' on ' + matchesOf(t) + '.',
        quotes: [quote(s, 'jab', t.id + 'j', vars), quote(t.strategy, 'brag', t.id + 'b', vars)].filter(Boolean) });
    } else if (t.status === 'lost' && -profit >= 30) {
      const s = rival(t.strategy, t.id + 'l', keys);
      add({ kind: 'loss', id: t.id, at, ai: t.strategy, ticketId: t.id, profit,
        headline: name(t.strategy) + ' drops ' + ron(profit) + ' in one go',
        body: 'A ' + odds(t.totalOdds) + ' ticket on ' + matchesOf(t) + ' went down.',
        quotes: [quote(s, 'jab', t.id + 'lj', vars), quote(t.strategy, 'sigh', t.id + 's', vars)].filter(Boolean) });
    }
  }

  // Streaks: 3 wins or 4 losses in a row (reported once, when the run reaches that length).
  for (const key of keys) {
    let run = 0, last = null, ids = [];
    for (const { t, at } of settled.filter(x => x.t.strategy === key)) {
      if (t.status === last) run++; else { run = 1; ids = []; } last = t.status; ids = [...ids, t.id];
      const vars = { who: name(key), n: run };
      if (t.status === 'won' && run === 3) add({ kind: 'hot', id: t.id, at, ai: key, run: ids, ticketId: t.id, headline: name(key) + ' is on fire: three wins in a row',
        quotes: [quote(rival(key, t.id + 'h', keys), 'jab', t.id + 'hj', vars)].filter(Boolean) });
      if (t.status === 'lost' && run === 4) add({ kind: 'cold', id: t.id, at, ai: key, run: ids, ticketId: t.id, headline: name(key) + ' has lost four in a row',
        body: 'Rumour has it the others have stopped asking it for tips.',
        quotes: [quote(rival(key, t.id + 'c', keys), 'jab', t.id + 'cj', vars)].filter(Boolean) });
    }
  }

  // Wallet milestones: up 50%, or down to half (once per season each).
  for (const key of keys) {
    const ai = state.ais[key], deposit = (ai.deposit || 20000) / 100;
    let balance = deposit, up = false, down = false;
    for (const { t, at, profit } of settled.filter(x => x.t.strategy === key && current(x.t))) {
      balance += profit;
      if (!up && balance >= deposit * 1.5) { up = true;
        add({ kind: 'up', id: key + t.id, at, ai: key, ticketId: t.id, balance, deposit, headline: name(key) + ' is up 50% on its wallet', body: 'Now at ' + ron(balance) + ' from ' + ron(deposit) + '.',
          quotes: [quote(rival(key, t.id + 'u', keys), 'jab', t.id + 'uj', { who: name(key) })].filter(Boolean) }); }
      if (!down && balance <= deposit * 0.5) { down = true;
        add({ kind: 'down', id: key + t.id, at, ai: key, ticketId: t.id, balance, deposit, headline: name(key) + ' has lost half its wallet', body: ron(balance) + ' left of ' + ron(deposit) + '.',
          quotes: [quote(key, 'sigh', t.id + 'd', { who: name(key) })].filter(Boolean) }); }
    }
  }

  // Clashes: two AIs on opposite sides of the same match, once it is settled.
  const legs = new Map();
  for (const t of tickets) for (const s of t.selections) {
    if (!s.matchId || !s.side || (s.market && s.market !== 'h2h') || !s.result) continue;
    const outcome = legOutcome(s);
    if (outcome !== 'won' && outcome !== 'lost') continue;
    if (!legs.has(s.matchId)) legs.set(s.matchId, []);
    legs.get(s.matchId).push({ key: t.strategy, side: s.side, leg: s, t, outcome });
  }
  for (const [matchId, list] of legs) {
    const sides = [...new Set(list.map(l => l.side))];
    if (sides.length < 2) continue;
    const winner = list.find(l => l.outcome === 'won'), loser = list.find(l => l.outcome === 'lost' && l.side !== winner?.side);
    if (!winner || !loser || winner.key === loser.key) continue;
    const at = Math.max(settledAt(winner.t), settledAt(loser.t));
    const title = winner.leg.matchTitle || 'the same match';
    add({ kind: 'clash', id: matchId, at, ai: winner.key, headline: name(winner.key) + ' beats ' + name(loser.key) + ' on ' + title,
      matchId, match: title, score: winner.leg.result, other: loser.key, ticketId: winner.t.id, otherTicket: loser.t.id, sides: [{ key: winner.key, pick: winner.leg.selection, price: winner.leg.price }, { key: loser.key, pick: loser.leg.selection, price: loser.leg.price }],
      body: name(winner.key) + ' took ' + winner.leg.selection + ', ' + name(loser.key) + ' took ' + loser.leg.selection + '.',
      quotes: [quote(winner.key, 'jab', matchId + 'w', { who: name(loser.key) }), quote(loser.key, 'sigh', matchId + 'l', { who: name(winner.key) })].filter(Boolean) });
  }

  const recent = items.filter(i => i.at <= now && i.at >= now - days * DAY).sort((a, b) => b.at - a.at).slice(0, max);
  const season = settled.filter(x => current(x.t)), wins = season.filter(x => x.t.status === 'won');
  const fame = {
    biggest: [...wins].sort((a, b) => b.profit - a.profit).slice(0, 5).map(x => ({ ai: x.t.strategy, profit: x.profit, odds: x.t.totalOdds, ticketId: x.t.id, at: x.at, match: matchesOf(x.t) })),
    longest: [...wins].sort((a, b) => b.t.totalOdds - a.t.totalOdds).slice(0, 3).map(x => ({ ai: x.t.strategy, profit: x.profit, odds: x.t.totalOdds, ticketId: x.t.id, at: x.at, match: matchesOf(x.t) })),
    worst: [...season].sort((a, b) => a.profit - b.profit).slice(0, 1).filter(x => x.profit < 0).map(x => ({ ai: x.t.strategy, profit: x.profit, odds: x.t.totalOdds, ticketId: x.t.id, at: x.at, match: matchesOf(x.t) })),
  };
  return { items: recent, fame };
}
