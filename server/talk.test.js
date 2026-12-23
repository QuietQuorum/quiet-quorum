import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chatTick, ownerAction, responders } from './chatroom.js';
import { nudge, rulesChat, tagNames, cleanLines } from './social.js';
import { TALK, talkTick } from './talk.js';
import { AIS } from '../src/services/aiCatalog.js';
import { comingUp, splitTags, timelines } from '../src/services/chatView.js';

const MIN = 60000, HOUR = 60 * MIN, NOW = Date.parse('2026-12-23T15:00:00Z'), ROOM = 'lounge';
const iso = ms => new Date(ms).toISOString();
const match = (id, home, away, hours, prices = [2, 3.4, 3.6], extra = {}) => ({ id, league: '700', homeId: 'h' + id, awayId: 'a' + id, home_team: home, away_team: away, commence_time: iso(NOW + hours * HOUR), statusName: 'STATUS_SCHEDULED', sport_title: 'Test League',
  bookmakers: [{ title: 'DraftKings', markets: [{ key: 'h2h', outcomes: [home, 'Draw', away].map((name, i) => ({ name, price: prices[i] })) }] }], ...extra });
const bet = (strategy, id, side, price, status = 'pending', extra = {}) => ({ id: strategy + id, source: 'ai', strategy, status, stake: 10, season: 1, totalOdds: price, potentialReturn: 10 * price, datePlaced: iso(NOW - HOUR), matchDate: iso(NOW + 3 * HOUR),
  selections: [{ matchId: id, matchTitle: 'Inter vs Lazio', teams: ['Inter', 'Lazio'], market: 'h2h', side, selection: side === 'home' ? 'Inter' : 'Lazio', price, matchDate: iso(NOW + 3 * HOUR), ...(extra.result && { result: extra.result }) }], ...extra });
const world = (tickets = []) => ({ ais: Object.fromEntries(Object.keys(AIS).map(k => [k, { season: 1, deposit: 20000 }])), tickets });
const ctx = (...matches) => ({ matches, models: null, standings: {}, tips: null });
const argue = () => world([bet('elo', 'i', 'home', 2), bet('skeptic', 'i', 'away', 3.6)]);
const INTER = match('i', 'Inter', 'Lazio', 3);

