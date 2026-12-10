import { test } from 'node:test';
import { formAll } from './helpers.js';
import assert from 'node:assert/strict';
import { simulate, hitDamage } from '../engine/combat.js';
import { createMatch, applyIntent, randomPlacement, teamProblem, ROSTER_LIST, legalMoves, matchView } from '../engine/match.js';
import { createCpu, pickTeam } from '../engine/cpu.js';

function battle(cells, leaderSkills = ['will-of-fire', 'barrier-team'], firstSeat = 0) {
  const m = createMatch({ cells, leaderSkills, firstSeat });
  formAll(m);
  for (const s of [0, 1]) applyIntent(m, s, { type: 'hideIntel', scrolls: randomPlacement(m, s) });
  return m;
}
const U = (m, id) => m.units.find(u => u.id === id);

test('launch roster: 16 shinobi, every kit has a jutsu and an Ultimate, every sprite named', () => {
  assert.equal(ROSTER_LIST.length, 16);
  for (const s of ROSTER_LIST) assert.ok(s.jutsu?.name && s.ultimate?.cd && s.sprite, s.id);
  assert.equal(teamProblem({ cell: ['naruto', 'naruto', 'sakura', 'kakashi'], leaderSkill: 'will-of-fire' }), 'Each shinobi can only be picked once.');
  for (let i = 0; i < 20; i++) assert.equal(teamProblem(pickTeam()), null);
});

test('kit mods: initiate-only bonuses, foe debuffs, Gentle Fist hits the lower defence', () => {
  const m = battle([['naruto', 'sasuke', 'hinata', 'kakashi'], ['gaara', 'temari', 'kisame', 'shikamaru']]);
  const naruto = U(m, 'naruto'), kisame = U(m, 'kisame');
  const plain = { ...naruto, jutsu: { mods: [] }, stance: null };
  assert.ok(hitDamage(naruto, kisame).dmg > hitDamage(plain, kisame).dmg, 'Rasengan + Sage Mode add damage when attacking');
  const hinata = U(m, 'hinata');
  const lower = Math.min(kisame.def, kisame.res);
  assert.equal(hitDamage(hinata, kisame).dmg, hinata.atk - lower);
});

test('Ultimates charge per hit and fire at 0; guard Ultimates cut a hit', () => {
  const a = { name: 'A', hp: 99, maxHp: 99, atk: 40, spd: 30, def: 10, res: 10, style: 'nin', nature: 'none', range: 1, r: 0, c: 0, cd: 0,
    ultimate: { name: 'Boom', type: 'strike', pct: 50, cd: 3 } };
  const d = { ...a, name: 'D', r: 1, cd: 0, ultimate: { name: 'Wall', type: 'guard', pct: 50, cd: 2 } };
  const res = simulate(a, d);
  assert.equal(res.strikes[0].ult, 'Boom');
  assert.equal(res.strikes[0].guarded, 'Wall');
  assert.equal(res.strikes[0].dmg, Math.floor((30 + 20) / 2));
  assert.equal(res.attacker.cdAfter, 2, 'reset to 3, then -1 for the counter it took');
});

test('Never Give Up survives one lethal hit per match', () => {
  const m = battle([['sasuke', 'naruto', 'sakura', 'kakashi'], ['itachi', 'temari', 'kisame', 'shikamaru']]);
  const itachi = U(m, 'naruto'), sasuke = U(m, 'kisame');
  itachi.hp = 5;
  const r1 = simulate(sasuke, { ...itachi, r: sasuke.r - 1, c: sasuke.c }, sasuke, m.units);
  assert.equal(r1.strikes[0].substituted, true, 'first lethal hit leaves 1 HP');
  assert.equal(r1.defender.subUsed, true);
  assert.equal(r1.defender.rage, true);
  // Only once: a second lethal hit in the same combat (Sasuke's double attack) still lands.
  if (r1.strikes.length > 1 && r1.strikes.at(-1).by === 'a') assert.equal(r1.defender.hpAfter, 0);
});

test('support: Mystic Palm heals an adjacent ally; rally buffs last the turn', () => {
  const m = battle([['naruto', 'sakura', 'shikamaru', 'kakashi'], ['gaara', 'temari', 'kisame', 'deidara']]);
  const sakura = U(m, 'sakura'), naruto = U(m, 'naruto');
  naruto.hp = 20;
  naruto.r = 8; naruto.c = 1; sakura.r = 8; sakura.c = 2;
  m.activeSeat = 0;
  assert.ok(legalMoves(m, 0).some(o => o.support === naruto.uid));
  applyIntent(m, 0, { type: 'move', uid: sakura.uid, r: 8, c: 2, support: naruto.uid });
  assert.equal(naruto.hp, 30);
  assert.throws(() => applyIntent(m, 0, { type: 'move', uid: U(m, 'shikamaru').uid, r: 0, c: 0, support: naruto.uid }), /not your phase|can't/);
});

test('Leader Skills: Will of Fire buffs at turn 2, matching skills cancel, Feint gives a second action', () => {
  const m = battle([['naruto', 'sakura', 'shikamaru', 'kakashi'], ['gaara', 'temari', 'kisame', 'deidara']], ['will-of-fire', 'barrier-team']);
  while (m.turn === 1) applyIntent(m, m.activeSeat, { type: 'endAction' });
  assert.equal(U(m, 'naruto').buffs.atk, 3);
  const same = createMatch({ leaderSkills: ['will-of-fire', 'will-of-fire'] });
  assert.deepEqual(same.leaderSkill, [null, null]);
  const f = battle([['naruto', 'sakura', 'shikamaru', 'kakashi'], ['gaara', 'temari', 'kisame', 'deidara']], ['shadow-clone-feint', 'barrier-team'], 0);
  const leader = U(f, 'naruto');
  applyIntent(f, 0, { type: 'move', uid: leader.uid, r: leader.r - 1, c: leader.c });
  applyIntent(f, 1, { type: 'endAction' });
  assert.ok(matchView(f, 0).canFeint);
  applyIntent(f, 0, { type: 'feint' });
  assert.equal(leader.acted, false);
  assert.throws(() => applyIntent(f, 0, { type: 'feint' }), /can't be used/);
});

test('CPU teams play full matches with kits and Leader Skills without an illegal move', () => {
  const ends = { wipe: 0, time: 0, intel: 0 };
  for (let g = 0; g < 40; g++) {
    const teams = [pickTeam(), pickTeam()];
    const m = createMatch({ cells: teams.map(t => t.cell), leaderSkills: teams.map(t => t.leaderSkill) });
    const cpus = [createCpu(0), createCpu(1)];
    for (let k = 0; k < 2; k++) for (const s of [0, 1]) { const pre = cpus[s].decideMatch(m); if (pre) applyIntent(m, s, pre); }
    let steps = 0;
    while (m.phase !== 'over' && steps++ < 800) applyIntent(m, m.activeSeat, cpus[m.activeSeat].decideMatch(m));
    assert.equal(m.phase, 'over');
    ends[m.endReason]++;
  }
  console.log('Phase 5 CPU endings over 40 games:', ends);
});
