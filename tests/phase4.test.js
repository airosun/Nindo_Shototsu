import { test } from 'node:test';
import { formAll } from './helpers.js';
import assert from 'node:assert/strict';
import { createMatch, applyIntent, placementProblem, randomPlacement, matchView, legalMoves } from '../engine/match.js';
import { createCpu, planHiding } from '../engine/cpu.js';
import { battleMatch } from './helpers.js';

test('placement rules: 3 real + 1 decoy, Intel zone only, 1 tile apart, a real scroll on the front line', () => {
  const m = createMatch();
  const good = [{ r: 5, c: 1 }, { r: 7, c: 1 }, { r: 5, c: 6 }, { r: 7, c: 6, decoy: true }];
  assert.equal(placementProblem(m, 0, good), null);
  assert.match(placementProblem(m, 0, good.slice(0, 3)), /Hide 3 real scrolls and 1 decoy/);
  assert.match(placementProblem(m, 0, [{ r: 5, c: 1 }, { r: 6, c: 2 }, { r: 5, c: 6 }, { r: 7, c: 6, decoy: true }]), /1 tile between/);
  assert.match(placementProblem(m, 0, [{ r: 7, c: 1 }, { r: 7, c: 4 }, { r: 7, c: 7 }, { r: 5, c: 1, decoy: true }]), /front line/);
  assert.match(placementProblem(m, 0, [{ r: 2, c: 1 }, { r: 7, c: 1 }, { r: 5, c: 6 }, { r: 7, c: 6, decoy: true }]), /Intel zone/);
  for (let i = 0; i < 50; i++) for (const seat of [0, 1]) {
    assert.equal(placementProblem(m, seat, randomPlacement(m, seat)), null);
    assert.equal(placementProblem(m, seat, planHiding(m, seat)), null);
  }
});

test('battle starts only after both hide; the enemy never sees hidden scrolls', () => {
  const m = createMatch();
  formAll(m);
  applyIntent(m, 0, { type: 'hideIntel', scrolls: randomPlacement(m, 0) });
  assert.equal(m.phase, 'setup');
  assert.throws(() => applyIntent(m, 0, { type: 'endAction' }), /already hidden|Hide your Intel/);
  assert.equal(matchView(m, 1).intel.enemy.length, 0);
  assert.ok(!JSON.stringify(matchView(m, 1)).includes('"decoy":true'));
  applyIntent(m, 1, { type: 'hideIntel', scrolls: randomPlacement(m, 1) });
  assert.equal(m.phase, 'battle');
});

function rig(m) {
  // Seat 1's scrolls at known spots; a seat-0 unit next to them, everyone else out of the way.
  m.intel[1] = [
    { r: 4, c: 1, decoy: false, revealed: false, collected: false },
    { r: 4, c: 4, decoy: false, revealed: false, collected: false },
    { r: 2, c: 6, decoy: false, revealed: false, collected: false },
    { r: 2, c: 2, decoy: true, revealed: false, collected: false },
  ];
  m.activeSeat = 0;
  const me = m.units.find(u => u.seat === 0 && !u.sensor);
  me.r = 5; me.c = 1;
  return me;
}

test('ending a move next to a hidden scroll reveals it; collecting needs it revealed first', () => {
  const m = battleMatch({ firstSeat: 0 });
  const me = rig(m);
  assert.ok(!legalMoves(m, 0).some(o => o.collect), 'nothing to collect while hidden');
  applyIntent(m, 0, { type: 'move', uid: me.uid, r: 5, c: 1 });
  assert.equal(m.intel[1][0].revealed, true);
  assert.equal(m.intel[1][1].revealed, false);
  assert.equal(matchView(m, 0).intel.enemy.length, 1);
  assert.equal(matchView(m, 0).intel.enemy[0].decoy, undefined);
});

test('collecting real Intel scores; a decoy scores nothing; all 3 real wins instantly', () => {
  const m = battleMatch({ firstSeat: 0 });
  const me = rig(m);
  m.intel[1].forEach(x => { x.revealed = true; });
  const go = (r, c) => { me.acted = false; m.activeSeat = 0; me.r = r; me.c = c; applyIntent(m, 0, { type: 'move', uid: me.uid, r, c, collect: true }); };
  go(2, 2);
  assert.equal(m.score[0].intel, 0, 'decoy');
  assert.equal(m.intel[1][3].collected, true);
  go(4, 1); go(4, 4);
  assert.equal(m.score[0].intel, 2);
  assert.equal(m.phase, 'battle');
  go(2, 6);
  assert.equal(m.phase, 'over');
  assert.equal(m.endReason, 'intel');
  assert.equal(m.winner, 0);
});

test('sensors reveal from 2 tiles away', () => {
  const m = battleMatch({ firstSeat: 0, cells: [['naruto', 'hinata', 'sakura', 'kakashi'], ['gaara', 'temari', 'kankuro', 'shikamaru']] });
  rig(m);
  const sensor = m.units.find(u => u.seat === 0 && u.sensor);
  sensor.r = 6; sensor.c = 4; // 2 below the scroll at (4,4)
  m.units.filter(u => u !== sensor).forEach(u => { if (u.seat === 0) u.r = 9; });
  applyIntent(m, 0, { type: 'move', uid: sensor.uid, r: 6, c: 4 });
  assert.equal(m.intel[1][1].revealed, true);
});

test('CPU v3 collects a revealed scroll it can reach', () => {
  const m = battleMatch({ firstSeat: 1 });
  m.intel[0].forEach(x => { x.revealed = false; });
  const s = m.intel[0][0];
  s.revealed = true;
  const raider = m.units.find(u => u.seat === 1);
  raider.r = s.r - 1; raider.c = s.c;
  if (m.units.some(u => u !== raider && u.r === s.r && u.c === s.c)) return; // tile blocked in this layout
  const pick = createCpu(1).decideMatch(m);
  assert.ok(pick.collect || pick.attack, 'collects (or takes a better attack)');
});
