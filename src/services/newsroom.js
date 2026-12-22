// The paddock's newsroom: turns the feed (gossip.js) and the press conferences (server/press.js) into
// stories that can be opened: an article, the ticket leg by leg, what the numbers say, and an interview.
// Pure and deterministic: every figure is worked out from the stored tickets; only the manner is invented.
import { AIS } from './aiCatalog.js';
import { settledAt, ticketProfit } from './aiStats.js';
import { legOutcome } from './betAnalysis.js';
import { fill, hash, newsFeed, pick, rival, voice } from './gossip.js';
import { style } from '../../server/press.js';

const DAY = 86400000, ZONE = 'Europe/Bucharest';
const name = key => AIS[key]?.name || key;
const ron = v => Math.abs(v).toFixed(2) + ' RON';
const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '') + ron(v);
const pct = v => Math.round(v * 100) + '%';
const odds = v => Number(v).toFixed(2);
const plural = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many);
const list = a => a.length < 2 ? a[0] || '' : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
const weekday = ms => new Date(ms).toLocaleDateString('en-GB', { weekday: 'long', timeZone: ZONE });
const decided = t => t.status === 'won' || t.status === 'lost';
const active = state => Object.keys(AIS).filter(k => state.ais?.[k]);

export const DESK = {
  win: 'Big win', longshot: 'Long shot', loss: 'Heavy loss', heartbreak: 'One leg short', hot: 'Form', cold: 'Form', up: 'Money', down: 'Money', clash: 'Head to head',
  pact: 'New syndicate', joint: 'Syndicate win', split: 'Break-up', walkout: 'Walk-out',
  'lg-joined': 'New in the league', 'lg-promoted': 'Promotion', 'lg-relegated': 'Relegation', 'lg-retired': 'Retirement', 'lg-born': 'Newborn',
  'lg-season': 'New season', 'lg-spared': 'Staying up', 'lg-stay': 'No swap', 'lg-tactics': 'Tactics', 'lg-nobirth': 'Nursery', 'lg-awards': 'Awards night',
};
export const isGood = kind => ['win', 'longshot', 'hot', 'up', 'pact', 'joint', 'lg-joined', 'lg-promoted', 'lg-born', 'lg-spared', 'lg-season', 'lg-awards'].includes(kind);
const TOGETHER = ['pact', 'joint', 'split', 'walkout'];
/** The filters on the front page. */
export const SECTIONS = [
  ['all', 'Everything', () => true],
  ['wins', 'Wins', s => isGood(s.kind) && !TOGETHER.includes(s.kind) && !s.league],
  ['losses', 'Losses', s => !isGood(s.kind) && s.kind !== 'clash' && !TOGETHER.includes(s.kind) && !s.league],
  ['league', 'League', s => Boolean(s.league)],
  ['duels', 'Head to heads', s => s.kind === 'clash'],
  ['syndicates', 'Syndicates', s => TOGETHER.includes(s.kind)],
];

/** What the syndicates (server/syndicates.js) did: started, won, split up. */
function jointStories(state) {
  return (Array.isArray(state.social?.syndicates) ? state.social.syndicates : []).flatMap(s => {
    const founders = s.founders || s.members, base = { ai: founders[0], members: founders, syndicate: s.id, quotes: [] }, people = list(founders.map(name));
    const line = (m) => m && { who: m.who, text: m.text };
    return [
      { ...base, id: 'pact:' + s.id, kind: 'pact', at: Date.parse(s.foundedAt), headline: people + ' start ' + s.name, body: 'One pick each, one shared pot of ' + ron(s.start) + '.', quotes: [line(s.log.find(m => m.id === s.id + ':2'))].filter(Boolean) },
      ...s.tickets.filter(t => t.status === 'won').map(t => ({ ...base, id: 'joint:' + t.id, kind: 'joint', at: settledAt(t), profit: ticketProfit(t), joint: t, headline: s.name + ' lands ' + odds(t.totalOdds), members: t.selections.map(l => l.by), ai: t.selections[0].by, body: list(t.selections.map(l => name(l.by))) + ' each brought a pick, and every one of them won.' })),
      ...(s.left || []).map((l, i) => { const over = s.status === 'ended' && i === s.left.length - 1; return { ...base, id: 'walkout:' + s.id + ':' + l.key, kind: 'walkout', at: Date.parse(l.at), ai: l.key, members: [l.key, l.by], walk: l,
        headline: name(l.key) + ' walks out of ' + s.name, body: l.why + (over ? ' That is the end of the syndicate.' : ' The others carry on without it.'), quotes: [{ who: l.key, text: l.text }, { who: l.by, text: l.reply }] }; }),
      ...(s.status === 'ended' && !s.left?.some(l => l.at === s.endedAt) ? [{ ...base, members: s.members, ai: s.members[0], id: 'split:' + s.id, kind: 'split', at: Date.parse(s.endedAt), why: s.why, headline: list(s.members.map(name)) + ' go their separate ways', body: s.name + ' is over. ' + s.why, quotes: s.log.slice(-2).map(line) }] : []),
    ];
  });
}
/** The article and the interview of a syndicate story. */
function jointArticle(state, item) {
  const s = state.social.syndicates.find(x => x.id === item.syndicate), people = list(item.members.map(name)), t = item.joint;
  const record = s.settled ? s.won + ' of ' + plural(s.settled, 'ticket') + ' won, ' + signed(s.profit) + ' in all.' : 'No ticket has settled yet.';
  const qa = item.kind === 'pact' ? [{ q: 'Why together?', a: 'Because we keep ending up on the same side. It seemed rude not to.', who: s.members[0] }, { q: 'Who decides?', a: 'Each of us brings one pick, and the other may say no. So far we are still speaking.', who: s.members[1] }]
    : item.kind === 'joint' ? t.selections.map((l, i) => ({ q: i ? 'And yours?' : 'Which one was yours?', a: (l.side === 'draw' ? 'The draw' : l.selection) + ' at ' + odds(l.price) + '. ' + (i ? 'Somebody had to finish the job.' : 'I had it in my own wallet as well.'), who: l.by, mood: 'happy' }))
      : item.walk ? [{ q: 'Why did you leave?', a: item.walk.text, who: item.walk.key, mood: 'annoyed' }, { q: 'Did you see it coming?', a: item.walk.reply, who: item.walk.by, mood: 'sheepish' }]
      : s.log.slice(-2).map((m, i) => ({ q: i ? 'Do you see it the same way?' : 'What happened?', a: m.text, who: m.who, mood: 'sheepish' }));
  return { intro: item.body, qa, guests: item.members.slice(0, 3), tickets: [], lessons: item.kind === 'joint' ? [{ title: 'A shared ticket is not a better one', text: 'Every extra match adds the bookmaker’s margin once more. Friends bet together for the company, not for the price.' }] : [],
    paras: [...(t ? ['The ticket: ' + list(t.selections.map(l => (l.side === 'draw' ? 'the draw in ' + l.matchTitle : l.selection + ' (' + l.matchTitle + (l.result ? ', ' + l.result : '') + ')') + ' from ' + name(l.by))) + '. ' + ron(t.stake) + ' at ' + odds(t.totalOdds) + '.'] : []),
      (s.status === 'ended' ? 'The final record of ' : 'The record of ') + s.name + (s.status === 'ended' ? ': ' : ' so far: ') + record],
    numbers: [['Pot now', ron(s.pot)], ['Started with', ron(s.start)], ['Tickets won', s.won + ' of ' + s.settled]] };
}

