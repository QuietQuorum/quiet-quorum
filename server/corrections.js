// A repair that runs once (Dec 2026): matches that went to extra time or penalties never got a result, so their legs
// were refunded after three days. Tickets with such a leg are graded again on the score after 90 minutes, and so are the
// council's shortlisted picks and the bets it sent. Nothing else is touched: a match that was really cancelled stays
// refunded, and every ticket keeps the day it was settled. Balances follow, they are worked out from the tickets.
import { ticketProfit } from '../src/services/aiStats.js';
import { HALF_TIME_MARKETS, decidingGoal, readScore } from '../src/services/legRules.js';
import { grade, oddsWithoutVoid } from '../src/services/practice.js';

const DAY = 86400000, TRIES = 3;
const r2 = v => Math.round(v * 100) / 100;
const dayOf = ms => new Date(ms).toISOString().slice(0, 10).replaceAll('-', '');
const cancelled = leg => leg.result === 'cancelled';

/** What a settled leg already knows, in the shape of a result. */
function recorded(leg) {
  if (cancelled(leg)) return { void: true };
  const score = readScore(leg.result), [homeTeam, awayTeam] = leg.teams || String(leg.matchTitle).split(' vs ');
  if (!score) return undefined;
  return { homeTeam, awayTeam, homeScore: score[0], awayScore: score[1], winningSelection: score[0] > score[1] ? homeTeam : score[0] < score[1] ? awayTeam : 'Draw', firstGoal: leg.firstGoal };
}

/** Grade one settled ticket again with the scores found: true when it could be done. */
function regrade(ticket, found, now) {
  const known = {};
  for (const leg of ticket.selections) {
    const r = found[leg.matchId] || recorded(leg);
    if (!r) return false;
    const half = leg.halfTime === 'unknown' ? [null, null] : readScore(leg.halfTime) || [];
    known[leg.matchId] = { ...known[leg.matchId], ...r, ...(half.length && { htHome: half[0], htAway: half[1] }) };
  }
  const full = { ...ticket, totalOdds: ticket.originalOdds ?? ticket.totalOdds, potentialReturn: ticket.originalReturn ?? ticket.potentialReturn }, status = grade(full, known);
  if (status === 'pending') return false;
  // What it said before, so a correction can be taken back.
  ticket.correctedFrom = { status: ticket.status, totalOdds: ticket.totalOdds, potentialReturn: ticket.potentialReturn, legs: ticket.selections.map(l => l.result) };
  ticket.status = status;
  ticket.totalOdds = full.totalOdds; ticket.potentialReturn = full.potentialReturn;
  delete ticket.originalOdds; delete ticket.originalReturn;
  if (status === 'won' && ticket.selections.some(leg => known[leg.matchId].void)) {
    Object.assign(ticket, { originalOdds: full.totalOdds, originalReturn: full.potentialReturn, totalOdds: oddsWithoutVoid(full, known) });
    ticket.potentialReturn = r2(ticket.stake * ticket.totalOdds);
  }
  for (const leg of ticket.selections) if (found[leg.matchId]) leg.result = found[leg.matchId].homeScore + '–' + found[leg.matchId].awayScore;
  ticket.corrected = new Date(now).toISOString();
  return true;
}

/** The council's picks, and the messages built on them. */
function correctCouncil(state, found) {
  const d = state.daily, fixed = new Set();
  for (const p of (d?.meetings || []).flatMap(m => m.picks || [])) {
    const r = p.result?.void && found[p.matchId];
    if (!r) continue;
    p.result = { won: p.side === 'home' ? r.homeScore > r.awayScore : r.awayScore > r.homeScore, score: r.homeScore + '–' + r.awayScore };
    fixed.add(p.id);
  }
  const picks = new Map((d?.meetings || []).flatMap(m => m.picks || []).map(p => [p.id, p]));
  for (const m of d?.messages || []) {
    if (!m.result || !m.legs.some(l => fixed.has(l.pickId))) continue;
    const res = m.legs.map(l => picks.get(l.pickId)?.result);
    if (!res.every(Boolean)) continue;
    const live = m.legs.filter((l, i) => !res[i].void), status = res.some(r => !r.void && !r.won) ? 'lost' : live.length ? 'won' : 'void';
    m.result = { status, ...(status === 'won' && { odds: r2(live.reduce((x, l) => x * l.price, 1)) }), at: m.result.at };
    m.scores = res.map(r => r.score || 'void');
    const sent = d.sentBets?.find(b => b.id === m.id);
    if (sent) Object.assign(sent, { status, odds: m.result.odds || m.odds });
  }
  return fixed.size;
}

