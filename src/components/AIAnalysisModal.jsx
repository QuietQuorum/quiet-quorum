import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { ArrowLeft, Check, X } from 'lucide-react';
import Overlay from './Overlay';
import { useBetContext } from '../context/BetContext';
import { craftTickets, STYLES } from '../services/craftTickets';
import { jointMarket } from '../services/jointMarket';
import { SPRING } from '../services/motion';

const pct = v => (v * 100).toFixed(v < 0.1 ? 1 : 0) + '%';
const when = iso => new Date(iso).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Bucharest' });

function Choice({ legend, value, onChange, options }) {
  return <fieldset className="craft-choice"><legend>{legend}</legend><div>
    {options.map(([key, label]) => <button type="button" key={key} aria-pressed={value === key} onClick={() => onChange(key)}>{label}</button>)}
  </div></fieldset>;
}

/** "Screen selections": choose a style, then pick one of up to three ready tickets. */
function Screener({ onClose, matches }) {
  const { addBet, clearBets } = useBetContext();
  const [style, setStyle] = useState('main');
  const [time, setTime] = useState('48h');
  const [leagues, setLeagues] = useState('europe');
  const [size, setSize] = useState(0);
  const [showing, setShowing] = useState(false);
  const result = useMemo(() => showing ? craftTickets(matches, { style, when: time, leagues, size }) : null, [showing, matches, style, time, leagues, size]);

  function use(ticket) {
    // The chosen ticket replaces whatever was on the slip.
    clearBets();
    for (const l of ticket.legs) addBet({ matchId: l.match.id, matchDate: l.match.commence_time, ...l.details,
      jointModel: l.details.market === 'total' ? jointMarket(l.match) : undefined,
      matchTitle: l.match.home_team + ' vs ' + l.match.away_team, selection: l.selection, price: l.price });
    onClose();
  }

  return <Overlay label="Screen selections" onClose={onClose}>
    <div className="craft-root">
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} onClick={onClose} className="craft-scrim" />
      <motion.div data-grow initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} transition={SPRING} className="craft-panel">
        <header>
          <div><h2>{showing ? STYLES[style].name : 'Build a ticket'}</h2>
            <p>{showing ? STYLES[style].hint : 'Choose how it should look and get up to three tickets to pick from.'}</p></div>
          <button type="button" aria-label="Close screener" className="craft-close" onClick={onClose}><X size={20} /></button>
        </header>

        <div className="craft-body">
          {!showing ? <>
            <fieldset className="craft-styles"><legend>Style</legend><div>
              {Object.entries(STYLES).map(([key, s]) => <button type="button" key={key} aria-pressed={style === key} onClick={() => { setStyle(key); setSize(0); }}>
                <b>{s.name}</b><span>{s.hint}</span></button>)}
            </div></fieldset>
            <Choice legend="When" value={time} onChange={setTime} options={[['today', 'Today'], ['48h', 'Next 48 hours'], ['all', 'All upcoming']]} />
            <Choice legend="Leagues" value={leagues} onChange={setLeagues} options={[['europe', 'European top leagues'], ['all', 'Everything']]} />
            <Choice legend="Matches on the ticket" value={size} onChange={setSize} options={[[0, 'Automatic'], ...Array.from({ length: 10 }, (_, i) => [i + 1, String(i + 1)])]} />
          </> : result.tickets.length ? <div className="craft-tickets">{result.tickets.map((t, i) => <article key={t.name} style={{ '--i': i }}>
            <div className="craft-ticket-head"><div><h3>{t.name}</h3><p>{t.hint}</p></div><strong>{t.odds.toFixed(2)}</strong></div>
            <ol>{t.legs.map(l => <li key={l.match.id}><div><b>{l.selection.replace(/^(Total goals|Goal handicap) - /, '')}</b>
              <span>{l.match.home_team} vs {l.match.away_team}</span><small>{l.match.sport_title.split(',')[0]} · {when(l.match.commence_time)} · {l.bookmaker}</small></div>
              <div className="craft-price"><b>{l.price.toFixed(2)}</b><small>{pct(l.chance)}</small></div></li>)}</ol>
            <p className="craft-odds">{t.legs.length > 1 ? 'All ' + t.legs.length + ' must win: about ' : 'Chance of winning: about '}<b>{pct(t.chance)}</b>. {t.expected < 0
              ? 'The bookmaker margin costs about ' + pct(-t.expected) + ' of the stake on average.' : 'Worth about ' + pct(t.expected) + ' more than it costs, if the other bookmakers are right.'}</p>
            <button type="button" className="craft-use" onClick={() => use(t)}><Check size={16} aria-hidden="true" /> Put on the slip</button>
          </article>)}</div>
            : <p className="craft-empty">No ticket fits these choices. {result.matches} {result.matches === 1 ? 'match has' : 'matches have'} a suitable pick. Try a longer time, more leagues or another number of matches.{style === 'value' ? ' Better price needs matches with several bookmakers (Premier League and LaLiga online).' : ''}</p>}
        </div>

        <footer>{showing ? <>
          <button type="button" className="craft-back" onClick={() => setShowing(false)}><ArrowLeft size={16} aria-hidden="true" /> Change choices</button>
          <small>Chances are the market’s own, without its margin. <Link to="/analytics" onClick={onClose}>See how the AIs do</Link></small></>
          : <button type="button" className="craft-go" onClick={() => setShowing(true)}>Show tickets</button>}</footer>
      </motion.div>
    </div>
  </Overlay>;
}

export default function AIAnalysisModal({ isOpen, onClose, matches }) {
  return isOpen ? <Screener onClose={onClose} matches={matches} /> : null;
}