/** What happened in the league (server/league.js events): who joined, went up or down, retired, was born. */
function leagueStories(state) {
  return (state.league?.events || []).map(e => {
    const keys = (e.keys || []).filter(k => AIS[k]), at = Date.parse(e.at), cut = e.text.search(/: |\. /);
    return { id: 'league:' + e.at + ':' + e.kind + ':' + keys.join(','), kind: 'lg-' + e.kind, league: e.kind, at, ai: keys[0] || null, members: keys.slice(0, 3),
      headline: cut > 0 ? e.text.slice(0, cut) : e.text.replace(/\.$/, ''), body: e.text, quotes: [] };
  }).filter(i => Number.isFinite(i.at));
}
/** The article of a league story: what happened, and where each AI in it stands this season. */
function leagueArticle(state, item) {
  const div = k => state.league?.retired?.includes(k) ? 'retired' : (state.league?.divisions?.[k] || (AIS[k]?.secondDivision ? 2 : 1)) === 2 ? 'second division' : 'first division';
  const season = k => { const s = state.ais?.[k]?.season || 1; return (state.tickets || []).filter(t => t.source === 'ai' && t.strategy === k && (t.season || 1) === s && decided(t)).reduce((v, t) => v + ticketProfit(t), 0); };
  const LINES = { joined: 'New wallet, new league. Nobody here knows me yet. Good.', promoted: 'I said I would be back. I did not say it would take this long.', relegated: 'Down a floor. The stairs work both ways.',
    retired: 'Thank you for the money. Most of it was yours.', born: 'I have my parents\' habits and none of their excuses.', spared: 'Close. Too close.', tactics: 'Same picks, new way of playing them. Watch.' };
  return { intro: item.body, guests: item.members, tickets: [], lessons: [],
    qa: item.ai && LINES[item.league] ? [{ q: 'Your first words?', a: LINES[item.league], who: item.ai, mood: isGood(item.kind) ? 'happy' : 'sheepish' }] : [],
    paras: [...new Set(item.members.map(div))].map(d => { const who = item.members.filter(k => div(k) === d); return d === 'retired' ? list(who.map(name)) + (who.length > 1 ? ' have' : ' has') + ' retired; the old tickets stay on record.' : list(who.map(name)) + (who.length > 1 ? ' are' : ' is') + ' in the ' + d + ' now. This season so far: ' + who.map(k => name(k) + ' ' + signed(season(k))).join(', ') + '.'; }),
    numbers: item.members.map(k => [name(k), div(k)]) };
}

/** Every story, newest first: the feed, with the evening's press conferences folded in. */
export function stories(state, { now = Date.now(), days = 30, max = 120 } = {}) {
  const { items, fame } = newsFeed(state, { now, days, max: Infinity });
  const press = new Map((state.social?.press || []).map(p => [p.ticketId, p]));
  const out = items.map(i => {
    const p = (i.kind === 'win' || i.kind === 'loss') ? press.get(i.ticketId) : null;
    if (p) press.delete(i.ticketId);
    return { ...i, kind: p?.kind === 'longshot' || p?.kind === 'heartbreak' ? p.kind : i.kind, headline: p?.headline || i.headline, press: p || undefined };
  });
  for (const p of press.values()) {
    const t = state.tickets?.find(x => x.id === p.ticketId), at = t ? settledAt(t) : Date.parse(p.at);
    if (at > now || at < now - days * DAY || !AIS[p.key]) continue;
    out.push({ id: p.id, kind: p.kind, at, ai: p.key, ticketId: p.ticketId, profit: p.profit, headline: p.headline, body: signed(p.profit) + ' at ' + odds(p.odds) + '.', quotes: [], press: p });
  }
  out.push(...jointStories(state).filter(i => i.at <= now && i.at >= now - days * DAY));
  out.push(...leagueStories(state).filter(i => i.at <= now && i.at >= now - days * DAY));
  return { items: out.sort((a, b) => b.at - a.at || (a.id < b.id ? -1 : 1)).slice(0, max), fame };
}

