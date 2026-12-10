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
    for (let k = 0; k < 2; k++) for (const s of [0, 1]) { const pre = cpus[s].decideMatch(m); if (pre) applyIntent(m, s, pre); }
    while (m.phase !== 'over') applyIntent(m, m.activeSeat, cpus[m.activeSeat].decideMatch(m));
    const R = replayFrames(m);
    const last = R.frames.at(-1);
    assert.deepEqual(last.score, m.score);
    assert.deepEqual(last.units.map(u => [u.uid, u.r, u.c, u.hp]), m.units.map(u => [u.uid, u.r, u.c, u.hp]));
    assert.equal(R.frames.length, m.history.length - 3, 'a start frame, then one per battle intent');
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

test('formation comes first: back 2 rows only, enemy cell hidden until the battle, then Intel', async () => {
  const { formationProblem, matchView: view } = await import('../engine/match.js');
  const { planFormation } = await import('../engine/cpu.js');
  const m = createMatch({ cells: [['naruto', 'gaara', 'kisame', 'sasori'], ['sakura', 'temari', 'kankuro', 'deidara']] });
  assert.equal(m.phase, 'formation');
  assert.throws(() => applyIntent(m, 0, { type: 'hideIntel', scrolls: randomPlacement(m, 0) }), /formation first/);
  const mine = m.units.filter(u => u.seat === 0);
  const bad = Object.fromEntries(mine.map((u, i) => [u.uid, [5, i]]));
  assert.match(formationProblem(m, 0, bad), /back 2 rows/);
  for (let i = 0; i < 20; i++) for (const s of [0, 1]) assert.equal(formationProblem(m, s, planFormation(m, s)), null);
  assert.equal(view(m, 0).units.filter(u => u.seat === 1).length, 0, "the enemy cell is hidden");
  applyIntent(m, 0, { type: 'formation', positions: planFormation(m, 0) });
  applyIntent(m, 1, { type: 'formation', positions: planFormation(m, 1) });
  assert.equal(m.phase, 'setup');
  assert.equal(view(m, 0).units.filter(u => u.seat === 1).length, 0, 'still hidden while hiding Intel');
  for (const s of [0, 1]) applyIntent(m, s, { type: 'hideIntel', scrolls: randomPlacement(m, s) });
  assert.equal(view(m, 0).units.length, 8);
});

test('each action records a move and its strikes for the animation', () => {
  const m = createMatch({ firstSeat: 0 });
  const cpus = [createCpu(0), createCpu(1)];
  for (let k = 0; k < 2; k++) for (const s of [0, 1]) { const pre = cpus[s].decideMatch(m); if (pre) applyIntent(m, s, pre); }
  let combats = 0;
  while (m.phase !== 'over') {
    applyIntent(m, m.activeSeat, cpus[m.activeSeat].decideMatch(m));
    const a = m.lastAction;
    if (a?.combat) { combats++; assert.ok(a.combat.strikes.length >= 1); assert.equal(typeof a.combat.hpBefore.d, 'number'); }
  }
  assert.ok(combats > 0);
});
