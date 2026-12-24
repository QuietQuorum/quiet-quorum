import React, { useEffect, useRef, useState } from 'react';
import { AIS, SIM_KEYS } from '../services/aiCatalog';
import { SIM_LEAGUES, SIM_PERIODS, TOP5 } from '../services/simulate';
import { luckVerdict } from '../services/luck';
import { CompareChart, MonthChart, WinLossChart } from './SimCharts';
import { pop, windUp } from '../services/motion';
import { ticketProfit } from '../services/aiStats';

const ron = v => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(2) + ' RON';
const pct = v => (v >= 0 ? '+' : '−') + Math.abs(v * 100).toFixed(1) + '%';
const cls = v => v > 0.005 ? 'pl-up' : v < -0.005 ? 'pl-down' : '';
const day = t => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const monthName = m => new Date(m + '-15T12:00Z').toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
const PAGE = 25;

/** One remembered ticket: every match, its price and how it ended. */
function Moment({ title, t, note }) {
  return <article className="moment">
    <header><div><h5>{title}</h5><small>{day(t.datePlaced)}{t.tier ? ' · ' + (t.tier === 'bomb' ? 'bomb' : 'main ticket') : ''}{note ? ' · ' + note : ''}</small></div>
      <strong className={cls(t.profit)}>{ron(t.profit)}</strong></header>
    <p className="moment-sum">{t.legs.length} {t.legs.length > 1 ? 'matches' : 'match'} at <b>{t.totalOdds.toFixed(2)}</b> · {t.stake.toFixed(2)} RON staked</p>
    <ul>{t.legs.map((l, i) => <li key={i} className={l.won ? 'leg-won' : 'leg-lost'}>
      <span>{l.selection.replace(/^(Total goals|Goal handicap) - /, '')}<small>{l.matchTitle}{l.result ? ' · ' + l.result.replace('–', '-') : ''}</small></span>
      <b>{l.price.toFixed(2)}</b><span className="sr-only">{l.won ? 'won' : 'lost'}</span></li>)}</ul>
  </article>;
}

function Moments({ h }) {
  if (!h || !(h.mostMoney || h.worstLoss)) return null;
  const same = h.mostMoney && h.highestOdds && h.mostMoney.datePlaced === h.highestOdds.datePlaced && h.mostMoney.totalOdds === h.highestOdds.totalOdds;
  return <section className="moments" aria-label="Biggest wins and loss">
    {h.mostMoney && <Moment title={same ? 'Biggest win and highest odds' : 'Biggest win'} t={h.mostMoney} />}
    {h.highestOdds && !same && <Moment title="Highest odds won" t={h.highestOdds} />}
    {h.worstLoss && <Moment title="Biggest loss" t={h.worstLoss} note={h.worstLoss.legs.filter(l => !l.won).length + ' of ' + h.worstLoss.legs.length + ' lost'} />}
  </section>;
}

/** What the numbers allow us to say, in one sentence. */
function verdict(r) {
  if (!r.settled) return 'No ticket met the rules in this simulation.';
  if (r.settled < 30) return 'Only ' + r.settled + ' tickets: far too few to judge the strategy. Luck decides most of this result.';
  const lo = r.roi - r.spread, hi = r.roi + r.spread;
  if (hi < 0) return 'A loss that luck alone is unlikely to explain: the likely range is ' + pct(lo) + ' to ' + pct(hi) + ' per RON staked.';
  if (lo > 0) return 'A profit that luck alone is unlikely to explain: the likely range is ' + pct(lo) + ' to ' + pct(hi) + '. Check it on the other seasons too.';
  return 'Luck could explain this result: the likely range is ' + pct(lo) + ' to ' + pct(hi) + ' per RON staked, which includes zero.';
}

