// The nursery (owner, 11 Dec 2026): once a month a new AI is born from the AIs that won.
// Each AI's way of betting is boiled down to a few traits (how it picks, which prices it takes,
// how it builds a ticket, how much it stakes). A newborn takes each group of traits from one of
// the month's winners (the bigger the profit, the likelier) with a small random twist, and starts
// in the second division with 200 RON. It has to earn its way up like everyone else.
//
// Honest note, also shown on the page: one month of results is mostly luck, so a newborn is an
// experiment, not a better AI. The league and its wallet will tell.
//
// Pure module (no Node imports): the dashboard uses it too, to know the newborns' names.
import { AIS, AI_GROUPS } from '../src/services/aiCatalog.js';

export const NURSERY = { maxAlive: 6, minSettled: 5, parents: 3, startBalance: 200 };

// Each original AI, boiled down to traits. Approximate on purpose: REBORN's form rules, TESTER01's
// tips and RATIONMEAL's lessons do not fit a trait, so they pass on their prices, ticket shape and stakes.
const fav = { pick: 'favourite', source: 'poisson', check: true, minFair: 0.6, minEdge: 0, lo: 1.2, hi: 1.8 };
const val = (source, minEdge, hi = 6) => ({ pick: 'value', source, check: false, minFair: 0.2, minEdge, lo: 1.3, hi });
const shape = (min, max, maxOdds, minTotal = 1) => ({ legs: [min, max], maxOdds, minTotal });
const flat = (share, exposure) => ({ stake: 'flat', share, exposure });
const kelly = (share, exposure) => ({ stake: 'kelly', share, exposure });
export const TRAITS = {
  favorites: { ...fav, ...shape(2, 4, 6), ...flat(0.02, 0.1) },
  favSingles: { ...fav, ...shape(1, 1, 1.8), ...flat(0.02, 0.1) },
  price: { ...val('sharp', 0.03), ...shape(2, 4, 12), ...kelly(0.04, 0.25) },
  sharpSingles: { ...val('sharp', 0.01), ...shape(1, 1, 6), ...kelly(0.04, 0.25) },
  skeptic: { ...val('sharp', 0.015, 4.5), ...shape(1, 1, 4.5), ...kelly(0.02, 0.15) },
  unhinged: { ...val('sharp', 0.015, 4.5), ...shape(2, 4, 25, 5), ...flat(0.015, 0.1) },
  elo: { ...val('elo', 0.025, 5), ...shape(2, 4, 12), ...kelly(0.03, 0.25) },
  poisson: { ...val('poisson', 0.025, 5), ...shape(2, 4, 12), ...kelly(0.03, 0.25) },
  slips: { ...fav, minFair: 0.55, lo: 1.3, hi: 2.2, ...shape(2, 4, 3.5, 1.9), ...flat(0.1, 0.4) },
  slipsScaled: { ...fav, minFair: 0.55, lo: 1.3, hi: 2.2, ...shape(2, 4, 3.5, 1.9), ...flat(0.03, 0.2) },
  reborn: { ...fav, minFair: 0.57, lo: 1.18, hi: 1.75, ...shape(2, 4, 3, 2), ...flat(0.1, 0.4) },
  rebornScaled: { ...fav, minFair: 0.57, lo: 1.18, hi: 1.75, ...shape(2, 4, 3, 2), ...flat(0.1, 0.25) },
  rebornPlus: { ...fav, minFair: 0.5, lo: 1.18, hi: 2.6, ...shape(2, 4, 3, 2), ...flat(0.1, 0.4) },
  tester: { ...fav, minFair: 0.4, lo: 1.4, hi: 2.6, check: false, ...shape(2, 4, 3, 2), ...flat(0.1, 0.4) },
  alchemist: { ...fav, minFair: 0.35, lo: 1.3, hi: 3.5, check: false, ...shape(1, 1, 3.5), ...flat(0.02, 0.15) },
  // All-in, half-time turnarounds and first-half goals do not fit a trait either: these pass on their prices and ticket shape.
  ladder: { ...fav, minFair: 0.65, lo: 1.15, hi: 1.5, check: false, ...shape(1, 1, 1.5), ...flat(0.1, 0.2) },
  ladderTwo: { ...fav, minFair: 0.65, lo: 1.12, hi: 1.5, check: false, ...shape(2, 2, 2.25, 1.25), ...flat(0.1, 0.2) },
  comeback: { ...fav, minFair: 0.5, lo: 1.2, hi: 2, check: false, ...shape(1, 1, 2), ...flat(0.01, 0.1) },
  earlyGoal: { ...fav, minFair: 0.65, lo: 1.15, hi: 1.5, check: false, ...shape(1, 1, 1.5), ...flat(0.05, 0.3) },
  liveGoal: { ...fav, minFair: 0.45, lo: 1.25, hi: 2.6, check: false, ...shape(1, 1, 2.6), ...flat(0.025, 0.2) },
  rationmeal: { ...fav, minFair: 0.55, lo: 1.25, hi: 1.9, ...shape(1, 3, 3, 2), ...flat(0.1, 0.3) },
};

