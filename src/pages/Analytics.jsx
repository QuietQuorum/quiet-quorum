import React from 'react';
import HoldButton from '../components/HoldButton';
import Simulator from '../components/Simulator';
import ConclaveTrigger from '../components/ConclaveTrigger';
import { STATIC } from '../services/api';
import { useBetContext } from '../context/BetContext';

/** The simulator, plus the local-only "new season for everyone" switch. */
export default function Analytics() {
  const { clearPortfolio } = useBetContext();
  return <div className="desk">
    <header><h1>The<br/><em>simulator.</em></h1><div><p>Replay past seasons with the same code the AIs run live, and see who would have come out ahead.</p></div></header>
    <Simulator />
    {!STATIC && <section>
      <HoldButton onConfirm={clearPortfolio} confirmText="Start a new season for every AI and your manual bets? Balances go back to the starting amount. Old tickets stay in the history.">
        Hold for a new season for everyone
      </HoldButton>
    </section>}
    <ConclaveTrigger />
  </div>;
}
