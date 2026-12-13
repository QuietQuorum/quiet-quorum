import React, { useId } from 'react';

// The group pictures the AIs vote on. Night colours, one light in each.
const ART = {
  lamp: [['#5b3b2a', '#1d1420'], <><path d="M30 46 L38 24 H58 L66 46 Z" fill="#ffd27a" /><path d="M24 78 L30 46 H66 L72 78 Z" fill="#ffd27a" opacity=".22" /><path d="M48 46 V74" stroke="#f3e2c4" strokeWidth="3" /><rect x="36" y="73" width="24" height="5" rx="2.5" fill="#f3e2c4" /></>],
  pitch: [['#1f6b4a', '#0a2a2b'], <><path d="M14 72 L30 40 H66 L82 72 Z" fill="#2f9a66" /><path d="M48 40 V72 M22 56 H74" stroke="#d6f5e3" strokeWidth="1.8" opacity=".75" /><ellipse cx="48" cy="56" rx="10" ry="5" fill="none" stroke="#d6f5e3" strokeWidth="1.8" /><circle cx="68" cy="24" r="8" fill="#fff3c9" /></>],
  cards: [['#7a2c48', '#250f24'], <><rect x="26" y="28" width="26" height="38" rx="4" fill="#e9dcf7" transform="rotate(-14 39 47)" /><rect x="43" y="28" width="26" height="38" rx="4" fill="#fff8ea" transform="rotate(10 56 47)" /><path d="M57 38 L63.5 47 L57 56 L50.5 47 Z" fill="#c9385b" transform="rotate(10 57 47)" /></>],
  parachute: [['#3b6ea5', '#15233f'], <><path d="M20 46 A28 27 0 0 1 76 46 Q69 40 62 46 Q55 40 48 46 Q41 40 34 46 Q27 40 20 46 Z" fill="#ffb169" /><path d="M20 46 L48 73 L76 46 M34 46 L48 73 L62 46" fill="none" stroke="#f0e4d4" strokeWidth="1.6" /><circle cx="48" cy="76" r="5.5" fill="#f0e4d4" /></>],
  trapdoor: [['#57504a', '#17151a'], <><path d="M22 50 H74 L66 72 H30 Z" fill="#08070a" /><path d="M22 50 L27 24 H69 L74 50 Z" fill="#b57b45" /><path d="M39 24 L37 50 M57 24 L59 50" stroke="#6e4522" strokeWidth="2" /><circle cx="48" cy="42" r="3.5" fill="none" stroke="#ffe0a8" strokeWidth="2" /><circle cx="42" cy="61" r="2" fill="#ffd27a" /><circle cx="54" cy="61" r="2" fill="#ffd27a" /></>],
  thread: [['#6b4a86', '#1d1530'], <><path d="M48 12 V46" stroke="#f0e4ff" strokeWidth="1.6" /><path d="M48 46 Q56 46 56 53" fill="none" stroke="#f0e4ff" strokeWidth="2.4" /><circle cx="48" cy="62" r="15" fill="#ffb1a1" /><path d="M41 59 v.1 M55 59 v.1" stroke="#3a1830" strokeWidth="4.4" strokeLinecap="round" /><path d="M42 69 Q48 64.5 54 69" fill="none" stroke="#3a1830" strokeWidth="2.4" strokeLinecap="round" /></>],
  cup: [['#8a6320', '#2a1a10'], <><path d="M33 24 H63 V38 A15 17 0 0 1 33 38 Z" fill="#ffd874" /><path d="M33 29 H24 Q24 43 36 45 M63 29 H72 Q72 43 60 45" fill="none" stroke="#ffd874" strokeWidth="3.4" /><path d="M45 54 H51 V65 H45 Z" fill="#e5b24a" /><rect x="35" y="65" width="26" height="8" rx="2" fill="#ffd874" /></>],
  summit: [['#4d7fb8', '#1a2547'], <><path d="M12 74 L42 30 L56 50 L64 40 L84 74 Z" fill="#2c3b63" /><path d="M42 30 L33 43.5 L40 41 L44 46 L50 41.5 Z" fill="#f4f8ff" /><path d="M42 30 V15 L55 20 L42 25" fill="#ffb84d" stroke="#f4f8ff" strokeWidth="1.8" /></>],
  crown: [['#5a2f7a', '#1c0f2e'], <><path d="M22 66 L18 34 L35 48 L48 26 L61 48 L78 34 L74 66 Z" fill="#ffcf5c" /><rect x="22" y="68" width="52" height="6" rx="2" fill="#f0b23a" /><circle cx="48" cy="57" r="4.5" fill="#c24b8a" /></>],
  ladder: [['#2f6d72', '#10262f'], <><path d="M36 82 L42 18 M60 82 L54 18" stroke="#ffe0a0" strokeWidth="4" strokeLinecap="round" /><path d="M38 70 H58 M39.5 57 H56.5 M41 44 H55 M42 31 H54" stroke="#ffe0a0" strokeWidth="3.4" /></>],
  sunrise: [['#c2603f', '#3a1a3d'], <><circle cx="48" cy="58" r="17" fill="#ffd874" /><path d="M48 30 V22 M28 38 L22 32 M68 38 L74 32 M20 56 H13 M76 56 H83" stroke="#ffd874" strokeWidth="3.4" strokeLinecap="round" /><path d="M0 60 H96 V96 H0 Z" fill="#2b1433" /><path d="M36 68 H60 M41 76 H55" stroke="#ffb169" strokeWidth="2.6" strokeLinecap="round" /></>],
  rocket: [['#34508f', '#121733'], <g transform="rotate(38 48 48)"><path d="M48 16 Q62 32 58 60 H38 Q34 32 48 16 Z" fill="#f1f4ff" /><circle cx="48" cy="40" r="5.5" fill="#4d7fd0" /><path d="M38 48 L28 64 L38 60 Z M58 48 L68 64 L58 60 Z" fill="#ff8f6b" /><path d="M42 62 L48 82 L54 62 Z" fill="#ffd06b" /></g>],
};

export default function GroupIcon({ picture, size = 48 }) {
  const id = useId().replace(/:/g, ''), [colours, art] = ART[picture];
  return <svg className="council-icon" width={size} height={size} viewBox="0 0 96 96" aria-hidden="true">
    <defs><radialGradient id={id} cx="50%" cy="38%" r="68%"><stop offset="0" stopColor={colours[0]} /><stop offset="1" stopColor={colours[1]} /></radialGradient></defs>
    <circle cx="48" cy="48" r="48" fill={`url(#${id})`} />{art}
  </svg>;
}
export const hasArt = picture => Boolean(ART[picture]);
