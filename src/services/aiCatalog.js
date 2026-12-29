// Shared by the server engine and the dashboard.
export const STARTING_BALANCE = 200; // RON per AI per season

export const AIS = {
  favorites: {
    name: 'Favorites',
    short: 'FAV',
    method: 'Favourite accumulators, flat 2% stakes',
    description: 'Picks home or away favourites the market rates at 60% or more (margin removed with the power method), at odds 1.20–1.80, and skips any the Poisson or Elo model rates 3+ points lower. Combines 2–4 of them per ticket (combined odds up to 6.00), never a single. Flat 2% of bankroll per ticket, at most 10% at risk.',
  },
  price: {
    name: 'Value hunter',
    short: 'VAL',
    method: 'Line shopping against sharp prices',
    description: 'Compares each bookmaker price with the no-vig price at other bookmakers (Pinnacle alone when available) and picks outcomes with at least 3% expected return. Combines 2–4 picks per ticket (combined odds up to 12.00), never a single. Quarter-Kelly stakes on the combined ticket, 4% cap. Needs multiple bookmakers, so it only bets when an Odds API key is configured.',
  },
  slips: {
    name: '60 / 10 slips',
    short: '60/10',
    method: '60 RON up to 3.50, 10 RON above',
    description: 'Slips of 2–4 matches (minimum 1.30 per match) from the Premier League, LaLiga, Bundesliga, Serie A, Ligue 1 and Champions League only (no Europa or Conference League). Italian football only when Inter or Como play; never Dortmund; never PSV. Combined odds 1.90–3.50 risk 60 RON (aiming near 2.50); combined odds 3.51–8.00 risk 10 RON (aiming near 5.00). Matches are ranked by model value. At most 2 open 60 RON slips and 4 open 10 RON slips at a time.',
  },
  elo: {
    name: 'Elo ratings',
    short: 'ELO',
    method: 'Elo team ratings vs the market',
    description: 'Rates every team from a year of results (K=20, home advantage 60, bigger moves for wider wins) and converts rating gaps into win/draw/loss chances with a curve fitted on past games. Picks outcomes where the 50/50 blend of model and market shows a 2.5%+ edge and combines 2–4 per ticket (combined odds up to 12.00), never a single. Quarter-Kelly stakes on the combined ticket, 3% cap.',
  },
  poisson: {
    name: 'Poisson model',
    short: 'POI',
    method: 'Dixon-Coles goal model',
    description: 'Estimates each team’s attack and defence per league from time-weighted results (half-life 180 days), then prices every scoreline with the Dixon-Coles low-score correction. Covers results, totals and handicaps. Picks outcomes where the 50/50 blend shows a 2.5%+ edge and combines 2–4 per ticket (combined odds up to 12.00), never a single. Quarter-Kelly stakes on the combined ticket, 3% cap.',
  },
};

