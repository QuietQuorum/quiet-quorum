import React from 'react';
import { NavLink } from 'react-router-dom';

/** First / second division switch above the leaderboard (both are their own page). */
export default function DivisionTabs() {
  return <nav className="division-tabs chat-rooms" aria-label="Division">
    <NavLink to="/" end>First division</NavLink>
    <NavLink to="/second-division" end>Second division</NavLink>
  </nav>;
}
