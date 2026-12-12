// The sound of an interview, made live in the browser: a murmuring press room, camera shutters, the
// reporter and a voice of its own for every character (wordless, in time with the captions), applause after a win.
const KEY = 'abm-interview-muted';
export const isMuted = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
export function saveMuted(on) { try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* private window: not remembered */ } }

const hash = s => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
/** Pitch and colour of a speaker's voice; the same character always sounds the same. */
export function voiceOf(who) {
  if (who === 'press') return { pitch: 205, formant: 1500, wave: 'triangle', level: 0.1 };
  const h = hash(who);
  return { pitch: 88 + (h % 11) * 13, formant: 620 + (h >> 4) % 7 * 140, wave: ['sawtooth', 'square', 'triangle'][(h >> 8) % 3], level: 0.17 };
}
/** Which letters make a sound: the first of a word and every third one after it. */
export function speaks(text, i) {
  if (!/[\p{L}\d]/u.test(text[i] || '')) return false;
  let start = i; while (start > 0 && /[\p{L}\d]/u.test(text[start - 1])) start--;
  return (i - start) % 3 === 0;
}

export function createSound(muted) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  const ac = new Ctx(), out = ac.createGain(), squash = ac.createDynamicsCompressor();
  out.gain.value = muted ? 0 : 0.9; out.connect(squash); squash.connect(ac.destination);
  const noise = ac.createBuffer(1, ac.sampleRate * 3, ac.sampleRate), d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

  const gain = (value, to = out) => { const g = ac.createGain(); g.gain.value = value; g.connect(to); return g; };
  const filter = (type, f, q, to) => { const b = ac.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; };
  // The room: low chatter that swells and falls.
  const room = gain(0), swell = ac.createOscillator(), depth = gain(0.012, room.gain), hum = ac.createBufferSource();
  swell.frequency.value = 0.23; swell.connect(depth); swell.start();
  hum.buffer = noise; hum.loop = true; hum.connect(filter('bandpass', 420, 0.8, room)); hum.start();
  room.gain.setTargetAtTime(0.035, ac.currentTime, 0.6);

  function burst(at, length, type, f, level) {
    const s = ac.createBufferSource(), g = gain(0); s.buffer = noise;
    s.connect(filter(type, f, 0.9, g));
    g.gain.setValueAtTime(level, at); g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    s.start(at, Math.random() * 2, length + 0.02);
  }
  function tone(at, f, length, level) {
    const o = ac.createOscillator(), g = gain(0); o.type = 'triangle'; o.frequency.value = f; o.connect(g);
    g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(level, at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    o.start(at); o.stop(at + length + 0.02);
  }
  return {
    sting(good) { const t = ac.currentTime; (good ? [392, 523.25, 659.25] : [392, 349.23, 293.66]).forEach((f, i) => tone(t + i * 0.13, f, 0.5, 0.09)); },
    shutter() { const t = ac.currentTime; burst(t, 0.03, 'highpass', 3200, 0.2); burst(t + 0.07, 0.045, 'highpass', 2300, 0.15); },
    /** One syllable. Rises at the end of a question. */
    say(who, text, i) {
      if (!speaks(text, i)) return;
      const v = voiceOf(who), t = ac.currentTime, lift = /\?\s*$/.test(text) ? Math.max(0, i / text.length - 0.75) * 1.2 : -0.12 * (i / text.length);
      const f = v.pitch * (1 + lift + ((text.charCodeAt(i) * 7 + i) % 9 - 4) * 0.022), o = ac.createOscillator(), g = gain(0);
      o.type = v.wave; o.frequency.setValueAtTime(f * 1.06, t); o.frequency.linearRampToValueAtTime(f * 0.95, t + 0.085);
      o.connect(filter('lowpass', v.formant * (1 + (text.charCodeAt(i) % 5) * 0.16), 4, g));
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v.level, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
      o.start(t); o.stop(t + 0.12);
    },
    applause() { const t = ac.currentTime; for (let i = 0; i < 130; i++) { const at = Math.random() ** 1.5 * 3; burst(t + at, 0.025, 'bandpass', 1100 + Math.random() * 1400, 0.11 * (1 - at / 3.4)); } },
    mute(on) { out.gain.setTargetAtTime(on ? 0 : 0.9, ac.currentTime, 0.03); },
    pause() { ac.suspend().catch(() => {}); },
    resume() { ac.resume().catch(() => {}); },
    close() { ac.close().catch(() => {}); }
  };
}
