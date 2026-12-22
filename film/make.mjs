// The council's weekly film, made with no one at the keyboard (see .github/workflows/council-film.yml).
//
//   COUNCIL_CODE=... node film/make.mjs --council council.enc.json --films <dir> [--check] [--week 2026-11-30] [--width 1280] [--plain out.mp4]
//
// Decrypts the council data, picks the week that is due (its ticket has settled and it has no film yet),
// renders the film, encrypts it with the same key as council.enc.json and records it in <dir>/films.json.
// The film is never written unencrypted except to the temp folder (or --plain, for a local preview).
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { decrypt, deriveKey } from '../server/pages/vault.js';
import { buildFilm, filmDue } from './script.js';
import { buildAwardsFilm } from './awards.js';
import { timeline, video } from './render.mjs';
import { soundtrack } from './sound.mjs';

const arg = (name, fallback = null) => { const i = process.argv.indexOf('--' + name); return i < 0 ? fallback : (process.argv[i + 1] ?? true); };
const flag = name => process.argv.includes('--' + name);
const output = (k, v) => { if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, k + '=' + v + '\n'); };
const KEEP = 6; // films kept on the branch

const code = process.env.COUNCIL_CODE || '';
if (code.length < 12) { console.log('COUNCIL_CODE is not set: no film.'); output('due', ''); process.exit(0); }
const box = JSON.parse(fs.readFileSync(arg('council'), 'utf8'));
const key = deriveKey(code, box.salt);
const data = decrypt(key, box);
if (arg('extra')) Object.assign(data, JSON.parse(fs.readFileSync(arg('extra'), 'utf8'))); // local previews only

const dir = arg('films', 'films');
fs.mkdirSync(dir, { recursive: true });
const manifestFile = path.join(dir, 'films.json');
const manifest = fs.existsSync(manifestFile) ? JSON.parse(fs.readFileSync(manifestFile, 'utf8')) : { films: [] };
const due = arg('week') ? { week: arg('week'), cut: arg('cut', 'final') } : filmDue(data, manifest.films);
const week = due?.week;
output('due', week || ''); output('cut', due?.cut || '');
if (!week) { console.log('No film due.'); process.exit(0); }
console.log('Film due for the week of ' + week + ' (' + due.cut + ' cut)');
if (flag('check')) process.exit(0);

const night = week === 'awards' ? data.awards : (data.seasonAwards || []).find(a => a.id === week);
const film = night ? buildAwardsFilm(night, night.names, { season: night.season }) : buildFilm(data, week);
const forGood = f => f.week === 'awards' || String(f.week).startsWith('season-');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'council-film-'));
try {
  const tl = await timeline(film);
  console.log('Length ' + tl.duration.toFixed(1) + ' s, ' + tl.beats.length + ' beats');
  soundtrack(tl, path.join(tmp, 'sound.wav'));
  const mp4 = path.join(tmp, 'film.mp4');
  await video(film, mp4, { width: Number(arg('width', 1280)), sound: path.join(tmp, 'sound.wav') });
  const plain = fs.readFileSync(mp4);
  if (arg('plain')) fs.copyFileSync(mp4, arg('plain'));
  // iv (12 bytes) + ciphertext + tag (16 bytes), AES-256-GCM with the council key.
  const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const sealed = Buffer.concat([iv, cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
  const file = 'film-' + week + '-' + due.cut + '.bin';   // a new name per cut, so no cache serves the old one
  fs.writeFileSync(path.join(dir, file), sealed);
  const heldAt = data.council?.meetings?.find(m => m.week === week)?.heldAt || null;
  manifest.films = [{ week, cut: due.cut, heldAt, file, bytes: sealed.length, seconds: Math.round(tl.duration), salt: box.salt, at: new Date().toISOString() },
    ...manifest.films.filter(f => f.week !== week)].filter((f, i, all) => forGood(f) || all.filter(x => !forGood(x)).indexOf(f) < KEEP);   // awards films are kept for good
  for (const f of fs.readdirSync(dir)) if (/^film-.*\.bin$/.test(f) && !manifest.films.some(x => x.file === f)) fs.rmSync(path.join(dir, f));
  fs.writeFileSync(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
  console.log('Film ready: ' + file + ' (' + (sealed.length / 1e6).toFixed(1) + ' MB)');
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
