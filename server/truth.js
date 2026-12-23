// Nothing the chat model makes up may reach the page (owner, 23 Dec 2026: "I do not want it to make up scores or odds").
// Every text Groq writes is checked against the facts it was given, by code, not by another model:
// - every number (score, price, chance, money, time, count) must stand in the facts, a "+" or "-" with the right sign;
// - next to a club's name it must belong to a match of that club, a price to that club's own bet, a "won" or "lost" to the real result;
// - clubs, matches and other names that are not in the facts are out;
// - what an AI said earlier proves nothing, and a score only the owner wrote does not either.
// What fails is dropped and the plain rules write instead. Too strict costs a joke, too soft costs the truth.
import { AIS } from '../src/services/aiCatalog.js';
import { ALIASES, GENERIC, STOP, norm, plain } from '../src/services/copySlip.js';

const list = text => new Set(text.split(' '));
// Capitalised words that are not clubs or people.
const WORDS = list('i ron ok vs v ht ft var tv ai ais elo poisson pinnacle draftkings groq chair council scout scouts boss owner skeptic english romanian romania european europe asian '
  + 'home away draw over under goal goals god excel internet monday mondays tuesday wednesday thursday friday saturday saturdays sunday sundays january february march april may june july august september october november december christmas santa claus grinch eve new year boxing day premier league champions cup sir mr mrs dr professor captain king queen sherlock einstein pm am ps vip dm '
  + 'luni marti miercuri joi vineri sambata duminica ianuarie februarie martie aprilie mai iunie iulie septembrie octombrie noiembrie decembrie craciun');
// Clubs that are also words: as the first word of a sentence they say nothing.
const PLAIN = list('nice reading hearts derby forest palace wolves rapid star stars villa orient como lens final royal first second order and red bull man bet hove hotspur ham');
const FAMOUS = 'arsenal chelsea liverpool everton fulham brentford bournemouth burnley sunderland leeds leicester southampton ipswich aston crystal watford norwich celtic rangers aberdeen villarreal sevilla valencia girona osasuna getafe '
  + 'mallorca espanyol sociedad lazio atalanta fiorentina bologna torino udinese genoa parma cagliari sassuolo lecce schalke stuttgart freiburg hoffenheim augsburg bremen hamburg mainz lille rennes lens strasbourg nantes toulouse brest '
  + 'feyenoord braga anderlecht brugge galatasaray fenerbahce besiktas trabzonspor panathinaikos paok aek botosani petrolul farul hermannstadt otelul voluntari chindia arges flamengo palmeiras boca river santos corinthians '
  + 'argentina brazil france germany spain portugal england italy netherlands belgium croatia';

