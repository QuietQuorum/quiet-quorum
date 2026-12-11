// The AI Council: a short film of one week's meeting, built from window.FILM (film/script.js).
// Deterministic: draw(t) renders the frame at t seconds. Everything is drawn in code.
// The scene is laid out at 1920x1080; the canvas may be smaller (K scales everything).
const W = 1920, H = 1080;
const cv = document.getElementById('c'), main = cv.getContext('2d');
let ctx = main; // swapped for the soft-focus layer while drawing out-of-focus members
const K = cv.width / W;
const FILM = window.FILM;
const SERIF = 'Georgia, Gelasio, "Times New Roman", serif', SANS = '"Segoe UI", Inter, Arial, sans-serif';

/* ---------------------------------------------------------------- helpers --- */
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;
const ease = k => { k = clamp(k); return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; };
const out = k => 1 - Math.pow(1 - clamp(k), 3);
const back = k => { k = clamp(k); const c = 1.7; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); };
const win = (t, a, b) => clamp((t - a) / (b - a));
const hash = s => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 9973; return h; };
const rr = (x, y, w, h, r) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); };

/* -------------------------------------------------------------- the cast --- */
// tint = a faint family colour used only for rim light and the desk strip.
const CAST = {
  chair:        { name: 'The Chair', role: 'Runs the meeting', tint: [235, 230, 220], head: 'tall' },
  price:        { name: 'Value hunter', role: 'Price hunter · line shopping', tint: [120, 200, 220], head: 'round', w: 0.99 },
  sharpSingles: { name: 'Sharp singles', role: 'Price hunter · beats the sharp price', tint: [120, 200, 220], head: 'diamond', w: 0.81 },
  skeptic:      { name: 'The Skeptic', role: 'Price hunter · trusts nothing', tint: [120, 200, 220], head: 'oval', w: 0.73 },
  unhinged:     { name: 'The Skeptic Unhinged', role: 'Price hunter · parlays only', tint: [120, 200, 220], head: 'round', w: 0.40 },
  favorites:    { name: 'Favorites', role: 'Favourites · accumulators', tint: [190, 160, 230], head: 'square', muted: 'Lost 56% of its stakes' },
  favSingles:   { name: 'Favorites singles', role: 'Favourites · backs the market', tint: [190, 160, 230], head: 'square', w: 0.91 },
  elo:          { name: 'Elo ratings', role: 'Model · chess ratings', tint: [140, 170, 240], head: 'rook', muted: 'Lost 38% of its stakes' },
  poisson:      { name: 'Poisson model', role: 'Model · counts the goals', tint: [140, 170, 240], head: 'square', w: 0.43 },
  slips:        { name: '60 / 10 slips', role: '60/10 family · the original', tint: [235, 185, 110], head: 'round', muted: 'Lost 89% of its stakes' },
  slipsScaled:  { name: '60 / 10 scaled', role: '60/10 family', tint: [235, 185, 110], head: 'round', muted: 'Lost 43% of its stakes' },
  reborn:       { name: '60/10 REBORN', role: '60/10 family · form and tables', tint: [235, 185, 110], head: 'oval', w: 0.58 },
  rebornScaled: { name: 'REBORN scaled', role: '60/10 family · stakes follow the wallet', tint: [235, 185, 110], head: 'oval', w: 0.58 },
  rebornPlus:   { name: 'REBORN+', role: '60/10 family · plus Bet Builders', tint: [235, 185, 110], head: 'oval', w: 0.46 },
  tester:       { name: 'TESTER01', role: 'Tipster · bets the weekly tips', tint: [240, 150, 120], head: 'round', w: 1.00 },
};
// This week's names, vote weights and mutes.
for (const k of Object.keys(CAST)) if (k !== 'chair') { delete CAST[k].w; delete CAST[k].muted; }
for (const [k, v] of Object.entries(FILM.cast)) if (CAST[k]) Object.assign(CAST[k], v);
// Seats: two curved rows facing the camera, the Chair raised in the middle.
const BACK = ['elo', 'poisson', 'slips', 'reborn', 'rebornScaled', 'rebornPlus', 'slipsScaled'];
const FRONT = ['favorites', 'price', 'sharpSingles', 'tester', 'skeptic', 'unhinged', 'favSingles'];
const SEAT = { chair: { x: 960, y: 300, s: 1.18, row: 0 } };
BACK.forEach((k, i) => { const u = (i - 3) / 3; SEAT[k] = { x: 960 + u * 690, y: 520 + u * u * 70, s: 0.92, row: 1 }; });
FRONT.forEach((k, i) => { const u = (i - 3) / 3; SEAT[k] = { x: 960 + u * 790, y: 790 + u * u * 80, s: 1.12, row: 2 }; });

/* ---------------------------------------------------------- the script --- */
// Beats from film/script.js, in order. A line's duration follows its length.
const S = FILM.beats.map(b => ({ ...b }));
let T = 0;
for (const b of S) {
  if (b.type === 'line') b.dur ??= clamp(0.9 + b.text.length / 36, 2.2, 5.4);
  b.start = T; T += b.dur;
}
const DURATION = Number(T.toFixed(2));
window.DURATION = DURATION;
// For the soundtrack: when things happen.
window.TIMELINE = S.map(b => ({ type: b.type, who: b.who, start: b.start, dur: b.dur, verdict: b.verdict, chars: b.text?.length }));
const TICKET = FILM.ticket?.legs || [];
const CHEER = new Set(FILM.credit || []), BLAME = new Set(FILM.blame || []);

// A ticket card leaves when a later board takes the screen (the weekly film: only the summary and outro).
const CARD_END = ['summary', 'outro', 'chart', 'clear', 'shot'];
const cardEnd = (t, tb) => S.find(b => b.start > tb.start && b.start <= t && CARD_END.includes(b.type)) || null;
function cardOn(t) { const c = (FILM.ticket && last(t, 'ticket')) || (FILM.bomb && last(t, 'bticket')); return Boolean(c && !cardEnd(t, c)); }
const beatAt = t => { let i = 0; while (i < S.length - 1 && S[i + 1].start <= t) i++; return i; };
const last = (t, type, pred = () => true) => { let f = null; for (const b of S) if (b.start <= t && b.type === type && pred(b)) f = b; return f; };

/* -------------------------------------------------------------- camera --- */
const WIDE = { x: 960, y: 560, z: 1 };
function target(b) {
  if (!b) return WIDE;
  if (b.type === 'line' || b.type === 'mute') {
    const s = SEAT[b.who], z = b.type === 'mute' ? 1.45 : 1.95;
    return { x: s.x, y: s.y - 40 * s.s + (b.type === 'mute' ? 40 : 135) / z, z };
  }
  if (b.type === 'title') return { x: 960, y: 520, z: 1.08 };
  if (b.type === 'outro' || b.type === 'summary' || b.type === 'chart' || b.type === 'shot') return { x: 960, y: 540, z: 1.04 };
  return WIDE;
}
function camera(t) {
  const i = beatAt(t), b = S[i];
  const from = target(S[i - 1]), to = target(b);
  const k = ease((t - b.start) / 0.85);
  const c = { x: lerp(from.x, to.x, k), y: lerp(from.y, to.y, k), z: lerp(from.z, to.z, k) };
  // A slow drift so nothing is ever perfectly still.
  c.x += Math.sin(t * 0.21) * 8; c.y += Math.sin(t * 0.17 + 1) * 5; c.z *= 1 + 0.008 * Math.sin(t * 0.3);
  return c;
}

/* ---------------------------------------------------------- background --- */
const noise = (() => { const n = document.createElement('canvas'); n.width = 256; n.height = 256; const g = n.getContext('2d'), d = g.createImageData(256, 256);
  let s = 3; for (let i = 0; i < d.data.length; i += 4) { s = (s * 1103515245 + 12345) >>> 0; const v = s >>> 24; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 255; } g.putImageData(d, 0, 0); return n; })();
const rand = (() => { let a = 1234567; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; })();
const DUST = Array.from({ length: 70 }, () => ({ x: rand() * W, y: rand() * H, r: 0.6 + rand() * 1.6, v: 4 + rand() * 12, p: rand() * 6 }));
const GLYPHS = '0123456789ABCDEF';

