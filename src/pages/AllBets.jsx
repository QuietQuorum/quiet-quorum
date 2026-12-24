import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, ChevronDown, Cpu, RefreshCw, Search } from 'lucide-react';
import { jointMarket } from '../services/jointMarket';
import { fixtureDay } from '../services/fixtureDay';
import { flyToSlip } from '../services/motion';
import { useBetContext } from '../context/BetContext';
import AIAnalysisModal from '../components/AIAnalysisModal';

// Markets: every fixture in the feed with its 1X2 price, the goals and handicap lines on request,
// a "worth a bet" filter from the conclave, and the screen that builds tickets for you.

const DAYS = ['All', 'Today', 'Tomorrow', 'Upcoming'];
const SHORT_LEAGUES = 9, PAGE = 60;
const BIG = /^(uefa|english premier league|laliga$|(german )?bundesliga$|(italian )?serie a$|(french )?ligue 1$|eredivisie|liga portugal)/i;
const uefaFirst = (a, b) => Number(b.startsWith('UEFA')) - Number(a.startsWith('UEFA'));
const time = d => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Bucharest', hour12: false });
const quotedOdds = m => m.bookmakers?.some(b => b.markets?.some(k => k.outcomes?.some(o => Number.isFinite(o.price) && o.price > 1)));

function OddsButton({ label, price, picked, disabled, onPick, wide }) {
  const ok = Number(price) > 1;
  return <button type="button" className={'mk-odd' + (wide ? ' wide' : '')} aria-pressed={picked} disabled={disabled || !ok} onClick={onPick}>
    <small>{label}</small><b>{ok ? Number(price).toFixed(2) : '-'}</b>
  </button>;
}

function MatchRow({ match, bets, ruling, onPick }) {
  const [open, setOpen] = useState(false);
  const book = match.bookmakers?.find(b => b.markets?.some(m => m.key === 'h2h')) || match.bookmakers?.[0];
  const h2h = book?.markets?.find(m => m.key === 'h2h')?.outcomes || [];
  const price = name => h2h.find(o => o.name === name)?.price;
  const others = ['total', 'handicap'].flatMap(key => match.bookmakers?.flatMap(b => b.markets || []).filter(m => m.key === key).slice(0, 1) || []);
  const date = new Date(match.commence_time);
  const day = fixtureDay(date) === fixtureDay() ? 'Today' : fixtureDay(date) === fixtureDay(new Date(), 1) ? 'Tomorrow' : fixtureDay(date);
  const closed = match.archived || date <= new Date() || (match.statusName && match.statusName !== 'STATUS_SCHEDULED');
  const inSlip = selection => bets.some(b => b.matchId === match.id && b.selection === selection);
  return <li className="mk-row" data-closed={closed || undefined}>
    <div className="mk-when"><small>{day}</small><b>{time(date)}</b>{closed && <em>{match.archived ? 'Snapshot' : match.statusLabel || 'Started'}</em>}</div>
    <div className="mk-teams">
      <b>{match.home_team}</b><b>{match.away_team}</b>
      <div className="mk-meta">
        <Link to={'/match/' + match.id} className="stats-link">Stats and model <ArrowUpRight size={13} aria-hidden="true" /></Link>
        {book && h2h.length > 0 && <span>{book.title}{closed ? ' · pre-match odds' : ''}</span>}
        {others.length > 0 && <button type="button" className="mk-more" aria-expanded={open} onClick={() => setOpen(v => !v)}>
          {open ? 'Fewer markets' : others.length + ' more market' + (others.length > 1 ? 's' : '')} <ChevronDown size={13} aria-hidden="true" /></button>}
      </div>
      {ruling && <div className="worth-badge" data-grade={ruling.grade}><b>{ruling.grade} bet</b> {ruling.headline}</div>}
    </div>
    <div className="mk-1x2">
      {[[match.home_team, '1'], ['Draw', 'X'], [match.away_team, '2']].map(([name, label]) =>
        <OddsButton key={label} label={label} price={price(name)} picked={inSlip(name)} disabled={closed} onPick={e => onPick(match, name, price(name), e)} />)}
    </div>
    {open && <div className="mk-extra">{others.map(market => <div key={market.key}>
      <h4>{market.title}</h4>
      <div className="mk-extra-grid">{market.outcomes.map(o => {
        const selection = market.title + ' - ' + o.name;
        return <OddsButton key={o.name} wide label={o.name} price={o.price} picked={inSlip(selection)} disabled={closed}
          onPick={e => onPick(match, selection, o.price, e, { market: market.key, side: o.side, line: o.line })} />;
      })}</div>
    </div>)}</div>}
  </li>;
}

