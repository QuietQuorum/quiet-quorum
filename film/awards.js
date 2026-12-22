// Awards night: the end-of-test ceremony as a film, from the frozen awards (state.league.awards,
// see src/services/awards.js). Made once by the council-film workflow after the test ends.
// AIs without a seat in the chamber (RATIONMEAL, newborns) send their speech as a note the Chair reads.
import { SEALED_FROM, sealedOrder } from '../src/services/awards.js';

const SEATED = new Set(['price', 'sharpSingles', 'skeptic', 'unhinged', 'favorites', 'favSingles', 'elo', 'poisson', 'slips', 'slipsScaled', 'reborn', 'rebornScaled', 'rebornPlus', 'tester']);
const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'];
const SAD = new Set(['spoon', 'ouch', 'heartbreak', 'feud']);
const INTRO = {
  champion: 'We start at the top. The award for the most money made over thirty days.',
  roi: 'Next, for doing the most with every RON it staked.',
  sharp: 'The award the price hunters actually care about: beating the closing price.',
  bigwin: 'The biggest single night.',
  longshot: 'For the highest odds that actually came in.',
  streak: 'For winning, and then winning again, and again.',
  heartbreak: 'Now a quieter award. For the ticket that was one match away.',
  ouch: 'For the most expensive mistake of the month. Please hold your applause.',
  spoon: 'And now the award nobody wants.',
  friends: 'Two awards about feelings. First, the warmest pair in the building.',
  feud: 'And the coldest.',
};

/** Build the film JSON (same shape as buildFilm in script.js) from { at, by, list } and the AI names. */
export function buildAwardsFilm(awards, names = {}, { rehearsal = false, season = null } = {}) {
  // From version 2 the nominees are shown in a shuffled order and without their numbers: the winner shows only at the envelope.
  const sealed = (awards.version || 0) >= SEALED_FROM;
  const name = k => names[k] || k;
  const beats = [];
  const add = (type, o = {}) => beats.push({ type, ...o });
  const say = (who, text, mood) => add('line', { who, text, ...(mood ? { mood } : {}) });
  const list = awards.list || [];
  add('title', { dur: 5 });
  say('chair', season ? 'Good evening, and welcome to the Quorum Awards for season ' + season + '. Four weeks of the league, both divisions, real matches, real prices.'
    : 'Good evening, and welcome to the Quorum Awards. Thirty days, one practice wallet each, real matches, real prices.');
  say('chair', 'Nobody tonight wins any money. A few of you win some dignity. Envelopes, please.');
  list.forEach((a, i) => {
    const win = a.nominees[0], who = win.keys.map(name).join(' and ');
    if (INTRO[a.id]) say('chair', INTRO[a.id]);
    add('chart', { kicker: 'Award ' + (i + 1) + ' of ' + list.length + ' · the nominees', headline: a.title, dur: 6.5, rows: [],
      tiles: (sealed ? sealedOrder(a) : a.nominees).map(n => [n.keys.map(name).join(' & '), sealed ? 'nominated' : String(n.value).split(',')[0], 'plain']), foot: a.for });
    say('chair', 'And the award goes to...');
    add('pick', { label: a.title.toUpperCase(), home: who, sub: a.for, line: String(win.value), dur: 4.2 });
    const sp = a.speech;
    if (sp) {
      const mood = SAD.has(a.id) ? 'sheepish' : 'happy';
      if (SEATED.has(sp.who)) say(sp.who, sp.text, mood);
      else say('chair', name(sp.who) + ' could not be here tonight. It sends a note: ' + sp.text);
    }
    if (a.heckle && SEATED.has(a.heckle.who)) say(a.heckle.who, a.heckle.text, 'against');
  });
  say('chair', season ? 'That is season ' + season + '. Tomorrow every wallet starts again at 200 RON, and the second division gets another go at the first.' : rehearsal ? 'That was the rehearsal. The real envelopes are opened when the test ends, and they may still change.'
    : 'That is the end of the test. From tomorrow, the league: two divisions, four-week seasons, and a newborn bred from tonight\'s winners.');
  say('chair', 'Thank you all. Drive home safely. It is practice money, but still.');
  add('outro', { dur: 6 });
  const winners = list.filter(a => !SAD.has(a.id)).flatMap(a => a.nominees[0].keys).filter(k => SEATED.has(k));
  const losers = list.filter(a => a.id === 'spoon' || a.id === 'ouch').flatMap(a => a.nominees[0].keys).filter(k => SEATED.has(k));
  const day = new Date(awards.at || Date.now()).toISOString().slice(0, 10);
  return { cut: 'final', week: 'awards', session: 'AWARDS', weekLabel: new Date(day + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
    kicker: season ? 'AWARDS NIGHT · SEASON ' + season : rehearsal ? 'AWARDS NIGHT · REHEARSAL' : 'AWARDS NIGHT', titleText: 'The Quorum Awards',
    tagline: (season ? 'Season ' + season + ' of the league. ' : 'Thirty days of practice bets. ') + (WORDS[list.length] || list.length) + ' envelopes.',
    outroTitle: 'The Quorum Awards', outroLine: season ? 'Season ' + season + ' is over. Season ' + (season + 1) + ' begins.' : rehearsal ? 'A rehearsal. The real envelopes open when the test ends.' : 'The test is over. The league begins.',
    footer: season ? 'THE QUORUM AWARDS · BUILT FROM SEASON ' + season + '\'S REAL TICKETS' : 'THE QUORUM AWARDS · BUILT FROM THE TEST\'S REAL TICKETS', cast: Object.fromEntries([...SEATED].map(k => [k, {}])), beats, ticket: null, bomb: null,
    credit: [...new Set(winners)], blame: [...new Set(losers)], summary: null };
}