function chamber(t) {
  const g = ctx.createRadialGradient(960, 260, 50, 960, 560, 1250);
  g.addColorStop(0, '#26262a'); g.addColorStop(0.45, '#121214'); g.addColorStop(1, '#050506');
  ctx.fillStyle = g; ctx.fillRect(-W, -H, 3 * W, 3 * H);
  // Back wall: tall panels with faint cipher text drifting down.
  ctx.save(); ctx.font = '13px Consolas, monospace'; ctx.textAlign = 'center';
  for (let c = 0; c < 26; c++) {
    const x = 100 + c * 70, sp = 18 + (hash('c' + c) % 20);
    for (let r = 0; r < 12; r++) {
      const y = ((r * 52 + t * sp + hash('o' + c) * 3) % 620) - 20;
      const a = 0.05 * (1 - Math.abs(x - 960) / 1100) * (1 - y / 620);
      if (a <= 0) continue;
      ctx.fillStyle = `rgba(200,210,220,${a})`;
      ctx.fillText(GLYPHS[(hash(c + ':' + r) + Math.floor(t * 3 + r)) % 16], x, y);
    }
  }
  ctx.restore();
  // Light from above onto the Chair.
  const cone = ctx.createLinearGradient(960, -100, 960, 700);
  cone.addColorStop(0, 'rgba(255,248,235,0.16)'); cone.addColorStop(1, 'rgba(255,248,235,0)');
  ctx.fillStyle = cone; ctx.beginPath(); ctx.moveTo(860, -120); ctx.lineTo(1060, -120); ctx.lineTo(1420, 760); ctx.lineTo(500, 760); ctx.closePath(); ctx.fill();
  // Floor and the two curved tiers.
  const floor = ctx.createLinearGradient(0, 600, 0, 1100);
  floor.addColorStop(0, 'rgba(0,0,0,0)'); floor.addColorStop(1, 'rgba(0,0,0,0.6)');
  ctx.fillStyle = floor; ctx.fillRect(-W, 600, 3 * W, 2 * H);
  for (const [y, w, a] of [[600, 820, 0.1], [880, 940, 0.13]]) {
    ctx.strokeStyle = `rgba(255,255,255,${a})`; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.ellipse(960, y - 160, w, 190, 0, 0.1 * Math.PI, 0.9 * Math.PI); ctx.stroke();
  }
  // The Chair's dais.
  ctx.fillStyle = 'rgba(255,255,255,0.04)'; rr(860, 360, 200, 26, 6); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 1; rr(860, 360, 200, 26, 6); ctx.stroke();
  // Dust in the light.
  for (const d of DUST) {
    const y = (d.y + t * d.v) % H, x = d.x + Math.sin(t * 0.4 + d.p) * 12;
    const inCone = clamp(1 - Math.abs(x - 960) / (200 + y * 0.6));
    ctx.fillStyle = `rgba(255,250,240,${0.05 + 0.25 * inCone})`;
    ctx.beginPath(); ctx.arc(x, y, d.r, 0, 7); ctx.fill();
  }
}

