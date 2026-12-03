// League tables from ESPN, refreshed every 3 hours and kept on disk because the
// online engine is a new process on every pass. A failed league keeps its last table.
import fs from 'node:fs';
import path from 'node:path';
import { parseStandings, TABLE_LEAGUES } from '../src/services/standings.js';
import { config } from './config.js';
import { log } from './log.js';

const MAX_AGE = 3 * 3600000;
const URL_FOR = slug => 'https://site.api.espn.com/apis/v2/sports/soccer/' + slug + '/standings';
const file = () => path.join(config.dataDir, 'standings-cache.json');

let cache = null;

/** Last known tables, without downloading anything. */
export const knownStandings = () => cache?.leagues || {};

async function download(slug) {
  const res = await fetch(URL_FOR(slug), { signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'quiet-quorum/1.0' } });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return parseStandings(await res.json());
}

export async function getStandings(now = Date.now()) {
  if (!cache) {
    try { cache = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { cache = { at: 0, leagues: {} }; }
  }
  if (now - cache.at < MAX_AGE) return cache.leagues;
  const leagues = { ...cache.leagues };
  let failed = 0;
  await Promise.all(TABLE_LEAGUES.map(async ([id, slug, name]) => {
    try {
      const rows = await download(slug);
      if (rows) leagues[id] = { name, updatedAt: now, rows };
    } catch (error) { failed++; log.warn('Standings ' + slug + ': ' + error.message); }
  }));
  // After a failure, try again in 30 minutes rather than 3 hours.
  cache = { at: failed ? now - MAX_AGE + 30 * 60000 : now, leagues };
  try { fs.mkdirSync(config.dataDir, { recursive: true }); fs.writeFileSync(file(), JSON.stringify(cache)); } catch { /* cache is optional */ }
  return leagues;
}