test('two AIs on different sides of a match argue about it, tag each other, and settle it after the final whistle', async () => {
  const s = argue(), lines = await talkTick(s, ctx(INTER), { now: NOW });
  assert.ok(lines.length >= 4 && lines.every(l => l.room === ROOM && l.text && !/NaN|undefined|null|\{/.test(l.text)), JSON.stringify(lines, null, 1));
  assert.deepEqual(lines.slice(0, 3).map(l => l.who), ['elo', 'skeptic', 'elo']);
  assert.match(lines[0].text, /Inter vs Lazio.*20:00.*Inter to win/); assert.ok(lines[1].text.startsWith('@Elo ratings, ')); assert.ok(lines[2].text.includes('@The Skeptic'));
  const gaps = lines.slice(1).map((l, i) => (Date.parse(l.at) - Date.parse(lines[i].at)) / 1000);
  assert.ok(gaps.every(g => g >= 25 && g <= 75), 'about a minute apart: ' + gaps);
  assert.deepEqual(await talkTick(s, ctx(INTER), { now: NOW + 15 * MIN }), [], 'not again right away');
  // Lazio wins it: The Skeptic answers the old message.
  const over = { ...INTER, statusName: 'STATUS_FULL_TIME', score: { home: 0, away: 1, done: true } }, later = await talkTick(s, ctx(over), { now: NOW + 5 * HOUR });
  assert.deepEqual(later.slice(0, 2).map(l => l.who), ['skeptic', 'elo']); assert.equal(later[0].reply, lines[0].id); assert.match(later[0].text, /^@Elo ratings, .*0-1/);
  assert.equal(s.social.talk.open.length, 0);
});

test('a match that went to extra time is not used until a ticket tells its 90 minutes', async () => {
  const s = argue(); await talkTick(s, ctx(INTER), { now: NOW });
  const aet = { ...INTER, statusName: 'STATUS_FINAL_AET', score: { home: 2, away: 1, done: true } };
  assert.ok((await talkTick(s, ctx(aet), { now: NOW + 5 * HOUR })).every(l => !/finished|ended|:/.test(l.text) || !l.reply));
  assert.equal(s.social.talk.open.length, 1);
});

test('a ticket that just won or lost is talked about: a rival teases, a friend is kind', async () => {
  for (const [feel, status] of [[-5, 'lost'], [5, 'lost'], [5, 'won'], [-5, 'won']]) {
    const s = world([bet('elo', 'x', 'home', 2, status, { settledAt: iso(NOW - 20 * MIN), result: status === 'won' ? '2–0' : '0–2' })]);
    nudge(s.social = { relations: {}, mood: {}, chats: [], cursor: 0, day: null, notes: [] }, 'poisson', 'elo', feel);
    const [a, b, c] = await talkTick(s, ctx(), { now: NOW });
    assert.deepEqual([a.who, b.who, c.who], ['elo', 'poisson', 'elo']); assert.match(a.text, status === 'won' ? /Inter to win at 2\.00 \(2-0\).*\+10\.00 RON/ : /Inter to win at 2\.00 \(0-2\).*-10\.00 RON/);
    assert.ok(b.text.includes('@Elo ratings') && c.text.includes('@Poisson model'), b.text + ' / ' + c.text);
  }
});

test('Groq writes it when it can: tags and answers are kept, made-up numbers and scores are not', async () => {
  const say = (from, text, answers = null) => ({ from, text, answers }), run = async messages => { const s = argue(); return talkTick(s, ctx(INTER), { now: NOW, usage: { calls: 0 }, askJson: async (system, user) => { assert.match(user, /disagree about a coming match/); return { messages }; } }); };
  const good = await run([say('elo', 'Inter tonight. @skeptic will hate it.'), say('skeptic', '@Elo Ratings of course I do.', 1), say('elo', 'It finished 4-0 last time.'), say('skeptic', 'Nothing under 97% convinces me.'), say('elo', '@nobody asked you, @Skeptic', 1), say('skeptic', 'I stand by my first line.', 1)]);
  assert.deepEqual(good.map(l => [l.who, l.text, l.by]), [['elo', 'Inter tonight. @The Skeptic will hate it.', 'groq'], ['skeptic', '@Elo ratings of course I do.', 'groq'], ['elo', 'nobody asked you, @The Skeptic', 'groq'], ['skeptic', 'I stand by my first line.', 'groq']]);
  assert.deepEqual(good.map(l => l.reply), [undefined, undefined, undefined, good[0].id], 'the message right above is not quoted');
  assert.equal((await run([say('skeptic', 'I open, wrongly.'), say('elo', '@skeptic no.'), say('skeptic', 'Yes.')]))[0].by, 'rules');
  assert.equal((await run('nonsense'))[0].by, 'rules');
});

test('limits: Romanian daytime, a few a day spread out, never over the owner, and Groq is left for the council', async () => {
  const night = argue(); assert.deepEqual(await talkTick(night, ctx(INTER), { now: Date.parse('2026-12-23T03:00:00Z') }), []);
  const busy = argue(); for (const room of [ROOM, 'dropzone']) ownerAction(busy, { id: 'q' + room, type: 'message', room, text: 'hello' }, NOW - 2 * MIN); assert.deepEqual(await talkTick(busy, ctx(INTER), { now: NOW }), []);
  const poor = argue(); let asked = 0; await talkTick(poor, ctx(INTER), { now: NOW, usage: { day: '2026-12-23', calls: TALK.reserve }, askJson: async () => { asked++; } }); assert.equal(asked, 0);
  const s = world(Array.from({ length: 40 }, (_, i) => bet(['elo', 'skeptic', 'favorites', 'price'][i % 4], 'm' + i, 'home', 2, i % 2 ? 'won' : 'lost', { settledAt: iso(NOW - HOUR), result: '1–0' }))), starts = [];
  for (let t = Date.parse('2026-12-23T00:00:00Z'); t < Date.parse('2026-12-24T00:00:00Z'); t += 15 * MIN) { for (const x of s.tickets) x.settledAt = iso(t - HOUR); if ((await talkTick(s, ctx(), { now: t })).length) starts.push(new Date(t).getUTCHours()); }
  assert.ok(starts.length >= 6 && starts.length <= TALK.perDay, starts.join()); assert.ok(starts[0] >= 7 && starts.at(-1) >= 17, starts.join());
  assert.equal(new Set(s.social.talk.done).size, s.social.talk.done.length, 'nothing is talked about twice');
});

test('the page shows a line when its time comes, and who is typing', async () => {
  const s = argue(), lines = await talkTick(s, ctx(INTER), { now: NOW }), second = Date.parse(lines[1].at);
  const shown = at => (timelines(s.social, at).get(ROOM) || []).length;
  assert.deepEqual([shown(NOW), shown(second - 1), shown(second), shown(NOW + HOUR)], [1, 1, 2, lines.length]);
  assert.deepEqual(comingUp(s.social, ROOM, NOW), { who: 'skeptic', room: ROOM, at: second, typing: false }); assert.equal(comingUp(s.social, ROOM, second - 5000).typing, true); assert.equal(comingUp(s.social, 'second', NOW), null); assert.equal(comingUp(s.social, null, NOW + HOUR), null);
});

test('the owner steps in without a name: those who were talking answer', async () => {
  const s = argue(), lines = await talkTick(s, ctx(INTER), { now: NOW });
  const who = responders(s, ROOM, [{ id: 'you:z', text: 'come on, really?', at: iso(NOW + 10 * MIN) }]);
  assert.deepEqual([...who].sort(), [...new Set(lines.map(l => l.who))].filter(k => who.includes(k)).sort()); assert.equal(who.length, 2);
  await chatTick(s, { now: NOW + 20 * MIN, talk: true, ask: ctx(INTER) });
  assert.equal(s.social.live.filter(m => m.id.startsWith('talk:')).length, lines.length);
});

test('tags: any way of writing a name becomes the full one, and the page finds them', () => {
  const all = Object.keys(AIS);
  assert.equal(tagNames('@elo, @Skeptic Unhinged and @FAV1: ask @Owner. @someone @Favorites', all), '@Elo ratings, @The Skeptic Unhinged and @Favorites singles: ask @boss. someone @Favorites');
  assert.equal(tagNames('@elo not here', ['skeptic']), 'elo not here');
  assert.deepEqual(splitTags('No, @60 / 10 slips. @boss? a@b'), [{ text: 'No, ' }, { key: 'slips', text: '@60 / 10 slips' }, { text: '. ' }, { key: 'you', text: '@boss' }, { text: '? a@b' }]);
  assert.deepEqual(cleanLines([{ from: 'elo', text: 'One' }, { from: 'ghost', text: 'Two' }, { from: 'skeptic', text: 'Three', answers: 1 }, { from: 'elo', text: 'Four', answers: 2 }], all), [{ who: 'elo', text: 'One' }, { who: 'skeptic', text: 'Three', to: 0 }, { who: 'elo', text: 'Four' }]);
  assert.ok(typeof rulesChat === 'function');
});
