// The owner's own Superbet tickets, added to the manual wallet ("My bets") on the
// online dashboard. They live in my-bets.enc.json at the repo root, encrypted (the
// repo is public) with a key derived from the NTFY_TOPIC secret, like the TESTER01
// tips. Each ticket id is added once; tickets already in the state are left alone.
// Write the file with:  NTFY_TOPIC=<topic> node server/scripts/my-bets.js <tickets.json>
// (tickets.json comes from docs/My-bets/import_bets.py, which reads copied Superbet tickets).
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { decrypt, deriveKey, encrypt } from './pages/vault.js';
import { log } from './log.js';

export const MY_BETS_FILE = path.join(config.root, 'my-bets.enc.json');
const SALT = 'bXktYmV0cy1zdXBlcmJldC12MQ=='; // fixed: the key must not change between runs
const secret = () => process.env.TIPS_KEY || config.ntfyTopic;

export function sealMyBets(tickets, key = secret()) {
  return encrypt(deriveKey(key, SALT), SALT, tickets);
}

export function readMyBets(file = MY_BETS_FILE) {
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const list = decrypt(deriveKey(secret(), raw.salt), raw);
    return Array.isArray(list) ? list : [];
  } catch (error) {
    if (error.code !== 'ENOENT') log.warn('my-bets.enc.json unreadable: ' + error.message);
    return [];
  }
}

const OUTCOME = { Won: 'won', Lost: 'lost', Void: 'void' };
const STATUS = { Won: 'won', Lost: 'lost', Void: 'void', 'Cashed out': 'won' };
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

/** Romanian local time (EET, UTC+2 in winter; Superbet shows Bucharest time) to an ISO date. */
function iso(date, time = '12:00') {
  if (!date) return null;
  const t = Date.parse(date + 'T' + time + ':00Z');
  const month = Number(date.slice(5, 7));
  const offset = month >= 4 && month <= 10 ? 3 : 2;
  return new Date(t - offset * 3600000).toISOString();
}

/** One Superbet pick ("1", "X2", "Peste 1.5", a team name) and its market text to the engine's leg fields. */
export function readPick(pick, market, home, away) {
  const p = norm(pick).replace(/^sc-/, ''), m = norm(market); // "SC-1": Super Cota on the home win
  const team = name => norm(name) === norm(home) ? 'home' : norm(name) === norm(away) ? 'away' : null;
  const name = side => side === 'home' ? home : away;
  const goals = p.match(/^(peste|sub)\s*([\d.]+)/);
  const ou = goals && { side: goals[1] === 'peste' ? 'over' : 'under', line: Number(goals[2]) };
  if (/pauza sau final/.test(m)) {
    const side = team(pick);
    if (side) return { market: 'half_or_full', team: side, selection: name(side) + ' at half-time or full-time' };
  } else if (/prima repriza/.test(m) && ou) {
    return { market: 'ht_total', ...ou, selection: 'First-half goals - ' + ou.side + ' ' + ou.line };
  } else if (/^gg &/.test(m)) {
    return { market: 'special', selection: 'Both teams score and over 2.5 goals' };
  } else if (/ambele|\(gg\)/.test(m)) {
    const side = p === 'da' ? 'yes' : p === 'nu' ? 'no' : null;
    if (side) return { market: 'btts', side, selection: 'Both teams to score - ' + side };
  } else if (/sansa dubla/.test(m)) {
    const side = { '1x': 'homeDraw', x2: 'drawAway', '12': 'homeAway' }[p.replace(/\s/g, '')];
    const label = { homeDraw: home + ' or draw', drawAway: 'Draw or ' + away, homeAway: home + ' or ' + away }[side];
    if (side) return { market: 'double', side, selection: 'Double chance - ' + label };
  } else if (/^total goluri ./.test(m) && ou) {
    const side = team(market.replace(/^\s*total goluri\s*/i, ''));
    if (side) return { market: 'team_total', team: side, ...ou, selection: name(side) + ' goals - ' + ou.side + ' ' + ou.line };
  } else if (/total goluri/.test(m) && ou) {
    return { market: 'total', ...ou, selection: 'Total goals - ' + ou.side + ' ' + ou.line };
  } else if (/^final/.test(m)) {
    const side = p === '1' ? 'home' : p === '2' ? 'away' : p === 'x' ? 'draw' : team(pick);
    if (side) return { market: 'h2h', side, selection: side === 'draw' ? 'Draw' : name(side) };
  }
  return { market: 'special', selection: String(pick).trim() + (market && !/cote m/i.test(market) ? ' (' + String(market).trim() + ')' : '') };
}

