// Match state and rules: deployment, Intel, movement, combat, support jutsu, Leader Skills, turn limit.
import { readFileSync } from 'node:fs';
import { loadMap, reachable, attackTiles, key, MOVE_TYPES, zoneFor, isFrontLine, inBounds, MAP_IDS } from './grid.js';
import { simulate, distance } from './combat.js';

const ROSTER = JSON.parse(readFileSync(new URL('../data/shinobi.json', import.meta.url), 'utf8'));
const BY_ID = new Map(ROSTER.shinobi.map(s => [s.id, s]));
export const ROSTER_LIST = ROSTER.shinobi;
export const LEADER_SKILLS = ROSTER.leaderSkills;
export const DEFAULT_CELLS = ROSTER.defaultCells;

/** Returns a readable problem with a team, or null if it's legal. */
export function teamProblem(team) {
  const cell = team?.cell;
  if (!Array.isArray(cell) || cell.length !== 4) return 'Pick 4 shinobi.';
  if (new Set(cell).size !== 4) return 'Each shinobi can only be picked once.';
  if (cell.some(id => !BY_ID.has(id))) return 'Unknown shinobi in your cell.';
  if (!LEADER_SKILLS.some(l => l.id === team.leaderSkill)) return 'Pick a Leader Skill.';
  return null;
}

export const RULES = { maxTurns: 10, cellSize: 4, realScrolls: 3, decoys: 1 };

// Seat 0's starting tiles (bottom); seat 1 gets the same tiles rotated 180°.
const DEPLOY_SEAT0 = [[9, 2], [9, 5], [8, 3], [8, 4]];

const COLS = 'ABCDEFGH';
/** Tile name from a seat's own view: columns A–H left to right, rows 1–10 from their back edge. */
export function tileName(r, c, seat) {
  return seat === 0 ? `${COLS[c]}${10 - r}` : `${COLS[7 - c]}${r + 1}`;
}

/** Small seeded RNG (mulberry32) so a match can be replayed exactly from its intents. */
function nextRand(m) {
  let t = (m.rng = (m.rng + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function createMatch({
  mapId = MAP_IDS[0], cells = DEFAULT_CELLS, leaderSkills = ['will-of-fire', 'will-of-fire'],
  firstSeat = Math.random() < 0.5 ? 0 : 1, seed = Math.floor(Math.random() * 2 ** 31), maxTurns = RULES.maxTurns,
} = {}) {
  const params = { mapId, cells, leaderSkills, firstSeat, seed, maxTurns };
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
        jutsu: s.jutsu, ultimate: s.ultimate, support: s.support || null, stance: s.stance || null,
        technique: s.technique || null, aura: s.aura || null,
        cd: s.ultimate.cd, subUsed: false, buffs: {}, moveBonus: 0, perm: {}, debuffs: {}, bound: false, poison: 0,
        sensor: s.technique?.type === 'sensor', senseRadius: s.technique?.type === 'sensor' ? s.technique.radius : 1,
        r, c, acted: false, leader: i === 0,
      });
    });
  });
  return {
    phase: 'formation', // formation (place your cell) → setup (hide Intel) → battle → over
    formed: [false, false],
    params, rng: seed >>> 0, history: [],
    map, turn: 1, maxTurns,
    firstSeat, activeSeat: firstSeat,
    units,
    intel: [[], []], // per seat: { r, c, decoy, revealed, collected }
    hidden: [false, false], // has each seat finished hiding its Intel?
    searched: [[], []], // tiles each seat has checked for enemy Intel (public: anything there would be revealed)
    score: [{ intel: 0, ko: 0 }, { intel: 0, ko: 0 }],
    // Matching Leader Skills cancel each other out.
    leaderSkill: leaderSkills.map((id, seat) => (id && id !== leaderSkills[1 - seat] ? id : null)),
    leaderSkillPicked: [...leaderSkills],
    feintUsed: [false, false],
    log: ['Both players are setting their starting formation.',
      ...(leaderSkills[0] === leaderSkills[1] ? ['Both Leader Skills are the same, so they cancel out.'] : [])],
    winner: null, endReason: null,
  };
}

