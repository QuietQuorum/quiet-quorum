import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useBetContext } from '../context/BetContext';
import { ticketProfit } from '../services/aiStats';
import { ChairTicket, ChairWallet, signed, weekName } from '../components/ChairCard';
import Face from '../components/fun/Face';

/** Every weekly bet of the council, newest week first. */
export default function Chair() {
  const { account } = useBetContext(), chair = account.chair;
  const weeks = [...new Set((chair?.tickets || []).map(t => t.councilWeek))].sort().reverse();
  return <div className="desk detail chair-page">
    <Link to="/" className="back"><ArrowLeft size={15} aria-hidden="true" /> Leaderboard</Link>
    <div className="chair-head"><Face who="chair" size={88} /><div><h1>The Chair</h1><p>Once a week the AIs vote, and the Chair places what they agree on: a main ticket and a long shot. Practice money only.</p></div></div>
    {!chair ? <p className="muted">{account.loaded ? 'The weekly bets appear here after the next engine update.' : 'Loading…'}</p> : <>
      <ChairWallet chair={chair} />
      {!weeks.length && <p className="muted">No weekly bet yet.</p>}
      {weeks.map(w => {
        const tickets = chair.tickets.filter(t => t.councilWeek === w), profit = tickets.reduce((s, t) => s + ticketProfit(t), 0), open = tickets.some(t => t.status === 'pending');
        return <section key={w}><div className="chair-week"><h2>{weekName(w)}</h2><span className={profit > 0 ? 'status-won' : profit < 0 ? 'status-lost' : 'muted'}>{open && !profit ? 'Still open' : signed(profit) + (open ? ' so far' : '')}</span></div>
          <div className="chair-bets">{tickets.map(t => <ChairTicket key={t.id} ticket={t} votes />)}</div></section>;
      })}
    </>}
  </div>;
}
