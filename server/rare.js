// Rare prices (owner, 13 Dec 2026): when a price hunter sees a price far above the sharp one, it writes to the owner.
// Strict on purpose, because most "amazing" prices are mistakes or already gone:
// - at least 5% above the sharp price without its margin, and 2% above the average of all bookmakers; more than 12% is taken for a mistake;
// - seen twice, on two different downloads. The sharp prices are only downloaded every 3 hours (free plan), so the second look
//   comes at the next download: checking the stored price again after 15 minutes would prove nothing;
// - kick-off at least 2 hours away, one a day at most, never at night.
// On past seasons this rule found between 3 and 15 prices a season lately (Premier League and LaLiga, the only leagues with sharp prices).
// No bet is placed here and nothing changes how the AIs bet. Every alert is followed to its result, with a running score.
import { AIS } from '../src/services/aiCatalog.js';
import { powerDevig } from './ai/math.js';
import { EXCHANGE, readOptions } from './ai/strategies.js';

const HOUR = 3600000, MINUTE = 60000, DAY = 24 * HOUR, ZONE = 'Europe/Bucharest';
export const RARE = { edge: 0.05, maxEdge: 0.12, second: 0.02, minBooks: 5, minPrice: 1.3, maxPrice: 5, lead: 2 * HOUR, fresh: 45 * MINUTE, from: 8, until: 23, stake: 10, keep: 60 };
/** The AIs that compare prices; the one that has already backed the pick writes, else they take turns. */
export const HUNTERS = ['skeptic', 'sharpSingles', 'price'];
const SIDES = ['home', 'draw', 'away'];
const ron = v => (v > 0 ? '+' : v < 0 ? '-' : '') + Math.abs(v).toFixed(2) + ' RON';
const localDay = at => new Date(at).toLocaleDateString('en-CA', { timeZone: ZONE });
const localHour = at => Number(new Date(at).toLocaleString('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: ZONE }));

export function rareState(state) {
  return state.rare ||= { watch: {}, alerts: [], turn: 0 };
}

const stampOf = (match, title) => {
  const book = match.bookmakers.find(b => b.title === title), market = book?.markets?.find(m => m.key === 'h2h');
  return Date.parse(market?.last_update || book?.last_update || '') || 0;
};

/** Every price that meets the rule right now, best first. */
export function rarePrices(matches, now = Date.now()) {
  const out = [];
  for (const match of matches) {
    const kickoff = Date.parse(match.commence_time);
    if (!(kickoff >= now + RARE.lead) || kickoff > now + 7 * DAY || (match.statusName && match.statusName !== 'STATUS_SCHEDULED')) continue;
    const options = readOptions(match, now).filter(o => o.market === 'h2h'), books = [...new Set(options.map(o => o.bookmaker))];
    const sharpBook = books.find(b => /pinnacle/i.test(b)), sharpStamp = sharpBook && stampOf(match, sharpBook);
    if (!sharpStamp || books.length < RARE.minBooks) continue;
    const at = (book, side) => options.find(o => o.bookmaker === book && o.side === side);
    const average = powerDevig(SIDES.map(s => books.reduce((t, b) => t + at(b, s).price, 0) / books.length))?.probabilities;
    if (!average) continue;
    SIDES.forEach((side, i) => {
      const best = books.filter(b => b !== sharpBook && !EXCHANGE.test(b)).map(b => at(b, side)).sort((a, b) => b.price - a.price)[0];
      if (!best || best.price < RARE.minPrice || best.price > RARE.maxPrice) return;
      const fair = at(sharpBook, side).fair, edge = fair * best.price - 1;
      if (edge < RARE.edge || edge > RARE.maxEdge || average[i] * best.price - 1 < RARE.second) return;
      out.push({ id: match.id + '|' + side, matchId: match.id, title: match.home_team + ' vs ' + match.away_team, teams: [match.home_team, match.away_team], competition: match.sport_title,
        kickoff: match.commence_time, side, selection: best.selection, price: best.price, bookmaker: best.bookmaker, fair, edge,
        // A price without a time stamp (ESPN's own) is as new as this pass.
        stamp: Math.min(sharpStamp, stampOf(match, best.bookmaker) || now) });
    });
  }
  return out.sort((a, b) => b.edge - a.edge);
}

const pickName = a => a.side === 'draw' ? 'the draw' : a.selection + ' to win';
function words(a) {
  const open = { skeptic: 'I have tried to talk myself out of this one and failed.', sharpSingles: 'Boss, a price worth getting up for.', price: 'I do not say this often: somebody is selling too cheap.' }[a.key];
  return open + ' ' + pickName(a)[0].toUpperCase() + pickName(a).slice(1) + ' at ' + a.price.toFixed(2) + ' with ' + a.bookmaker + ', when the sharp price says ' + (1 / a.fair).toFixed(2) + ' would be fair. I saw it twice, on two different price lists. '
    + (a.fair < 0.5 ? 'It still loses more often than it wins' : 'It can still lose') + ', and rare does not mean safe. Check your own bookmaker first: if it offers less than ' + (1.02 / a.fair).toFixed(2) + ', there is nothing special left.';
}

/**
 * Every pass: look for rare prices, and write about one seen on two downloads. Returns the new alert, or null.
 * `social.live` gets the private message; the phone message is sent by the engine.
 */
export function rareTick(state, social, matches, now = Date.now()) {
  const r = rareState(state), found = rarePrices(matches, now), watch = {};
  // The sharp price just before kick-off, to see later whether the alert was right about the price.
  for (const a of r.alerts) {
    if (a.status !== 'pending' || Date.parse(a.kickoff) <= now) continue;
    const match = matches.find(m => m.id === a.matchId), sharp = match && readOptions(match, now).find(o => o.market === 'h2h' && /pinnacle/i.test(o.bookmaker) && o.side === a.side);
    if (sharp) a.lastFair = sharp.fair;
  }
  for (const c of found) watch[c.id] = r.watch[c.id] || { stamp: c.stamp, at: new Date(now).toISOString(), key: null };
  r.watch = watch;   // a price that is gone is forgotten; it starts again if it comes back
  const hour = localHour(now), busy = r.alerts.some(a => localDay(Date.parse(a.at)) === localDay(now));
  for (const c of found) {
    const w = watch[c.id];
    w.key ||= state.tickets.find(t => t.source === 'ai' && HUNTERS.includes(t.strategy) && t.selections.some(s => s.matchId === c.matchId && (s.market || 'h2h') === 'h2h' && s.side === c.side))?.strategy
      || HUNTERS[r.turn++ % HUNTERS.length];
    if (busy || hour < RARE.from || hour >= RARE.until || c.stamp <= w.stamp || now - c.stamp > RARE.fresh || r.alerts.some(a => a.matchId === c.matchId)) continue;
    const { stamp, id, ...rest } = c, alert = { id: 'rare:' + id, key: w.key, at: new Date(now).toISOString(), ...rest, status: 'pending' };
    if (!state.ais[alert.key]) continue;
    r.alerts.unshift(alert); r.alerts.length = Math.min(r.alerts.length, RARE.keep);
    social.live.push({ id: alert.id, room: 'you-' + alert.key, who: alert.key, at: alert.at, by: 'rules', text: words(alert), tip: tipOf(alert) });
    return alert;
  }
  return null;
}
const tipOf = ({ matchId, title, competition, kickoff, side, selection, price, bookmaker, fair, edge, status, score }) => ({ matchId, title, competition, kickoff, side, selection, price, bookmaker, fair, edge, result: status === 'pending' ? null : status, score: score || null });

/** How all alerts have done so far, as if each had been a small bet of the same size. */
export function rareScore(alerts) {
  const done = alerts.filter(a => ['won', 'lost'].includes(a.status));
  return { sent: alerts.length, settled: done.length, won: done.filter(a => a.status === 'won').length, stake: RARE.stake,
    profit: Math.round(done.reduce((s, a) => s + (a.status === 'won' ? a.price - 1 : -1), 0) * RARE.stake * 100) / 100 };
}

/** Follows alerts to the final score. `results(days)` gives { matchId: { homeScore, awayScore, void } } for YYYY-MM-DD days. */
export async function rareResults(state, social, results, now = Date.now()) {
  const open = rareState(state).alerts.filter(a => a.status === 'pending' && Date.parse(a.kickoff) < now - 100 * MINUTE);
  if (!open.length) return 0;
  const days = [...new Set(open.flatMap(a => [-1, 0, 1].map(d => new Date(Date.parse(a.kickoff) + d * DAY).toISOString().slice(0, 10))))];
  const found = await results(days);
  let n = 0;
  for (const a of open) {
    const res = found[a.matchId], gone = res?.void || (!res && now - Date.parse(a.kickoff) > 4 * DAY);
    if (!gone && !Number.isFinite(res?.homeScore)) continue;
    a.settledAt = new Date(now).toISOString(); n++;
    if (gone) a.status = 'void';
    else { const side = res.homeScore > res.awayScore ? 'home' : res.homeScore < res.awayScore ? 'away' : 'draw'; a.status = side === a.side ? 'won' : 'lost'; a.score = res.homeScore + '–' + res.awayScore; }
    const message = social.live.find(m => m.id === a.id); if (message) message.tip = tipOf(a);
    const s = rareScore(state.rare.alerts), later = a.lastFair ? a.lastFair * a.price - 1 : null;
    social.live.push({ id: a.id + ':result', room: 'you-' + a.key, who: a.key, at: a.settledAt, by: 'rules', reply: message ? a.id : undefined,
      text: (a.status === 'void' ? a.title + ' was not played, so this one does not count.' : a.title + ' finished ' + a.score + '. ' + (a.status === 'won' ? 'It came in.' : 'It lost.'))
        + (later === null || a.status === 'void' ? '' : later > 0 ? ' By kick-off the price I showed you was still better than fair, by ' + (later * 100).toFixed(1) + '%.' : ' By kick-off the market had moved away from me, so the price was not that good after all.')
        + (s.settled ? ' Score of all our alerts: ' + s.won + ' of ' + s.settled + ' right, ' + ron(s.profit) + ' if each had been ' + RARE.stake + ' RON.' : '') });
  }
  return n;
}

/** For the pages: the alerts with their score, and who is waiting for a second look (never which match). */
export function rarePublic(state) {
  const r = state.rare;
  return r ? { alerts: r.alerts, score: rareScore(r.alerts), checking: [...new Set(Object.values(r.watch).map(w => w.key).filter(Boolean))] } : null;
}
/** What an AI may say about its alerts when asked. */
export const rareOf = (state, key) => (state.rare?.alerts || []).filter(a => a.key === key).slice(0, 3).map(a => ({ match: a.title, pick: pickName(a), odds: a.price, bookmaker: a.bookmaker, result: a.status, score: a.score, by: AIS[key]?.name }));
