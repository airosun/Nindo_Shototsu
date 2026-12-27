// CPU opponent. It tries many turns on a copy of the battle, never sees hidden traps, and keeps the best one.
import { SHINOBI, BY_ID, RULES, LANES, moveRange } from './data.js';
import * as E from './match.js';

const pick = (a, r) => a[Math.floor(r() * a.length)];
const shuffle = (a, r) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };

export const cpuPool = (r = Math.random) => shuffle(SHINOBI, r).slice(0, RULES.draft).map(s => s.id);
export function cpuTeam(pool, r = Math.random) {
  const ids = []; for (const id of shuffle(pool, r)) if (ids.length < 4 && !ids.some(x => BY_ID[x].char === BY_ID[id].char)) ids.push(id);
  return { ids, lanes: shuffle(Array.from({ length: LANES }, (_, i) => i), r).slice(0, 3) };
}

/** A light copy for looking ahead. Traps the seat can't see are removed. */
export function simCopy(m, seat) {
  const { events, ...rest } = m, c = structuredClone(rest);
  c.events = []; c.sim = true;
  for (const lane of c.sides[seat]) lane.trap = null;
  return c;
}

/** Whether to spend a stock on this hit, and where to land. Returns a lane or null. */
export function decideSub(m) {
  const p = m.prompt, t = E.get(m, p.uid), foes = E.fielded(m, E.other(p.seat));
  const lethal = p.damage >= t.hp && p.reduced < t.hp, saved = (p.damage - p.reduced) / t.max;
  const worth = saved + ({ held: 0.22, trapped: 0.2, rooted: 0.08 }[p.status] || 0);
  const spare = t.stocks - p.stocks;
  if (!lethal && worth < (spare >= 1 ? 0.2 : 0.3)) return null;
  const risk = l => foes.filter(f => f.lane === l).length * 2 + foes.filter(f => Math.abs(f.lane - l) === 1).length + (m.sides[t.seat][l].ground?.k === 'burning' ? 2 : 0) + (m.sides[t.seat][l].trap?.seat === t.seat ? 9 : 0);
  return [...p.lanes].sort((a, b) => risk(a) - risk(b))[0];
}

function value(m, seat) {
  if (m.phase === 'over') return m.winner === seat ? 1e6 : m.winner === null ? 0 : -1e6;
  let v = 0;
  for (const u of m.units) {
    const s = u.seat === seat ? 1 : -1; if (u.ko) continue;
    if (u.clone) { v += s * 9; continue; }
    v += s * (45 + 100 * u.hp / u.max + u.chakra * 0.16 + u.stocks * 7);
    v += s * ((u.st.counter ? 4 : 0) + (u.st.mist ? 6 : 0) + (u.st.hundred ? 14 : 0));
    // Lingering trouble for whoever moves next
    v -= s * ((u.heldBy ? 30 : u.st.held ? 16 : 0) + (u.st.trapped === 2 ? 34 : u.st.trapped ? 20 : 0) + (u.st.rooted ? 8 : 0) + (u.st.slowed ? 4 : 0) + (u.st.dazed ? 6 : 0) + (u.st.spent ? 22 : 0));
    if (u.lane !== null) {
      const g = m.sides[u.seat][u.lane].ground; if (g?.k === 'burning') v -= s * 5; if (g?.k === 'sand') v -= s * 3;
      const near = E.fielded(m, E.other(u.seat)).filter(f => !f.clone && E.canAct(f) && Math.abs(f.lane - u.lane) <= moveRange(f.speed)).length;
      v -= s * near * (u.hp / u.max < 0.35 ? 9 : 3) * (s === 1 ? 1 : 0.6);
    }
  }
  for (const l of E.openLanes(m)) if (m.sides[E.other(seat)][l].trap?.seat === seat) v += 7;
  return v;
}

export function tryOrders(m, seat, orders) {
  const c = simCopy(m, seat);
  try { E.lockIn(c, seat, orders); while (c.prompt) E.answerSub(c, c.prompt.seat, decideSub(c)); } catch { return -Infinity; }
  return value(c, seat);
}