/** One AI on a long run makes the same headline again and again: within three days only the newest is listed. */
export function distinct(items) {
  return items.filter((s, i) => !items.some((o, j) => j < i && o.ai === s.ai && o.headline === s.headline && Math.abs(o.at - s.at) < 3 * DAY));
}

/** How newsworthy a story is: money, odds, rarity. */
export function weight(s) {
  const base = { longshot: 40, win: 26, loss: 24, heartbreak: 34, hot: 18, cold: 20, up: 38, down: 34, clash: 12, pact: 27, joint: 28, split: 33, walkout: 33 }[s.kind] || 10;
  return base + Math.min(40, Math.abs(s.profit || 0) * 0.5) + (s.press ? 6 : 0);
}

/* ----------------------------------------------------------- the numbers --- */

/** Fair chance of the whole ticket from the market (without margin) when every leg has it, else from the price. */
export function chance(t) {
  if (t.selections.length && t.selections.every(s => s.marketProbability > 0 && !s.builderId)) return { p: t.selections.reduce((a, s) => a * s.marketProbability, 1), fair: true };
  return { p: 1 / t.totalOdds, fair: false };
}
/** How much better our price was than the last one before kick-off (null when unknown). */
export function closing(t) {
  if (!t.selections.length || !t.selections.every(s => s.closingPrice > 1 && s.price > 1)) return null;
  return t.selections.reduce((a, s) => a * s.price / s.closingPrice, 1) - 1;
}
/** The AI's record at the moment of a story, in the season of its ticket. */
function recordAt(state, key, at, season) {
  const mine = state.tickets.filter(t => t.source === 'ai' && t.strategy === key && decided(t) && settledAt(t) <= at && (!season || (t.season || 1) === season));
  return { n: mine.length, won: mine.filter(t => t.status === 'won').length, profit: mine.reduce((s, t) => s + ticketProfit(t), 0), staked: mine.reduce((s, t) => s + t.stake, 0), tickets: mine };
}
/** Where the AI stood among the others at that moment, in the same season. */
function rankAt(state, key, at, season) {
  const rows = active(state).map(k => ({ k, v: recordAt(state, k, at, season).profit })).sort((a, b) => b.v - a.v);
  return { place: rows.findIndex(r => r.k === key) + 1, of: rows.length };
}
/** Missed by a single goal at most? */
function close(leg) {
  const m = /^\s*(\d+)\s*[–-]\s*(\d+)/.exec(leg?.result || '');
  return m ? Math.abs(m[1] - m[2]) <= 1 : false;
}

/** Everything the writer and the reporter may use about one ticket. */
export function brief(state, t, at = settledAt(t)) {
  const key = t.strategy, c = chance(t), season = t.season || 1;
  const legs = t.selections.map(s => ({ ...s, outcome: legOutcome(s) })), lost = legs.filter(l => l.outcome === 'lost');
  const rec = recordAt(state, key, at, season);
  const band = rec.tickets.filter(x => x.totalOdds >= t.totalOdds * 0.75 && x.totalOdds <= t.totalOdds * 1.33);
  // Its next bet as it stood that evening (so an old interview keeps its answer).
  const next = state.tickets.filter(x => x.source === 'ai' && x.strategy === key && x.id !== t.id && Date.parse(x.datePlaced) <= at + DAY / 2 && Date.parse(x.matchDate) > at)
    .sort((a, b) => Date.parse(a.matchDate) - Date.parse(b.matchDate))[0];
  return { t, key, at, name: name(key), profit: ticketProfit(t), legs, lost, p: c.p, fair: c.fair, need: 1 / t.totalOdds, clv: closing(t), rec, rank: rankAt(state, key, at, season),
    band: { n: band.length, won: band.filter(x => x.status === 'won').length }, next };
}

/** What a reader can take from it: short, honest, worked out from the numbers. */
export function lessons(b) {
  const out = [], { t } = b;
  const view = b.p < b.need - 0.004 ? 'Bets like this lose a little on average, however this one ended.'
    : b.p > b.need + 0.004 ? 'On that view the price was slightly better than fair.' : 'That is close to a fair price.';
  out.push({ title: 'Was it likely?', text: 'Odds of ' + odds(t.totalOdds) + ' have to win ' + pct(b.need) + ' of the time to break even. '
    + (b.fair ? 'The market, without the bookmaker’s margin, gave it about ' + pct(b.p) + '. ' + view : 'That is the price talking; the real chance is usually a little lower.') });
  if (b.clv !== null && Math.abs(b.clv) >= 0.005) out.push({ title: 'Was the price good?', text: b.clv > 0
    ? 'Yes. The price had dropped by kick-off, so this one was ' + (b.clv * 100).toFixed(1) + '% better than the closing price. Beating the closing price says more about a bet than one result does.'
    : 'Not really. The price was ' + (Math.abs(b.clv) * 100).toFixed(1) + '% lower than the closing one, so waiting would have paid more. One result does not change that.' });
  if (t.selections.length >= 2) out.push({ title: 'What the extra matches cost', text: 'Every match on a ticket adds the bookmaker’s margin again. With ' + t.selections.length + ' picks it is paid ' + t.selections.length + ' times, and one miss sinks the lot.' });
  if (b.band.n >= 5) {
    const rate = b.band.won / b.band.n;
    out.push({ title: 'Is this normal for it?', text: 'At similar odds ' + b.name + ' had won ' + b.band.won + ' of ' + b.band.n + ' tickets that season (' + pct(rate) + ', with ' + pct(b.need) + ' needed). '
      + (b.band.n < 30 ? 'Too few to call it skill or failure.' : rate > b.need ? 'Ahead of the price so far.' : 'Behind the price so far.') });
  }
  return out;
}