/**
 * `results(days, wanted)` and `halfTime(id)` are the feed's getResults and getHalfTime. ESPN is asked one day at a time.
 * Returns { tickets: [{ ticket, before, change }], picks } for what was corrected now, or null when there is nothing left to do.
 */
export async function correctExtended(state, { now = Date.now(), results, halfTime }) {
  const log = state.corrections ||= {}, job = log.extended ||= { tries: 0, tickets: 0, won: 0, lost: 0, change: 0 };
  if (job.done) return null;
  job.tries++;
  // Tickets imported from a bookmaker carry the bookmaker's own result.
  const tickets = state.tickets.filter(t => ['won', 'lost', 'void'].includes(t.status) && t.selections.some(cancelled) && !t.selections.some(l => l.settled));
  const open = [...tickets.flatMap(t => t.selections.filter(cancelled).map(l => ({ id: l.matchId, at: Date.parse(l.matchDate || t.matchDate) }))),
    ...(state.daily?.meetings || []).flatMap(m => m.picks || []).filter(p => p.result?.void).map(p => ({ id: p.matchId, at: Date.parse(p.kickoff) }))].filter(x => Number.isFinite(x.at));
  const wanted = new Set(open.map(x => x.id)), days = [...new Set(open.flatMap(x => [-1, 0, 1].map(d => dayOf(x.at + d * DAY))))].sort(), found = {};
  let complete = true;
  for (const day of days) {
    const got = await results([day], wanted);
    if (!got.checked.has(day)) complete = false;
    for (const id of wanted) if (got.results[id]?.extended) found[id] = got.results[id];
  }
  const out = [];
  for (const ticket of tickets) {
    const legs = ticket.selections.filter(l => cancelled(l) && found[l.matchId]);
    if (!legs.length) continue;
    let ready = true;
    for (const leg of legs) {
      const goal = leg.live && (decidingGoal(leg, found[leg.matchId].goals) ?? found[leg.matchId].firstGoal); if (Number.isFinite(goal)) leg.firstGoal = goal;
      if (!HALF_TIME_MARKETS.has(leg.market) || leg.halfTime) continue;
      const half = await halfTime(leg.matchId);
      if (half === undefined) ready = false; else leg.halfTime = half ? half[0] + '–' + half[1] : 'unknown';
    }
    const before = { status: ticket.status, profit: ticketProfit(ticket) };
    if (!ready || !regrade(ticket, found, now)) { complete = false; continue; }
    const change = r2(ticketProfit(ticket) - before.profit);
    out.push({ ticket, before: before.status, change });
    job.tickets++; if (ticket.status !== before.status && job[ticket.status] !== undefined) job[ticket.status]++;
    job.change = r2(job.change + change);
  }
  const picks = correctCouncil(state, found);
  job.picks = (job.picks || 0) + picks;
  if (complete || job.tries >= TRIES) { job.done = true; job.at = new Date(now).toISOString(); }
  return { tickets: out, picks };
}

/** The message for the phone: what changed, biggest first. */
export function correctionReport(done, name) {
  const moved = done.tickets.filter(x => x.before !== x.ticket.status || x.change), sum = r2(moved.reduce((s, x) => s + x.change, 0)), ron = v => (v < 0 ? '-' : '+') + Math.abs(v).toFixed(2) + ' RON';
  if (!moved.length) return null;
  const word = s => s === 'void' ? 'refunded' : s;
  const lines = [...moved].sort((a, b) => Math.abs(b.change) - Math.abs(a.change)).slice(0, 12).map(({ ticket: t, before, change }) =>
    name(t) + ': ' + (t.selections.length > 1 ? t.selections.length + ' picks' : t.selections[0].matchTitle) + ', ' + (before === t.status ? word(before) + ' at better odds' : word(before) + ' → ' + word(t.status)) + ', ' + ron(change));
  return { title: moved.length === 1 ? '1 ticket corrected' : moved.length + ' tickets corrected',
    body: 'A match that went to extra time or penalties was refunded by mistake. It now counts with its score after 90 minutes.\n' + lines.join('\n') + (moved.length > 12 ? '\nand ' + (moved.length - 12) + ' more' : '') + '\nTogether: ' + ron(sum) };
}
