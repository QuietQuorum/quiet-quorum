import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

// A hidden way into the council page, with no link anywhere:
// - keyboard: type the secret word anywhere (not inside a text field). Only its
//   SHA-256 is stored here, so the public code does not spell it out.
// - phone: tap the big home-page title 5 times within 3 seconds.
// The council page still asks for the council code; this only opens the door.
const WORD_HASH = '5566aa4090295093960b917dcf96d63e6f674d812eb3895eb9a3951a3da9d569';
const LENGTHS = [8];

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
      for (const n of LENGTHS) {
        if (typed.current.length >= n && await sha256(typed.current.slice(-n)) === WORD_HASH) {
          typed.current = '';
          navigate('/council');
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
      if (!e.target.closest?.('.desk > header h1')) return;
      const now = Date.now();
      taps.current = [...taps.current.filter(t => now - t < 3000), now];
      if (taps.current.length >= 5) { taps.current = []; navigate('/council'); }
    };
    document.addEventListener('click', onTap);
    return () => document.removeEventListener('click', onTap);
  }, [pathname, navigate]);

  return null;
}
