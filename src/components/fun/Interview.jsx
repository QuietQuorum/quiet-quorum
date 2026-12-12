import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, SkipBack, SkipForward } from 'lucide-react';
import { AIS } from '../../services/aiCatalog';
import { look, person } from '../../services/portrait';

// A post-match interview, drawn live: the character in front of a sponsor wall with microphones,
// the reporter's question and the answer appearing as captions. No video file.
const W = 1280, H = 720;
const name = key => AIS[key]?.name || key;
const SPEED = 44;                                             // letters a second
const askFor = q => 1.1 + q.length / 60;                       // how long a question stands alone
const lengthOf = x => askFor(x.q) + x.a.length / SPEED + 2.2;  // the whole exchange

const rr = (ctx, x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); };

/** The wall behind the guest, drawn once per colour and mood. */
const walls = new Map();
function wallFor(good, tint) {
  const id = good + '|' + tint;
  if (!walls.has(id)) walls.set(id, wall(good, tint));
  return walls.get(id);
}
function wall(good, tint) {
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d'), [r, g, b] = tint;
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#20242c'); bg.addColorStop(1, '#12151a');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  const names = ['Quiet Quorum', 'The Paddock', 'Closing Line', 'No Real Money'];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 6; x++) {
    const px = x * 232 + (y % 2 ? -116 : 0), py = y * 96 - 8, n = (x + y * 3) % names.length;
    ctx.fillStyle = n === 1 ? `rgba(${r},${g},${b},.13)` : 'rgba(255,255,255,.045)';
    rr(ctx, px + 8, py + 8, 216, 80, 6); ctx.fill();
    ctx.fillStyle = n === 1 ? `rgba(${r},${g},${b},.75)` : 'rgba(236,234,228,.38)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = (n % 2 ? 'italic 600 27px' : '600 25px') + ' "Fraunces Variable", Georgia, serif';
    ctx.fillText(names[n], px + 116, py + 49);
  }
  const light = ctx.createRadialGradient(W / 2, 250, 60, W / 2, 330, 760);
  light.addColorStop(0, good ? 'rgba(255,244,220,.2)' : 'rgba(210,225,255,.1)'); light.addColorStop(0.5, 'rgba(0,0,0,.12)'); light.addColorStop(1, 'rgba(0,0,0,.78)');
  ctx.fillStyle = light; ctx.fillRect(0, 0, W, H);
  return c;
}

function microphones(ctx, t, tint) {
  const [r, g, b] = tint;
  const mics = [[-250, 34, -0.42, '#b8433f', 'QQ'], [-100, 8, -0.16, '#2f6fb0', 'PDK'], [92, 6, 0.14, '#3d424c', '60/10'], [252, 34, 0.42, `rgb(${r * 0.7 | 0},${g * 0.7 | 0},${b * 0.7 | 0})`, 'CLV']];
  for (const [x, y, tilt, flag, label] of mics) {
    ctx.save(); ctx.translate(W / 2 + x, 612 + y + Math.sin(t * 0.8 + x) * 2); ctx.rotate(tilt);
    const stick = ctx.createLinearGradient(-14, 0, 14, 0); stick.addColorStop(0, '#17191d'); stick.addColorStop(0.5, '#3a3e46'); stick.addColorStop(1, '#121417');
    ctx.fillStyle = stick; rr(ctx, -13, 34, 26, 190, 8); ctx.fill();
    ctx.fillStyle = flag; rr(ctx, -34, 30, 68, 50, 7); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '700 19px "Inter Variable", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, 0, 56);
    const foam = ctx.createRadialGradient(-8, -18, 4, 0, -6, 42); foam.addColorStop(0, '#5b606a'); foam.addColorStop(1, '#1b1d22');
    ctx.fillStyle = foam; ctx.beginPath(); ctx.ellipse(0, -8, 27, 40, 0, 0, 7); ctx.fill();
    ctx.restore();
  }
}

// A listening guest is darkened on its own layer, so the wall never shows through it.
const layer = typeof document === 'undefined' ? null : document.createElement('canvas');
function guest(ctx, key, t, st, x, y, scale, listening) {
  if (!listening) { ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale); person(ctx, key, t, st); ctx.restore(); return; }
  layer.width = W; layer.height = H;
  const l = layer.getContext('2d');
  l.save(); l.translate(x, y); l.scale(scale, scale); person(l, key, t, st); l.restore();
  l.globalCompositeOperation = 'source-atop'; l.fillStyle = 'rgba(10,12,15,.5)'; l.fillRect(0, 0, W, H);
  ctx.drawImage(layer, 0, 0, W, H);
}