const alive = (m, seat) => m.units.filter(u => u.seat === seat && u.hp > 0);
/** Move tiles for a unit; a bound unit (Shadow Stitching) can only stay put. */
export function movesFor(m, u) {
  return u.bound ? new Map([[key(u.r, u.c), 0]]) : reachable(m.map, m.units, u);
}
function canFeint(m, seat) {
  if (m.phase !== 'battle' || activeLeaderSkill(m, seat) !== 'shadow-clone-feint' || m.feintUsed[seat]) return false;
  const leader = m.units.find(u => u.seat === seat && u.leader);
  return leader.acted;
}
const canAct = (m, seat) => alive(m, seat).some(u => !u.acted);

// ---------- Formation ----------
/** Tiles a seat may start a given shinobi on: its deployment rows, on ground that shinobi can stand on. */
export function deployTiles(m, seat, u) {
  const out = [];
  for (let r = 0; r < m.map.rows; r++) for (let c = 0; c < m.map.cols; c++) {
    if (zoneFor(r, seat, m.map.rows) === 'deploy' && (!u || moveCostOk(m, u, r, c))) out.push(key(r, c));
  }
  return out;
}

/** Returns a readable problem with a formation ({ uid: [r, c] }), or null. */
export function formationProblem(m, seat, positions) {
  const cell = m.units.filter(u => u.seat === seat);
  if (!positions || cell.some(u => !Array.isArray(positions[u.uid]))) return 'Place all 4 shinobi.';
  const used = new Set();
  for (const u of cell) {
    const [r, c] = positions[u.uid].map(Number);
    if (!deployTiles(m, seat, u).includes(key(r, c))) return `${u.name} must start on a tile it can stand on in your back 2 rows.`;
    if (used.has(key(r, c))) return 'Two shinobi are on the same tile.';
    used.add(key(r, c));
  }
  return null;
}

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

/** A seat's Leader Skill id while its leader is standing, else null. */
export function activeLeaderSkill(m, seat) {
  const leader = m.units.find(u => u.seat === seat && u.leader);
  return leader && leader.hp > 0 ? m.leaderSkill[seat] : null;
}
const revealRadius = (m, u) => Math.max(u.senseRadius || 1, u.leader && activeLeaderSkill(m, u.seat) === 'sensory-network' ? 3 : 1);

/** After a shinobi ends its move: reveal enemy scrolls in range and mark those tiles as searched. */
function searchAround(m, u) {
  const rad = revealRadius(m, u);
  const seen = new Set(m.searched[u.seat]);
  for (let dr = -rad; dr <= rad; dr++) for (let dc = -rad; dc <= rad; dc++) {
    if (Math.abs(dr) + Math.abs(dc) > rad || !inBounds(m.map, u.r + dr, u.c + dc)) continue;
    seen.add(key(u.r + dr, u.c + dc));
  }
  m.searched[u.seat] = [...seen];
  for (const x of m.intel[1 - u.seat]) {
    if (x.revealed || x.collected) continue;
    if (Math.abs(x.r - u.r) + Math.abs(x.c - u.c) <= rad) {
      x.revealed = true; x.revealedTurn = m.turn;
      m.log.push(`@${u.seat}: ${u.name}${rad > 1 ? ' senses' : ' finds'} a scroll at #${x.r},${x.c}#!`);
    }
  }
}

/** The enemy scroll a seat could collect on a tile: revealed, not yet collected. */
function collectableAt(m, seat, r, c) {
  const x = m.intel[1 - seat].find(s => s.r === r && s.c === c && s.revealed && !s.collected);
  if (!x) return null;
  if (activeLeaderSkill(m, 1 - seat) === 'barrier-team' && x.revealedTurn === m.turn) return null;
  return x;
}

/** Allies a unit could use its support jutsu on from tile (r, c). */
function supportTargets(m, u, r, c) {
  if (!u.support) return [];
  return alive(m, u.seat).filter(a => a.uid !== u.uid && distance({ r, c }, a) === 1 && supportUseful(m, u, a, r, c));
}
function supportUseful(m, u, a, r, c) {
  if (u.support.type === 'heal') return a.hp < a.maxHp;
  if (u.support.type === 'swap') return moveCostOk(m, a, r, c);
  return true; // rally
}
function moveCostOk(m, a, r, c) {
  const t = m.map.tiles[r][c];
  return t !== 'R' && (a.moveType === 'aerial' || !'WC'.includes(t)) && !(a.moveType === 'swift' && t === 'G');
}

