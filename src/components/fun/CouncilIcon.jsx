import React, { useId } from 'react';

// The council's badge: the round table seen from above at night. Twelve lit seats, the Chair's at the top,
// and on the table the light of the one bet they agreed on.
const SEATS = Array.from({ length: 12 }, (_, i) => i * 30);

export default function CouncilIcon({ size = 48 }) {
  const id = useId().replace(/:/g, '');
  return <svg className="council-icon" width={size} height={size} viewBox="0 0 96 96" aria-hidden="true">
    <defs>
      <radialGradient id={id + 'bg'} cx="50%" cy="42%" r="62%"><stop offset="0" stopColor="#4a3a6e" /><stop offset=".6" stopColor="#231c3d" /><stop offset="1" stopColor="#0f0d1e" /></radialGradient>
      <radialGradient id={id + 'table'} cx="50%" cy="50%" r="50%"><stop offset="0" stopColor="#ffe9b8" /><stop offset=".35" stopColor="#e8b04b" /><stop offset="1" stopColor="#6b4413" /></radialGradient>
      <radialGradient id={id + 'glow'} cx="50%" cy="50%" r="50%"><stop offset="0" stopColor="#ffc95e" stopOpacity=".55" /><stop offset="1" stopColor="#ffc95e" stopOpacity="0" /></radialGradient>
    </defs>
    <circle cx="48" cy="48" r="48" fill={`url(#${id}bg)`} />
    <circle cx="48" cy="48" r="40" fill={`url(#${id}glow)`} />
    {SEATS.map(a => a === 0
      ? <path key={a} d="M39 17 V8.5 L43.5 12 L48 6 L52.5 12 L57 8.5 V17 Z" fill="#fff4d6" />
      : <rect key={a} x="43.5" y="10.5" width="9" height="7" rx="3" transform={`rotate(${a} 48 48)`} fill="#b9a4ee" opacity={0.95 - Math.abs(180 - a) / 180 * 0.25} />)}
    <circle cx="48" cy="48" r="24.5" fill={`url(#${id}table)`} stroke="#ffe0a0" strokeOpacity=".7" strokeWidth="1.5" />
    <path d="M48 33.5 L51.6 44.4 L62.5 48 L51.6 51.6 L48 62.5 L44.4 51.6 L33.5 48 L44.4 44.4 Z" fill="#231c3d" />
  </svg>;
}
