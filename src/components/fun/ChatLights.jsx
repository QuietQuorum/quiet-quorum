import React, { useEffect, useRef } from 'react';
import { look } from '../../services/portrait';
import { reduced } from '../../services/motion';

// The moving light behind the chats: soft glows in the colours of whoever is in the open chat, and a field of
// small lamps that lean away from the pointer, sway when the conversation scrolls and pass on a wave when someone
// writes or the owner clicks. Only the chats use it.

const GAP = 34, WAVE = 620, WAVES = 6;
const COUNCIL = [[232, 176, 75], [120, 96, 210], [64, 120, 190]], NIGHT = [[58, 120, 190], [96, 84, 190], [40, 140, 150]];

/** Stronger colour than the face uses, turned a little per AI so that relatives do not look the same. */
function glow([r, g, b], turn = 0) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min || 1;
  const base = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const h = (base * 60 + turn + 360) % 360, f = n => { const k = (n + h / 30) % 12; return Math.round(255 * (0.55 - 0.65 * 0.45 * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
  return [f(0), f(8), f(4)];
}
const turnOf = key => [...key].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9973, 7) % 40 - 20;
function coloursOf(chat) {
  if (!chat) return NIGHT;
  if (chat.icon === 'council') return COUNCIL;
  if (chat.kind === 'private') { const t = look(chat.who).tint, turn = turnOf(chat.who); return [glow(t, turn), glow(t, turn + 45), glow(t, turn - 50)]; }
  const keys = chat.members.slice(0, 3);
  return keys.length ? [0, 1, 2].map(i => glow(look(keys[i % keys.length]).tint, turnOf(keys[i % keys.length]) + i * 25)) : NIGHT;
}

/**
 * chat: the open chat. hovered: a ref with the chat under the pointer in the list (its colours show for as long as it is there).
 * last: the newest message; a new one sends a wave from its side of the conversation. frame: the messenger, whose edge follows the light.
 */
export default function ChatLights({ chat, hovered, last, frame }) {
  const soft = useRef(null), lamps = useRef(null), now = useRef({}), api = useRef(null);
  now.current = { chat, hovered };

  useEffect(() => {
    const a = soft.current, b = lamps.current, host = a.parentElement, actx = a.getContext('2d'), bctx = b.getContext('2d'), still = reduced();
    const pointer = { x: 0, y: 0, tx: 0, ty: 0, on: 0, want: 0 }, waves = [];
    let w = 0, h = 0, raf = 0, before = 0, drawn = 0, time = 40, sway = 0, colours = coloursOf(now.current.chat).map(c => [...c]), awake = 0;
    const size = () => {
      w = host.clientWidth; h = host.clientHeight; if (!w || !h) return;
      const px = Math.min(1.5, window.devicePixelRatio || 1);
      // The glows are drawn tiny and stretched: soft by themselves, and almost free.
      a.width = Math.max(1, Math.round(w / 10)); a.height = Math.max(1, Math.round(h / 10)); b.width = Math.round(w * px); b.height = Math.round(h * px);
      bctx.setTransform(px, 0, 0, px, 0, 0);
      if (!pointer.want) { pointer.x = pointer.tx = w * 0.7; pointer.y = pointer.ty = h * 0.2; }
      paint();
    };
    const spot = (x, y, r, c, alpha) => {
      const g = actx.createRadialGradient(x, y, 0, x, y, r), rgb = c.map(Math.round).join(',');
      g.addColorStop(0, `rgba(${rgb},${alpha})`); g.addColorStop(0.45, `rgba(${rgb},${alpha * 0.42})`); g.addColorStop(1, `rgba(${rgb},0)`);
      actx.fillStyle = g; actx.fillRect(0, 0, a.width, a.height);
    };
    function paint() {
      const W = a.width, H = a.height, big = Math.max(W, H), t = time, [c1, c2, c3] = colours;
      actx.globalCompositeOperation = 'source-over'; actx.fillStyle = '#0b0f16'; actx.fillRect(0, 0, W, H);
      actx.globalCompositeOperation = 'lighter';
      spot(W * (0.08 + 0.1 * Math.sin(t * 0.11)), H * (0.12 + 0.16 * Math.cos(t * 0.13)), big * 0.5, c1, 0.62);
      spot(W * (0.95 + 0.07 * Math.sin(t * 0.09 + 2)), H * (0.4 + 0.3 * Math.sin(t * 0.12 + 1)), big * 0.46, c2, 0.55);
      spot(W * (0.5 + 0.3 * Math.sin(t * 0.07 + 4)), H * (1.02 + 0.08 * Math.cos(t * 0.1)), big * 0.48, c3, 0.5);
      if (pointer.on > 0.01) spot(pointer.x / w * W, pointer.y / h * H, big * 0.2, c1, 0.5 * pointer.on);

      bctx.clearRect(0, 0, w, h);
      const lamp = 'rgb(' + c1.map(v => Math.round(v * 0.45 + 140)).join(' ') + ')', ox = (w % GAP) / 2, oy = (h % GAP) / 2;
      for (let y = oy; y < h + GAP; y += GAP) for (let x = ox; x < w + GAP; x += GAP) {
        let dx = Math.sin(y * 0.012 + t * 0.5) * sway, dy = -sway * 0.8, light = 0.19 + 0.11 * Math.sin(x * 0.008 + t * 0.6) * Math.cos(y * 0.011 - t * 0.45), fill = lamp;
        const px = x - pointer.x, py = y - pointer.y, d2 = px * px + py * py;
        if (d2 < 48000 && pointer.on > 0.01) { const d = Math.sqrt(d2) || 1, f = Math.exp(-d2 / 13000) * pointer.on; dx += px / d * f * 17; dy += py / d * f * 17; light += f * 0.62; }
        for (const v of waves) {
          const qx = x - v.x, qy = y - v.y, d = Math.sqrt(qx * qx + qy * qy) || 1, off = (d - v.r) / 58;
          if (off < -2.4 || off > 2.4) continue;
          const f = Math.exp(-off * off) * v.power; dx += qx / d * f * 20; dy += qy / d * f * 20; light += f * 0.75; if (f > 0.12) fill = v.colour;
        }
        light = Math.min(0.95, light); if (light < 0.03) continue;
        const r = 1 + light * 1.7; bctx.globalAlpha = light; bctx.fillStyle = fill; bctx.beginPath(); bctx.arc(x + dx, y + dy, r, 0, 6.283); bctx.fill();
      }
      bctx.globalAlpha = 1;
    }
    function step(at) {
      raf = requestAnimationFrame(step);
      const busy = waves.length || Math.abs(sway) > 0.2 || at < awake;
      if (!w || at - drawn < (busy ? 15 : 32)) return;      // half the frames while nothing happens
      const dt = Math.min(0.05, (at - before) / 1000 || 0.016); before = drawn = at; time += dt;
      const ease = k => 1 - Math.exp(-dt * k), target = coloursOf(now.current.hovered?.current || now.current.chat);
      colours.forEach((c, i) => c.forEach((v, j) => { c[j] = v + (target[i][j] - v) * ease(3.2); }));
      pointer.x += (pointer.tx - pointer.x) * ease(9); pointer.y += (pointer.ty - pointer.y) * ease(9); pointer.on += (pointer.want - pointer.on) * ease(5);
      sway *= Math.exp(-dt * 5);
      for (let i = waves.length - 1; i >= 0; i--) { const v = waves[i]; v.r += WAVE * dt; v.power = v.full * Math.max(0, 1 - v.r / v.reach); if (v.power <= 0.01) waves.splice(i, 1); }
      paint();
    }
    const wave = (x, y, full, colour) => { if (still) return; if (waves.length >= WAVES) waves.shift(); waves.push({ x, y, r: 0, full, power: full, reach: Math.max(w, h) * 0.95, colour: 'rgb(' + colour.map(Math.round).join(' ') + ')' }); };
    const local = e => { const r = host.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const move = e => {
      [pointer.tx, pointer.ty] = local(e); pointer.want = 1; awake = performance.now() + 700;
      const f = frame?.current; if (f && e.pointerType === 'mouse') { const r = f.getBoundingClientRect(); f.style.setProperty('--lx', e.clientX - r.left + 'px'); f.style.setProperty('--ly', e.clientY - r.top + 'px'); }
    };
    const leave = () => { pointer.want = 0; };
    const down = e => { move(e); if (!pointer.on) { pointer.x = pointer.tx; pointer.y = pointer.ty; } wave(pointer.tx, pointer.ty, e.target.closest?.('.tg') ? 0.85 : 1, colours[1]); };
    const up = e => { if (e.pointerType !== 'mouse') leave(); };
    const tops = new WeakMap();
    const scrolled = e => { const s = e.target; if (!s.classList?.contains('tg-thread') && !s.classList?.contains('tg-scroll')) return; const was = tops.get(s); tops.set(s, s.scrollTop); if (was !== undefined) { sway = Math.max(-16, Math.min(16, sway + (s.scrollTop - was) * 0.07)); } };

    api.current = { said: (key, own) => wave(own ? w * 0.82 : w * 0.45, h * 0.86, 0.9, key === 'you' ? [122, 184, 245] : key === 'chair' ? COUNCIL[0] : glow(look(key).tint, turnOf(key))), still: () => { if (still) { colours = coloursOf(now.current.chat).map(c => [...c]); paint(); } } };
    const watch = new ResizeObserver(size); watch.observe(host); size();
    if (!still) {
      window.addEventListener('pointermove', move, { passive: true }); window.addEventListener('pointerdown', down, { passive: true }); window.addEventListener('pointerup', up, { passive: true }); window.addEventListener('pointercancel', leave);
      document.documentElement.addEventListener('pointerleave', leave); document.addEventListener('scroll', scrolled, { capture: true, passive: true });
      raf = requestAnimationFrame(step);
    }
    return () => {
      cancelAnimationFrame(raf); watch.disconnect(); api.current = null;
      window.removeEventListener('pointermove', move); window.removeEventListener('pointerdown', down); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', leave);
      document.documentElement.removeEventListener('pointerleave', leave); document.removeEventListener('scroll', scrolled, { capture: true });
    };
  }, [frame]);

  // A new message in the open chat sends a wave; opening another chat does not.
  const seen = useRef({ chat: chat?.id, at: last?.at || 0 });
  useEffect(() => {
    const was = seen.current; seen.current = { chat: chat?.id, at: Math.max(last?.at || 0, was.chat === chat?.id ? was.at : 0) };
    if (was.chat !== chat?.id) api.current?.still(); else if (last && last.at > was.at) api.current?.said(last.who, last.who === 'you');
  }, [chat?.id, last?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div className="tg-lights" aria-hidden="true"><canvas ref={soft} /><canvas ref={lamps} /></div>;
}