/** Every legal intent for a seat right now (used by the CPU and for validation). */
export function legalMoves(m, seat) {
  if (m.phase !== 'battle' || m.activeSeat !== seat) return [];
  const out = [{ type: 'endAction' }];
  if (canFeint(m, seat)) out.push({ type: 'feint' });
  for (const u of alive(m, seat)) {
    if (u.acted) continue;
    const foes = alive(m, 1 - seat);
    for (const k of movesFor(m, u).keys()) {
      const [r, c] = k.split(',').map(Number);
      out.push({ type: 'move', uid: u.uid, r, c });
      if (collectableAt(m, seat, r, c)) out.push({ type: 'move', uid: u.uid, r, c, collect: true });
      for (const a of supportTargets(m, u, r, c)) out.push({ type: 'move', uid: u.uid, r, c, support: a.uid });
      for (const f of foes) if (distance({ r, c }, f) === u.range) out.push({ type: 'move', uid: u.uid, r, c, attack: f.uid });
    }
  }
  return out;
}

/** Applies a seat's intent and records it for replays. Throws a readable error if it isn't legal. */
export function applyIntent(m, seat, intent) {
  applyIntentInner(m, seat, intent);
  m.history.push({ seat, intent: JSON.parse(JSON.stringify(intent)) });
}

/**
 * Rebuilds a finished (or running) match step by step for the replay viewer.
 * Each frame is the full board, both sides' Intel included, after one intent.
 */
export function replayFrames(m) {
  const r = createMatch(m.params);
  const snap = (logFrom) => ({
    phase: r.phase, turn: r.turn, activeSeat: r.activeSeat, score: JSON.parse(JSON.stringify(r.score)),
    units: r.units.map(u => ({ uid: u.uid, name: u.name, sprite: u.sprite, seat: u.seat, leader: u.leader, r: u.r, c: u.c, hp: u.hp, maxHp: u.maxHp })),
    intel: r.intel.map(list => list.map(x => ({ r: x.r, c: x.c, decoy: x.decoy, revealed: x.revealed, collected: x.collected }))),
    log: r.log.slice(logFrom),
  });
  const frames = [];
  for (const step of m.history) {
    const before = r.log.length;
    applyIntentInner(r, step.seat, step.intent);
    if (r.phase !== 'setup' && r.phase !== 'formation') frames.push(snap(before));
  }
  return { map: r.map, frames, winner: m.winner, endReason: m.endReason };
}

