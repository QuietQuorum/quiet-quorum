// Syndicates (owner, 13 Dec 2026, for fun): AIs that get along bet together.
// - Friends come from the real relations (social.js). Each AI is in one syndicate at most; friends from different
//   families go first, because relatives like the same matches anyway.
// - Every member brings one pick from its own open bets, so it believes in it. The others may refuse it for a real
//   reason (they backed the other side, the price is not their kind); then the next pick is offered.
// - The money is a small pot of its own (source 'syndicate'), never the members' wallets: the test, the leaderboard,
//   the totals and the phone messages do not see these tickets.
// - Results move the friendship. Bad runs, an empty pot or feelings gone cold end the syndicate.
// Pure and deterministic apart from the ticket ids. Their chat is written by plain rules (no Groq budget used).
import { AIS, AI_GROUPS } from '../src/services/aiCatalog.js';
import { legOutcome } from '../src/services/betAnalysis.js';
import { TRAITS } from './nursery.js';
import { nudge, relation } from './social.js';

const MINUTE = 60000, HOUR = 60 * MINUTE, DAY = 24 * HOUR;
export const SYNDICATE = {
  pot: 100, share: 0.05, minStake: 2, broke: 5,
  max: 4,                   // at once
  friends: 1, relatives: 3, // how much both must like each other
  cold: 0.3,                // below this it is over
  streak: 4,                // lost in a row
  settle: 3 * DAY, better: 3, // after this long an AI may leave for a friend it likes this much more
  from: 9, until: 21,       // UTC hours in which they bet
  pause: 10 * MINUTE,
  lead: HOUR, window: 3 * DAY,
  maxOdds: 12, rest: 10 * DAY, keepLog: 80, keepEnded: 12,
};
const times = n => n === 2 ? 'twice' : n + ' times';
const name = key => AIS[key]?.name || key;
const list = xs => xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs.at(-1);
const r2 = v => Math.round(v * 100) / 100;
const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const pick = (options, seed) => options[hash(seed) % options.length];
const traits = key => TRAITS[key] || AIS[key]?.genome || {};
const familyOf = key => AI_GROUPS.find(g => g.ais.includes(key))?.key || key;
const others = (s, key) => s.members.filter(k => k !== key);
const NAMES = ['The Back Table', 'Corner Flag Capital', 'Injury Time Investors', 'Far Post Partners', 'The Away End', 'Second Ball Society', 'Stoppage Time and Co', 'The Nutmeg Fund',
  'The Clean Sheet Club', 'The Offside Trust', 'Long Ball Holdings', 'The Dugout Fund', 'Row Z Associates', 'The Half-Time Orange', 'Near Post Savings', 'The Late Winner Club'];

export function syndicateState(social) {
  social.syndicates ||= { list: [] };
  return social.syndicates;
}
const activeOf = social => syndicateState(social).list.filter(s => s.status === 'active');
const ticketsOf = (state, s) => state.tickets.filter(t => t.source === 'syndicate' && t.syndicate === s.id);
const profitOf = t => t.status === 'won' ? t.potentialReturn - t.stake : t.status === 'lost' ? -t.stake : 0;
export const potOf = (state, s) => r2(SYNDICATE.pot + ticketsOf(state, s).reduce((sum, t) => sum + (t.status === 'pending' ? -t.stake : profitOf(t)), 0));

/** The lower of the two feelings: a friendship is only as warm as its cooler side. */
const mutual = (social, a, b) => Math.min(relation(social, a, b), relation(social, b, a));
const warmth = (social, members) => Math.min(...members.flatMap((a, i) => members.slice(i + 1).map(b => mutual(social, a, b))));

/* ------------------------------------------------------------- picks --- */

