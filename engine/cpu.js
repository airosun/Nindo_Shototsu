// CPU opponent. It sits in a room seat and sends the same intents a player would.
// v3 (phase 4–5): picks a random legal team, then scores every legal move. Attacks with the best forecast (KOs above all, especially
// the Cell Leader), collects revealed enemy scrolls, searches the enemy Intel zone, guards its own
// revealed scrolls, and avoids lethal danger. It only uses what its own seat can see: it never
// knows where hidden enemy scrolls are or which revealed ones are decoys.
import { legalMoves, randomPlacement, hideableTiles, ROSTER_LIST, LEADER_SKILLS, deployTiles, formationProblem } from './match.js';
import { rowFromBack, isFrontLine } from './grid.js';
import { simulate, distance, hitDamage } from './combat.js';
import { reachable, attackTiles, key } from './grid.js';

export const CPU_NAMES = ['Kabuto', 'Yamato', 'Iruka', 'Shizune', 'Genma', 'Anko'];

/** For each tile, the biggest hit (times hits) any enemy could land on `u` there next phase. */
function threatMap(match, u) {
  const out = new Map();
  for (const f of match.units) {
    if (f.hp <= 0 || f.seat === u.seat) continue;
    const moves = [...reachable(match.map, match.units.filter(x => x !== u), f).keys()];
    const one = hitDamage(f, u, match.units).dmg;
    for (const k of attackTiles(match.map, moves, f.range)) out.set(k, Math.max(out.get(k) || 0, one * 2));
  }
  return out;
}

/** Public knowledge about Intel for the CPU's seat, worked out once per decision. */
function intelContext(match, seat) {
  const searched = new Set(match.searched[seat]);
  const unsearched = hideableTiles(match, 1 - seat).filter(k => !searched.has(k)).map(k => k.split(',').map(Number));
  const enemyScrolls = match.intel[1 - seat].filter(x => x.revealed && !x.collected); // decoy flag NOT used
  const ownExposed = match.intel[seat].filter(x => x.revealed && !x.collected && !x.decoy);
  const foes = match.units.filter(x => x.hp > 0 && x.seat !== seat);
  const threatened = ownExposed.filter(x => foes.some(f => reachable(match.map, match.units, f).has(key(x.r, x.c))));
  return { unsearched, enemyScrolls, ownExposed, threatened };
}

export function scoreMove(match, intent, threatCache = new Map(), ctx = intelContext(match, match.activeSeat)) {
  const u = match.units.find(x => x.uid === intent.uid);
  if (!threatCache.has(u.uid)) threatCache.set(u.uid, threatMap(match, u));
  const danger = threatCache.get(u.uid).get(key(intent.r, intent.c)) || 0;
  let score = 0;
  let hpAfter = u.hp;
  if (intent.attack) {
    const foe = match.units.find(x => x.uid === intent.attack);
    const res = simulate(u, foe, { r: intent.r, c: intent.c }, match.units);
    const dealt = foe.hp - res.defender.hpAfter;
    const taken = u.hp - res.attacker.hpAfter;
    hpAfter = res.attacker.hpAfter;
    score += dealt * 1.2 - taken * 0.9 + 15;
    if (res.defender.hpAfter === 0) score += 40 + (foe.leader ? 25 : 0);
    if (res.attacker.hpAfter === 0) score -= 60 + (u.leader ? 40 : 0);
    // Stopping a raider near our exposed Intel is worth extra.
    if (ctx.ownExposed.some(x => distance(x, foe) <= 2)) score += 12;
  } else if (!intent.collect) {
    // Close in on the nearest goal: an enemy, a revealed enemy scroll, or unsearched enemy ground.
    const goals = [
      ...match.units.filter(x => x.hp > 0 && x.seat !== u.seat),
      ...ctx.enemyScrolls,
      ...ctx.unsearched.map(([r, c]) => ({ r, c })),
    ];
    if (goals.length) {
      const near = Math.min(...goals.map(g => distance({ r: intent.r, c: intent.c }, g)));
      const before = Math.min(...goals.map(g => distance(u, g)));
      score += (before - near) * 3;
    }
  }
  if (intent.collect) score += 55; // could be a decoy, but the CPU can't know
  if (intent.support) {
    const a = match.units.find(x => x.uid === intent.support);
    if (u.support.type === 'heal') score += Math.min(u.support.amount, a.maxHp - a.hp) * 1.3;
    else if (u.support.type === 'rally') score += a.acted ? 0 : 6;
  }
  // Searching: unchecked enemy hiding spots this move would check.
  const rad = u.sensor ? 2 : 1;
  score += 4 * ctx.unsearched.filter(([r, c]) => Math.abs(r - intent.r) + Math.abs(c - intent.c) <= rad).length;
  // Guarding: standing on our own revealed scroll that an enemy could reach blocks it.
  if (ctx.threatened.some(x => x.r === intent.r && x.c === intent.c)) score += 14;
  // Ending in reach of enemies costs roughly what they could deal; worse if it would be lethal.
  if (hpAfter > 0 && danger) score -= danger >= hpAfter ? 25 + (u.leader ? 20 : 0) : danger * 0.1;
  return score;
}

