// What Live Goal needs for the second half from one pass to the next: every match's shots at half-time, so that the shots after the break can be
// counted, and the live price of the few matches that could be a bet right now (ESPN refuses who asks too much).
import { getLatePrice } from './feed.js';
import { secondNow, nextGoalPrice } from './ai/secondHalf.js';
import { log } from './log.js';

const HOUR = 3600000, MOST = 20, AT_ONCE = 2;

/** Remember the shots at half-time. A pass that missed the break may still start from the first minutes after it. */
export function rememberBreak(state, matches, now) {
  const seen = (state.secondHalf ||= { seen: {} }).seen;
  for (const [id, s] of Object.entries(seen)) if (now - s.at > 3 * HOUR) delete seen[id];
  for (const { id, second: g } of matches) if (g && Number.isFinite(g.onTarget) && (g.pause || (!seen[id] && g.minute <= 50))) seen[id] = { at: now, minute: g.pause ? 45 : g.minute, onTarget: g.onTarget };
  return seen;
}

/** Map of match id to { game, price, goals } for the matches that could be a bet. `taken` = match ids already bet on. */
export async function secondHalfPrices(state, matches, { now = Date.now(), taken = new Set(), get = getLatePrice } = {}) {
  const seen = rememberBreak(state, matches, now), out = new Map();
  const jobs = matches.filter(m => !taken.has(m.id)).map(m => ({ id: m.id, game: secondNow(m, seen[m.id]) })).filter(j => j.game).sort((a, b) => b.game.minute - a.game.minute).slice(0, MOST);
  let refused = false;
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let job; !refused && (job = jobs.shift());) {
      try { const quote = nextGoalPrice(await get(job.id), job.game); if (quote) out.set(job.id, { game: job.game, ...quote }); }
      catch (error) {
        if (/HTTP (403|429)/.test(error.message)) refused = true;   // asked too much: try again next pass
        log.warn('Live goals price of ' + job.id + ' unavailable: ' + error.message);
      }
    }
  }));
  return out;
}
