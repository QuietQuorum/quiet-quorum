import React, { useCallback, useEffect, useState } from 'react';
import { Fingerprint } from 'lucide-react';
import { fetchBox, openStatic } from '../services/api';
import { decrypt, deriveKey, enrollPasskey, forgetPasskey, hasPasskey, passkeySkipped, passkeySupported, recallKey, rememberKey, skipPasskey, unlockWithPasskey } from '../services/vault';

/** The council page is public online: it opens without the password. */
const onCouncil = () => /^#\/council(?:[/?]|$)/.test(window.location.hash);

/**
 * Password screen for the GitHub Pages version: the data is decrypted in this browser only.
 * publicPage(leave): what shows on the council's address while locked; leave() goes back to this screen.
 */
export default function Gate({ children, publicPage }) {
  const [council, setCouncil] = useState(onCouncil);
  useEffect(() => {
    const follow = () => setCouncil(onCouncil());
    window.addEventListener('hashchange', follow);
    window.addEventListener('popstate', follow);
    return () => { window.removeEventListener('hashchange', follow); window.removeEventListener('popstate', follow); };
  }, []);
  const leave = useCallback(() => setCouncil(false), []);
  const [box, setBox] = useState(null);
  const [status, setStatus] = useState('loading'); // loading | locked | working | offer | open | missing
  const [error, setError] = useState('');
  const [password, setPassword] = useState('');
  const [canPasskey, setCanPasskey] = useState(false);
  const [saved, setSaved] = useState(false);       // a fingerprint unlock is saved on this device
  const [opened, setOpened] = useState(null);      // { payload, key } while the fingerprint offer is shown

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const b = await fetchBox();
        if (!active) return;
        setBox(b);
        setSaved(hasPasskey(b.salt));
        passkeySupported().then(ok => active && setCanPasskey(ok));
        const key = await recallKey(b.salt);
        if (key) {
          try { openStatic(await decrypt(key, b), key); if (active) setStatus('open'); return; } catch { /* key no longer valid */ }
        }
        if (active) setStatus('locked');
      } catch (e) {
        if (active) { setError(e.message); setStatus('missing'); }
      }
    })();
    return () => { active = false; };
  }, []);

  async function open(key, payload) {
    await rememberKey(key, box.salt);
    openStatic(payload, key);
    setStatus('open');
  }

  async function unlock(e) {
    e.preventDefault();
    setStatus('working'); setError('');
    let key, payload;
    try {
      key = await deriveKey(password, box);
      payload = await decrypt(key, box);
    } catch {
      setError('Wrong password.');
      setStatus('locked');
      return;
    }
    setPassword('');
    if (canPasskey && !hasPasskey(box.salt) && !passkeySkipped()) { setOpened({ key, payload }); setStatus('offer'); }
    else await open(key, payload);
  }

  async function fingerprint() {
    setStatus('working'); setError('');
    try {
      const key = await unlockWithPasskey(box.salt);
      await open(key, await decrypt(key, box));
    } catch (e) {
      setError(e?.name === 'NotAllowedError' ? 'Fingerprint cancelled. Try again, or use the password.' : 'Fingerprint unlock did not work. Use the password.');
      setStatus('locked');
    }
  }

  async function setUp() {
    setStatus('working'); setError('');
    try { await enrollPasskey(opened.key, box.salt); }
    catch (e) {
      if (e?.name !== 'NotAllowedError') { skipPasskey(); }
      setError(e?.name === 'NotAllowedError' ? '' : 'This phone’s browser cannot do fingerprint unlock here. The password still works.');
    }
    await open(opened.key, opened.payload);
    setOpened(null);
  }

  async function notNow() { skipPasskey(); await open(opened.key, opened.payload); setOpened(null); }

  function removeFingerprint() { forgetPasskey(); setSaved(false); }

  if (status === 'open') return children;
  if (council && publicPage && !opened) return publicPage(leave);
  if (status === 'offer' || (status === 'working' && opened)) return <main className="gate">
    <h1>Next time, just your fingerprint.</h1>
    <p>Unlock this dashboard on this phone with your fingerprint or face instead of the password. The password is not saved; your phone keeps the secret.</p>
    <button type="button" onClick={setUp} disabled={status === 'working'}><Fingerprint size={18} strokeWidth={1.75} aria-hidden="true" /> {status === 'working' ? 'Waiting for the fingerprint…' : 'Use my fingerprint'}</button>
    <button type="button" className="gate-secondary" onClick={notNow} disabled={status === 'working'}>Not now</button>
  </main>;

  return <main className="gate">
    <h1>Quiet Quorum.</h1>
    <p>Private dashboard. The data is encrypted; {saved ? 'unlock it with your fingerprint or the password.' : 'enter your password to open it on this device.'}</p>
    {status === 'loading' && <p role="status">Loading…</p>}
    {status === 'missing' && <div className="gate-error" role="alert">{error}</div>}
    {(status === 'locked' || status === 'working') && <>
      {error && <div className="gate-error" role="alert">{error}</div>}
      {saved && <button type="button" className="gate-fingerprint" onClick={fingerprint} disabled={status === 'working'}>
        <Fingerprint size={18} strokeWidth={1.75} aria-hidden="true" /> {status === 'working' ? 'Unlocking…' : 'Unlock with fingerprint'}</button>}
      <form onSubmit={unlock}>
        <label>Password<input type="password" autoComplete="current-password" autoFocus={!saved} required value={password} onChange={e => setPassword(e.target.value)} /></label>
        <button type="submit" className={saved ? 'gate-secondary' : undefined} disabled={status === 'working'}>{status === 'working' ? 'Unlocking…' : 'Unlock'}</button>
      </form>
    </>}
    {publicPage && <a className="gate-council" href="#/council">Open the AI council: no password needed</a>}
    <small>Your password never leaves this browser: decryption happens here.{saved && <> <button type="button" className="gate-link" onClick={removeFingerprint}>Remove fingerprint unlock</button></>}</small>
  </main>;
}
