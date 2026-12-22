import React from 'react';
import { Check, X } from 'lucide-react';
import { IDEA_OUTCOMES } from '../../services/ideaOutcomes';
import { AIS } from '../../services/aiCatalog';
import Face from './Face';

// The exams of the Alchemist (server/alchemist.js) and what the others found at night school (server/research.js).
const ZONE = 'Europe/Bucharest', name = key => AIS[key]?.name || key;
const num = n => Math.round(n).toLocaleString('en-GB');
const signed = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v * 100).toFixed(1) + '%';
const ron = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2) + ' RON';
const tone = v => v > 0 ? 'status-won' : v < 0 ? 'status-lost' : '';
const day = iso => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: ZONE });
const odds = p => p < 1e-5 ? 'under 1 in 100,000' : '1 in ' + num(1 / p);
const units = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(0) + ' units';
const season = s => '20' + s.slice(0, 2) + '/' + s.slice(2);

const CHECKS = {
  n: ['Enough bets', () => 'at least 100', r => num(r.n)],
  luck: ['Not luck', r => odds(r.mark) + ' or rarer', r => r.profit > 0 ? odds(r.luck) : 'no profit'],
  seasons: ['Season after season', () => '3 of 4 in profit', r => r.plus + ' of 4'],
  best: ['Without its 5 best wins', () => 'still in profit', r => units(r.withoutBest)],
  close: ['Better than the closing price', () => 'above 0%', r => r.close === null ? 'unknown' : signed(r.close)],
};

function Exam({ e, onWho }) {
  const yes = Object.keys(e.guesses).filter(k => e.guesses[k]), no = Object.keys(e.guesses).filter(k => !e.guesses[k]);
  const Guess = ({ label, keys }) => keys.length > 0 && <div><dt>{label}</dt><dd className="syn-faces">{keys.map(k => <button key={k} type="button" onClick={() => onWho(k)} aria-label={'About ' + name(k)} title={name(k)}><Face who={k} size={34} /></button>)}</dd></div>;
  return <article className="syn exam">
    <header><span className="exam-mark" data-passed={e.passed || undefined}>{e.passed ? 'Passed' : 'Failed'}</span><div><h3>Exam {e.number}</h3><small>{day(e.at)}, after {num(e.tried)} ideas{e.from && AIS[e.from] ? ', borrowed from ' + name(e.from) : ''}</small></div></header>
    <p className="exam-idea">{e.words}</p>
    <dl><div><dt>In practice, 10 seasons</dt><dd className={tone(e.practice.roi)}>{signed(e.practice.roi)}</dd></div><div><dt>In the exam, 4 new seasons</dt><dd className={tone(e.result.roi)}>{e.result.n ? signed(e.result.roi) : 'no bets'}</dd></div></dl>
    <table className="exam-checks"><thead><tr><th scope="col">Check</th><th scope="col">Needed</th><th scope="col">Got</th><th><span className="sr-only">Held</span></th></tr></thead>
      <tbody>{e.result.checks.map(c => { const [label, need, got] = CHECKS[c.id]; return <tr key={c.id}><th scope="row">{label}</th><td>{need(e.result)}</td><td>{got(e.result)}</td><td>{c.ok ? <Check size={17} aria-label="yes" /> : <X size={17} aria-label="no" />}</td></tr>; })}</tbody></table>
    <details className="syn-past"><summary>Season by season</summary><ul>{[...e.result.seasons].reverse().map(s => <li key={s.season}><span>{season(s.season)}<small>{s.n} bets</small></span><span className={tone(s.profit)}>{units(s.profit)}</span></li>)}</ul></details>
    <dl><Guess label="Expected a pass" keys={yes} /><Guess label="Expected a fail" keys={no} /></dl>
  </article>;
}

const STATUS = { playing: 'Playing now', dropped: 'Dropped', rested: 'Resting' };
const VERDICT = { clear: 'Clear result', maybe: 'Could be luck', nothing: 'Nothing found' };
const ANSWER = { yes: 'On the list', no: 'Left out' };
const cap = t => t.charAt(0).toUpperCase() + t.slice(1);

