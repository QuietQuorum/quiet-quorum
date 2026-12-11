// Encrypts the owner's Superbet tickets into my-bets.enc.json for the online My bets.
//   NTFY_TOPIC=<topic> node server/scripts/my-bets.js tickets.json
// tickets.json: written by docs/My-bets/import_bets.py (export_json).
import fs from 'node:fs';
import { MY_BETS_FILE, sealMyBets, toTickets } from '../myBets.js';

const source = process.argv[2];
if (!source) { console.error('Usage: node server/scripts/my-bets.js <tickets.json>'); process.exit(1); }
if (!process.env.NTFY_TOPIC && !process.env.TIPS_KEY) { console.error('Set NTFY_TOPIC (the key comes from it).'); process.exit(1); }
const list = JSON.parse(fs.readFileSync(source, 'utf8'));
const usable = toTickets(list);
fs.writeFileSync(MY_BETS_FILE, JSON.stringify(sealMyBets(list)) + '\n');
console.log('Wrote', MY_BETS_FILE, '·', usable.length, 'of', list.length, 'tickets usable');