/**
 * When the filter finds little: the three matches nearest to a good bet, with how far off they are. Most matches have
 * one bookmaker and its margin, so a real good bet is rare; this shows what came closest and what price would do it.
 */
function Closest({ matches, rulings, filtered, worth }) {
  const good = filtered.length;
  if (worth === 'fair' ? good > 3 : good > 0) return null;
  const now = Date.now();
  const near = matches.filter(m => Date.parse(m.commence_time) > now && Number.isFinite(rulings[m.id]?.value) && rulings[m.id].grade !== 'good')
    .sort((a, b) => rulings[b.id].value - rulings[a.id].value).slice(0, 3);
  if (!near.length) return null;
  return <section className="mk-closest" aria-label="Closest to a good bet">
    <h2>Closest to a good bet</h2>
    <p className="muted">No match clears the bar right now. Most games here have one bookmaker, and its margin of about 5% hides most value. These came nearest; a better price at your own bookmaker could turn them.</p>
    <ol>{near.map(m => { const r = rulings[m.id], at = r.price * (1.03 / (1 + r.value));
      return <li key={m.id}><Link to={'/match/' + m.id}><b>{m.home_team} vs {m.away_team}</b></Link><span>{r.label} at {r.price.toFixed(2)}: {((1 + r.value)).toFixed(2)} RON back per 1 RON. {r.value >= 0.03 ? 'The price is enough, but too few AIs back it.' : 'Good from about ' + at.toFixed(2) + '.'}</span></li>; })}</ol>
  </section>;
}