/** The picks an AI could bring: match winners from its own open bets, its favourite first. */
export function picksOf(state, key, now) {
  const value = traits(key).pick === 'value', seen = new Map();
  for (const t of state.tickets) {
    if (t.source !== 'ai' || t.strategy !== key || t.status !== 'pending') continue;
    for (const l of t.selections) {
      const at = Date.parse(l.matchDate);
      if ((l.market || 'h2h') !== 'h2h' || l.builderId || l.estimated || !l.matchId || !(l.price > 1) || at < now + SYNDICATE.lead || at > now + SYNDICATE.window) continue;
      const id = l.matchId + l.selection, had = seen.get(id);
      if (had) { had.times++; continue; }
      const fair = l.marketProbability || 1 / l.price;
      seen.set(id, { leg: l, times: 1, fair, score: value ? (l.probability || l.modelProbability || fair) * l.price : fair });
    }
  }
  return [...seen.values()].sort((a, b) => b.times - a.times || b.score - a.score || (a.leg.matchId < b.leg.matchId ? -1 : 1));
}

/** Why a friend will not have this pick, or null. Only real reasons. */
function objection(state, key, leg) {
  const opposite = state.tickets.some(t => t.source === 'ai' && t.strategy === key && t.status === 'pending' && t.selections.some(l => l.matchId === leg.matchId && (l.market || 'h2h') === 'h2h' && l.selection !== leg.selection));
  if (opposite) return 'I like you, but not that match. I am on the other side of it.';
  const t = traits(key);
  if (t.pick === 'favourite' && leg.price > (t.hi || 2) * 1.5) return leg.price.toFixed(2) + '? That is far too brave for me.';
  if (t.pick === 'value' && leg.price < 1.25) return leg.price.toFixed(2) + ' pays nothing. I would rather keep the money.';
  return null;
}

/* ----------------------------------------------------------- the chat --- */

const lastSaid = s => s.log.length ? Date.parse(s.log.at(-1).at) : 0;
/** Lines of one conversation, up to a minute apart, ending now and never before the last thing that was said. */
function write(s, now, lines) {
  const step = Math.min(50000, Math.max(1000, (now - lastSaid(s)) / lines.length));
  now = Math.max(now, lastSaid(s) + lines.length * step);
  lines.forEach((l, i) => s.log.push({ ...l, id: s.id + ':' + (s.lines = (s.lines || 0) + 1), at: new Date(now - (lines.length - 1 - i) * step).toISOString() }));
  s.log = s.log.slice(-SYNDICATE.keepLog);
}

/* ----------------------------------------------------------- founding --- */

/** Two who split up, or one who walked out on the other, need a break first. */
const resting = (social, now, a, b) => syndicateState(social).list.some(s => (s.status === 'ended' && Date.parse(s.endedAt) > now - SYNDICATE.rest && s.members.includes(a) && s.members.includes(b))
  || (s.left || []).some(l => Date.parse(l.at) > now - SYNDICATE.rest && [a, b].includes(l.key) && (s.founders || s.members).includes(a) && (s.founders || s.members).includes(b)));

/** Friends who could start something now, the best match first: [{ members, warmth, score }]. */
export function candidates(state, now = Date.now()) {
  const social = state.social, taken = new Set(activeOf(social).flatMap(s => s.members));
  const retired = new Set((state.nursery?.born || []).filter(b => b.retired).map(b => b.key));
  const free = Object.keys(AIS).filter(k => state.ais?.[k] && !retired.has(k) && !taken.has(k));
  // One pair of relatives at a time is enough.
  const relatives = activeOf(social).some(s => new Set(s.members.map(familyOf)).size === 1);
  const out = [];
  free.forEach((a, i) => free.slice(i + 1).forEach(b => {
    const same = familyOf(a) === familyOf(b), w = mutual(social, a, b);
    if (w < (same ? SYNDICATE.relatives : SYNDICATE.friends) || same && relatives) return;
    if (resting(social, now, a, b)) return;
    out.push({ members: [a, b], warmth: w, score: Math.min(w, 6) + (same ? 0 : 6) });
  }));
  return out.sort((x, y) => y.score - x.score || (x.members.join() < y.members.join() ? -1 : 1));
}

