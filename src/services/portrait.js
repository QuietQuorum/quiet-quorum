// The AIs' faces on the fun page: the same people as in the council films (film/stage.js, person()),
// drawn on any canvas. Keep the two in step when a character's look changes.
import { AIS } from './aiCatalog.js';

const SANS = '"Inter Variable", "Segoe UI", Arial, sans-serif';
const hash = s => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 9973; return h; };
const PRICES = [120, 200, 220], FAVS = [190, 160, 230], MODELS = [140, 170, 240], SIXTY = [235, 185, 110], DARES = [240, 145, 185];
const LOOKS = {
  chair: { tint: [235, 230, 220], head: 'tall' },
  price: { tint: PRICES, head: 'round' }, sharpSingles: { tint: PRICES, head: 'diamond' }, skeptic: { tint: PRICES, head: 'oval' }, unhinged: { tint: PRICES, head: 'round' },
  favorites: { tint: FAVS, head: 'square' }, favSingles: { tint: FAVS, head: 'square' },
  elo: { tint: MODELS, head: 'rook' }, poisson: { tint: MODELS, head: 'square' },
  slips: { tint: SIXTY, head: 'round' }, slipsScaled: { tint: SIXTY, head: 'round' }, reborn: { tint: SIXTY, head: 'oval' }, rebornScaled: { tint: SIXTY, head: 'oval' }, rebornPlus: { tint: SIXTY, head: 'oval' },
  alchemist: { tint: [205, 150, 235], head: 'tall' },
  ladder: { tint: DARES, head: 'oval' }, ladderTwo: { tint: DARES, head: 'oval' }, comeback: { tint: DARES, head: 'round' },
  earlyGoal: { tint: DARES, head: 'square' }, liveGoal: { tint: DARES, head: 'diamond' },
  tester: { tint: [240, 150, 120], head: 'round' }, rationmeal: { tint: [150, 215, 170], head: 'square' },
};
const HEADS = ['round', 'oval', 'square', 'diamond'];
/** The look of any AI; newborns take their family colour from the parent they bet like, and a sprout. */
export function look(key) {
  if (LOOKS[key]) return LOOKS[key];
  const parent = LOOKS[AIS[key]?.voiceOf];
  return { tint: parent?.tint || [180, 200, 190], head: HEADS[hash(key) % HEADS.length], sprout: true };
}
export const tintOf = key => 'rgb(' + look(key).tint.join(' ') + ')';