export default function ExamHall({ account, onWho, onRoom }) {
  const a = account.alchemy, findings = account.research?.findings || [], ideas = account.research?.ideas || [];
  const listed = ideas.filter(i => i.answer === 'yes').length, waiting = ideas.filter(i => !i.answer).length;
  const passed = a?.exams.filter(e => e.passed).length || 0;
  const next = !a ? null : !a.exams.length ? (a.tried < a.first ? 'after ' + num(a.first - a.tried) + ' more ideas' : 'as soon as an idea is good enough') : 'Sunday evening';
  return <div className="syndicates exams">
    <section><h2>The Alchemist’s exams</h2>
      <p>Every night The Alchemist invents betting rules and tries them on ten old seasons. At most once a week, the best one is questioned by the others and then tested on four seasons it has never seen. One try per idea, and the pass mark gets harder with every exam. Most will fail. That is the point.</p>
      {a && <dl className="exam-now"><div><dt>Ideas tried</dt><dd>{num(a.tried)}</dd></div><div><dt>Exams</dt><dd>{a.exams.length}</dd></div><div><dt>Passed</dt><dd>{passed}</dd></div><div><dt>Luck allowed next time</dt><dd>{odds(a.mark)}</dd></div><div><dt>Next exam</dt><dd>{next}</dd></div></dl>}
      <button type="button" onClick={onRoom}>Open the exam room</button></section>
    {a?.strategies.length > 0 && <section><h2>On real weekends</h2><ul className="syn-ended">{a.strategies.map(s => <li key={s.id}><span><b>{STATUS[s.status]}, from exam {s.exam}</b><small className="muted">{s.words}{s.why ? ' ' + s.why : ''}</small><small className="muted">{s.live.n ? s.live.won + ' of ' + s.live.n + ' bets won' : 'No result yet'}{s.live.open ? ', ' + s.live.open + ' open' : ''}</small></span><span className={tone(s.live.profit)}>{s.live.n ? ron(s.live.profit) : ''}</span></li>)}</ul></section>}
    {a?.exams.length > 0 ? <section><h2>Papers</h2><div className="syn-list">{a.exams.map(e => <Exam key={e.id} e={e} onWho={onWho} />)}</div></section>
      : <section><h2>Papers</h2><p>No exam yet. The first one comes {next || 'when the search has started'}.</p></section>}
    {a?.shelf.length > 0 && <section><h2>Best ideas in practice</h2><p>These look good on the seasons they were built on, which proves nothing yet.</p><ul className="syn-ended">{a.shelf.map(s => <li key={s.words}><span>{s.words}<small className="muted">{num(s.n)} bets. {s.ready ? 'Good enough to sit an exam.' : 'Not good enough for an exam.'}</small></span><span>{signed(s.roi)}</span></li>)}</ul></section>}
    <section><h2>Night school of the others</h2>{findings.length ? <ul className="syn-ended">{findings.map(f => <li key={f.id}><span><b>{f.title}</b><span>{f.text}</span><small className="muted">{name(f.key)}, {day(f.at)}</small></span><span className="exam-verdict">{VERDICT[f.verdict] || ''}</span></li>)}</ul>
      : <p>No paper handed in yet. {account.research?.job ? name(account.research.job.key) + ' is working on: ' + account.research.job.title : 'One AI studies each night.'}</p>}</section>
    <section className="exam-ideas"><h2>Ideas for after the test</h2>
      <p>What the AIs asked for after their night school, and your answer in their chat. Nothing here changes a bet by itself: the ideas on the list are built, tested on the old seasons and switched on only if they hold up. What became of each one is written under it.{ideas.length ? ' ' + listed + ' on the list' + (waiting ? ', ' + waiting + ' waiting for your answer' : '') + '.' : ''}</p>
      {ideas.length ? <ul className="syn-ended">{ideas.map(i => <li key={i.id + i.at}><span><b>{cap(i.text)}</b><small className="muted">{i.kind === 'source' ? 'A new source of data' : 'A change to its own rules'}, asked by {name(i.by)} on {day(i.at)}{i.answeredAt ? '; answered ' + day(i.answeredAt) : ''}</small>{i.answer === 'yes' && IDEA_OUTCOMES[i.text] && <small className="idea-outcome">{IDEA_OUTCOMES[i.text].text}</small>}</span><span className="exam-verdict" data-answer={i.answer || 'waiting'}>{ANSWER[i.answer] || 'Waiting'}</span></li>)}</ul>
        : <p className="muted">No ideas yet. They come with the night school's papers.</p>}</section>
  </div>;
}