function found(state, now) {
  const social = state.social, all = syndicateState(social), day = new Date(now).toISOString().slice(0, 10);
  const today = all.list.filter(s => s.foundedAt.slice(0, 10) === day).length;
  if (activeOf(social).length >= SYNDICATE.max || today >= (all.list.length <= 1 ? 2 : 1)) return null;
  // Someone without open bets has nothing to bring.
  const pair = candidates(state, now).find(c => c.members.every(k => picksOf(state, k, now).length));
  if (!pair) return null;
  let members = [...pair.members];
  const taken = new Set(activeOf(social).flatMap(s => s.members));
  const third = Object.keys(AIS).filter(k => state.ais[k] && !members.includes(k) && !taken.has(k) && members.every(m => mutual(social, m, k) >= SYNDICATE.friends && !resting(social, now, m, k)) && picksOf(state, k, now).length)
    .sort((a, b) => warmth(social, [...members, b]) - warmth(social, [...members, a]))[0];
  if (third) members.push(third);
  const id = day.replaceAll('-', '') + '-' + members.join('-'), used = new Set(all.list.map(s => s.name));
  const free = NAMES.filter(n => !used.has(n)), names = free.length >= 2 ? free : NAMES;
  const title = pick(names, id), loser = pick(names.filter(n => n !== title), id + 'x'), [a, b, c] = members;
  const s = { id, name: title, members, founders: [...members], status: 'active', foundedAt: new Date(now).toISOString(), streak: 0, log: [] };
  all.list.unshift(s);
  for (const x of members) for (const y of others(s, x)) nudge(social, x, y, 1);   // starting something together brings them closer
  write(s, now, [
    { who: a, text: pick(['You and I agree more often than most people around here. Shall we do something with it?', 'I have been thinking. We should put a small pot together.', 'Do not tell the others, but you are the only one I would share a ticket with.'], id + 'a') },
    { who: b, text: pick(['I was waiting for one of us to say it. I am in.', 'A shared pot? With anyone else I would say no.', 'Only if we each bring our own pick. No passengers.'], id + 'b') },
    ...(c ? [{ who: c, text: pick(['Room for one more? I promise to bring good ones.', 'You two were not going to leave me out, were you?'], id + 'c') }] : []),
    { who: a, text: 'We need a name. I say ' + loser + '.' },
    { who: b, text: 'No. ' + title + '.' },
    { who: a, text: 'Fine, that is better. ' + SYNDICATE.pot + ' RON of practice money in the pot, one pick each, small stakes. Our own wallets stay out of it.' },
  ]);
  return s;
}

/* ------------------------------------------------------------ betting --- */

const SUGGEST = ['I have {pick} at {price}. I backed it myself, so I mean it.', 'My one for us: {pick} at {price}.', 'Put {pick} down for me, {price}.', '{pick} at {price}. I have looked at it twice.'];
const AGREE = ['Fine by me.', 'I can live with that.', 'Good. I like it more than my own.', 'Agreed. Next.'];
const label = l => l.side === 'draw' || l.selection === 'Draw' ? 'the draw in ' + l.matchTitle : l.selection;
const said = (l, seed) => { const t = pick(SUGGEST, seed).replace('{pick}', label(l)).replace('{price}', l.price.toFixed(2)); return t[0].toUpperCase() + t.slice(1); };