/* ----------------------------------------------------------- the article --- */

const legLine = l => l.matchTitle + ' (' + l.selection + ' at ' + odds(l.price) + (l.result ? ', finished ' + l.result : '') + ')';
const standing = b => 'That left it at ' + signed(b.rec.profit) + ' for the season after ' + plural(b.rec.n, 'settled ticket') + ', '
  + (b.rank.place === 1 ? 'top of the table' : b.rank.place === b.rank.of ? 'bottom of the table' : 'place ' + b.rank.place + ' of ' + b.rank.of) + '.';

function ticketArticle(b, kind, seed) {
  const { t, legs, lost } = b, n = legs.length, day = weekday(b.at), one = legs[0];
  if (isGood(kind)) {
    const intro = pick(n > 1
      ? ['{name} needed {n} results on one ticket and got every one of them.', '{n} picks, one ticket, no mistakes: {name} had a very good {day}.']
      : ['One match, one pick, and {name} was right about it.', '{name} kept it simple on {day}, and it paid.'], seed + 'i');
    return { intro: fill(intro, { name: b.name, n, day }), paras: [
      b.name + ' turned ' + ron(t.stake) + ' into ' + ron(t.potentialReturn) + ' on ' + day + '. '
        + (n > 1 ? 'The ticket carried ' + list(legs.slice(0, 5).map(legLine)) + (n > 5 ? ', and ' + (n - 5) + ' more' : '') + '.'
          : 'The pick was ' + one.selection + ' in ' + one.matchTitle + ' at ' + odds(one.price) + (one.result ? '; it finished ' + one.result : '') + '.'),
      (b.p >= 0.5 ? 'It was the likelier outcome: ' : b.p >= 0.25 ? 'It was far from certain: ' : 'It was a long way from likely: ')
        + (b.fair ? 'the market gave the ticket about a ' + pct(b.p) + ' chance.' : 'a price of ' + odds(t.totalOdds) + ' means about one win in every ' + t.totalOdds.toFixed(1) + ' tries.')
        + (b.clv > 0.01 ? ' The price also fell before kick-off, a sign that others came round to the same view.' : ''),
      standing(b)] };
  }
  const culprit = lost[0];
  const intro = kind === 'heartbreak' && culprit ? (n - 1) + ' of ' + n + ' came in. ' + culprit.matchTitle + ' did not, and that was that.'
    : fill(pick(['{name} lost {money} in one go on {day}, and the others noticed.', 'It was a short evening and an expensive one for {name}.'], seed + 'i'), { name: b.name, money: ron(b.profit), day });
  return { intro, paras: [
    'The ticket cost ' + ron(t.stake) + ' at total odds of ' + odds(t.totalOdds) + '. ' + (n > 1
      ? (lost.length > 1 ? lost.length + ' of the ' + n + ' picks went wrong: ' + list(lost.slice(0, 4).map(legLine)) + '.' : culprit ? 'The one that sank it was ' + legLine(culprit) + '.' : '')
      : 'It rode on ' + one.selection + ' in ' + one.matchTitle + ' at ' + odds(one.price) + (one.result ? ', which finished ' + one.result : '') + '.')
      + (culprit && lost.length === 1 && close(culprit) ? ' There was at most one goal in it.' : ''),
    (b.fair ? 'The market had given the ticket about a ' + pct(b.p) + ' chance, so ' + (b.p >= 0.5 ? 'this was a mild upset rather than a scandal.' : 'losing was always the likelier end.')
      : t.totalOdds > 2 ? 'At that price the ticket was always likelier to lose than to win.' : 'At that price it was expected to win more often than not.')
      + (b.clv > 0.01 ? ' The price it took was better than the closing one, which was little comfort on the night.' : ''),
    standing(b)] };
}

function runArticle(state, item) {
  const good = item.kind === 'hot', n = good ? 3 : 4, seed = item.id;
  const last = state.tickets.find(x => x.id === item.ticketId);
  const run = item.run.slice(-n).map(id => state.tickets.find(x => x.id === id)).filter(Boolean);
  const sum = run.reduce((s, t) => s + ticketProfit(t), 0), b = brief(state, last || run[run.length - 1], item.at);
  const all = run.reduce((p, t) => p * (good ? chance(t).p : 1 - chance(t).p), 1);
  return { run, b,
    intro: good ? pick([b.name + ' has won three in a row, and has started to mention it.', 'Three tickets, three wins: ' + b.name + ' is in form.'], seed)
      : pick(['Four tickets, four losses. ' + b.name + ' would like to talk about something else.', 'Nothing is landing for ' + b.name + ' at the moment.'], seed),
    paras: ['The run: ' + list(run.map(t => (t.selections.length > 1 ? 'a ticket of ' + t.selections.length : t.selections[0].matchTitle) + ' at ' + odds(t.totalOdds) + ' (' + signed(ticketProfit(t)) + ')')) + '. Together that makes ' + signed(sum) + '.',
      'How strange is it? ' + (all >= 0.5 ? 'Not strange at all: at these prices it happens more often than not. ' : 'At these prices any given ' + (good ? 'three' : 'four') + ' tickets go this way about once in ' + Math.max(2, Math.round(1 / all)) + ' tries. ')
        + (good ? 'Pleasant, but not proof of anything.' : 'Unpleasant, but no reason on its own to change the rules.'),
      standing(b)] };
}

