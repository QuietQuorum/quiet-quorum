import React from 'react';
import { AIS } from '../services/aiCatalog';

const day = t => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const signed = v => (v > 0.004 ? '+' : v < -0.004 ? '−' : '') + Math.abs(v).toFixed(0);

/** Profit of every simulated AI on one chart; the chosen one stands out. */
export function CompareChart({ report, picked, onPick }) {
  const series = report.filter(r => r.curve.length > 1);
  if (!series.length) return null;
  const W = 900, H = Math.max(300, series.length * 17 + 70), L = 56, R = 120, T = 16, B = 28;
  const t0 = Math.min(...series.map(r => r.curve[0].t)), t1 = Math.max(...series.map(r => r.curve.at(-1).t));
  const all = series.flatMap(r => r.curve.map(p => p.profit));
  let lo = Math.min(0, ...all), hi = Math.max(0, ...all);
  if (hi - lo < 1) { hi += 1; lo -= 1; }
  const x = t => L + (t1 === t0 ? 0 : (t - t0) / (t1 - t0)) * (W - L - R), y = v => T + (hi - v) / (hi - lo) * (H - T - B);
  // Labels keep their order and never overlap or leave the chart.
  const ends = series.map(r => ({ r, v: r.curve.at(-1).profit, y: y(r.curve.at(-1).profit) })).sort((a, b) => b.v - a.v);
  ends.forEach((e, i) => { e.y = Math.max(e.y, i ? ends[i - 1].y + 16 : T); });
  const over = ends.at(-1).y - (H - B);
  if (over > 0) for (let i = ends.length - 1, limit = H - B; i >= 0; i--, limit -= 16) ends[i].y = Math.min(ends[i].y, limit);
  const path = r => [...r.curve, { t: t1, profit: r.curve.at(-1).profit }].map((p, i) => (i ? 'H' + x(p.t).toFixed(1) + 'V' : 'M' + x(p.t).toFixed(1) + ',') + y(p.profit).toFixed(1)).join('');
  return <figure className="profit-chart compare-chart"><div className="compare-scroll"><svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Profit of each AI over the simulated period">
    {[...new Set([lo, 0, hi])].map(v => <g key={v} className={v === 0 ? 'zero' : 'grid'}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} /><text x={L - 8} y={y(v) + 4} textAnchor="end">{signed(v)}</text></g>)}
    <text className="axis" x={L} y={H - 6}>{day(t0)}</text><text className="axis" x={W - R} y={H - 6} textAnchor="end">{day(t1)}</text>
    {series.map(r => <path key={r.key} d={path(r)} className={'series ' + (r.key === picked ? 'is-picked' : 'is-other')} />)}
    {ends.map(e => <text key={e.r.key} x={W - R + 8} y={e.y + 4} className={'end-label ' + (e.r.key === picked ? 'is-picked' : 'is-other')} onClick={() => onPick(e.r.key)}>{AIS[e.r.key].short} {signed(e.v)}</text>)}
  </svg></div><figcaption>Profit in RON. Choose an AI in the table, or its label here, to highlight it. A top-up is not counted as profit.</figcaption></figure>;
}

/** Won and lost tickets per AI, with the win rate its odds needed to break even. */
export function WinLossChart({ report, picked, onPick }) {
  const rows = report.filter(r => r.settled).sort((a, b) => b.winRate - a.winRate);
  if (!rows.length) return null;
  return <figure className="profit-chart winloss"><ul>{rows.map(r => <li key={r.key} className={r.key === picked ? 'is-picked' : ''}>
    <button type="button" onClick={() => onPick(r.key)} aria-pressed={r.key === picked}>{AIS[r.key].name}</button>
    <div className="winloss-bar" role="img" aria-label={r.won + ' won, ' + r.lost + ' lost; needed ' + (r.breakEven * 100).toFixed(0) + '% to break even'}>
      <i className="won" style={{ width: r.winRate * 100 + '%' }} /><i className="lost" style={{ width: (1 - r.winRate) * 100 + '%' }} /><em style={{ left: r.breakEven * 100 + '%' }} />
    </div>
    <span><b>{(r.winRate * 100).toFixed(1)}%</b> {r.won} won, {r.lost} lost</span></li>)}</ul>
    <figcaption>Green is won, red is lost. The white mark is the win rate the AI’s own odds need to break even: green has to reach it. Equal stakes are assumed for the mark.</figcaption></figure>;
}

/** Won tickets above the line, lost below, month by month. */
export function MonthChart({ months }) {
  if (months.length < 2) return null;
  const W = 900, H = 210, L = 36, B = 24, top = Math.max(...months.map(m => m.won), 1), bottom = Math.max(...months.map(m => m.tickets - m.won), 1);
  const unit = (H - B - 34) / (top + bottom), zero = 17 + top * unit, step = (W - L) / months.length, w = Math.min(46, step * 0.6);
  return <figure className="profit-chart"><svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Won and lost tickets per month">
    <line x1={L} x2={W} y1={zero} y2={zero} stroke="#777" />
    {months.map((m, i) => { const cx = L + step * (i + 0.5), lost = m.tickets - m.won; return <g key={m.month}>
      <rect x={cx - w / 2} y={zero - m.won * unit} width={w} height={m.won * unit} className="bar-won" /><rect x={cx - w / 2} y={zero} width={w} height={lost * unit} className="bar-lost" />
      {m.won > 0 && <text x={cx} y={zero - m.won * unit - 5} textAnchor="middle">{m.won}</text>}{lost > 0 && <text x={cx} y={zero + lost * unit + 13} textAnchor="middle">{lost}</text>}
      <text x={cx} y={H - 4} textAnchor="middle" className="axis">{new Date(m.month + '-15T12:00Z').toLocaleDateString(undefined, { month: 'short' })}</text></g>; })}
  </svg><figcaption>Tickets won (above) and lost (below) each month.</figcaption></figure>;
}