function Curve({ curve }) {
  if (curve.length < 2) return null;
  const W = 900, H = 240, L = 64, R = 12, T = 14, B = 26;
  const t0 = curve[0].t, t1 = curve.at(-1).t;
  let lo = Math.min(0, ...curve.map(p => p.profit)), hi = Math.max(0, ...curve.map(p => p.profit));
  if (hi - lo < 1) { hi += 1; lo -= 1; }
  const x = t => L + (t1 === t0 ? 0 : (t - t0) / (t1 - t0)) * (W - L - R);
  const y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  const d = curve.map((p, i) => (i ? 'H' + x(p.t).toFixed(1) + 'V' : 'M' + x(p.t).toFixed(1) + ',') + y(p.profit).toFixed(1)).join('');
  return <figure className="profit-chart sim-curve"><svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Profit over the simulated period">
    {[...new Set([lo, 0, hi])].map(v => <g key={v} className={v === 0 ? 'zero' : 'grid'}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} /><text x={L - 8} y={y(v) + 4} textAnchor="end">{v.toFixed(0)}</text></g>)}
    <text className="axis" x={L} y={H - 6}>{day(t0)}</text><text className="axis" x={W - R} y={H - 6} textAnchor="end">{day(t1)}</text>
    <path d={d} className="series s0" />
  </svg><figcaption>Profit in RON. A top-up is not counted as profit.</figcaption></figure>;
}

function Detail({ r }) {
  const headline = useRef(null);
  // The result is the moment that matters: it lands last and pops once.
  useEffect(() => { const t = setTimeout(() => pop(headline.current), 200); return () => clearTimeout(t); }, []);
  const [filter, setFilter] = useState('all');
  const [shown, setShown] = useState(PAGE);
  const list = r.tickets.filter(t => filter === 'all' || t.status === filter);
  return <div className="sim-detail">
    <h3>{AIS[r.key].name}</h3>
    <p className="lede">{verdict(r)}{r.brokeOn ? ' The wallet was empty by ' + day(r.brokeOn) + ' and betting stopped there.' : ''}{r.refills ? ' The wallet ran out and was topped up ' + r.refills + (r.refills > 1 ? ' times.' : ' time.') : ''}</p>
    <div className="stat-tiles">
      <div><small>Profit / loss</small><strong ref={headline} className={'sim-headline ' + cls(r.profit)}>{ron(r.profit)}</strong></div>
      <div><small>ROI</small><strong className={cls(r.roi)}>{r.settled ? pct(r.roi) : '-'}</strong></div>
      <div><small>Tickets won</small><strong>{r.won} of {r.settled}</strong><small>{r.settled ? (r.winRate * 100).toFixed(1) + '%, needed about ' + (r.breakEven * 100).toFixed(1) + '%' : ''}</small></div>
      <div><small>Average odds</small><strong>{r.settled ? r.averageOdds.toFixed(2) : '-'}</strong></div>
      <div><small>Staked in total</small><strong>{r.staked.toFixed(0)} RON</strong></div>
      <div><small title="Average value against the fair closing price">Against closing price</small><strong className={cls(r.clv)}>{r.clv === null ? '-' : pct(r.clv)}</strong></div>
    </div>
    {r.luck && <section className="luck-check" aria-labelledby={'luck-' + r.key}>
      <h4 id={'luck-' + r.key}>Luck check</h4>
      <p>{luckVerdict(r.luck)}</p>
      <dl>
        <div><dt>Actual result</dt><dd className={cls(r.luck.profit)}>{ron(r.luck.profit)}</dd></div>
        <div><dt>Without its {r.luck.best} luckiest {r.luck.best === 1 ? 'ticket' : 'tickets'}</dt><dd className={cls(r.luck.withoutBest)}>{ron(r.luck.withoutBest)}</dd></div>
        <div><dt>Expected with the market’s chances</dt><dd className={cls(r.luck.expected)}>{ron(r.luck.expected)}</dd></div>
        <div><dt>Replays at least this good</dt><dd>{(r.luck.asGood * 100).toFixed(r.luck.asGood < 0.01 ? 1 : 0)}%</dd></div>
      </dl>
      <small>Each of its {r.luck.tickets} tickets replayed 2,000 times, winning as often as the closing prices (bookmaker margin removed) say it should. Same stakes, no top-ups.</small>
    </section>}
    <Moments h={r.highlights} />
    <Curve curve={r.curve} />
    <MonthChart months={r.months} />
    {r.months.length > 0 && <div className="table-wrap"><table className="stats-table">
      <caption>Month by month</caption>
      <thead><tr><th scope="col">Month</th><th scope="col">Tickets</th><th scope="col">Won</th><th scope="col">Profit / loss</th></tr></thead>
      <tbody>{r.months.map(m => <tr key={m.month}><th scope="row">{monthName(m.month)}</th><td>{m.tickets}</td><td>{m.won}</td><td className={cls(m.profit)}>{ron(m.profit)}</td></tr>)}</tbody>
    </table></div>}
    {!r.tickets.length && r.settled > 0 && <p className="muted">This is the ready-made summary. Run the simulation to see every ticket and why it was placed.</p>}
    {r.tickets.length > 0 && <>
      <div className="controls sim-filter"><label>Tickets<select value={filter} onChange={e => { setFilter(e.target.value); setShown(PAGE); }}>
        {['all', 'won', 'lost'].map(v => <option key={v} value={v}>{v === 'all' ? 'All' : v === 'won' ? 'Won' : 'Lost'}</option>)}</select></label></div>
      <ul className="sim-tickets">{list.slice(0, shown).map(t => <li key={t.id}><details>
        <summary><span>{day(t.datePlaced)} · {t.selections.length} {t.selections.length > 1 ? 'matches' : 'match'} at {Number(t.totalOdds).toFixed(2)} · {Number(t.stake).toFixed(2)} RON</span>
          <b className={cls(ticketProfit(t))}>{t.status === 'won' || t.status === 'lost' ? ron(ticketProfit(t)) : t.status}</b></summary>
        <ul className="sim-legs">{t.selections.map((s, i) => <li key={i}>{s.matchTitle} · {s.selection} at {Number(s.price).toFixed(2)}{s.result ? ' · final ' + s.result.replace('–', '-') : ''}</li>)}</ul>
        <p className="sim-why">{t.explanation}</p>
      </details></li>)}</ul>
      {list.length > shown && <button type="button" className="sim-more" onClick={() => setShown(n => n + PAGE)}>Show more tickets ({list.length - shown} left)</button>}
    </>}
  </div>;
}