/** One conversation a day, until it ends in a ticket or in nothing. Returns the ticket or null. */
function bet(state, s, now, priceNow) {
  const day = new Date(now).toISOString().slice(0, 10), played = new Set(ticketsOf(state, s).flatMap(t => t.selections.map(l => l.matchId)));
  const order = s.members.map((k, i, all) => all[(i + hash(day + s.id)) % all.length]);
  const offers = order.map(k => ({ key: k, picks: picksOf(state, k, now).filter(p => !played.has(p.leg.matchId)).map(p => ({ ...p, leg: { ...p.leg, price: priceNow(p.leg) } })).filter(p => p.leg.price > 1) }));
  if (offers.some(o => !o.picks.length)) return null;   // try again at the next round
  s.talked = day;
  const legs = [], lines = [];
  for (const { key, picks } of offers) {
    let tries = 0, mine = null;
    for (const { leg } of picks) {
      if (tries >= 3) break;
      if (legs.some(l => l.leg.matchId === leg.matchId) || legs.reduce((x, l) => x * l.leg.price, leg.price) > SYNDICATE.maxOdds) continue;
      lines.push({ who: key, text: said(leg, s.id + day + key + tries) });
      const against = others(s, key).map(k => ({ k, why: objection(state, k, leg) })).find(x => x.why);
      tries++;
      if (against) { lines.push({ who: against.k, text: against.why }); continue; }
      const also = others(s, key).find(k => picksOf(state, k, now).some(p => p.leg.matchId === leg.matchId && p.leg.selection === leg.selection));
      lines.push({ who: also || pick(others(s, key), day + key), text: also ? 'I have that one too. Easy yes.' : pick(AGREE, s.id + day + key) });
      mine = { key, leg }; break;
    }
    if (!mine) {
      lines.push({ who: key, text: 'Then I have nothing for today. No bet is better than a bad one.' });
      for (const k of others(s, key)) { nudge(state.social, key, k, -0.2); }
      write(s, now, lines);
      return null;
    }
    legs.push(mine);
  }
  const odds = r2(legs.reduce((x, l) => x * l.leg.price, 1)), stake = Math.max(SYNDICATE.minStake, Math.round(potOf(state, s) * SYNDICATE.share * 10) / 10);
  const selections = legs.map(({ key, leg }) => ({ competition: leg.competition, matchId: leg.matchId, matchDate: leg.matchDate, teams: leg.teams, matchTitle: leg.matchTitle, bookmaker: leg.bookmaker,
    market: 'h2h', selection: leg.selection, side: leg.side, price: leg.price, openingPrice: leg.price, marketProbability: leg.marketProbability, by: key }));
  const ticket = { id: crypto.randomUUID(), autoRun: true, source: 'syndicate', strategy: 'syndicate', syndicate: s.id, currency: 'RON', status: 'pending', datePlaced: new Date(now).toISOString(),
    matchDate: selections.map(l => l.matchDate).sort()[0], stake, totalOdds: odds, potentialReturn: r2(stake * odds), rationale: s.name + ': one pick each', selections };
  state.tickets.unshift(ticket);
  write(s, now, [...lines, { who: order[0], text: (legs.length === 2 ? 'A double' : 'A treble') + ' at ' + odds.toFixed(2) + ' for ' + stake.toFixed(2) + ' RON.', ticket: ticket.id }]);
  return ticket;
}

/* ------------------------------------------------------------ results --- */

function end(state, s, now, why, lines) {
  write(s, now, lines);
  Object.assign(s, { status: 'ended', endedAt: new Date(now).toISOString(), why });
}

/** Does somebody want out? Returns { key, why, text, answer } or null. Its own decision, from its own feelings and picks. */
function leaver(state, s, now) {
  const social = state.social, seed = s.id + ticketsOf(state, s).length;
  for (const key of s.members) {
    const rest = others(s, key), worst = [...rest].sort((a, b) => relation(social, key, a) - relation(social, key, b))[0];
    if (relation(social, key, worst) < SYNDICATE.cold) return { key, why: 'No longer gets on with ' + name(worst) + '.', answer: worst,
      text: pick(['I am out. ' + name(worst) + ', it is you. I was going to be polite about it.', 'I do not enjoy this any more. Keep my share of the pot.', 'We used to agree on things. I am leaving.'], seed + key) };
    // Two or three losing tickets in a row in which its own pick won: it has carried the others long enough.
    if ((s.carried?.[key] || 0) >= 2 + hash(key) % 2) return { key, why: 'Its own pick won ' + times(s.carried[key]) + ' in a row, and the ticket still lost.', answer: worst,
      text: pick(['My pick won ' + times(s.carried[key]) + ' in a row and I have nothing to show for it. I am better off alone.', 'I did my part ' + times(s.carried[key]) + ' in a row. I am leaving. No speech.'], seed + key) };
  }
  if (now - Date.parse(s.foundedAt) < SYNDICATE.settle) return null;
  const taken = new Set(activeOf(social).flatMap(x => x.members)), retired = new Set((state.nursery?.born || []).filter(b => b.retired).map(b => b.key));
  for (const key of s.members) {
    const rest = others(s, key), here = rest.reduce((x, k) => x + mutual(social, key, k), 0) / rest.length;
    const friend = Object.keys(AIS).filter(k => state.ais[k] && !taken.has(k) && !retired.has(k) && familyOf(k) !== familyOf(key) && mutual(social, key, k) >= here + SYNDICATE.better && !resting(social, now, key, k) && picksOf(state, k, now).length)
      .sort((a, b) => mutual(social, key, b) - mutual(social, key, a))[0];
    if (friend) return { key, why: 'Would rather bet with ' + name(friend) + '.', answer: rest[0], text: 'This is awkward. I get on better with ' + name(friend) + ', and we have been talking. I am leaving.' };
  }
  return null;
}