// The trait groups a newborn inherits, each from one parent.
export const GENES = {
  picks: { label: 'picks', keys: ['pick', 'source', 'check', 'minFair', 'minEdge'] },
  prices: { label: 'prices', keys: ['lo', 'hi'] },
  tickets: { label: 'tickets', keys: ['legs', 'maxOdds', 'minTotal'] },
  money: { label: 'stakes', keys: ['stake', 'share', 'exposure'] },
};

const NAMES = ['Ember', 'Juno', 'Atlas', 'Vesper', 'Orion', 'Sable', 'Wren', 'Echo', 'Lark', 'Rook', 'Iris', 'Halcyon', 'Quill', 'Maven', 'Cipher', 'Nova', 'Talon', 'Briar', 'Onyx', 'Sorrel'];

export function nurseryState(state) {
  state.nursery ||= { born: [], next: 1 };
  return state.nursery;
}
export const isNewborn = key => /^nb\d+$/.test(key);
export const traitsOf = (state, key) => TRAITS[key] || state.nursery?.born.find(b => b.key === key)?.genome || null;
export const alive = state => (state.nursery?.born || []).filter(b => !b.retired);

/** A small seeded random number generator, so a birth can be replayed. */
function rng(seed) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  return () => { h += 0x6D2B79F5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000;

/** Keep a genome sensible after mixing and twisting. */
export function tidy(g) {
  const out = { ...g, legs: [...g.legs] };
  out.lo = r2(clamp(out.lo, 1.1, 3)); out.hi = r2(clamp(Math.max(out.hi, out.lo + 0.3), 1.5, 8));
  out.legs = [clamp(Math.round(out.legs[0]), 1, 4), clamp(Math.round(out.legs[1]), 1, 5)];
  if (out.legs[0] > out.legs[1]) out.legs = [out.legs[1], out.legs[0]];
  out.maxOdds = r2(clamp(out.maxOdds, out.legs[1] === 1 ? out.hi : 1.5, 30));
  out.minTotal = r2(clamp(out.minTotal, 1, out.maxOdds * 0.8));
  out.minFair = r3(clamp(out.minFair, 0.2, 0.8)); out.minEdge = r3(clamp(out.minEdge, 0, 0.08));
  out.share = r3(clamp(out.share, 0.005, out.stake === 'kelly' ? 0.05 : 0.12));
  out.exposure = r2(clamp(out.exposure, Math.max(0.1, out.share * 2), 0.5));
  // A favourite picker has no edge to size a Kelly stake with: it stakes flat.
  if (out.pick === 'favourite' && out.stake === 'kelly') { out.stake = 'flat'; out.share = r3(out.share / 2); }
  if (out.pick === 'value' && out.source === 'poisson' && out.check) out.check = false;
  return out;
}

/**
 * Breed a newborn from parents [{ key, weight, genome }] (weight = profit, > 0).
 * Each trait group comes from one parent; numbers get a twist of up to about 10%.
 */
export function breed(parents, seed) {
  const rand = rng(seed);
  const total = parents.reduce((s, p) => s + p.weight, 0);
  const choose = () => { let x = rand() * total; for (const p of parents) { x -= p.weight; if (x <= 0) return p; } return parents[parents.length - 1]; };
  const genome = {}, from = {};
  for (const [gene, { keys }] of Object.entries(GENES)) {
    const p = choose();
    from[gene] = p.key;
    for (const k of keys) genome[k] = Array.isArray(p.genome[k]) ? [...p.genome[k]] : p.genome[k];
  }
  const twist = v => v * (0.9 + rand() * 0.2);
  for (const k of ['minFair', 'minEdge', 'lo', 'hi', 'maxOdds', 'minTotal', 'share', 'exposure']) genome[k] = twist(genome[k]);
  // A rare bigger twist: one ticket shape or one picking habit flips.
  const flip = rand();
  if (flip < 0.08) genome.legs = genome.legs[1] === 1 ? [2, 3] : [1, 1];
  else if (flip < 0.12) genome.check = !genome.check;
  return { genome: tidy(genome), from };
}

const pct = v => Math.round(v * 1000) / 10 + '%';
/** Plain words for a genome. */
export function describe(g) {
  const picks = g.pick === 'favourite'
    ? 'Backs home or away favourites the market rates at ' + pct(g.minFair) + ' or more' + (g.check ? ', unless the Poisson or Elo model rates them 3+ points lower' : '')
    : 'Bets home, draw or away when ' + (g.source === 'sharp' ? 'the price beats the sharp (Pinnacle) price' : 'a 50/50 blend of the ' + (g.source === 'elo' ? 'Elo' : 'Poisson') + ' model and the market') + ' shows at least ' + pct(g.minEdge) + ' more than it should';
  const legs = g.legs[1] === 1 ? 'singles only' : g.legs[0] + ' to ' + g.legs[1] + ' matches per ticket, combined odds ' + (g.minTotal > 1 ? g.minTotal.toFixed(2) + ' to ' : 'up to ') + g.maxOdds.toFixed(2);
  const money = g.stake === 'kelly' ? 'quarter-Kelly stakes capped at ' + pct(g.share) : 'a flat ' + pct(g.share) + ' of the wallet per ticket';
  return picks + ', at odds ' + g.lo.toFixed(2) + ' to ' + g.hi.toFixed(2) + '. ' + legs[0].toUpperCase() + legs.slice(1) + ', ' + money + ', at most ' + pct(g.exposure) + ' of the wallet at risk.';
}

/** Put the newborns in the catalog (names, families). Safe to call again; used by the engine and the page. */
export function registerNewborns(born = []) {
  for (const b of born) {
    AIS[b.key] = { name: b.name, short: b.short, newborn: true, noSim: true, noCouncil: true, voiceOf: b.voiceOf, genome: b.genome,
      method: 'Born ' + new Date(b.bornAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'Europe/Bucharest' }) + ' from ' + b.parents.map(p => AIS[p.key]?.name || p.key).join(', '),
      description: describe(b.genome) + ' Bred from the AIs that won that month: ' + Object.entries(b.from).map(([gene, key]) => GENES[gene].label + ' from ' + (AIS[key]?.name || key)).join(', ') + '. Generation ' + b.generation + '.' };
  }
  const keys = born.filter(b => !b.retired).map(b => b.key);
  const group = AI_GROUPS.find(g => g.key === 'newborns');
  if (group) group.ais = keys;
  else if (keys.length) AI_GROUPS.push({ key: 'newborns', name: 'The next generation', hint: 'Born from the winners, one a month', ais: keys });
}