/* ------------------------------------------------------------ a person --- */
// Head and shoulders at (0,0) = centre of the head, radius 34 before scaling.
function person(key, t, st) {
  const c = CAST[key], [tr, tg, tb] = c.tint, r = 34;
  const rim = (a) => `rgba(${tr},${tg},${tb},${a})`;
  ctx.save();
  if (st.dim) ctx.globalAlpha *= st.dim;
  // Back light.
  const bl = ctx.createRadialGradient(0, 10, 10, 0, 10, st.speaking ? 175 : 140);
  bl.addColorStop(0, rim(st.muted ? 0.05 : st.speaking ? 0.32 : 0.16)); bl.addColorStop(1, rim(0));
  ctx.fillStyle = bl; ctx.beginPath(); ctx.arc(0, 10, st.speaking ? 175 : 140, 0, 7); ctx.fill();
  // Shoulders.
  const sh = ctx.createLinearGradient(0, 30, 0, 150);
  sh.addColorStop(0, st.muted ? '#202021' : `rgb(${46 + tr / 14 | 0},${46 + tg / 14 | 0},${50 + tb / 14 | 0})`); sh.addColorStop(1, '#0e0e10');
  ctx.fillStyle = sh;
  ctx.beginPath(); ctx.moveTo(-78, 150); ctx.bezierCurveTo(-80, 70, -60, 48, -22, 42); ctx.lineTo(22, 42); ctx.bezierCurveTo(60, 48, 80, 70, 78, 150); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = rim(st.muted ? 0.12 : 0.35); ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(-77, 120); ctx.bezierCurveTo(-78, 70, -60, 50, -22, 44); ctx.moveTo(22, 44); ctx.bezierCurveTo(60, 50, 78, 70, 77, 120); ctx.stroke();
  // Collar / scarf / lapels.
  if (key === 'chair') { ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.beginPath(); ctx.moveTo(-20, 44); ctx.lineTo(0, 92); ctx.lineTo(20, 44); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.beginPath(); ctx.moveTo(-9, 52); ctx.lineTo(0, 58); ctx.lineTo(9, 52); ctx.lineTo(9, 64); ctx.lineTo(0, 58); ctx.lineTo(-9, 64); ctx.closePath(); ctx.fill(); }
  if (key === 'favorites' || key === 'favSingles') { for (let i = 0; i < 4; i++) { ctx.fillStyle = i % 2 ? rim(0.5) : 'rgba(30,30,34,1)'; rr(-30 + i * 15, 38, 15, 13, 3); ctx.fill(); } ctx.fillStyle = rim(0.45); rr(14, 48, 12, 34, 3); ctx.fill(); }
  if (key === 'skeptic') { ctx.strokeStyle = 'rgba(255,255,255,0.22)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-60, 100); ctx.quadraticCurveTo(0, 80, 58, 112); ctx.moveTo(60, 100); ctx.quadraticCurveTo(0, 86, -56, 114); ctx.stroke(); }
  if (key === 'poisson') { ctx.fillStyle = rim(0.6); [6, 12, 18, 13, 7, 3].forEach((h, i) => { ctx.fillRect(-30 + i * 6, 104 - h, 4, h); }); }
  const badge = { slipsScaled: '%', rebornScaled: '%', rebornPlus: '+' }[key];
  if (badge) { ctx.fillStyle = rim(0.85); ctx.beginPath(); ctx.arc(-34, 92, 11, 0, 7); ctx.fill(); ctx.fillStyle = '#111'; ctx.font = `700 14px ${SANS}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(badge, -34, 93); }
  // Neck.
  ctx.fillStyle = '#1a1a1e'; rr(-11, 22, 22, 24, 6); ctx.fill();
  // Head (bobbing, nodding, shaking).
  ctx.save();
  let tilt = Math.sin(t * 0.9 + hash(key)) * 0.02, dy = Math.sin(t * 1.3 + hash(key) * 0.3) * 1.5, dx = 0;
  if (st.speaking) { tilt += Math.sin(t * 5.2) * 0.035; dy += Math.sin(t * 7) * 1.5; }
  if (st.nod) dy += Math.sin(st.nod * Math.PI * 4) * 5 * (1 - st.nod);
  if (st.shake) dx += Math.sin(st.shake * Math.PI * 6) * 6 * (1 - st.shake);
  if (st.jump) dy -= Math.abs(Math.sin(st.jump * Math.PI * 3)) * 16 * (1 - st.jump * 0.6);
  if (st.mood === 'sheepish') { tilt += 0.18; dy += 6; }
  ctx.translate(dx, dy); ctx.rotate(tilt);
  const hg = ctx.createRadialGradient(-12, -16, 4, 0, 0, 52);
  hg.addColorStop(0, st.muted ? '#333334' : '#5a5a64'); hg.addColorStop(0.55, st.muted ? '#202021' : '#2f2f36'); hg.addColorStop(1, st.muted ? '#141415' : '#18181c');
  ctx.fillStyle = hg;
  ctx.beginPath();
  if (c.head === 'round') ctx.arc(0, 0, r, 0, 7);
  else if (c.head === 'oval') ctx.ellipse(0, -2, r * 0.9, r * 1.1, 0, 0, 7);
  else if (c.head === 'tall') ctx.roundRect(-r * 0.85, -r * 1.25, r * 1.7, r * 2.3, r * 0.8);
  else if (c.head === 'diamond') { ctx.moveTo(0, -r * 1.2); ctx.quadraticCurveTo(r * 1.05, -r * 0.2, r * 0.7, r * 0.6); ctx.quadraticCurveTo(0, r * 1.25, -r * 0.7, r * 0.6); ctx.quadraticCurveTo(-r * 1.05, -r * 0.2, 0, -r * 1.2); }
  else ctx.roundRect(-r, -r, r * 2, r * 2, r * 0.45);
  ctx.fill();
  ctx.strokeStyle = rim(st.speaking ? 0.9 : st.muted ? 0.15 : 0.45); ctx.lineWidth = st.speaking ? 2.4 : 1.6; ctx.stroke();
  if (key === 'elo') { ctx.fillStyle = '#26262b'; for (let i = -2; i <= 2; i++) if (i % 2 === 0) { rr(i * 12 - 6, -r - 12, 12, 14, 2); ctx.fill(); } }
  // Hair and headgear.
  ctx.strokeStyle = rim(0.7); ctx.fillStyle = rim(0.7); ctx.lineWidth = 2;
  if (key === 'chair') { ctx.strokeStyle = 'rgba(255,240,210,0.75)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(0, -r * 1.55, 30, 7, 0, 0, 7); ctx.stroke(); }
  if (key === 'unhinged') { ctx.beginPath(); for (let i = 0; i <= 8; i++) { const a = Math.PI * (1.05 + i * 0.112); const rr2 = i % 2 ? r + 4 : r + 16 + (i % 3) * 3; ctx.lineTo(Math.cos(a) * rr2, Math.sin(a) * rr2); } ctx.stroke(); }
  if (key === 'sharpSingles') { ctx.beginPath(); ctx.moveTo(-20, -30); ctx.quadraticCurveTo(10, -44, 30, -20); ctx.stroke(); }
  if (/^reborn/.test(key)) { const k = key === 'reborn' ? 1 : 0.8; ctx.fillStyle = rim(0.75);
    for (const [ox, h] of [[-10, 22], [0, 32], [10, 22]]) { ctx.beginPath(); ctx.moveTo(ox * k - 6, -r * 1.05); ctx.quadraticCurveTo(ox * k - 2, -r - h * k, ox * k + 4 + Math.sin(t * 3 + ox) * 2, -r - h * k - 4); ctx.quadraticCurveTo(ox * k + 4, -r - h * k * 0.5, ox * k + 6, -r * 1.05); ctx.fill(); } }
  if (key === 'slips' || key === 'slipsScaled') { ctx.fillStyle = '#2a2a30'; ctx.beginPath(); ctx.arc(0, -8, r + 1, Math.PI, 2 * Math.PI); ctx.fill(); ctx.fillStyle = rim(0.6); rr(-r - 22, -12, 30, 7, 3); ctx.fill(); }
  if (key === 'tester') { ctx.strokeStyle = 'rgba(220,220,225,0.7)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(0, -2, r + 5, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
    ctx.fillStyle = '#2d2d33'; rr(-r - 9, -12, 12, 24, 4); ctx.fill(); rr(r - 3, -12, 12, 24, 4); ctx.fill();
    ctx.strokeStyle = 'rgba(220,220,225,0.6)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-r - 3, 10); ctx.quadraticCurveTo(-r, 30, -10, 26); ctx.stroke();
    ctx.fillStyle = `rgba(255,170,130,${0.5 + 0.5 * Math.sin(t * 4)})`; ctx.beginPath(); ctx.arc(r + 3, -18, 3, 0, 7); ctx.fill(); }
  // Face.
  const blink = (Math.floor(t * 0.6 + hash(key) / 97) % 5 === 0) && ((t * 0.6 + hash(key) / 97) % 1) < 0.12;
  const eyeY = c.head === 'tall' ? -6 : -4, glow = st.speaking ? 1 : st.muted ? 0.35 : 0.75;
  ctx.shadowColor = st.muted ? 'transparent' : rim(0.9); ctx.shadowBlur = st.speaking ? 14 : 6;
  const eye = (x, sx = 1) => { ctx.fillStyle = `rgba(245,245,250,${glow})`; ctx.beginPath(); ctx.ellipse(x, eyeY, 4.2 * sx, blink ? 0.7 : 4.6 * sx, 0, 0, 7); ctx.fill(); };
  if (key === 'price') { ctx.fillStyle = 'rgba(120,200,220,0.25)'; rr(-30, eyeY - 9, 60, 17, 8); ctx.fill(); ctx.strokeStyle = 'rgba(150,225,240,0.75)'; ctx.lineWidth = 1.5; ctx.stroke();
    const sx = -24 + ((t * 40) % 48); ctx.fillStyle = 'rgba(190,245,255,0.8)'; ctx.fillRect(sx, eyeY - 7, 3, 14); }
  else if (key === 'sharpSingles') { ctx.fillStyle = `rgba(245,245,250,${glow})`; for (const x of [-11, 11]) { ctx.beginPath(); ctx.moveTo(x - 7, eyeY); ctx.lineTo(x + 6, eyeY - 3); ctx.lineTo(x + 6, eyeY + 1.5); ctx.closePath(); ctx.fill(); } }
  else if (key === 'unhinged') { eye(-11, 1.35); eye(12, 0.75); }
  else { eye(-11); eye(11); }
  if (key === 'skeptic') { ctx.strokeStyle = 'rgba(230,230,235,0.8)'; ctx.lineWidth = 1.6; for (const x of [-11, 11]) { ctx.beginPath(); ctx.arc(x, eyeY, 9, 0, 7); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(-2, eyeY); ctx.lineTo(2, eyeY); ctx.stroke(); ctx.lineWidth = 2.2; ctx.beginPath(); ctx.moveTo(4, eyeY - 16); ctx.lineTo(18, eyeY - 21); ctx.stroke(); }
  if (key === 'poisson') { ctx.strokeStyle = 'rgba(200,215,250,0.8)'; ctx.lineWidth = 1.6; for (const x of [-11, 11]) { rr(x - 9, eyeY - 7, 18, 14, 2); ctx.stroke(); } }
  if (key === 'favSingles') { ctx.strokeStyle = 'rgba(230,220,250,0.85)'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(11, eyeY, 9, 0, 7); ctx.stroke(); ctx.beginPath(); ctx.moveTo(19, eyeY + 4); ctx.quadraticCurveTo(26, 20, 20, 34); ctx.stroke(); }
  ctx.shadowBlur = 0;
  // Mouth.
  const talk = st.speaking ? Math.max(0, Math.sin(t * 23 + hash(key)) * 0.6 + Math.sin(t * 13.7) * 0.5) : 0;
  ctx.strokeStyle = `rgba(240,240,245,${glow * 0.85})`; ctx.fillStyle = 'rgba(10,10,12,0.9)'; ctx.lineWidth = 2;
  const my = c.head === 'tall' ? 20 : 15;
  if (talk > 0.05) { ctx.beginPath(); ctx.ellipse(0, my, 8, 1.5 + talk * 6, 0, 0, 7); ctx.fill(); ctx.stroke(); }
  else if (st.mood === 'happy' || st.jump || key === 'unhinged') { ctx.beginPath(); ctx.arc(0, my - 6, 10, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke(); }
  else if (st.mood === 'against' || key === 'skeptic') { ctx.beginPath(); ctx.moveTo(-8, my + 1); ctx.lineTo(8, my - 2); ctx.stroke(); }
  else { ctx.beginPath(); ctx.moveTo(-7, my); ctx.lineTo(7, my); ctx.stroke(); }
  // Muted: tape over the mouth.
  if (st.muted) { ctx.save(); ctx.rotate(-0.12); ctx.fillStyle = `rgba(242,107,107,${0.85 * st.muted})`; rr(-24, my - 7, 48, 13, 2); ctx.fill(); ctx.restore(); }
  ctx.restore();
  ctx.restore();
}

/* --------------------------------------------------------------- desks --- */
function desk(key, t, st) {
  const c = CAST[key], [tr, tg, tb] = c.tint;
  ctx.save();
  if (st.dim) ctx.globalAlpha *= st.dim;
  const g = ctx.createLinearGradient(0, 96, 0, 150);
  g.addColorStop(0, '#202024'); g.addColorStop(1, '#0f0f11');
  ctx.fillStyle = g; rr(-92, 100, 184, 50, 9); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 1; rr(-92, 100, 184, 50, 9); ctx.stroke();
  // Vote strip.
  let strip = `rgba(${tr},${tg},${tb},${st.muted ? 0.08 : 0.35})`;
  if (st.vote === 1) strip = `rgba(63,185,80,${0.35 + 0.65 * st.voteK})`;
  if (st.vote === -1) strip = `rgba(242,107,107,${0.35 + 0.65 * st.voteK})`;
  ctx.fillStyle = strip; rr(-92, 100, 184, 4, 2); ctx.fill();
  if (st.vote && st.voteK > 0) { ctx.save(); ctx.shadowColor = st.vote === 1 ? 'rgba(63,185,80,0.9)' : 'rgba(242,107,107,0.9)'; ctx.shadowBlur = 24 * st.voteK; ctx.fillRect(-80, 100, 160, 3); ctx.restore(); }
  ctx.fillStyle = st.muted ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.9)';
  ctx.font = `600 ${c.name.length > 15 ? 13 : 15}px ${SANS}`; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.fillText(c.name, 0, 124);
  ctx.font = `12px ${SANS}`; ctx.fillStyle = st.muted ? 'rgba(242,107,107,0.75)' : 'rgba(255,255,255,0.45)';
  ctx.fillText(st.muted ? 'MUTED' : key === 'chair' ? 'CHAIR' : c.w ? 'vote ' + c.w.toFixed(2) : 'vote —', 0, 141);
  if (st.vote && st.voteK > 0.2) {
    const k = clamp((st.voteK - 0.2) * 3), col = st.vote === 1 ? '63,185,80' : '242,107,107', label = st.vote === 1 ? 'FOR' : 'AGAINST';
    ctx.globalAlpha *= k; ctx.translate(66, -46 - 10 * (1 - k));
    ctx.font = `700 13px ${SANS}`; const w = ctx.measureText(label).width + 26;
    ctx.fillStyle = `rgba(${col},0.18)`; rr(-w / 2, -13, w, 26, 13); ctx.fill(); ctx.strokeStyle = `rgb(${col})`; ctx.lineWidth = 1.5; rr(-w / 2, -13, w, 26, 13); ctx.stroke();
    ctx.fillStyle = `rgb(${col})`; ctx.textBaseline = 'middle'; ctx.fillText(label, 0, 1);
  }
  ctx.restore();
}

/* ---------------------------------------------------------- panels etc --- */
function glass(x, y, w, h, r = 18, a = 0.62) {
  ctx.save(); ctx.fillStyle = `rgba(16,16,19,${a})`; rr(x, y, w, h, r); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.lineWidth = 1; rr(x, y, w, h, r); ctx.stroke();
  const sheen = ctx.createLinearGradient(x, y, x, y + h); sheen.addColorStop(0, 'rgba(255,255,255,0.06)'); sheen.addColorStop(0.4, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen; rr(x, y, w, h, r); ctx.fill(); ctx.restore();
}
function wrap(text, width) {
  const words = text.split(' '), lines = []; let line = '';
  for (const w of words) { const test = line ? line + ' ' + w : w; if (ctx.measureText(test).width > width && line) { lines.push(line); line = w; } else line = test; }
  if (line) lines.push(line); return lines;
}
function speech(b, t) {
  const k = t - b.start, inK = out(k / 0.45), outK = clamp((b.start + b.dur - t) / 0.3);
  const a = Math.min(inK, outK); if (a <= 0) return;
  const c = CAST[b.who], [tr, tg, tb] = c.tint;
  ctx.save(); ctx.globalAlpha = a; ctx.translate(0, (1 - inK) * 30);
  const x = 260, y = 760, w = 1400, h = 230;
  glass(x, y, w, h, 22, 0.72);
  ctx.fillStyle = `rgb(${tr},${tg},${tb})`; rr(x, y + 26, 4, h - 52, 2); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = `400 40px ${SERIF}`; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillText(c.name, x + 44, y + 66);
  const nw = ctx.measureText(c.name).width;
  ctx.font = `600 14px ${SANS}`; ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.fillText(c.role.toUpperCase(), x + 44 + nw + 22, y + 60);
  if (c.w) { ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fillText('VOTE WEIGHT  ' + c.w.toFixed(2), x + w - 40, y + 60); ctx.textAlign = 'left'; }
  ctx.font = `400 33px ${SANS}`; ctx.fillStyle = 'rgba(255,255,255,0.94)';
  const shown = b.text.slice(0, Math.floor(clamp((k - 0.25) * 46, 0, b.text.length)));
  const lines = wrap(b.text, w - 90);
  let used = 0;
  lines.forEach((line, i) => {
    const part = shown.slice(used, used + line.length); used += line.length + 1;
    ctx.fillText(part, x + 44, y + 122 + i * 46);
    if (part.length < line.length && part.length > 0 || (i === 0 && !part.length && k < 0.4)) {
      if (Math.floor(t * 3) % 2 === 0) ctx.fillRect(x + 46 + ctx.measureText(part).width, y + 96 + i * 46, 3, 32);
    }
  });
  ctx.restore();
}
function pickCard(b, t) {
  const k = t - b.start, a = Math.min(out(k / 0.5), clamp((b.start + b.dur - t) / 0.35));
  if (a <= 0) return;
  ctx.save(); ctx.globalAlpha = a;
  const s = 0.94 + 0.06 * back(k / 0.6); ctx.translate(960, 540); ctx.scale(s, s); ctx.translate(-960, -540);
  glass(560, 360, 800, 300, 26, 0.78);
  ctx.textAlign = 'center';
  ctx.font = `600 16px ${SANS}`; ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillText((b.label || 'MOTION ' + b.n) + (b.when ? ' · ' + b.when.toUpperCase() : ''), 960, 412);
  ctx.font = `400 54px ${SERIF}`; ctx.fillStyle = '#fff'; ctx.fillText(b.home, 960, 486);
  ctx.font = `italic 400 26px ${SERIF}`; ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fillText(b.sub ?? 'vs ' + b.away, 960, 528);   // sub: free text under the title (awards night)
  ctx.strokeStyle = 'rgba(255,255,255,0.14)'; ctx.beginPath(); ctx.moveTo(660, 560); ctx.lineTo(1260, 560); ctx.stroke();
  ctx.font = `500 ${b.line && b.line.length > 44 ? 22 : 30}px ${SANS}`; ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.fillText(b.line || b.pick + ' to win  ·  ' + b.price, 960, 612);
  ctx.restore();
}
function voteBar(b, t) {
  const k = t - b.start, a = Math.min(out((k - 1.2) / 0.4), clamp((b.start + b.dur - t) / 0.3));
  if (a <= 0) return;
  ctx.save(); ctx.globalAlpha = a;
  glass(560, 900, 800, 120, 20, 0.8);
  const fill = out((k - 1.3) / 1.0), total = b.yes + b.no, wFor = 700 * b.yes / total;
  ctx.fillStyle = 'rgba(255,255,255,0.08)'; rr(610, 958, 700, 14, 7); ctx.fill();
  ctx.fillStyle = '#3fb950'; rr(610, 958, Math.max(0.1, wFor * fill), 14, 7); ctx.fill();
  if (b.no) { ctx.fillStyle = '#f26b6b'; const wNo = (700 - wFor) * fill; rr(1310 - wNo, 958, Math.max(0.1, wNo), 14, 7); ctx.fill(); }
  ctx.font = `600 15px ${SANS}`; ctx.textAlign = 'left'; ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.fillText('FOR  ' + (b.yes * fill).toFixed(2), 610, 940);
  ctx.textAlign = 'right'; ctx.fillText((b.no * fill).toFixed(2) + '  AGAINST', 1310, 940);
  ctx.textAlign = 'center'; ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.fillText('WEIGHTED VOTE', 960, 940);
  if (b.note) { ctx.font = `13px ${SANS}`; ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillText(b.note, 960, 1002); }
  ctx.restore();
  // The verdict stamp, over a darker room.
  const sk = (k - 2.35) / 0.35;
  if (sk > 0) {
    ctx.save(); ctx.fillStyle = `rgba(0,0,0,${0.45 * clamp(sk * 2) * clamp((b.start + b.dur - t) / 0.3)})`; ctx.fillRect(0, 0, W, 880); ctx.restore();
    const s = 1 + 1.6 * (1 - out(sk)), shake = sk < 1.6 ? Math.sin(sk * 40) * 6 * (1 - clamp(sk - 0.6)) : 0;
    ctx.save(); ctx.globalAlpha = Math.min(clamp(sk * 2), clamp((b.start + b.dur - t) / 0.3));
    ctx.translate(960 + shake, 430); ctx.rotate(-0.06); ctx.scale(s, s);
    const col = b.verdict === 'CARRIED' ? '255,255,255' : '242,107,107';
    ctx.strokeStyle = `rgba(${col},0.9)`; ctx.lineWidth = 4; rr(-230, -62, 460, 124, 10); ctx.stroke();
    ctx.lineWidth = 1.5; rr(-218, -50, 436, 100, 6); ctx.stroke();
    ctx.fillStyle = `rgba(${col},0.95)`; ctx.font = `700 64px ${SERIF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(b.verdict, 0, 4);
    ctx.restore();
  }
}
// The card on screen: the main ticket, or the long shot once its beat ('bticket') has started.
// Results, open/won/lost beats belong to the card that started last before them.
function ticketCard(t) {
  const tm = FILM.ticket && last(t, 'ticket'), tl = FILM.bomb && last(t, 'bticket');
  const isBomb = Boolean(tl && (!tm || tl.start > tm.start)), tb = isBomb ? tl : tm; if (!tb) return;
  const T0 = isBomb ? FILM.bomb : FILM.ticket, LEGS = T0.legs, n = LEGS.length, rowH = n <= 2 ? 104 : n === 3 ? 88 : n === 4 ? 76 : 64;
  const mine = b => b.start >= tb.start;
  const foot = 380 + n * rowH + 28, cardH = foot + 118 - 210;
  const end = cardEnd(t, tb); const fadeOut = end ? clamp(1 - (t - end.start) / 0.5) : 1;
  const k = t - tb.start, a = Math.min(out(k / 0.6), fadeOut); if (a <= 0) return;
  const lineB = last(t, 'line', b => b.start > tb.start);
  const shrink = lineB ? ease((t - lineB.start) / 0.8) : 0;
  const cy = 210 + cardH / 2;
  ctx.save(); ctx.globalAlpha = a * (1 - 0.15 * shrink);
  ctx.translate(960, cy - 120 * shrink); const s = (0.9 + 0.1 * out(k / 0.7)) * (1 - 0.3 * shrink); ctx.scale(s, s); ctx.translate(-960, -cy);
  glass(510, 210, 900, cardH, 28, 0.85);
  ctx.textAlign = 'left';
  ctx.font = `600 16px ${SANS}`; ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillText(T0.label || (isBomb ? 'THE COUNCIL’S LONG SHOT · ' : 'THE COUNCIL’S TICKET · ') + FILM.weekLabel.toUpperCase(), 570, 268);
  ctx.font = `400 46px ${SERIF}`; ctx.fillStyle = '#fff'; ctx.fillText(T0.title, 570, 326);
  LEGS.forEach((leg, i) => {
    const lk = out((k - 0.6 - i * 0.35) / 0.5); if (lk <= 0) return;
    const y = 380 + i * rowH, h = rowH - 20;
    ctx.save(); ctx.globalAlpha *= lk; ctx.translate((1 - lk) * 40, 0);
    ctx.fillStyle = 'rgba(255,255,255,0.04)'; rr(570, y, 780, h, 14); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; rr(570, y + 14, 3, h - 28, 2); ctx.fill();
    ctx.font = `400 ${n <= 2 ? 26 : 23}px ${SANS}`; ctx.fillStyle = '#fff'; ctx.fillText(leg.match, 596, y + h / 2 - 6);
    ctx.font = `15px ${SANS}`; ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fillText(leg.sub || leg.pick + ' to win', 596, y + h / 2 + 20);
    ctx.textAlign = 'right'; ctx.font = `500 28px ${SANS}`; ctx.fillStyle = '#fff'; ctx.fillText(leg.price, 1326, y + h / 2 + 10);
    // Result.
    const rb = last(t, 'result', b => b.leg === i && mine(b));
    if (rb) {
      const rk = (t - rb.start) / 0.35, s2 = 1 + 1.2 * (1 - out(rk));
      const col = leg.won === true ? '63,185,80' : leg.won === false ? '242,107,107' : '200,200,205';
      ctx.save(); ctx.globalAlpha *= clamp(rk * 2); ctx.translate(1170, y + h / 2); ctx.scale(s2, s2);
      ctx.fillStyle = `rgba(${col},0.16)`; rr(-70, -26, 140, 52, 26); ctx.fill();
      ctx.strokeStyle = `rgb(${col})`; ctx.lineWidth = 2; rr(-70, -26, 140, 52, 26); ctx.stroke();
      ctx.fillStyle = `rgb(${col})`; ctx.font = `700 24px ${SANS}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText((leg.won === true ? '✓ ' : leg.won === false ? '✗ ' : '') + leg.score, 0, 1);
      ctx.restore();
    }
    ctx.restore(); ctx.textAlign = 'left';
  });
  ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.beginPath(); ctx.moveTo(570, foot - 6); ctx.lineTo(1350, foot - 6); ctx.stroke();
  ctx.font = `15px ${SANS}`; ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.fillText('STAKE', 570, foot + 30); ctx.fillText('ODDS', 800, foot + 30); ctx.fillText('PAYS', 1000, foot + 30);
  ctx.font = `500 34px ${SANS}`; ctx.fillStyle = '#fff';
  ctx.fillText(T0.stake + ' RON', 570, foot + 72); ctx.fillText(T0.odds, 800, foot + 72); ctx.fillText(T0.pays + ' RON', 1000, foot + 72);
  const ob = last(t, 'open', mine);
  if (ob) { // the first cut: the bets are still open
    const ok2 = out((t - ob.start) / 0.6);
    ctx.save(); ctx.globalAlpha *= ok2; ctx.textAlign = 'right'; ctx.fillStyle = '#c8c8cd';
    ctx.font = `700 16px ${SANS}`; ctx.fillText('FIRST KICK-OFF', 1350, foot + 20);
    ctx.font = `500 20px ${SANS}`; ctx.fillStyle = '#fff'; ctx.fillText(T0.kick || '', 1350, foot + 58);
    ctx.restore();
  }
  const fb = last(t, 'won', mine) || last(t, 'lost', mine) || last(t, 'void', mine);
  if (fb) {
    const wk = t - fb.start, col = fb.type === 'won' ? '#3fb950' : fb.type === 'lost' ? '#f26b6b' : '#c8c8cd';
    const v = T0.profit * out(wk / 1.2);
    ctx.save(); ctx.translate(1350, foot + 52); ctx.textAlign = 'right';
    const s3 = 1 + 0.5 * (1 - out(wk / 0.4)); ctx.scale(s3, s3);
    if (fb.type === 'won') { ctx.shadowColor = 'rgba(63,185,80,0.8)'; ctx.shadowBlur = 30 * clamp(1.4 - wk / 2); }
    ctx.fillStyle = col; ctx.font = `700 52px ${SANS}`;
    ctx.fillText(fb.type === 'void' ? '±0.00' : (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2), 0, 20);
    ctx.font = `700 16px ${SANS}`; ctx.fillText(fb.type === 'won' ? 'WON' : fb.type === 'lost' ? 'LOST' : 'REFUNDED', 0, -32);
    ctx.restore();
  }
  ctx.restore();
}
// The week in numbers: the council's result, its wallet, and every AI's last seven days.
function summary(t) {
  const b = last(t, 'summary'); if (!b || !FILM.summary) return;
  const k = t - b.start, a = Math.min(out(k / 0.6), clamp((b.start + b.dur - t) / 0.4)); if (a <= 0) return;
  const sm = FILM.summary, rows = sm.rows, rowH = Math.min(42, 560 / Math.max(rows.length, 1));
  ctx.save(); ctx.globalAlpha = a;
  ctx.fillStyle = `rgba(0,0,0,${0.5 * a})`; ctx.fillRect(0, 0, W, H);
  glass(150, 130, 1620, 820, 28, 0.88);
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.font = `600 16px ${SANS}`; ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillText('THE WEEK IN NUMBERS · ' + sm.period.toUpperCase(), 220, 200);
  ctx.font = `400 58px ${SERIF}`; ctx.fillStyle = '#fff'; ctx.fillText(sm.headline, 220, 276);
  // Left: the council.
  const tiles = [['COUNCIL THIS WEEK', sm.councilWeek], ['COUNCIL WALLET', sm.wallet], ['COUNCIL SINCE THE START', sm.councilTotal]];
  tiles.forEach(([label, v], i) => {
    const tk = out((k - 0.4 - i * 0.2) / 0.5); if (tk <= 0) return;
    const y = 340 + i * 180;
    ctx.save(); ctx.globalAlpha *= tk; ctx.translate(0, (1 - tk) * 20);
    ctx.fillStyle = 'rgba(255,255,255,0.04)'; rr(220, y, 520, 150, 18); ctx.fill();
    ctx.font = `600 14px ${SANS}`; ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillText(label, 250, y + 44);
    const signedV = i !== 1, shown = v * out((k - 0.6 - i * 0.2) / 1.2);
    ctx.font = `600 54px ${SANS}`; ctx.fillStyle = !signedV ? '#fff' : v > 0 ? '#3fb950' : v < 0 ? '#f26b6b' : '#fff';
    ctx.fillText((signedV ? (v > 0 ? '+' : v < 0 ? '−' : '') : '') + Math.abs(shown).toFixed(2) + ' RON', 250, y + 112);
    ctx.restore();
  });
  // Right: every AI's profit over the last seven days, as bars around zero.
  ctx.font = `600 14px ${SANS}`; ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillText('EVERY AI, LAST 7 DAYS (RON)', 820, 330);
  const max = Math.max(1, ...rows.map(r => Math.abs(r.profit))), zero = 1350, span = 330;
  ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.beginPath(); ctx.moveTo(zero, 350); ctx.lineTo(zero, 350 + rows.length * rowH); ctx.stroke();
  rows.forEach((r, i) => {
    const rk = out((k - 0.7 - i * 0.07) / 0.6); if (rk <= 0) return;
    const y = 350 + i * rowH, w = span * Math.abs(r.profit) / max * rk, col = r.profit > 0 ? '#3fb950' : r.profit < 0 ? '#f26b6b' : 'rgba(255,255,255,0.3)';
    ctx.save(); ctx.globalAlpha *= clamp(rk * 1.5);
    ctx.font = `${rowH > 34 ? 18 : 15}px ${SANS}`; ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.textAlign = 'left'; ctx.fillText(r.name, 820, y + rowH * 0.62);
    ctx.fillStyle = col; if (r.profit >= 0) rr(zero, y + rowH * 0.22, Math.max(2, w), rowH * 0.56, 4); else rr(zero - w, y + rowH * 0.22, Math.max(2, w), rowH * 0.56, 4); ctx.fill();
    ctx.font = `600 ${rowH > 34 ? 16 : 13}px ${SANS}`; ctx.fillStyle = col;
    if (r.profit >= 0) { ctx.textAlign = 'left'; ctx.fillText('+' + r.profit.toFixed(2), zero + Math.max(2, w) + 10, y + rowH * 0.62); }
    else { ctx.textAlign = 'right'; ctx.fillText('−' + Math.abs(r.profit).toFixed(2), zero - w - 10, y + rowH * 0.62); }
    ctx.restore();
  });
  if (!rows.length) { ctx.font = `italic 22px ${SERIF}`; ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillText('No AI ticket settled in the last seven days.', 820, 390); }
  ctx.restore();
}
// A statistics board (films other than the weekly one): big-number tiles, then bars.
// b: { kicker, headline, tiles: [[label, value, 'money'|'plain'|'pct']], mode: 'money'|'rate', rows: [{ name, value, expected?, note? }], foot }
/* Screenshots (FILM.shots: name -> image data URL), shown in a browser frame with a slow push-in.
   Beat: { type: 'shot', shot, kicker, caption, focus: [x, y] (0..1, where the push-in heads), dur }. */
const SHOTS = {};
let loading = 0;
for (const [name, src] of Object.entries(FILM.shots || {})) {
  loading++; const im = new Image();
  im.onload = im.onerror = () => { if (--loading === 0) window.ready = true; };
  im.src = src; SHOTS[name] = im;
}
function shot(b, t) {
  const im = SHOTS[b.shot]; if (!im?.width) return;
  const k = t - b.start, a = Math.min(out(k / 0.5), clamp((b.start + b.dur - t) / 0.4)); if (a <= 0) return;
  ctx.save(); ctx.globalAlpha = a;
  ctx.fillStyle = `rgba(0,0,0,${0.7 * a})`; ctx.fillRect(0, 0, W, H);
  const fw = 1440, fh = 900 * fw / im.width + 44, fx = (W - fw) / 2, fy = 70 + (1 - out(k / 0.6)) * 24;
  glass(fx - 2, fy - 2, fw + 4, fh + 4, 16, 0.95);
  // Browser bar.
  ctx.fillStyle = '#202024'; rr(fx, fy, fw, 44, 14); ctx.fill(); ctx.fillRect(fx, fy + 24, fw, 20);
  ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(fx + 24 + i * 20, fy + 22, 6, 0, Math.PI * 2); ctx.fill(); });
  ctx.fillStyle = 'rgba(255,255,255,0.08)'; rr(fx + 110, fy + 10, 520, 24, 12); ctx.fill();
  ctx.font = `500 13px ${SANS}`; ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(b.url || 'quiet quorum', fx + 126, fy + 23);
  // The page, slowly pushing in towards the focus point.
  const ih = fh - 44, z = 1 + 0.07 * clamp(k / b.dur), [px, py] = b.focus || [0.5, 0.4];
  ctx.save(); ctx.beginPath(); ctx.rect(fx, fy + 44, fw, ih); ctx.clip();
  const sw = im.width / z, sh = im.height / z, sx = (im.width - sw) * px, sy = (im.height - sh) * py;
  ctx.drawImage(im, sx, sy, sw, sh, fx, fy + 44, fw, ih);
  ctx.restore();
  // Caption.
  if (b.caption || b.kicker) {
    const cy = fy + fh - 120, ck = out((k - 0.5) / 0.5);
    ctx.save(); ctx.globalAlpha *= ck;
    const g = ctx.createLinearGradient(0, cy - 40, 0, fy + fh); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.85)');
    ctx.fillStyle = g; ctx.fillRect(fx, cy - 40, fw, fy + fh - cy + 40);
    ctx.textBaseline = 'alphabetic';
    ctx.font = `600 15px ${SANS}`; ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.fillText((b.kicker || '').toUpperCase(), fx + 40, cy + 40);
    ctx.font = `400 40px ${SERIF}`; ctx.fillStyle = '#fff'; ctx.fillText(b.caption || '', fx + 40, cy + 90);
    ctx.restore();
  }
  ctx.restore();
}

function chart(b, t) {
  const k = t - b.start, a = Math.min(out(k / 0.6), clamp((b.start + b.dur - t) / 0.4)); if (a <= 0) return;
  ctx.save(); ctx.globalAlpha = a;
  ctx.fillStyle = `rgba(0,0,0,${0.55 * a})`; ctx.fillRect(0, 0, W, H);
  glass(150, 110, 1620, 860, 28, 0.9);
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.font = `600 16px ${SANS}`; ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillText((b.kicker || '').toUpperCase(), 220, 180);
  ctx.font = `400 52px ${SERIF}`; ctx.fillStyle = '#fff'; ctx.fillText(b.headline || '', 220, 250);
  const fmt = (v, kind) => kind === 'money' ? (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2) : kind === 'pct' ? (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(0) + '%' : String(Math.round(v * 100) / 100);
  let y0 = 300;
  const tiles = b.tiles || [];
  if (tiles.length) {
    const tw = (1480 - (tiles.length - 1) * 20) / tiles.length;
    tiles.forEach(([label, v, kind], i) => {
      const tk = out((k - 0.3 - i * 0.15) / 0.5); if (tk <= 0) return;
      const x = 220 + i * (tw + 20);
      ctx.save(); ctx.globalAlpha *= tk; ctx.translate(0, (1 - tk) * 20);
      if (kind === 'swatch') {   // a colour sample: [label, '#hex', 'swatch']
        ctx.fillStyle = v; rr(x, y0, tw, 140, 18); ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 1; ctx.stroke();
        const light = parseInt(v.slice(1, 3), 16) + parseInt(v.slice(3, 5), 16) + parseInt(v.slice(5, 7), 16) > 384;
        ctx.fillStyle = light ? 'rgba(0,0,0,0.75)' : 'rgba(255,255,255,0.85)';
        ctx.font = `600 14px ${SANS}`; ctx.fillText(label.toUpperCase(), x + 22, y0 + 40); ctx.font = `500 20px Consolas, monospace`; ctx.fillText(v.toUpperCase(), x + 22, y0 + 118);
        ctx.restore(); return;
      }
      ctx.fillStyle = 'rgba(255,255,255,0.05)'; rr(x, y0, tw, 140, 18); ctx.fill();
      ctx.font = `600 14px ${SANS}`; ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillText(label.toUpperCase(), x + 26, y0 + 42);
      const shown = typeof v === 'number' ? v * out((k - 0.5 - i * 0.15) / 1.1) : v;
      ctx.font = `600 ${tw < 300 ? 40 : 48}px ${SANS}`;
      ctx.fillStyle = kind === 'money' || kind === 'pct' ? (v > 0 ? '#3fb950' : v < 0 ? '#f26b6b' : '#fff') : '#fff';
      ctx.fillText(typeof v === 'number' ? fmt(shown, kind) + (kind === 'money' ? ' RON' : '') : v, x + 26, y0 + 108);
      ctx.restore();
    });
    y0 += 180;
  }
  const rows = b.rows || [], areaH = (b.foot ? 880 : 920) - y0, rowH = Math.min(88, areaH / Math.max(rows.length, 1));
  if (b.mode === 'money') {
    const max = Math.max(1, ...rows.map(r => Math.abs(r.value))), zero = 1180, span = 430;
    ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.beginPath(); ctx.moveTo(zero, y0); ctx.lineTo(zero, y0 + rows.length * rowH); ctx.stroke();
    rows.forEach((r, i) => {
      const rk = out((k - 0.6 - i * 0.12) / 0.7); if (rk <= 0) return;
      const y = y0 + i * rowH, w = span * Math.abs(r.value) / max * rk, col = r.value > 0 ? '#3fb950' : r.value < 0 ? '#f26b6b' : 'rgba(255,255,255,0.3)';
      ctx.save(); ctx.globalAlpha *= clamp(rk * 1.5);
      ctx.font = `${rowH > 44 ? 24 : 19}px ${SANS}`; ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.textAlign = 'left'; ctx.fillText(r.name, 220, y + rowH * 0.58);
      if (r.note) { ctx.font = `${rowH > 44 ? 15 : 13}px ${SANS}`; ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.fillText(r.note, 220, y + rowH * 0.58 + (rowH > 44 ? 22 : 17)); }
      ctx.fillStyle = col; if (r.value >= 0) rr(zero, y + rowH * 0.2, Math.max(2, w), rowH * 0.5, 5); else rr(zero - w, y + rowH * 0.2, Math.max(2, w), rowH * 0.5, 5); ctx.fill();
      ctx.font = `600 ${rowH > 44 ? 20 : 16}px ${SANS}`; ctx.fillStyle = col;
      if (r.value >= 0) { ctx.textAlign = 'left'; ctx.fillText(fmt(r.value * rk, 'money'), zero + Math.max(2, w) + 12, y + rowH * 0.53); }
      else { ctx.textAlign = 'right'; ctx.fillText(fmt(r.value * rk, 'money'), zero - w - 12, y + rowH * 0.53); }
      ctx.restore();
    });
  } else if (b.mode === 'rate') {
    const x0 = 700, span = 900;
    rows.forEach((r, i) => {
      const rk = out((k - 0.6 - i * 0.12) / 0.8); if (rk <= 0) return;
      const y = y0 + i * rowH, bh = Math.min(26, rowH * 0.42), by = y + rowH * 0.5 - bh / 2;
      ctx.save(); ctx.globalAlpha *= clamp(rk * 1.5);
      ctx.font = `${rowH > 44 ? 24 : 19}px ${SANS}`; ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.textAlign = 'left'; ctx.fillText(r.name, 220, y + rowH * 0.58);
      if (r.note) { ctx.font = `${rowH > 44 ? 15 : 13}px ${SANS}`; ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.fillText(r.note, 220, y + rowH * 0.58 + (rowH > 44 ? 22 : 17)); }
      ctx.fillStyle = 'rgba(255,255,255,0.07)'; rr(x0, by, span, bh, bh / 2); ctx.fill();
      const short = r.expected != null && r.value < r.expected;
      ctx.fillStyle = r.expected == null ? 'rgba(255,255,255,0.7)' : short ? '#f26b6b' : '#3fb950';
      rr(x0, by, Math.max(2, span * r.value * rk), bh, bh / 2); ctx.fill();
      if (r.expected != null) {
        const ex = x0 + span * r.expected;
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(ex, by - 8); ctx.lineTo(ex, by + bh + 8); ctx.stroke();
      }
      ctx.font = `600 ${rowH > 44 ? 18 : 15}px ${SANS}`; ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.textAlign = 'right';
      ctx.fillText(Math.round(r.value * 100) + '%' + (r.expected != null ? '  ·  priced ' + Math.round(r.expected * 100) + '%' : ''), x0 + span, by - 8);
      ctx.restore();
    });
  }
  if (b.foot) { ctx.globalAlpha = a * out((k - 1.2) / 0.8); ctx.textAlign = 'left'; ctx.font = `italic 400 24px ${SERIF}`; ctx.fillStyle = 'rgba(255,255,255,0.65)'; ctx.fillText(b.foot, 220, 935); }
  ctx.restore();
}
// Green and white streaks when the ticket wins.
const SPARKS = Array.from({ length: 160 }, (_, i) => ({ a: rand() * Math.PI * 2, v: 250 + rand() * 750, g: i % 3 !== 0, l: 8 + rand() * 26, d: rand() * 0.35 }));
function sparks(t) {
  const wb = last(t, 'won'); if (!wb) return;
  const k = t - wb.start - 0.15; if (k <= 0 || k > 3.4) return;
  for (const p of SPARKS) {
    const kk = k - p.d; if (kk <= 0) continue;
    const r = p.v * out(kk / 1.8), x = 1150 + Math.cos(p.a) * r, y = 470 + Math.sin(p.a) * r * 0.7 + kk * kk * 60;
    ctx.strokeStyle = p.g ? `rgba(63,185,80,${0.9 * (1 - kk / 3.2)})` : `rgba(255,255,255,${0.7 * (1 - kk / 3.2)})`;
    ctx.lineWidth = 2.2; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - Math.cos(p.a) * p.l, y - Math.sin(p.a) * p.l * 0.7); ctx.stroke();
  }
}

/* --------------------------------------------------------- title cards --- */
const scramble = (text, k, seed) => [...text].map((ch, i) => ch === ' ' || k * text.length * 1.3 > i + 2 ? ch : GLYPHS[(hash(seed + i) + Math.floor(k * 40)) % 16]).join('');
function title(t) {
  const b = S[0]; if (t > b.start + b.dur + 0.6) return;
  const k = t - b.start, a = clamp((b.start + b.dur + 0.5 - t) / 0.7);
  ctx.save(); ctx.globalAlpha = a;
  ctx.fillStyle = `rgba(0,0,0,${0.82 * clamp(1.2 - k / 3.5)})`; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
  ctx.font = `600 18px ${SANS}`; ctx.fillStyle = 'rgba(255,255,255,0.55)';
  ctx.fillText(scramble((FILM.kicker || 'ENCRYPTED SESSION') + ' · ' + FILM.weekLabel.toUpperCase(), clamp(k / 1.4), 'a'), 960, 430);
  ctx.font = `400 124px ${SERIF}`; ctx.fillStyle = '#fff';
  const tk = out((k - 0.5) / 1.2);
  ctx.save(); ctx.globalAlpha *= tk; ctx.translate(0, (1 - tk) * 24); ctx.fillText(FILM.titleText || 'The AI council', 960, 560); ctx.restore();
  ctx.font = `italic 400 34px ${SERIF}`; ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.save(); ctx.globalAlpha *= out((k - 1.3) / 1); ctx.fillText(FILM.tagline, 960, 626); ctx.restore();
  ctx.restore();
}
function outro(t) {
  const b = last(t, 'outro'); if (!b) return;
  const k = t - b.start;
  ctx.save();
  ctx.fillStyle = `rgba(0,0,0,${0.85 * out(k / 0.8)})`; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.globalAlpha = out((k - 0.4) / 0.9) * clamp((DURATION - t) / 0.6);
  ctx.font = `400 96px ${SERIF}`; ctx.fillStyle = '#fff'; ctx.fillText(FILM.outroTitle || 'The AI council', 960, 500);
  ctx.font = `italic 400 32px ${SERIF}`; ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.fillText(FILM.outroLine, 960, 566);
  ctx.font = `600 16px ${SANS}`; ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.fillText(scramble(FILM.footer || 'PRACTICE MONEY ONLY · NO REAL BETS', clamp((k - 1) / 1.2), 'o'), 960, 650);
  ctx.restore();
}

/* ---------------------------------------------------------------- frame --- */
function stateOf(key, t) {
  const i = beatAt(t), b = S[i], st = {};
  // Mutes take effect from their beat on.
  const m = last(t, 'mute', x => x.who === key);
  if (m) st.muted = out((t - m.start - 0.25) / 0.3);
  if (b.type === 'line' && b.who === key) { st.speaking = t - b.start > 0.25 && t < b.start + 0.3 + b.text.length / 46; st.mood = b.mood; }
  const v = last(t, 'vote');
  if (v && t < v.start + v.dur && v.votes[key]) {
    const order = Object.keys(v.votes).indexOf(key), vk = (t - v.start - 0.3 - order * 0.09);
    if (vk > 0) { st.vote = v.votes[key]; st.voteK = out(vk / 0.4); if (v.votes[key] > 0) st.nod = clamp(vk / 1.2); else st.shake = clamp(vk / 1.2); }
  }
  const wb = last(t, 'won'), lb = last(t, 'lost');
  if (wb && t < wb.start + 3.2 && (CHEER.has(key) || key === 'chair')) { st.jump = clamp((t - wb.start - (hash(key) % 7) * 0.05) / 1.6); st.mood = 'happy'; }
  if (lb && CHEER.has(key)) st.mood = st.mood || 'happy';
  if ((wb || lb) && BLAME.has(key)) st.mood = st.mood || 'sheepish';
  // Focus: when someone speaks, the others fade back.
  if (b.type === 'line' && b.who !== key) st.dim = lerp(1, 0.45, out((t - b.start) / 0.6));
  if (['ticket', 'bticket', 'result', 'won', 'lost', 'void', 'open', 'summary', 'chart', 'shot'].includes(b.type) || (b.type === 'line' && cardOn(t))) st.dim = (st.dim ?? 1) * 0.55;
  return st;
}
const ORDER = ['chair', ...BACK, ...FRONT];
const layer = document.createElement('canvas');
function draw(t) {
  t = Number(t);
  ctx.setTransform(K, 0, 0, K, 0, 0);
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  const cam = camera(t);
  ctx.setTransform(K * cam.z, 0, 0, K * cam.z, K * (W / 2 - cam.x * cam.z), K * (H / 2 - cam.y * cam.z));
  chamber(t);
  const b = S[beatAt(t)];
  // Depth of field: when zoomed on a speaker, the rest goes soft. A blur filter is far too slow without a GPU
  // (seconds per frame on GitHub's machines), so out-of-focus members are drawn on a smaller layer and scaled up.
  const blur = b.type === 'line' ? 3.5 * out((t - b.start) / 0.6) * (cam.z - 1) : 0;
  const f = 1 + blur * 0.9, view = [K * cam.z, 0, 0, K * cam.z, K * (W / 2 - cam.x * cam.z), K * (H / 2 - cam.y * cam.z)];
  let soft = false;
  const flush = () => { if (!soft) return; ctx = main; ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(layer, 0, 0, layer.width, layer.height, 0, 0, cv.width, cv.height); ctx.restore(); soft = false; };
  for (const key of ORDER) {
    const s = SEAT[key], st = stateOf(key, t), out_ = blur > 0.3 && b.who !== key;
    if (out_ && !soft) { layer.width = Math.round(cv.width / f); layer.height = Math.round(cv.height / f); ctx = layer.getContext('2d');
      ctx.setTransform(...view.map(v => v / f)); soft = true; }
    if (!out_) flush();
    ctx.save(); ctx.translate(s.x, s.y - 70 * s.s); ctx.scale(s.s, s.s);
    person(key, t, st); desk(key, t, st);
    ctx.restore();
  }
  flush();
  // Muted stamp label floating over the face during its beat.
  const mb = b.type === 'mute' ? b : null;
  if (mb) {
    const s = SEAT[mb.who], k = (t - mb.start - 0.2) / 0.3;
    if (k > 0) { ctx.save(); ctx.translate(s.x + 70 * s.s, s.y - 150 * s.s); ctx.rotate(-0.08); const sc = 1 + 1.3 * (1 - out(k)); ctx.scale(sc, sc); ctx.globalAlpha = clamp(k * 2);
      ctx.strokeStyle = '#f26b6b'; ctx.lineWidth = 3; rr(-70, -22, 140, 44, 6); ctx.stroke(); ctx.fillStyle = '#f26b6b'; ctx.font = `700 26px ${SANS}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('MUTED', 0, 2);
      ctx.font = `600 12px ${SANS}`; ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.fillText(CAST[mb.who].muted.toUpperCase(), 0, 40); ctx.restore(); }
  }
  // Screen-space layers.
  ctx.setTransform(K, 0, 0, K, 0, 0);
  if (b.type === 'pick') pickCard(b, t);
  if (b.type === 'vote') voteBar(b, t);
  const card = (FILM.ticket && last(t, 'ticket')) || (FILM.bomb && last(t, 'bticket'));
  if (card) { const ce = cardEnd(t, card), cf = ce ? clamp(1 - (t - ce.start) / 0.5) : 1; ctx.fillStyle = `rgba(0,0,0,${0.35 * out((t - card.start) / 0.6) * cf})`; ctx.fillRect(0, 0, W, H); }
  ticketCard(t); sparks(t); summary(t); if (b.type === 'chart') chart(b, t); if (b.type === 'shot') shot(b, t);
  if (b.type === 'line') speech(b, t);
  // HUD: corner marks and the session clock.
  ctx.save(); ctx.globalAlpha = clamp((t - 3.8) / 0.6) * clamp((DURATION - 5.5 - t) / 0.6);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 1.5;
  for (const [x, y, dx, dy] of [[40, 40, 1, 1], [W - 40, 40, -1, 1], [40, H - 40, 1, -1], [W - 40, H - 40, -1, -1]]) { ctx.beginPath(); ctx.moveTo(x, y + 26 * dy); ctx.lineTo(x, y); ctx.lineTo(x + 26 * dx, y); ctx.stroke(); }
  ctx.font = `600 13px Consolas, monospace`; ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.textAlign = 'left';
  ctx.fillText('● REC  THE AI COUNCIL · SESSION ' + String(FILM.session).padStart(2, '0'), 70, 66);
  ctx.textAlign = 'right'; const secs = Math.floor(t); ctx.fillText('AES-256 · ' + String(Math.floor(secs / 60)).padStart(2, '0') + ':' + String(secs % 60).padStart(2, '0'), W - 70, 66);
  ctx.restore();
  title(t); outro(t);
  // Lens: vignette and grain.
  const v = ctx.createRadialGradient(960, 540, 420, 960, 540, 1150);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.6)');
  ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.globalAlpha = 0.045; ctx.globalCompositeOperation = 'overlay';
  const ox = (hash('g' + Math.floor(t * 30)) % 256), oy = (hash('h' + Math.floor(t * 30)) % 256);
  ctx.translate(-ox, -oy); ctx.fillStyle = ctx.createPattern(noise, 'repeat'); ctx.fillRect(0, 0, W + 256, H + 256);
  ctx.restore();
  // Fade in from black.
  if (t < 0.6) { ctx.fillStyle = `rgba(0,0,0,${1 - t / 0.6})`; ctx.fillRect(0, 0, W, H); }
}
window.draw = draw;
window.ready = loading === 0;
