// The rules. Pure state in, state out: the server, the CPU and the browser's previews all use this file.
import {
  LANES, RULES, BY_ID, SHINOBI, BASIC, MOLD, CLEAR, SUPPORT, BEATS, COST, COOLDOWN, moveRange, stocksOf, comboFor,
} from './data.js';

export const other = s => 1 - s;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const no = msg => { throw new Error(msg); };
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/* ---------- team rules ---------- */
export function poolProblem(ids) {
  if (!Array.isArray(ids) || ids.length !== RULES.draft) return `Choose ${RULES.draft} shinobi.`;
  if (!ids.every(id => typeof id === 'string' && own(BY_ID, id))) return 'Unknown shinobi.';
  if (new Set(ids).size !== ids.length) return 'Each entry can only be chosen once.';
  return null;
}
/** team: { ids: [starter, starter, starter, reserve], lanes: [n, n, n] } */
export function teamProblem(team, pool) {
  const ids = team?.ids, lanes = team?.lanes;
  if (!Array.isArray(ids) || ids.length !== RULES.cell) return 'Pick 4 shinobi: 3 starters and 1 reserve.';
  if (!ids.every(id => typeof id === 'string' && own(BY_ID, id))) return 'Unknown shinobi.';
  if (pool && !ids.every(id => pool.includes(id))) return 'Pick from your own 6.';
  if (new Set(ids.map(id => BY_ID[id].char)).size !== ids.length) return 'A cell can hold only one version of the same shinobi.';
  if (!Array.isArray(lanes) || lanes.length !== RULES.field || !lanes.every(l => Number.isInteger(l) && l >= 0 && l < LANES) || new Set(lanes).size !== lanes.length) return 'Put each starter in their own lane.';
  return null;
}

/* ---------- set-up ---------- */
function makeUnit(seat, i, id, lane) {
  const d = BY_ID[id];
  return {
    uid: `${'ab'[seat]}${i}`, seat, id, lane, hp: d.hp, max: d.hp, chakra: RULES.chakraStart, stocks: stocksOf(d),
    def: d.def, res: d.res, speed: d.speed, cd: {}, st: {}, src: {}, used: {}, subTurn: -9, shieldTurn: -9, ko: false,
  };
}
export function createMatch({ teams, first = 0, rng = Math.random }) {
  teams.forEach(t => { const p = teamProblem(t); if (p) no(p); });
  const m = {
    phase: 'battle', turn: 1, first, active: first, winner: null, reason: null,
    units: teams.flatMap((t, s) => t.ids.map((id, i) => makeUnit(s, i, id, i < RULES.field ? t.lanes[i] : null))),
    sides: [0, 1].map(() => Array.from({ length: LANES }, () => ({ ground: null, trap: null }))),
    lo: 0, hi: LANES - 1, closing: null, swapTurn: [-9, -9], lastJ1: [null, null], clones: 0,
    steps: [], prompt: null, events: [], n: 0,
  };
  for (const u of m.units) if (u.lane === null) u.chakra = enterChakra(u); else if (u.seat !== first) u.chakra += RULES.chakraSecond;
  for (const u of m.units) if (u.lane !== null && BY_ID[u.id].passive.id === 'ahead') {
    const open = openLanes(m).filter(l => !unitAt(m, other(u.seat), l) && !m.sides[other(u.seat)][l].trap);
    if (open.length) m.sides[other(u.seat)][open[Math.floor(rng() * open.length)]].trap = { by: u.uid, seat: u.seat, power: BY_ID[u.id].tool.power };
  }
  startTurn(m, true);
  return m;
}

/* ---------- lookups ---------- */
/** Chakra a shinobi has when coming in from reserve. The bench neither gains nor loses any. */
export const enterChakra = u => BY_ID[u.id].passive.enter ?? RULES.chakraEnter;
/** Whoever pays for this shinobi's chakra: a clone draws on the one who made it. */
export const purse = (m, u) => (u.clone ? get(m, u.of) : u);
export const get = (m, uid) => m.units.find(u => u.uid === uid);
export const nameOf = u => (u.clone ? `${BY_ID[u.id].name}'s clone` : BY_ID[u.id].name);
export const unitAt = (m, seat, lane) => m.units.find(u => u.seat === seat && u.lane === lane && !u.ko);
export const fielded = (m, seat) => m.units.filter(u => u.seat === seat && !u.ko && u.lane !== null);
export const alive = (m, seat) => m.units.filter(u => u.seat === seat && !u.ko && !u.clone);
export const reserve = (m, seat) => m.units.find(u => u.seat === seat && !u.ko && !u.clone && u.lane === null) || null;
export const openLanes = m => Array.from({ length: LANES }, (_, i) => i).filter(l => l >= m.lo && l <= m.hi);
export const isOpen = (m, l) => Number.isInteger(l) && l >= m.lo && l <= m.hi;
/** The reserve has to come in when a starter has fallen. */
export const mustEnter = (m, seat) => { const r = reserve(m, seat); return r && fielded(m, seat).filter(u => !u.clone).length < RULES.field ? r : null; };
export const moldAmount = u => Math.round(RULES.mold * (u.clone ? RULES.cloneMold : 1));
export const canAct = u => !u.ko && !u.st.trapped && u.st.spent !== 1 && !u.fresh;
export function moveOf(m, u, speed = u.speed) {
  if (u.lane === null || u.st.rooted || u.st.held || u.fresh) return 0;
  const base = u.clone ? 1 : moveRange(speed);
  return Math.max(0, base - (u.st.slowed ? 1 : 0) - (m.sides[u.seat][u.lane].ground?.k === 'sand' ? 1 : 0));
}
const highStat = u => { const d = BY_ID[u.id]; return d.tai > d.nin ? 'tai' : 'nin'; };
const share = (m, s) => { const us = m.units.filter(u => u.seat === s && !u.clone); return us.reduce((t, u) => t + (u.ko ? 0 : u.hp / u.max), 0) / us.length; };

