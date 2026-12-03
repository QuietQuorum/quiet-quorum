// The weekly tips TESTER01 bets on. They live in tester-tips.enc.json at the repo
// root, encrypted (the repo is public) with a key derived from the NTFY_TOPIC
// secret, which the engine already has; TIPS_KEY overrides it. The local app can
// also read a plain data/tester-tips.json. Write them with:
//   NTFY_TOPIC=<topic> node server/scripts/tips.js <tips.json>
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { decrypt, deriveKey, encrypt } from './pages/vault.js';
import { log } from './log.js';

export const TIPS_FILE = path.join(config.root, 'tester-tips.enc.json');
const SALT = 'dGVzdGVyMDEtdGlwcy12MQ=='; // fixed: the key must not change between runs
let cache = { stamp: null, tips: null };

const secret = () => process.env.TIPS_KEY || config.ntfyTopic;

export function sealTips(tips, key = secret()) {
  return encrypt(deriveKey(key, SALT), SALT, tips);
}

/** The current tips, or null. Cached until the file changes. */
export function readTips({ file = TIPS_FILE, plain = path.join(config.dataDir, 'tester-tips.json') } = {}) {
  for (const [name, open] of [[plain, raw => raw], [file, raw => decrypt(deriveKey(secret(), raw.salt), raw)]]) {
    let stat;
    try { stat = fs.statSync(name); } catch { continue; }
    const stamp = name + stat.mtimeMs;
    if (cache.stamp === stamp) return cache.tips;
    try {
      const tips = open(JSON.parse(fs.readFileSync(name, 'utf8')));
      cache = { stamp, tips };
      return tips;
    } catch (error) {
      log.warn('Tips in ' + path.basename(name) + ' unreadable: ' + error.message);
    }
  }
  return null;
}