/**
 * Formation: close-range shinobi on the front deployment row, ranged ones and the leader
 * behind them, spread toward the middle columns.
 */
export function planFormation(match, seat, rng = Math.random) {
  const cell = match.units.filter(u => u.seat === seat);
  const order = [...cell].sort((a, b) => (a.range - b.range) || (a.leader - b.leader));
  for (let tries = 0; tries < 200; tries++) {
    const taken = new Set();
    const positions = {};
    for (const u of order) {
      const front = u.range === 1 && !u.leader;
      const tiles = deployTiles(match, seat, u).map(k => k.split(',').map(Number)).filter(([r, c]) => !taken.has(`${r},${c}`));
      tiles.sort((a, b) => {
        const rowA = rowFromBack(a[0], seat, match.map.rows), rowB = rowFromBack(b[0], seat, match.map.rows);
        const pref = (row, c) => (front ? -row : row) * 10 + Math.abs(c - 3.5) + rng() * 3;
        return pref(rowA, a[1]) - pref(rowB, b[1]);
      });
      const [r, c] = tiles[0];
      taken.add(`${r},${c}`);
      positions[u.uid] = [r, c];
    }
    if (!formationProblem(match, seat, positions)) return positions;
  }
  return Object.fromEntries(cell.map(u => [u.uid, [u.r, u.c]]));
}

/**
 * Hiding plan: tries random legal placements and keeps the one that tucks real scrolls deep
 * (beyond the one the front line requires) and puts the decoy somewhere tempting up front.
 */
export function planHiding(match, seat, rng = Math.random) {
  let best = null, bestScore = -Infinity;
  for (let i = 0; i < 40; i++) {
    const p = randomPlacement(match, seat, rng);
    let score = rng();
    const real = p.filter(x => !x.decoy);
    const front = real.filter(x => isFrontLine(x.r, seat, match.map.rows)).length;
    score -= (front - 1) * 3;
    for (const x of real) score += 4 - rowFromBack(x.r, seat, match.map.rows);
    const decoy = p.find(x => x.decoy);
    if (isFrontLine(decoy.r, seat, match.map.rows)) score += 2;
    if (match.map.tiles[decoy.r][decoy.c] === '.') score += 1;
    if (score > bestScore) { best = p; bestScore = score; }
  }
  return best;
}

/** A random legal team: at least 1 close-range and 1 ranged shinobi, leader = the bulkiest pick. */
export function pickTeam(rng = Math.random) {
  for (;;) {
    const ids = [...ROSTER_LIST].sort(() => rng() - 0.5).slice(0, 4);
    if (!ids.some(s => s.range === 1) || !ids.some(s => s.range === 2)) continue;
    ids.sort((a, b) => (b.hp + b.def + b.res) - (a.hp + a.def + a.res));
    const skill = LEADER_SKILLS[Math.floor(rng() * LEADER_SKILLS.length)].id;
    return { cell: ids.map(s => s.id), leaderSkill: skill };
  }
}

export function createCpu(seat, rng = Math.random) {
  return {
    seat,
    name: `${CPU_NAMES[Math.floor(rng() * CPU_NAMES.length)]} (CPU)`,
    /** Lobby decisions; returns an intent or null. */
    decideLobby(view) {
      if (view.status === 'waiting' && !view.seats[seat]?.team) return { type: 'team', ...pickTeam(rng) };
      if (view.status === 'waiting' && !view.seats[seat]?.ready) return { type: 'ready' };
      return null;
    },
    /** Battle decisions from the full match (the server's copy); returns an intent or null. */
    decideMatch(match) {
      if (match.phase === 'formation') return match.formed[seat] ? null : { type: 'formation', positions: planFormation(match, seat, rng) };
      if (match.phase === 'setup') return match.hidden[seat] ? null : { type: 'hideIntel', scrolls: planHiding(match, seat, rng) };
      if (legalMoves(match, seat).some(o => o.type === 'feint')) return { type: 'feint' };
      const options = legalMoves(match, seat).filter(o => o.type === 'move');
      if (!options.length) return legalMoves(match, seat).length ? { type: 'endAction' } : null;
      const cache = new Map();
      const ctx = intelContext(match, seat);
      let best = null, bestScore = -Infinity;
      for (const o of options) {
        const s = scoreMove(match, o, cache, ctx) + rng() * 0.5; // small noise breaks ties
        if (s > bestScore) { best = o; bestScore = s; }
      }
      return best;
    },
  };
}
