import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomManager, viewFor } from '../server/rooms.js';
import { SHINOBI } from '../public/engine/data.js';
const ids = SHINOBI.map(s => s.id);
test('online flow: secret sixes, secret fours, then a battle and a rematch', () => {
  const R = new RoomManager(), { room } = R.create('Ann'); assert.equal(room.status, 'waiting');
  R.join(room.code, 'Ben'); assert.throws(() => R.join(room.code, 'Cy'), /full/);
  R.act(room, 0, { type: 'pool', pool: ids.slice(0, 6) }); assert.equal(viewFor(room, 1).seats[0].pool, null);
  assert.throws(() => R.act(room, 1, { type: 'pool', pool: ids.slice(0, 5) }));
  R.act(room, 1, { type: 'pool', pool: ids.slice(2, 8) }); assert.equal(room.status, 'pick'); assert.equal(viewFor(room, 1).seats[0].pool.length, 6);
  R.act(room, 0, { type: 'team', team: { ids: ids.slice(0, 4), lanes: [0, 3, 6] } }); assert.equal(viewFor(room, 1).seats[0].team, null);
  assert.throws(() => R.act(room, 1, { type: 'team', team: { ids: ids.slice(0, 4), lanes: [0, 3, 6] } }), /own 6/);
  R.act(room, 1, { type: 'team', team: { ids: ids.slice(3, 7), lanes: [0, 3, 6] } }); assert.equal(room.status, 'playing');
  assert.ok(!JSON.stringify(viewFor(room, 0)).includes(room.seats[1].token));
  R.act(room, 1, { type: 'surrender' }); assert.equal(room.match.winner, 0); assert.equal(room.status, 'over');
  R.act(room, 0, { type: 'rematch' }); R.act(room, 1, { type: 'rematch' }); assert.equal(room.status, 'draft');
});
test('the CPU drafts, picks and plays', () => {
  const R = new RoomManager(), { room } = R.create('Ann', { vsCpu: true }); assert.equal(room.status, 'draft');
  R.act(room, 0, { type: 'pool', pool: ids.slice(0, 6) }); R.act(room, 0, { type: 'team', team: { ids: ids.slice(0, 4), lanes: [1, 3, 5] } });
  for (let i = 0; i < 400 && room.status === 'playing'; i++) if (!R.playCpu(room)) R.act(room, 0, room.match.prompt ? { type: 'sub', lane: null } : { type: 'orders', orders: {} });
  assert.equal(room.status, 'over');
});