const COUNT = { zero: 0, nil: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, unu: 1, doi: 2, trei: 3, patru: 4, cinci: 5, sase: 6, sapte: 7 };
const SPOKEN = new RegExp('\\b(' + Object.keys(COUNT).join('|') + ')(?:\\s*-\\s*|\\s+la\\s+|\\s+)(' + Object.keys(COUNT).join('|') + ')\\b', 'g');
const ISO = /\b\d{4}-\d{2}-\d{2}(?:t(\d{2}:\d{2})[\d:.]*z?)?/gi;
const NAMES = new RegExp('@?(?<![\\p{L}\\p{N}])(' + Object.values(AIS).flatMap(a => [a.name, a.short]).filter(n => n?.length > 2).sort((a, b) => b.length - a.length).map(n => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')(?![\\p{L}\\p{N}])', 'giu');

/** Names of the AIs hold digits ("60 / 10 slips", "TESTER01"): they are not numbers. */
const withoutNames = text => String(text).replace(NAMES, ' § ');

/** The numbers of a text: [{ kind: 'score' | 'time' | 'number', value, sign, percent, money }]. */
export function numbersIn(text) {
  const out = [], take = (re, make) => { rest = rest.replace(re, (...m) => { out.push(make(m)); return ' '; }); };
  let rest = withoutNames(plain(text).replace(/[−–—]/g, '-')).replace(ISO, (_, at) => { if (at) out.push({ kind: 'time', value: at }); return ' '; });
  take(/(?<![\d.,])([01]?\d|2[0-3]):([0-5]\d)(?!\d)/g, m => ({ kind: 'time', value: m[1].padStart(2, '0') + ':' + m[2] }));
  take(/(?<![\d.,+-])(\d{1,2})\s*(?:-|:|\bla\b|\bto\b)\s*(\d{1,2})(?![\d%]|[.,]\d)/g, m => ({ kind: 'score', value: Number(m[1]) + '-' + Number(m[2]) }));
  take(/(?<![\d.,+-])(\d{1,2})\s*-?\s*nil\b/g, m => ({ kind: 'score', value: Number(m[1]) + '-0' }));
  take(SPOKEN, m => ({ kind: 'score', value: COUNT[m[1]] + '-' + COUNT[m[2]] }));
  take(/([+-]?)\s?(\d+(?:[.,]\d+)?)(\s*(?:%|percent\b|per cent\b|la suta\b))?(\s*(?:ron|lei)\b)?/g, m => ({ kind: 'number', value: Number(m[2].replace(',', '.')), sign: m[1], percent: Boolean(m[3]), money: Boolean(m[4]) || m[1] !== '' }));
  return out;
}

// 1.17 may stand for 1.1667: rounding to the cent is not inventing.
const cents = v => Math.round(v * 100) / 100;
const same = (said, fact) => said.kind === fact.kind && (said.value === fact.value || (said.kind === 'number' && !Number.isInteger(fact.value) && said.value === cents(fact.value))) && !(said.sign && fact.sign !== said.sign && (said.sign === '-' || fact.sign === '-')) && !(said.percent && !fact.percent);
const titlesIn = text => [...String(text).matchAll(/([^":;,()|]+?) vs\.? ([^":;,()|]+)/g)].map(m => [norm(m[1]), norm(m[2])]);

/** The facts in pieces, one per value: its text, everything it is about, the pick beside it. */
function pieces(facts) {
  const out = [], put = (text, about, pick) => out.push({ text: String(text).replace(/[−–—]/g, '-'), about: about.join(' | '), pick });
  const walk = (node, about, key = '', above) => {
    if (node === null || node === undefined) return;
    if (Array.isArray(node)) { for (const v of node) walk(v, about, key, above); return; }
    if (typeof node !== 'object') { put(node, [...about, node, key], String(node).match(/ vs .*?: ([^@]+)@/)?.[1] || above); return; }
    const own = Object.entries(node), pick = own.find(([k, v]) => /^(pick|selection)$/.test(k) && typeof v === 'string')?.[1] || above;
    // The matches this object is about: { match: 'A vs B' } or { matches: ['A vs B', 'C vs D'] }.
    const here = [...about, ...own.flatMap(([k, v]) => typeof v === 'string' && / vs /.test(v) ? [v] : Array.isArray(v) && /^match/.test(k) ? v.filter(x => typeof x === 'string') : [])];
    for (const [k, v] of own) {
      if (k === 'pricesHomeDrawAway' && typeof node.match === 'string') { const [home, away] = node.match.split(' vs '); String(v).split(' / ').forEach((p, i) => put(p, [...here, k], [home, 'Draw', away][i])); }
      else if (v !== null && typeof v !== 'object') put(v, [...here, v, k], pick || String(v).match(/ vs .*?: ([^@]+)@/)?.[1]);   // { "Porto": "W 3-1" }: about Porto too
      else walk(v, here, k, pick);
    }
  };
  walk(facts, []);
  return out;
}

/** Words of club names, to notice one that opens a sentence: known clubs, and those on tickets and in the match list. */
export function clubWords(state, matches = []) {
  const all = new Set(), add = (text, least = 5) => { for (const w of norm(text).split(' ')) if (w.length >= least && !GENERIC.has(w) && !STOP.has(w) && !PLAIN.has(w)) all.add(w); };
  add(FAMOUS, 3); for (const [club, others] of Object.entries(ALIASES)) { add(club, 3); others.forEach(o => add(o, 3)); }
  for (const t of state?.tickets || []) for (const s of t.selections || []) add(s.matchTitle);
  for (const m of matches) add(m.home_team + ' ' + m.away_team);
  return all;
}

const WON = /\b(won|wins?|winning|beat|beats|beating|castig\w*|batut|bate)\b/, LOST = /\b(lost|loses?|losing|pierd\w*)\b/, DREW = /\b(drew|egal)\b/;
const MINE = /\b(i|we|my|our|you|your|me|us|not|never|if|should|could|would|will|eu|tu|nu|daca)\b|n't\b/;

/**
 * A checker for texts written from `facts`: ok(text) is true when nothing in it is made up, ok.problem(text) says what is.
 * `said` = what the owner wrote (its prices may be repeated, a score in it proves nothing), `clubs` = clubWords(),
 * `usage` (the day's Groq counter) keeps how many texts were checked and dropped (`names`: for a name).
 */
export function factCheck(facts, { said = [], clubs = clubWords(), usage } = {}) {
  const parts = [...pieces(facts).map(p => ({ ...p, numbers: numbersIn(p.text) })), ...said.map(t => ({ text: t, about: t, said: true, numbers: numbersIn(t).filter(n => n.kind !== 'score') }))];
  const known = new Set([...norm(JSON.stringify(facts) + ' ' + said.join(' ')).split(' '), ...Object.values(AIS).flatMap(a => norm(a.name + ' ' + (a.short || '')).split(' '))]);
  const names = [...new Set(parts.flatMap(p => titlesIn(p.about)).flat())].filter(n => n && n.split(' ').length <= 6);
  // A club is recognised by its whole name, its other names or a word that no other club here has.
  const words = new Map(); for (const n of names) for (const w of new Set(n.split(' '))) if (w.length >= 3 && !STOP.has(w) && !PLAIN.has(w) && (w === 'inter' || !GENERIC.has(w))) words.set(w, [...(words.get(w) || []), n]);
  const hasWord = (text, w) => text.includes(' ' + w + ' ');
  const clubsIn = text => { const t = ' ' + norm(text) + ' '; return names.filter(n => hasWord(t, n) || (ALIASES[n] || []).some(a => hasWord(t, a)) || n.split(' ').some(w => words.get(w)?.length === 1 && hasWord(t, w))); };
  for (const p of parts) { p.clubs = clubsIn(p.about); p.titles = titlesIn(p.about).filter((t, i, all) => all.findIndex(x => x.join() === t.join()) === i); p.on = p.pick ? clubsIn(p.pick) : []; }

  /** How `club` did in the match of a piece with this score, null when the piece does not say. */
  function outcome(p, score, club) {
    const form = p.text.match(new RegExp('\\b([WDL]) ' + score + '\\b'));
    if (form) return { W: 'won', L: 'lost', D: 'drew' }[form[1]];
    const title = p.titles.find(t => t.includes(club)), [h, a] = score.split('-').map(Number);
    return !title || p.titles.length > 1 ? null : h === a ? 'drew' : (h > a) === (title[0] === club) ? 'won' : 'lost';
  }
  function wrongNumber(text) {
    for (const sentence of String(text).split(/(?<=[.!?;])\s+/)) for (const clause of sentence.split(/,\s|\s(?:and|but|while|si|iar|dar)\s/i)) {
      const named = [clause, sentence, text].map(clubsIn).find(c => c.length) || [], low = plain(clause);
      for (const n of numbersIn(clause)) {
        const what = n.kind + ' ' + n.value;
        let where = parts.filter(p => p.numbers.some(k => same(n, k)));
        if (!where.length) return what + ' is not in the facts';
        if (where.some(p => !p.said)) where = where.filter(p => !p.said);   // the facts know which match a price is for, a message with three prices does not
        const price = n.kind === 'number' && !n.money && !n.percent && !Number.isInteger(n.value);
        if (!named.length || n.money || (n.kind === 'number' && !n.percent && !price)) continue;
        where = where.filter(p => !p.clubs.length || named.some(c => p.clubs.includes(c)));
        if (!where.length) return what + ' belongs to another match';
        if (named.length > 1) continue;
        if (price && !where.some(p => !p.on.length || p.on.includes(named[0]))) return what + ' is the price of the other side';
        const claims = [WON.test(low) && 'won', LOST.test(low) && 'lost', DREW.test(low) && 'drew'].filter(Boolean);
        if (n.kind === 'score' && claims.length === 1 && !MINE.test(low) && !where.some(p => [null, claims[0]].includes(outcome(p, n.value, named[0])))) return named[0] + ' did not do that';
      }
    }
    return null;
  }
  function wrongName(text) {
    const clean = withoutNames(text).replace(/[’`]/g, "'"), shouting = (clean.match(/\p{Lu}{2,}/gu) || []).length >= 3;
    for (const m of clean.matchAll(/(?<![\p{L}\p{N}'])\p{Lu}[\p{L}\p{N}]*/gu)) {
      const word = plain(m[0]).replace(/[^a-z0-9]/g, ''), one = word.endsWith('s') ? word.slice(0, -1) : word;
      if (!word || known.has(word) || known.has(one) || WORDS.has(word)) continue;
      const opens = /(^|[.!?:;"“”(§…–—-]|§,)\s*$/.test(clean.slice(0, m.index)), loud = m[0].length > 1 && m[0] === m[0].toUpperCase();
      if (opens || loud || shouting ? clubs.has(word) || clubs.has(one) : true) return m[0];
    }
    return null;
  }
  const problem = text => { const number = wrongNumber(text), name = number ? null : wrongName(text); return number || (name && 'the name ' + name + ' is not in the facts'); };
  const ok = text => { const bad = problem(String(text ?? '')); if (usage) { usage.texts = (usage.texts || 0) + 1; if (bad) usage.dropped = (usage.dropped || 0) + 1; if (bad?.startsWith('the name')) usage.names = (usage.names || 0) + 1; } return !bad; };
  return Object.assign(ok, { problem });
}

/** Told to the model as well, so that it seldom happens. */
export const STRICT = ' A program checks every sentence: one with a number, score, price, percentage, time, club or match that is not in the facts, or that stands next to the wrong team, is deleted. When in doubt, say it without a number.';

/** The model's messages with null for the made-up ones and for the answers to those (the places stay, "answers" counts them). */
export function onlyTrue(messages, ok) {
  const out = [];
  for (const m of Array.isArray(messages) ? messages : []) { const to = Number(m?.answers) - 1; out.push(m && !(to >= 0 && to < out.length && out[to] === null) && ok(m.text) ? m : null); }
  return out;
}
