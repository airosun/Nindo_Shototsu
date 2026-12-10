// Match state and rules. Phase 2: deployment, movement, alternating single-unit phases, End Action, turn limit.
import { readFileSync } from 'node:fs';
import { loadMap, reachable, attackTiles, key, MOVE_TYPES } from './grid.js';
import { simulate, distance } from './combat.js';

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
        style: s.style, nature: s.nature,
        hp: s.hp, maxHp: s.hp, atk: s.atk, spd: s.spd, def: s.def, res: s.res,
        r, c, acted: false, leader: i === 0,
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
    const foes = alive(m, 1 - seat);
    for (const k of reachable(m.map, m.units, u).keys()) {
      const [r, c] = k.split(',').map(Number);
      out.push({ type: 'move', uid: u.uid, r, c });
      for (const f of foes) if (distance({ r, c }, f) === u.range) out.push({ type: 'move', uid: u.uid, r, c, attack: f.uid });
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
    let foe = null;
    if (intent.attack) {
      foe = m.units.find(x => x.uid === intent.attack);
      if (!foe || foe.seat === seat || foe.hp <= 0) throw new Error('That is not an enemy you can attack.');
      if (distance({ r, c }, foe) !== u.range) throw new Error(`${foe.name} is out of ${u.name}'s range from there.`);
    }
    const stayed = u.r === r && u.c === c;
    u.r = r; u.c = c; u.acted = true;
    if (!stayed) m.log.push(`${who(seat)}: ${u.name} moves to #${r},${c}#.`);
    if (foe) resolveCombat(m, u, foe);
    else if (stayed) m.log.push(`${who(seat)}: ${u.name} waits.`);
    if (checkWipe(m)) return;
  } else if (intent?.type === 'endAction') {
    for (const u of alive(m, seat)) u.acted = true;
    m.log.push(`${who(seat)} ends their action.`);
  } else {
    throw new Error('Unknown action.');
  }
  advance(m);
}

function resolveCombat(m, u, foe) {
  const res = simulate(u, foe);
  const parts = res.strikes.map(st => (st.by === 'a' ? `${u.name} hits for ${st.dmg}` : `${foe.name} counters for ${st.dmg}`));
  m.log.push(`@${u.seat}: ${u.name} attacks ${foe.name}. ${parts.join(', ')}.`);
  u.hp = res.attacker.hpAfter;
  foe.hp = res.defender.hpAfter;
  for (const x of [foe, u]) {
    if (x.hp > 0) continue;
    const pts = x.leader ? 2 : 1;
    m.score[1 - x.seat].ko += pts;
    m.log.push(`${x.name}${x.leader ? ' (Cell Leader)' : ''} is KO'd! @${1 - x.seat} +${pts} KO point${pts > 1 ? 's' : ''}.`);
  }
  m.lastCombat = { attacker: u.uid, defender: foe.uid, strikes: res.strikes, seq: (m.lastCombat?.seq || 0) + 1 };
}

/** Instant win when a cell is wiped out. */
function checkWipe(m) {
  const down = [0, 1].filter(s => alive(m, s).length === 0);
  if (!down.length) return false;
  m.phase = 'over';
  m.endReason = 'wipe';
  m.winner = down.length === 2 ? null : 1 - down[0];
  m.log.push(m.winner === null ? 'Both cells are wiped out: draw.' : `@${m.winner} wipes out the enemy cell and wins!`);
  return true;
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
  // HP left as a share of the cell's total max HP, so a bulkier cell doesn't win just for being bigger.
  const hpShare = s => {
    const cell = m.units.filter(u => u.seat === s);
    return cell.reduce((n, u) => n + Math.max(0, u.hp), 0) / cell.reduce((n, u) => n + u.maxHp, 0);
  };
  const checks = [s => m.score[s].intel, s => m.score[s].ko, leaderUp, hpShare];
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
  // Every living unit's move tiles and threat range (for range previews and the danger zone).
  const reach = {};
  for (const u of m.units.filter(x => x.hp > 0)) {
    const moves = [...reachable(m.map, m.units, u).keys()];
    reach[u.uid] = { moves, threat: [...attackTiles(m.map, moves, u.range)] };
  }
  // For the active seat: which enemies each ready unit can attack, from which tiles, and the forecast.
  const options = {};
  if (m.phase === 'battle' && m.activeSeat === seat) {
    for (const u of alive(m, seat)) {
      if (u.acted) continue;
      const targets = {};
      for (const f of alive(m, enemy)) {
        const from = reach[u.uid].moves.filter(k => {
          const [r, c] = k.split(',').map(Number);
          return distance({ r, c }, f) === u.range;
        });
        if (from.length) targets[f.uid] = { from, forecast: simulate(u, f, { r: f.r + u.range, c: f.c }) };
      }
      options[u.uid] = { moves: reach[u.uid].moves, targets };
    }
  }
  return {
    phase: m.phase, map: m.map, turn: m.turn, maxTurns: m.maxTurns,
    activeSeat: m.activeSeat, units: m.units, options, reach, lastCombat: m.lastCombat || null,
    intel: { own: ownIntel, enemy: enemyIntel },
    score: m.score, log: m.log.slice(-30), winner: m.winner, endReason: m.endReason,
  };
}