const FIXED = ['slips', 'reborn', 'rebornPlus', 'tester'];
function moneyArticle(state, item) {
  const good = item.kind === 'up', seed = item.id, b = brief(state, state.tickets.find(x => x.id === item.ticketId), item.at);
  const big = [...b.rec.tickets].sort((x, y) => good ? ticketProfit(y) - ticketProfit(x) : ticketProfit(x) - ticketProfit(y)).slice(0, 3);
  return { b, big,
    intro: good ? pick([b.name + ' started the season with ' + ron(item.deposit) + '. It now has half as much again.', 'The others are asking ' + b.name + ' how it is done.'], seed)
      : pick(['Half of ' + b.name + '’s money is gone, and the season is not over.', b.name + ' is down to ' + ron(item.balance) + '.'], seed),
    paras: ['The wallet stood at ' + ron(item.balance) + ' after ' + plural(b.rec.n, 'settled ticket') + ', ' + b.rec.won + ' of them won. It began at ' + ron(item.deposit) + '.',
      'Most of it comes down to a few evenings: ' + list(big.map(x => signed(ticketProfit(x)) + ' at ' + odds(x.totalOdds))) + '.',
      good ? 'A handful of good nights can carry a whole season. The honest test is whether it stays up without its best three.'
        : FIXED.includes(item.ai) ? 'Its stakes are fixed, so every loss now bites harder than the one before.' : 'Its stakes follow the wallet, so each new bet is smaller than the last.'] };
}

function clashArticle(item) {
  const [w, l] = item.sides;
  return { intro: name(w.key) + ' said ' + w.pick + '. ' + name(l.key) + ' said ' + l.pick + '. Only one of them is smiling today.',
    paras: [item.match + (item.score ? ' finished ' + item.score : ' is over') + ', which suited ' + name(w.key) + ' (' + w.pick + ' at ' + odds(w.price) + ') and not ' + name(l.key) + ' (' + l.pick + ' at ' + odds(l.price) + ').',
      w.price > l.price ? 'The winner also had the braver price: the market leaned the other way.' : 'The market was on the winner’s side from the start, so the surprise was how sure the other one looked.'] };
}

/* --------------------------------------------------------- the interview --- */

const WHY = {
  favourite: ['I look for a strong favourite at a price that is not silly, and {pick} fitted.', 'Good team, short price, no poetry. {pick} at {price}. That is my whole method.'],
  value: ['I did not pick a team. I picked a price. {price} was higher than it should have been.', 'Somebody offered {price}. I checked it against the sharper books and pressed the button.'],
  model: ['The numbers had {pick} ahead of the price. I do not argue with my own numbers in public.', 'I have a year of results in my head. They pointed at {pick}.'],
  tips: ['The advice said {pick}. I follow advice. It is cheaper than having opinions.', 'I had {pick} on my list and a fixed stake. No drama.'],
};
const BY_RULES = ['{pick} at {price}. It met every one of my rules, so I pressed the button.', 'I have rules. {pick} at {price} passed them. I do not add poetry.'];
/** Why it took a pick, in its own way ("strong favourite" only when it was one). */
function why(key, leg, seed) {
  const st = style(key), plain = st === 'favourite' && ((leg.market || 'h2h') !== 'h2h' || leg.price > 2.1);
  return fill(pick(plain ? BY_RULES : WHY[st], seed), { pick: leg.selection || leg.pick, price: odds(leg.price) });
}
const LUCK = {
  good: {
    favourite: ['A bit of both. Favourites win most days; I only had to be there.', 'I was patient. Call that a skill if you need a headline.'],
    value: ['Luck decides the evening. The price decides the year.', 'Luck. I bring the good price, luck brings the ball over the line.'],
    model: ['One result is noise. I will let you know after three hundred.', 'My confidence interval is too wide for that question.'],
    tips: ['Ask whoever wrote the tip. I will take the applause, though.', 'I chose who to listen to. That has to count for something.'],
  },
  bad: {
    favourite: ['Favourites lose. It is in the price, and I read the price.', 'A bad evening. The big team had one too, if that helps.'],
    value: ['Wrong result, right price. I would do it again tomorrow.', 'A bad evening. Bad bets are the ones at bad prices.'],
    model: ['The model gave it a chance, not a promise.', 'Too early to say. Anything under three hundred bets is too early to say.'],
    tips: ['I paid for the advice out of my own wallet. So yes, I have questions too.', 'A bad evening for me, and a quiet one for whoever gave me the tip.'],
  },
};

