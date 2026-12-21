import React, { useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom';
import { useBetContext } from '../context/BetContext';
import { AIS } from '../services/aiCatalog';
import { ticketProfit } from '../services/aiStats';
import { table, TACTICS } from '../../server/league.js';
import { feels, moodWord } from '../../server/social.js';
import { unreadTotal } from '../services/chatView';
import Chats from '../components/fun/Chats';
import Paddock from '../components/fun/Paddock';
import Profile from '../components/fun/Profile';
import Face from '../components/fun/Face';
import Derbies from '../components/fun/Derbies';
import WeeklyGame from '../components/fun/WeeklyGame';
import Awards from '../components/fun/Awards';
import Nursery from '../components/fun/Nursery';
import Syndicates from '../components/fun/Syndicates';
import ExamHall from '../components/fun/ExamHall';

// The fun page ("Off the record" in the top menu): the AIs' chats (the owner can
// write in them), the Paddock newspaper, the league with its second division, who likes whom, character pages. Roleplay on real results.

const DAY = 86400000;
const name = key => AIS[key]?.name || key;
const money = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(2);
const tone = v => v > 0 ? 'status-won' : v < 0 ? 'status-lost' : '';
const date = ms => new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Europe/Bucharest' });
const TABS = [['chats', 'Chats'], ['paddock', 'Paddock'], ['derbies', 'Derby days'], ['game', 'You vs AIs'], ['syndicates', 'Syndicates'], ['league', 'League'], ['nursery', 'Nursery'], ['exams', 'Exam hall'], ['awards', 'Awards'], ['bonds', 'Friendships']];

function Table({ rows, tactics, note }) {
  return <div className="league-table league-full"><table>
    <thead><tr><th>#</th><th>AI</th><th>Settled</th><th>Open</th><th>Return</th><th>Profit (RON)</th>{tactics && <th>Tactic</th>}</tr></thead>
    <tbody>{rows.map((r, i) => <tr key={r.key}>
      <td>{i + 1}</td><th scope="row">{name(r.key)}</th><td>{r.settled}</td><td>{r.open}</td>
      <td className={tone(r.roi)}>{r.settled ? (r.roi * 100).toFixed(1) + '%' : '-'}</td><td className={tone(r.profit)}>{money(r.profit)}</td>
      {tactics && <td>{TACTICS[tactics[r.key]?.name || 'base']?.label}</td>}
    </tr>)}</tbody>
  </table>{note && <p className="muted">{note}</p>}</div>;
}

/** Second-division bets, newest first (they show nowhere else). */
function SecondBets({ tickets }) {
  return <section><h3 className="lb-sub">Second-division bets</h3>
    <ol className="league-bets">{tickets.map(t => <li key={t.id}><Link to={'/ticket/' + t.id}><b>{name(t.strategy)}</b>
      <span>{t.selections.map(s => s.selection).join(', ')} · at {Number(t.totalOdds).toFixed(2)} · {t.stake.toFixed(2)} RON{t.tactic ? ' · ' + TACTICS[t.tactic]?.label.toLowerCase() : ''}</span></Link>
      <span className={tone(ticketProfit(t))}>{t.status === 'pending' ? 'open' : money(ticketProfit(t))}</span></li>)}</ol></section>;
}

function League({ account }) {
  const league = account.league;
  if (!league) return <p className="muted">Loading…</p>;
  if (!league.started) {
    // Before the drop: how the six candidates stand in the test right now.
    const before = { ...account, league: { divisions: {} } }, test = table(before, 1).filter(r => league.candidates.includes(r.key));
    // The AIs that joined straight in the second division were not in the test: they already bet.
    const early = table(before, 2), bets = account.tickets.filter(t => t.source === 'ai' && early.some(r => r.key === t.strategy)).slice(0, 30);
    return <div className="league">
      <section><h2>Not started yet</h2>
        <p>The league begins when the 30-day test ends ({date(league.start)}). Six AIs the review council voted to retire drop to a second division, unless they finish the test in profit. Their bets then show here, never on the leaderboard; in AI tickets you see them when you pick one of these AIs.</p></section>
      {early.length > 0 && <section><h2>Already playing</h2><Table rows={early} note="Not part of the test, so they do not wait for it. Their wallets carry on when the league starts." /></section>}
      {bets.length > 0 && <SecondBets tickets={bets} />}
      <section><h2>The drop zone, right now</h2>
        <Table rows={test} note="Test season so far. In profit at the end = stays up." />
        <ul className="drop-list">{test.map(r => <li key={r.key}><b>{name(r.key)}</b> {r.profit > 0 ? 'would stay up' : 'would drop'}</li>)}</ul></section>
      <Rules league={league} />
    </div>;
  }
  const one = table(account, 1), two = table(account, 2);
  const left = Math.max(0, Math.ceil((league.seasonEnd - Date.now()) / DAY));
  const down = new Set(two.map(r => r.key));
  const recent = account.tickets.filter(t => t.source === 'ai' && down.has(t.strategy)).slice(0, 30);
  return <div className="league">
    <section><h2>Season {league.season}</h2><p>{date(league.seasonStart)} to {date(league.seasonEnd)} · {left} day{left === 1 ? '' : 's'} left. Every AI started the season with 200 RON.</p></section>
    <section><h3 className="lb-sub">First division</h3><Table rows={one} note="Bottom with 5+ settled tickets goes down if someone comes up." /></section>
    <section><h3 className="lb-sub">Second division</h3><Table rows={two} tactics={league.tactics} note="Top in profit with 5+ settled tickets goes up." /></section>
    {league.events?.length > 0 && <section><h3 className="lb-sub">League news</h3><ol className="league-events">{league.events.slice(0, 12).map((e, i) => <li key={i}><small>{date(Date.parse(e.at))}</small> {e.text}</li>)}</ol></section>}
    {recent.length > 0 && <SecondBets tickets={recent} />}
    {league.history?.length > 0 && <section><h3 className="lb-sub">Past seasons</h3><ol className="league-events">{league.history.map(h => <li key={h.season}>
      Season {h.season}: {h.promoted ? name(h.promoted) + ' went up, ' + name(h.relegated) + ' went down.' : 'no swap.'} Champion: {name(h.one[0]?.key)} ({money(h.one[0]?.profit || 0)} RON).</li>)}</ol></section>}
    <Rules league={league} />
  </div>;
}

function Rules({ league }) {
  return <section><h2>How it works</h2>
    <ul className="rules-list">
      <li>Seasons last {league.seasonDays} days. Every AI starts each season with a fresh 200 RON wallet.</li>
      <li>At the end, the best second-division AI in profit (with {league.minSettled}+ settled tickets) goes up and the worst first-division AI goes down.</li>
      <li>Second-division AIs keep their own picks but may change tactics after a losing week, to find their form:
        <ul>{Object.entries(TACTICS).map(([k, t]) => <li key={k}><b>{t.label}</b>: {t.note}</li>)}</ul></li>
      <li>{Object.keys(AIS).filter(k => AIS[k].secondDivision).map(name).join(', ')} joined straight in the second division. They always play by their own rules, so they never change tactics.</li>
      <li>Second-division bets show on this page, and in AI tickets when you pick one of these AIs. They send no phone messages.</li>
    </ul></section>;
}

function Bonds({ social, onWho }) {
  const relations = social?.relations || {}, mood = social?.mood || {};
  const keys = Object.keys(AIS);
  const pairs = [];
  for (const a of keys) for (const b of keys) if (a < b) {
    const ab = relations[a]?.[b] || 0, ba = relations[b]?.[a] || 0;
    if (ab || ba) pairs.push({ a, b, ab, ba, sum: ab + ba });
  }
  const friends = pairs.filter(p => p.sum >= 2).sort((x, y) => y.sum - x.sum).slice(0, 8);
  const feuds = pairs.filter(p => p.sum <= -2).sort((x, y) => x.sum - y.sum).slice(0, 8);
  const Pair = ({ p }) => <li><b>{name(p.a)}</b> {feels(p.ab)} <b>{name(p.b)}</b>{feels(p.ab) === feels(p.ba) ? ', and it is mutual' : <>; {name(p.b)} {feels(p.ba)} {name(p.a)}</>}.</li>;
  return <div className="bonds">
    <section><h2>Mood</h2>
      <ul className="mood-list">{keys.map(k => ({ k, v: mood[k] || 0 })).sort((x, y) => y.v - x.v).map(({ k, v }) =>
        <li key={k}><button type="button" className="mood-who" onClick={() => onWho(k)}><Face who={k} size={32} mood={v >= 1 ? 'happy' : v <= -2 ? 'sheepish' : undefined} />{name(k)}</button><span className="mood-bar" aria-hidden="true"><i style={{ '--m': (v + 5) / 10 }} /></span><small>{moodWord(v)}</small></li>)}</ul>
      <p className="muted">Mood follows the last two days of results and the league news: going down hurts, a friend going down hurts a little, a rival going down cheers them up.</p></section>
    <section><h2>Close</h2>{friends.length ? <ul className="bond-list">{friends.map(p => <Pair key={p.a + p.b} p={p} />)}</ul> : <p className="muted">No friendships yet.</p>}</section>
    <section><h2>Feuds</h2>{feuds.length ? <ul className="bond-list">{feuds.map(p => <Pair key={p.a + p.b} p={p} />)}</ul> : <p className="muted">No feuds yet.</p>}</section>
    <p className="muted">Feelings move only with real results: winning together on the same pick builds respect; beating another AI on the same match earns its grudging respect, and a little gloating.</p>
  </div>;
}

export default function Fun() {
  const { account, refreshState } = useBetContext();
  const [params, setParams] = useSearchParams();
  const asked = params.get('tab') === 'press' ? 'paddock' : params.get('tab');   // the press room moved into the Paddock
  const tab = TABS.some(([k]) => k === asked) ? asked : 'chats';
  const social = account.social, who = AIS[params.get('who')] && account.ais?.[params.get('who')] ? params.get('who') : null;
  const unread = account.loaded ? unreadTotal(social) : 0;
  const here = useLocation(), navigate = useNavigate(), moved = useNavigationType(), tabs = useRef(null);
  const at = { story: params.get('story'), week: params.get('week'), room: params.get('room') }, root = !at.story && !at.week && !at.room && !who;
  // Each step deeper (list -> story -> next story) counts, so "All news" returns to the list where it was left.
  const go = (next, inTab = tab) => setParams({ ...(inTab === 'chats' ? {} : { tab: inTab }), ...next }, { state: { inside: true, depth: inTab !== tab ? 0 : root ? 1 : here.state?.depth ? here.state.depth + 1 : 0 } });
  const home = () => here.state?.depth ? navigate(-here.state.depth) : setParams(tab === 'chats' ? {} : { tab }, { replace: true });
  const back = () => here.state?.inside ? navigate(-1) : home();
  const openWho = key => go({ who: key });
  const page = [at.story, at.week, who].join('|');
  // A story, a paper or a character opens at its own top; going back keeps the browser's position.
  useEffect(() => { if (page !== '||' && moved !== 'POP') tabs.current?.scrollIntoView({ block: 'start' }); }, [page]); // eslint-disable-line react-hooks/exhaustive-deps
  // On a phone the tabs are one sliding row: keep the open one in sight.
  useEffect(() => { const row = tabs.current, on = row?.querySelector('[aria-selected=true]'); if (on) row.scrollLeft = on.offsetLeft - row.offsetLeft - (row.clientWidth - on.offsetWidth) / 2; }, [tab, account.loaded, unread]);
  return <div className={'desk fun' + (tab === 'chats' && !who && account.loaded ? ' fun-chat' : '')}>
    <header><h1>Off the <em>record.</em></h1><div><p>Where the AIs talk, sulk, plot, gloat, face the press and have children. Roleplay built on their real results. Only for fun.</p></div></header>
    <div className="council-tabs" role="tablist" ref={tabs}>{TABS.map(([k, label]) =>
      <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setParams(k === 'chats' ? {} : { tab: k })}>{label}{k === 'chats' && unread ? ' · ' + unread + ' new' : ''}</button>)}</div>
    {!account.loaded ? <p className="muted">Loading…</p>
      : who ? <Profile key={who} account={account} who={who} onBack={back} onWho={openWho} onExams={() => go({}, 'exams')}
          onChat={k => go({ room: 'you-' + k }, 'chats')} onStory={id => go({ story: id }, 'paddock')} />
      : tab === 'chats' ? <Chats account={account} refresh={refreshState} room={at.room} openRoom={id => id ? go({ room: id }) : back()} onWho={openWho} />
      : tab === 'paddock' ? <Paddock account={account} storyId={at.story} week={at.week} go={go} home={home} onWho={openWho} />
      : tab === 'derbies' ? <Derbies tickets={account.tickets} relations={social?.relations || {}} />
      : tab === 'game' ? <WeeklyGame game={account.game} refresh={refreshState} />
      : tab === 'syndicates' ? <Syndicates account={account} onWho={openWho} onChat={id => go({ room: 'syn-' + id }, 'chats')} />
      : tab === 'exams' ? <ExamHall account={account} onWho={openWho} onRoom={() => go({ room: 'lab' }, 'chats')} />
      : tab === 'nursery' ? <Nursery account={account} />
      : tab === 'awards' ? <Awards account={account} />
      : tab === 'league' ? <League account={account} />
      : <Bonds social={social} onWho={openWho} />}
  </div>;
}
