import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react';
import { AIS } from '../../services/aiCatalog';
import { createSound, isMuted, saveMuted } from '../../services/interviewSound';
import { look, person } from '../../services/portrait';

// A post-match interview, drawn live: the character in front of a sponsor wall with microphones,
// the reporter's question and the answer appearing as captions, with live-made sound. No video file.
const W = 1280, H = 720;
const name = key => AIS[key]?.name || key;
const SPEED = 44;                                             // letters a second
const askFor = q => 1.1 + q.length / 60;                       // how long a question stands alone
const lengthOf = x => askFor(x.q) + x.a.length / SPEED + 2.2;  // the whole exchange

const flashEvery = good => good ? 1.7 : 4.3;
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
  const every = flashEvery(good), k = t % every, n = Math.floor(t / every);
  if (k < 0.16 && t > 0.4) { const fx = (n * 397) % W, f = ctx.createRadialGradient(fx, 40, 10, fx, 40, 620); f.addColorStop(0, `rgba(255,255,255,${0.34 * (1 - k / 0.16)})`); f.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = f; ctx.fillRect(0, 0, W, H); }
  microphones(ctx, t, look(guests[0]).tint);
  const low = ctx.createLinearGradient(0, 430, 0, H); low.addColorStop(0, 'rgba(8,9,11,0)'); low.addColorStop(1, 'rgba(8,9,11,.92)');
  ctx.fillStyle = low; ctx.fillRect(0, 430, W, H - 430);
}

/** The sounds due since the last picture: the reporter, the answer, the cameras. */
function noises(sound, s, x, said, good, still) {
  if (!sound) return;
  const asking = Math.min(x.q.length, Math.floor((s.at - 0.25) * 60));
  // Only the newest few letters: after a pause in drawing the missed ones are skipped, not played at once.
  for (let k = Math.max(s.asked || 0, asking - 4); k < asking; k++) sound.say('press', x.q, k);
  for (let k = Math.max(s.heard || 0, said - 4); k < said; k++) sound.say(x.who, x.a, k);
  s.asked = Math.max(s.asked || 0, asking); s.heard = said;
  const flash = Math.floor(s.total / flashEvery(good));
  if (!still && s.flash !== undefined && flash !== s.flash) sound.shutter();
  s.flash = flash;
}

export default function Interview({ story }) {
  const { qa, guests, good } = story, canvas = useRef(null), clock = useRef({ at: 0, total: 0 });
  const sound = useRef(null), [muted, setMuted] = useState(isMuted);
  // With "reduce motion" the picture stands still and answers appear whole, but it plays all the same.
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const [i, setI] = useState(0), [playing, setPlaying] = useState(false), [letters, setLetters] = useState(0), [started, setStarted] = useState(false);
  const x = qa[i], done = started && !playing && i === qa.length - 1 && letters >= x.a.length;

  useEffect(() => () => { sound.current?.close(); sound.current = null; }, []);
  // The room goes quiet a moment after the end, so the applause can finish.
  useEffect(() => {
    if (playing) { sound.current?.resume(); return; }
    const t = setTimeout(() => sound.current?.pause(), done ? 3800 : 0);
    return () => clearTimeout(t);
  }, [playing, done]);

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
      const ask = askFor(x.q), said = !started ? 0 : Math.max(0, Math.min(x.a.length, Math.floor((s.at - ask) * SPEED)));
      setLetters(still && said ? x.a.length : said);
      const answering = started && s.at >= ask;
      if (playing) noises(sound.current, s, x, said, good, still);
      scene(ctx, back, guests, still ? 0.9 : s.total, answering ? { who: x.who, talking: playing && said < x.a.length } : started ? { who: x.who } : null, answering ? x.mood : undefined, good);
      if (playing && s.at >= lengthOf(x)) { if (i < qa.length - 1) { Object.assign(s, { at: 0, heard: 0, asked: 0 }); setI(i + 1); } else { setPlaying(false); if (good) sound.current?.applause(); } return; }
      if ((playing || !still) && !document.hidden) next();
    };
    const wake = () => { if (document.hidden) { sound.current?.pause(); return; } if (playing) sound.current?.resume(); last = performance.now(); next(); };
    document.addEventListener('visibilitychange', wake);
    next();
    return () => { cancelAnimationFrame(frame); clearTimeout(timer); document.removeEventListener('visibilitychange', wake); };
  }, [playing, started, i, x, qa.length, guests, good, still]);

  // Browsers allow sound only after a tap, so it is made on the first one.
  const begin = () => { if (!sound.current) { sound.current = createSound(muted); sound.current?.sting(good); } setStarted(true); };
  const rewind = () => Object.assign(clock.current, { at: 0, heard: 0, asked: 0 });
  const go = to => { begin(); rewind(); setI(to); setPlaying(true); };
  const play = () => { begin(); if (done) { rewind(); setI(0); } setPlaying(p => done ? true : !p); };
  const mute = () => { const on = !muted; setMuted(on); saveMuted(on); sound.current?.mute(on); };
  return <section className="iv" aria-label={'Interview with ' + guests.map(name).join(' and ')}>
    <div className="iv-screen">
      <canvas ref={canvas} aria-hidden="true" />
      {started && <button type="button" className="iv-tap" onClick={play} tabIndex={-1} aria-hidden="true" />}
      {!started && <button type="button" className="iv-start" onClick={play}><Play size={22} aria-hidden="true" />Play the interview</button>}
      {started && <div className="iv-caption">
        <p className="iv-q"><span>Press</span>{x.q}</p>
        <p className="iv-a"><b>{name(x.who)}</b>{x.a.slice(0, letters)}<i aria-hidden="true">{x.a.slice(letters)}</i></p>
      </div>}
      {!started && <div className="iv-third"><b>{guests.map(name).join(' and ')}</b><span>{guests.length > 1 ? ({ pact: 'A new partnership', joint: 'After the win', split: 'After the break-up', walkout: 'After the walk-out' }[story.kind] || 'After the clash') : AIS[guests[0]]?.method}</span></div>}
    </div>
    <div className="iv-controls">
      <button type="button" onClick={play} aria-label={done ? 'Play again' : playing ? 'Pause' : 'Play'}>{done ? <RotateCcw size={18} /> : playing ? <Pause size={18} /> : <Play size={18} />}</button>
      <button type="button" disabled={i === 0} onClick={() => go(i - 1)} aria-label="Previous question"><SkipBack size={18} /></button>
      <button type="button" disabled={i === qa.length - 1} onClick={() => go(i + 1)} aria-label="Next question"><SkipForward size={18} /></button>
      <button type="button" onClick={mute} aria-pressed={muted} aria-label={muted ? 'Turn the sound on' : 'Turn the sound off'}>{muted ? <VolumeX size={18} /> : <Volume2 size={18} />}</button>
      <span>Question {i + 1} of {qa.length}</span>
    </div>
  </section>;
}
