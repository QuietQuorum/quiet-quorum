// One engine pass for GitHub Actions (the repo is public, so everything saved is encrypted).
//   DASHBOARD_PASSWORD=... node server/pages/run-once.js --vault <dir> --out <file>
// <dir>/state.enc.json  engine state, kept between runs on the "data" branch
// <dir>/salt.txt        key-derivation salt (not secret)
// <file>                encrypted dashboard data for GitHub Pages
import fs from 'node:fs';
import path from 'node:path';
import { callFilmMaker } from './filmCall.js';
import { decrypt, deriveKey, encrypt, newSalt } from './vault.js';

const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const vaultDir = path.resolve(arg('--vault') || 'vault');
const outFile = path.resolve(arg('--out') || 'dist/data.enc.json');
// Absolute path: the server's config would otherwise resolve it against the project folder.
const dataDir = path.resolve(process.env.DATA_DIR || 'engine-data');
process.env.DATA_DIR = dataDir;
fs.mkdirSync(vaultDir, { recursive: true });
fs.mkdirSync(dataDir, { recursive: true });

const saltFile = path.join(vaultDir, 'salt.txt');
if (!fs.existsSync(saltFile)) fs.writeFileSync(saltFile, newSalt());
const salt = fs.readFileSync(saltFile, 'utf8').trim();
const key = deriveKey(process.env.DASHBOARD_PASSWORD, salt);

// Restore the previous run's state.
const stateFile = path.join(vaultDir, 'state.enc.json');
if (fs.existsSync(stateFile)) {
  try {
    fs.writeFileSync(path.join(dataDir, 'state.json'), JSON.stringify(decrypt(key, JSON.parse(fs.readFileSync(stateFile, 'utf8')))));
  } catch {
    console.error('Could not decrypt the saved state. Was DASHBOARD_PASSWORD changed? Restore the old password, or delete the "data" branch to start fresh.');
    process.exit(1);
  }
} else {
  console.log('No saved state yet: starting fresh.');
}

// The engine reads DATA_DIR when it is imported, so import it only now.
const engine = await import('../engine.js');
const { getMatches } = await import('../feed.js');
// Tickets copied on the online dashboard wait in an encrypted ntfy inbox.
const { inboxTopic, processInbox } = await import('../inbox.js');
const { sendReport } = await import('../notify.js');
await processInbox({ key, state: engine.state, place: engine.placeCopy, game: engine.submitGame, chat: engine.chatAction,
  notify: ({ title, body }) => sendReport(title, body, undefined, 3, '/my-bets') });
await engine.refit();
await engine.tick({ force: true });
engine.flush();

const state = JSON.parse(fs.readFileSync(path.join(dataDir, 'state.json'), 'utf8'));
fs.writeFileSync(stateFile, JSON.stringify(encrypt(key, salt, state)));

let matches = [];
try { matches = await getMatches({ maxAge: 15 * 60000 }); } catch { /* the page shows the feed error */ }
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(encrypt(key, salt, { generatedAt: Date.now(), state: engine.publicState(), matches, insights: engine.matchInsights(matches), inbox: inboxTopic(key) })));

// The AI council is public (the owner's choice): council.json, plain, opens without any password.
// Only the chair's last error is cut to its status code, since a provider's error text can name the account.
// The numbers from the owner's own tickets are left out of both council files (see publicCouncil.js).
const { publicCouncil } = await import('./publicCouncil.js');
const council = publicCouncil({ generatedAt: Date.now(), ...engine.councilData() });
const shortError = e => e ? String(e).match(/^\d{3}\b/)?.[0] || 'no answer' : null;
const shown = { ...council, daily: { ...council.daily, ai: { ...council.daily.ai, lastError: shortError(council.daily.ai.lastError) } } };

