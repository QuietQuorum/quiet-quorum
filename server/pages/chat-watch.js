// Between two engine passes (GitHub Actions): waits for the owner's messages from the online page and answers them
// at once, instead of at the next pass. Everything else (bets, results, scouts) stays with run-once.js.
//   DASHBOARD_PASSWORD=... node server/pages/chat-watch.js --vault <dir> --for <seconds>
// Exit code 0: something arrived and <dir>/state.enc.json changed (loop.sh saves it and starts the watch again).
// Exit code 3: nothing arrived in that time.
import fs from 'node:fs';
import path from 'node:path';
import { decrypt, deriveKey, encrypt } from './vault.js';

const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const until = Date.now() + (Number(arg('--for')) || 0) * 1000;
const vaultDir = path.resolve(arg('--vault') || 'vault'), dataDir = path.resolve(process.env.DATA_DIR || 'engine-data');
process.env.DATA_DIR = dataDir;
fs.mkdirSync(dataDir, { recursive: true });

const salt = fs.readFileSync(path.join(vaultDir, 'salt.txt'), 'utf8').trim(), key = deriveKey(process.env.DASHBOARD_PASSWORD, salt);
const stateFile = path.join(vaultDir, 'state.enc.json');
fs.writeFileSync(path.join(dataDir, 'state.json'), JSON.stringify(decrypt(key, JSON.parse(fs.readFileSync(stateFile, 'utf8')))));

// The engine reads DATA_DIR when it is imported, so import it only now.
const engine = await import('../engine.js');
const { takeFresh } = await import('../chatroom.js');
const { keepMatches, recallMatches } = await import('../feed.js');
const { listenInbox, postAnswers, processInbox } = await import('../inbox.js');
const { sendReport } = await import('../notify.js');

const lines = await listenInbox({ key, inbox: engine.state.inbox, ms: Math.max(1000, until - Date.now()) });
if (!lines) process.exit(3);
await processInbox({ key, state: engine.state, fetchLines: async server => lines[server], place: engine.placeCopy, game: engine.submitGame, chat: engine.chatAction,
  notify: ({ title, body }) => sendReport(title, body, undefined, 3, '/my-bets') });
// Several questions in a row share one match list (at most five minutes old).
const matchFile = path.join(dataDir, 'matches.json');
recallMatches(matchFile);
await engine.answerChats();
engine.flush();
keepMatches(matchFile);
fs.writeFileSync(stateFile, JSON.stringify(encrypt(key, salt, engine.state)));
const answers = takeFresh(), sent = await postAnswers(key, answers);
console.log('Between passes: inbox read, ' + answers.length + ' chat answer(s)' + (answers.length ? ', sent to the page: ' + (sent ? 'yes' : 'no') : ''));
process.exit(0);