/**
 * A birth at the end of a season. `rows` = every AI's season result [{ key, profit, settled }].
 * Returns the newborn (already registered) or null with a reason in `note`.
 */
export function birth(state, rows, now, season) {
  const nursery = nurseryState(state);
  const winners = rows.filter(r => r.profit > 0 && r.settled >= NURSERY.minSettled && traitsOf(state, r.key))
    .sort((a, b) => b.profit - a.profit).slice(0, NURSERY.parents);
  if (!winners.length) return { born: null, note: 'No newborn this month: no AI finished it in profit with ' + NURSERY.minSettled + '+ settled tickets.' };
  const n = nursery.next++;
  const seed = 'nb' + n + ':' + season + ':' + winners.map(w => w.key).join(',');
  const { genome, from } = breed(winners.map(w => ({ key: w.key, weight: w.profit, genome: traitsOf(state, w.key) })), seed);
  const name = NAMES[(n - 1) % NAMES.length] + (n > NAMES.length ? ' ' + (Math.floor((n - 1) / NAMES.length) + 1) : '');
  const gen = k => nursery.born.find(b => b.key === k)?.generation || 0;
  const b = { key: 'nb' + n, name, short: name.slice(0, 3).toUpperCase(), bornAt: new Date(now).toISOString(), season, genome, from,
    parents: winners.map(w => ({ key: w.key, profit: Math.round(w.profit * 100) / 100 })), generation: Math.max(...winners.map(w => gen(w.key))) + 1, voiceOf: from.picks };
  nursery.born.push(b);
  // Too many newborns: the weakest older one retires (its tickets stay on record).
  const living = alive(state);
  if (living.length > NURSERY.maxAlive) {
    const score = k => rows.find(r => r.key === k)?.profit ?? 0;
    const out = living.filter(x => x.key !== b.key).sort((x, y) => score(x.key) - score(y.key))[0];
    out.retired = new Date(now).toISOString();
    b.replaced = out.key;
  }
  registerNewborns(nursery.born);
  return { born: b, note: null };
}

/** What the dashboard sees. */
export function nurseryPublic(state) {
  return { born: state.nursery?.born || [], rules: NURSERY, traits: TRAITS };
}
