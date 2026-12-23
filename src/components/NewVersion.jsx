import React, { useEffect, useRef, useState } from 'react';
import { useBetContext } from '../context/BetContext';
import { mayReload, newerVersion } from '../services/freshPage';

/** Moves an open tab to the version online: by itself when the owner comes back to it, otherwise with a button. */
export default function NewVersion() {
  const { bets, isSlipOpen } = useBetContext(), [ready, setReady] = useState(false), busy = useRef(false);
  useEffect(() => { busy.current = isSlipOpen || bets.length > 0; }, [isSlipOpen, bets]);
  useEffect(() => {
    let at = Date.now();
    const look = async back => {
      if (document.hidden || Date.now() - at < 60000) return;
      at = Date.now();
      const version = await newerVersion();
      if (!version) return;
      if (back && mayReload(version, busy.current)) window.location.reload(); else setReady(true);
    };
    const timer = setInterval(() => look(false), 5 * 60000), onBack = () => look(true);
    document.addEventListener('visibilitychange', onBack);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onBack); };
  }, []);
  return ready && <div className="new-version" role="status"><span>A new version is online.</span><button type="button" onClick={() => window.location.reload()}>Reload</button></div>;
}
