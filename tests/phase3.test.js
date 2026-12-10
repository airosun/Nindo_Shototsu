import { test } from 'node:test';
import { battleMatch } from './helpers.js';
import assert from 'node:assert/strict';
import { natureEdge, hitDamage, simulate } from '../engine/combat.js';
import { createMatch, applyIntent, finish } from '../engine/match.js';
import { createCpu } from '../engine/cpu.js';

const u = o => ({ hp: 40, maxHp: 40, atk: 40, spd: 30, def: 20, res: 20, style: 'nin', nature: 'none', range: 1, moveType: 'standard', r: 0, c: 0, ...o });

test('nature cycle: Fire > Wind > Lightning > Earth > Water > Fire', () => {
  assert.equal(natureEdge('fire', 'wind'), 1);
  assert.equal(natureEdge('water', 'fire'), 1);
  assert.equal(natureEdge('wind', 'fire'), -1);
  assert.equal(natureEdge('fire', 'earth'), 0);
  assert.equal(natureEdge('none', 'fire'), 0);
});

test('damage: Atk × nature − Def or Res, never below 0; Wind is effective on Aerial', () => {
  assert.equal(hitDamage(u({ style: 'tai' }), u({ def: 15, res: 30 })).dmg, 25);
  assert.equal(hitDamage(u({ style: 'nin' }), u({ def: 15, res: 30 })).dmg, 10);
  assert.equal(hitDamage(u({ nature: 'fire' }), u({ nature: 'wind' })).dmg, 28);
  assert.equal(hitDamage(u({ nature: 'wind' }), u({ nature: 'fire' })).dmg, 12);
  assert.equal(hitDamage(u({ atk: 10 }), u()).dmg, 0);
  assert.equal(hitDamage(u({ nature: 'wind' }), u({ moveType: 'aerial' })).dmg, 40);
});

test('strike order: attack, counter only at matching range, double attack at +5 Spd', () => {
  const a = u({ spd: 35 }), d = u({ r: 1 });
  assert.deepEqual(simulate(a, d).strikes.map(s => s.by), ['a', 'd', 'a']);
  const far = simulate(u({ range: 2 }), u({ r: 2 }));
  assert.equal(far.counters, false);
  assert.deepEqual(far.strikes.map(s => s.by), ['a']);
  const slow = simulate(u({ spd: 20 }), u({ r: 1 }));
  assert.deepEqual(slow.strikes.map(s => s.by), ['a', 'd', 'd']);
  const ko = simulate(u({ atk: 80 }), u({ r: 1 }));
  assert.deepEqual(ko.strikes.map(s => s.by), ['a'], 'no counter from a KOd unit');
});

test('attacking through the match scores KOs, Cell Leader worth 2, wipe-out ends the match', () => {
  const m = battleMatch({ firstSeat: 0 });
  const me = m.units.find(x => x.seat === 0 && x.leader);
  const foes = m.units.filter(x => x.seat === 1);
  for (const f of foes) { f.hp = 1; f.r = 6; }
  foes.forEach((f, i) => { f.c = i * 2; });
  me.atk = 99; me.r = 7; me.c = 0; me.range = 1;
  applyIntent(m, 0, { type: 'move', uid: me.uid, r: 7, c: 0, attack: foes[0].uid });
  assert.equal(foes[0].hp, 0);
  assert.equal(m.score[0].ko, 2, 'the first foe is their Cell Leader');
  for (const f of foes.slice(1)) f.hp = 0;
  const last = foes[1]; last.hp = 1; last.r = 7; last.c = 1;
  m.activeSeat = 0; me.acted = false;
  applyIntent(m, 0, { type: 'move', uid: me.uid, r: 7, c: 0, attack: last.uid });
  assert.equal(m.phase, 'over');
  assert.equal(m.endReason, 'wipe');
  assert.equal(m.winner, 0);
});

test('time-out tiebreak uses HP percentage, not raw HP', () => {
  const m = battleMatch();
  const [a, b] = [0, 1].map(s => m.units.filter(x => x.seat === s));
  a.forEach(x => { x.maxHp = 100; x.hp = 60; }); // 60%
  b.forEach(x => { x.maxHp = 40; x.hp = 30; });  // 75%
  finish(m, 'time');
  assert.equal(m.winner, 1);
});

test('CPU v2 takes a free KO when offered and finishes matches legally', () => {
  const m = battleMatch({ firstSeat: 1 });
  const cpu = createCpu(1);
  const prey = m.units.find(x => x.seat === 0);
  const hunter = m.units.find(x => x.seat === 1);
  prey.hp = 1; prey.r = 3; prey.c = 0; hunter.r = 2; hunter.c = 1;
  const choice = cpu.decideMatch(m);
  assert.equal(choice.attack, prey.uid);
  const ends = { wipe: 0, time: 0, intel: 0 };
  for (let g = 0; g < 30; g++) {
    const mm = battleMatch();
    const cpus = [createCpu(0), createCpu(1)];
    let steps = 0;
    while (mm.phase !== 'over' && steps++ < 500) applyIntent(mm, mm.activeSeat, cpus[mm.activeSeat].decideMatch(mm));
    assert.equal(mm.phase, 'over');
    ends[mm.endReason]++;
  }
  console.log('CPU vs CPU endings over 30 games:', ends);
});
