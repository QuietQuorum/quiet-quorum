import { useState } from 'react';
import { FileText, LogOut, Menu, X } from 'lucide-react';
import { motion } from 'framer-motion';
import { SOFT_SPRING, SPRING } from '../services/motion';
import { useBetContext } from '../context/BetContext';
import { NavLink } from 'react-router-dom';
import Overlay from './Overlay';
import { logout, STATIC } from '../services/api';

const pages = [['/', 'Leaderboard'], ['/second-division', 'Division 2'], ['/bets', 'Markets'], ['/standings', 'Standings'], ['/ai-tickets', 'AI tickets'], ['/my-bets', 'My bets'], ['/analytics', 'Analytics'], ['/council', 'Council'], ['/fun', 'Off the record']];

export default function TopNav() {
  const { bets, toggleSlip, user } = useBetContext();
  const [open, setOpen] = useState(false);
  const links = pages.map(([to, label]) => <NavLink key={to} to={to} end onClick={() => setOpen(false)}>{label}</NavLink>);
  return <header className="app-bar">
    <button className="mobile-menu" aria-label="Open navigation" onClick={() => setOpen(true)}><Menu size={20}/></button>
    <nav aria-label="Main navigation" className="wide-nav">{links}</nav>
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
