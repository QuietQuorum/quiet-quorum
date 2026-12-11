import React, { useEffect, useRef, useState } from 'react';
import stageUrl from '../../../film/stage.js?url';
import { mix } from '../../../film/mix.js';

// Plays a council film live in the page: the same film engine the videos are made with (film/stage.js),
// drawn frame by frame in a sandboxed frame, with the soundtrack synthesised here (film/mix.js).
// No video file, so the awards night works the moment the awards exist.
const FRAME = '<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:#000;overflow:hidden}canvas{display:block;width:100%;height:auto}</style></head><body><canvas id="c"></canvas></body></html>';
const clockText = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

export default function CeremonyPlayer({ film, onClose }) {
  const holder = useRef(null), live = useRef(null);
  const [status, setStatus] = useState('loading'), [time, setTime] = useState(0), [length, setLength] = useState(0), [playing, setPlaying] = useState(false);

  useEffect(() => {
    let gone = false;
    setStatus('loading'); setPlaying(false); setTime(0);
    const frame = document.createElement('iframe');
    frame.title = 'Awards night';
    frame.className = 'ceremony-frame';
    frame.srcdoc = FRAME;
    holder.current.appendChild(frame);
    const p = { frame, raf: 0, audio: null, source: null, buffer: null, offset: 0, startedAt: 0, playing: false, tick: 0, timer: 0 };
    live.current = p;
    frame.onload = () => {
      const w = frame.contentWindow, doc = frame.contentDocument, canvas = doc.getElementById('c');
      const width = Math.min(1280, Math.round((holder.current?.clientWidth || 960) * (window.devicePixelRatio || 1)));
      canvas.width = width; canvas.height = Math.round(width * 9 / 16);
      w.FILM = film;
      const script = doc.createElement('script');
      script.src = new URL(stageUrl, window.location.href).href;
      script.onerror = () => !gone && setStatus('The film engine could not load.');
      script.onload = async () => {
        for (let i = 0; i < 100 && !w.ready; i++) await new Promise(r => setTimeout(r, 50));
        if (gone) return;
        p.w = w; p.duration = w.DURATION;
        setLength(w.DURATION);
        w.draw(0.7);
        // The soundtrack: synthesised once, at a lower rate to spare phones.
        try {
          const { L, R, SR, N, g } = mix({ duration: w.DURATION, beats: w.TIMELINE }, { sr: 22050 });
          const audio = new (window.AudioContext || window.webkitAudioContext)();
          const buffer = audio.createBuffer(2, N, SR), l = buffer.getChannelData(0), r = buffer.getChannelData(1);
          for (let i = 0; i < N; i++) { l[i] = Math.tanh(L[i] * g) * 0.976; r[i] = Math.tanh(R[i] * g) * 0.976; }
          p.audio = audio; p.buffer = buffer;
        } catch { p.audio = null; }   // no sound: the picture still plays
        setStatus('ready');
      };
      doc.body.appendChild(script);
    };
    return () => { gone = true; p.tick++; cancelAnimationFrame(p.raf); clearTimeout(p.timer); try { p.source?.stop(); } catch { /* already stopped */ } p.audio?.close?.(); frame.remove(); };
  }, [film]);

  // The picture runs on the page clock; the sound starts at the same point and follows it (a browser may hold audio back).
  const now = p => p.playing ? performance.now() / 1000 - p.startedAt : p.offset;
  function loop() {
    const p = live.current; if (!p?.w) return;
    const t = now(p);
    if (t >= p.duration) { pause(p.duration); return; }
    p.w.draw(Math.max(0, t));
    setTime(t);
    next(p);
  }
  // Next frame: an animation frame, or a timer if the browser holds frames back.
  function next(p) {
    const id = ++p.tick;
    p.raf = requestAnimationFrame(() => id === p.tick && loop());
    clearTimeout(p.timer); p.timer = setTimeout(() => { if (id === p.tick) { cancelAnimationFrame(p.raf); loop(); } }, 120);
  }
  function play(from = live.current.offset) {
    const p = live.current; if (!p?.w) return;
    if (from >= p.duration - 0.1) from = 0;
    if (p.audio) {
      p.audio.resume();
      try { p.source?.stop(); } catch { /* fine */ }
      const src = p.audio.createBufferSource(); src.buffer = p.buffer; src.connect(p.audio.destination); src.start(0, from);
      p.source = src;
    }
    p.startedAt = performance.now() / 1000 - from;
    p.playing = true; setPlaying(true);
    cancelAnimationFrame(p.raf); next(p);
  }
  function pause(at) {
    const p = live.current; if (!p) return;
    p.offset = at ?? now(p); p.playing = false; setPlaying(false);
    try { p.source?.stop(); } catch { /* fine */ }
    p.tick++; cancelAnimationFrame(p.raf); clearTimeout(p.timer);
    if (p.w) p.w.draw(Math.min(p.offset, p.duration - 0.01));
    setTime(p.offset);
  }
  function seek(e) {
    const p = live.current; if (!p?.w) return;
    const box = e.currentTarget.getBoundingClientRect(), to = Math.max(0, Math.min(1, (e.clientX - box.left) / box.width)) * p.duration;
    if (p.playing) play(to); else { p.offset = to; p.w.draw(to); setTime(to); }
  }

  return <div className="ceremony">
    <div className="ceremony-screen" ref={holder}>{status === 'loading' && <p className="ceremony-wait">Getting the room ready…</p>}</div>
    {status !== 'loading' && status !== 'ready' && <p role="alert" className="status-lost">{status}</p>}
    <div className="ceremony-controls">
      <button type="button" disabled={status !== 'ready'} onClick={() => playing ? pause() : play()}>{playing ? 'Pause' : time > 0 ? 'Play' : 'Start the ceremony'}</button>
      <div className="ceremony-bar" role="slider" aria-label="Position" aria-valuemin={0} aria-valuemax={Math.round(length)} aria-valuenow={Math.round(time)} tabIndex={0} onClick={seek}>
        <i style={{ width: (length ? time / length * 100 : 0) + '%' }} /></div>
      <small>{clockText(time)} / {clockText(length)}</small>
      <button type="button" className="quiet" onClick={() => live.current?.frame.requestFullscreen?.()}>Full screen</button>
      {onClose && <button type="button" className="quiet" onClick={onClose}>Close</button>}
    </div>
  </div>;
}
