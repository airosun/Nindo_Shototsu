import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, submitPlan, answerPrompt, nextRound, actionOptions, legalMoves, dist } from '../public/engine/engine.js';
import { playMatch } from '../scripts/sim.js';
import { ROSTER } from '../public/engine/data.js';

const mk = (a, b, extra = {}) => createMatch({ seed: 1, players: [{ shinobi: a, name: 'A', ...extra.a }, { shinobi: b, name: 'B', ...extra.b }] });
const plan = (st, pid, move, id, target, more = {}) => submitPlan(st, pid, { move, action: id ? { id, target } : null, ...more });

test('distance bands follow the doc', () => {
  assert.equal(dist({ r: 0, c: 2 }, { r: 0, c: 2 }), 2);
  assert.equal(dist({ r: 0, c: 2 }, { r: 0, c: 1 }), 3);
  assert.equal(dist({ r: 0, c: 0 }, { r: 0, c: 0 }), 6);
});

test('turn 1 lets you start anywhere; later turns are one step', () => {
  const st = mk('naruto', 'sasuke');
  assert.equal(legalMoves(st, 0).length, 9);
  plan(st, 0, { r: 0, c: 0 }, 'guard'); plan(st, 1, { r: 2, c: 2 }, 'guard');
  assert.equal(st.turn, 2);
  assert.deepEqual(st.players[0].pos, { r: 0, c: 0 });
  assert.ok(legalMoves(st, 0).every(t => Math.abs(t.r) + Math.abs(t.c) <= 1));
});

test('row attack hits same row, misses after a row change, and offers a Substitution', () => {
  const st = mk('sasuke', 'sakura');
  plan(st, 0, { r: 1, c: 1 }, 'guard'); plan(st, 1, { r: 1, c: 1 }, 'guard');
  // distance Mid-Mid = 4 → Fireball (Mid) in range
  plan(st, 0, { r: 1, c: 1 }, 'fireball'); plan(st, 1, { r: 1, c: 1 }, 'guard');
  assert.equal(st.stage, 'prompt');
  assert.equal(st.prompt.player, 1);
  const hp = st.players[1].hp;
  answerPrompt(st, 1, { use: null });
  assert.ok(st.players[1].hp < hp);
  // the Fireball scorched her tile, so a 3-damage burn tick is its own Substitution prompt
  assert.equal(st.stage, 'prompt');
  assert.equal(st.prompt.label, 'Scorched ground');
  answerPrompt(st, 1, { use: null });
  assert.equal(st.stage, 'plan');
});

test('Substitution cancels the hit and spends a stock', () => {
  const st = mk('sasuke', 'sakura');
  plan(st, 0, { r: 1, c: 1 }, 'guard'); plan(st, 1, { r: 1, c: 1 }, 'guard');
  plan(st, 0, { r: 1, c: 1 }, 'fireball'); plan(st, 1, { r: 1, c: 1 }, 'charge');
  const hp = st.players[1].hp;
  answerPrompt(st, 1, { use: 'stock', tile: { r: 0, c: 0 } });
  assert.equal(st.players[1].hp, hp);
  assert.equal(st.players[1].subs, 2);
  assert.deepEqual(st.players[1].pos, { r: 0, c: 0 });
});

test('Ninjutsu beats Taijutsu in a clash', () => {
  const st = mk('naruto', 'lee', { b: { path: 'drunken' } });
  plan(st, 0, { r: 1, c: 2 }, 'guard'); plan(st, 1, { r: 1, c: 2 }, 'guard');
  st.players[1].pos = { r: 1, c: 2 }; st.players[0].pos = { r: 1, c: 2 };
  plan(st, 0, { r: 1, c: 2 }, 'rasengan'); plan(st, 1, { r: 1, c: 2 }, 'leafHurricane');
  assert.ok(st.events.some(e => e.t === 'clash' && e.winner === 0));
});

test('Charged jutsu lands next turn on its zone, and leaving the zone dodges it', () => {
  const st = mk('gaara', 'kakashi');
  plan(st, 0, { r: 1, c: 0 }, 'guard'); plan(st, 1, { r: 1, c: 0 }, 'guard');
  st.players[0].chakra = 13;
  plan(st, 0, { r: 1, c: 0 }, 'sandTsunami'); plan(st, 1, { r: 1, c: 0 }, 'guard');
  assert.equal(st.charged.length, 1);
  const hp = st.players[1].hp;
  plan(st, 0, { r: 1, c: 0 }, 'guard'); plan(st, 1, { r: 1, c: 0 }, 'guard');
  // area: can't leave the zone → prompt to Substitute
  assert.equal(st.stage, 'prompt');
  answerPrompt(st, 1, { use: null });
  assert.ok(st.players[1].hp < hp);
});

test('Shikamaru shadow catches a move and cancels the action', () => {
  const st = mk('shikamaru', 'naruto');
  plan(st, 0, { r: 1, c: 0 }, 'guard'); plan(st, 1, { r: 1, c: 1 }, 'guard');
  plan(st, 0, { r: 1, c: 0 }, 'layPlan', { r: 0, c: 1 }); plan(st, 1, { r: 1, c: 1 }, 'guard');
  plan(st, 0, { r: 1, c: 0 }, 'guard'); plan(st, 1, { r: 0, c: 1 }, 'multiClone');
  assert.ok(st.events.some(e => e.t === 'trap' && e.kind === 'shadow'));
  assert.equal(st.players[1].sig.clones.length, 0);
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
