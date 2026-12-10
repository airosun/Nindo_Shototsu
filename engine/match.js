// Match state. Phase 1 sets up the board and the hidden-information view; rules arrive in later phases.
import { loadMap } from './grid.js';

export const RULES = {
  maxTurns: 7,
  cellSize: 4,
  realScrolls: 3,
  decoys: 1,
};

export function createMatch({ mapId, firstSeat = Math.random() < 0.5 ? 0 : 1 } = {}) {
  return {
    phase: 'setup', // setup → battle → over (setup = hiding Intel, from phase 4)
    map: loadMap(mapId),
    turn: 1,
    maxTurns: RULES.maxTurns,
    firstSeat,
    activeSeat: firstSeat,
    units: [], // filled in phase 2
    intel: [[], []], // per seat: { r, c, decoy, revealed, collected }
    score: [{ intel: 0, ko: 0 }, { intel: 0, ko: 0 }],
    log: [],
    winner: null,
  };
}

/**
 * What one seat is allowed to see. The other side's Intel is left out unless it has been
 * revealed, and a revealed decoy looks the same as a real scroll until it's collected.
 */
export function matchView(match, seat) {
  const enemy = 1 - seat;
  const ownIntel = match.intel[seat].map(i => ({ ...i }));
  const enemyIntel = match.intel[enemy]
    .filter(i => i.revealed || i.collected)
    .map(i => ({ r: i.r, c: i.c, revealed: true, collected: i.collected, ...(i.collected ? { decoy: i.decoy } : {}) }));
  return {
    phase: match.phase,
    map: match.map,
    turn: match.turn,
    maxTurns: match.maxTurns,
    activeSeat: match.activeSeat,
    units: match.units,
    intel: { own: ownIntel, enemy: enemyIntel },
    score: match.score,
    log: match.log.slice(-30),
    winner: match.winner,
  };
}
