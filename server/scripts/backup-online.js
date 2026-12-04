// Daily local copy of the online data (still encrypted: nothing is decrypted here).
//   node server/scripts/backup-online.js [--dir <folder>] [--keep 30]
// Saves the "data" branch files into <dir>/YYYY-MM-DD/ and every council film once into <dir>/films/.
// Keeps the newest --keep daily folders. Default folder: data/online-backups (local only, gitignored).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const REPO = process.env.BACKUP_REPO || 'QuietQuorum/quiet-quorum';
const RAW = branch => `https://raw.githubusercontent.com/${REPO}/${branch}/`;
const DATA_FILES = ['state.enc.json', 'data.enc.json', 'salt.txt', 'council.enc.json', 'council-salt.txt', 'status.json'];

async function get(url, optional = false) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url + '?t=' + Date.now(), { signal: AbortSignal.timeout(120000) });
      if (res.status === 404 && optional) return null;
      if (!res.ok) throw new Error(res.status + ' ' + url);
      return Buffer.from(await res.arrayBuffer());
    } catch (e) { if (attempt >= 3) throw e; await new Promise(r => setTimeout(r, 5000 * attempt)); }
  }
}

export async function backup({ dir = path.join(ROOT, 'data', 'online-backups'), keep = 30, now = new Date() } = {}) {
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Bucharest' }).format(now);
  const target = path.join(dir, day), temp = target + '.partial';
  fs.rmSync(temp, { recursive: true, force: true });
  fs.mkdirSync(temp, { recursive: true });
  for (const name of DATA_FILES) {
    const body = await get(RAW('data') + name, name.startsWith('council'));
    if (body) fs.writeFileSync(path.join(temp, name), body);
  }
  JSON.parse(fs.readFileSync(path.join(temp, 'state.enc.json'), 'utf8'));   // a broken download must not replace a good copy
  fs.rmSync(target, { recursive: true, force: true });
  fs.renameSync(temp, target);

  // Films: each one is saved once (they are large and never change).
  const films = path.join(dir, 'films');
  fs.mkdirSync(films, { recursive: true });
  let newFilms = 0;
  const manifest = await get(RAW('council-film') + 'films.json', true);
  if (manifest) {
    fs.writeFileSync(path.join(films, 'films.json'), manifest);
    for (const f of JSON.parse(manifest.toString()).films || []) {
      const file = path.join(films, path.basename(f.file));
      if (fs.existsSync(file)) continue;
      fs.writeFileSync(file, await get(RAW('council-film') + f.file));
      newFilms++;
    }
  }

  // Keep the newest daily folders only.
  const days = fs.readdirSync(dir).filter(n => /^\d{4}-\d{2}-\d{2}$/.test(n)).sort();
  for (const old of days.slice(0, Math.max(0, days.length - keep))) fs.rmSync(path.join(dir, old), { recursive: true, force: true });
  return { folder: target, newFilms, kept: Math.min(days.length, keep) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const log = path.join(ROOT, 'data', 'online-backups.log');
  try {
    const r = await backup({ dir: arg('--dir') ? path.resolve(arg('--dir')) : undefined, keep: Number(arg('--keep') || 30) });
    const line = `${new Date().toISOString()} ok ${r.folder} (new films: ${r.newFilms}, days kept: ${r.kept})`;
    console.log(line); fs.mkdirSync(path.dirname(log), { recursive: true }); fs.appendFileSync(log, line + '\n');
  } catch (e) {
    const line = `${new Date().toISOString()} FAILED ${e.message}`;
    console.error(line); fs.mkdirSync(path.dirname(log), { recursive: true }); fs.appendFileSync(log, line + '\n');
    process.exitCode = 1;
  }
}
