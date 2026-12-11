// Films about the owner's own tickets (made locally, like the council's review of his bets).
// Each video is AES-GCM encrypted with its own random key and lives on the `my-films` branch;
// the list of films with their keys is my-films.enc.json, encrypted like my-bets.enc.json.
// The engine puts the list inside the encrypted dashboard data, so only the dashboard can play them.
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { deriveKey, encrypt, decrypt } from './pages/vault.js';
import { log } from './log.js';

export const MY_FILMS_FILE = path.join(config.root, 'my-films.enc.json');
const SALT = 'bXktZmlsbXMtb3duZXItdjE='; // fixed: the key must not change between runs
const secret = () => process.env.TIPS_KEY || config.ntfyTopic;

export function sealMyFilms(films, key = secret()) {
  return encrypt(deriveKey(key, SALT), SALT, films);
}

export function readMyFilms(file = MY_FILMS_FILE) {
  try {
    if (!secret()) return [];
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const list = decrypt(deriveKey(secret(), raw.salt), raw);
    return Array.isArray(list) ? list : [];
  } catch (error) {
    if (error.code !== 'ENOENT') log.warn('my-films.enc.json unreadable: ' + error.message);
    return [];
  }
}
