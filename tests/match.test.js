import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../public/engine/match.js';
import { RULES, SHINOBI, ERAS, NATURES, COMBOS, comboFor, BY_ID } from '../public/engine/data.js';
import { decideTurn, decideSub, cpuPool, cpuTeam, simCopy } from '../public/engine/cpu.js';

const id = n => `${n}-early`;
/** start(['naruto','sasuke','sakura','lee'], [0,1,2], ...) ; seat 0 goes first */
function start(a, la, b, lb) {
  const m = E.createMatch({ teams: [{ ids: a.map(id), lanes: la }, { ids: b.map(id), lanes: lb }], first: 0, rng: () => 0 });
  const u = (seat, n) => m.units.find(x => x.seat === seat && x.id === id(n) && !x.clone);
  return { m, u };
}
const A4 = ['naruto', 'sasuke', 'sakura', 'lee'], B4 = ['kakashi', 'gaara', 'itachi', 'lee'];
const go = (m, act = {}, more = {}) => E.lockIn(m, m.active, { ...more, act });
const pass = m => { go(m); while (m.prompt) E.answerSub(m, m.prompt.seat, null); };
const take = m => { while (m.prompt) E.answerSub(m, m.prompt.seat, null); };

test('every entry has a full kit, and stat budgets match its speed', () => {
  for (const s of SHINOBI) {
    assert.ok(ERAS[s.era] && NATURES[s.nature] && s.char);
    for (const k of ['tool', 'j1', 'j2', 'secret', 'passive']) assert.ok(s[k].name && s[k].desc, `${s.id} ${k}`);
    assert.equal(s.hp / 10 + Math.max(s.tai, s.nin) + s.def + s.res, s.speed >= 100 ? 370 : 400, s.id);
  }
});
test('every pair has a combo jutsu', () => {
  for (const a of SHINOBI) for (const b of SHINOBI) if (a !== b) assert.ok(comboFor(a.id, b.id).name, `${a.id} ${b.id}`);
  assert.equal(comboFor(id('sasuke'), id('naruto')).name, 'Scorching Rasenshuriken');
  assert.equal(comboFor(id('lee'), id('sakura')).nature, 'water');
  assert.equal(Object.keys(COMBOS).filter(k => k.includes('+')).length, 10);
});
test('no solo action knocks out a full-health shinobi, and everyone survives 3 basics', () => {
  const { m } = start(A4, [0, 1, 2], B4, [0, 1, 2]);
  for (const a of SHINOBI) for (const b of SHINOBI) {
    const u = { uid: 'x', id: a.id, st: {}, seat: 0, lane: 5 }, t = { id: b.id, st: {}, seat: 1, lane: 5, def: b.def, res: b.res, subTurn: -9, shieldTurn: 1 };
    for (const k of ['tool', 'j1', 'j2', 'secret']) { const x = E.actionOf(m, u, k); assert.ok(E.damage(m, u, t, x, x.power) < b.hp, `${a.name} ${x.name} on ${b.name}`); }
    const bs = E.actionOf(m, u, 'basic'); assert.ok(E.damage(m, u, t, bs, bs.power) * 3 < b.hp);
  }
});
test('a cell holds one version of a character', () => {
  BY_ID['naruto-test'] = { ...BY_ID['naruto-early'], id: 'naruto-test', era: 'late' };
  assert.match(E.teamProblem({ ids: ['naruto-early', 'naruto-test', 'lee-early', 'gaara-early'], lanes: [0, 1, 2] }), /one version/);
  delete BY_ID['naruto-test'];
});
test('actions go off fastest first, joint attacks at the slower partner', () => {
  const { m, u } = start(['gaara', 'lee', 'naruto', 'sakura'], [1, 3, 5], B4, [0, 2, 6]);
  assert.deepEqual(E.actionOrder(m, E.planField(m, 0, {})), [u(0, 'lee').uid, u(0, 'naruto').uid, u(0, 'gaara').uid]);
  const f = E.planField(m, 0, { place: { [u(0, 'gaara').uid]: 2 }, join: { [u(0, 'lee').uid]: u(0, 'gaara').uid } });
  assert.deepEqual(E.actionOrder(m, f), [u(0, 'naruto').uid, u(0, 'gaara').uid]);
});
test('movement ranges, shared lanes and slowed or sandy lanes', () => {
  const { m, u } = start(A4, [0, 3, 6], B4, [0, 1, 2]);
  const n = u(0, 'naruto'), s = u(0, 'sasuke');
  assert.match(E.planField(m, 0, { place: { [n.uid]: 2 } }).error, /that far/);
  assert.ok(!E.planField(m, 0, { place: { [s.uid]: 5 } }).error);
  assert.match(E.planField(m, 0, { place: { [n.uid]: 1, [s.uid]: 1 } }).error, /share/);
  m.sides[0][0].ground = { k: 'sand', left: 3 }; assert.equal(E.moveOf(m, n), 0);
  s.st.slowed = 1; assert.equal(E.moveOf(m, s), 1); s.st.rooted = 1; assert.equal(E.moveOf(m, s), 0);
});
test('substituting costs a stock and no chakra, cuts damage, dodges effects and slower follow-ups', () => {
  const { m, u } = start(A4, [0, 1, 2], B4, [1, 4, 6]);
  const s = u(0, 'sasuke'), n = u(0, 'naruto'), k = u(1, 'kakashi'), hp = k.hp, ch = k.chakra;
  go(m, { [s.uid]: { kind: 'tool', target: 1 }, [n.uid]: { kind: 'basic' } }, { place: { [s.uid]: 1, [n.uid]: 0 } });
  assert.equal(m.prompt.uid, k.uid); assert.deepEqual(m.prompt.lanes, [0, 2, 3]);
  const cut = m.prompt.reduced; E.answerSub(m, 1, 3);
  assert.equal(k.stocks, 2); assert.equal(k.lane, 3); assert.equal(hp - k.hp, cut); assert.ok(!k.st.slowed);
  assert.equal(k.chakra, ch + 15); // only the gain as their turn began
  assert.equal(m.active, 1);
});
test('substitution is refused without a lane or stock, when Held, and against genjutsu', () => {
  const { m, u } = start(['itachi', 'sasuke', 'sakura', 'lee'], [0, 1, 2], ['naruto', 'gaara', 'sakura', 'lee'], [3, 2, 4]);
  const n = u(1, 'naruto'), a = E.actionOf(m, u(0, 'sasuke'), 'j2');
  assert.equal(E.canSub(m, n, a), false); u(1, 'gaara').lane = 6; assert.equal(E.canSub(m, n, a), true);
  n.st.held = 1; assert.equal(E.canSub(m, n, a), false); delete n.st.held;
  assert.equal(E.canSub(m, n, E.actionOf(m, u(0, 'itachi'), 'j1')), false);
  assert.equal(E.canSub(m, n, E.actionOf(m, u(0, 'sasuke'), 'secret')), false);
  n.chakra = 0; assert.equal(E.canSub(m, n, a), true); n.stocks = 0; assert.equal(E.canSub(m, n, a), false);
});
test('everyone starts with 3 stocks unless a passive gives more, and secrets cost 2', () => {
  const { m, u } = start(A4, [0, 1, 2], B4, [0, 2, 4]), a = E.actionOf(m, u(0, 'naruto'), 'secret'), g = u(1, 'gaara');
  assert.ok(m.units.every(x => x.stocks === 3)); assert.equal(E.stockCost(m, g, a), 2); assert.equal(E.canSub(m, g, a), true); g.stocks = 1; assert.equal(E.canSub(m, g, a), false);
  const p = BY_ID['itachi-early'].passive; p.stocks = 5; try { assert.equal(start(A4, [0, 1, 2], B4, [0, 2, 4]).u(1, 'itachi').stocks, 5); } finally { delete p.stocks; }
});
test('the turn announces who acts and in what order, one action at a time', () => {
  const { m, u } = start(['gaara', 'lee', 'naruto', 'sakura'], [1, 3, 5], B4, [1, 3, 5]);
  go(m, { [u(0, 'gaara').uid]: { kind: 'basic' }, [u(0, 'lee').uid]: { kind: 'basic' }, [u(0, 'naruto').uid]: { kind: 'basic' } }); take(m);
  const ids = ['lee', 'naruto', 'gaara'].map(n => u(0, n).uid), e = m.events.find(x => x.t === 'order'); assert.deepEqual(e.list.map(x => x.uid), ids); assert.deepEqual(e.list.map(x => x.speed), [120, 95, 70]);
  let cur = null; const seq = []; for (const x of m.events.filter(y => y.n > e.n && y.turn === 1)) { if (x.t === 'act') seq.push(cur = x.uid); if (x.t === 'damage') assert.equal(x.by, cur); } assert.deepEqual(seq, ids);
  assert.ok(!JSON.stringify(E.matchView(m, 1).events.find(x => x.t === 'order').list).includes('basic')); // the plan itself stays hidden
});
test('Shadow Clone acts on its own at half damage, vanishes when hit, and is limited', () => {
  const { m, u } = start(A4, [0, 3, 6], B4, [0, 1, 2]);
  const n = u(0, 'naruto');
  go(m, { [n.uid]: { kind: 'j1', target: 1 } });
  const c = m.units.find(x => x.clone); assert.equal(c.lane, 1); assert.equal(n.chakra, 40 + 15 - 25);
  pass(m);
  const f = E.planField(m, 0, {});
  for (const k of ['j1', 'j2', 'secret']) assert.ok(E.actProblem(m, f, c, k), k);
  assert.equal(E.actProblem(m, f, c, 'basic'), null);
  assert.deepEqual(E.actionOrder(m, f).slice(1, 3), [n.uid, c.uid]);
  const g = u(1, 'gaara'); g.shieldTurn = m.turn;
  const full = E.damage(m, n, g, E.actionOf(m, n, 'basic'), 100), hp = g.hp;
  assert.match(E.planField(m, 0, { place: { [c.uid]: 3 } }).error, /that far/);
  go(m, { [c.uid]: { kind: 'basic' } }); take(m);
  assert.ok(Math.abs((hp - g.hp) - full / 2) <= 1);
  assert.equal(E.canSub(m, c, E.actionOf(m, g, 'j2')), false);
  go(m, { [g.uid]: { kind: 'basic' } }); assert.equal(c.ko, true); assert.equal(m.prompt, null);
});
test('a clone molds half as much chakra, for Naruto', () => {
  const { m, u } = start(A4, [0, 3, 6], B4, [0, 1, 2]), n = u(0, 'naruto');
  go(m, { [n.uid]: { kind: 'j1', target: 1 } }); pass(m); const c = m.units.find(x => x.clone), was = n.chakra;
  go(m, { [c.uid]: { kind: 'mold' } }); assert.equal(n.chakra, was + 13); assert.equal(c.chakra, 0);
});
test('a clone can join or lead joint attacks, and Naruto pays its share', () => {
  const { m, u } = start(A4, [0, 2, 6], B4, [2, 4, 6]), n = u(0, 'naruto'), s = u(0, 'sasuke');
  go(m, { [n.uid]: { kind: 'j1', target: 1 } }); pass(m); const c = m.units.find(x => x.clone);
  let f = E.planField(m, 0, { join: { [c.uid]: s.uid } }); assert.ok(!f.error);
  const a = E.actionOf(m, s, 'combo', c); assert.equal(a.name, 'Thunder Gale'); assert.equal(a.power, 300); // no Rasenshuriken with a clone, 75% power
  n.chakra = 60; f = E.planField(m, 0, { join: { [c.uid]: s.uid }, act: { [n.uid]: { kind: 'j2' } } }); assert.match(E.actProblem(m, f, s, 'combo'), /Naruto needs 25/);
  f = E.planField(m, 0, { join: { [c.uid]: n.uid } }); assert.equal(E.actProblem(m, f, n, 'combo'), null); n.chakra = 49; f = E.planField(m, 0, { join: { [c.uid]: n.uid } }); assert.match(E.actProblem(m, f, n, 'combo'), /Needs 50/);
  n.chakra = 60; const sc = s.chakra, before = n.chakra; go(m, { [c.uid]: { kind: 'combo', target: 2 } }, { join: { [s.uid]: c.uid } }); take(m);
  assert.equal(n.chakra, before - 25); assert.equal(s.chakra, sc - 25); assert.equal(c.lane, 1);
  const { m: m2, u: v } = start(A4, [0, 2, 6], B4, [2, 4, 6]); go(m2, { [v(0, 'naruto').uid]: { kind: 'j1', target: 1 } }); assert.match(E.planField(m2, 0, { join: { [m2.units.find(x => x.clone).uid]: v(0, 'naruto').uid } }).error || '', /together/);
});
test('Fuma and Wire Shuriken can be thrown one lane to the side', () => {
  const { m, u } = start(A4, [0, 3, 6], B4, [1, 4, 6]), n = u(0, 'naruto'), s = u(0, 'sasuke'), pos = E.planField(m, 0, {}).pos;
  assert.deepEqual(E.targetsOf(m, n, E.actionOf(m, n, 'tool'), 0, pos), [0, 1]); assert.deepEqual(E.targetsOf(m, s, E.actionOf(m, s, 'tool'), 3, pos), [2, 3, 4]);
});
test('reserves always come in with half chakra', () => {
  const { m, u } = start(A4, [0, 1, 2], B4, [0, 1, 2]), lee = u(0, 'lee'), n = u(0, 'naruto');
  for (let i = 0; i < 8; i++) pass(m);
  assert.equal(lee.chakra, 50); assert.equal(n.chakra, 100);
  go(m, { [lee.uid]: { kind: 'basic' } }, { swap: n.uid }); assert.equal(n.chakra, 50);
  const k = u(1, 'kakashi'); k.ko = true; k.lane = null; go(m); take(m); assert.equal(u(1, 'lee').chakra, 50);
});
test('a clone goes when Naruto swaps out or falls', () => {
  const { m, u } = start(A4, [0, 3, 6], B4, [3, 4, 5]);
  const n = u(0, 'naruto'); go(m, { [n.uid]: { kind: 'j1', target: 1 } }); pass(m);
  go(m, {}, { swap: n.uid }); assert.equal(m.units.find(x => x.clone).ko, true); assert.equal(u(0, 'lee').lane, 0); assert.equal(n.lane, null);
  pass(m); assert.match(E.planField(m, 0, { swap: u(0, 'lee').uid }).error, /wait/);
});
test('Gaara scatters Sand with a little damage, then reaches any Sand lane', () => {
  const { m, u } = start(['gaara', 'lee', 'sakura', 'naruto'], [2, 0, 6], ['sasuke', 'kakashi', 'itachi', 'lee'], [4, 6, 0]);
  const g = u(0, 'gaara'), s = u(1, 'sasuke'); go(m, { [g.uid]: { kind: 'tool', target: 4 } }); take(m);
  assert.ok(s.hp < s.max); assert.equal(m.sides[1][4].ground.k, 'sand'); assert.equal(E.moveOf(m, s), 1);
  pass(m); g.chakra = 100;
  const burial = E.actionOf(m, g, 'j2'); assert.deepEqual(E.targetsOf(m, g, burial, 2, { [g.uid]: 2 }), [2, 4]);
  assert.equal(E.stockCost(m, s, burial), 2);
});
test('Paper Bombs are hidden from the enemy and spring on arrival, even by substitution', () => {
  const { m, u } = start(['shikamaru', 'sasuke', 'sakura', 'lee'], [0, 1, 2], B4, [1, 4, 6]);
  assert.ok(m.sides[1].some(c => c.trap)); m.sides[1].forEach(c => { c.trap = null; });
  const sh = u(0, 'shikamaru'), k = u(1, 'kakashi');
  go(m, { [sh.uid]: { kind: 'tool', target: 2 } });
  const seen = E.matchView(m, 1); assert.ok(seen.sides[1].every(c => !c.trap)); assert.ok(!JSON.stringify(seen).includes('trapLane') && seen.events.every(e => e.snap.sides[1].every(c => !c.trap)) && !JSON.stringify(seen).includes('"secret":{'));
  assert.ok(E.matchView(m, 0).sides[1][2].trap);
  pass(m); go(m, { [u(0, 'sasuke').uid]: { kind: 'basic' } }); const red = m.prompt.reduced; E.answerSub(m, 1, 2);
  assert.ok(k.max - k.hp > red + 50); assert.equal(m.sides[1][2].trap, null);
});
test('Clear Ground removes traps and ground nearby but not Amaterasu', () => {
  const { m, u } = start(A4, [0, 3, 6], B4, [0, 1, 2]);
  Object.assign(m.sides[0][0], { trap: { by: 'b0', seat: 1, power: 100 } }); m.sides[0][1].ground = { k: 'burning', left: 3, lock: true }; m.sides[0][0].ground = { k: 'sand', left: 3 };
  go(m, { [u(0, 'naruto').uid]: { kind: 'clear' } });
  assert.equal(m.sides[0][0].trap, null); assert.equal(m.sides[0][0].ground, null); assert.equal(m.sides[0][1].ground.k, 'burning');
});
test('a Sharingan breaks Sharingan genjutsu, but only for its owner', () => {
  assert.deepEqual(SHINOBI.filter(s => s.sharingan).map(s => s.char), ['sasuke', 'kakashi', 'itachi']);
  const { m, u } = start(['itachi', 'naruto', 'sakura', 'lee'], [0, 3, 6], ['kakashi', 'sasuke', 'gaara', 'lee'], [0, 1, 6]), k = u(1, 'kakashi'), s = u(1, 'sasuke'), it = u(0, 'itachi');
  go(m, { [it.uid]: { kind: 'j1', target: 0 } }); assert.equal(k.st.trapped, 3); const c = k.chakra;
  assert.match(E.planField(m, 1, { break: [{ of: k.uid, by: s.uid }] }).error, /own Sharingan/);
  k.chakra = 19; assert.match(E.planField(m, 1, { break: [{ of: k.uid, by: k.uid }] }).error, /needs 20/); k.chakra = c;
  go(m, { [k.uid]: { kind: 'basic' } }, { break: [{ of: k.uid, by: k.uid }] }); take(m); assert.ok(!k.st.trapped); assert.ok(it.hp < it.max);
  const { m: m2, u: v } = start(['itachi', 'naruto', 'sakura', 'lee'], [0, 3, 6], ['kakashi', 'gaara', 'sasuke', 'lee'], [1, 0, 6]);
  go(m2, { [v(0, 'itachi').uid]: { kind: 'j1', target: 0 } }); assert.equal(v(1, 'gaara').st.trapped, 2); // an ally's Sharingan does not help
  assert.ok(E.planField(m2, 1, { break: [{ of: v(1, 'gaara').uid, by: v(1, 'kakashi').uid }] }).error);
});
test("Brothers' Crossfire traps the front target for good", () => {
  const { m, u } = start(['itachi', 'sasuke', 'sakura', 'lee'], [0, 1, 6], ['naruto', 'gaara', 'shikamaru', 'lee'], [0, 1, 6]);
  go(m, { [u(0, 'itachi').uid]: { kind: 'combo' } }, { join: { [u(0, 'sasuke').uid]: u(0, 'itachi').uid } }); take(m);
  assert.equal(u(1, 'naruto').st.trapped, 2); assert.ok(!u(1, 'gaara').st.trapped);
});
test('ordinary genjutsu can be broken; Tsukuyomi cannot be', () => {
  const { m, u } = start(A4, [0, 1, 2], B4, [0, 1, 2]);
  const n = u(0, 'naruto'), s = u(0, 'sasuke'); n.st.trapped = 1;
  assert.match(E.checkOrders(m, 0, { act: { [n.uid]: { kind: 'basic' } } }).error, /genjutsu/);
  const ok = E.checkOrders(m, 0, { break: [{ of: n.uid, by: s.uid }], act: { [n.uid]: { kind: 'basic' } } }); assert.ok(!ok.error); assert.equal(ok.chakra[s.uid], 35);
  assert.ok(E.checkOrders(m, 0, { break: [{ of: n.uid, by: u(0, 'sakura').uid }] }).error);
  n.st.trapped = 2; n.src.trapped = 'Tsukuyomi'; assert.match(E.checkOrders(m, 0, { break: [{ of: n.uid, by: n.uid }] }).error, /Only a Sharingan can break Tsukuyomi/);
});
test('Shadow Possession holds until Shikamaru comes up again, so slower and faster allies both follow up', () => {
  const { m, u } = start(['shikamaru', 'gaara', 'sasuke', 'lee'], [0, 1, 2], ['naruto', 'kakashi', 'itachi', 'lee'], [1, 4, 5]);
  const n = u(1, 'naruto'), sh = u(0, 'shikamaru'), g = u(0, 'gaara'), s = u(0, 'sasuke');
  go(m, { [sh.uid]: { kind: 'j1', target: 1 }, [g.uid]: { kind: 'basic' } });
  assert.equal(m.prompt.name, 'Shadow Possession'); E.answerSub(m, 1, null);
  assert.equal(m.active, 1); assert.equal(n.st.held, 1); assert.ok(n.hp < n.max); assert.equal(E.moveOf(m, n), 0);
  assert.match(E.planField(m, 1, { swap: n.uid }).error, /swap/);
  pass(m); assert.equal(n.st.held, 1);
  go(m, { [s.uid]: { kind: 'j2', target: 1 }, [g.uid]: { kind: 'basic' } }); // Sasuke is faster: no prompt. Gaara is slower: Naruto is free again
  assert.equal(m.prompt.name, 'Basic attack'); assert.ok(!n.st.held);
});
test('the hold ends when Shikamaru falls or swaps out, and other holds keep their usual length', () => {
  for (const how of ['ko', 'swap']) {
    const { m, u } = start(['shikamaru', 'gaara', 'sasuke', 'lee'], [0, 1, 6], ['naruto', 'kakashi', 'itachi', 'lee'], [1, 0, 5]), n = u(1, 'naruto'), sh = u(0, 'shikamaru');
    go(m, { [sh.uid]: { kind: 'j1', target: 1 } }); E.answerSub(m, 1, null); assert.ok(n.st.held);
    if (how === 'ko') { sh.hp = 1; sh.stocks = 0; go(m, { [u(1, 'kakashi').uid]: { kind: 'basic' } }); } else { pass(m); go(m, {}, { swap: sh.uid }); }
    assert.ok(!n.st.held, how);
  }
  const { m, u } = start(A4, [0, 1, 2], B4, [0, 1, 2]); u(1, 'gaara').st.held = 1; pass(m); pass(m); assert.ok(!u(1, 'gaara').st.held);
});
test('Kirin needs fire, Kamui drains Kakashi, Copy Ninja works once', () => {
  const { m, u } = start(['sasuke', 'kakashi', 'sakura', 'lee'], [0, 2, 4], ['itachi', 'naruto', 'gaara', 'shikamaru'], [0, 2, 4]);
  const s = u(0, 'sasuke'), k = u(0, 'kakashi'); s.chakra = k.chakra = 100;
  let f = E.planField(m, 0, {}); assert.match(E.actProblem(m, f, s, 'secret'), /Burning/); m.sides[1][6].ground = { k: 'burning', left: 3 }; assert.equal(E.actProblem(m, f, s, 'secret'), null);
  assert.match(E.actProblem(m, f, k, 'copy'), /seen/);
  go(m, { [k.uid]: { kind: 'secret', target: 2 } }); go(m, { [u(1, 'naruto').uid]: { kind: 'j1', target: 1 } });
  f = E.planField(m, 0, {}); assert.equal(E.actProblem(m, f, k, 'basic'), 'Recovering'); pass(m); pass(m);
  f = E.planField(m, 0, {}); assert.equal(E.actProblem(m, f, k, 'copy'), null);
  go(m, { [k.uid]: { kind: 'copy', target: 1 } }); assert.ok(m.units.some(x => x.clone && x.of === k.uid)); pass(m);
  assert.match(E.actProblem(m, E.planField(m, 0, {}), k, 'copy'), /Used/);
});
test('joint attacks: support is free, combos charge both, and the mover returns', () => {
  const { m, u } = start(A4, [0, 1, 6], B4, [0, 4, 6]);
  const n = u(0, 'naruto'), s = u(0, 'sasuke');
  assert.match(E.checkOrders(m, 0, { join: { [s.uid]: n.uid } }).error, /joint attack/);
  go(m, { [n.uid]: { kind: 'combo' } }, { join: { [s.uid]: n.uid } }); take(m);
  assert.equal(n.chakra, 30); assert.equal(s.chakra, 30); assert.equal(s.lane, 1);
  for (const l of [0, 1]) assert.equal(m.sides[1][l].ground.k, 'burning');
  pass(m); assert.match(E.actProblem(m, E.planField(m, 0, { join: { [s.uid]: n.uid } }), n, 'combo'), /Ready in/);
});
test('lanes stay open for now', () => { assert.equal(RULES.shrink.length, 0); });
test('the reserve enters after a knockout, and lanes can still close if the rule returns', t => {
  RULES.shrink.push({ alive: 4, lanes: 5 }); t.after(() => { RULES.shrink.length = 0; });
  const { m, u } = start(A4, [0, 1, 2], B4, [0, 1, 2]);
  const k = u(1, 'kakashi'); k.hp = 1; k.stocks = 0;
  go(m, { [u(0, 'naruto').uid]: { kind: 'basic' } }); take(m);
  assert.equal(k.ko, true); const lee = u(1, 'lee'); assert.equal(E.mustEnter(m, 1).uid, lee.uid);
  go(m, {}, { place: { [lee.uid]: 6 } }); assert.equal(lee.lane, 6);
  for (const x of [u(1, 'gaara'), u(1, 'itachi'), u(0, 'sakura')]) { x.ko = true; x.lane = null; }
  pass(m); assert.equal(m.closing.to, 5); assert.equal(m.hi - m.lo, 6); pass(m); pass(m); assert.equal(m.hi - m.lo + 1, 5);
  assert.ok(m.units.every(x => x.lane === null || E.isOpen(m, x.lane)));
});
test('burning hurts at the end of the owner\'s turn', () => {
  const { m, u } = start(A4, [0, 1, 2], B4, [0, 1, 2]); m.sides[0][0].ground = { k: 'burning', left: 3 };
  go(m, {}); assert.equal(u(0, 'naruto').hp, 1040); assert.equal(m.sides[0][0].ground.left, 2);
});
test('basics and ninja tools are light next to jutsu', () => {
  const { m } = start(A4, [0, 1, 2], B4, [0, 1, 2]);
  for (const a of SHINOBI) for (const b of SHINOBI) {
    const u = { uid: 'x', id: a.id, st: {}, seat: 0, lane: 5 }, t = { id: b.id, st: {}, seat: 1, lane: 5, def: b.def, res: b.res, subTurn: -9, shieldTurn: 1 }, pct = k => { const x = E.actionOf(m, u, k); return E.damage(m, u, t, x, x.power) / b.hp; };
    assert.ok(pct('basic') < 0.17, `${a.name} on ${b.name}`); assert.ok(pct('tool') <= 0.17);
  }
});
test('Sharingan traps for the whole enemy turn and cannot be broken', () => {
  const { m, u } = start(['itachi', 'sasuke', 'sakura', 'lee'], [0, 1, 2], ['naruto', 'gaara', 'shikamaru', 'lee'], [0, 1, 6]), k = u(1, 'naruto');
  go(m, { [u(0, 'itachi').uid]: { kind: 'j1', target: 0 } }); assert.equal(k.st.trapped, 2);
  for (const by of [k, u(1, 'gaara')]) assert.ok(E.planField(m, 1, { break: [{ of: k.uid, by: by.uid }] }).error);
  const f = E.planField(m, 1, {}); assert.equal(E.actProblem(m, f, k, 'basic'), 'Trapped in genjutsu'); assert.ok(E.moveOf(m, k) > 0); assert.match(E.planField(m, 1, { swap: k.uid }).error, /swap/);
  assert.equal(E.matchView(m, 1).units.find(x => x.uid === k.uid).src.trapped, 'Genjutsu: Sharingan');
  pass(m); assert.ok(!k.st.trapped);
});
test('bad orders are refused without changing the battle', () => {
  const { m, u } = start(A4, [0, 1, 2], B4, [0, 1, 2]); const before = JSON.stringify(m), n = u(0, 'naruto').uid;
  for (const o of [{ act: { [n]: { kind: 'secret', target: 0 } } }, { act: { [n]: { kind: 'constructor' } } }, { act: { b0: { kind: 'basic' } } }, { place: { [n]: 99 } }, { place: { [n]: '1' } }, { place: { b0: 1 } }, { swap: 'zz' }, { break: 5 }, { join: { [n]: n } }, { act: { [n]: { kind: 'basic', target: 5 } } }]) assert.throws(() => E.lockIn(m, 0, o), undefined, JSON.stringify(o));
  assert.throws(() => E.lockIn(m, 1, {})); assert.equal(JSON.stringify(m), before);
});
test('full CPU games always finish with a sound board', () => {
  for (let g = 0; g < 25; g++) {
    const m = E.createMatch({ teams: [0, 1].map(() => cpuTeam(cpuPool())), first: g % 2 }); let n = 0;
    const sound = () => { for (const s of [0, 1]) { const l = E.fielded(m, s).map(u => u.lane); assert.equal(new Set(l).size, l.length); assert.ok(l.every(x => E.isOpen(m, x))); } for (const u of m.units) { assert.ok(u.hp >= 0 && u.hp <= u.max && u.chakra >= 0 && u.chakra <= 100 && u.stocks >= 0); } };
    while (m.phase !== 'over' && n++ < 200) { E.lockIn(m, m.active, decideTurn(m, m.active, { tries: 25, tweaks: 10 })); while (m.prompt) E.answerSub(m, m.prompt.seat, decideSub(simCopy(m, m.prompt.seat))); sound(); }
    assert.equal(m.phase, 'over');
  }
});
test('copied jutsu cost chakra, and fire can take Naruto and his clone together', () => {
  const { m, u } = start(['kakashi', 'naruto', 'sakura', 'lee'], [0, 2, 4], B4, [0, 2, 4]);
  m.lastJ1[1] = 'gaara-early'; const k = u(0, 'kakashi'), n = u(0, 'naruto');
  go(m, { [k.uid]: { kind: 'copy', target: 0 }, [n.uid]: { kind: 'j1', target: 3 } }); take(m); assert.equal(k.chakra, 30);
  pass(m); n.hp = 10; m.sides[0][2].ground = { k: 'burning', left: 3 }; m.sides[0][3].ground = { k: 'burning', left: 3 }; go(m, {}); assert.ok(n.ko && m.units.find(x => x.clone).ko);
});
