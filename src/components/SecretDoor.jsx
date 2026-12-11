import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

// Hidden doors, with no link anywhere:
// - keyboard: type a secret word anywhere (not inside a text field). Only its SHA-256 is stored here,
//   so the public code does not spell it out.
// - phone: tap a home-page heading 5 times within 3 seconds.
// The council page still asks for the council code; this only opens the door.
const DOORS = [
  { hash: '5566aa4090295093960b917dcf96d63e6f674d812eb3895eb9a3951a3da9d569', length: 8, to: '/council', tap: '.desk > header h1' },
  { hash: '1b2c24a640b226eb92cb09e7dfb0fed3c72315f7fcb140b627d0e33d12b014fa', length: 6, to: '/fun', tap: '#lb-title' },   // the AIs' fun page
];

async function sha256(text) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
}

export default function SecretDoor() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const typed = useRef(''), taps = useRef([]);

  useEffect(() => {
    const onKey = async e => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
      if (e.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
      typed.current = (typed.current + e.key.toLowerCase()).slice(-24);
      for (const door of DOORS) {
        if (typed.current.length >= door.length && await sha256(typed.current.slice(-door.length)) === door.hash) {
          typed.current = '';
          navigate(door.to);
          return;
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate]);

  useEffect(() => {
    if (pathname !== '/') return;
    const onTap = e => {
      const door = DOORS.find(d => e.target.closest?.(d.tap));
      if (!door) return;
      const now = Date.now();
      taps.current = [...taps.current.filter(t => now - t.at < 3000 && t.to === door.to), { at: now, to: door.to }];
      if (taps.current.length >= 5) { taps.current = []; navigate(door.to); }
    };
    document.addEventListener('click', onTap);
    return () => document.removeEventListener('click', onTap);
  }, [pathname, navigate]);

  return null;
}