Object.assign(AIS, {
  favSingles: {
    name: 'Favorites singles',
    short: 'FAV1',
    method: 'Market favourites, one match per ticket',
    description: 'Same picks as Favorites (fair chance 60%+, odds 1.20 to 1.80, model check) but every bet is a single. Flat 2% of bankroll. In the backtest this cut the loss from -10% to about -2% ROI, because combined tickets multiply the bookmaker margin.',
  },
  sharpSingles: {
    name: 'Sharp singles',
    short: 'SHP1',
    method: 'Beat the sharp price, singles only',
    description: 'Bets a price that is at least 1% better than the no-vig Pinnacle (or consensus) price, one match per ticket, quarter-Kelly stakes capped at 4%. The only method with positive closing line value in the backtest. Needs an Odds API key for a second bookmaker.',
  },
  slipsScaled: {
    name: '60 / 10 scaled',
    short: '6%/1%',
    method: '60/10 rules, 3% / 0.5% stakes',
    description: 'Same slips and team rules as 60 / 10, but the stake grows and shrinks with the wallet: 3% of the bankroll when combined odds are up to 3.50, 0.5% above (minimum 1 RON). In the backtest this avoided bankruptcy, but the rules still lost about 9% of the money staked.',
  },
  reborn: {
    name: '60/10 REBORN',
    short: 'RBRN',
    method: '60 RON favourites, 10 RON bombs',
    description: 'The owner’s new rules, started on 30 Nov 2026. Only home or away wins at odds 1.18–1.75, in European top divisions, Champions, Europa and Conference League and Coppa Italia. Italian football only with Inter, Como, Lazio or Roma; never Dortmund, Sporting CP, Fenerbahce, Aston Villa, Stuttgart, Atalanta, Getafe, PSV or Tottenham. The team must have won at least 3 of its last 5 with a positive goal difference and more points than the opponent, and taken 60% of the points in its last home (or away) games. It must be above the opponent in the league table (once both have played 5 games). A team with a European game within about 4 days after a league match, when the opponent has none, is never on the main ticket and ranks lower for bombs. The same goes for a team with 3 days of rest or fewer when the opponent had at least 2 more. Abandoned games that will be finished later are skipped (bookmakers do not offer them). Main ticket: 60 RON, 2–4 matches, combined odds 2.00–3.00. Bomb: 10 RON, 6–8 matches, or 10–12 when at least 10 qualify. One of each open at a time; no ticket when too few matches qualify.',
  },
  rebornScaled: {
    name: '60/10 REBORN scaled',
    short: 'RBRN%',
    method: 'REBORN picks, 5% / 1% stakes',
    description: 'The same rules and picks as 60/10 REBORN, but the stake grows and shrinks with the wallet: 5% of the bankroll on the main ticket (10% until 22 Dec 2026) and 1% on the bomb (minimum 1 RON). Starting from 200 RON that is 10 RON and 2 RON. It cannot empty the wallet in a few bets; it does not change the chance of winning. Started on 30 Nov 2026.',
  },
  rebornPlus: {
    name: '60/10 REBORN+',
    short: 'RBRN+',
    method: 'REBORN plus X2 and over 1.5 goals',
    description: 'All 60/10 REBORN rules and stakes, plus two extra picks. Double chance (X2) when the better team plays away and its win is priced 1.76–2.60, with the same form and table checks. In open games (both teams had 2+ goals in at least 4 of their last 5 games, and 3+ goals a game on average) the pick becomes a Bet Builder with over 1.5 goals on the same match. At most one X2 and one Bet Builder on the main ticket, three of each on the bomb. No feed has these prices: X2 is worked out from the draw and away odds, and the Bet Builder from the result and goals odds with a little extra margin, so a bookmaker may differ. Started on 30 Nov 2026.',
  },
  skeptic: {
    name: 'The Skeptic',
    short: 'SKP',
    method: 'Singles that two opinions agree on',
    description: 'Passes on almost everything. Places a single (home, draw or away, odds 1.30–4.50) only when one bookmaker pays at least 1.5% more than the sharp price says is fair AND at least 1% more than the average of all bookmakers. Anything more than 8% too good is treated as a mistake and skipped, and exchanges are ignored because their prices are before commission. Quarter-Kelly stakes from the more pessimistic opinion, 2% cap, 15% of the wallet at risk at most. Rules were fixed on 2022/23 and 2023/24 and checked once on the next two seasons: they kept beating the closing price there by about 3%, but lost 4% (plus or minus 13%). Needs the Odds API and at least 5 bookmakers. Started on 30 Nov 2026.',
  },
  unhinged: {
    name: 'The Skeptic Unhinged',
    short: 'SKP!',
    method: 'The Skeptic’s picks as parlays',
    description: 'Exactly the same picks as The Skeptic, but 2–4 of them on one ticket at combined odds 5.00–25.00, with a flat 1.5% of the wallet (minimum 1 RON) and 10% of the wallet at risk at most. When there are too few picks, or the odds are still under 5.00, it waits. If The Skeptic’s advantage is real, combining multiplies it; if not, it multiplies the losses. Either way the balance swings much more. Started on 30 Nov 2026.',
  },
  tester: {
    name: 'TESTER01',
    short: 'T01',
    noSim: true, // no past tips to replay
    method: 'A tipster’s weekly tips, 60/10 style',
    description: 'Bets only on the weekly tips of a tipster the owner follows: home or away wins, half-time or full-time, and wins with a goals line (played as a Bet Builder). Main ticket: 60 RON on 2–4 of his tips kicking off in the next 72 hours, combined odds 2.00–3.00, choosing the mix most likely to win; one open at a time, and a tip goes on at most one main ticket. Bomb: 10 RON on every tip of the week that has not started yet, once a week. Prices come from the feed when it has them; half-time or full-time, goals lines and matches without odds are estimated from the market or our models and marked “estimated”, so a bookmaker may differ. Started on 2 Dec 2026.',
  },
  rationmeal: {
    name: 'RATIONMEAL',
    short: 'RTM',
    simNote: 'In the simulator it follows a plain version of the council: the same votes, but no chair, no scouts, no line-ups and no lessons from real tickets (only from its own).',
    noCouncil: true,   // it learns from the other AIs; it has no vote of its own
    method: 'Bets the way a real punter does, but calmly',
    description: 'Plays the kind of bets a real punter likes (favourites, a few matches a ticket) but with the discipline he wished he had: only advice the other AIs agree on, main tickets of at most 3 matches at total odds 2.00 to 3.00 for 10% of the wallet, plus a small long shot (3 to 6 favourites, odds 5 to 15) for 1%, never an underdog or a draw, at most 2 main tickets open, and never a cash-out. Its rules come from lessons the other AIs draw every week from that punter’s real tickets and from its own results. Every Monday the three best AIs of the season teach it for a week; it only follows advice two of its teachers voted for, and a teacher whose lessons cost it money is fired. Started on 11 Dec 2026.',
  },
});

