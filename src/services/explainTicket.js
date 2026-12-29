// A short plain-English explanation of an AI ticket, built only from the numbers
// the AI really used when it picked the matches (stored on the ticket).

const pct = v => (v * 100).toFixed(v < 0.1 ? 1 : 0) + '%';
const finite = v => typeof v === 'number' && Number.isFinite(v);

function pick(leg) {
  const s = String(leg.selection || '').replace(/^(Total goals|Goal handicap) - /, '');
  if (leg.market === 'total') return s + ' goals';
  if (leg.market === 'handicap') return s;
  if (leg.market === 'double' || leg.market === 'half_or_full') return s;
  if (leg.market === 'ht_ft') return leg.side + ' (' + s.replace(/^[^:]*: /, '') + ')';
  if (leg.market === 'ht_total') return /^First-half goal in/.test(s) ? 'a goal in the first half' : s;
  return s === 'Draw' ? 'a draw' : s + ' to win';
}

const chance = leg => [leg.probability, leg.referenceProbability, leg.marketProbability].find(finite) ?? 1 / leg.price;

const INTRO = {
  favorites: n => 'Looks for clear favourites: the market gives each of them at least a 60% chance after removing the bookmaker margin, and our models do not strongly disagree.' +
    (n > 1 ? ' ' + n + ' of them are combined on one ticket.' : ''),
  favSingles: () => 'A single clear favourite: the market gives it at least a 60% chance after removing the bookmaker margin, and our models do not strongly disagree.',
  price: () => 'Looks for prices that are higher than they should be, compared with the sharpest bookmaker.',
  sharpSingles: () => 'A single bet on a price that is higher than it should be, compared with the sharpest bookmaker.',
  elo: () => 'The Elo model rates every team from a year of results. These picks look more likely than the price suggests.',
  poisson: () => 'The Poisson model estimates how many goals each team will score. These picks look more likely than the price suggests.',
  slips: (n, t) => 'A 60/10 slip: ' + n + ' matches from the top leagues whose combined odds fit the ' + (t.totalOdds <= 3.5 ? 'lower (1.90 to 3.50)' : 'higher (3.51 to 8.00)') + ' range.',
  reborn: (n, t) => t.tier === 'bomb'
    ? 'The bomb: ' + n + ' favourites in good form on one small ticket. It rarely wins, so the stake is small.'
    : 'The main ticket: ' + n + ' favourites in good form, kept to combined odds between 2.00 and 3.00.',
};
INTRO.skeptic = () => 'Skips almost every match. This price is better than both the sharp bookmaker and the average of all bookmakers say it should be, and not so good that it looks like a mistake.';
INTRO.unhinged = n => 'The Skeptic\'s picks, ' + n + ' of them on one ticket. Each price is better than both the sharp bookmaker and the average of all bookmakers say it should be. Combining them multiplies the advantage if it is real, and the losses if it is not.';
INTRO.tester = (n, t) => (t.tier === 'bomb'
  ? 'The bomb: every tip of the week from the tipster that has not started yet, ' + n + ' matches on one small ticket.'
  : 'The main ticket: ' + n + ' of the tipster’s tips, the mix most likely to win at combined odds between 2.00 and 3.00.') +
  (t.estimatedPrice ? ' Some prices are estimated, because the feed does not price those markets: a bookmaker may differ.' : '');
INTRO.rationmeal = (n, t) => t.tier === 'bomb' ? 'The long shot: ' + n + ' of the council’s favourites from one morning sitting on one small ticket, the most likely mix at total odds 5 to 15. It rarely wins, so the stake is small.'
  : 'Advice the other AIs agreed on and sent to the owner: ' + n + (n > 1 ? ' favourites' : ' favourite') + ' at total odds between 2.00 and 3.00. RATIONMEAL checked it against its lessons first.';