/** The action behind a kind, with its cost, cooldown and final stat filled in. */
export function actionOf(m, u, kind, mate = null) {
  const d = BY_ID[u.id];
  let a, cost = COST[kind], cd = COOLDOWN[kind], slot = kind;
  if (kind === 'basic') a = BASIC;
  else if (kind === 'mold') a = MOLD;
  else if (kind === 'clear') a = CLEAR;
  else if (kind === 'support') a = SUPPORT;
  else if (kind === 'combo') { if (!mate) return null; const cl = !!(u.clone || mate.clone); a = comboFor(u.id, mate.id, cl); if (cl) a = { ...a, power: Math.round(a.power * RULES.cloneCombo), ...(a.splash ? { splash: Math.round(a.splash * RULES.cloneCombo) } : {}) }; }
  else if (kind === 'copy') {
    const from = m.lastJ1[other(u.seat)];
    if (d.passive.id !== 'copy' || !from) return null;
    a = { ...BY_ID[from].j1, copied: BY_ID[from].name }; slot = 'j1';
  } else if (['tool', 'j1', 'j2', 'secret'].includes(kind)) a = d[kind];
  else return null;
  if (a.cost !== undefined) cost = a.cost;
  if (a.cd !== undefined) cd = a.cd;
  if (d.passive.id === 'control' && (kind === 'j1' || kind === 'j2')) cost -= 5;
  const jutsu = ['j1', 'j2', 'copy', 'secret'].includes(kind);
  return { ...a, kind, cost, cd, slot, stat: a.stat || (jutsu ? 'nin' : highStat(u)) };
}

/* ---------- aiming ---------- */
/** Enemy or own lanes this action may be pointed at. Fixed shapes return their one lane. */
export function targetsOf(m, u, a, lane, pos) {
  const foe = other(u.seat), lanes = openLanes(m), near = n => lanes.filter(l => Math.abs(l - lane) <= n);
  const taken = l => Object.entries(pos).some(([id, x]) => x === l && id !== u.uid);
  switch (a.shape) {
    case 'front': case 'wide': case 'sides': case 'full': return [lane];
    case 'reach': return near(a.reach);
    case 'any': return lanes;
    case 'sand': return lanes.filter(l => l === lane || m.sides[foe][l].ground?.k === 'sand');
    case 'trap': return near(a.reach).filter(l => !m.sides[foe][l].trap);
    case 'own': return near(a.reach).filter(l => l !== lane && !taken(l));
    case 'ally': return near(1).filter(l => l !== lane && Object.entries(pos).some(([id, x]) => x === l && !get(m, id).clone));
    case 'allyself': return near(1).filter(l => l === lane || Object.entries(pos).some(([id, x]) => x === l && !get(m, id).clone));
    default: return [lane];
  }
}
export const aimsOwnSide = a => ['own', 'ally', 'allyself', 'self'].includes(a.shape);
/** Every enemy lane an attack touches, with the power it deals there. */
export function hitLanes(m, a, lane, target) {
  if (aimsOwnSide(a) || a.shape === 'trap') return [];
  const t = target ?? lane, out = [], add = (l, power, front) => { if (isOpen(m, l)) out.push({ lane: l, power, front }); };
  if (a.shape === 'full') openLanes(m).forEach(l => add(l, a.power, l === lane));
  else if (a.shape === 'sides') { add(lane - 1, a.power, false); add(lane + 1, a.power, false); }
  else if (a.shape === 'wide') { add(lane, a.power, true); add(lane - 1, a.power, false); add(lane + 1, a.power, false); }
  else { add(t, a.power, true); if (a.splash) { add(t - 1, a.splash, false); add(t + 1, a.splash, false); } }
  return out;
}