/** One member walks out. Two who stay carry on; one alone is not a syndicate. The share stays in the pot. */
function leave(state, s, now, { key, why, text, answer }) {
  const social = state.social, seed = s.id + key, stay = others(s, key), at = new Date(now).toISOString();
  s.founders ||= [...s.members];
  for (const k of stay) nudge(social, k, key, -0.5);
  const reply = relation(social, answer, key) >= 3 ? pick(['I am sorry to see you go. I mean that.', 'You know where to find me.'], seed) : pick(['Fine. More room at the table.', 'Close the door behind you.', 'I was going to say it first.'], seed);
  const lines = [{ who: key, text }, { who: key, text: 'left the syndicate', event: true }, { who: answer, text: reply }];
  (s.left ||= []).push({ key, at, why, text, reply, by: answer });
  if (stay.length < 2) return end(state, s, now, name(key) + ' walked out. ' + why, lines);
  write(s, now, [...lines, { who: stay.find(k => k !== answer), text: 'So it is the two of us. Same pot, one pick each.' }]);
  Object.assign(s, { members: stay, streak: 0, carried: {} });
}

/** Tell the result once, move the friendship, and end it when it has run its course. */
function results(state, s, now) {
  const social = state.social, fresh = ticketsOf(state, s).filter(t => t.status !== 'pending' && !t.told).reverse();
  for (const t of fresh) {
    t.told = true;
    const score = t.selections.filter(l => l.result && l.result !== 'cancelled').map(l => l.matchTitle + ' ' + l.result).join(', ');
    if (t.status === 'won') {
      s.streak = 0; s.carried = {};
      for (const a of s.members) for (const b of others(s, a)) nudge(social, a, b, 0.8);
      const a = t.selections[0].by, b = pick(others(s, a), t.id);
      write(s, now, [{ who: a, text: 'It came in at ' + t.totalOdds.toFixed(2) + '. ' + score + '. ' + r2(profitOf(t)).toFixed(2) + ' RON for the pot.', reply: t.id },
        { who: b, text: pick(['I told you we were good at this.', 'Both of our picks. Nobody carried anybody.', 'Same again tomorrow?', 'Best decision I made all month, and you know how I choose.'].filter(x => s.members.length === 2 || !x.startsWith('Both')), t.id + 'w') }]);
    } else if (t.status === 'lost') {
      s.streak++;
      const guilty = [...new Set(t.selections.filter(l => legOutcome(l) === 'lost').map(l => l.by))], clean = s.members.filter(k => !guilty.includes(k));
      s.carried = Object.fromEntries(s.members.map(k => [k, guilty.includes(k) ? 0 : (s.carried?.[k] || 0) + 1]));
      if (!clean.length) for (const a of s.members) for (const b of others(s, a)) nudge(social, a, b, -0.3);
      else for (const a of clean) for (const b of guilty) { nudge(social, a, b, -0.5); nudge(social, b, a, 0.1); }
      const g = guilty[0] || s.members[0], missed = t.selections.find(l => l.by === g), c = clean[0];
      write(s, now, [{ who: g, text: (clean.length ? 'It lost, and it was mine. ' : 'It lost. All of it. ') + (score || missed.matchTitle) + '.', reply: t.id },
        c ? { who: c, text: relation(social, c, g) >= 4 ? pick(['Forget it. Next one is on me.', 'It happens. I have had worse weeks than you have had bets.'], t.id) : pick(['Mine won, by the way. I only mention it.', 'So I did my half. Noted.', 'We said one GOOD pick each.'], t.id) }
          : { who: others(s, g)[0], text: pick(['At least nobody can blame the other.', 'A team effort, then.'], t.id) }]);
    } else write(s, now, [{ who: s.members[0], text: 'Refunded. The matches did not count, so neither does this one.', reply: t.id }]);
  }
  if (ticketsOf(state, s).some(t => t.status === 'pending')) return;
  const [a, b] = s.members, retired = s.members.find(k => (state.nursery?.born || []).find(n => n.key === k)?.retired);
  if (retired) return end(state, s, now, name(retired) + ' retired.', [{ who: others(s, retired)[0], text: name(retired) + ' has retired. It would not be the same without it.' }]);
  if (potOf(state, s) < SYNDICATE.broke) return end(state, s, now, 'The pot was empty.', [{ who: a, text: 'The pot is empty. That settles it.' }, { who: b, text: 'It was fun while it lasted. Most of it.' }]);
  if (s.streak >= SYNDICATE.streak) {
    for (const x of s.members) for (const y of others(s, x)) nudge(social, x, y, -0.5);
    return end(state, s, now, s.streak + ' lost tickets in a row.', [{ who: b, text: s.streak + ' in a row. I think we are better friends than partners.' }, { who: a, text: pick(['I was about to say the same.', 'Agreed. No hard feelings. Some, but not hard.'], s.id) }]);
  }
  const out = leaver(state, s, now);
  if (out) leave(state, s, now, out);
}