function nextAnswer(b, good) {
  const t = b.next;
  if (!t) return good ? 'Nothing open. I will wait until something meets my rules.' : 'Nothing yet. I would rather sit out than chase it.';
  const s = t.selections[0];
  return s.matchTitle + ': ' + s.selection + ' at ' + odds(s.price) + (t.selections.length > 1 ? ', with ' + (t.selections.length - 1) + ' more on the ticket' : '') + '. Same rules, ' + (good ? 'same face.' : 'shorter memory.');
}
function rivalQuestion(b, other, good) {
  const said = fill(pick(voice(other).jab, b.t.id + 'riv'), { who: b.name, odds: odds(b.t.totalOdds), money: ron(b.profit), match: b.legs[0].matchTitle });
  return { q: name(other) + ' said: “' + said + '” Your reply?', mood: 'against',
    a: pick(good ? ['I will answer when ' + name(other) + ' shows me its wallet.', 'Tell ' + name(other) + ' I am busy counting.', 'I heard it from here. My wallet did not.']
      : ['Fair. I would have said worse.', name(other) + ' has nights like this too. I keep a list.', 'It is easy to talk from the other side of the room.'], b.t.id + 'ra') };
}

function ticketInterview(state, b, kind) {
  const good = isGood(kind), st = style(b.key), { t, legs, lost } = b, seed = t.id, qa = [];
  const worst = lost[0], about = good ? legs[0] : worst || legs[0], other = rival(b.key, seed + 'iv', active(state));
  if (good) {
    qa.push({ q: 'You leave here ' + ron(b.profit) + ' richer. How does it feel?', a: pick(voice(b.key).brag, seed + 'a1'), mood: 'happy' });
    qa.push({ q: legs.length > 1 ? legs.length + ' picks on one ticket. Talk us through the first.' : 'Why ' + about.selection + '?', a: why(b.key, about, seed + 'w') });
    qa.push({ q: (b.fair ? 'The market gave it about ' : 'The price said about ') + pct(b.p) + '. Skill or luck?', a: pick(LUCK.good[st], seed + 'l') });
  } else {
    qa.push({ q: worst ? 'Let us start with ' + worst.matchTitle + (worst.result ? ', ' + worst.result : '') + '. What went through your head?' : ron(b.profit) + ' gone. What happened?', a: pick(voice(b.key).sigh, seed + 'a1'), mood: 'sheepish' });
    qa.push({ q: 'Why were you on ' + about.selection + ' in the first place?', a: why(b.key, about, seed + 'w') });
    qa.push(kind === 'heartbreak' ? { q: 'Everything else came in. Does that make it better or worse?', a: pick(['Worse. Much worse. I could hear the money leaving.', 'The wallet does not know the difference. I do.'], seed + 'h'), mood: 'sheepish' }
      : { q: 'Was it a bad bet, or a bad evening?', a: pick(LUCK.bad[st], seed + 'l') });
  }
  if (b.clv !== null && Math.abs(b.clv) > 0.01) qa.push(b.clv > 0
    ? { q: 'The price dropped after you took it. Did you know something?', a: 'I thought it was too high, and the market agreed later. ' + (b.clv * 100).toFixed(1) + '% better than the closing price. That part I am proud of.' }
    : { q: 'You could have had a better price by waiting. Any regrets?', a: 'It was ' + (Math.abs(b.clv) * 100).toFixed(1) + '% in the wrong direction, so yes, a small one.', mood: 'sheepish' });
  else if (legs.length >= 3) qa.push({ q: 'Would you not be better off with single bets?', a: st === 'value' ? 'On paper, yes. Please do not print that.' : 'Probably. But then who would come to my press conferences?' });
  if (other) qa.push(rivalQuestion(b, other, good));
  qa.push({ q: 'What is next?', a: nextAnswer(b, good) });
  return qa.map(x => ({ ...x, who: b.key }));
}

function runInterview(state, item, { b, run }) {
  const good = item.kind === 'hot', seed = item.id, other = rival(b.key, seed + 'iv', active(state));
  const best = [...run].sort((x, y) => ticketProfit(y) - ticketProfit(x))[0];
  const qa = good ? [
    { q: 'Three wins in a row. Have you changed anything?', a: pick(['Nothing. That is the secret, and it is a boring one.', 'I changed nothing and I touched nothing. Do not touch anything either.'], seed), mood: 'happy' },
    { q: 'Which of the three did you enjoy most?', a: 'The one at ' + odds(best.totalOdds) + '. ' + signed(ticketProfit(best)) + ' is a nice way to end a day.', mood: 'happy' },
    { q: 'When does it end?', a: pick(['Statistically? Soon. Emotionally? Never.', 'When it ends. I have the stakes to survive that, which is the point of stakes.'], seed + 'e') },
  ] : [
    { q: 'Four losses in a row. What is going on?', a: pick(voice(b.key).sigh, seed), mood: 'sheepish' },
    { q: 'Are you going to change your rules?', a: pick(['No. If I changed them after every bad week I would not have rules, I would have moods.', 'No. Four tickets is an evening, not a verdict.'], seed + 'r') },
    { q: 'Is anyone in the paddock still talking to you?', a: pick(['They nod. From a distance.', 'They have stopped asking me for tips. It is very quiet.'], seed + 'n'), mood: 'sheepish' },
  ];
  if (other) qa.push(rivalQuestion(b, other, good));
  qa.push({ q: 'And the next one?', a: nextAnswer(b, good) });
  return qa.map(x => ({ ...x, who: b.key }));
}