INTRO.alchemist = () => 'A match that fits a strategy The Alchemist found on old seasons, and which passed an exam on seasons it had never seen. On real matches it is still on trial.';
INTRO.ladder = (n, t) => !t.ladder ? 'One step of an all-in ladder: ' + n + ' short favourites whose prices are close to fair.' : 'Step ' + t.ladder.step + ' of ' + t.ladder.of + ' on ladder ' + t.ladder.no + '. ' + (t.ladder.step > 1 ? 'Everything the last ticket paid, ' + Number(t.stake).toFixed(2) + ' RON, goes on ' : 'A new ladder starts with ' + Number(t.stake).toFixed(2) + ' RON on ') +
  (n > 1 ? n + ' short favourites' : 'one short favourite') + ' whose price is close to fair. ' + (t.ladder.step < t.ladder.of ? 'If it wins, all of it goes on the next step; if it loses, the ladder is over.' : 'This is the last step: a win finishes the ladder and the money stays in the wallet.');
INTRO.ladderTwo = INTRO.ladder;
INTRO.comeback = () => 'A small bet that the favourite trails at half-time and still wins. It happens about once in 30 matches, more often to favourites than to outsiders. The feed has no half-time/full-time prices, so this price is estimated and a bookmaker may differ.';
INTRO.earlyGoal = (n, t) => 'A bet on at least one goal before half-time' + (finite(t.selections[0].expectedGoals) ? '. The bookmaker’s goals line says about ' + t.selections[0].expectedGoals.toFixed(1) + ' goals in the whole match, and close to half of the goals come in the first half' : '') + '. It bets only when the price is close to fair.';
INTRO.liveGoal = (n, t) => {
  const g = t.selections[0].live;
  if (g?.since) return 'Placed during the match: ' + g.score + ' in minute ' + g.minute + ', with ' + g.since.onTarget + ' shots on target in the ' + g.since.minutes + ' minutes since half-time. It needs one more goal. If the goal comes within 3 minutes of the bet, the stake is refunded, because the live price reaches the AI late.';
  return (g ? 'Placed during the match: 0-0 in minute ' + g.minute + ', with ' + g.onTarget + ' shots on target' + (finite(g.shots) ? ' (' + g.shots + ' shots' + (finite(g.corners) ? ', ' + g.corners + ' corners' : '') + ')' : '') + '. ' : '') +
    'It needs a goal before half-time. If the goal comes within 3 minutes of the bet, the stake is refunded, because the live price reaches the AI late.';
};
INTRO.slipsScaled = INTRO.slips;
INTRO.rebornScaled = INTRO.reborn;
INTRO.rebornPlus = (n, t) => (t.tier === 'bomb'
  ? 'The bomb: ' + n + ' matches on one small ticket. It rarely wins, so the stake is small.'
  : 'The main ticket: ' + n + ' matches, kept to combined odds between 2.00 and 3.00.') +
  ' Favourites in good form, plus double chance for better teams playing away; in open games the pick is a Bet Builder with over 1.5 goals.';