/* ---------- damage ---------- */
export const natureMult = (atk, def) => (!atk || atk === 'none' || def === 'none' ? 1 : BEATS[atk] === def ? RULES.adv : BEATS[def] === atk ? RULES.dis : 1);
export function damage(m, u, t, a, power) {
  if (!power) return 0;
  const d = BY_ID[u.id], guard = a.stat === 'tai' ? t.def : t.res;
  let x = power * (100 + d[a.stat]) / (100 + guard) * natureMult(a.nature, BY_ID[t.id].nature);
  if (a.nature === 'lightning' && t.lane !== null && m.sides[t.seat][t.lane].ground?.k === 'wet') x *= RULES.wet;
  if (u.clone && !a.combo) x *= RULES.cloneDamage; // combo jutsu are already scaled
  if (d.passive.id === 'pursuit' && t.subTurn >= m.turn - 2) x *= RULES.pursuit;
  if (a.basic && u.st.hundred) x *= 1.5;
  if (u.st.dazed) x *= 0.75;
  if (t.st.mist) x *= 0.75;
  if ((a.kind === 'basic' || a.kind === 'support' || a.kind === 'tool') && shieldUp(m, t)) x *= 0.5;
  return Math.round(x);
}
const shieldUp = (m, t) => BY_ID[t.id].passive.id === 'shield' && !t.clone && t.shieldTurn !== m.turn && m.active !== t.seat;
export const stockCost = (m, t, a) => (a.kind === 'secret' || (a.sandStocks && t.lane !== null && m.sides[t.seat][t.lane].ground?.k === 'sand') ? RULES.secretStocks : 1);
export const subLanes = (m, t) => openLanes(m).filter(l => l !== t.lane && Math.abs(l - t.lane) <= moveRange(t.speed) && !unitAt(m, t.seat, l));
export function canSub(m, t, a) {
  return !t.clone && !a.gen && !a.unsub && !t.st.held && t.stocks >= stockCost(m, t, a) && subLanes(m, t).length > 0;
}

/* ---------- events ---------- */
/** What the battlefield looks like at one moment. Traps are filtered per seat before they leave the server. */
export const snapshot = m => ({
  lo: m.lo, hi: m.hi, closing: m.closing && { ...m.closing },
  units: m.units.map(u => ({ uid: u.uid, seat: u.seat, id: u.id, lane: u.lane, hp: u.hp, max: u.max, chakra: u.chakra, stocks: u.stocks, ko: u.ko, clone: !!u.clone, fresh: !!u.fresh, speed: u.speed, st: { ...u.st }, src: { ...u.src }, heldBy: u.heldBy || null })),
  sides: m.sides.map(s => s.map(c => ({ ground: c.ground && { ...c.ground }, trap: c.trap && { ...c.trap } }))),
});
function ev(m, t, data = {}) {
  if (m.sim) return;
  m.events.push({ n: ++m.n, turn: m.turn, t, ...data, snap: snapshot(m) });
}

/* ---------- turn flow ---------- */
function startTurn(m, opening = false) {
  const s = m.active;
  if (!opening) m.events = m.events.filter(e => e.turn >= m.turn - 1);
  if (m.closing && m.turn >= m.closing.at) closeLanes(m);
  for (const u of m.units) if (u.seat === s && !u.ko) {
    delete u.st.mist; delete u.st.counter; delete u.fresh;
    if (!u.clone && u.lane !== null) u.chakra = clamp(u.chakra + RULES.chakraTurn, 0, RULES.chakraMax);
    for (const k of Object.keys(u.cd)) if (--u.cd[k] <= 0) delete u.cd[k];
  }
  ev(m, 'turn', { seat: s });
}
function closeLanes(m) {
  const cut = (LANES - m.closing.to) / 2;
  m.lo = cut; m.hi = LANES - 1 - cut; m.closing = null;
  const moved = [];
  for (const u of m.units) if (!u.ko && u.lane !== null && !isOpen(m, u.lane)) {
    const free = openLanes(m).filter(l => !unitAt(m, u.seat, l)).sort((a, b) => Math.abs(a - u.lane) - Math.abs(b - u.lane));
    u.lane = free.length ? free[0] : null; moved.push(u);
    if (u.lane === null && u.clone) u.ko = true;
  }
  for (const side of m.sides) side.forEach((c, l) => { if (!isOpen(m, l)) { c.ground = null; c.trap = null; } });
  ev(m, 'shrink', { lanes: m.hi - m.lo + 1 });
  moved.filter(u => u.lane !== null).forEach(u => springTrap(m, u));
}
function endTurn(m) {
  const s = m.active;
  for (const u of fielded(m, s)) if (!u.ko && m.sides[s][u.lane].ground?.k === 'burning') hurt(m, u, RULES.burn, 'burn');
  if (m.phase === 'over') return;
  for (const c of m.sides[s]) if (c.ground && --c.ground.left <= 0) c.ground = null;
  for (const u of m.units) if (u.seat === s) {
    for (const k of ['slowed', 'rooted', 'held', 'trapped', 'dazed']) if (!(k === 'held' && u.heldBy)) delete u.st[k];
    for (const k of ['spent', 'hundred']) if (u.st[k] && --u.st[k] <= 0) delete u.st[k];
  }
  const left = alive(m, 0).length + alive(m, 1).length, now = m.hi - m.lo + 1;
  const want = RULES.shrink.filter(x => left <= x.alive).pop();
  if (want && want.lanes < now && (!m.closing || m.closing.to !== want.lanes)) { m.closing = { to: want.lanes, at: m.closing?.at ?? m.turn + 3 }; ev(m, 'closing', { to: want.lanes }); }
  if (m.turn >= RULES.maxTurns) { const [a, b] = [share(m, 0), share(m, 1)]; return finish(m, a === b ? null : a > b ? 0 : 1, 'time'); }
  m.turn += 1; m.active = other(s);
  startTurn(m);
}
function finish(m, winner, reason) { m.phase = 'over'; m.winner = winner; m.reason = reason; m.steps = []; m.prompt = null; ev(m, 'over', { winner, reason }); }

