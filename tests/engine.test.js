import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, submitPlan, answerPrompt, nextRound, actionOptions, legalMoves, dist } from '../public/engine/engine.js';
import { playMatch } from '../scripts/sim.js';
import { ROSTER } from '../public/engine/data.js';

const mk = (a, b, extra = {}) => createMatch({ seed: 1, players: [{ shinobi: a, name: 'A', ...extra.a }, { shinobi: b, name: 'B', ...extra.b }] });
const setup = (st, pid, move, id = null, target = null, more = {}) => submitPlan(st, pid, { move, action: id ? { id, target } : null, ...more });
const act = (st, pid, id, target = null) => submitPlan(st, pid, { action: { id, target } });
// one full turn: [move, setup] per player, then [action] per player
const turn = (st, a, b) => { setup(st, 0, a[0], a[1], a[2]); setup(st, 1, b[0], b[1], b[2]); act(st, 0, a[3], a[4]); act(st, 1, b[3], b[4]); };

test('distance bands follow the doc', () => {
  assert.equal(dist({ r: 0, c: 2 }, { r: 0, c: 2 }), 2);
  assert.equal(dist({ r: 0, c: 2 }, { r: 0, c: 1 }), 3);
  assert.equal(dist({ r: 0, c: 0 }, { r: 0, c: 0 }), 6);
});

test('turn 1 lets you start anywhere; later turns are one step', () => {
  const st = mk('naruto', 'sasuke');
  assert.equal(legalMoves(st, 0).length, 9);
  turn(st, [{ r: 0, c: 0 }, null, null, 'guard'], [{ r: 2, c: 2 }, null, null, 'guard']);
  assert.equal(st.turn, 2);
  assert.equal(st.phase, 'setup');
  assert.deepEqual(st.players[0].pos, { r: 0, c: 0 });
  assert.ok(legalMoves(st, 0).every(t => Math.abs(t.r) + Math.abs(t.c) <= 1));
});

test('a turn is two phases: move/setup, then action', () => {
  const st = mk('naruto', 'sasuke');
  setup(st, 0, { r: 1, c: 1 }, 'multiClone'); setup(st, 1, { r: 1, c: 1 });
  assert.equal(st.phase, 'action');
  assert.equal(st.players[0].sig.clones.length, 2);
  assert.ok(!actionOptions(st, 0).some(o => o.id === 'multiClone'));
  assert.ok(actionOptions(st, 0).some(o => o.id === 'rasengan'));
});

test('row attack hits the known position and offers a Substitution', () => {
  const st = mk('sasuke', 'sakura');
  turn(st, [{ r: 1, c: 1 }, null, null, 'guard'], [{ r: 1, c: 1 }, null, null, 'guard']);
  setup(st, 0, { r: 1, c: 1 }); setup(st, 1, { r: 1, c: 1 });
  act(st, 0, 'fireball'); act(st, 1, 'charge');
  assert.equal(st.stage, 'prompt');
  assert.equal(st.prompt.player, 1);
  const hp = st.players[1].hp;
  answerPrompt(st, 1, { use: null });
  assert.ok(st.players[1].hp < hp);
  // the Fireball scorched her tile, so a 3-damage burn tick is its own Substitution prompt
  assert.equal(st.prompt.label, 'Scorched ground');
  answerPrompt(st, 1, { use: null });
  assert.equal(st.stage, 'plan');
});

test('Substitution cancels the hit and spends a stock', () => {
  const st = mk('sasuke', 'sakura');
  turn(st, [{ r: 1, c: 1 }, null, null, 'guard'], [{ r: 1, c: 1 }, null, null, 'guard']);
  setup(st, 0, { r: 1, c: 1 }); setup(st, 1, { r: 1, c: 1 });
  act(st, 0, 'fireball'); act(st, 1, 'charge');
  const hp = st.players[1].hp;
  answerPrompt(st, 1, { use: 'stock', tile: { r: 0, c: 0 } });
  assert.equal(st.players[1].hp, hp);
  assert.equal(st.players[1].subs, 2);
  assert.deepEqual(st.players[1].pos, { r: 0, c: 0 });
});

test('Ninjutsu beats Taijutsu in a clash', () => {
  const st = mk('naruto', 'lee', { b: { path: 'drunken' } });
  turn(st, [{ r: 1, c: 2 }, null, null, 'guard'], [{ r: 1, c: 2 }, null, null, 'guard']);
  st.players[1].pos = { r: 1, c: 2 }; st.players[0].pos = { r: 1, c: 2 };
  setup(st, 0, { r: 1, c: 2 }); setup(st, 1, { r: 1, c: 2 });
  act(st, 0, 'rasengan'); act(st, 1, 'leafHurricane');
  assert.ok(st.events.some(e => e.t === 'clash' && e.winner === 0));
});

test('Charged jutsu lands next turn after movement', () => {
  const st = mk('gaara', 'kakashi');
  turn(st, [{ r: 1, c: 0 }, null, null, 'guard'], [{ r: 1, c: 0 }, null, null, 'guard']);
  st.players[0].chakra = 13;
  turn(st, [{ r: 1, c: 0 }, null, null, 'sandTsunami'], [{ r: 1, c: 0 }, null, null, 'guard']);
  assert.equal(st.charged.length, 1);
  const hp = st.players[1].hp;
  setup(st, 0, { r: 1, c: 0 }); setup(st, 1, { r: 1, c: 0 });
  // area: can't leave the zone → prompt to Substitute during Phase 1
  assert.equal(st.stage, 'prompt');
  answerPrompt(st, 1, { use: null });
  assert.ok(st.players[1].hp < hp);
});

test('Shikamaru shadow catches a move and cancels the Phase 2 action', () => {
  const st = mk('shikamaru', 'naruto');
  turn(st, [{ r: 1, c: 0 }, null, null, 'guard'], [{ r: 1, c: 1 }, null, null, 'guard']);
  turn(st, [{ r: 1, c: 0 }, 'layPlan', { r: 0, c: 1 }, 'guard'], [{ r: 1, c: 1 }, null, null, 'guard']);
  setup(st, 0, { r: 1, c: 0 }); setup(st, 1, { r: 0, c: 1 });
  assert.ok(st.events.some(e => e.t === 'trap' && e.kind === 'shadow'));
  assert.ok(actionOptions(st, 1).every(o => o.disabled));
});

test('Clear the Ground destroys nearby enemy traps', () => {
  const st = mk('naruto', 'shikamaru');
  turn(st, [{ r: 1, c: 1 }, null, null, 'guard'], [{ r: 1, c: 0 }, null, null, 'guard']);
  turn(st, [{ r: 1, c: 1 }, null, null, 'guard'], [{ r: 1, c: 0 }, 'layPlan', { r: 0, c: 1 }, 'guard']);
  assert.equal(st.objects.length, 1);
  setup(st, 0, { r: 1, c: 1 }, 'sweep'); setup(st, 1, { r: 1, c: 0 });
  assert.equal(st.objects.length, 0);
});

test('options report disabled reasons', () => {
  const st = mk('naruto', 'lee');
  const o = actionOptions(st, 0).find(x => x.id === 'rasenshuriken');
  assert.ok(!o || o.disabled);
  const lee = actionOptions(st, 1).find(x => x.id === 'hiddenLotus');
  if (lee) assert.match(lee.disabled, /Gate/);
});

test('every shinobi pairing finishes a CPU match', () => {
  for (const a of ROSTER) for (const b of ROSTER) {
    const r = playMatch(a, b, 3);
    assert.ok(r.winner === 0 || r.winner === 1);
  }
});
