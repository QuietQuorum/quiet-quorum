import React from 'react';
import { AIS } from '../services/aiCatalog';

/** How the AIs voted on a bet's stake (the stake is the weighted middle vote). */
export default function StakeVotes({ votes, stake }) {
  if (!votes?.length) return null;
  return <details className="stake-votes">
    <summary>Stake voted by {votes.length} AI{votes.length > 1 ? 's' : ''}: {stake.toFixed(2)} RON</summary>
    <ul>{[...votes].sort((a, b) => b.stake - a.stake).map(v => <li key={v.key}><span>{AIS[v.key]?.name || v.key}</span><b>{v.stake.toFixed(2)} RON</b></li>)}</ul>
    <p className="muted">Each AI proposes a stake from the chance it gives the bet and its own temper; the stake is the middle vote, weighted by each AI's voting weight.</p>
  </details>;
}