/* ---------- hurting and healing ---------- */
function hurt(m, u, amount, why, extra = {}) {
  if (u.clone) { u.ko = true; u.lane = null; ev(m, 'poof', { uid: u.uid, why, ...extra }); return; }
  u.hp = Math.max(0, u.hp - amount);
  ev(m, 'damage', { uid: u.uid, amount, why, ...extra });
  if (u.hp <= 0) return knockOut(m, u);
  if (BY_ID[u.id].passive.id === 'giveup' && !u.used.giveup && u.hp < u.max * 0.3) {
    u.used.giveup = true; u.chakra = clamp(u.chakra + 40, 0, RULES.chakraMax);
    ev(m, 'note', { uid: u.uid, text: 'Never Give Up: +40 chakra' });
  }
}
/** Lets go of everyone this shinobi is holding with Shadow Possession. */
function release(m, uid) {
  for (const t of m.units) if (t.heldBy === uid) { delete t.heldBy; if (!t.ko && t.st.held) { delete t.st.held; ev(m, 'note', { uid: t.uid, text: 'No longer Held' }); } }
}
function dropClones(m, u) { for (const c of m.units) if (c.of === u.uid && !c.ko) { c.ko = true; c.lane = null; ev(m, 'poof', { uid: c.uid, why: 'owner' }); } }
function knockOut(m, u) {
  const lane = u.lane; u.ko = true; u.lane = null; u.st = {};
  delete u.heldBy; ev(m, 'ko', { uid: u.uid, lane }); dropClones(m, u); release(m, u.uid);
  if (!alive(m, u.seat).length) finish(m, other(u.seat), 'wipe');
}
const selfCost = (m, u, pct) => { const x = Math.min(u.hp - 1, Math.round(u.max * pct / 100)); if (x > 0) { u.hp -= x; ev(m, 'damage', { uid: u.uid, amount: x, why: 'self' }); } };
function springTrap(m, u) {
  if (u.ko || u.lane === null) return;
  const c = m.sides[u.seat][u.lane]; if (!c.trap) return;
  blast(m, u.seat, u.lane);
}
function blast(m, seat, lane) {
  const c = m.sides[seat][lane], t = c.trap; c.trap = null;
  const u = unitAt(m, seat, lane), by = get(m, t.by);
  ev(m, 'blast', { seat, lane });
  if (u) hurt(m, u, damage(m, by, u, { stat: highStat(by) }, t.power), 'trap');
}
function layGround(m, seat, lane, g) {
  const c = m.sides[seat][lane]; if (!isOpen(m, lane) || c.ground?.lock) return;
  c.ground = { k: g.k, left: g.turns || (g.k === 'wall' ? RULES.wallTurns : RULES.groundTurns), ...(g.lock ? { lock: true } : {}) };
}

/* ---------- orders ----------
 {
   break:   [{ of: uid, by: uid }]   spend 20 chakra to free someone from genjutsu
   weights: [uid]                     Lee drops his weights
   swap:    uid                       this shinobi trades places with the reserve
   place:   { uid: lane }             moves, and where a reserve enters after a knockout
   join:    { uid: leaderUid }        joint attacks
   act:     { uid: { kind, target } }
 }
*/
export const emptyOrders = () => ({ break: [], weights: [], swap: null, place: {}, join: {}, act: {} });

