import React from 'react';
import { Link } from 'react-router-dom';
import { AIS } from '../services/aiCatalog';
import ChairCard from '../components/ChairCard';
import Leaderboard from '../components/Leaderboard';
import SlipNotificationSettings from '../components/SlipNotificationSettings';
import { STATIC } from '../services/api';
import { useBetContext } from '../context/BetContext';
import { retired, secondDivision } from '../services/division';
import { ArrowUpRight } from 'lucide-react';

export default function Home() {
  const { account } = useBetContext();
  return <div className="desk">
    <header><h1>Quiet<br/><em>Quorum.</em></h1>
      <div><p>{Object.keys(AIS).length - secondDivision(account).size - retired(account).size} betting AIs run around the clock on practice money. Track who is up and who is down.</p><Link to="/bets">Today’s fixtures <ArrowUpRight size={16} strokeWidth={2} aria-hidden="true" /></Link></div>
    </header>
    <ChairCard chair={account.chair} />
    <Leaderboard />
    {secondDivision(account).size > 0 && <p className="trial-caption"><Link to="/second-division">See the second division ({secondDivision(account).size} AIs)</Link></p>}
    {STATIC ? <p className="trial-caption">Online view: updated about every 15 minutes by GitHub Actions. View-only; make changes in the local app.</p> : <SlipNotificationSettings />}
  </div>;
}
