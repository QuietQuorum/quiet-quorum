import React, { useState } from 'react';
import { openMyFilm } from '../services/api';

/** The films about the owner's tickets. Each is downloaded and decrypted in the browser on play. */
function Film({ film }) {
  const [url, setUrl] = useState(''), [state, setState] = useState('');
  React.useEffect(() => () => url && URL.revokeObjectURL(url), [url]);
  const play = async () => {
    setState('loading');
    try { setUrl(await openMyFilm(film)); setState(''); } catch (e) { setState(e.message || 'This film could not be opened.'); }
  };
  return <div className="my-film">
    <h3>{film.title}</h3>
    {url ? <video src={url} controls autoPlay playsInline />
      : <button type="button" onClick={play} disabled={state === 'loading'}>{state === 'loading' ? 'Decrypting…' : 'Play the film · ' + Math.round(film.bytes / 1e6) + ' MB'}</button>}
    {state && state !== 'loading' && <p role="alert" className="status-lost">{state}</p>}
  </div>;
}

export default function MyFilms({ films }) {
  if (!films?.length) return null;
  return <section className="council-film my-films">
    <h2>Films about your bets</h2>
    {films.map(f => <Film key={f.id} film={f} />)}
  </section>;
}
