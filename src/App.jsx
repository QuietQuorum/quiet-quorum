import React, { useLayoutEffect } from 'react';
import { MotionConfig } from 'framer-motion';
import { BrowserRouter, HashRouter, Navigate, Routes, Route, useLocation, useNavigationType } from 'react-router-dom';
import { STATIC } from './services/api';
import { markSeen, wasSeen } from './services/motion';

const Router = STATIC ? HashRouter : BrowserRouter;
/** The page was called Auto-Pilot once: old links and bookmarks still land on AI tickets. */
function OldAddress() { const { search } = useLocation(); return <Navigate to={'/ai-tickets' + search} replace />; }

import TopNav from './components/TopNav';
import Home from './pages/Home';
import AllBets from './pages/AllBets';
import MyBets from './pages/MyBets';
import Analytics from './pages/Analytics';
import Standings from './pages/Standings';
import Fun from './pages/Fun';
import Chair from './pages/Chair';
import SecondDivision from './pages/SecondDivision';
import Council from './pages/Council';
import SecretDoor from './components/SecretDoor';
import MatchDetail from './pages/MatchDetail';
import TicketDetail from './pages/TicketDetail';
import { BetProvider } from './context/BetContext';
import BetSlip from './components/BetSlip';
import NewVersion from './components/NewVersion';

/** Open every new page at the top (going back keeps the browser's own position). */
function ScrollToTop() {
  const { pathname } = useLocation();
  const type = useNavigationType();
  useLayoutEffect(() => {
    document.documentElement.toggleAttribute('data-repeat', wasSeen(pathname));
    return () => markSeen(pathname);
  }, [pathname]);
  useLayoutEffect(() => {
    if (type === 'POP') return;
    const top = () => { window.scrollTo(0, 0); document.querySelector('main')?.scrollTo(0, 0); };
    top();
    // Again once the new page has drawn, so the browser cannot keep the old position.
    const timer = setTimeout(top, 30);
    return () => clearTimeout(timer);
  }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps -- only a new page goes to the top, not a new tab or story on the same page
  return null;
}

const App = () => {
  return (
    <MotionConfig reducedMotion="user"><BetProvider>
      <Router>
        <ScrollToTop />
        <SecretDoor />
        <div className="min-h-screen bg-bg-dark text-white font-sans flex flex-col overflow-hidden relative">
          <main className="flex-1 relative h-screen overflow-y-auto pb-32">
            <TopNav />
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/bets" element={<AllBets />} />
              <Route path="/my-bets" element={<MyBets />} />
              <Route path="/ai-tickets" element={<MyBets autoOnly />} />
              <Route path="/auto-pilot" element={<OldAddress />} />
              <Route path="/standings" element={<Standings />} />
              <Route path="/fun" element={<Fun />} />
              <Route path="/news" element={<Navigate to="/fun?tab=paddock" replace />} />
              <Route path="/analytics" element={<Analytics />} />
              <Route path="/match/:id" element={<MatchDetail />} />
              <Route path="/ticket/:id" element={<TicketDetail />} />
              <Route path="/chair" element={<Chair />} />
              <Route path="/second-division" element={<SecondDivision />} />
              <Route path="/council" element={<Council />} />
            </Routes>
          </main>
          
          <BetSlip />
          <NewVersion />
        </div>
      </Router>
    </BetProvider></MotionConfig>
  );
}

export default App;

