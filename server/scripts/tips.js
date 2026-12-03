// Encrypts a weekly tips file for TESTER01 into tester-tips.enc.json.
//   NTFY_TOPIC=<topic> node server/scripts/tips.js tips.json
import fs from 'node:fs';
import { TIPS_FILE, sealTips } from '../tips.js';

const source = process.argv[2];
if (!source) { console.error('Usage: node server/scripts/tips.js <tips.json>'); process.exit(1); }
const tips = JSON.parse(fs.readFileSync(source, 'utf8'));
if (!tips.week || !tips.from || !Array.isArray(tips.tips)) { console.error('Need { week, from, tips: [...] }'); process.exit(1); }
fs.writeFileSync(TIPS_FILE, JSON.stringify(sealTips(tips)) + '\n');
console.log('Wrote', TIPS_FILE, '·', tips.tips.length, 'tips for week', tips.week);
