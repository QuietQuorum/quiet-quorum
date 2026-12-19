import React, { useEffect } from 'react';
import { HashRouter, NavLink, Route, Routes } from 'react-router-dom';
import Council from '../pages/Council';

/** Any other page needs the password: hand back to the lock screen (it opens that page once unlocked). */
function Leave({ onLeave }) {
  useEffect(() => { onLeave(); }, [onLeave]);
  return null;
}

/**
 * Online, the council opens without the dashboard password (the owner made it public).
 * Shown by the Gate while the dashboard is locked; every other page still asks for the password.
 */
export default function PublicCouncil({ onLeave }) {
  return <HashRouter>
    <div className="min-h-screen bg-bg-dark text-white font-sans flex flex-col overflow-hidden relative">
      <main className="flex-1 relative h-screen overflow-y-auto pb-32">
        <header className="app-bar">
          <nav aria-label="Main navigation" className="public-nav">
            <NavLink to="/" end>Dashboard</NavLink>
            <NavLink to="/council">Council</NavLink>
          </nav>
        </header>
        <Routes>
          <Route path="/council" element={<Council />} />
          <Route path="*" element={<Leave onLeave={onLeave} />} />
        </Routes>
      </main>
    </div>
  </HashRouter>;
}
