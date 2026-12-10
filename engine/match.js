// Match state and rules. Phase 2: deployment, movement, alternating single-unit phases, End Action, turn limit.
import { readFileSync } from 'node:fs';
import { loadMap, reachable, attackTiles, key, MOVE_TYPES } from './grid.js';

const ROSTER = JSON.parse(readFileSync(new URL('../data/shinobi.json', import.meta.url), 'utf8'));
const BY_ID = new Map(ROSTER.shinobi.map(s => [s.id, s]));

export const RULES = { maxTurns: 7, cellSize: 4, realScrolls: 3, decoys: 1 };

// Seat 0's starting tiles (bottom); seat 1 gets the same tiles rotated 180°.
const DEPLOY_SEAT0 = [[9, 2], [9, 5], [8, 3], [8, 4]];

const COLS = 'ABCDEFGH';
/** Tile name from a seat's own view: columns A–H left to right, rows 1–10 from their back edge. */
export function tileName(r, c, seat) {
  return seat === 0 ? `${COLS[c]}${10 - r}` : `${COLS[7 - c]}${r + 1}`;
}

export function createMatch({ mapId, cells = ROSTER.placeholderCells, firstSeat = Math.random() < 0.5 ? 0 : 1 } = {}) {
  const map = loadMap(mapId);
  const units = [];
  cells.forEach((cell, seat) => {
    cell.forEach((id, i) => {
      const s = BY_ID.get(id);
      if (!s) throw new Error(`Unknown shinobi: ${id}`);
      const [r0, c0] = DEPLOY_SEAT0[i];
      const [r, c] = seat === 0 ? [r0, c0] : [map.rows - 1 - r0, map.cols - 1 - c0];
      units.push({
        uid: `${seat}-${id}`, id, seat, name: s.name, sprite: s.sprite,
        moveType: s.moveType, move: MOVE_TYPES[s.moveType].move, range: s.range,
        hp: s.hp, maxHp: s.hp, r, c, acted: false, leader: i === 0,
      });
    });
  });
  return {
    phase: 'battle', // setup (Intel hiding) is added in phase 4
    map, turn: 1, maxTurns: RULES.maxTurns,
    firstSeat, activeSeat: firstSeat,
    units,
    intel: [[], []],
    score: [{ intel: 0, ko: 0 }, { intel: 0, ko: 0 }],
    log: [`Turn 1 begins. @${firstSeat} acts first.`],
    winner: null, endReason: null,
  };
}

const alive = (m, seat) => m.units.filter(u => u.seat === seat && u.hp > 0);
const canAct = (m, seat) => alive(m, seat).some(u => !u.acted);

/** Every legal intent for a seat right now (used by the CPU and for validation). */
export function legalMoves(m, seat) {
  if (m.phase !== 'battle' || m.activeSeat !== seat) return [];
  const out = [{ type: 'endAction' }];
  for (const u of alive(m, seat)) {
    if (u.acted) continue;
    for (const k of reachable(m.map, m.units, u).keys()) {
      const [r, c] = k.split(',').map(Number);
      out.push({ type: 'move', uid: u.uid, r, c });
    }
  }
  return out;
}

/** Applies a seat's intent. Throws a readable error if it isn't legal. */
export function applyIntent(m, seat, intent) {
  if (m.phase === 'over') throw new Error('The match is over.');
  if (m.phase !== 'battle') throw new Error('The battle has not started.');
  if (m.activeSeat !== seat) throw new Error("It's not your phase.");
  // Log tokens: @N = seat N's name, #r,c# = a tile; each client fills these in from its own side.
  const who = n => `@${n}`;

  if (intent?.type === 'move') {
    const u = m.units.find(x => x.uid === intent.uid);
    if (!u || u.seat !== seat || u.hp <= 0) throw new Error('That is not one of your shinobi.');
    if (u.acted) throw new Error(`${u.name} has already acted this turn.`);
    const r = Number(intent.r), c = Number(intent.c);
    if (!reachable(m.map, m.units, u).has(key(r, c))) throw new Error(`${u.name} can't reach that tile.`);
    const stayed = u.r === r && u.c === c;
    u.r = r; u.c = c; u.acted = true;
    m.log.push(stayed ? `${who(seat)}: ${u.name} waits.` : `${who(seat)}: ${u.name} moves to #${r},${c}#.`);
  } else if (intent?.type === 'endAction') {
    for (const u of alive(m, seat)) u.acted = true;
    m.log.push(`${who(seat)} ends their action.`);
  } else {
    throw new Error('Unknown action.');
  }
  advance(m);
}

/** Passes play to whoever can act next, ending the turn (and maybe the match) when nobody can. */
function advance(m) {
  const other = 1 - m.activeSeat;
  if (canAct(m, other)) { m.activeSeat = other; return; }
  if (canAct(m, m.activeSeat)) return;
  // Both cells are done: end of turn.
  if (m.turn >= m.maxTurns) return finish(m, 'time');
  m.turn += 1;
  for (const u of m.units) u.acted = false;
  m.activeSeat = m.turn % 2 === 1 ? m.firstSeat : 1 - m.firstSeat;
  m.log.push(`Turn ${m.turn} begins.`);
}

/** Time-out ranking from the design doc: Intel, KO points, leader alive, HP left. */
export function finish(m, reason) {
  m.phase = 'over';
  m.endReason = reason;
  const leaderUp = s => (alive(m, s).some(u => u.leader) ? 1 : 0);
  const hpLeft = s => alive(m, s).reduce((n, u) => n + u.hp, 0);
  const checks = [s => m.score[s].intel, s => m.score[s].ko, leaderUp, hpLeft];
  m.winner = null;
  for (const f of checks) {
    const a = f(0), b = f(1);
    if (a !== b) { m.winner = a > b ? 0 : 1; break; }
  }
  m.log.push(m.winner === null ? 'Time is up: the match is a draw.' : `Time is up: @${m.winner} wins.`);
}

/**
 * What one seat is allowed to see. The other side's Intel is left out unless it has been
 * revealed, and a revealed decoy looks the same as a real scroll until it's collected.
 * Also includes move and attack tiles for the seat's own units that can still act.
 */
export function matchView(m, seat) {
  const enemy = 1 - seat;
  const ownIntel = m.intel[seat].map(i => ({ ...i }));
  const enemyIntel = m.intel[enemy]
    .filter(i => i.revealed || i.collected)
    .map(i => ({ r: i.r, c: i.c, revealed: true, collected: i.collected, ...(i.collected ? { decoy: i.decoy } : {}) }));
  const options = {};
  if (m.phase === 'battle' && m.activeSeat === seat) {
    for (const u of alive(m, seat)) {
      if (u.acted) continue;
      const moves = [...reachable(m.map, m.units, u).keys()];
      const attacks = [...attackTiles(m.map, moves, u.range)].filter(k => !moves.includes(k));
      options[u.uid] = { moves, attacks };
    }
  }
  return {
    phase: m.phase, map: m.map, turn: m.turn, maxTurns: m.maxTurns,
    activeSeat: m.activeSeat, units: m.units, options,
    intel: { own: ownIntel, enemy: enemyIntel },
    score: m.score, log: m.log.slice(-30), winner: m.winner, endReason: m.endReason,
  };
}
