// CPU opponent. It sits in a room seat and sends the same intents a player would.
// v2 (phase 3): scores every legal move. It prefers attacks with the best forecast (KOs above all,
// especially the Cell Leader), avoids bad trades, and otherwise closes in while staying out of danger.
import { legalMoves } from './match.js';
import { simulate, distance, hitDamage } from './combat.js';
import { reachable, attackTiles, key } from './grid.js';

export const CPU_NAMES = ['Kabuto', 'Yamato', 'Iruka', 'Shizune', 'Genma', 'Anko'];

/** For each tile, the biggest hit (times hits) any enemy could land on `u` there next phase. */
function threatMap(match, u) {
  const out = new Map();
  for (const f of match.units) {
    if (f.hp <= 0 || f.seat === u.seat) continue;
    const moves = [...reachable(match.map, match.units.filter(x => x !== u), f).keys()];
    const one = hitDamage(f, u).dmg;
    for (const k of attackTiles(match.map, moves, f.range)) out.set(k, Math.max(out.get(k) || 0, one * 2));
  }
  return out;
}

export function scoreMove(match, intent, threatCache = new Map()) {
  const u = match.units.find(x => x.uid === intent.uid);
  if (!threatCache.has(u.uid)) threatCache.set(u.uid, threatMap(match, u));
  const danger = threatCache.get(u.uid).get(key(intent.r, intent.c)) || 0;
  let score = 0;
  let hpAfter = u.hp;
  if (intent.attack) {
    const foe = match.units.find(x => x.uid === intent.attack);
    const res = simulate(u, foe, { r: intent.r, c: intent.c });
    const dealt = foe.hp - res.defender.hpAfter;
    const taken = u.hp - res.attacker.hpAfter;
    hpAfter = res.attacker.hpAfter;
    score += dealt * 1.2 - taken * 0.9 + 15;
    if (res.defender.hpAfter === 0) score += 40 + (foe.leader ? 25 : 0);
    if (res.attacker.hpAfter === 0) score -= 60 + (u.leader ? 40 : 0);
  } else {
    const foes = match.units.filter(x => x.hp > 0 && x.seat !== u.seat);
    const near = Math.min(...foes.map(f => distance({ r: intent.r, c: intent.c }, f)));
    const before = Math.min(...foes.map(f => distance(u, f)));
    score += (before - near) * 3; // closing in is good
  }
  // Ending in reach of enemies costs roughly what they could deal; worse if it would be lethal.
  if (hpAfter > 0 && danger) score -= danger >= hpAfter ? 25 + (u.leader ? 20 : 0) : danger * 0.1;
  return score;
}

export function createCpu(seat, rng = Math.random) {
  return {
    seat,
    name: `${CPU_NAMES[Math.floor(rng() * CPU_NAMES.length)]} (CPU)`,
    /** Lobby decisions; returns an intent or null. */
    decideLobby(view) {
      if (view.status === 'waiting' && !view.seats[seat]?.ready) return { type: 'ready' };
      return null;
    },
    /** Battle decisions from the full match (the server's copy); returns an intent or null. */
    decideMatch(match) {
      const options = legalMoves(match, seat).filter(o => o.type === 'move');
      if (!options.length) return legalMoves(match, seat).length ? { type: 'endAction' } : null;
      const cache = new Map();
      let best = null, bestScore = -Infinity;
      for (const o of options) {
        const s = scoreMove(match, o, cache) + rng() * 0.5; // small noise breaks ties
        if (s > bestScore) { best = o; bestScore = s; }
      }
      return best;
    },
  };
}
