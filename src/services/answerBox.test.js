import test from 'node:test';
import assert from 'node:assert/strict';
import { answerBox } from './answerBox.js';

const line = (id, time) => JSON.stringify({ event: 'message', time, message: JSON.stringify({ messages: [{ id }] }) });
const ids = box => box.all().map(a => a.messages[0].id);
function setUp(shelves) {
  const asked = [], box = answerBox({ servers: ['one', 'two'], open: async t => JSON.parse(t), read: async (server, since) => { asked.push(server + ' ' + since); if (!shelves[server]) throw new Error('429'); return shelves[server]; } });
  return { asked, box };
}

test('an answer only the second server took still arrives', async () => {
  const shelves = { one: [], two: [line('a', 100)] }, { asked, box } = setUp(shelves);
  await box.look(1000); assert.deepEqual(ids(box), ['a']); assert.deepEqual(asked, ['one 3h', 'two 3h']);
  shelves.one = [line('b', 200), 'not json']; await box.look(20000);
  assert.deepEqual([ids(box), asked.slice(2)], [['a', 'b'], ['one 3h']], 'the first one had it: the second is left alone');
  shelves.two = [line('a', 100), line('b', 201)]; await box.look(40000);
  assert.deepEqual([ids(box), asked.slice(3)], [['a', 'b'], ['one 200', 'two 100']], 'each server has its own "read up to", nothing is shown twice');
});

test('a server that refuses is skipped; one that only has nothing new is not followed by the other every time', async () => {
  const { box } = setUp({ two: [line('a', 100)] }); await box.look(1000); assert.deepEqual(ids(box), ['a']);
  const calm = setUp({ one: [], two: [] }); for (const t of [1000, 13000, 25000, 37000]) await calm.box.look(t);
  assert.deepEqual(calm.asked.map(a => a.split(' ')[0]), ['one', 'two', 'one', 'one', 'one', 'two']);
});

test('asks at the start, while waiting, and a little after an answer for the rest of it', async () => {
  const shelves = { one: [], two: [] }, { box } = setUp(shelves);
  assert.equal(box.due(false, 1000), true); await box.look(1000);
  assert.deepEqual([box.due(false, 60000), box.due(true, 5000), box.due(true, 9000)], [false, false, true]);
  shelves.one = [line('a', 100)]; await box.look(100000);
  assert.deepEqual([box.due(false, 130000), box.due(false, 200000)], [true, false]);
});
