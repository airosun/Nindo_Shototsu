// Match state and rules. Phase 2: deployment, movement, alternating single-unit phases, End Action, turn limit.
import { readFileSync } from 'node:fs';
import { loadMap, reachable, attackTiles, key, MOVE_TYPES, zoneFor, isFrontLine, inBounds } from './grid.js';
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
        sensor: !!s.sensor, r, c, acted: false, leader: i === 0,
      });
    });
  });
  return {
    phase: 'setup', // setup (both players hide Intel) → battle → over
    map, turn: 1, maxTurns: RULES.maxTurns,
    firstSeat, activeSeat: firstSeat,
    units,
    intel: [[], []], // per seat: { r, c, decoy, revealed, collected }
    hidden: [false, false], // has each seat finished hiding its Intel?
    searched: [[], []], // tiles each seat has checked for enemy Intel (public: anything there would be revealed)
    score: [{ intel: 0, ko: 0 }, { intel: 0, ko: 0 }],
    log: ['Both players are hiding their Intel.'],
    winner: null, endReason: null,
  };
}

const alive = (m, seat) => m.units.filter(u => u.seat === seat && u.hp > 0);
const canAct = (m, seat) => alive(m, seat).some(u => !u.acted);

// ---------- Intel ----------
const HIDE_TERRAIN = new Set(['.', 'F', 'G']); // tiles a Standard shinobi can stand on

/** Tiles where a seat may hide scrolls: its Intel zone, on ground a shinobi can stand on. */
export function hideableTiles(m, seat) {
  const out = [];
  for (let r = 0; r < m.map.rows; r++) for (let c = 0; c < m.map.cols; c++) {
    if (zoneFor(r, seat, m.map.rows) === 'intel' && HIDE_TERRAIN.has(m.map.tiles[r][c])) out.push(key(r, c));
  }
  return out;
}

/** Returns a readable problem with a placement, or null if it follows every rule. */
export function placementProblem(m, seat, scrolls) {
  if (!Array.isArray(scrolls)) return 'Place your scrolls first.';
  const real = scrolls.filter(x => !x.decoy), decoys = scrolls.filter(x => x.decoy);
  if (real.length !== RULES.realScrolls || decoys.length !== RULES.decoys) return `Hide ${RULES.realScrolls} real scrolls and ${RULES.decoys} decoy.`;
  const ok = new Set(hideableTiles(m, seat));
  for (const x of scrolls) if (!ok.has(key(x.r, x.c))) return 'Scrolls go on open ground, forest or grass in your Intel zone.';
  for (let i = 0; i < scrolls.length; i++) for (let j = i + 1; j < scrolls.length; j++) {
    const a = scrolls[i], b = scrolls[j];
    if (Math.max(Math.abs(a.r - b.r), Math.abs(a.c - b.c)) < 2) return 'Scrolls need at least 1 tile between them.';
  }
  if (!real.some(x => isFrontLine(x.r, seat, m.map.rows))) return 'At least 1 real scroll goes on your front line.';
  return null;
}

/** A random legal placement (used by the CPU and the Randomize button). */
export function randomPlacement(m, seat, rng = Math.random) {
  const tiles = hideableTiles(m, seat).map(k => k.split(',').map(Number));
  for (let tries = 0; tries < 2000; tries++) {
    const pick = [...tiles].sort(() => rng() - 0.5).slice(0, RULES.realScrolls + RULES.decoys)
      .map(([r, c], i) => ({ r, c, decoy: i >= RULES.realScrolls }));
    if (!placementProblem(m, seat, pick)) return pick;
  }
  throw new Error('Could not find a legal placement.');
}

const revealRadius = u => (u.sensor ? 2 : 1);

/** After a shinobi ends its move: reveal enemy scrolls in range and mark those tiles as searched. */
function searchAround(m, u) {
  const rad = revealRadius(u);
  const seen = new Set(m.searched[u.seat]);
  for (let dr = -rad; dr <= rad; dr++) for (let dc = -rad; dc <= rad; dc++) {
    if (Math.abs(dr) + Math.abs(dc) > rad || !inBounds(m.map, u.r + dr, u.c + dc)) continue;
    seen.add(key(u.r + dr, u.c + dc));
  }
  m.searched[u.seat] = [...seen];
  for (const x of m.intel[1 - u.seat]) {
    if (x.revealed || x.collected) continue;
    if (Math.abs(x.r - u.r) + Math.abs(x.c - u.c) <= rad) {
      x.revealed = true;
      m.log.push(`@${u.seat}: ${u.name}${u.sensor ? ' senses' : ' finds'} a scroll at #${x.r},${x.c}#!`);
    }
  }
}