function applyIntentInner(m, seat, intent) {
  if (m.phase === 'over') throw new Error('The match is over.');
  if (intent?.type === 'surrender') {
    m.phase = 'over'; m.endReason = 'surrender'; m.winner = 1 - seat;
    m.log.push(`@${seat} surrenders. @${1 - seat} wins!`);
    return;
  }
  // Log tokens: @N = seat N's name, #r,c# = a tile; each client fills these in from its own side.
  const who = n => `@${n}`;
  if (m.phase === 'formation') {
    if (intent?.type !== 'formation') throw new Error('Set your formation first.');
    if (m.formed[seat]) throw new Error('Your formation is already set.');
    const problem = formationProblem(m, seat, intent.positions);
    if (problem) throw new Error(problem);
    for (const u of m.units.filter(x => x.seat === seat)) [u.r, u.c] = intent.positions[u.uid].map(Number);
    m.formed[seat] = true;
    m.log.push(`${who(seat)} has set their formation.`);
    if (m.formed[0] && m.formed[1]) { m.phase = 'setup'; m.log.push('Both players are hiding their Intel.'); }
    return;
  }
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
    if (!movesFor(m, u).has(key(r, c))) throw new Error(u.bound ? `${u.name} is bound and can't move this action.` : `${u.name} can't reach that tile.`);
    let foe = null;
    if (intent.attack) {
      foe = m.units.find(x => x.uid === intent.attack);
      if (!foe || foe.seat === seat || foe.hp <= 0) throw new Error('That is not an enemy you can attack.');
      if (distance({ r, c }, foe) !== u.range) throw new Error(`${foe.name} is out of ${u.name}'s range from there.`);
    }
    let ally = null;
    if (intent.support) {
      if (foe || intent.collect) throw new Error('Pick one action.');
      ally = supportTargets(m, u, r, c).find(a => a.uid === intent.support);
      if (!ally) throw new Error(`${u.name} can't use ${u.support?.name || 'a support jutsu'} on that ally from there.`);
    }
    let scroll = null;
    if (intent.collect) {
      if (foe) throw new Error('Collect replaces the attack: pick one.');
      scroll = collectableAt(m, seat, r, c);
      if (!scroll) throw new Error('There is no revealed enemy scroll on that tile.');
    }
    const stayed = u.r === r && u.c === c;
    // What the client needs to animate this action: move first, then each strike or effect.
    const action = { seq: (m.lastAction?.seq || 0) + 1, seat, uid: u.uid, from: [u.r, u.c], to: [r, c] };
    if (foe) action.combat = { attacker: u.uid, defender: foe.uid, hpBefore: { a: u.hp, d: foe.hp }, from: [foe.r, foe.c] };
    if (ally) action.support = { target: ally.uid, hpBefore: ally.hp, from: [ally.r, ally.c] };
    u.r = r; u.c = c; u.acted = true;
    const wasBound = u.bound, hadDebuff = Object.keys(u.debuffs).length > 0;
    if (!stayed) m.log.push(`${who(seat)}: ${u.name} moves to #${r},${c}#.`);
    // Effects that last "until the end of its next action" wear off now (before new ones land).
    if (wasBound) u.bound = false;
    if (hadDebuff) u.debuffs = {};
    if (foe) { resolveCombat(m, u, foe); action.combat.strikes = m.lastCombat.strikes; action.combat.ko = [u, foe].filter(x => x.hp <= 0).map(x => x.uid); }
    if (ally) { useSupport(m, u, ally); action.support.healed = ally.hp - action.support.hpBefore; action.support.type = u.support.type; }
    if (scroll) action.collect = { decoy: scroll.decoy };
    m.lastAction = action;
    if (scroll) {
      scroll.collected = true;
      if (scroll.decoy) m.log.push(`${who(seat)}: ${u.name} collects the scroll at #${r},${c}#... it's a decoy!`);
      else {
        m.score[seat].intel += 1;
        m.log.push(`${who(seat)}: ${u.name} collects real Intel at #${r},${c}#! (${m.score[seat].intel}/${RULES.realScrolls})`);
      }
    } else if (!foe && !ally && stayed) m.log.push(`${who(seat)}: ${u.name} waits.`);
    if (u.hp > 0) searchAround(m, u);
    if (checkWipe(m)) return;
    if (m.score[seat].intel >= RULES.realScrolls) {
      m.phase = 'over'; m.endReason = 'intel'; m.winner = seat;
      m.log.push(`${who(seat)} collects all ${RULES.realScrolls} enemy Intel and wins!`);
      return;
    }
  } else if (intent?.type === 'feint') {
    if (!canFeint(m, seat)) throw new Error("Shadow Clone Feint can't be used right now.");
    const leader = m.units.find(u => u.seat === seat && u.leader);
    leader.acted = false;
    m.feintUsed[seat] = true;
    m.log.push(`${who(seat)}: Shadow Clone Feint! ${leader.name} can act again.`);
    return; // no phase change: the same player keeps acting
  } else if (intent?.type === 'endAction') {
    for (const u of alive(m, seat)) { if (!u.acted) { u.bound = false; u.debuffs = {}; } u.acted = true; }
    m.log.push(`${who(seat)} ends their action.`);
  } else {
    throw new Error('Unknown action.');
  }
  advance(m);
}

