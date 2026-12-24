// One engine pass for GitHub Actions (the repo is public, so everything saved is encrypted).
//   DASHBOARD_PASSWORD=... node server/pages/run-once.js --vault <dir> --out <file>
// <dir>/state.enc.json  engine state, kept between runs on the "data" branch
// <dir>/salt.txt        key-derivation salt (not secret)
// <file>                encrypted dashboard data for GitHub Pages
import fs from 'node:fs';
import path from 'node:path';
import { councilKeys } from './councilKeys.js';
import { callFilmMaker } from './filmCall.js';
import { publicCouncil } from './publicCouncil.js';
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
const { getMatches, keepMatches, oddsStatus } = await import('../feed.js');
// Tickets copied on the online dashboard wait in an encrypted ntfy inbox.
const { inboxTopic, postAnswers, processInbox } = await import('../inbox.js');
const { takeFresh } = await import('../chatroom.js');
const { sendReport } = await import('../notify.js');
await processInbox({ key, state: engine.state, place: engine.placeCopy, game: engine.submitGame, chat: engine.chatAction,
  notify: ({ title, body }) => sendReport(title, body, undefined, 3, '/my-bets') });
await engine.refit();
await engine.tick({ force: true });
engine.flush();
await postAnswers(key, takeFresh());

const state = JSON.parse(fs.readFileSync(path.join(dataDir, 'state.json'), 'utf8'));
fs.writeFileSync(stateFile, JSON.stringify(encrypt(key, salt, state)));

let matches = [];
try { matches = await getMatches({ maxAge: 15 * 60000 }); } catch { /* the page shows the feed error */ }
keepMatches(path.join(dataDir, 'matches.json'));   // for the chat answers until the next pass (chat-watch.js)
// The council key (COUNCIL_CODE secret, at least 12 characters) rides inside the encrypted dashboard data, so the
// dashboard's unlock opens the council too, and nothing opens it while the dashboard is locked.
const councilCode = process.env.COUNCIL_CODE || '';
const sealed = councilKeys(vaultDir, councilCode), base64 = key => key.toString('base64');
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(encrypt(key, salt, { generatedAt: Date.now(), state: engine.publicState(), matches, insights: engine.matchInsights(matches), inbox: inboxTopic(key),
  ...(sealed && { councilKey: base64(sealed.key), oldCouncilKeys: Object.fromEntries(Object.entries(sealed.old).map(([s, k]) => [s, base64(k)])) }) })));

// The AI council, encrypted with its own key (the film maker reads it with COUNCIL_CODE). Without the secret nothing
// is published; the meetings still happen inside the encrypted state.
if (sealed) {
  const councilFile = path.join(vaultDir, 'council.enc.json');
  // A film due since the last pass (its data is already published): start the film maker now.
  let published = null;
  try { const box = JSON.parse(fs.readFileSync(councilFile, 'utf8')); published = decrypt(box.salt === sealed.salt ? sealed.key : sealed.old[box.salt], box); } catch { /* nothing published yet */ }
  const film = await callFilmMaker(published, { repo: process.env.GITHUB_REPOSITORY, token: process.env.GH_TOKEN });
  if (film) console.log('Film maker started: ' + film.week + ' (' + film.cut + ' cut)');
  fs.writeFileSync(councilFile, JSON.stringify(encrypt(sealed.key, sealed.salt, publicCouncil({ generatedAt: Date.now(), ...engine.councilData() }))));
}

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
// The injury scout: numbers only (no names or teams).
const hurt = state.scouts?.injuries;
status.injuries = { keySet: Boolean(config.apiFootballKey), lastTry: hurt?.at ? new Date(hurt.at).toISOString() : null, lastOk: hurt?.okAt ? new Date(hurt.okAt).toISOString() : null,
  teams: Object.keys(hurt?.teams || {}).length, players: Object.values(hurt?.teams || {}).reduce((s, l) => s + l.length, 0), callsToday: hurt?.calls || 0,
  error: hurt?.error ? hurt.error.replace(/[0-9a-f]{20,}/gi, '...') : null };
// What API-Football's free plan gives (one look, see probeApiFootball): plan, counts, bookmaker names, API errors.
if (state.scouts?.apiProbe) { const p = state.scouts.apiProbe, clean = v => typeof v === 'string' ? v.replace(/[0-9a-f]{20,}/gi, '...').slice(0, 200) : v;
  status.apiFootball = JSON.parse(JSON.stringify(p, (k, v) => clean(v))); }
// The Odds API: which leagues have fresh prices, credits left this month, spent today.
status.oddsApi = oddsStatus();
status.alchemist = { tried: state.alchemy?.tried || 0, exams: state.alchemy?.exams.length || 0, passed: state.alchemy?.exams.filter(e => e.passed).length || 0 };
// The weekly meeting: when it was held, numbers only.
const week = state.council?.meetings?.[0];
status.weekly = week ? { week: week.week, version: week.version || 1, heldAt: week.heldAt, picks: week.picks.length, tickets: week.tickets.length, reheld: Boolean(week.reheld), kept: week.reheld?.kept ?? null } : null;
status.syndicates = { active: (state.social?.syndicates?.list || []).filter(s => s.status === 'active').length, tickets: state.tickets.filter(t => t.source === 'syndicate').length };
// Conversations between the AIs today (talk.js), and how many of them Groq wrote.
if (state.social?.talk) { const { day, count, byGroq } = state.social.talk; status.talks = { day, count, byGroq }; }
// What Groq wrote today and how much of it was thrown out as made up (truth.js).
if (state.daily?.ai?.texts) { const { day, calls, texts, dropped = 0, names = 0 } = state.daily.ai; status.groqTexts = { day, calls, texts, dropped, names }; }
// Old refunds put right (corrections.js), as counts only.
if (state.corrections?.extended) { const { done, tries, tickets, won, lost, picks } = state.corrections.extended; status.corrected = { done: Boolean(done), tries, tickets, won, lost, picks }; }
fs.writeFileSync(path.join(vaultDir, 'status.json'), JSON.stringify(status, null, 1));
console.log('Status: ' + JSON.stringify(status));

const open = state.tickets.filter(t => t.status === 'pending').length;
console.log('Run complete: ' + state.tickets.length + ' tickets (' + open + ' open), ' + matches.length + ' fixtures, models ' + engine.engineStatus().models.status);
process.exit(0);
