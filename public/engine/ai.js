// Nindō Shōtotsu — CPU opponent. Heuristic: score every (move, action) pair against where the
// opponent is likely to stand, avoid lit Charged zones, then pick from the best few with some noise.
import { actionOptions, legalMoves, opp, dist, positionHidden, calcDamage, flickerTiles } from './engine.js';
import { jutsuInfo, JUTSU } from './data.js';

const same = (a, b) => a.r === b.r && a.c === b.c;

function rnd(seedObj) { seedObj.s = (seedObj.s * 1103515245 + 12345) >>> 0; return seedObj.s / 4294967296; }

export function cpuPlan(state, pid) {
  return state.phase === 'setup' ? cpuSetup(state, pid) : cpuAction(state, pid);
}

/** Phase 1: pick a tile (in reach of our best attacks, out of lit Charged zones and visible traps) and maybe a setup. */
function cpuSetup(state, pid) {
  const me = state.players[pid], foe = opp(state, me);
  const seed = { s: (state.seq * 7919 + pid * 104729 + state.turn) >>> 0 };
  const hidden = positionHidden(state, foe.id, me.id);
  const foeTiles = predictTiles(state, foe, hidden);
  const threats = state.charged.filter(c => c.owner === foe.id);
  const openGate = me.shinobi === 'lee' && me.path === 'gates' && me.sig.gates < 6 && (me.sig.gates < 3 || me.hp > 50) && rnd(seed) < 0.75;
  const moves = legalMoves(state, pid, { openGate });
  const attacks = actionOptions(state, pid, { phase: 'action' }).filter(o => !o.disabled && o.id !== 'awaken' && !isUtil(jutsuInfo(o.id.replace('copy:', ''))));
  const setups = actionOptions(state, pid, { phase: 'setup', openGate }).filter(o => !o.disabled);
  const knownTraps = state.objects.filter(o => o.side === me.id && o.owner !== me.id && !o.hidden);
  let best = null, bs = -1e9;
  for (const mv of moves) {
    let score = rnd(seed) * 5;
    if (threats.some(t => t.zone.some(z => same(z, mv)))) score -= 30;
    if (knownTraps.some(t => same(t, mv))) score -= 15;
    let reach = 0;
    for (const o of attacks) {
      const j = jutsuInfo(o.id.replace('copy:', ''));
      let exp = 0;
      for (const { t, w } of foeTiles) if (roughHit(state, { ...me, pos: mv }, { ...foe, pos: t }, j, t)) exp += w * (j.dmg || 6);
      reach = Math.max(reach, exp);
    }
    score += reach * 0.6;
    if (score > bs) { bs = score; best = mv; }
  }
  // setup: best-scoring option if it's worth an action slot
  let setup = null, ss = 7;
  for (const o of setups) {
    const targets = o.target ? targetCandidates(foeTiles) : [null];
    for (const tgt of targets) {
      const sc = o.id === 'awaken' ? 40 : scoreAction(state, me, foe, best, o, tgt, foeTiles, seed) + rnd(seed) * 3;
      if (sc > ss) { ss = sc; setup = { id: o.id, target: tgt }; }
    }
  }
  return { move: best || me.pos, action: setup, openGate };
}

/** Phase 2: positions are known — pick the best attack, Charged jutsu or defensive option. */
function cpuAction(state, pid) {
  const me = state.players[pid], foe = opp(state, me);
  const seed = { s: (state.seq * 6007 + pid * 7919 + state.turn) >>> 0 };
  const hidden = positionHidden(state, foe.id, me.id);
  const foeTiles = hidden ? predictTiles(state, foe, true) : [{ t: { ...foe.pos }, w: 1 }];
  const options = actionOptions(state, pid).filter(o => !o.disabled);
  const best = [];
  for (const o of options) {
    const targets = o.target === 'ownTile' ? [safestTile(state, me, foe)] : o.target ? targetCandidates(foeTiles) : [null];
    for (const tgt of targets) best.push({ score: scoreAction(state, me, foe, me.pos, o, tgt, foeTiles, seed) + rnd(seed) * 4, action: { id: o.id, target: tgt } });
  }
  // a big hit is coming? Guard is worth more
  const g = best.find(b => b.action.id === 'guard');
  if (g && foe.chakra >= 4 && me.hp < 35) g.score += 4;
  best.sort((a, b) => b.score - a.score);
  const top = best.slice(0, 3);
  const choice = top[Math.floor(rnd(seed) * top.length * 0.7)] || top[0];
  return { action: choice ? choice.action : { id: 'guard' } };
}

function safestTile(state, me, foe) {
  const tiles = flickerTiles(state, me);
  if (!tiles.length) return { ...me.pos };
  const score = t => (t.r !== foe.pos.r ? 2 : 0) + (state.objects.some(o => o.side === me.id && o.owner !== me.id && !o.hidden && o.r === t.r && o.c === t.c) ? -5 : 0) + Math.random();
  return [...tiles].sort((a, b) => score(b) - score(a))[0];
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
      case 'guard': s = 1.5 + (me.hp < 35 ? 3 : 0); break;
      case 'charge': s = me.chakra <= 2 ? 11 : me.chakra <= 4 ? 5 : 0; break;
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
      case 'flicker': {
        // worth it when the foe can land a big aimed hit on our current tile
        let threat = 0;
        for (const fo of actionOptions(state, foe.id, { phase: 'action' })) {
          if (fo.disabled || !fo.target || fo.target === 'ownTile') continue;
          const fj = jutsuInfo(fo.id.replace('copy:', ''));
          if (fj.charged) continue;
          threat = Math.max(threat, fj.id === 'sandBurial' && me.st.boundNow ? 28 : fj.id === 'neckBind' && (me.st.caught || me.st.boundNow) ? 22 : fj.dmg || 0);
        }
        s = threat * 0.55;
        break;
      }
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
