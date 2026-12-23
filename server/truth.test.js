import { test } from 'node:test';
import assert from 'node:assert/strict';
import { factCheck, clubWords, numbersIn, onlyTrue } from './truth.js';
import { GROQ } from './groq.js';
import { config } from './config.js';
import { chatTick, ownerAction } from './chatroom.js';
import { rooms, rulesChat, facts as socialFacts, socialTick } from './social.js';
import { talkTick } from './talk.js';
import { AIS } from '../src/services/aiCatalog.js';

const HOUR = 3600000, NOW = Date.parse('2026-12-23T18:00:00Z'), iso = ms => new Date(ms).toISOString();
const FACTS = {
  topic: { whatHappened: 'Elo ratings just won a bet: Inter to win at 1.87 (Inter vs Lazio), final score 2-0, +8.70 RON.' },
  speakers: [{ name: 'Elo ratings', seasonProfit: 12.4, today: [{ result: 'won', profit: 8.7, odds: 1.87, matches: ['Inter vs Lazio (2-0)'] }] },
    { name: 'The Skeptic', seasonProfit: -20.5, today: [{ result: 'lost', profit: -5, odds: 3.1, matches: ['Napoli vs Fiorentina'] }], next: [{ odds: 2.2, picks: ['Porto vs Braga: Porto @ 1.6', 'Real Madrid vs Barcelona: Draw @ 3.75'] }] }],
  asked: [{ match: 'Porto vs Braga', kickoffRomanianTime: 'Wed, 23 Dec, 21:30', pick: 'Porto to win', price: '1.60', bookmakersOwnChance: '58%', lastGames: { Porto: 'W 3-1, L 0-1', Braga: 'D 1-1' } }],
  nextMatches: [{ match: 'Ajax vs Utrecht', pricesHomeDrawAway: '1.45 / 4.50 / 6.00' }],
};
const ok = factCheck(FACTS, { said: ['Inter @ 1.95, was it 4-0?'], clubs: clubWords(null, [{ home_team: 'Ross County', away_team: 'Kilmarnock' }]) });

test('what stands in the facts may be said, in many ways', () => {
  for (const t of ['@The Skeptic, Inter won 2-0 and paid 1.87.', '+8.70 RON, thank you.', 'I lost 5.00 RON.', 'Porto at 1.60, the bookmaker says 58%.', 'Kick-off is at 21:30.', 'Porto won 3-1, then lost 0-1.', 'Even @60 / 10 slips would take that.', 'WHO DOUBTED ME? Everyone.',
    "Inter's win was mine.", 'Two of you laughed.', 'Inter 2-nil.', '@Elo ratings Nobody asked you.', 'Nice. NEVER again.', 'Ajax at 1.45? Utrecht at 6.00 is braver.', 'Real Madrid and Barcelona to draw at 3.75.', 'You got 1.95 on Inter, boss.', 'Merry Christmas, @boss.', 'I said it on Boxing Day — And I was right.', 'See you on New Year\'s Eve.', '- And you call that a plan?', 'Inter a castigat cu 2 la 0.', 'Inter at 1.87, Porto at 1.60.'])
    assert.equal(ok.problem(t), null, t);
});

test('invented scores are out, also in words, in Romanian, at the wrong match or for the wrong team', () => {
  for (const t of ['Inter won 3-0.', 'Inter 2–1.', 'They won three-nil.', 'Castiga cu 4 la 1.', 'Inter finished 3-1.', 'Lazio won 2-0.', 'Inter lost 2-0.', 'Ajax won 2-0.', 'Yes, Inter 4-0.']) assert.notEqual(ok.problem(t), null, t);
});

test('invented odds, chances, money and times are out, also a real price at the wrong team', () => {
  for (const t of ['Porto at 1.87 looks fine.', 'Inter at 1.60 and Porto at 1.87.', 'Braga at 1.60, thank you.', 'Utrecht at 1.45.', 'Price moved from 1.87 to 1.80.', 'I am 97% sure.', 'A 61 percent chance.', '-8.70 RON for you.', 'I made 100 RON.', 'Kick-off is at 20:45.', 'Cota 2,10 e buna.']) assert.notEqual(ok.problem(t), null, t);
});

test('clubs and matches nobody mentioned are out', () => {
  for (const t of ['Arsenal would never.', 'It is like Juventus again.', 'PSG next.', 'And then PSG.', 'Kilmarnock would do it.', 'I called Braga vs Porto and Milan vs Roma.', 'I hear Mbappe is injured.']) assert.notEqual(ok.problem(t), null, t);
});

