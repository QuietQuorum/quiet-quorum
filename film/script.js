// Turns one council meeting (from council.enc.json) into the film's script: who speaks,
// which picks are debated, how the votes went, the ticket and the week in numbers.
// Pure function, no I/O: film/make.mjs feeds it, film/stage.js plays it.
import { AIS, COUNCIL_KEYS } from '../src/services/aiCatalog.js';

const NUMBERS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen',
  'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty'];
const word = n => NUMBERS[n] || String(n);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayLabel = iso => { const d = new Date(iso + 'T12:00:00Z'); return d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear(); };
/** "Wed 2 Dec · 21:30" in Romanian time. */
export function kickoffLabel(iso) {
  if (!iso) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Bucharest', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(iso)).map(x => [x.type, x.value]));
  return p.weekday + ' ' + p.day + ' ' + p.month + ' · ' + p.hour + ':' + p.minute;
}
const legWon = leg => {
  if (!leg.result || !/^\d+–\d+$/.test(leg.result)) return null;
  const [h, a] = leg.result.split('–').map(Number);
  return leg.side === 'home' ? h > a : a > h;
};
const AGAINST = /overrated|not in the form|too short|not convinced|no edge|stay away|I pass|I object/i; // only for old minutes without votes

/** The minutes of one pick: lines between "Next: <title>." and the chair's "Weighted vote" line. */
function segment(transcript, title) {
  const start = transcript.findIndex(l => l.who === 'Chair' && l.text.startsWith('Next: ' + title + '.'));
  if (start < 0) return null;
  const end = transcript.findIndex((l, i) => i > start && l.who === 'Chair');
  return { open: transcript[start], lines: transcript.slice(start + 1, end < 0 ? undefined : end), verdict: end < 0 ? null : transcript[end] };
}

/**
 * @param {object} data   decrypted council.enc.json: { council: { meetings }, tickets, aiWeek?, generatedAt }
 * @param {string} week   the meeting's week (Monday, yyyy-mm-dd)
 */
