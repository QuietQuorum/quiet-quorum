// The film's soundtrack, synthesised from the beat timeline (no audio files needed).
import fs from 'node:fs';

/** Writes a 48 kHz stereo WAV for this timeline ({ duration, beats } from render.mjs timeline()). */
export function soundtrack({ duration, beats }, outFile) {
  const SR = 48000, DUR = Math.ceil(duration + 1), N = SR * DUR;
  const L = new Float32Array(N), R = new Float32Array(N);
  let seed = 11; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) * 2 - 1;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const add = (i, v, pan = 0) => { if (i >= 0 && i < N) { L[i] += v * (1 - pan); R[i] += v * (1 + pan); } };
  const at = s => Math.floor(s * SR);
  const won = beats.find(b => b.type === 'won')?.start ?? Infinity, outro = beats.find(b => b.type === 'outro')?.start ?? duration;

  // Pad: D minor, brightening to D major when the ticket wins.
  for (let i = 0; i < N; i++) {
    const t = i / SR, bright = clamp((t - won) / 1.5, 0, 1) * clamp((outro + 2 - t) / 2, 0, 1);
    const lvl = 0.05 * clamp(t / 3, 0, 1) * clamp((DUR - t) / 3, 0, 1) * (1 + 0.6 * bright);
    let v = 0;
    const third = 174.61 + (185.0 - 174.61) * bright; // F -> F#
    for (const [f, a] of [[73.42, 1], [110, 0.5], [146.83, 0.35], [third, 0.22], [220, 0.15], [293.66, 0.06 + 0.06 * bright]]) {
      v += a * Math.sin(2 * Math.PI * f * t * (1 + 0.002 * Math.sin(t * 0.13 + f))) * (0.75 + 0.25 * Math.sin(2 * Math.PI * (0.07 + f / 4000) * t));
    }
    add(i, v * lvl, 0.12 * Math.sin(t * 0.25));
  }
  // A soft pulse under the debate.
  for (let b = 4.6; b < outro; b += 0.667) {
    const s0 = at(b);
    for (let k = 0; k < SR * 0.3; k++) { const t = k / SR; add(s0 + k, 0.16 * Math.sin(2 * Math.PI * (45 + 55 * Math.exp(-t * 35)) * t) * Math.exp(-t * 11)); }
  }
  const blip = (s, f, vol = 0.06, len = 0.18, pan = 0) => { for (let k = 0; k < SR * len; k++) { const t = k / SR; add(at(s) + k, vol * Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 18), pan); } };
  const thud = (s, vol = 0.5) => { for (let k = 0; k < SR * 0.9; k++) { const t = k / SR; add(at(s) + k, vol * Math.sin(2 * Math.PI * (38 + 60 * Math.exp(-t * 20)) * t) * Math.exp(-t * 5) + 0.12 * rnd() * Math.exp(-t * 40)); } };
  const whoosh = (s, len = 0.7, vol = 0.07) => { let lp = 0; for (let k = 0; k < SR * len; k++) { const t = k / SR, e = Math.sin(Math.PI * t / len) ** 2, c = 0.02 + 0.25 * t / len; lp += c * (rnd() - lp); add(at(s) + k, vol * lp * e * 4, (t / len - 0.5) * 0.8); } };
  const ticks = (a, b, rate, vol) => { let s2 = 5; const r2 = () => ((s2 = (s2 * 1103515245 + 12345) >>> 0) / 4294967296); for (let t = a; t < b; t += (1 / rate) * (0.6 + r2() * 0.8)) { const f = 2200 + r2() * 2600; for (let k = 0; k < SR * 0.01; k++) add(at(t) + k, vol * Math.sin(2 * Math.PI * f * k / SR) * Math.exp(-k / SR * 450), r2() - 0.5); } };
  const chord = (s, notes, vol = 0.07, len = 2.2) => notes.forEach((f, j) => { for (let k = 0; k < SR * len; k++) { const t = k / SR; add(at(s + j * 0.07) + k, vol * (Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(4 * Math.PI * f * t)) * Math.exp(-t * 2.2), (j - notes.length / 2) * 0.15); } });
  const buzz = (s, len = 0.6) => { for (let k = 0; k < SR * len; k++) add(at(s) + k, 0.05 * Math.sin(2 * Math.PI * 92 * k / SR) * Math.sin(2 * Math.PI * 97 * k / SR) * Math.exp(-k / SR * 4)); };

  // Intro: decoding ticks and a low hit as the title lands.
  ticks(0.2, 1.6, 26, 0.045); thud(0.6, 0.35); whoosh(0.3, 1.2, 0.06);
  let gavel = false;
  for (const b of beats) {
    if (b.type === 'line') {
      blip(b.start + 0.2, b.who === 'chair' ? 520 : 880, 0.05);
      ticks(b.start + 0.25, b.start + 0.25 + (b.chars || 20) / 46, 20, 0.022);
      if (b.who === 'chair' && !gavel) { gavel = true; thud(b.start + 0.05, 0.3); thud(b.start + 0.32, 0.3); }
    }
    if (b.type === 'mute') { thud(b.start + 0.25, 0.35); for (let k = 0; k < SR * 0.25; k++) add(at(b.start + 0.27) + k, 0.05 * Math.sign(Math.sin(2 * Math.PI * 110 * k / SR)) * Math.exp(-k / SR * 10)); }
    if (b.type === 'pick') { whoosh(b.start - 0.1, 0.7); chord(b.start + 0.2, [587.3, 880], 0.04, 1.5); }
    if (b.type === 'vote') {
      for (let j = 0; j < 10; j++) blip(b.start + 0.32 + j * 0.09, 1200 + j * 60, 0.03, 0.08, (j - 5) * 0.08);
      ticks(b.start + 1.3, b.start + 2.3, 18, 0.02);
      thud(b.start + 2.35, 0.55);
      if (b.verdict === 'CARRIED') chord(b.start + 2.4, [293.66, 440, 587.3], 0.05, 1.8); else buzz(b.start + 2.4);
    }
    if (b.type === 'ticket' || b.type === 'bticket') { whoosh(b.start - 0.1, 0.9, 0.08); ticks(b.start + 0.6, b.start + 1.6, 12, 0.03); }
    if (b.type === 'result') chord(b.start, [1174.7, 1568], 0.045, 1.2);
    if (b.type === 'won') {
      [587.3, 740, 880, 1174.7, 1480].forEach((f, j) => blip(b.start + j * 0.08, f, 0.07, 0.6));
      chord(b.start + 0.45, [293.66, 370, 440, 587.3, 740], 0.06, 3.2); thud(b.start, 0.45);
      let lp = 0; for (let k = 0; k < SR * 2.5; k++) { lp += 0.05 * (rnd() - lp); add(at(b.start + 0.2) + k, 0.25 * lp * Math.exp(-k / SR * 1.4)); } // applause-ish wash
    }
    if (b.type === 'lost') { thud(b.start, 0.5); [440, 415.3, 392, 349.2].forEach((f, j) => blip(b.start + 0.2 + j * 0.22, f, 0.06, 0.7)); chord(b.start + 1.1, [146.83, 174.61, 220], 0.05, 2.4); }
    if (b.type === 'void') { blip(b.start + 0.1, 660, 0.05, 0.4); blip(b.start + 0.35, 660, 0.05, 0.4); }
    if (b.type === 'summary') { whoosh(b.start - 0.1, 0.9, 0.07); ticks(b.start + 0.6, b.start + 2.2, 16, 0.025); chord(b.start + 0.4, [293.66, 440, 659.3], 0.035, 3); }
    if (b.type === 'outro') { thud(b.start + 0.1, 0.5); ticks(b.start + 1, b.start + 2.2, 22, 0.035); }
  }
  // Space, gentle limit, WAV.
  const d = at(0.29);
  for (let i = N - 1; i >= d; i--) { L[i] += 0.2 * R[i - d]; R[i] += 0.2 * L[i - d]; }
  let peak = 0; for (let i = 0; i < N; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  const g = 0.9 / peak, buf = Buffer.alloc(44 + N * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + N * 4, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(N * 4, 40);
  for (let i = 0; i < N; i++) { buf.writeInt16LE(Math.round(Math.tanh(L[i] * g) * 32000), 44 + i * 4); buf.writeInt16LE(Math.round(Math.tanh(R[i] * g) * 32000), 46 + i * 4); }
  fs.writeFileSync(outFile, buf);
}