export default function Simulator() {
  const [ai, setAi] = useState('all');
  const [period, setPeriod] = useState(SIM_PERIODS[0].key);
  const [leagues, setLeagues] = useState('all');
  const [start, setStart] = useState('200');
  const [refill, setRefill] = useState('stop');
  const [progress, setProgress] = useState(null);
  const [report, setReport] = useState(null);
  const [ran, setRan] = useState('');
  const [picked, setPicked] = useState(null);
  const [error, setError] = useState(null);
  const worker = useRef(null);
  const amount = Number(start);
  const valid = Number.isFinite(amount) && amount >= 50 && amount <= 100000;

  useEffect(() => () => worker.current?.terminate(), []);
  // A ready-made run of every AI over this year, so the graphs are there at once.
  useEffect(() => {
    let active = true;
    fetch(new URL(import.meta.env.BASE_URL + 'sim/report.json', document.baseURI)).then(r => r.ok ? r.json() : null).then(d => {
      const known = d?.rows.filter(r => AIS[r.key]);
      if (!active || !known?.length) return;
      setReport(old => old || known);
      setPicked(old => old || known[0].key);
      setRan(old => old || SIM_PERIODS.find(p => p.key === d.period)?.name + ', 11 leagues, starting with ' + d.start + ' RON, games up to ' + day(d.upTo));
    }).catch(() => {});
    return () => { active = false; };
  }, []);
  const stop = () => { worker.current?.terminate(); worker.current = null; setProgress(null); };

  function run() {
    stop();
    setError(null); setReport(null); setProgress(0);
    const w = worker.current = new Worker(new URL('../workers/simulator.js', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }) => {
      if (data.progress !== undefined) return setProgress(data.progress);
      if (data.error) setError(data.error);
      else { setReport(data.report); setPicked(data.report[0]?.key); }
      stop();
    };
    w.onerror = () => { setError('The simulation could not start in this browser.'); stop(); };
    const chosen = SIM_PERIODS.find(p => p.key === period);
    setRan(chosen.name + ', ' + (leagues === 'all' ? '11 leagues' : leagues === 'rou' ? 'Liga 1 (Romania)' : 'top 5 leagues') + ', starting with ' + amount + ' RON');
    w.postMessage({ base: new URL(import.meta.env.BASE_URL + 'sim/', document.baseURI).href,
      seasons: chosen.seasons, from: chosen.from, leagues: leagues === 'all' ? Object.keys(SIM_LEAGUES) : leagues === 'rou' ? ['ROU'] : TOP5,
      keys: ai === 'all' ? SIM_KEYS : [ai], start: amount, refill: refill === 'refill' });
  }

  const current = report?.find(r => r.key === picked);
  return <section className="simulator border-y border-white/15 py-7">
    <h2 className="text-2xl font-bold mb-2">Season simulator</h2>
    <p className="text-gray-300">Plays past matches again, one day at a time, with the same code the AIs use live. Each day they see only the matches of the next 72 hours and the results known by then, never the future.</p>
    <div className="controls">
      <label>AI<select value={ai} onChange={e => setAi(e.target.value)}><option value="all">All AIs (slower)</option>{SIM_KEYS.map(k => <option key={k} value={k}>{AIS[k].name}</option>)}</select></label>
      <label>Period<select value={period} onChange={e => setPeriod(e.target.value)}>{SIM_PERIODS.map(p => <option key={p.key} value={p.key}>{p.name}</option>)}</select></label>
    </div>
    <details className="more-options"><summary>More options: leagues, money</summary><div className="controls">
      <label>Leagues<select value={leagues} onChange={e => setLeagues(e.target.value)}><option value="all">11 European leagues</option><option value="top5">Top 5 only</option><option value="rou">Liga 1 (Romania)</option></select></label>
      <label>Starting money (RON)<input type="number" min="50" max="100000" step="50" value={start} onChange={e => setStart(e.target.value)} aria-invalid={!valid} /></label>
      <label>When the money runs out<select value={refill} onChange={e => setRefill(e.target.value)}><option value="stop">Stop betting</option><option value="refill">Add the starting amount again</option></select></label>
    </div></details>
    {(ai === 'all' ? SIM_KEYS : [ai]).filter(k => AIS[k].simNote).map(k => <p key={k} className="muted">{AIS[k].name}: {AIS[k].simNote}</p>)}
    {!valid && <p className="muted">Enter a starting amount between 50 and 100000 RON.</p>}
    <div className="sim-actions">
      {progress === null ? <button type="button" className="sim-run" disabled={!valid} onClick={e => { windUp(e.currentTarget); run(); }}>Run simulation</button>
        : <><button type="button" className="sim-run" onClick={stop}>Cancel</button><progress max="1" value={progress} aria-label="Simulation progress" /><span>{Math.round(progress * 100)}%</span></>}
    </div>
    {error && <p role="alert" className="muted">{error}</p>}
    {report && <div aria-live="polite">
      <div className="table-wrap"><table className="stats-table">
        <caption>{ran}</caption>
        <thead><tr><th scope="col">AI</th><th scope="col">Profit / loss</th><th scope="col">ROI</th><th scope="col">Won-lost</th><th scope="col" title="Profit if its 3 biggest wins had been lost">Without 3 best</th><th scope="col" title="Share of replays with the market's chances that did at least this well">Luck</th><th scope="col" title="Largest fall from a peak">Max drop</th><th scope="col">Ended with</th><th scope="col">Money</th></tr></thead>
        <tbody>{report.map(r => <tr key={r.key}><th scope="row">{report.length > 1 ? <button type="button" className="sim-pick" aria-pressed={r.key === picked} onClick={() => setPicked(r.key)}>{AIS[r.key].name}</button> : AIS[r.key].name}</th>
          <td className={cls(r.profit)}>{ron(r.profit)}</td><td className={cls(r.roi)}>{r.settled ? pct(r.roi) : '-'}</td><td>{r.won}-{r.lost}</td>
          <td className={cls(r.luck?.withoutBest ?? 0)}>{r.luck ? ron(r.luck.withoutBest) : '-'}</td><td>{r.luck ? (r.luck.asGood < 0.01 ? '<1' : Math.round(r.luck.asGood * 100)) + '%' : '-'}</td>
          <td>{r.drawdown ? '−' + (r.drawdown * 100).toFixed(0) + '%' : '-'}</td><td>{r.balance.toFixed(2)} RON</td>
          <td>{r.brokeOn ? 'ran out ' + day(r.brokeOn) : r.refills ? r.refills + ' × topped up' : ['slips', 'reborn', 'rebornPlus'].includes(r.key) && r.balance < 60 ? 'too low for 60 RON bets' : 'lasted'}</td></tr>)}</tbody>
      </table></div>
      {report.length > 1 && <><h3 className="sim-sub">Won and lost</h3><WinLossChart report={report} picked={picked} onPick={setPicked} />
        <h3 className="sim-sub">Profit over time</h3><CompareChart report={report} picked={picked} onPick={setPicked} /></>}
      {current && <Detail key={current.key + ran} r={current} />}
    </div>}
    <details className="sim-notes"><summary>What this simulation can and cannot show</summary><ul>
      <li>Prices are Bet365 pre-match prices; Betano and DraftKings differ a little. Archived prices were collected a day or two before the weekend, so the AIs may see some of them slightly early. They never see results.</li>
      <li>Liga 1 (Romania): the archive has closing prices only, so the AIs bet at the closing price there. Beating the close means nothing in those games, only the profit counts, and nothing on goals lines or handicaps. The 60/10 family and RATIONMEAL bet only in the big leagues, so they place nothing there.</li>
      <li>Domestic leagues only: no European cups and no domestic cups, so 60/10 REBORN cannot apply its European-game rule and has fewer matches. Its bombs look 72 hours ahead here, 7 days live.</li>
      <li>The Skeptic and The Skeptic Unhinged get the best price among all archived bookmakers here, including some that are hard to open accounts with; live they see about 20 bookmakers, for the Premier League and LaLiga.</li>
      <li>60/10 REBORN+ uses a worked-out X2 price and an estimated Bet Builder price, here and live.</li>
      <li>Seasons before 2019/20 have no Bet365 goals prices: the average of all bookmakers stands in, and there are no closing goals prices. No rule was chosen on 2013/14 to 2021/22, so those seasons are a fair test too.</li>
      <li>The Pinnacle prices used by the price-comparison AIs are unreliable from 2025/26 on, so those seasons use the Betfair Exchange.</li>
      <li>The AIs get one pass a day here, one every 15 minutes live, and the models are refitted every 3 days.</li>
      <li>The running season is refreshed every week. No rule was chosen on 2026/27 matches, so it is the fairest period here, but also the shortest.</li>
      <li>Some rules were chosen after looking at the seasons since 2022/23, so a good result there is not proof of future profit.</li>
    </ul><p>Season data: <a href="https://www.football-data.co.uk/data.php" target="_blank" rel="noreferrer">football-data.co.uk</a></p></details>
  </section>;
}