/** Checks breaks, swaps, moves and joins. Returns { error } or the field as it will stand when actions begin. */
export function planField(m, seat, raw = {}) {
  const o = { ...emptyOrders(), ...raw }, bad = error => ({ error });
  const chakra = {}, speed = {}, freed = new Set(), pos = {}, mine = m.units.filter(u => u.seat === seat && !u.ko);
  mine.forEach(u => { chakra[u.uid] = u.chakra; speed[u.uid] = u.speed; if (u.lane !== null) pos[u.uid] = u.lane; });
  const find = uid => mine.find(u => u.uid === uid);
  if (!Array.isArray(o.break) || !Array.isArray(o.weights)) return bad('Bad orders.');
  for (const b of o.break) {
    const t = find(b?.of), by = find(b?.by);
    if (!t || !by || !t.st.trapped || freed.has(t.uid)) return bad('There is no genjutsu to break there.');
    if (t.st.trapped === 2) return bad(`Only a Sharingan can break ${t.src.trapped || 'this genjutsu'}.`);
    if (t.st.trapped === 3 && by !== t) return bad(`${nameOf(t)} has to break it with their own Sharingan.`);
    if (by.clone || by.lane === null || (by !== t && (Math.abs(by.lane - t.lane) !== 1 || by.st.trapped))) return bad('Only they or an ally in the next lane can break it.');
    if ((chakra[by.uid] -= RULES.breakCost) < 0) return bad(`${nameOf(by)} needs ${RULES.breakCost} chakra to break it.`);
    freed.add(t.uid);
  }
  for (const id of o.weights) {
    const u = find(id); if (!u || u.clone || u.lane === null || BY_ID[u.id].passive.id !== 'weights' || u.used.weights) return bad('Those weights are already off.');
    speed[id] = 150;
  }
  const stuck = u => u.st.held || (u.st.trapped && !freed.has(u.uid));
  const enter = mustEnter(m, seat); let swapIn = null;
  if (o.swap) {
    const out = find(o.swap), r = reserve(m, seat);
    if (!out || out.clone || out.lane === null || !r) return bad('There is nobody to swap with.');
    if (enter) return bad('Your reserve is already coming in.');
    if (m.swapTurn[seat] === m.turn - 2) return bad('You swapped last turn, so wait one turn.');
    if (stuck(out)) return bad(`${nameOf(out)} can't swap right now.`);
    if (own(o.place, out.uid)) return bad('A swap takes the place of a move.');
    pos[r.uid] = out.lane; delete pos[out.uid]; swapIn = r;
    m.units.filter(c => c.of === out.uid && !c.ko).forEach(c => delete pos[c.uid]);
  }
  for (const [id, lane] of Object.entries(o.place)) {
    const u = find(id); if (!u || !isOpen(m, lane)) return bad('That lane is closed.');
    if (enter === u) { pos[id] = lane; continue; }
    if (u.lane === null || !own(pos, id)) return bad(`${nameOf(u)} can't move this turn.`);
    if (Math.abs(lane - u.lane) > moveOf(m, u, speed[id])) return bad(`${nameOf(u)} can't move that far.`);
    pos[id] = lane;
  }
  if (enter && !own(pos, enter.uid)) {
    const free = openLanes(m).filter(l => !Object.values(pos).includes(l)); // default: the open lane nearest the middle
    pos[enter.uid] = free.sort((a, b) => Math.abs(a - 3) - Math.abs(b - 3))[0];
  }
  const lanes = Object.values(pos); if (new Set(lanes).size !== lanes.length) return bad("Two shinobi can't share a lane.");
  const able = u => !u.fresh && own(pos, u.uid) && u.st.spent !== 1 && !(u.st.trapped && !freed.has(u.uid));
  const mates = {};
  for (const [id, lead] of Object.entries(o.join)) {
    const u = find(id), l = find(lead);
    if (!u || !l || u === l || !able(u) || !able(l)) return bad('Those two can\'t attack together right now.');
    if (own(o.join, lead) || mates[lead]) return bad('A joint attack takes two shinobi.');
    if (own(o.place, id) && o.place[id] !== u.lane && u !== enter) return bad(`${nameOf(u)} moves to join, so they can't move elsewhere.`);
    const from = u.lane === null ? pos[id] : u.lane, range = u === enter || u === swapIn ? 0 : moveOf(m, u, speed[id]);
    if (Math.abs(from - pos[lead]) > range) return bad(`${nameOf(u)} can't reach ${nameOf(l)}.`);
    mates[lead] = id;
  }
  return { o, pos, chakra, speed, freed, mates, enter, swapIn, able };
}

/** What a planned action costs, by who pays. */
function bill(m, f, id, kind) {
  const u = get(m, id), mate = f.mates[id] && get(m, f.mates[id]), a = actionOf(m, u, kind, mate), out = {}; if (!a) return out;
  out[purse(m, u).uid] = a.cost;
  if (kind === 'combo') { const p = purse(m, mate).uid; out[p] = (out[p] || 0) + a.cost; }
  return out;
}
/** Chakra left in someone's purse once everyone else's planned actions are paid for. */
export function budget(m, f, payer, except) {
  return Object.entries(f.o.act).reduce((left, [id, x]) => (x && id !== except && id in f.pos ? left - (bill(m, f, id, x.kind)[payer] || 0) : left), f.chakra[payer]);
}
/** Why this action can't be used right now, or null. */
export function actProblem(m, f, u, kind) {
  if (!f.able(u)) return u.st.spent === 1 ? 'Recovering' : u.st.trapped ? 'Trapped in genjutsu' : u.fresh ? 'Ready next turn' : "Can't act";
  if (own(f.o.join, u.uid)) return 'Joining an ally';
  const mate = f.mates[u.uid] && get(m, f.mates[u.uid]);
  if ((kind === 'support' || kind === 'combo') !== !!mate) return mate ? 'Leading a joint attack' : 'Needs a partner';
  if (u.clone && !['basic', 'tool', 'clear', 'mold', 'support', 'combo'].includes(kind)) return "Clones can't do that";
  if (kind === 'copy' && u.used.copy) return 'Used this battle';
  const a = actionOf(m, u, kind, mate); if (!a) return kind === 'copy' ? 'No enemy jutsu seen yet' : 'Unknown action';
  if (u.cd[a.slot]) return `Ready in ${u.cd[a.slot]}`;
  if (kind === 'combo' && mate.cd.combo) return `Ready in ${mate.cd.combo}`;
  for (const [p, cost] of Object.entries(bill(m, f, u.uid, kind))) if (cost && budget(m, f, p, u.uid) < cost) return p === u.uid ? `Needs ${cost} chakra` : `${nameOf(get(m, p))} needs ${cost} chakra`;
  if (a.needBurning && !m.sides[other(u.seat)].some(c => c.ground?.k === 'burning')) return 'Needs a Burning enemy lane';
  if (a.trap && m.sides[other(u.seat)].filter(c => c.trap?.by === u.uid).length >= 2) return '2 bombs are already out';
  if (a.clone && m.units.some(c => c.of === u.uid && !c.ko)) return 'A clone is already out';
  if (!targetsOf(m, u, a, f.pos[u.uid], f.pos).length) return a.shape === 'ally' ? 'No ally in the next lane' : 'No lane to aim at';
  return null;
}
export const KINDS = ['basic', 'tool', 'j1', 'copy', 'j2', 'secret', 'support', 'combo', 'mold', 'clear'];