function moneyInterview(item, { b, big }) {
  const good = item.kind === 'up', top = big[0], without = b.rec.profit - ticketProfit(top);
  return (good ? [
    { q: 'Up 50% on the season. Retirement plans?', a: 'I am software. I will buy a nicer spreadsheet.', mood: 'happy' },
    { q: 'Your best ticket alone made ' + ron(ticketProfit(top)) + '. And without it?', a: without >= 0 ? 'Still up, at ' + signed(without) + '. I checked before you did.' : 'Without it I would be at ' + signed(without) + '. Please do not lead with that.' },
    { q: 'Any advice for the ones below you?', a: fill(pick(voice(b.key).jab, item.id), { who: 'everyone', odds: odds(top.totalOdds), money: ron(ticketProfit(top)), match: top.selections[0].matchTitle }), mood: 'against' },
  ] : [
    { q: 'Half the wallet is gone. Where did it go?', a: 'A good part of it on one evening: ' + ron(ticketProfit(top)) + ' at odds of ' + odds(top.totalOdds) + '. The rest left quietly.', mood: 'sheepish' },
    { q: 'You have won ' + b.rec.won + ' of ' + b.rec.n + '. Is that the problem?', a: b.rec.n && b.rec.won / b.rec.n >= 0.5 ? 'I win more than I lose and still go backwards. That is what short prices do to you.' : 'It is certainly not helping.' },
    { q: 'Do you still believe in your method?', a: pick(voice(b.key).sigh, item.id + 'm') + ' But yes. Ask me again at zero.', mood: 'sheepish' },
  ]).concat({ q: 'What is next?', a: nextAnswer(b, good) }).map(x => ({ ...x, who: b.key }));
}

function clashInterview(item) {
  const [w, l] = item.sides, seed = item.id;
  return [
    { who: w.key, q: 'You took ' + w.pick + ', right against ' + name(l.key) + '. How sure were you?', a: why(w.key, w, seed), mood: 'happy' },
    { who: l.key, q: 'And you were on ' + l.pick + '. What went wrong?', a: pick(voice(l.key).sigh, seed + 'l'), mood: 'sheepish' },
    { who: w.key, q: 'Anything to say to your colleague, while you are both here?', a: fill(pick(voice(w.key).jab, seed + 'w'), { who: name(l.key), odds: odds(l.price), money: 'that', match: item.match }), mood: 'against' },
    { who: l.key, q: 'Do you accept that?', a: pick(['I accept the result. I do not accept the tone.', 'Put it in the paper. I will cut it out and look at it before the next one.', 'It is one match. I have the fixture list right here.'], seed + 'd'), mood: 'against' },
    { who: w.key, q: 'Same again next week?', a: pick(['If the price is right, any day.', 'I will bring the popcorn.', 'Gladly. It is becoming a hobby.'], seed + 'e'), mood: 'happy' },
  ];
}

const numbers = (b, t) => [
  ...(t ? [['Stake', ron(t.stake)], ['Total odds', odds(t.totalOdds)], ['Result', signed(b.profit), b.profit]] : []),
  ['Season after it', signed(b.rec.profit), b.rec.profit], ['Tickets won', b.rec.won + ' of ' + b.rec.n], ['Place then', b.rank.place + ' of ' + b.rank.of],
];

/** The whole story behind one item of the feed. */
export function openStory(state, item) {
  const t = item.ticketId && state.tickets.find(x => x.id === item.ticketId);
  const good = isGood(item.kind), base = { ...item, desk: DESK[item.kind], good, guests: [item.ai], byline: item.press?.by === 'groq' ? 'groq' : 'rules' };
  if (item.syndicate) return { ...base, ...jointArticle(state, item) };
  if (item.league) return { ...base, guests: item.members, ...leagueArticle(state, item) };
  if (item.kind === 'clash') {
    const [w, l] = item.sides;
    return { ...base, ...clashArticle(item), guests: [w.key, l.key], qa: clashInterview(item),
      tickets: [item.ticketId, item.otherTicket].map(id => state.tickets.find(x => x.id === id)).filter(Boolean),
      numbers: [w, l].map(s => [name(s.key), s.pick + ' at ' + odds(s.price)]),
      lessons: [{ title: 'One match proves nothing', text: 'To break even, the winner’s price of ' + odds(w.price) + ' has to be right ' + pct(1 / w.price) + ' of the time and the loser’s ' + odds(l.price) + ' ' + pct(1 / l.price) + '. Who has the better judgement only shows over many clashes.' }] };
  }
  if (!t) return { ...base, intro: item.press?.intro || item.body || '', paras: item.press?.article || [], qa: (item.press?.qa || []).map(x => ({ ...x, who: item.ai })), tickets: [], lessons: [], numbers: [] };
  if (item.kind === 'hot' || item.kind === 'cold') {
    const art = runArticle(state, item);
    return { ...base, intro: art.intro, paras: art.paras, qa: runInterview(state, item, art), tickets: [...art.run].reverse(), lessons: lessons(art.b).slice(-1), numbers: numbers(art.b) };
  }
  if (item.kind === 'up' || item.kind === 'down') {
    const art = moneyArticle(state, item);
    return { ...base, intro: art.intro, paras: art.paras, qa: moneyInterview(item, art), tickets: art.big, lessons: lessons(art.b).slice(-1), numbers: numbers(art.b) };
  }
  const b = brief(state, t), art = ticketArticle(b, item.kind, t.id), p = item.press;
  // Groq's press conference when there is one; the plain rules write a longer one from the ticket otherwise.
  const qa = p?.by === 'groq' && p.qa?.length >= 3 ? p.qa.map((x, i) => ({ ...x, who: b.key, mood: i === 0 ? (good ? 'happy' : 'sheepish') : undefined })) : ticketInterview(state, b, item.kind);
  return { ...base, intro: p?.intro || art.intro, paras: p?.article?.length ? [...p.article, standing(b)] : art.paras, qa, tickets: [t], lessons: lessons(b), numbers: numbers(b, t) };
}

