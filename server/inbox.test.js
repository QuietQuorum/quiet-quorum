import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { inboxTopic, openMessage, processInbox, sealMessage } from './inbox.js';

const key = crypto.randomBytes(32);
const NOW = Date.parse('2026-11-21T12:00:00Z');
const line = (id, message, time = NOW / 1000) => JSON.stringify({ id, time, event: 'message', message });
const request = extra => ({ id: crypto.randomUUID(), at: NOW - 60000, text: 'Arsenal - Chelsea\n1\n2.00', stake: 10, bookmaker: 'Betano', ...extra });
const ticket = { id: 't1', stake: 10, totalOdds: 2, potentialReturn: 20, selections: [{ matchId: 'm1' }] };

test('the topic is private to the key, and messages round-trip', () => {
  assert.match(inboxTopic(key), /^abm-[0-9a-f]{32}$/);
  assert.notEqual(inboxTopic(key), inboxTopic(crypto.randomBytes(32)));
  const value = request();
  assert.deepEqual(openMessage(key, sealMessage(key, value)), value);
  assert.throws(() => openMessage(crypto.randomBytes(32), sealMessage(key, value)));
});

test('the page and the engine derive the same inbox, and the engine opens what the page seals', async () => {
  const vault = await import('./pages/vault.js');
  const page = await import('../src/services/vault.js');
  const salt = vault.newSalt();
  const password = 'a-test-password-for-inbox';
  const serverKey = vault.deriveKey(password, salt);
  const browserKey = await page.deriveKey(password, { salt, iterations: vault.ITERATIONS });
  assert.equal(await page.inboxTopic(browserKey), inboxTopic(serverKey));
  const value = { id: 'x', at: NOW, text: 'Arsenal - Chelsea' };
  assert.deepEqual(openMessage(serverKey, await page.sealMessage(browserKey, value)), value);
});

test('saves each sealed ticket once and ignores foreign, replayed and old messages', async () => {
  const state = {};
  const placed = [], notes = [];
  const good = request();
  const lines = [
    line('a', sealMessage(key, good)),
    line('b', sealMessage(crypto.randomBytes(32), request())), // someone without the key
    line('c', 'hello'),                                         // not a ticket at all
    line('d', sealMessage(key, good)),                          // the same ticket posted again
    line('e', sealMessage(key, request({ at: NOW - 3 * 864e5 }))), // too old
  ];
  const run = () => processInbox({ key, state, now: NOW, fetchLines: async () => lines,
    place: async r => { placed.push(r); return ticket; }, notify: async n => { notes.push(n); } });
  const done = await run();
  assert.equal(done.length, 1);
  assert.equal(placed.length, 1);
  assert.equal(placed[0].stake, 10);
  assert.equal(notes[0].title, 'Ticket copied');
  assert.equal(state.copyLog[0].ok, true);
  assert.deepEqual(await run(), []); // a second pass sees the same messages and does nothing
  assert.equal(placed.length, 1);
});

test('a refused ticket is logged and reported, not lost silently', async () => {
  const state = {};
  const notes = [];
  await processInbox({ key, state, now: NOW, fetchLines: async () => [line('x', sealMessage(key, request()))],
    place: async () => { throw new Error('Real Madrid vs Getafe: Not found in the fixture list.'); }, notify: async n => { notes.push(n); } });
  assert.equal(state.copyLog[0].ok, false);
  assert.match(state.copyLog[0].message, /Not found/);
  assert.equal(notes[0].title, 'Ticket not copied');
});

test('an unreachable inbox does not break the engine pass', async () => {
  const state = {};
  assert.deepEqual(await processInbox({ key, state, now: NOW, fetchLines: async () => { throw new Error('offline'); }, place: async () => ticket }), []);
});

test('two inbox servers: each read, the same request handled once, and one server down is fine', async () => {
  const state = {}, placed = [];
  const one = request(), sealed = sealMessage(key, one);
  const lines = { 'https://a': [line('x1', sealed)], 'https://b': [line('y1', sealed), line('y2', sealMessage(key, request()))] };
  const run = (down = null) => processInbox({ key, state, now: NOW, servers: ['https://a', 'https://b'],
    fetchLines: async server => { if (server === down) throw new Error('offline'); return lines[server]; },
    place: async r => { placed.push(r); return ticket; }, notify: async () => {} });
  await run();
  assert.equal(placed.length, 2, 'the request on both servers counts once, the other one too');
  await run('https://a');
  assert.equal(placed.length, 2, 'nothing twice on the next pass');
  assert.ok(state.inbox.sinceBy['https://b'] >= NOW / 1000);
});
