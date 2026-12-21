// The 30-day test report: live results of every AI next to what the long backtests predicted.
//   DASHBOARD_PASSWORD=... node server/scripts/test-report.js [--final] [--file decrypted.json] [--out report.html] [--json stats.json]
// Without --file it downloads and decrypts the live dashboard data (data branch). Nothing is saved anywhere else.
// --final adds a keep / change / retire suggestion per AI (for after 19 Dec; still to be read with judgement).
import fs from 'node:fs';
import { AIS, AI_GROUPS } from '../../src/services/aiCatalog.js';
import { aiStats, ticketProfit } from '../../src/services/aiStats.js';
import { luckCheck, luckVerdict } from '../../src/services/luck.js';

const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const FINAL = process.argv.includes('--final');
const DATA_URL = process.env.DATA_URL || 'https://raw.githubusercontent.com/QuietQuorum/quiet-quorum/data/data.enc.json';

/** Return on stakes in the long tests (per ticket), and where that number comes from. null = never tested that way. */
export const BACKTEST = {
  sharpSingles: { roi: 0.003, note: 'backtest 2023/24-2025/26, beat the closing price by 1.8%' },
  favSingles: { roi: -0.017, note: 'backtest 2023/24-2025/26' },
  slips: { roi: -0.038, note: 'backtest 2023/24-2025/26, went broke on 60 RON stakes' },
  slipsScaled: { roi: -0.088, note: 'backtest 2023/24-2025/26' },
  favorites: { roi: -0.104, note: 'backtest 2023/24-2025/26' },
  poisson: { roi: -0.318, note: 'backtest 2023/24-2025/26' },
  elo: { roi: -0.387, note: 'backtest 2023/24-2025/26' },
  reborn: { roi: 0.023, note: '14 seasons simulated; the market expected -8.6%' },
  rebornScaled: { roi: 0.023, note: 'same picks as REBORN, smaller stakes' },
  rebornPlus: { roi: -0.067, note: '14 seasons simulated; the market expected -12.5%' },
  skeptic: { roi: -0.041, note: 'tested once on 2024/25-2025/26, beat the closing price by 3%' },
  unhinged: { roi: 0.058, note: '3 seasons simulated, very noisy (+-44%)' },
  price: { roi: null, note: 'not backtested: needs many bookmakers at once' },
  tester: { roi: null, note: 'follows a tipster; no history to test' },
};

async function loadData() {
  const file = arg('--file');
  if (file) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const { decrypt, deriveKey } = await import('../pages/vault.js');
  if (!process.env.DASHBOARD_PASSWORD) throw new Error('Set DASHBOARD_PASSWORD (or pass --file).');
  const box = await (await fetch(DATA_URL)).json();
  return decrypt(deriveKey(process.env.DASHBOARD_PASSWORD, box.salt), box);
}

/** The market's fair chance that a ticket wins, from the chances saved when it was placed. */
const fairChance = t => t.selections.reduce((p, s) => p * (s.marketProbability > 0 ? s.marketProbability : 0.95 / s.price), 1);

/** Plain-words suggestion for the end of the test. Deliberately cautious: few tickets prove little. */
export function verdict(row) {
  const { stats: s, luck, backtest } = row;
  if (s.settled < 15) return { call: 'watch', why: 'Too few settled tickets (' + s.settled + ') to judge. Run it longer.' };
  if (s.balance < s.deposit * 0.1) return { call: 'retire', why: 'Lost over 90% of its money.' };
  const beatsClose = s.clv !== null && s.clvCount >= 10 && s.clv > 0.01;
  if (beatsClose) return { call: 'keep', why: 'Its prices beat the closing price by ' + (s.clv * 100).toFixed(1) + '%: the one sign of a real edge.' };
  const bt = backtest?.roi;
  if (bt !== null && bt !== undefined && bt <= -0.1 && s.roi < 0) return { call: 'retire', why: 'Lost in the long tests (' + pct(bt) + ') and lost live too.' };
  if (s.roi > 0 && luck && luck.asGood > 0.05) return { call: 'keep', why: 'Up live, though luck can explain it; keep testing.' };
  if (s.roi > 0) return { call: 'keep', why: 'Clearly better than the market\'s chances predicted.' };
  return { call: 'change', why: 'Down live and no sign of an edge; change the rules or the stakes.' };
}

const pct = v => (v > 0 ? '+' : '') + (v * 100).toFixed(1) + '%';
const ron = v => (v > 0 ? '+' : '') + v.toFixed(2);