test('numbers are read as people write them', () => {
  const read = t => numbersIn(t).map(n => n.kind + ' ' + (n.sign || '') + n.value + (n.percent ? '%' : ''));
  assert.deepEqual(read('W 2-1 at 19:45, 1,87 or 1.87, 61%, -5.00 RON'), ['time 19:45', 'score 2-1', 'number 1.87', 'number 1.87', 'number 61%', 'number -5']);
  assert.deepEqual(read('60 / 10 slips, TESTER01 and 60/10 REBORN+ agree'), []);
});

test('an answer to an invented message goes with it', () => {
  const kept = onlyTrue([{ text: 'Inter won 2-0.' }, { text: 'It was 5-0!' }, { text: 'What a night that was.', answers: 2 }, { text: 'Calm down.', answers: 1 }], ok);
  assert.deepEqual(kept.map(m => m?.text || null), ['Inter won 2-0.', null, null, 'Calm down.']);
});

/* Every place where Groq writes, with a Groq that lies. */
const bet = (strategy, id, status, price, result, teams = ['Inter', 'Lazio']) => ({ id: strategy + id, source: 'ai', strategy, status, stake: 10, season: 1, totalOdds: price, potentialReturn: 10 * price, datePlaced: iso(NOW - 9 * HOUR), matchDate: iso(NOW - 4 * HOUR), ...(status !== 'pending' && { settledAt: iso(NOW - HOUR) }),
  selections: [{ matchId: id, matchTitle: teams.join(' vs '), teams, market: 'h2h', side: 'home', selection: teams[0], price, matchDate: iso(status === 'pending' ? NOW + 3 * HOUR : NOW - 4 * HOUR), ...(result && { result }) }] });
const world = tickets => ({ ais: Object.fromEntries(Object.keys(AIS).map(k => [k, { season: 1, deposit: 20000 }])), tickets });
/** A Groq that answers with make(facts, system). */
function fakeGroq(t, make) {
  const saved = { key: config.groqKey, gap: GROQ.gap, fetch: globalThis.fetch };
  t.after(() => { config.groqKey = saved.key; GROQ.gap = saved.gap; globalThis.fetch = saved.fetch; });
  config.groqKey = 'test'; GROQ.gap = 0;
  globalThis.fetch = async (url, init) => { const [system, user] = JSON.parse(init.body).messages.map(m => m.content); return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(make(JSON.parse(user), system)) } }], usage: { total_tokens: 1 } })); };
}
const LIES = /9-0|4\.44|Juventus|88%/;

test('evening chats and press conferences: the invented part is gone, the true part stays', async t => {
  const big = { ...bet('elo', 'i', 'won', 1.87, '2–0'), stake: 100, potentialReturn: 187 };
  const s = world([big, bet('skeptic', 'n', 'lost', 3.1, '0–1', ['Napoli', 'Fiorentina'])]), usage = {};
  fakeGroq(t, (facts, system) => {
    assert.match(system, /A program checks every sentence/);
    if (!facts.members) return { headline: 'A good night', intro: 'It ended 9-0.', article: ['The ticket paid 1.87.', 'It should have paid 4.44.'], qa: [{ q: 'How was it?', a: 'Inter won 2-0.' }, { q: 'And Juventus?', a: 'No idea.' }, { q: 'Skill?', a: 'Rules.' }] };
    const [a, b] = facts.members.map(m => m.key);
    return { messages: [{ from: a, text: 'What a day.' }, { from: b, text: 'Inter won 9-0!' }, { from: a, text: 'I know, I was there.', answers: 2 }, { from: b, text: 'At 4.44 too.' }, { from: a, text: 'Be serious, please.' }, { from: b, text: 'I am always serious.', answers: 5 }] };
  });
  const made = await socialTick(s, { now: NOW, usage }), groq = made.filter(c => c.by === 'groq');
  assert.ok(groq.length); for (const c of groq) assert.deepEqual(c.lines.map(l => l.text), ['What a day.', 'Be serious, please.', 'I am always serious.']);
  assert.ok(!LIES.test(JSON.stringify([made, s.social.press])), JSON.stringify(s.social.press));
  const conf = s.social.press.find(p => p.by === 'groq'); assert.ok(conf); assert.equal(conf.headline, 'A good night'); assert.ok(conf.qa.length === 2);
  assert.ok(usage.texts > 0 && usage.dropped > 0 && usage.names > 0);
});