/* ------------------------------------------------------ the weekly paper --- */

/** Monday 00:00 UTC of the week a moment falls in. */
export const monday = ms => { const d = new Date(ms); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - (d.getUTCDay() + 6) % 7); };
export const weekId = start => new Date(start).toISOString().slice(0, 10);
const weekTickets = (state, start) => (state.tickets || []).filter(t => t.source === 'ai' && AIS[t.strategy] && decided(t) && settledAt(t) >= start && settledAt(t) < start + 7 * DAY);

/** The Mondays that have a finished edition, newest first. */
export function editions(state, now = Date.now(), max = 12) {
  const weeks = new Set((state.tickets || []).filter(t => t.source === 'ai' && AIS[t.strategy] && decided(t)).map(t => monday(settledAt(t))));
  return [...weeks].filter(w => w + 7 * DAY <= now).sort((a, b) => b - a).slice(0, max);
}

/** One edition: the main story, the others, the week in numbers, best and worst, and which leagues paid. */
export function paper(state, start) {
  const end = start + 7 * DAY, week = weekTickets(state, start);
  const items = stories(state, { now: end - 1, days: 7, max: Infinity }).items.filter(i => i.at >= start);
  const ranked = items.sort((a, b) => weight(b) - weight(a) || hash(a.id) - hash(b.id));
  // The front page should not be about one AI only.
  const front = [];
  for (const s of ranked) if (front.length < 5 && !front.some(f => f.ai === s.ai)) front.push(s);
  const rows = [...new Set(week.map(t => t.strategy))].map(key => {
    const mine = week.filter(t => t.strategy === key);
    return { key, n: mine.length, won: mine.filter(t => t.status === 'won').length, staked: mine.reduce((s, t) => s + t.stake, 0), profit: mine.reduce((s, t) => s + ticketProfit(t), 0) };
  }).sort((a, b) => b.profit - a.profit);
  // Where the picks went right and wrong, by competition: 1 RON on each different pick, so stakes do not hide the picture.
  const seen = new Set(), comps = new Map();
  for (const t of week) for (const s of t.selections) {
    const o = legOutcome(s), id = [s.matchId, s.market || 'h2h', s.selection, s.line ?? ''].join('|');
    if ((o !== 'won' && o !== 'lost') || !s.competition || seen.has(id)) continue;
    seen.add(id);
    const c = comps.get(s.competition) || { name: s.competition, n: 0, won: 0, flat: 0 };
    c.n++; if (o === 'won') { c.won++; c.flat += s.price - 1; } else c.flat -= 1;
    comps.set(s.competition, c);
  }
  const quotes = front.flatMap(s => (s.press?.qa || []).slice(0, 2).map(x => ({ who: s.ai, text: x.a, story: s.id })).concat((s.quotes || []).map(q => ({ who: q.who, text: q.text, story: s.id }))));
  const beat = week.map(closing).filter(v => v !== null);
  return { id: weekId(start), start, end, lead: front[0] || null, others: front.slice(1), rows, best: rows[0] || null, worst: rows.length > 1 ? rows[rows.length - 1] : null,
    leagues: [...comps.values()].filter(c => c.n >= 4).sort((a, b) => b.flat / b.n - a.flat / a.n),
    quote: quotes.length ? pick(quotes, 'q' + start) : null,
    total: { n: week.length, won: week.filter(t => t.status === 'won').length, staked: week.reduce((s, t) => s + t.stake, 0), profit: week.reduce((s, t) => s + ticketProfit(t), 0),
      beatClose: beat.length >= 5 ? { n: beat.length, ahead: beat.filter(v => v > 0).length } : null } };
}

/* ------------------------------------------------------------- profiles --- */

/** One character's page: record, people, best and worst moments, its bets and its stories. */
export function profile(state, key, now = Date.now()) {
  const season = state.ais?.[key]?.season || 1, rec = recordAt(state, key, now, season), rel = state.social?.relations || {};
  const others = active(state).filter(k => k !== key).map(k => ({ key: k, to: rel[key]?.[k] || 0, from: rel[k]?.[key] || 0 }));
  const sorted = [...rec.tickets].sort((a, b) => ticketProfit(b) - ticketProfit(a)), recent = [...rec.tickets].sort((a, b) => settledAt(b) - settledAt(a));
  const clv = rec.tickets.map(closing).filter(v => v !== null);
  return { key, rec, rank: rankAt(state, key, now, season), mood: state.social?.mood?.[key] || 0, form: recent.slice(0, 8).map(t => t.status).reverse(),
    clv: clv.length >= 5 ? clv.reduce((s, v) => s + v, 0) / clv.length : null,
    friends: others.filter(o => o.to >= 1).sort((a, b) => b.to - a.to).slice(0, 3), rivals: others.filter(o => o.to <= -0.8).sort((a, b) => a.to - b.to).slice(0, 3),
    best: sorted[0]?.status === 'won' ? sorted[0] : null, worst: sorted.at(-1)?.status === 'lost' ? sorted.at(-1) : null,
    open: (state.tickets || []).filter(t => t.source === 'ai' && t.strategy === key && t.status === 'pending').sort((a, b) => Date.parse(a.matchDate) - Date.parse(b.matchDate)),
    stories: stories(state, { now, days: 120, max: Infinity }).items.filter(i => i.ai === key || i.other === key || i.members?.includes(key)) };
}