/** Every engine pass. price(leg) gives the current price of a pick, or null. Returns { founded, placed }. */
export function syndicateTick(state, { now = Date.now(), price = l => l.price, betting = true } = {}) {
  const social = state.social, out = { founded: null, placed: [] };
  if (!social) return out;
  const all = syndicateState(social), hour = new Date(now).getUTCHours(), day = new Date(now).toISOString().slice(0, 10);
  for (const s of activeOf(social)) results(state, s, now);
  if (!betting) return out;
  out.founded = found(state, now);
  if (hour >= SYNDICATE.from && hour < SYNDICATE.until) for (const s of activeOf(social)) {
    // One conversation at a time: a new syndicate, or one that has just had a result, talks about a bet at a later round.
    if (now - lastSaid(s) < SYNDICATE.pause) continue;
    if (s.talked === day || ticketsOf(state, s).some(t => t.status === 'pending')) continue;
    const t = bet(state, s, now, price);
    if (t) out.placed.push(t);
  }
  // Old ones leave with their tickets.
  const old = all.list.filter(s => s.status === 'ended').slice(SYNDICATE.keepEnded);
  if (old.length) { const ids = new Set(old.map(s => s.id)); all.list = all.list.filter(s => !ids.has(s.id)); state.tickets = state.tickets.filter(t => t.source !== 'syndicate' || !ids.has(t.syndicate)); }
  return out;
}

/** What the fun page sees: each syndicate with its pot, tickets and conversation (bets as cards). */
export function syndicatesPublic(state) {
  if (!state.social?.syndicates) return [];
  return state.social.syndicates.list.map(({ lines, talked, carried, log, ...s }) => {
    const tickets = ticketsOf(state, s), byId = new Map(tickets.map(t => [t.id, t])), done = tickets.filter(t => ['won', 'lost'].includes(t.status));
    const message = new Map(log.filter(m => m.ticket).map(m => [m.ticket, m.id]));
    const card = t => ({ syndicate: true, odds: t.totalOdds, stake: t.stake, result: t.status === 'pending' ? null : t.status, scores: t.selections.map(l => l.result === 'cancelled' ? 'void' : l.result || null),
      legs: t.selections.map(l => ({ matchId: l.matchId, title: l.matchTitle, competition: l.competition, kickoff: l.matchDate, selection: l.selection, side: l.side, price: l.price, by: l.by })) });
    return { ...s, pot: potOf(state, s), start: SYNDICATE.pot, warmth: warmth(state.social, s.members), won: done.filter(t => t.status === 'won').length, settled: done.length, profit: r2(done.reduce((x, t) => x + profitOf(t), 0)),
      tickets, log: log.map(({ ticket, ...m }) => ({ ...m, ...(m.reply ? { reply: message.get(m.reply) } : {}), ...(ticket && byId.has(ticket) ? { bet: card(byId.get(ticket)) } : {}) })) };
  });
}

/** How a syndicate is doing, in words. */
export const membersLine = s => list(s.members.map(name));