function resolveCombat(m, u, foe) {
  const res = simulate(u, foe, u, m.units);
  const parts = res.strikes.map(st => {
    const name = st.by === 'a' ? u.name : foe.name;
    const other = st.by === 'a' ? foe : u;
    let line = st.by === 'a' ? `${name} hits for ${st.dmg}` : `${name} counters for ${st.dmg}`;
    if (st.ult) line += ` (${st.ult}!)`;
    if (st.guarded) line += ` (${other.name}'s ${st.guarded}!)`;
    if (st.substituted) line += ` (${other.name}: ${other.technique.name}!)`;
    return line;
  });
  m.log.push(`@${u.seat}: ${u.name} attacks ${foe.name}. ${parts.join(', ')}.`);
  u.hp = res.attacker.hpAfter; u.cd = res.attacker.cdAfter; u.subUsed = res.attacker.subUsed;
  foe.hp = res.defender.hpAfter; foe.cd = res.defender.cdAfter; foe.subUsed = res.defender.subUsed;
  for (const [x, side] of [[u, res.attacker], [foe, res.defender]]) {
    if (side.rage) { x.perm = { atk: 3, spd: 5 }; m.log.push(`${x.name}: Never Give Up! Atk +3, Spd +5 for the rest of the match.`); }
  }
  afterCombatTechniques(m, u, foe, res);
  for (const x of [foe, u]) {
    if (x.hp > 0) continue;
    const pts = x.leader ? 2 : 1;
    m.score[1 - x.seat].ko += pts;
    m.log.push(`${x.name}${x.leader ? ' (Cell Leader)' : ''} is KO'd! @${1 - x.seat} +${pts} KO point${pts > 1 ? 's' : ''}.`);
  }
  if (foe.hp <= 0 && u.hp > 0 && u.leader && activeLeaderSkill(m, u.seat) === 'interrogation') {
    const hidden = m.intel[foe.seat].filter(x => !x.revealed && !x.collected);
    if (hidden.length) {
      const x = hidden[Math.floor(nextRand(m) * hidden.length)];
      x.revealed = true; x.revealedTurn = m.turn;
      m.log.push(`@${u.seat}: Interrogation reveals a scroll at #${x.r},${x.c}#!`);
    }
  }
  m.lastCombat = { attacker: u.uid, defender: foe.uid, strikes: res.strikes, seq: (m.lastCombat?.seq || 0) + 1 };
}

/** Technique effects that land after combat. */
function afterCombatTechniques(m, u, foe, res) {
  const t = x => x.technique?.type;
  // Attacker-only effects, if the foe is still standing and the attacker hit.
  if (foe.hp > 0 && u.hp > 0 && res.attacker.landed) {
    if (t(u) === 'bind') { foe.bound = true; m.log.push(`${u.technique.name}: ${foe.name} can't move on its next action.`); }
    if (t(u) === 'poison') { foe.poison = Math.max(foe.poison, u.technique.amount); m.log.push(`${u.technique.name}: ${foe.name} is poisoned.`); }
    if (t(u) === 'push' && foe.moveType !== 'heavy') {
      const dr = Math.sign(foe.r - u.r), dc = Math.sign(foe.c - u.c);
      const nr = foe.r + (Math.abs(foe.r - u.r) >= Math.abs(foe.c - u.c) ? dr : 0);
      const nc = foe.c + (Math.abs(foe.r - u.r) >= Math.abs(foe.c - u.c) ? 0 : dc);
      const free = inBounds(m.map, nr, nc) && !m.units.some(x => x.hp > 0 && x.r === nr && x.c === nc) && moveCostOk(m, foe, nr, nc);
      if (free) { foe.r = nr; foe.c = nc; m.log.push(`${u.technique.name}: ${foe.name} is blown back to #${nr},${nc}#.`); }
    }
  }
  // Hinata's Chakra Point Strike works whenever she lands a hit and the target survives.
  for (const [x, y, side] of [[u, foe, res.attacker], [foe, u, res.defender]]) {
    if (x.hp > 0 && y.hp > 0 && side.landed && x.technique?.chakraBlock) {
      y.debuffs = { atk: -x.technique.chakraBlock };
      m.log.push(`${x.technique.name.split(' · ').pop()}: ${y.name}'s Atk −${x.technique.chakraBlock} until it next acts.`);
    }
  }
}