Object.assign(AIS, {
  alchemist: {
    name: 'The Alchemist',
    short: 'ALC',
    noSim: true,      // it was built on these very seasons
    noCouncil: true,  // it listens to the others and has no vote
    method: 'Looks for strategies, bets only what passes an exam',
    description: 'Every night it invents and tries new betting rules on ten old seasons (2012/13 to 2021/22), starting from what the other AIs do. At most once a week its best idea is questioned by the others and sits an exam on four seasons it has never seen (2022/23 to 2025/26). To pass it needs at least 100 bets, a profit in 3 of the 4 seasons, a profit even without its 5 best wins, prices better than the closing ones, and a result that luck would give at most 1 time in 100 (less and less with every exam taken). Only then does it bet it: singles, 2% of the wallet. A strategy that loses on live matches is dropped. Until something passes, it places no bets. Started on 14 Dec 2026.',
  },
});

// `secondDivision`: they join the league straight in its second division and never change their rules
// (a ladder with half stakes or cut tickets is not a ladder any more).
Object.assign(AIS, {
  ladder: {
    name: 'Ladder',
    short: 'LAD',
    secondDivision: true,
    noCouncil: true,
    method: 'All-in ladder: 6 steps, one favourite per step',
    description: 'Starts a ladder with 20 RON on one home or away favourite at odds 1.15–1.35, then puts everything the ticket paid on the next one, six times in a row. A finished ladder turns 20 RON into about 75. One lost ticket ends the ladder and a new one starts with 20 RON. A cancelled match is not a step: the same step is played again. One ticket open at a time, on the match in the next 36 hours whose price is closest to fair. On 14 past seasons about 1 ladder in 4 was finished, in about two weeks, and overall it lost 3% to 8% of the money put in: going all-in does not beat the bookmaker, it only makes the swings bigger. Never changes its rules. Started on 21 Dec 2026.',
  },
  ladderTwo: {
    name: 'Ladder x2',
    short: 'LAD2',
    secondDivision: true,
    noCouncil: true,
    method: 'All-in ladder: 5 steps, two favourites per step',
    description: 'The braver ladder: 20 RON on a ticket with two favourites at odds 1.12–1.30 each, then everything it paid on the next ticket, five times in a row. A finished ladder turns 20 RON into about 130. One lost ticket ends the ladder and a new one starts with 20 RON. If both matches are cancelled the step is played again; if one is, the ticket counts on the other. One ticket open at a time, on matches in the next 36 hours. On 14 past seasons about 1 ladder in 7 was finished and the money put in came back within a few percent, so expect many small losses and a rare big win. Never changes its rules. Started on 21 Dec 2026.',
  },
  comeback: {
    name: 'The Comeback',
    short: 'CMB',
    secondDivision: true,
    noSim: true,      // the archive has no Asian leagues and no half-time scores
    noCouncil: true,
    method: 'Half-time/full-time turnarounds in Asia, 2 RON each',
    description: 'Bets 2 RON that a favourite trails at half-time and still wins: 2/1 when the favourite plays at home, 1/2 when it plays away. Only in the Saudi Pro League, the A-League, Japan’s J1 League and the Chinese Super League, only when the match has odds, and only on favourites with a 50% to 80% chance to win. About 1 such bet in 30 wins, so long losing runs are normal. The feed has no half-time/full-time prices: the price (about 24) is estimated from how often this really happened in 56,000 matches, with a bookmaker-like margin, and is marked “estimated”. At these prices it should lose about 17% of what it stakes over time; it is here for fun. Never changes its rules. Started on 21 Dec 2026.',
  },
  earlyGoal: {
    name: 'Early Goal',
    short: 'EAR',
    secondDivision: true,
    noSim: true,      // the archive has no first-half prices
    noCouncil: true,
    method: 'A goal in the first half, before kick-off, 10 RON each',
    description: 'Bets 10 RON on at least one goal before half-time, one match per ticket, in the two hours before kick-off. It takes only matches where the bookmaker expects at least 2.8 goals and where chance times price is at least 0.985, so close to fair. There is no limit on the number of bets: about four or five a day fit, more on Saturdays. The prices are real (DraftKings). On 3,071 past matches, backing every one lost 4.0%; the 216 that fit this rule won 86% of the time and made 4.0%, give or take 5.6. That may be luck: ten seasons of results point to about -2%. Shots, corners and first-half goals from past games were tested too and add nothing to the bookmaker’s own goals line. Never changes its rules. Started on 21 Dec 2026.',
  },
  liveGoal: {
    name: 'Live Goal',
    short: 'LIV',
    secondDivision: true,
    noSim: true,      // there are no old live prices
    noCouncil: true,
    method: 'Live: a goal before half-time, or one more after it, 5 RON each',
    description: 'Watches matches while they are played and bets 5 RON at DraftKings’ live price. First half: when it is still 0-0 between minutes 15 and 30 and the teams already have at least 2 shots on target, it bets on a goal before half-time. Second half: at 2-0, 1-1 or 2-1 between minutes 55 and 75, with at least 2 shots on target since the break, it bets on one more goal in the match (over 2.5 or over 3.5), at prices from 1.25 to 2.60 where chance times price is at least 0.92. There is no limit on the number of bets, and a match can get one in each half. In 1,694 matches, a 0-0 with 2 or more shots on target at minute 20 had a goal before half-time in 58% of cases, against 53% with fewer, a gap small enough to be luck. At 2-0 in minute 60, another goal came in 70% of 348 matches. The bookmaker keeps about 9% on live prices, so it should lose 5% to 9% over time; there are no old live prices to test it on. The score and the price reach it a few minutes late, so a bet is refunded when the goal comes within 3 minutes of it. Started on 21 Dec 2026; the owner added the second half on 30 Dec 2026.',
  },
});

