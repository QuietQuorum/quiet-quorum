import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, ChevronDown } from 'lucide-react';
import { aiStats, ticketProfit } from '../services/aiStats';
import { legOutcome } from '../services/betAnalysis';
import Face from './fun/Face';
import StakeVotes from './StakeVotes';

const ZONE = 'Europe/Bucharest';
const when = iso => new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: ZONE });
export const weekName = week => 'Week of ' + new Date(week + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
export const signed = v => (v > 0.004 ? '+' : v < -0.004 ? '−' : '') + Math.abs(v).toFixed(2) + ' RON';
const tone = v => v > 0.004 ? 'status-won' : v < -0.004 ? 'status-lost' : '';
const STATUS = { pending: 'Pending', won: 'Won', lost: 'Lost', void: 'Refunded' };

/** One weekly ticket: its matches, the money and how it ended. */
export function ChairTicket({ ticket: t, votes, fold }) {
  const done = t.status === 'won' || t.status === 'lost';
  const Box = fold ? 'details' : 'article', Top = fold ? 'summary' : 'div';
  return <Box className="chair-ticket" {...(fold ? { open: t.tier !== 'bomb' } : {})}>
    <Top className="chair-ticket-top"><h4>{t.tier === 'bomb' ? 'Long shot' : 'Main ticket'}</h4><strong>{Number(t.totalOdds).toFixed(2)}</strong><em className={'status-' + t.status}>{STATUS[t.status] || t.status}{done ? ' ' + signed(ticketProfit(t)) : ''}</em>{fold && <ChevronDown size={16} aria-hidden="true" />}</Top>
    <ul>{t.selections.map((s, i) => {
      const outcome = legOutcome(s);
      return <li key={s.matchId + i}><span><b>{s.selection} to win</b><Link to={'/match/' + s.matchId}>{s.matchTitle}</Link><small>{s.competition} · {s.result ? 'finished ' + s.result : when(s.matchDate)}{outcome ? <span className={'status-' + outcome}> · {outcome === 'void' ? 'refunded' : outcome}</span> : null}</small></span><span>{Number(s.price).toFixed(2)}</span></li>;
    })}</ul>
    <p>{Number(t.stake).toFixed(2)} RON {t.status === 'pending' ? 'pays' : t.status === 'won' ? 'paid' : 'would have paid'} {Number(t.potentialReturn).toFixed(2)} RON. <Link to={'/ticket/' + t.id}>Details</Link></p>
    {votes && <StakeVotes votes={t.stakeVotes} stake={Number(t.stake)} />}
  </Box>;
}

/** The Chair's wallet in numbers. */
export function ChairWallet({ chair }) {
  const s = aiStats(chair.tickets, chair.deposit);
  return <dl className="chair-wallet">
    <div className="chair-profit"><dt>Profit</dt><dd className={tone(s.profit)}>{signed(s.profit)}</dd></div>
    <div><dt>Wallet</dt><dd>{s.balance.toFixed(2)} RON</dd></div>
    <div><dt>Won-lost</dt><dd>{s.won}-{s.lost}</dd></div>
    <div><dt>On open tickets</dt><dd>{s.reserved.toFixed(2)} RON</dd></div>
  </dl>;
}

/** The leaderboard page's card for the Chair: the council's weekly bets and what they have brought in. */
export default function ChairCard({ chair }) {
  if (!chair) return null;
  const now = chair.tickets.filter(t => t.councilWeek === chair.week);
  return <section className="chair-card" aria-labelledby="chair-title">
    <div className="chair-who">
      <Face who="chair" size={72} />
      <div><h2 id="chair-title">The Chair</h2><p>Places the council’s weekly bets, from a wallet that started at {chair.deposit} RON.</p></div>
      <ChairWallet chair={chair} />
      <Link className="chair-all" to="/chair">All weekly bets <ArrowUpRight size={15} aria-hidden="true" /></Link>
    </div>
    <div className="chair-bets">
      <h3>{chair.week ? weekName(chair.week) : 'This week'}</h3>
      {now.length ? now.map(t => <ChairTicket key={t.id} ticket={t} fold />)
        : <p className="muted">{chair.week ? 'The council met and placed no bet this week.' : 'The council has not met yet.'}</p>}
    </div>
  </section>;
}
