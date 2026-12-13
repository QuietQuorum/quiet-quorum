import React, { useId } from 'react';

// The exam room's badge: a flask with something glowing in it.
export default function LabIcon({ size = 48 }) {
  const id = useId().replace(/:/g, '');
  return <svg className="council-icon" width={size} height={size} viewBox="0 0 96 96" aria-hidden="true">
    <defs><radialGradient id={id + 'bg'} cx="50%" cy="60%" r="65%"><stop offset="0" stopColor="#5b3a72" /><stop offset=".6" stopColor="#2c1d3c" /><stop offset="1" stopColor="#120c1b" /></radialGradient>
      <linearGradient id={id + 'mix'} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f0c8ff" /><stop offset="1" stopColor="#b061dc" /></linearGradient></defs>
    <circle cx="48" cy="48" r="48" fill={`url(#${id}bg)`} />
    <path d="M33 58 H63 L70 70 Q73 77 65 77 H31 Q23 77 26 70 Z" fill={`url(#${id}mix)`} />
    <path d="M40 20 H56 M42.5 20 V42 L25 70 Q21.500 79 31 79 H65 Q74.500 79 71 70 L53.500 42 V20" fill="none" stroke="#f3e6fb" strokeWidth="3.500" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="43" cy="66" r="3" fill="#fff" opacity=".8" /><circle cx="54" cy="70" r="2" fill="#fff" opacity=".7" /><circle cx="50" cy="50" r="2.500" fill="#f0c8ff" />
  </svg>;
}