/** Draws one moment. `said` = which guest is talking now (null while the question stands alone). */
function scene(ctx, back, guests, t, said, mood, good) {
  ctx.setTransform(ctx.canvas.width / W, 0, 0, ctx.canvas.width / W, 0, 0);
  ctx.drawImage(back, 0, 0, W, H);
  guests.forEach((key, i) => {
    const two = guests.length > 1, focus = !said || said.who === key;
    guest(ctx, key, t, { speaking: Boolean(said?.talking && said.who === key), mood: said?.who === key ? mood : undefined }, two ? W / 2 + (i ? 250 : -250) : W / 2, two ? 300 : 290, two ? 2.9 : 3.5, !focus);
  });
  // Camera flashes: more of them after a win.
  const every = good ? 1.7 : 4.3, k = t % every, n = Math.floor(t / every);
  if (k < 0.16 && t > 0.4) { const fx = (n * 397) % W, f = ctx.createRadialGradient(fx, 40, 10, fx, 40, 620); f.addColorStop(0, `rgba(255,255,255,${0.34 * (1 - k / 0.16)})`); f.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = f; ctx.fillRect(0, 0, W, H); }
  microphones(ctx, t, look(guests[0]).tint);
  const low = ctx.createLinearGradient(0, 430, 0, H); low.addColorStop(0, 'rgba(8,9,11,0)'); low.addColorStop(1, 'rgba(8,9,11,.92)');
  ctx.fillStyle = low; ctx.fillRect(0, 430, W, H - 430);
}

export default function Interview({ story }) {
  const { qa, guests, good } = story, canvas = useRef(null), clock = useRef({ at: 0, total: 0 });
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [i, setI] = useState(0), [playing, setPlaying] = useState(false), [letters, setLetters] = useState(0), [asked, setAsked] = useState(false), [started, setStarted] = useState(false);
  const x = qa[i], done = started && !playing && i === qa.length - 1 && letters >= x.a.length;

  useEffect(() => {
    const c = canvas.current, ctx = c.getContext('2d');
    c.width = Math.min(W, Math.round(c.clientWidth * Math.min(2, window.devicePixelRatio || 1))) || 960; c.height = Math.round(c.width * 9 / 16);
    const back = wallFor(good, look(guests[0]).tint);
    let frame = 0, timer = 0, last = performance.now();
    // Next picture: an animation frame, or a timer when the browser holds frames back.
    const next = () => { cancelAnimationFrame(frame); clearTimeout(timer); frame = requestAnimationFrame(step); timer = setTimeout(step, 150); };
    const step = () => {
      cancelAnimationFrame(frame); clearTimeout(timer);
      const now = performance.now(), s = clock.current, dt = Math.min(1, (now - last) / 1000); last = now; s.total += dt;
      if (playing) s.at += dt;
      const ask = askFor(x.q), n = !started ? 0 : still ? x.a.length : Math.max(0, Math.min(x.a.length, Math.floor((s.at - ask) * SPEED)));
      setAsked(started); setLetters(n);
      const answering = started && (still || s.at >= ask);
      scene(ctx, back, guests, still ? 0.9 : s.total, answering ? { who: x.who, talking: playing && n < x.a.length } : started ? { who: x.who } : null, answering ? x.mood : undefined, good);
      if (playing && s.at >= lengthOf(x)) { if (i < qa.length - 1) { s.at = 0; setI(i + 1); } else setPlaying(false); return; }
      if (!still && !document.hidden) next();
    };
    const wake = () => { if (!document.hidden) { last = performance.now(); next(); } };
    document.addEventListener('visibilitychange', wake);
    next();
    return () => { cancelAnimationFrame(frame); clearTimeout(timer); document.removeEventListener('visibilitychange', wake); };
  }, [playing, started, i, x, qa.length, guests, good, still]);

  const go = to => { clock.current.at = 0; setStarted(true); setI(to); if (still) setPlaying(false); };
  const play = () => { if (done) { clock.current.at = 0; setI(0); } setStarted(true); if (!still) setPlaying(p => done ? true : !p); };
  return <section className="iv" aria-label={'Interview with ' + guests.map(name).join(' and ')}>
    <div className="iv-screen">
      <canvas ref={canvas} aria-hidden="true" />
      {!started && <button type="button" className="iv-start" onClick={play}><Play size={22} aria-hidden="true" />Play the interview</button>}
      {started && <div className="iv-caption">
        <p className="iv-q"><span>Press</span>{asked && x.q}</p>
        <p className="iv-a"><b>{name(x.who)}</b>{x.a.slice(0, letters)}<i aria-hidden="true">{x.a.slice(letters)}</i></p>
      </div>}
      {!started && <div className="iv-third"><b>{guests.map(name).join(' and ')}</b><span>{guests.length > 1 ? 'After the clash' : AIS[guests[0]]?.method}</span></div>}
    </div>
    <div className="iv-controls">
      {!still && <button type="button" onClick={play} aria-label={done ? 'Play again' : playing ? 'Pause' : 'Play'}>{done ? <RotateCcw size={18} /> : playing ? <Pause size={18} /> : <Play size={18} />}</button>}
      <button type="button" disabled={i === 0} onClick={() => go(i - 1)} aria-label="Previous question"><SkipBack size={18} /></button>
      <button type="button" disabled={i === qa.length - 1} onClick={() => go(i + 1)} aria-label="Next question"><SkipForward size={18} /></button>
      <span>Question {i + 1} of {qa.length}</span>
    </div>
  </section>;
}