export function buildReport(data, now = Date.now()) {
  const st = data.state;
  const test = st.test || {};
  const rows = [];
  for (const key of Object.keys(AIS)) {
    const wallet = st.ais?.[key];
    if (!wallet || AIS[key].secondDivision) continue;   // joined for the league, not in the test
    const season = st.league?.testSeasons?.[key] ?? (wallet.season || 1); // the test season, also once the league has started
    const mine = st.tickets.filter(t => t.source === 'ai' && t.strategy === key && (t.season || 1) === season);
    const firstBet = Math.min(...mine.map(t => Date.parse(t.datePlaced)));
    const stats = aiStats(mine, wallet.deposit / 100, now);
    delete stats.curve;
    const settled = mine.filter(t => t.status === 'won' || t.status === 'lost');
    const luck = luckCheck(settled, fairChance);
    const biggest = settled.reduce((b, t) => (!b || ticketProfit(t) > ticketProfit(b) ? t : b), null);
    const row = { key, name: AIS[key].name, group: AI_GROUPS.find(g => g.ais.includes(key))?.name || '', stats, luck,
      luckText: luckVerdict(luck), backtest: BACKTEST[key] || null, since: Number.isFinite(firstBet) ? new Date(firstBet).toISOString() : null,
      biggestWin: biggest && ticketProfit(biggest) > 0 ? { profit: ticketProfit(biggest), odds: biggest.totalOdds, legs: biggest.selections.length } : null };
    if (FINAL) row.verdict = verdict(row);
    rows.push(row);
  }
  rows.sort((a, b) => b.stats.profit - a.stats.profit);
  const day = test.start ? Math.min(test.days, Math.floor((now - test.start) / 86400000) + 1) : null;
  const total = rows.reduce((s, r) => s + r.stats.profit, 0);
  return { generatedAt: new Date(now).toISOString(), dataAt: data.generatedAt, final: FINAL, test: { ...test, day }, total, rows };
}

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const sign = v => v > 0.005 ? 'up' : v < -0.005 ? 'down' : '';

