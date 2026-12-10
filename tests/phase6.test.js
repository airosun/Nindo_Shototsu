import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, applyIntent, replayFrames, placementProblem, randomPlacement } from '../engine/match.js';
import { createCpu, pickTeam, planHiding } from '../engine/cpu.js';
import { MAP_IDS, loadMap } from '../engine/grid.js';
import { RoomManager } from '../server/rooms.js';

test('three maps, each mirrored and with room to hide Intel legally', () => {
  assert.deepEqual(MAP_IDS, ['konoha-forest', 'river-valley', 'chunin-arena']);
  for (const id of MAP_IDS) {
    const map = loadMap(id);
    for (let r = 0; r < 10; r++) for (let c = 0; c < 8; c++) assert.equal(map.tiles[r][c], map.tiles[9 - r][7 - c]);
    const m = createMatch({ mapId: id });
    for (let i = 0; i < 20; i++) for (const s of [0, 1]) {
      assert.equal(placementProblem(m, s, randomPlacement(m, s)), null);
      assert.equal(placementProblem(m, s, planHiding(m, s)), null);
    }
    for (const u of m.units) assert.notEqual(map.tiles[u.r][u.c], 'W', 'nobody deploys in water');
  }
});

test('a replay rebuilds the match exactly, frame by frame', () => {
  for (const mapId of MAP_IDS) {
    const teams = [pickTeam(), pickTeam()];
    const m = createMatch({ mapId, cells: teams.map(t => t.cell), leaderSkills: ['interrogation', 'will-of-fire'] });
    const cpus = [createCpu(0), createCpu(1)];
    for (const s of [0, 1]) applyIntent(m, s, cpus[s].decideMatch(m));
    while (m.phase !== 'over') applyIntent(m, m.activeSeat, cpus[m.activeSeat].decideMatch(m));
    const R = replayFrames(m);
    const last = R.frames.at(-1);
    assert.deepEqual(last.score, m.score);
    assert.deepEqual(last.units.map(u => [u.uid, u.r, u.c, u.hp]), m.units.map(u => [u.uid, u.r, u.c, u.hp]));
    assert.equal(R.frames.length, m.history.length - 1, 'a start frame, then one per battle intent');
  }
});

test('room host picks the map; replays only after the match ends', () => {
  const rm = new RoomManager();
  const { room } = rm.create('Host');
  rm.join(room.code, 'Guest');
  assert.throws(() => rm.act(room, 1, { type: 'map', map: 'chunin-arena' }), /host/);
  rm.act(room, 0, { type: 'map', map: 'chunin-arena' });
  const team = { type: 'team', cell: ['naruto', 'sasuke', 'sakura', 'kakashi'], leaderSkill: 'will-of-fire' };
  rm.act(room, 0, team); rm.act(room, 1, { ...team, leaderSkill: 'barrier-team' });
  rm.act(room, 0, { type: 'ready' }); rm.act(room, 1, { type: 'ready' });
  assert.equal(room.match.map.id, 'chunin-arena');
  assert.throws(() => rm.replay(room), /once the match ends/);
});

test('surrender ends the match for the other side; rematch reopens the lobby with teams kept', () => {
  const rm = new RoomManager();
  const { room } = rm.create('Host', { vsCpu: true });
  rm.runCpu(room);
  rm.act(room, 0, { type: 'team', cell: ['naruto', 'sasuke', 'sakura', 'kakashi'], leaderSkill: 'will-of-fire' });
  rm.act(room, 0, { type: 'ready' });
  rm.act(room, 0, { type: 'surrender' });
  assert.equal(room.status, 'over');
  assert.equal(room.match.winner, 1);
  assert.equal(room.match.endReason, 'surrender');
  rm.act(room, 0, { type: 'rematch' });
  assert.equal(room.status, 'waiting');
  assert.equal(room.seats[0].team.cell.length, 4);
  rm.runCpu(room);
  rm.act(room, 0, { type: 'ready' });
  assert.equal(room.status, 'playing');
  assert.equal(room.match.maxTurns, 10);
});
