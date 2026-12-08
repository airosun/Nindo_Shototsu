// Nindō Shōtotsu — CPU opponent. Heuristic: score every (move, action) pair against where the
// opponent is likely to stand, avoid lit Charged zones, then pick from the best few with some noise.
import { actionOptions, legalMoves, opp, dist, positionHidden, canRead, reactionOptions, calcDamage } from './engine.js';
import { jutsuInfo, JUTSU } from './data.js';

const same = (a, b) => a.r === b.r && a.c === b.c;

function rnd(seedObj) { seedObj.s = (seedObj.s * 1103515245 + 12345) >>> 0; return seedObj.s / 4294967296; }

export function cpuPlan(state, pid) {
  const me = state.players[pid], foe = opp(state, me);
  const seed = { s: (state.seq * 7919 + pid * 104729 + state.turn) >>> 0 };
  const hidden = positionHidden(state, foe.id, me.id);
  // where might the foe stand after moving? weight: stay 0.4, neighbours share the rest
  const foeTiles = predictTiles(state, foe, hidden);
  const threats = state.charged.filter(c => c.owner === foe.id);
  const moves = legalMoves(state, pid);

  if (canRead(me) && rnd(seed) < 0.35) {
    return { move: bestSafeMove(state, me, foe, moves, threats, foeTiles, seed), read: true };
  }
  const openGate = me.shinobi === 'lee' && me.path === 'gates' && me.sig.gates < 6 && (me.sig.gates < 3 || me.hp > 50) && rnd(seed) < 0.75;
  const options = actionOptions(state, pid, { openGate }).filter(o => !o.disabled);

  const attacks = options.filter(o => o.id !== 'awaken' && !isUtil(jutsuInfo(o.id.replace('copy:', ''))));
  let best = [];
  for (const mv of moves) {
    const danger = threats.some(t => t.zone.some(z => same(z, mv))) ? 30 : 0;
    // positioning: how good is this tile for attacking next turn if the foe stays put?
    let reach = 0;
    for (const o of attacks) {
      const j = jutsuInfo(o.id.replace('copy:', ''));
      if (j.charged) continue;
      if (roughHit(state, { ...me, pos: mv }, foe, j, foe.pos)) reach = Math.max(reach, j.dmg || 6);
    }
    for (const o of options) {
      const targets = o.target ? targetCandidates(foeTiles) : [null];
      for (const tgt of targets) {
        const score = scoreAction(state, me, foe, mv, o, tgt, foeTiles, seed) - danger + reach * 0.35 + rnd(seed) * 4;
        best.push({ score, plan: { move: mv, action: { id: o.id, target: tgt }, openGate } });
      }
    }
  }
  best.sort((a, b) => b.score - a.score);
  const top = best.slice(0, 3);
  const choice = top[Math.floor(rnd(seed) * top.length * 0.7)] || top[0];
  return choice ? choice.plan : { move: me.pos, action: { id: 'guard' } };
}

function isUtil(j) { return j.type === 'util' && j.pattern !== 'backcol' || (j.type === 'tool' && (j.pattern === 'self' || j.pattern === 'place')); }

function predictTiles(state, foe, hidden) {
  const out = [];
  if (hidden) {
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out.push({ t: { r, c }, w: 1 / 9 });
    return out;
  }
  const ms = legalMoves(state, foe.id);
  for (const t of ms) out.push({ t, w: same(t, foe.pos) ? 0.4 : 0.6 / Math.max(1, ms.length - 1) });
  return out;
}
function targetCandidates(foeTiles) {
  return [...foeTiles].sort((a, b) => b.w - a.w).slice(0, 3).map(x => x.t);
}