/** Full check of a turn's orders. Returns { error } or the field. */
export function checkOrders(m, seat, orders) {
  const f = planField(m, seat, orders); if (f.error) return f;
  for (const [id, x] of Object.entries(f.o.act)) {
    if (!x) continue;
    const u = m.units.find(y => y.uid === id && y.seat === seat); if (!u) return { error: 'Unknown shinobi.' };
    const why = actProblem(m, f, u, x.kind); if (why) return { error: `${nameOf(u)}: ${why}.` };
    const a = actionOf(m, u, x.kind, f.mates[id] && get(m, f.mates[id])), ts = targetsOf(m, u, a, f.pos[id], f.pos);
    if (!ts.includes(x.target ?? (ts.length === 1 ? ts[0] : undefined))) return { error: `${nameOf(u)}: choose a lane for ${a.name}.` };
  }
  for (const lead of Object.values(f.o.join)) if (!f.o.act[lead]) return { error: `Choose the joint attack for ${nameOf(get(m, lead))}.` };
  return f;
}
/** Uids in the order their actions go off: fastest first, a joint attack at the slower partner's Speed, ties from the left. */
export function actionOrder(m, f) {
  const sp = id => rank(m, f, id);
  return Object.keys(f.pos).filter(id => !own(f.o.join, id)).sort((a, b) => sp(b) - sp(a) || f.pos[a] - f.pos[b]);
}
// A clone goes just after the one who made it
const solo = (m, f, id) => { const u = get(m, id); return u.clone ? f.speed[u.of] - 0.5 : f.speed[id]; };
const rank = (m, f, id) => (f.mates[id] ? Math.min(solo(m, f, id), solo(m, f, f.mates[id])) : solo(m, f, id));
const speedOf = (m, f, id) => Math.ceil(rank(m, f, id));

/* ---------- playing a turn ---------- */
export function lockIn(m, seat, orders) {
  if (m.phase !== 'battle') no('The battle is over.');
  if (m.active !== seat || m.prompt || m.steps.length) no('It is not your turn.');
  const f = checkOrders(m, seat, orders); if (f.error) no(f.error);
  for (const b of f.o.break) { const by = get(m, b.by), t = get(m, b.of); t.src.own = t.st.trapped === 3; by.chakra -= RULES.breakCost; delete t.st.trapped; ev(m, 'note', { uid: t.uid, text: t.src.own ? 'Sharingan: genjutsu broken' : 'Genjutsu broken' }); }
  for (const id of f.o.weights) { const u = get(m, id); u.used.weights = true; u.speed = 150; u.def -= 15; ev(m, 'note', { uid: id, text: 'Weights dropped' }); }
  const came = [];
  if (f.o.swap) {
    const out = get(m, f.o.swap); dropClones(m, out); release(m, out.uid); f.swapIn.lane = out.lane; out.lane = null; out.chakra = enterChakra(out); m.swapTurn[seat] = m.turn; came.push(f.swapIn);
    ev(m, 'swap', { uid: f.swapIn.uid, out: out.uid });
  }
  if (f.enter) { f.enter.lane = f.pos[f.enter.uid]; came.push(f.enter); ev(m, 'enter', { uid: f.enter.uid }); }
  const moved = [];
  for (const [id, lane] of Object.entries(f.pos)) { const u = get(m, id); if (u.lane !== lane) { moved.push(u); u.lane = lane; } }
  if (moved.length) ev(m, 'move', { uids: moved.map(u => u.uid) });
  for (const u of [...came, ...moved].sort((a, b) => a.lane - b.lane)) { springTrap(m, u); if (m.phase === 'over') return m; }
  const acting = actionOrder(m, f).filter(id => f.o.act[id]);
  if (acting.length) ev(m, 'order', { seat, list: acting.map(id => ({ uid: id, mate: f.mates[id] || null, speed: speedOf(m, f, id) })) });
  // A hold ends when its user comes up in the order, whether or not they act
  const holding = id => id && m.units.some(t => t.heldBy === id);
  m.steps = actionOrder(m, f).flatMap(id => [
    ...[id, f.mates[id]].filter(holding).map(x => ({ s: 'release', uid: x })),
    ...(f.o.act[id] ? [{ s: 'act', uid: id, ...f.o.act[id], mate: f.mates[id] || null }] : []),
  ]);
  return run(m);
}

export function answerSub(m, seat, lane) {
  const p = m.prompt; if (!p || p.seat !== seat) no('There is nothing to substitute.');
  if (lane !== null && !p.lanes.includes(lane)) no("You can't substitute to that lane.");
  m.prompt = null; const step = m.steps.shift();
  land(m, step, lane); return run(m);
}

