import { test } from 'node:test';
import { formAll } from './helpers.js';
import assert from 'node:assert/strict';
import { simulate } from '../engine/combat.js';
import { createMatch, applyIntent, randomPlacement, ROSTER_LIST, legalMoves } from '../engine/match.js';

const base = o => ({ name: 'X', hp: 40, maxHp: 40, atk: 40, spd: 30, def: 10, res: 10, style: 'tai', nature: 'none', range: 1, moveType: 'standard', r: 0, c: 0, cd: 9, ultimate: { type: 'strike', pct: 0, cd: 9 }, ...o });
const T = (type, extra = {}) => ({ technique: { name: type, type, ...extra } });
function battle(cells, firstSeat = 0) {
  const m = createMatch({ cells, leaderSkills: ['will-of-fire', 'barrier-team'], firstSeat });
  formAll(m);
  for (const s of [0, 1]) applyIntent(m, s, { type: 'hideIntel', scrolls: randomPlacement(m, s) });
  return m;
}

test('every launch shinobi has its own Technique, and movement types follow the roster plan', () => {
  const names = ROSTER_LIST.map(s => s.technique?.name);
  assert.equal(new Set(names).size, 16);
  assert.ok(names.every(Boolean));
  const mt = Object.fromEntries(ROSTER_LIST.map(s => [s.id, s.moveType]));
  assert.deepEqual([mt.kankuro, mt.kisame, mt.sasori, mt.sasuke, mt['rock-lee'], mt.itachi, mt.gaara, mt.deidara],
    ['heavy', 'heavy', 'standard', 'swift', 'swift', 'standard', 'aerial', 'aerial']);
});

test('Crow Clone negates the first hit; Shield of Sand survives from full HP; Salamander Shield cuts melee hits', () => {
  const crow = simulate(base({ atk: 99 }), base({ r: 1, ...T('crowClone') }));
  assert.equal(crow.strikes[0].dmg, 0);
  const sand = simulate(base({ atk: 99 }), base({ r: 1, ...T('sturdy') }));
  assert.equal(sand.defender.hpAfter, 1);
  const hurt = simulate(base({ atk: 99 }), base({ r: 1, hp: 39, ...T('sturdy') }));
  assert.equal(hurt.defender.hpAfter, 0, 'only from full HP');
  const shield = simulate(base(), base({ r: 1, ...T('antiMelee', { amount: 5 }) }));
  assert.equal(shield.strikes[0].dmg, 25);
});

test('Leaf Whirlwind Flurry doubles at +3 Spd; Rotation stops foes doubling; Chakra Feast stops charging', () => {
  assert.equal(simulate(base({ spd: 33, ...T('quickStrikes', { threshold: 3 }) }), base({ r: 1, hp: 99, maxHp: 99 })).attacker.hits, 2);
  assert.equal(simulate(base({ spd: 50 }), base({ r: 1, hp: 99, maxHp: 99, technique: { name: 'R', type: 'sensor', noFoeFollowUp: true } })).attacker.hits, 1);
  const feast = simulate(base({ hp: 99, maxHp: 99, ...T('chakraFeast') }), base({ r: 1, hp: 99, maxHp: 99, cd: 3, ultimate: { type: 'strike', pct: 50, cd: 3 } }));
  assert.equal(feast.defender.cdAfter, 2, 'only its own counter charged it');
});

test('Copy Ninja borrows the foe Jutsu effect', () => {
  const kakashi = base({ ...T('copyJutsu'), jutsu: { mods: [] } });
  const foe = base({ r: 1, hp: 99, maxHp: 99, jutsu: { mods: [{ when: 'initiate', self: { atk: 10 } }] } });
  assert.equal(simulate(kakashi, foe).strikes[0].dmg, 40, 'copied +10 Atk when attacking');
});

test('Shadow Stitching binds, Great Wind Gust pushes, Poison Puppetry ticks next turn, Sakura regenerates', () => {
  const m = battle([['shikamaru', 'temari', 'sasori', 'sakura'], ['naruto', 'sasuke', 'kakashi', 'neji']]);
  const shika = m.units.find(u => u.id === 'shikamaru');
  const foe = m.units.find(u => u.id === 'neji');
  m.units.filter(u => u.seat === 0 && u !== shika).forEach((u, i) => { u.r = 9; u.c = 5 + i; });
  shika.r = 6; shika.c = 3; foe.r = 4; foe.c = 3; foe.hp = 40;
  applyIntent(m, 0, { type: 'move', uid: shika.uid, r: 6, c: 3, attack: foe.uid });
  assert.equal(foe.bound, true);
  assert.equal(legalMoves(m, 1).filter(o => o.uid === foe.uid && o.type === 'move' && !o.attack && !o.collect && !o.support).length, 1, 'bound: can only stay');
  applyIntent(m, 1, { type: 'move', uid: foe.uid, r: 4, c: 3 });
  assert.equal(foe.bound, false, 'wears off after its action');

  const temari = m.units.find(u => u.id === 'temari');
  const naruto = m.units.find(u => u.id === 'naruto');
  temari.r = 6; temari.c = 6; naruto.r = 4; naruto.c = 6; naruto.hp = 44; m.activeSeat = 0;
  applyIntent(m, 0, { type: 'move', uid: temari.uid, r: 6, c: 6, attack: naruto.uid });
  if (naruto.hp > 0) assert.equal(naruto.r, 3, 'blown back one tile');

  const sasori = m.units.find(u => u.id === 'sasori');
  const sasuke = m.units.find(u => u.id === 'kakashi'); // range 1, can't counter at range 2
  sasori.r = 7; sasori.c = 0; sasuke.r = 5; sasuke.c = 0; sasuke.hp = 40; m.activeSeat = 0;
  m.units.filter(u => u.seat === 1 && u !== sasuke).forEach(u => { u.acted = true; });
  sasuke.acted = true;
  applyIntent(m, 0, { type: 'move', uid: sasori.uid, r: 7, c: 0, attack: sasuke.uid });
  const sakura = m.units.find(u => u.id === 'sakura');
  sakura.hp = 20;
  const hpBefore = sasuke.hp;
  while (m.turn === 1 && m.phase === 'battle') applyIntent(m, m.activeSeat, { type: 'endAction' });
  if (hpBefore > 0) assert.equal(sasuke.hp, Math.max(1, hpBefore - 5));
  assert.equal(sakura.hp, 25);
});