function useSupport(m, u, a) {
  const sp = u.support;
  if (sp.type === 'heal') {
    const before = a.hp;
    a.hp = Math.min(a.maxHp, a.hp + sp.amount);
    m.log.push(`@${u.seat}: ${u.name} uses ${sp.name} on ${a.name} (+${a.hp - before} HP).`);
  } else if (sp.type === 'rally') {
    for (const [k, v] of Object.entries(sp.stats)) a.buffs[k] = Math.max(a.buffs[k] || 0, v);
    m.log.push(`@${u.seat}: ${u.name} uses ${sp.name} on ${a.name}.`);
  } else if (sp.type === 'swap') {
    [u.r, u.c, a.r, a.c] = [a.r, a.c, u.r, u.c];
    m.log.push(`@${u.seat}: ${u.name} swaps places with ${a.name}.`);
    if (a.hp > 0) searchAround(m, a);
  }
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
  for (const u of m.units) { u.acted = false; u.buffs = {}; u.moveBonus = 0; }
  m.activeSeat = m.turn % 2 === 1 ? m.firstSeat : 1 - m.firstSeat;
  m.log.push(`Turn ${m.turn} begins.`);
  startOfTurnLeaderSkills(m);
  for (const u of m.units) {
    if (u.hp <= 0) continue;
    if (u.poison) {
      const dmg = Math.min(u.poison, u.hp - 1);
      u.hp -= dmg; u.poison = 0;
      m.log.push(`${u.name} takes ${dmg} poison damage.`);
    }
    if (u.technique?.type === 'regen' && u.hp < u.maxHp) {
      const before = u.hp;
      u.hp = Math.min(u.maxHp, u.hp + u.technique.amount);
      m.log.push(`${u.technique.name}: ${u.name} heals ${u.hp - before} HP.`);
    }
  }
}

function startOfTurnLeaderSkills(m) {
  for (const seat of [0, 1]) {
    const skill = activeLeaderSkill(m, seat);
    if (!skill) continue;
    const leader = m.units.find(u => u.seat === seat && u.leader);
    const cell = alive(m, seat);
    if (skill === 'will-of-fire') {
      for (const u of cell) if (distance(u, leader) <= 2) for (const k of ['atk', 'spd', 'def', 'res']) u.buffs[k] = Math.max(u.buffs[k] || 0, 3);
      m.log.push(`@${seat}: Will of Fire strengthens ${leader.name}'s cell.`);
    } else if (skill === 'body-flicker') {
      for (const u of cell) if (u !== leader && distance(u, leader) === 1) u.moveBonus = 1;
    } else if (skill === 'chakra-transfer') {
      for (const u of cell) u.cd = Math.max(0, u.cd - 1);
    }
  }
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
  const formation = m.phase === 'formation'
    ? { formed: m.formed, tiles: Object.fromEntries(m.units.filter(u => u.seat === seat).map(u => [u.uid, deployTiles(m, seat, u)])) }
    : null;
  // Before the battle, each side only sees its own cell on the board.
  const visibleUnits = m.phase === 'formation' || m.phase === 'setup' ? m.units.filter(u => u.seat === seat) : m.units;
  // Every living unit's move tiles and threat range (for range previews and the danger zone).
  const reach = {};
  for (const u of visibleUnits.filter(x => x.hp > 0)) {
    const moves = [...movesFor(m, u).keys()];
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
        // Auras depend on where the attacker stands, so the forecast is worked out per tile.
        if (from.length) targets[f.uid] = { from, forecasts: Object.fromEntries(from.map(k => {
          const [r, c] = k.split(',').map(Number);
          return [k, simulate(u, f, { r, c }, m.units)];
        })) };
      }
      const collect = reach[u.uid].moves.filter(k => {
        const [r, c] = k.split(',').map(Number);
        return collectableAt(m, seat, r, c);
      });
      const supports = {};
      for (const k of reach[u.uid].moves) {
        const [r, c] = k.split(',').map(Number);
        for (const a of supportTargets(m, u, r, c)) (supports[a.uid] ||= []).push(k);
      }
      options[u.uid] = { moves: reach[u.uid].moves, targets, collect, supports };
    }
  }
  return {
    phase: m.phase, map: m.map, turn: m.turn, maxTurns: m.maxTurns,
    activeSeat: m.activeSeat, units: visibleUnits, options, reach, formation, lastAction: m.lastAction || null, lastCombat: m.lastCombat || null,
    intel: { own: ownIntel, enemy: enemyIntel }, setup, searched: m.searched[seat],
    leaderSkills: [0, 1].map(s => ({ picked: m.leaderSkillPicked[s], active: activeLeaderSkill(m, s), cancelled: !m.leaderSkill[s] })),
    canFeint: canFeint(m, seat) && m.activeSeat === seat,
    score: m.score, log: m.phase === 'over' ? m.log : m.log.slice(-60), winner: m.winner, endReason: m.endReason,
  };
}