/** Tickets from import_bets.py to manual tickets for the engine state. */
export function toTickets(list, season = 1) {
  return list.filter(t => t && /^[0-9A-Z]{4}-[0-9A-Z]{6}$/.test(t.id) && STATUS[t.status] && t.stake > 0 && t.odds > 1).map(t => {
    const selections = [];
    t.legs.forEach((l, n) => {
      const base = { matchId: 'superbet:' + norm(l.home) + '|' + norm(l.away) + '|' + l.date, matchDate: iso(l.date, l.time),
        matchTitle: l.home + ' vs ' + l.away, teams: [l.home, l.away], competition: l.league, bookmaker: 'Superbet',
        result: l.score || undefined };
      const sels = l.sels?.length ? l.sels : [{ pick: l.pick, market: '', result: l.result }];
      const builder = sels.length > 1;
      const share = builder ? Number((l.odds ** (1 / sels.length)).toFixed(4)) : l.odds;
      for (const s of sels) {
        // The ticket's own word wins over a result read from the score (Super Avantaj, refunds, won tickets).
        const settled = l.saved || l.result === 'Won' && !builder ? 'won' : l.result === 'Void' ? 'void'
          : OUTCOME[s.result] || (l.result === 'Won' ? 'won' : undefined);
        selections.push({ ...base, ...readPick(s.pick, s.market, l.home, l.away), price: share, openingPrice: share,
          ...(builder ? { builderId: 'b' + n, builderPrice: l.odds } : {}), ...(settled ? { settled } : {}) });
      }
    });
    const payout = t.payout ?? (t.status === 'Won' ? Number((t.stake * t.odds).toFixed(2)) : null);
    const plain = Number((t.stake * t.odds).toFixed(2));
    const last = selections.map(s => Date.parse(s.matchDate)).filter(Number.isFinite).sort((a, b) => b - a)[0];
    const placed = iso(t.placed, t.time);
    return {
      id: 'superbet-' + t.id, source: 'manual', copiedFrom: 'Superbet', importedFrom: 'superbet', bookTicket: t.id,
      status: STATUS[t.status], cashedOut: t.status === 'Cashed out' || undefined, season,
      datePlaced: placed, settledAt: new Date(Math.max(last ? last + 2 * 3600000 : 0, Date.parse(placed))).toISOString(),
      stake: t.stake, totalOdds: t.odds, currency: 'RON',
      potentialReturn: payout ?? plain,
      bookAdjustment: payout != null && payout !== plain && t.status === 'Won' ? Number((payout - plain).toFixed(2)) : undefined,
      selections,
    };
  });
}

/** Add tickets from my-bets.enc.json that the state does not have yet. Online only. */
export function applyMyBets(state, { list = readMyBets(), online = process.env.TEST_PERIOD === '1' } = {}) {
  if (!online || !list.length) return [];
  const known = new Set(state.tickets.map(t => t.id));
  const added = toTickets(list, state.ais.manual.season).filter(t => !known.has(t.id));
  if (!added.length) return [];
  state.tickets.push(...added);
  state.tickets.sort((a, b) => Date.parse(b.datePlaced) - Date.parse(a.datePlaced));
  log.info('My bets: added ' + added.length + ' Superbet tickets');
  return added;
}