/** Families of AIs, for the home page. Every AI belongs to exactly one. */
export const AI_GROUPS = [
  { key: 'sixty', name: '60/10 family', hint: 'Your rules, in five versions', ais: ['reborn', 'rebornScaled', 'rebornPlus', 'slips', 'slipsScaled'] },
  { key: 'prices', name: 'Price hunters', hint: 'Look for prices that are too high', ais: ['skeptic', 'unhinged', 'sharpSingles', 'price'] },
  { key: 'favourites', name: 'Favourites', hint: 'Back the market’s strong favourites', ais: ['favSingles', 'favorites'] },
  { key: 'models', name: 'Statistical models', hint: 'Work out their own chances', ais: ['poisson', 'elo', 'alchemist'] },
  { key: 'tips', name: 'Tipsters', hint: 'Bet on someone else’s tips', ais: ['tester', 'rationmeal'] },
  { key: 'challenges', name: 'Challenges', hint: 'All-in ladders, half-time turnarounds, first-half and live goals', ais: ['ladder', 'ladderTwo', 'comeback', 'earlyGoal', 'liveGoal'] },
];

/** AIs the simulator can replay on past seasons. */
export const SIM_KEYS = Object.keys(AIS).filter(k => !AIS[k].noSim);
/** AIs that sit and vote in the council (RATIONMEAL only listens). */
export const COUNCIL_KEYS = Object.keys(AIS).filter(k => !AIS[k].noCouncil);

/** AIs that study past seasons at night, one each night in this order (server/research.js). */
export const RESEARCHERS = ['poisson', 'elo', 'sharpSingles', 'favorites', 'skeptic', 'price', 'favSingles'];

export const MANUAL = { name: 'You (manual)', short: 'YOU' };