// The weekly films stay encrypted with the council key (COUNCIL_CODE secret, at least 12 characters): the film maker
// reads council.enc.json with it. council.json carries the key so the page can play the films. No secret, no films.
const councilCode = process.env.COUNCIL_CODE || '';
let filmKey = null;
if (councilCode.length >= 12) {
  const councilSaltFile = path.join(vaultDir, 'council-salt.txt');
  if (!fs.existsSync(councilSaltFile)) fs.writeFileSync(councilSaltFile, newSalt());
  const councilSalt = fs.readFileSync(councilSaltFile, 'utf8').trim(), councilKey = deriveKey(councilCode, councilSalt), councilFile = path.join(vaultDir, 'council.enc.json');
  // A film due since the last pass (its data is already published): start the film maker now.
  let published = null;
  try { published = decrypt(councilKey, JSON.parse(fs.readFileSync(councilFile, 'utf8'))); } catch { /* nothing published yet */ }
  const film = await callFilmMaker(published, { repo: process.env.GITHUB_REPOSITORY, token: process.env.GH_TOKEN });
  if (film) console.log('Film maker started: ' + film.week + ' (' + film.cut + ' cut)');
  fs.writeFileSync(councilFile, JSON.stringify(encrypt(councilKey, councilSalt, council)));
  filmKey = councilKey.toString('base64');
}
fs.writeFileSync(path.join(vaultDir, 'council.json'), JSON.stringify({ ...shown, ...(filmKey && { filmKey }) }));

// Numbers-only status, NOT encrypted: lets anyone (including you) check the engine
// is alive without the password. No matches, selections or amounts are included.
const { config } = await import('../config.js');
const status = { lastPass: new Date().toISOString(), fixtures: matches.length, models: engine.engineStatus().models.status,
  notifications: Boolean(config.ntfyTopic), council: councilCode.length >= 12, test: state.test || null, feedError: state.engine?.error || null, ais: {} };
for (const [key, ai] of Object.entries(state.ais)) {
  const mine = state.tickets.filter(t => (key === 'manual' ? t.source === 'manual' : t.strategy === key) && (t.season || 1) === ai.season);
  status.ais[key] = { open: mine.filter(t => t.status === 'pending').length, settled: mine.filter(t => ['won', 'lost'].includes(t.status)).length,
    placedLast24h: mine.filter(t => Date.now() - Date.parse(t.datePlaced) < 864e5).length, enabled: ai.enabled };
}
// Daily council health, numbers only (the council itself stays secret).
const daily = state.daily, sitting = daily?.meetings?.[0];
status.daily = { chairReady: Boolean(config.groqKey), lastSitting: sitting?.day || null, discussed: sitting?.discussed ?? null,
  shortlisted: sitting?.picks?.length ?? null, byGroq: sitting ? sitting.picks.filter(p => p.by === 'groq').length : null,
  questions: daily?.ai?.calls || 0, questionsDay: daily?.ai?.day || null, tokens: daily?.ai?.tokens || 0, chairError: Boolean(daily?.ai?.lastError) };
// The night school and the rare-price watch: counts only.
status.research = { studying: Boolean(state.research?.job), seasonsRead: state.research?.job?.done ?? null, findings: state.research?.findings?.length || 0,
  pricesWatched: Object.keys(state.rare?.watch || {}).length, alerts: state.rare?.alerts?.length || 0, ready: Boolean(state.rare) };
status.alchemist = { tried: state.alchemy?.tried || 0, exams: state.alchemy?.exams.length || 0, passed: state.alchemy?.exams.filter(e => e.passed).length || 0 };
// The weekly meeting: when it was held, numbers only.
const week = state.council?.meetings?.[0];
status.weekly = week ? { week: week.week, version: week.version || 1, heldAt: week.heldAt, picks: week.picks.length, tickets: week.tickets.length, reheld: Boolean(week.reheld), kept: week.reheld?.kept ?? null } : null;
status.syndicates = { active: (state.social?.syndicates?.list || []).filter(s => s.status === 'active').length, tickets: state.tickets.filter(t => t.source === 'syndicate').length };
fs.writeFileSync(path.join(vaultDir, 'status.json'), JSON.stringify(status, null, 1));
console.log('Status: ' + JSON.stringify(status));

const open = state.tickets.filter(t => t.status === 'pending').length;
console.log('Run complete: ' + state.tickets.length + ' tickets (' + open + ' open), ' + matches.length + ' fixtures, models ' + engine.engineStatus().models.status);
process.exit(0);