function run(m) {
  while (m.phase === 'battle' && !m.prompt) {
    const step = m.steps[0];
    if (!step) { endTurn(m); break; }
    if (step.s === 'hit') { if (!offer(m, step)) { m.steps.shift(); land(m, step, null); } continue; }
    m.steps.shift();
    if (step.s === 'release') release(m, step.uid); else if (step.s === 'act') perform(m, step); else if (step.s === 'after') after(m, step);
  }
  return m;
}

function perform(m, step) {
  const u = get(m, step.uid), mate = step.mate && get(m, step.mate);
  if (!u || u.ko || u.lane === null) return;
  if (step.mate && (!mate || mate.ko || mate.lane === null)) return ev(m, 'fizzle', { uid: u.uid, text: 'Their partner is down' });
  const a = actionOf(m, u, step.kind, mate);
  const payer = purse(m, u), pays = step.kind === 'combo' ? [payer, purse(m, mate)] : [payer];
  if (!a || pays.some(p => p.chakra < a.cost * pays.filter(x => x === p).length)) return ev(m, 'fizzle', { uid: u.uid, text: 'Not enough chakra' });
  const target = step.target ?? targetsOf(m, u, a, u.lane, Object.fromEntries(fielded(m, u.seat).map(x => [x.uid, x.lane])))[0];
  pays.forEach(p => { p.chakra -= a.cost; }); if (a.cd) u.cd[a.slot] = a.cd;
  if (step.kind === 'combo') mate.cd.combo = a.cd;
  if (step.kind === 'copy') u.used.copy = true;
  if (step.kind === 'j1' || step.kind === 'copy') m.lastJ1[u.seat] = step.kind === 'copy' ? m.lastJ1[other(u.seat)] : u.id;
  const foe = other(u.seat), spots = hitLanes(m, a, u.lane, target);
  ev(m, 'act', {
    uid: u.uid, mate: mate?.uid || null, kind: step.kind, name: a.name, nature: a.nature || null, gen: !!a.gen, stat: a.stat, shape: a.shape, copied: a.copied || null,
    lanes: spots.map(x => x.lane), own: aimsOwnSide(a) ? target : null, ...(a.trap ? { secret: { seat: u.seat, lane: target } } : {}),
  });
  // Actions that never hit anyone
  if (a.mold) { const x = moldAmount(u); payer.chakra = clamp(payer.chakra + x, 0, RULES.chakraMax); return ev(m, 'chakra', { uid: payer.uid, amount: x }); }
  if (a.clear) {
    for (const l of [u.lane - 1, u.lane, u.lane + 1]) if (isOpen(m, l)) { const c = m.sides[u.seat][l]; c.trap = null; if (!c.ground?.lock) c.ground = null; }
    return ev(m, 'cleared', { seat: u.seat, lanes: [u.lane - 1, u.lane, u.lane + 1].filter(l => isOpen(m, l)) });
  }
  if (a.trap) { m.sides[foe][target].trap = { by: u.uid, seat: u.seat, power: a.power }; return ev(m, 'trapset', { uid: u.uid }); }
  if (a.clone) {
    if (unitAt(m, u.seat, target)) return ev(m, 'fizzle', { uid: u.uid, text: 'That lane is taken' });
    m.units.push({ ...makeUnit(u.seat, `c${++m.clones}`, u.id, target), hp: 1, max: 1, chakra: 0, stocks: 0, clone: true, of: u.uid, fresh: true });
    return ev(m, 'clone', { uid: m.units.at(-1).uid, of: u.uid });
  }
  if (a.give) { const t = unitAt(m, u.seat, target); if (t) { t.chakra = clamp(t.chakra + a.give, 0, RULES.chakraMax); ev(m, 'chakra', { uid: t.uid, amount: a.give }); } return; }
  if (a.heal || a.healPct) {
    const t = a.heal ? unitAt(m, u.seat, target) : u;
    if (t) { const x = Math.min(t.max - t.hp, a.heal || Math.round(t.max * a.healPct / 100)); t.hp += x; ev(m, 'heal', { uid: t.uid, amount: x }); }
    if (a.hundred) u.st.hundred = a.hundred + 1;
    return;
  }
  // Attacks
  if (a.counter) u.st.counter = 1;
  if (a.spend) { u.st.spent = 2; u.src.spent = a.name; }
  if (a.mist) { u.st.mist = 1; mate.st.mist = 1; }
  if (a.shatter) for (const { lane, front } of spots) if (front) { const c = m.sides[foe][lane]; c.trap = null; if (c.ground?.k === 'wall') c.ground = null; }
  const hits = spots.map(x => ({ ...x, to: unitAt(m, foe, x.lane)?.uid })).filter(x => x.to)
    .sort((x, y) => y.front - x.front)
    .map(x => ({ s: 'hit', by: u.uid, to: x.to, lane: x.lane, power: x.power, front: x.front, a }));
  if (!hits.length) ev(m, 'miss', { uid: u.uid });
  if (a.support && hits.length) hits.push({ ...hits[0], by: mate.uid, power: RULES.followUp, a: { name: 'Follow-up', shape: 'front', kind: 'follow', stat: highStat(mate) } });
  m.steps.unshift(...hits, { s: 'after', uid: u.uid, a, lane: u.lane, target, spots });
}