function scoreAction(state, me, foe, mv, o, tgt, foeTiles, seed) {
  const j = o.id === 'awaken' ? null : jutsuInfo(o.id.replace('copy:', ''));
  if (o.id === 'awaken') return 40;
  const chakraAfter = me.chakra - o.cost;
  let s = 0;
  if (j.type === 'util' || (j.type === 'tool' && (j.pattern === 'self' || j.pattern === 'place'))) {
    switch (o.id) {
      case 'guard': s = 4 + (me.hp < 40 ? 4 : 0); break;
      case 'charge': s = me.chakra <= 3 ? 14 : 2; break;
      case 'multiClone': s = 18 - me.sig.clones.length * 4; break;
      case 'mysticPalm': case 'medkit': s = me.hp < me.maxHp - 20 ? 18 : 0; break;
      case 'sandArmor': s = me.sig.sand < 4 ? 12 : 3; break;
      case 'layPlan': s = 12 - state.objects.filter(x => x.kind === 'shadow' && x.owner === me.id).length * 5; break;
      case 'c1Birds': case 'c1Spiders': s = 13 - state.objects.filter(x => x.kind === 'clay' && x.owner === me.id).length * 3; break;
      case 'pill': s = me.chakra <= 4 ? 13 : 0; break;
      case 'tag': s = 8; break;
      case 'smoke': case 'hiddenMist': s = 7; break;
      case 'thirdEye': s = 3; break;
      case 'mudWall': s = 5; break;
      case 'clayClone': s = dist(mv, foe.pos) <= 3 ? 8 : 2; break;
      case 'dropWeights': s = 10; break;
      case 'genRelease': s = me.st.burn || me.st.scalpel ? 10 : 0; break;
      case 'thinkingPose': s = me.chakra <= 4 ? 12 : 3; break;
      case 'sweep': {
        const near = t => Math.abs(t.r - mv.r) + Math.abs(t.c - mv.c) <= 1;
        const traps = state.objects.filter(x => x.side === me.id && x.owner !== me.id && !x.hidden && near(x)).length;
        let terr = 0;
        for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) { const cell = state.terrain[me.id][r][c]; if (cell && cell.type !== 'sand' && near({ r, c })) terr++; }
        s = traps * 8 + terr * 4 + (state.objects.some(x => x.side === me.id && x.owner !== me.id && x.hidden) ? 3 : 0);
        break;
      }
      default: s = 2;
    }
    return s + (chakraAfter < 2 ? -3 : 0);
  }
  // attacks: expected damage over predicted foe tiles (ignores the clash coin-flip)
  const fake = { ...me, pos: mv, sig: me.sig };
  let exp = 0;
  for (const { t, w } of foeTiles) {
    const f = { ...foe, pos: t };
    if (!roughHit(state, fake, f, j, tgt)) continue;
    let dmg = j.dmg || 0;
    try { dmg = calcDamage({ ...state, rng: 1 }, fake, f, j, {}); } catch { /* keep base */ }
    if (j.id === 'katsu') dmg = 10;
    if (['sandCoffin', 'shadowPossession', 'wire', 'ninken', 'flashTag', 'sharinganGenjutsu'].includes(o.id)) dmg += 9;
    exp += w * dmg;
  }
  if (j.charged) exp *= 0.55; // telegraphed
  return exp - o.cost * 0.4 + (chakraAfter < 0 ? -50 : 0);
}

function roughHit(state, a, d, j, tgt) {
  const dd = dist(a.pos, d.pos);
  const rowNear = Math.abs(a.pos.r - d.pos.r) <= 1;
  switch (j.pattern) {
    case 'close': return a.pos.c === 2 && d.pos.c === 2 && rowNear;
    case 'closecross': return a.pos.c === 2 && Math.abs(a.pos.r - d.pos.r) + (2 - d.pos.c) <= 1;
    case 'dash': return rowNear && 6 - 2 - d.pos.c <= (j.reach || 3) && !(d.shinobi === 'deidara' && d.pos.c === 0);
    case 'row': return a.pos.r === d.pos.r && (!j.range || (dd >= j.range[0] && dd <= j.range[1]));
    case 'tile': return tgt && same(tgt, d.pos);
    case 'cross': return tgt && Math.abs(tgt.r - d.pos.r) + Math.abs(tgt.c - d.pos.c) <= 1;
    case 'area': return true;
    case 'frontcol': return d.pos.c === 2 && (!j.needFront || a.pos.c === 2);
    case 'backcol': return d.pos.c === 0;
    case 'ambush': return a.sig.clones.some(c => c.r === d.pos.r);
    case 'charges': return state.objects.some(o => o.kind === 'clay' && o.owner === a.id && Math.abs(o.r - d.pos.r) + Math.abs(o.c - d.pos.c) <= 1);
    default: return false;
  }
}

function bestSafeMove(state, me, foe, moves, threats, foeTiles, seed) {
  const safe = moves.filter(m => !threats.some(t => t.zone.some(z => same(z, m))));
  const pool = safe.length ? safe : moves;
  return pool[Math.floor(rnd(seed) * pool.length)];
}

export function cpuRead(state, pid) {
  const me = state.players[pid], foe = opp(state, me);
  const opts = actionOptions(state, pid).filter(o => !o.disabled);
  let best = null, bs = -1e9;
  for (const o of opts) {
    const s = scoreAction(state, me, foe, me.pos, o, foe.pos, [{ t: foe.pos, w: 1 }], { s: 1 });
    if (s > bs) { bs = s; best = o; }
  }
  return { action: best ? { id: best.id, target: best.target ? { ...foe.pos } : null } : { id: 'guard' } };
}

export function cpuReact(state, pid) {
  const pr = state.prompt, me = state.players[pid];
  const opts = pr.options;
  if (!opts.length) return { use: null };
  const free = opts.find(o => o.id === 'kamui' || o.id === 'cloneSwap');
  if (free && pr.amount >= 6) return { use: free.id };
  const stock = opts.find(o => o.id === 'stock');
  if (!stock) return { use: null };
  if (pr.amount >= me.hp) return { use: 'stock' };
  if (pr.amount >= 20) return { use: 'stock' };
  if (pr.amount >= 14 && me.subs >= 2) return { use: 'stock' };
  if (pr.amount >= 10 && me.subs === 3 && me.hp < 60) return { use: 'stock' };
  return { use: null };
}