/** The enemy scroll a seat could collect on a tile: revealed, not yet collected. */
function collectableAt(m, seat, r, c) {
  return m.intel[1 - seat].find(x => x.r === r && x.c === c && x.revealed && !x.collected) || null;
}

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
      if (collectableAt(m, seat, r, c)) out.push({ type: 'move', uid: u.uid, r, c, collect: true });
      for (const f of foes) if (distance({ r, c }, f) === u.range) out.push({ type: 'move', uid: u.uid, r, c, attack: f.uid });
    }
  }
  return out;
}

/** Applies a seat's intent. Throws a readable error if it isn't legal. */
export function applyIntent(m, seat, intent) {
  if (m.phase === 'over') throw new Error('The match is over.');
  // Log tokens: @N = seat N's name, #r,c# = a tile; each client fills these in from its own side.
  const who = n => `@${n}`;
  if (m.phase === 'setup') {
    if (intent?.type !== 'hideIntel') throw new Error('Hide your Intel first.');
    if (m.hidden[seat]) throw new Error('Your Intel is already hidden.');
    const scrolls = (intent.scrolls || []).map(x => ({ r: Number(x.r), c: Number(x.c), decoy: !!x.decoy }));
    const problem = placementProblem(m, seat, scrolls);
    if (problem) throw new Error(problem);
    m.intel[seat] = scrolls.map(x => ({ ...x, revealed: false, collected: false }));
    m.hidden[seat] = true;
    m.log.push(`${who(seat)} has hidden their Intel.`);
    if (m.hidden[0] && m.hidden[1]) {
      m.phase = 'battle';
      m.log.push(`Turn 1 begins. @${m.firstSeat} acts first.`);
    }
    return;
  }
  if (m.phase !== 'battle') throw new Error('The battle has not started.');
  if (m.activeSeat !== seat) throw new Error("It's not your phase.");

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
    let scroll = null;
    if (intent.collect) {
      if (foe) throw new Error('Collect replaces the attack: pick one.');
      scroll = collectableAt(m, seat, r, c);
      if (!scroll) throw new Error('There is no revealed enemy scroll on that tile.');
    }
    const stayed = u.r === r && u.c === c;
    u.r = r; u.c = c; u.acted = true;
    if (!stayed) m.log.push(`${who(seat)}: ${u.name} moves to #${r},${c}#.`);
    if (foe) resolveCombat(m, u, foe);
    if (scroll) {
      scroll.collected = true;
      if (scroll.decoy) m.log.push(`${who(seat)}: ${u.name} collects the scroll at #${r},${c}#... it's a decoy!`);
      else {
        m.score[seat].intel += 1;
        m.log.push(`${who(seat)}: ${u.name} collects real Intel at #${r},${c}#! (${m.score[seat].intel}/${RULES.realScrolls})`);
      }
    } else if (!foe && stayed) m.log.push(`${who(seat)}: ${u.name} waits.`);
    if (u.hp > 0) searchAround(m, u);
    if (checkWipe(m)) return;
    if (m.score[seat].intel >= RULES.realScrolls) {
      m.phase = 'over'; m.endReason = 'intel'; m.winner = seat;
      m.log.push(`${who(seat)} collects all ${RULES.realScrolls} enemy Intel and wins!`);
      return;
    }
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
  const setup = m.phase === 'setup'
    ? { hidden: m.hidden, hideable: hideableTiles(m, seat), rules: RULES }
    : null;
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
      const collect = reach[u.uid].moves.filter(k => {
        const [r, c] = k.split(',').map(Number);
        return collectableAt(m, seat, r, c);
      });
      options[u.uid] = { moves: reach[u.uid].moves, targets, collect };
    }
  }
  return {
    phase: m.phase, map: m.map, turn: m.turn, maxTurns: m.maxTurns,
    activeSeat: m.activeSeat, units: m.units, options, reach, lastCombat: m.lastCombat || null,
    intel: { own: ownIntel, enemy: enemyIntel }, setup, searched: m.searched[seat],
    score: m.score, log: m.log.slice(-30), winner: m.winner, endReason: m.endReason,
  };
}