/** Pauses for the defender when they could substitute. */
function offer(m, h) {
  const u = get(m, h.by), t = get(m, h.to);
  if (!t || t.ko || t.lane !== h.lane || walled(m, t, h.a) || !canSub(m, t, h.a)) return false;
  const full = damage(m, u, t, h.a, h.power);
  m.prompt = { seat: t.seat, uid: t.uid, by: u.uid, name: h.a.name, kind: h.a.kind, status: (h.a.status && (!h.a.statusFront || h.front)) ? h.a.status : null, damage: full, reduced: Math.round(full * RULES.subDamage), stocks: stockCost(m, t, h.a), lanes: subLanes(m, t), lane: h.lane };
  return true;
}
const walled = (m, t, a) => m.sides[t.seat][t.lane].ground?.k === 'wall' && !a.pierce && !a.gen;

function land(m, h, subTo) {
  const u = get(m, h.by), t = get(m, h.to), a = h.a;
  if (!t || t.ko || t.lane !== h.lane) return ev(m, 'miss', { uid: u.uid });
  if (walled(m, t, a)) { m.sides[t.seat][t.lane].ground = null; return ev(m, 'blocked', { uid: t.uid }); }
  const full = damage(m, u, t, a, h.power), mult = natureMult(a.nature, BY_ID[t.id].nature);
  if (subTo !== null) {
    t.stocks -= stockCost(m, t, a); t.subTurn = m.turn;
    const from = t.lane; t.lane = subTo; ev(m, 'sub', { uid: t.uid, from, to: subTo });
    if (BY_ID[t.id].passive.id === 'crow') { u.chakra = Math.max(0, u.chakra - 10); ev(m, 'note', { uid: u.uid, text: 'Crow Clone: -10 chakra' }); }
    if (full) hurt(m, t, Math.round(full * RULES.subDamage), 'sub', { mult });
    if (m.phase === 'over') return;
    springTrap(m, t);
    if (a.follow && !t.ko && !h.again) m.steps.unshift({ ...h, lane: subTo, again: true });
    return;
  }
  const guarded = (a.kind === 'basic' || a.kind === 'support' || a.kind === 'tool') && shieldUp(m, t);
  if (guarded) t.shieldTurn = m.turn;
  if (a.kind === 'basic' || a.kind === 'support') { if (!u.clone) u.chakra = clamp(u.chakra + RULES.chakraBasic, 0, RULES.chakraMax); }
  const answer = t.st.counter && (a.kind === 'basic' || a.kind === 'support');
  if (full || t.clone) hurt(m, t, full, 'hit', { mult, by: u.uid, nature: a.nature || null, guarded });
  if (m.phase === 'over' || t.ko) return;
  // Trapped is 1 when anyone can break it, 2 when nobody can, 3 when only their own Sharingan can
  if (a.status && (!a.statusFront || h.front)) { t.st[a.status] = !a.deep ? 1 : a.sharingan && BY_ID[t.id].sharingan ? 3 : 2; t.src[a.status] = a.name; if (a.holds) t.heldBy = u.uid; ev(m, 'status', { uid: t.uid, k: a.status, by: a.name }); }
  if (a.drain) { t.chakra = Math.max(0, t.chakra - a.drain); ev(m, 'chakra', { uid: t.uid, amount: -a.drain }); }
  if (a.push) {
    const out = t.lane >= 3 ? 1 : -1, l = [t.lane + out, t.lane - out].find(x => isOpen(m, x) && !unitAt(m, t.seat, x));
    if (l !== undefined) { t.lane = l; ev(m, 'move', { uids: [t.uid], pushed: true }); springTrap(m, t); if (m.phase === 'over') return; }
  }
  if (answer && !t.ko) { delete t.st.counter; ev(m, 'note', { uid: t.uid, text: 'Nunchaku counter' }); hurt(m, u, damage(m, t, u, { stat: 'tai' }, RULES.counter), 'counter'); }
}

function after(m, { uid, a, lane, target, spots }) {
  const u = get(m, uid), foe = other(u.seat);
  delete u.st.dazed;
  if (a.ground) {
    const ls = a.ground.all ? spots.map(x => x.lane) : [a.shape === 'wide' ? lane : target];
    ls.forEach(l => layGround(m, foe, l, a.ground)); ev(m, 'ground', { seat: foe, lanes: ls, k: a.ground.k });
  }
  if (a.detonate) for (const l of openLanes(m)) if (m.sides[foe][l].trap?.by === uid) { blast(m, foe, l); if (m.phase === 'over') return; }
  if (a.selfPct && !u.ko) selfCost(m, u, a.selfPct);
}

/* ---------- views ---------- */
const hideTraps = (sides, seat) => sides.map(s => s.map(c => ({ ...c, trap: c.trap && c.trap.seat === seat ? c.trap : null })));
/** The match as one seat may see it: enemy traps stay hidden. */
export function matchView(m, seat, since = 0) {
  const { steps, events, rng, ...pub } = m;
  return structuredClone({
    ...pub, steps: [], busy: steps.length > 0, sides: hideTraps(m.sides, seat),
    events: events.filter(e => e.n > since).map(({ secret, ...e }) => ({ ...e, ...(secret && secret.seat === seat ? { trapLane: secret.lane } : {}), snap: { ...e.snap, sides: hideTraps(e.snap.sides, seat) } })),
  });
}
export { SHINOBI, RULES };