export function buildFilm(data, week) {
  const meetings = data.council?.meetings || [];
  const index = meetings.findIndex(m => m.week === week);
  if (index < 0) throw new Error('No meeting for the week of ' + week);
  const m = meetings[index];
  const keyOf = new Map(Object.entries(AIS).map(([k, v]) => [v.name, k]));
  const seated = new Set(COUNCIL_KEYS);
  const name = k => AIS[k]?.name || k;
  const beats = [], add = (type, o = {}) => beats.push({ type, ...o });
  const members = m.members.filter(x => seated.has(x.key));
  const voters = members.filter(x => !x.muted), muted = members.filter(x => x.muted).sort((a, b) => a.roi - b.roi);
  const cast = Object.fromEntries(members.map(x => [x.key, { name: name(x.key), ...(x.muted ? { muted: 'Lost ' + Math.round(-x.roi * 100) + '% of its stakes' } : { w: x.weight }) }]));

  add('title', { dur: 4.6 });
  const strongest = [...voters].sort((a, b) => b.weight - a.weight)[0];
  add('line', { who: 'chair', text: voters.length + ' AIs may vote this week. A vote counts by what the long tests showed and by the live record.' +
    (strongest ? ' Strongest voice: ' + name(strongest.key) + '.' : '') });
  if (muted.length) {
    muted.slice(0, 5).forEach((x, i) => add('mute', { who: x.key, dur: i ? 1.0 : 1.25 }));
    add('line', { who: 'chair', text: name(muted[0].key) + ' ' + muted[0].muted + '. It has lost its vote and stays quiet.' });
  }

  // Which picks to debate on screen: the ticket's, in ticket order, then one that was turned down.
  const mine = (data.tickets || []).filter(t => m.tickets?.includes(t.id));
  const ticket = mine.find(t => t.tier !== 'bomb') || null, bomb = mine.find(t => t.tier === 'bomb') || null;
  const open = mine.some(t => t.status === 'pending');
  const byMatch = new Map(m.picks.map(p => [p.matchId, p]));
  let shown = ticket ? ticket.selections.map(l => byMatch.get(l.matchId)).filter(Boolean) : m.picks.slice(0, 2);
  shown = shown.slice(0, 3);
  const debates = shown.map(p => ({ pick: p, carried: true }));
  const rejected = (m.rejected || [])[0];
  if (rejected) debates.push({ pick: rejected, carried: false });
  else { // Older meetings kept rejected picks only in the minutes.
    const v = m.transcript.findIndex(l => l.who === 'Chair' && /Rejected/.test(l.text));
    if (v > 0) {
      let s = v - 1; while (s > 0 && !(m.transcript[s].who === 'Chair' && m.transcript[s].text.startsWith('Next: '))) s--;
      const hit = m.transcript[s].text.match(/^Next: (.+) vs (.+)\. (.+) to win at ([\d.]+)\.$/);
      if (hit) debates.push({ pick: { title: hit[1] + ' vs ' + hit[2], selection: hit[3], price: Number(hit[4]) }, carried: false });
    }
  }
  debates.forEach(({ pick, carried }, i) => {
    const seg = segment(m.transcript, pick.title);
    const [home, away] = pick.title.split(' vs ');
    add('pick', { n: i + 1, home, away, pick: pick.selection, price: Number(pick.price).toFixed(2), when: kickoffLabel(pick.kickoff), dur: 3.0 });
    const votes = Object.fromEntries((pick.opinions || []).filter(o => seated.has(o.key)).map(o => [o.key, o.vote]));
    const said = new Set();
    let count = 0;
    for (const l of seg?.lines || []) {
      const who = keyOf.get(l.who);
      if (!who || said.has(l.text) || count >= 4) continue;
      said.add(l.text); count++;
      const against = votes[who] !== undefined ? votes[who] < 0 : AGAINST.test(l.text);
      if (!pick.opinions) votes[who] = against ? -1 : 1;
      add('line', { who, text: l.text, ...(against ? { mood: 'against' } : {}) });
    }
    const vt = seg?.verdict?.text || '';
    const nums = vt.match(/Weighted vote ([\d.]+) for, ([\d.]+) against/);
    const reason = vt.match(/Rejected: (.+?)\.?$/);
    add('vote', { yes: pick.yes ?? Number(nums?.[1] || 0), no: pick.no ?? Number(nums?.[2] || 0), verdict: carried ? 'CARRIED' : 'REJECTED',
      ...(reason ? { note: reason[1][0].toUpperCase() + reason[1].slice(1) } : {}), votes, dur: 3.6 });
  });
  if (!debates.length) add('line', { who: 'chair', text: 'Nothing carried this week: no pick had enough voices behind it. We keep the money.' });

  const stakeLine = t => {
    if (!(t.stakeVotes?.length > 1)) return;
    const sv = [...t.stakeVotes].sort((a, b) => b.stake - a.stake), hi = sv[0], lo = sv.at(-1);
    add('line', { who: 'chair', text: 'The table voted on the stake: ' + t.stake + ' RON. Boldest, ' + name(hi.key) + ' at ' + hi.stake + '; most careful, ' + name(lo.key) + ' at ' + lo.stake + '.' });
  };
  // The ticket and how it went.
  let filmTicket = null, credit = [], blame = [];
  if (ticket) {
    const legs = ticket.selections.map(l => ({ match: l.matchTitle, pick: l.selection, price: l.price.toFixed(2), score: l.result || '', won: legWon(l) }));
    const profit = ticket.status === 'won' ? ticket.potentialReturn - ticket.stake : ticket.status === 'lost' ? -ticket.stake : 0;
    filmTicket = { title: word(legs.length) + (legs.length === 1 ? ' pick' : ' picks') + ', one ticket.', legs, stake: ticket.stake, odds: ticket.totalOdds.toFixed(2),
      pays: ticket.potentialReturn.toFixed(0), status: ticket.status, profit, kick: kickoffLabel(ticket.matchDate) };
    add('ticket', { dur: 5.2 });
    stakeLine(ticket);
    if (ticket.status === 'pending') add('open', { dur: 3.2 });
    legs.forEach((l, i) => { if (l.score) add('result', { leg: i, dur: 2.4 }); });
    // Who was right: backers of winning legs and doubters of losing ones.
    const right = new Map(), wrong = new Set();
    for (const leg of ticket.selections) {
      const won = legWon(leg); if (won === null) continue;
      for (const o of byMatch.get(leg.matchId)?.opinions || []) {
        if ((o.vote > 0) === won) right.set(o.key, (right.get(o.key) || 0) + 1); else wrong.add(o.key);
      }
    }
    credit = [...right.keys()].filter(k => !wrong.has(k) && seated.has(k));
    blame = [...wrong].filter(k => seated.has(k));
    const best = [...right.entries()].filter(([k]) => !wrong.has(k)).sort((a, b) => b[1] - a[1]).map(([k]) => k).slice(0, 3);
    const list = ks => { const n = ks.map(name); return n.length <= 1 ? n.join('') : n.slice(0, -1).join(', ') + ' and ' + n.at(-1); };
    if (ticket.status === 'won') {
      add('won', { dur: 3.6 });
      add('line', { who: 'chair', text: 'Well done, team.' + (best.length ? ' Special credit to ' + list(best) + ', right on every pick.' : ''), mood: 'happy' });
      if (blame[0]) add('line', { who: blame[0], text: '…noted.', mood: 'sheepish', dur: 2.0 });
    } else if (ticket.status === 'lost') {
      add('lost', { dur: 3.2 });
      add('line', { who: 'chair', text: 'This week’s ticket is lost.' + (blame.length ? ' ' + list(blame.slice(0, 3)) + ', that one is on you.' : '') + ' We go again on Monday.' });
      const doubter = best.find(k => k !== 'chair');
      if (doubter) add('line', { who: doubter, text: 'I did say so.', mood: 'happy', dur: 2.0 });
    } else if (ticket.status === 'void') {
      add('void', { dur: 2.6 });
      add('line', { who: 'chair', text: 'A match was called off, so the stake comes back. We go again on Monday.' });
    }
  }
  // The long shot: what it adds to the main ticket, a few words for and against, its card and how it went.
  let filmBomb = null;
  if (bomb) {
    const legs = bomb.selections.map(l => ({ match: l.matchTitle, pick: l.selection, price: l.price.toFixed(2), score: l.result || '', won: legWon(l) }));
    const profit = bomb.status === 'won' ? bomb.potentialReturn - bomb.stake : bomb.status === 'lost' ? -bomb.stake : 0;
    filmBomb = { title: word(legs.length) + ' picks, one long shot.', legs, stake: bomb.stake, odds: bomb.totalOdds.toFixed(2), pays: bomb.potentialReturn.toFixed(0),
      status: bomb.status, profit, kick: kickoffLabel(bomb.matchDate) };
    const onMain = new Set((ticket?.selections || []).map(l => l.matchId));
    const extra = bomb.selections.filter(l => !onMain.has(l.matchId));
    add('line', { who: 'chair', text: 'Now the long shot. ' + word(legs.length) + ' picks at ' + bomb.totalOdds.toFixed(2) + ', ' + bomb.stake + ' RON to win ' + bomb.potentialReturn.toFixed(0) +
      (extra.length && ticket ? '. On top of the ticket: ' + extra.map(l => l.selection).join(', ') + '.' : '.') });
    let said = 0;
    for (const l of extra.length ? extra : bomb.selections) {
      if (said >= 4) break;
      const ops = (byMatch.get(l.matchId)?.opinions || []).filter(o => seated.has(o.key));
      const pro = ops.find(o => o.vote > 0), con = ops.find(o => o.vote < 0);
      if (pro) { add('line', { who: pro.key, text: l.selection + ': ' + pro.why }); said++; }
      if (con && said < 4) { add('line', { who: con.key, text: con.why, mood: 'against' }); said++; }
    }
    stakeLine(bomb);
    add('bticket', { dur: 5.2 });
    legs.forEach((l, i) => { if (l.score) add('result', { leg: i, dur: 1.8 }); });
    if (bomb.status === 'pending') add('open', { dur: 3.0 });
    else if (bomb.status === 'won') { add('won', { dur: 3.6 }); add('line', { who: 'chair', text: 'The long shot came in. ' + bomb.potentialReturn.toFixed(0) + ' RON for ' + bomb.stake + '. Nobody saw that coming.', mood: 'happy' }); }
    else if (bomb.status === 'lost') { add('lost', { dur: 3.0 }); add('line', { who: 'chair', text: 'The long shot did not come in. ' + bomb.stake + ' RON, the price of a dream.' }); }
    else if (bomb.status === 'void') add('void', { dur: 2.4 });
  }
  if (open) add('line', { who: 'chair', text: 'The bets are on. This is the first cut: the final one follows when the last match is over.' });

  // The week in numbers.
  const deposit = (data.council?.deposit || 20000) / 100;
  const council = (data.tickets || []).filter(t => t.source === 'council');
  const result = t => t.status === 'won' ? t.potentialReturn - t.stake : t.status === 'lost' ? -t.stake : 0;
  const total = council.reduce((s, t) => s + result(t), 0);
  const rows = (data.aiWeek || []).filter(r => seated.has(r.key) && r.settled > 0).map(r => ({ name: name(r.key), profit: Math.round(r.profit * 100) / 100 }))
    .sort((a, b) => b.profit - a.profit).slice(0, 14);
  const weekResult = mine.reduce((s, t) => s + result(t), 0);
  const summary = { period: 'week of ' + dayLabel(week), wallet: Math.round((deposit + total) * 100) / 100, councilWeek: weekResult, councilTotal: total,
    headline: !ticket ? 'A quiet week for the council.' : ticket.status === 'pending' ? 'The week has just begun.' : ticket.status === 'won' ? 'The council got it right.'
      : ticket.status === 'lost' ? (bomb?.status === 'won' ? 'The long shot saved the week.' : 'Not this time.') : 'Money back, no harm done.', rows };
  add('summary', { dur: 8 });
  add('outro', { dur: 5.5 });

  return {
    cut: open ? 'first' : 'final',
    week, session: meetings.length - index, weekLabel: 'week of ' + dayLabel(week),
    tagline: word(members.length) + ' AIs. One table. One ticket.', outroLine: 'Hidden. Encrypted. One word opens the door.',
    cast, beats, ticket: filmTicket, bomb: filmBomb, credit, blame, summary,
  };
}