/** Fills in a random legal action for each shinobi that lacks one. */
function randomActs(m, seat, o, r) {
  const f = E.planField(m, seat, o); if (f.error) return null;
  for (const id of Object.keys(f.pos)) {
    if (o.join[id] || o.act[id]) continue;
    const u = E.get(m, id), can = E.KINDS.filter(k => !E.actProblem(m, f, u, k)); if (!can.length) continue;
    const mate = f.mates[id] && E.get(m, f.mates[id]);
    // Prefer something that hits somebody
    const all = can.flatMap(k => { const a = E.actionOf(m, u, k, mate); return E.targetsOf(m, u, a, f.pos[id], f.pos).map(t => ({ k, t, hit: E.hitLanes(m, a, f.pos[id], t).some(x => E.unitAt(m, E.other(seat), x.lane)) || a.clone || a.trap || a.heal || a.healPct })); });
    const good = all.filter(x => x.hit), x = pick(good.length && r() < 0.85 ? good : all, r);
    o.act[id] = { kind: x.k, target: x.t };
  }
  return o;
}
function randomOrders(m, seat, r) {
  const o = E.emptyOrders(), mine = E.fielded(m, seat), enter = E.mustEnter(m, seat), res = E.reserve(m, seat);
  for (const u of mine) if ((u.st.trapped === 1 || u.st.trapped === 3) && r() < 0.8) {
    const by = [u, ...mine.filter(x => u.st.trapped === 1 && !x.clone && !x.st.trapped && Math.abs(x.lane - u.lane) === 1)].filter(x => x.chakra >= RULES.breakCost + 0);
    if (by.length) o.break.push({ of: u.uid, by: pick(by, r).uid });
  }
  for (const u of mine) if (BY_ID[u.id].passive.id === 'weights' && !u.clone && !u.used.weights && r() < 0.2) o.weights.push(u.uid);
  if (res && !enter && r() < 0.12) { const out = pick(mine.filter(u => !u.clone), r); if (out) o.swap = out.uid; }
  const lanes = E.openLanes(m);
  for (const u of shuffle(mine, r)) {
    if (o.swap === u.uid || r() < 0.3) continue;
    const n = E.moveOf(m, u, o.weights.includes(u.uid) ? 150 : u.speed), opts = lanes.filter(l => Math.abs(l - u.lane) <= n);
    if (opts.length) o.place[u.uid] = pick(opts, r);
  }
  if (enter) o.place[enter.uid] = pick(lanes, r);
  if (r() < 0.3) { const [a, b] = shuffle(mine.filter(u => !u.fresh && u.uid !== o.swap && u.of !== o.swap), r); if (a && b) { delete o.place[a.uid]; o.join[a.uid] = b.uid; } }
  return randomActs(m, seat, o, r);
}
function tweak(m, seat, o, r) {
  const n = structuredClone(o), ids = Object.keys(n.act); if (!ids.length) return null;
  const id = pick(ids, r); delete n.act[id];
  if (r() < 0.5) { const u = E.get(m, id), opts = u.lane === null ? E.openLanes(m) : E.openLanes(m).filter(l => Math.abs(l - u.lane) <= E.moveOf(m, u)); if (opts.length && n.swap !== id) n.place[id] = pick(opts, r); }
  return randomActs(m, seat, n, r);
}

export function decideTurn(m, seat, { tries = 220, tweaks = 90, rng = Math.random } = {}) {
  let best = E.emptyOrders(), top = tryOrders(m, seat, best);
  const consider = o => { if (!o) return; const v = tryOrders(m, seat, o) + rng(); if (v > top) { top = v; best = o; } };
  for (let i = 0; i < tries; i++) consider(randomOrders(m, seat, rng));
  for (let i = 0; i < tweaks; i++) consider(tweak(m, seat, best, rng));
  return best;
}
