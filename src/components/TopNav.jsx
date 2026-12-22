import { useEffect, useRef, useState } from 'react';
import { ChevronDown, FileText, LogOut, Menu, X } from 'lucide-react';
import { motion } from 'framer-motion';
import { SOFT_SPRING, SPRING } from '../services/motion';
import { useBetContext } from '../context/BetContext';
import { NavLink, useLocation } from 'react-router-dom';
import Overlay from './Overlay';
import { logout, STATIC } from '../services/api';

// Five pages in the bar; the rest under More (the phone menu lists them all). The second division is a tab on the leaderboard.
const main = [['/', 'Leaderboard'], ['/bets', 'Markets'], ['/ai-tickets', 'AI tickets'], ['/my-bets', 'My bets'], ['/council', 'Council']];
const more = [['/standings', 'Standings'], ['/analytics', 'Analytics'], ['/fun', 'Off the record']];
const pages = [...main, ...more];

/** The More menu: opens on click, closes on a choice, a click outside or Escape. */
function More() {
  const [open, setOpen] = useState(false), box = useRef(null), { pathname } = useLocation();
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const out = e => { if (!box.current?.contains(e.target)) setOpen(false); }, esc = e => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', out); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', out); document.removeEventListener('keydown', esc); };
  }, [open]);
  const here = more.some(([to]) => pathname === to);
  return <div className="nav-more" ref={box}>
    <button type="button" aria-expanded={open} aria-haspopup="true" className={here ? 'is-here' : ''} onClick={() => setOpen(v => !v)}>More <ChevronDown size={14} aria-hidden="true" /></button>
    {open && <div className="nav-more-menu">{more.map(([to, label]) => <NavLink key={to} to={to} end>{label}</NavLink>)}</div>}
  </div>;
}

export default function TopNav() {
  const { bets, toggleSlip, user } = useBetContext();
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  const link = ([to, label]) => <NavLink key={to} to={to} end onClick={() => setOpen(false)} aria-current={to === '/' && pathname === '/second-division' ? 'page' : undefined}>{label}</NavLink>;
  const links = pages.map(link);
  return <header className="app-bar">
    <button className="mobile-menu" aria-label="Open navigation" onClick={() => setOpen(true)}><Menu size={20}/></button>
    <nav aria-label="Main navigation" className="wide-nav">{main.map(link)}<More /></nav>
    <button className="slip-trigger" onClick={toggleSlip}><FileText size={16}/> Bet slip · <motion.span key={bets.length} className="slip-count" initial={{ scale: bets.length ? 1.6 : 1 }} animate={{ scale: 1 }} transition={SOFT_SPRING}>{bets.length}</motion.span></button>
    <button className="sign-out" onClick={logout} title={STATIC ? 'Lock this page' : user ? 'Signed in as ' + user : 'Sign out'}><LogOut size={16}/><span>{STATIC ? 'Lock' : 'Sign out'}</span></button>
    {open && <Overlay label="Navigation" onClose={() => setOpen(false)}>
      <div className="menu-scrim" onClick={() => setOpen(false)}/>
      <motion.nav className="menu-sheet" data-grow initial={{ opacity: 0, scaleY: 0.9 }} animate={{ opacity: 1, scaleY: 1 }} transition={SPRING}
        drag="y" dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0.5, bottom: 0.15 }}
        onDragEnd={(_, info) => { if (info.offset.y < -70 || info.velocity.y < -500) setOpen(false); }}><button aria-label="Close navigation" onClick={() => setOpen(false)}><X/></button>{links}</motion.nav>
    </Overlay>}
  </header>;
}