/**
 * Two cuts a week: the first right after the meeting, while its bets are open, and the
 * final one (which replaces it) once every bet has settled. A meeting with no bets gets
 * only the final cut. films: the manifest entries [{ week, cut, heldAt }] (older ones have no
 * cut: they were final). A first cut of a meeting that was held again since is made again.
 * Returns { week, cut } or null.
 */
export function filmDue(data, films = []) {
  // Awards night: one film, once, as soon as the awards are frozen.
  if (data.awards?.list?.length && !films.some(f => (typeof f === 'string' ? f : f.week) === 'awards')) return { week: 'awards', cut: 'final' };
  // ...and one at the end of every league season (week 'season-N').
  for (const a of (data.seasonAwards || []).slice(0, 2)) if (a.list?.length && !films.some(f => (typeof f === 'string' ? f : f.week) === a.id)) return { week: a.id, cut: 'final' };
  for (const m of (data.council?.meetings || []).slice(0, 2)) { // newest first; never dig up old weeks
    const made = films.filter(f => (typeof f === 'string' ? f : f.week) === m.week && (!f.heldAt || f.heldAt === m.heldAt) && (!f.cut || f.cut === 'final' || f.heldAt === m.heldAt)).map(f => f.cut || 'final');
    if (made.includes('final')) continue;
    const mine = (data.tickets || []).filter(t => m.tickets?.includes(t.id));
    if (!mine.some(t => t.status === 'pending')) return { week: m.week, cut: 'final' };
    if (!made.length) return { week: m.week, cut: 'first' };
  }
  return null;
}
