// Adds a film to My bets: encrypts the video with a new random key and lists it in my-films.enc.json.
//   NTFY_TOPIC=<topic> node server/scripts/my-film.js <video.mp4> "<title>" <out-dir>
// Then put <out-dir>/<file> on the `my-films` branch and commit my-films.enc.json on main.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { MY_FILMS_FILE, readMyFilms, sealMyFilms } from '../myFilms.js';

const [video, title, outDir] = process.argv.slice(2);
if (!video || !title || !outDir) { console.error('Usage: node server/scripts/my-film.js <video.mp4> "<title>" <out-dir>'); process.exit(1); }
const key = crypto.randomBytes(32), iv = crypto.randomBytes(12);
const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
const sealed = Buffer.concat([iv, cipher.update(fs.readFileSync(video)), cipher.final(), cipher.getAuthTag()]);
const id = crypto.randomBytes(6).toString('hex'), file = 'film-' + id + '.bin';
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, file), sealed);
const films = [{ id, title, file, key: key.toString('base64'), bytes: sealed.length, added: new Date().toISOString() }, ...readMyFilms()];
fs.writeFileSync(MY_FILMS_FILE, JSON.stringify(sealMyFilms(films)) + '\n');
console.log('Wrote ' + file + ' (' + (sealed.length / 1e6).toFixed(1) + ' MB) and my-films.enc.json with ' + films.length + ' film(s).');
