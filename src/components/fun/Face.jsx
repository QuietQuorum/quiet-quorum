import React, { useEffect, useRef } from 'react';
import { look, person } from '../../services/portrait';

/** A character's face in a circle (the same people as in the council films). */
export default function Face({ who, size = 40, mood, className = '' }) {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current, px = Math.round(size * Math.min(3, window.devicePixelRatio || 1)), [r, g, b] = look(who).tint;
    c.width = px; c.height = px;
    const ctx = c.getContext('2d');
    const bg = ctx.createLinearGradient(0, 0, 0, px);
    bg.addColorStop(0, `rgb(${r * 0.42 | 0},${g * 0.42 | 0},${b * 0.46 | 0})`); bg.addColorStop(1, `rgb(${r * 0.2 | 0},${g * 0.2 | 0},${b * 0.24 | 0})`);
    ctx.fillStyle = bg; ctx.fillRect(0, 0, px, px);
    ctx.translate(px / 2, px * 0.54); ctx.scale(px / 112, px / 112);
    person(ctx, who, 0.9, { mood });
  }, [who, size, mood]);
  return <canvas ref={ref} className={'face ' + className} style={{ width: size, height: size }} aria-hidden="true" />;
}