/** st: { speaking, mood: 'happy' | 'sheepish' | 'against', dim }. */
// Head and shoulders at (0,0) = centre of the head, radius 34 before scaling.
export function person(ctx, key, t, st) {
  const rr = (x, y, w, h, q) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, q); };
  const c = look(key), [tr, tg, tb] = c.tint, r = 34;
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
  const badge = { slipsScaled: '%', rebornScaled: '%', rebornPlus: '+', ladderTwo: '2' }[key];
  if (badge) { ctx.fillStyle = rim(0.85); ctx.beginPath(); ctx.arc(-34, 92, 11, 0, 7); ctx.fill(); ctx.fillStyle = '#111'; ctx.font = `700 14px ${SANS}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(badge, -34, 93); }
  // The ladders: a small ladder on the chest.
  if (key === 'ladder' || key === 'ladderTwo') { ctx.strokeStyle = rim(0.7); ctx.lineWidth = 2; ctx.beginPath(); for (const x of [22, 38]) { ctx.moveTo(x, 72); ctx.lineTo(x, 116); } for (const y of [80, 90, 100, 110]) { ctx.moveTo(22, y); ctx.lineTo(38, y); } ctx.stroke(); }
  // Early Goal: a stopwatch on the chest. Live Goal: a LIVE tag with a blinking light.
  if (key === 'earlyGoal') { ctx.strokeStyle = rim(0.8); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(30, 96, 13, 0, 7); ctx.moveTo(30, 83); ctx.lineTo(30, 77); ctx.moveTo(30, 96); ctx.lineTo(30 + Math.sin(t) * 9, 96 - Math.cos(t) * 9); ctx.stroke(); }
  if (key === 'liveGoal') { ctx.fillStyle = rim(0.85); rr(8, 86, 46, 17, 4); ctx.fill(); ctx.fillStyle = `rgba(200,30,40,${0.45 + 0.55 * Math.abs(Math.sin(t * 2.5))})`; ctx.beginPath(); ctx.arc(16, 94.5, 3.5, 0, 7); ctx.fill(); ctx.fillStyle = '#111'; ctx.font = `700 11px ${SANS}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText('LIVE', 23, 95); }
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
  // The Alchemist: a pointed hood and a vial on a string.
  if (key === 'alchemist') { ctx.fillStyle = '#25222c'; ctx.beginPath(); ctx.moveTo(-r - 3, 4); ctx.quadraticCurveTo(-r, -r - 12, 6, -r - 30); ctx.quadraticCurveTo(r + 2, -r - 6, r + 3, 4); ctx.quadraticCurveTo(r - 6, -r + 4, 0, -r + 4); ctx.quadraticCurveTo(-r + 6, -r + 4, -r - 3, 4); ctx.fill(); ctx.strokeStyle = rim(0.6); ctx.lineWidth = 1.6; ctx.stroke(); }
  // The Comeback: a headband with loose ends. It is only half-time.
  if (key === 'comeback') { ctx.fillStyle = rim(0.8); rr(-r, -22, r * 2, 9, 3); ctx.fill(); ctx.strokeStyle = rim(0.8); ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(r - 2, -18); ctx.quadraticCurveTo(r + 14, -18, r + 16 + Math.sin(t * 2.4) * 2, -4); ctx.moveTo(r - 2, -18); ctx.quadraticCurveTo(r + 10, -10, r + 8 + Math.sin(t * 2.4 + 1) * 2, 6); ctx.stroke(); }
  // RATIONMEAL: neat parted hair and a pencil behind the ear. Newborns: a sprout.
  if (key === 'rationmeal') { ctx.fillStyle = '#26262b'; ctx.beginPath(); ctx.moveTo(-r - 1, -8); ctx.quadraticCurveTo(-r, -r - 8, 4, -r - 5); ctx.quadraticCurveTo(r + 2, -r - 4, r + 1, -10); ctx.quadraticCurveTo(8, -r + 10, -8, -r + 8); ctx.quadraticCurveTo(-22, -r + 12, -r - 1, -8); ctx.fill();
    ctx.save(); ctx.translate(r + 1, -8); ctx.rotate(-0.45); ctx.fillStyle = rim(0.85); rr(-3, -20, 5, 30, 1); ctx.fill(); ctx.fillStyle = '#eee'; ctx.beginPath(); ctx.moveTo(-3, 10); ctx.lineTo(2, 10); ctx.lineTo(-0.5, 16); ctx.fill(); ctx.restore(); }
  if (c.sprout) { ctx.strokeStyle = rim(0.9); ctx.lineWidth = 2.4; ctx.beginPath(); ctx.moveTo(0, -r); ctx.quadraticCurveTo(2, -r - 10, 0, -r - 16); ctx.stroke(); ctx.fillStyle = rim(0.9); for (const d of [-1, 1]) { ctx.beginPath(); ctx.ellipse(d * 8, -r - 18, 8, 4, d * -0.5, 0, 7); ctx.fill(); } }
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
  if (key === 'rationmeal') { ctx.strokeStyle = 'rgba(230,240,232,0.75)'; ctx.lineWidth = 1.5; for (const x of [-11, 11]) { rr(x - 8, eyeY - 6, 16, 12, 6); ctx.stroke(); } }
  // Muted: tape over the mouth.
  if (st.muted) { ctx.save(); ctx.rotate(-0.12); ctx.fillStyle = `rgba(242,107,107,${0.85 * st.muted})`; rr(-24, my - 7, 48, 13, 2); ctx.fill(); ctx.restore(); }
  ctx.restore();
  ctx.restore();
}
