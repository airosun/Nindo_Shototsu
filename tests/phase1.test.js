import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadMap, zoneFor, isFrontLine, MAP_IDS } from '../engine/grid.js';
import { createMatch, matchView } from '../engine/match.js';
import { RoomManager, viewFor } from '../server/rooms.js';

test('every map is 8x10 and the same from both sides', () => {
  for (const id of MAP_IDS) {
    const m = loadMap(id);
    assert.equal(m.tiles.length, 10);
    for (let r = 0; r < 10; r++) for (let c = 0; c < 8; c++) assert.equal(m.tiles[r][c], m.tiles[9 - r][7 - c]);
  }
});

test('zones: back 2 rows deploy, next 3 Intel, row 5 from the back is the front line', () => {
  assert.equal(zoneFor(9, 0), 'deploy');
  assert.equal(zoneFor(5, 0), 'intel');
  assert.equal(zoneFor(4, 0), null);
  assert.equal(zoneFor(0, 1), 'deploy');
  assert.ok(isFrontLine(5, 0) && isFrontLine(4, 1));
});

test("a seat never sees the enemy's hidden Intel, and a revealed decoy looks real", () => {
  const m = createMatch();
  m.intel[1] = [
    { r: 2, c: 1, decoy: false, revealed: false, collected: false },
    { r: 3, c: 4, decoy: true, revealed: true, collected: false },
  ];
  const v = matchView(m, 0);
  assert.equal(v.intel.enemy.length, 1);
  assert.equal(v.intel.enemy[0].decoy, undefined);
  assert.equal(matchView(m, 1).intel.own.length, 2);
});

test('rooms: create, join, both ready starts a 10-turn match; tokens stay on the server', () => {
  const rm = new RoomManager();
  const { room, token } = rm.create('Naruto');
  rm.join(room.code, 'Sasuke');
  assert.throws(() => rm.join(room.code, 'Sakura'), /full/);
  assert.throws(() => rm.act(room, 0, { type: 'ready' }), /Pick your cell/);
  const team = { type: 'team', cell: ['naruto', 'sasuke', 'sakura', 'kakashi'], leaderSkill: 'will-of-fire' };
  rm.act(room, 0, team);
  rm.act(room, 1, { ...team, cell: ['gaara', 'temari', 'kankuro', 'shikamaru'], leaderSkill: 'barrier-team' });
  assert.equal(viewFor(room, 1).seats[0].team, true, "the opponent's picks stay secret");
  rm.act(room, 0, { type: 'ready' });
  assert.equal(room.status, 'waiting');
  rm.act(room, 1, { type: 'ready' });
  assert.equal(room.status, 'playing');
  assert.equal(room.match.maxTurns, 10);
  assert.equal(rm.resume(room.code, token).seat, 0);
  assert.ok(!JSON.stringify(viewFor(room, 1)).includes(token));
});

test('vs CPU: the CPU readies up on its own', () => {
  const rm = new RoomManager();
  const { room } = rm.create('Naruto', { vsCpu: true });
  rm.runCpu(room);
  assert.ok(room.seats[1].isCpu && room.seats[1].ready && room.seats[1].team.cell.length === 4);
  rm.act(room, 0, { type: 'team', cell: ['naruto', 'sasuke', 'sakura', 'kakashi'], leaderSkill: 'will-of-fire' });
  rm.act(room, 0, { type: 'ready' });
  assert.equal(room.status, 'playing');
});