const STAKE = {
  favorites: 'The stake is a flat 2% of the wallet.', favSingles: 'The stake is a flat 2% of the wallet.',
  price: 'The stake is a quarter of the Kelly amount, at most 4% of the wallet.', sharpSingles: 'The stake is a quarter of the Kelly amount, at most 4% of the wallet.',
  elo: 'The stake is a quarter of the Kelly amount, at most 3% of the wallet.', poisson: 'The stake is a quarter of the Kelly amount, at most 3% of the wallet.',
  slips: 'The stake is fixed: 60 RON up to odds 3.50, 10 RON above.', slipsScaled: 'The stake is a small share of the wallet: 3% up to odds 3.50, 0.5% above.',
  reborn: 'The stake is fixed: 60 RON for the main ticket, 10 RON for the bomb.',
  skeptic: 'The stake is a quarter of the Kelly amount, at most 2% of the wallet, worked out from the more pessimistic of the two opinions.',
  unhinged: 'The stake is a flat 1.5% of the wallet, because long odds lose often.',
  rebornPlus: 'The stake is fixed: 60 RON for the main ticket, 10 RON for the bomb.',
  tester: 'The stake is fixed: 60 RON for the main ticket, 10 RON for the bomb.',
  alchemist: 'The stake is a flat 2% of the wallet.',
  ladder: 'The stake is 20 RON on the first step, then everything the last ticket paid.', ladderTwo: 'The stake is 20 RON on the first step, then everything the last ticket paid.',
  comeback: 'The stake is fixed: 2 RON.', earlyGoal: 'The stake is fixed: 10 RON.', liveGoal: 'The stake is fixed: 5 RON.',
  rationmeal: 'The stake follows the wallet: 10% for a main ticket (at least 2 RON), 1% for a long shot (at least 1 RON), half that after a losing week.',
  rebornScaled: 'The stake follows the wallet: 10% for the main ticket, 1% for the bomb, so it grows after wins and shrinks after losses.',
};

function reason(leg, strategy) {
  if (strategy === 'tester' && leg.rationale) return leg.rationale.replace(/^Tip (\d+) of week [^:]+: /, 'tip $1: ');
  if (/^reborn/.test(strategy) && leg.rationale) return /^Bet Builder/.test(leg.rationale) ? leg.rationale : leg.rationale.charAt(0).toLowerCase() + leg.rationale.slice(1);
  const parts = [];
  if (finite(leg.referenceProbability)) parts.push('the sharp price says ' + pct(leg.referenceProbability) +
    (['skeptic', 'unhinged'].includes(strategy) && finite(leg.marketProbability) ? ', all bookmakers on average ' + pct(leg.marketProbability) : ''));
  else if (finite(leg.marketProbability)) parts.push('market ' + pct(leg.marketProbability));
  if (finite(leg.modelProbability)) parts.push('model ' + pct(leg.modelProbability));
  if (!parts.length && finite(leg.probability)) parts.push('estimated chance ' + pct(leg.probability));
  parts.push('the price needs ' + pct(1 / leg.price) + ' to break even');
  return parts.join(', ');
}

/** The explanation text (paragraphs separated by blank lines), or '' for manual tickets. */
export function explainTicket(t) {
  const legs = t?.selections || [];
  if (t?.source !== 'ai' || !INTRO[t.strategy] || !legs.length) return '';
  const odds = Number(t.totalOdds);
  const p = legs.reduce((x, l) => x * chance(l), 1);
  const ev = p * odds - 1;
  const lines = legs.map(l => '- ' + (l.matchTitle || '') + ': ' + pick(l) + ' at ' + Number(l.price).toFixed(2) + ' (' + reason(l, t.strategy) + ').');
  // A Bet Builder is two picks on one match: count matches, not picks.
  const matches = new Set(legs.map(l => l.matchId)).size;
  const riskiest = legs.length > 1 ? legs.reduce((a, b) => chance(b) < chance(a) ? b : a) : null;
  const closing = (legs.length > 1 ? (matches === legs.length ? 'All ' + legs.length + ' have to win' : 'All ' + legs.length + ' picks on ' + matches + ' matches have to win') : 'It has to win') + ': about a ' + pct(p) + ' chance by its own estimate, and ' +
    pct(1 / odds) + ' is needed to break even at odds ' + odds.toFixed(2) + '. ' +
    (ev >= 0 ? 'By that estimate the ticket is worth ' + pct(ev) + ' more than it costs, if the estimate is right.'
      : 'By that estimate it loses about ' + pct(-ev) + ' of the stake on average, because of the bookmaker margin.') +
    (riskiest ? ' The riskiest pick is ' + pick(riskiest) + ' (' + pct(chance(riskiest)) + ').' : '');
  return [INTRO[t.strategy](matches, t), lines.join('\n'), closing, STAKE[t.strategy]].join('\n\n');
}