export default function AllBets() {
  const { addBet, bets, oddsFeed, account } = useBetContext();
  const { matches, loading, error: feedError, refreshing, updatedAt } = oddsFeed;
  const [query, setQuery] = useState('');
  const [quoted, setQuoted] = useState(true);
  const [includeFinished, setIncludeFinished] = useState(false);
  const [league, setLeague] = useState('All');
  const [day, setDay] = useState('All');
  const [allLeagues, setAllLeagues] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [screenOpen, setScreenOpen] = useState(false);

  // Worth a bet: the conclave's verdict on each match, loaded only when the filter is used.
  const [worth, setWorth] = useState('all');
  const [conclaveLib, setConclaveLib] = useState(null);
  useEffect(() => { if (worth !== 'all' && !conclaveLib) import('../services/conclave').then(setConclaveLib).catch(() => setWorth('all')); }, [worth, conclaveLib]);
  const rulings = useMemo(() => {
    if (!conclaveLib || worth === 'all') return null;
    const out = {}, now = Date.now();
    for (const m of matches) {
      if (!(Date.parse(m.commence_time) > now)) continue;
      try { out[m.id] = conclaveLib.conclave(m, { state: account, insight: oddsFeed.insights?.[m.id], now }).ruling; } catch { /* no 1X2 prices */ }
    }
    return out;
  }, [conclaveLib, worth, matches, account, oddsFeed.insights]);

  const leagues = useMemo(() => [...new Set(matches.map(m => m.sport_title))].sort((a, b) => uefaFirst(a, b) || a.localeCompare(b)), [matches]);
  const shownLeagues = useMemo(() => {
    if (allLeagues || leagues.length <= SHORT_LEAGUES) return leagues;
    const count = name => matches.filter(m => m.sport_title === name).length;
    const rank = name => (BIG.test(name) ? 1000 : 0) + count(name);
    const top = [...leagues].sort((a, b) => rank(b) - rank(a)).slice(0, SHORT_LEAGUES - 1);
    return leagues.filter(l => top.includes(l) || l === league);
  }, [allLeagues, leagues, matches, league]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase(), today = fixtureDay(), tomorrow = fixtureDay(new Date(), 1), now = Date.now();
    return matches.filter(m => {
      if (!includeFinished && (!(Date.parse(m.commence_time) > now) || (m.statusName && m.statusName !== 'STATUS_SCHEDULED'))) return false;
      if (quoted && !quotedOdds(m)) return false;
      if (q && ![m.home_team, m.away_team, m.sport_title].join(' ').toLowerCase().includes(q)) return false;
      if (league !== 'All' && m.sport_title !== league) return false;
      if (worth !== 'all') {
        const grade = rulings?.[m.id]?.grade;
        if (worth === 'good' ? grade !== 'good' : grade !== 'good' && grade !== 'fair') return false;
      }
      if (day !== 'All') {
        const d = fixtureDay(m.commence_time);
        if (day === 'Today' ? d !== today : day === 'Tomorrow' ? d !== tomorrow : d === today || d === tomorrow) return false;
      }
      return true;
    });
  }, [matches, league, day, query, quoted, includeFinished, worth, rulings]);
  useEffect(() => setShown(PAGE), [league, day, query, quoted, includeFinished, worth]);

  // League groups (European cups first), cut to the first `shown` matches so long lists stay quick on a phone.
  const groups = useMemo(() => {
    const out = [], byLeague = new Map();
    for (const m of filtered.slice(0, shown)) {
      if (!byLeague.has(m.sport_title)) { byLeague.set(m.sport_title, []); out.push(m.sport_title); }
      byLeague.get(m.sport_title).push(m);
    }
    return out.sort(uefaFirst).map(name => [name, byLeague.get(name)]);
  }, [filtered, shown]);

  const pick = (match, selection, price, e, details = {}) => {
    e.stopPropagation();
    flyToSlip(Number(price).toFixed(2));
    addBet({ matchId: match.id, matchDate: match.commence_time, ...details, jointModel: details.market === 'total' ? jointMarket(match) : undefined,
      matchTitle: match.home_team + ' vs ' + match.away_team, selection, price });
  };

  return <div className="desk markets">
    <header><h1>The<br/><em>markets.</em></h1>
      <div><p>{loading ? 'Loading fixtures…' : filtered.length + ' fixtures, Bucharest time. Tap a price to add it to your bet slip, or let the screen build a ticket for you.'}</p>
        <button type="button" onClick={() => setScreenOpen(true)}><Cpu size={16} aria-hidden="true" /> Screen selections</button></div>
    </header>

    <div className="mk-tools">
      <label className="mk-search"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Search fixtures" placeholder="Search teams or leagues" value={query} onChange={e => setQuery(e.target.value)} /></label>
      <div className="mk-seg" role="group" aria-label="Day">{DAYS.map(d => <button key={d} type="button" aria-pressed={day === d} onClick={() => setDay(d)}>{d}</button>)}</div>
      <label className="worth-filter">Worth a bet <select value={worth} onChange={e => setWorth(e.target.value)}>
        <option value="all">Every match</option><option value="fair">Good or fair bets</option><option value="good">Good bets only</option></select></label>
    </div>
    <div className="mk-chips" role="group" aria-label="Competition">
      <button type="button" aria-pressed={league === 'All'} onClick={() => setLeague('All')}>All</button>
      {shownLeagues.map(l => <button key={l} type="button" aria-pressed={league === l} onClick={() => setLeague(l)}>{l}</button>)}
      {leagues.length > SHORT_LEAGUES && <button type="button" className="mk-chip-more" aria-expanded={allLeagues} onClick={() => setAllLeagues(v => !v)}>{allLeagues ? 'Fewer' : 'All ' + leagues.length + ' competitions'}</button>}
    </div>
    <div className="mk-status">
      <label><input type="checkbox" checked={quoted} onChange={e => setQuoted(e.target.checked)} /> Only with odds</label>
      <label><input type="checkbox" checked={includeFinished} onChange={e => setIncludeFinished(e.target.checked)} /> Show started and finished</label>
      <span role="status">{feedError || (refreshing ? 'Refreshing…' : updatedAt ? 'Updated ' + updatedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ', every minute' : 'Connecting to the odds feed…')}</span>
      <button type="button" className="mk-refresh" disabled={refreshing} onClick={oddsFeed.refresh} aria-label="Refresh markets"><RefreshCw size={14} aria-hidden="true" /></button>
    </div>
    {worth !== 'all' && <p className="mk-note">{!rulings ? 'The conclave is looking at every match…' : worth === 'good'
      ? 'Good bet: the AIs together give an outcome a better chance than its price needs, and enough of them back it.'
      : 'Good bet: the price beats the chance and enough AIs back it. Fair bet: no edge either way, a fair price for fun.'} The verdict is the conclave’s, the same as on each match page.</p>}

    {worth !== 'all' && rulings && <Closest matches={matches} rulings={rulings} filtered={filtered} worth={worth} />}
    {loading ? <p className="muted">Loading fixtures…</p>
      : !filtered.length ? <p className="mk-empty">{feedError ? String(feedError) : 'No fixtures match these filters. The feed refreshes every minute.'}</p>
      : <>
        {groups.map(([name, list]) => <section key={name} className="mk-league">
          <h2>{name} <small>{list.length}</small></h2>
          <ol>{list.map(m => <MatchRow key={m.id} match={m} bets={bets} ruling={rulings?.[m.id]} onPick={pick} />)}</ol>
        </section>)}
        {filtered.length > shown && <button type="button" className="news-more" onClick={() => setShown(s => s + PAGE)}>Show {Math.min(PAGE, filtered.length - shown)} more of {filtered.length - shown}</button>}
      </>}
    <AIAnalysisModal isOpen={screenOpen} onClose={() => setScreenOpen(false)} matches={filtered} />
  </div>;
}