test('when everything is invented the rules write', async t => {
  fakeGroq(t, facts => (facts.members ? { messages: facts.members.slice(0, 5).map(m => ({ from: m.key, text: 'Juventus 9-0 at 4.44.' })) } : { headline: '9-0!', qa: [] }));
  const s = world([bet('elo', 'i', 'won', 1.87, '2–0')]), made = await socialTick(s, { now: NOW, usage: {} });
  assert.ok(made.length && made.every(c => c.by === 'rules')); assert.ok(!LIES.test(JSON.stringify([made, s.social.press])));
});

test('answers to the owner: no question about matches needed for the check, and its own score is not confirmed', async t => {
  fakeGroq(t, facts => ({ messages: facts.speakers.map((m, i) => ({ from: m.key, text: ['Yes, Inter won 5-0.', 'I am up 88 RON.', 'Hello, boss.'][i % 3] })) }));
  const s = world([bet('elo', 'i', 'won', 1.87, '2–0')]);
  ownerAction(s, { id: 'q', type: 'message', room: 'lounge', text: 'who is happy that it was 5-0?' }, NOW);
  await chatTick(s, { now: NOW, usage: {} });
  assert.deepEqual(s.social.live.filter(m => m.id.startsWith('a:q')).map(m => m.text), ['Hello, boss.']);
});

test('conversations between AIs: what was said earlier proves nothing', async () => {
  const s = world([bet('elo', 'i', 'won', 1.87, '2–0')]), usage = { day: '2026-12-23', calls: 0 };
  s.social = { relations: {}, mood: {}, chats: [], cursor: 0, day: null, notes: [], live: [{ id: 'old', room: 'lounge', who: 'poisson', at: iso(NOW - 3 * HOUR), text: 'It was 9-0 at 4.44.' }] };
  let asked; const lines = await talkTick(s, { matches: [], models: null, standings: {}, tips: null }, { now: NOW - HOUR / 2, usage, askJson: async (system, user) => { asked = JSON.parse(user); const [a, b] = asked.speakers.map(x => x.key);
    return { messages: [{ from: a, text: 'Inter, 2-0. Easy.' }, { from: b, text: '@Elo ratings, as I said, 9-0.' }, { from: b, text: '@Elo ratings, enjoy it while it lasts.' }, { from: a, text: 'I will. 1.87 times.' }] }; } });
  assert.match(JSON.stringify(asked.earlier), /9-0/); assert.deepEqual(lines.map(l => [l.by, l.text]), [['groq', 'Inter, 2-0. Easy.'], ['groq', '@Elo ratings, enjoy it while it lasts.'], ['groq', 'I will. 1.87 times.']]);
});

test('a conversation spoiled by something made up is written once more, and only once', async () => {
  const run = async again => { const s = world([bet('elo', 'i', 'won', 1.87, '2–0')]), asked = [], lines = await talkTick(s, { matches: [], models: null, standings: {}, tips: null }, { now: NOW - HOUR / 2, usage: { day: '2026-12-23', calls: 0 }, askJson: async (system, user) => { const f = JSON.parse(user), [a, b] = f.speakers.map(x => x.key), open = asked.length ? again : 'Inter, 9-0. Easy.'; asked.push(f);
    return { messages: [{ from: a, text: open }, { from: b, text: '@Elo ratings, enjoy it while it lasts.', answers: 1 }, { from: a, text: 'I will.', answers: 2 }] }; } }); return { asked, lines }; };
  const good = await run('Inter, 2-0. Easy.'); assert.deepEqual(good.lines.map(l => [l.by, l.text])[0], ['groq', 'Inter, 2-0. Easy.']); assert.equal(good.asked.length, 2);
  assert.deepEqual(good.asked[1].rejected, [{ text: 'Inter, 9-0. Easy.', why: 'score 9-0 is not in the facts' }]); assert.equal(good.asked[0].rejected, undefined);
  const bad = await run('Inter, 8-0 then.'); assert.equal(bad.asked.length, 2); assert.ok(bad.lines.length >= 3 && bad.lines.every(l => l.by === 'rules' && !/8-0|9-0/.test(l.text)));
});

test('the plain chat counts every ticket of the day', () => {
  const s = world([1, 2, 3, 4, 5].map(i => bet('elo', 'm' + i, 'lost', 2, '0–1'))), room = rooms(s).find(r => r.members.includes('elo')), info = socialFacts(s, room.members, NOW);
  assert.ok(rulesChat(room, info, '2026-12-23', s).some(l => l.who === 'elo' && l.text.includes('-50.00 RON')));
});
