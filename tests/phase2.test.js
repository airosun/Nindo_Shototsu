import { test } from 'node:test';
import { battleMatch } from './helpers.js';
import assert from 'node:assert/strict';
import { loadMap, reachable, moveCost, attackTiles, key } from '../engine/grid.js';
import { createMatch, applyIntent, legalMoves, matchView } from '../engine/match.js';
import { createCpu } from '../engine/cpu.js';

const unit = (o) => ({ uid: 'x', seat: 0, hp: 10, moveType: 'standard', range: 1, ...o });
const openMap = () => ({ rows: 10, cols: 8, tiles: Array.from({ length: 10 }, () => Array(8).fill('.')) });

test('terrain costs per movement type', () => {
  assert.equal(moveCost('F', 'standard'), 2);
  assert.equal(moveCost('F', 'heavy'), 1);
  assert.equal(moveCost('G', 'swift'), Infinity);
  assert.equal(moveCost('W', 'standard'), Infinity);
  assert.equal(moveCost('C', 'aerial'), 1);
  assert.equal(moveCost('R', 'aerial'), Infinity);
});

test('standard moves 2 on open ground (13 tiles incl. start), swift 3, heavy 1', () => {
  const map = openMap();
  const u = unit({ r: 5, c: 4 });
  assert.equal(reachable(map, [u], u).size, 13);
  assert.equal(reachable(map, [u], { ...u, moveType: 'swift' }).size, 25);
  assert.equal(reachable(map, [u], { ...u, moveType: 'heavy' }).size, 5);
});

test('pass through allies, never through enemies, never stop on anyone', () => {
  const map = openMap();
  const u = unit({ uid: 'a', r: 5, c: 4 });
  const ally = unit({ uid: 'b', r: 4, c: 4 });
  const foe = unit({ uid: 'c', seat: 1, r: 6, c: 4 });
  const tiles = reachable(map, [u, ally, foe], u);
  assert.ok(tiles.has(key(3, 4)), 'through the ally');
  assert.ok(!tiles.has(key(4, 4)) && !tiles.has(key(6, 4)));
  assert.ok(!tiles.has(key(7, 4)), 'not through the enemy');
});

test('attack tiles are exactly range away', () => {
  const map = openMap();
  assert.equal(attackTiles(map, [key(5, 4)], 1).size, 4);
  assert.equal(attackTiles(map, [key(5, 4)], 2).size, 8);
});

test('phases alternate one shinobi at a time; End Action passes the rest', () => {
  const m = battleMatch({ firstSeat: 0 });
  const mine = m.units.find(u => u.seat === 0);
  applyIntent(m, 0, { type: 'move', uid: mine.uid, r: mine.r - 1, c: mine.c });
  assert.equal(m.activeSeat, 1);
  assert.throws(() => applyIntent(m, 0, { type: 'endAction' }), /not your phase/);
  applyIntent(m, 1, { type: 'endAction' });
  assert.equal(m.activeSeat, 0, 'seat 1 is done, so seat 0 keeps acting');
  for (let i = 0; i < 3; i++) applyIntent(m, 0, legalMoves(m, 0).find(o => o.type === 'move'));
  assert.equal(m.turn, 2);
  assert.equal(m.activeSeat, 1, 'turn 2 starts with the other seat');
});

test("illegal moves are refused and the view only offers the active seat's options", () => {
  const m = battleMatch({ firstSeat: 0 });
  const u = m.units.find(x => x.seat === 0);
  assert.throws(() => applyIntent(m, 0, { type: 'move', uid: u.uid, r: 0, c: 0 }), /can't reach/);
  assert.equal(Object.keys(matchView(m, 1).options).length, 0);
  assert.equal(Object.keys(matchView(m, 0).options).length, 4);
});

test('two CPUs finish a 10-turn match without an illegal move', () => {
  for (let g = 0; g < 20; g++) {
    const m = battleMatch();
    const cpus = [createCpu(0), createCpu(1)];
    let steps = 0;
    while (m.phase !== 'over' && steps++ < 500) applyIntent(m, m.activeSeat, cpus[m.activeSeat].decideMatch(m));
    assert.equal(m.phase, 'over');
    assert.ok(m.turn <= 10);
  }
});
