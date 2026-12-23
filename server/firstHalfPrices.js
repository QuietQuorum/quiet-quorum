// The real first-half prices for Early Goal and Live Goal, asked for sparingly: ESPN refuses who asks too much.
// Before kick-off a match is asked about once in 40 minutes, live matches only when they could be a bet right now.
import { getFirstHalfPrice, getHalfTime } from './feed.js';
import { EARLY, expectedGoals, liveNow } from './ai/firstHalf.js';
import { readOptions, upcoming } from './ai/strategies.js';
import { log } from './log.js';

const KEEP = 40 * 60000, DAY = 24 * 3600000;
const MOST = 50;       // matches asked about per pass (two small requests each): live ones first, then the earliest kick-offs
const AT_ONCE = 4;

const goalsLine = (match, now) => {
  const all = readOptions(match, now, { includeExtra: false }).filter(o => o.market === 'total'), total = all.filter(o => o.bookmaker === all[0].bookmaker);
  return expectedGoals({ line: total[0]?.line, over: total.find(o => o.side === 'over')?.price, under: total.find(o => o.side === 'under')?.price });
};

/**
 * What is known about the first half of one match the owner asks about (ask.js): { over, under, goals } with today's price,
 * or { half: [1, 0] } once it is over. An empty object when nobody can tell.
 */
export async function firstHalfOf(state, match, { now = Date.now(), get = getFirstHalfPrice, halfTime = getHalfTime } = {}) {
  const seen = (state.firstHalf ||= { seen: {} }).seen, live = match.statusName === 'STATUS_FIRST_HALF', had = seen[match.id];
  const line = goalsLine(match, now), goals = [had?.goals, line].find(Number.isFinite), known = goals === undefined ? {} : { goals };
  try {
    if (!live && match.statusName && match.statusName !== 'STATUS_SCHEDULED') {
      const half = match.statusName === 'STATUS_HALFTIME' && match.score ? [match.score.home, match.score.away] : await halfTime(match.id);
      return half ? { half } : {};
    }
    if (!live && had && now - had.at < KEEP) return had.over ? { over: had.over, under: had.under, goals: had.goals } : known;
    const q = await get(match.id, { live }), sum = q ? Math.round(expectedGoals(q.goalsLine) * 100) / 100 : NaN, quote = q && { over: q.over, under: q.under, goals: Number.isFinite(sum) ? sum : goals };
    if (!live) seen[match.id] = { at: now, ...quote };
    return quote || known;
  } catch (error) { log.warn('First-half price of ' + match.id + ' unavailable: ' + error.message); return known; }
}

/**
 * { early, live }: Maps of match id to { over, under, goals }. `taken(key)` gives the match ids an AI already bet on.
 * The prices before kick-off are remembered in state.firstHalf, because online every pass is a new process.
 */
export async function firstHalfPrices(state, matches, { now = Date.now(), taken = () => new Set(), get = getFirstHalfPrice } = {}) {
  const seen = (state.firstHalf ||= { seen: {} }).seen;
  for (const [id, s] of Object.entries(seen)) if (now - s.at > DAY) delete seen[id];
  const early = new Map(), live = new Map(), had = { early: taken('earlyGoal'), live: taken('liveGoal') };
  const soon = upcoming(matches, now, EARLY.hours).filter(m => !m.resumed && !had.early.has(m.id) && goalsLine(m, now) >= EARLY.minGoals - 0.1)
    .sort((a, b) => Date.parse(a.commence_time) - Date.parse(b.commence_time));
  const jobs = [...matches.filter(m => liveNow(m) && !had.live.has(m.id)).map(m => ({ m, live: true })),   // live first: they cannot wait
    ...soon.filter(m => !(now - seen[m.id]?.at < KEEP)).map(m => ({ m, live: false }))].slice(0, MOST);
  let refused = false;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let job; !refused && (job = jobs.shift());) {
      try {
        const q = await get(job.m.id, { live: job.live });
        const quote = q && { over: q.over, under: q.under, goals: Math.round(expectedGoals(q.goalsLine) * 100) / 100 };
        if (job.live) { if (quote) live.set(job.m.id, quote); }
        else seen[job.m.id] = { at: now, ...quote };
      } catch (error) {
        if (/HTTP (403|429)/.test(error.message)) refused = true;   // asked too much: try again next pass
        log.warn('First-half price of ' + job.m.id + ' unavailable: ' + error.message);
      }
    }
  }));
  for (const m of soon) if (seen[m.id]?.over) early.set(m.id, seen[m.id]);
  return { early, live };
}
