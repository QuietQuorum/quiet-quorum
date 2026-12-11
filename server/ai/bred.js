// How a newborn AI bets: one generic strategy driven by its traits (see server/nursery.js).
import { blend, kellyStake, median } from './math.js';
import { predict } from './ratings.js';
import { MAX_DISAGREEMENT, WINDOW_HOURS, modelProbability, place, readOptions, upcoming } from './strategies.js';

const pct = x => (x * 100).toFixed(1) + '%';
const isSharp = o => /pinnacle/i.test(o.bookmaker);

export function bred(genome, key) {
  const g = genome;
  return (wallet, matches, { now = Date.now(), models } = {}) => {
    if (g.source !== 'sharp' && (g.pick === 'value' || g.check) && !models) return [];
    const candidates = [];
    for (const match of upcoming(matches, now, WINDOW_HOURS)) {
      const options = readOptions(match, now, { includeExtra: g.source === 'sharp' }).filter(o => o.market === 'h2h');
      if (!options.length) continue;
      const prediction = models ? predict(models, match) : null;
      for (const side of g.pick === 'favourite' ? ['home', 'away'] : ['home', 'draw', 'away']) {
        const quotes = options.filter(o => o.side === side);
        const offers = quotes.filter(o => !isSharp(o));
        if (!offers.length) continue;
        const best = offers.reduce((a, b) => b.price > a.price ? b : a);
        if (best.price < g.lo || best.price > g.hi) continue;
        const market = median(offers.map(o => o.fair));
        let probability, score, details, rationale;
        if (g.pick === 'favourite') {
          if (!(market >= g.minFair)) continue;
          let check = modelProbability(prediction, best, 'poisson');
          if (!Number.isFinite(check)) check = modelProbability(prediction, best, 'elo');
          if (g.check && Number.isFinite(check) && check < market - 0.03) continue;
          probability = market; score = market;
          details = { marketProbability: market, modelProbability: Number.isFinite(check) ? check : undefined };
          rationale = 'Favourite at ' + pct(market) + ' fair chance';
        } else {
          let reference;
          if (g.source === 'sharp') reference = quotes.find(isSharp)?.fair;
          else {
            const model = modelProbability(prediction, best, g.source);
            if (!Number.isFinite(model) || Math.abs(model - market) > MAX_DISAGREEMENT) continue;
            reference = blend(model, market, 0.5);
          }
          if (!Number.isFinite(reference)) continue;
          const edge = reference * best.price - 1;
          if (edge < g.minEdge || reference < g.minFair) continue;
          probability = reference; score = edge;
          details = { marketProbability: market, probability: reference, edge };
          rationale = pct(edge) + ' above ' + (g.source === 'sharp' ? 'the sharp price' : 'the ' + (g.source === 'elo' ? 'Elo' : 'Poisson') + ' and market blend');
        }
        candidates.push({ match, option: best, score, probability, details, rationale });
      }
    }
    const stake = g.stake === 'kelly'
      ? (t, bankroll) => kellyStake({ probability: t.probability, price: t.price, bankroll, cap: g.share })
      : (_, bankroll) => Math.max(100, Math.floor(bankroll * g.share));
    return place(wallet, candidates, { strategy: key, exposure: g.exposure, perScan: 2, now, minLegs: g.legs[0], maxLegs: g.legs[1], maxOdds: g.maxOdds, stake })
      .filter(t => t.totalOdds >= g.minTotal);
  };
}