export function renderHtml(r) {
  const when = new Date(r.generatedAt).toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Bucharest' });
  const title = r.final ? 'The 30-day test: final report' : 'The 30-day test: check-in';
  const best = r.rows[0], worst = r.rows.at(-1);
  const edge = r.rows.filter(x => x.stats.clv !== null && x.stats.clvCount >= 10).sort((a, b) => b.stats.clv - a.stats.clv)[0];
  const body = r.rows.map(x => {
    const s = x.stats, bt = x.backtest?.roi;
    return `<tr>
      <th scope="row">${esc(x.name)}<small>${esc(x.group)}</small></th>
      <td class="${sign(s.profit)}">${ron(s.profit)}</td>
      <td>${s.balance.toFixed(0)} / ${s.deposit.toFixed(0)}</td>
      <td>${s.settled ? s.won + '–' + s.lost : '–'}${s.pending ? `<small>${s.pending} open</small>` : ''}</td>
      <td class="${sign(s.roi)}">${s.settled ? pct(s.roi) : '–'}</td>
      <td>${bt === null || bt === undefined ? '<span class="muted">–</span>' : pct(bt)}</td>
      <td>${s.clv === null ? '<span class="muted">–</span>' : pct(s.clv) + `<small>${s.clvCount} ticket${s.clvCount === 1 ? '' : 's'}</small>`}</td>
      <td>${x.luck ? `${ron(x.luck.expected)}<small>${Math.round(x.luck.asGood * 100)}% of replays as good</small>` : '–'}</td>
      ${r.final ? `<td class="call ${x.verdict.call}"><b>${x.verdict.call}</b><small>${esc(x.verdict.why)}</small></td>` : ''}
    </tr>`;
  }).join('');
  const notes = r.rows.filter(x => x.stats.settled >= 5).map(x => `<li><b>${esc(x.name)}.</b> ${esc(x.luckText)} <span class="muted">Long tests: ${esc(x.backtest?.note || 'none')}.</span></li>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${title}</title><style>
:root{--bg:#121212;--card:#1a1a1a;--ink:#eeeceb;--dim:#9a9894;--line:#2c2c2b;--up:#4cc27a;--down:#f07b72}
*{box-sizing:border-box;margin:0}body{background:var(--bg);color:var(--ink);font:15px/1.5 Inter,system-ui,-apple-system,"Segoe UI",sans-serif;padding:32px 16px 64px}
main{max-width:1100px;margin:0 auto}h1{font:400 clamp(34px,6vw,54px)/1.05 Georgia,serif;letter-spacing:-.03em;margin:8px 0 12px}
h2{font:400 26px/1.2 Georgia,serif;margin:40px 0 14px}.eyebrow{font:600 11px/1 Consolas,monospace;letter-spacing:.18em;text-transform:uppercase;color:var(--dim)}
p.lead{color:#c9c7c3;max-width:62ch}.progress{height:4px;background:var(--line);border-radius:4px;margin:22px 0 6px;overflow:hidden}.progress i{display:block;height:100%;background:var(--ink)}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin-top:22px}.tile{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px}
.tile span{display:block;color:var(--dim);font-size:12px;margin-bottom:6px}.tile b{font:400 26px/1.1 Georgia,serif}.tile small{display:block;color:var(--dim);margin-top:4px}
.wrap{overflow-x:auto;border:1px solid var(--line);border-radius:12px}table{border-collapse:collapse;width:100%;min-width:860px}
th,td{padding:11px 12px;border-bottom:1px solid var(--line);text-align:right;vertical-align:top;font-variant-numeric:tabular-nums;white-space:nowrap}
thead th{font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--dim);font-weight:600;background:#161616}
th[scope=row]{text-align:left;font-weight:600}td small,th small{display:block;color:var(--dim);font-size:11.5px;font-weight:400;white-space:normal}
tr:last-child>*{border-bottom:0}.up{color:var(--up)}.down{color:var(--down)}.muted{color:var(--dim)}
td.call{text-align:left;white-space:normal;min-width:220px}.call b{text-transform:uppercase;font-size:12px;letter-spacing:.08em}
ul.notes{padding-left:18px;display:grid;gap:8px;max-width:80ch;color:#d6d4d0}footer{margin-top:40px;color:var(--dim);font-size:12.5px;max-width:80ch}
dl{display:grid;grid-template-columns:max-content 1fr;gap:6px 16px;color:#c9c7c3;font-size:14px;max-width:80ch}dt{color:var(--ink);font-weight:600}
</style></head><body><main>
<div class="eyebrow">Practice money only · ${esc(when)}</div>
<h1>${title}</h1>
<p class="lead">${r.test.day ? `Day ${r.test.day} of ${r.test.days}. ` : ''}Every AI next to what the long backtests predicted. A few weeks of football is a small sample, so the luck column matters as much as the profit.</p>
${r.test.day ? `<div class="progress" aria-hidden="true"><i style="width:${Math.round(r.test.day / r.test.days * 100)}%"></i></div><div class="eyebrow">${r.test.days - r.test.day} days left</div>` : ''}
<div class="tiles">
  <div class="tile"><span>All AIs together</span><b class="${sign(r.total)}">${ron(r.total)} RON</b></div>
  <div class="tile"><span>Ahead</span><b>${esc(best.name)}</b><small class="${sign(best.stats.profit)}">${ron(best.stats.profit)} RON</small></div>
  <div class="tile"><span>Behind</span><b>${esc(worst.name)}</b><small class="${sign(worst.stats.profit)}">${ron(worst.stats.profit)} RON</small></div>
  ${edge ? `<div class="tile"><span>Best prices vs the close</span><b>${esc(edge.name)}</b><small>${pct(edge.stats.clv)} over ${edge.stats.clvCount} tickets</small></div>` : ''}
</div>
<h2>Standings</h2>
<div class="wrap"><table><thead><tr><th scope="col" style="text-align:left">AI</th><th scope="col">Profit (RON)</th><th scope="col">Wallet / start</th><th scope="col">Won–lost</th><th scope="col">Return on stakes</th><th scope="col">Long tests</th><th scope="col">Price vs close</th><th scope="col">Market expected</th>${r.final ? '<th scope="col" style="text-align:left">Suggestion</th>' : ''}</tr></thead><tbody>${body}</tbody></table></div>
<h2>How to read it</h2>
<dl><dt>Return on stakes</dt><dd>Profit divided by everything staked. Compare it with "Long tests": the same rules over whole past seasons.</dd>
<dt>Price vs close</dt><dd>How much better the price was than the last price before kick-off. Consistently positive is the strongest sign of real skill; profit alone can be luck.</dd>
<dt>Market expected</dt><dd>What the profit would be if every ticket won exactly as often as the bookmakers' fair chances said. The small line is how many of 2,000 replays with those chances did at least as well: very low means skill or a lucky streak, very high means unlucky.</dd></dl>
<h2>One line per AI</h2><ul class="notes">${notes}</ul>
<footer>Built from the encrypted dashboard data${r.dataAt ? ' of ' + esc(new Date(r.dataAt).toLocaleString('en-GB', { timeZone: 'Europe/Bucharest' })) : ''}. Practice money only; no real bets are placed anywhere.</footer>
</main></body></html>`;
}

if (import.meta.url === new URL(process.argv[1], 'file:').href || process.argv[1]?.endsWith('test-report.js')) {
  const report = buildReport(await loadData());
  if (arg('--json')) fs.writeFileSync(arg('--json'), JSON.stringify(report, null, 2));
  if (arg('--out')) fs.writeFileSync(arg('--out'), renderHtml(report));
  for (const x of report.rows) console.log(x.name.padEnd(20), ron(x.stats.profit).padStart(8), (x.stats.won + '-' + x.stats.lost).padStart(7),
    (x.stats.settled ? pct(x.stats.roi) : '-').padStart(8), 'bt', (x.backtest?.roi == null ? '-' : pct(x.backtest.roi)).padStart(7),
    'clv', (x.stats.clv === null ? '-' : pct(x.stats.clv) + '/' + x.stats.clvCount).padStart(10), 'exp', x.luck ? ron(x.luck.expected).padStart(8) + ' asGood ' + x.luck.asGood.toFixed(2) : '-',
    FINAL ? x.verdict.call : '');
  console.log('day', report.test.day, 'total', ron(report.total));
}
