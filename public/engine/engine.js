// Nindō Shōtotsu — rules engine. Pure, serializable state; runs the same in the browser and in Node.
//
// Flow of a turn
//   plan   : both players submit {move, action, openGate?, read?}
//   resolve: moves -> traps -> Charged jutsu land -> (Sasuke Read prompt) -> act -> end
//   Every instance of damage from the opponent can be answered with a Substitution (prompt stage).

import { CONST, SHINOBI, JUTSU, UNIVERSAL, TOOLS, BEATS, NATURES, jutsuInfo, ROWS, COLS } from './data.js';

// Phase 1 (setup) actions: traps, terrain, clones, concealment and self-prep. Everything else is a Phase 2 action.
export const SETUP_IDS = new Set(['layPlan', 'thinkingPose', 'c1Birds', 'c1Spiders', 'tag', 'sweep', 'multiClone', 'hiddenMist', 'smoke',
  'sandArmor', 'thirdEye', 'dropWeights', 'pill', 'medkit', 'mysticPalm', 'genRelease', 'awaken']);

// ------------------------------------------------------------------ helpers
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const same = (a, b) => a && b && a.r === b.r && a.c === b.c;
const inGrid = t => t.r >= 0 && t.r < 3 && t.c >= 0 && t.c < 3;
const manhattan = (a, b) => Math.abs(a.r - b.r) + Math.abs(a.c - b.c);
export const dist = (a, b) => 6 - a.c - b.c;
export const band = d => (d <= 2 ? 'Close' : d <= 4 ? 'Mid' : 'Far');
export const tileName = t => `${COLS[t.c]}-${ROWS[t.r]}`;
const ALL_TILES = [];
for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) ALL_TILES.push({ r, c });
const neighbors = t => [{ r: t.r - 1, c: t.c }, { r: t.r + 1, c: t.c }, { r: t.r, c: t.c - 1 }, { r: t.r, c: t.c + 1 }].filter(inGrid);

function rand(state) {
  // mulberry32, state kept in state.rng so the whole match is serializable / replayable
  let t = (state.rng = (state.rng + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = (state, arr) => arr[Math.floor(rand(state) * arr.length)];

function snapshot(state) {
  return {
    players: state.players.map(p => ({
      pos: { ...p.pos }, hp: p.hp, chakra: p.chakra, subs: p.subs, gauge: p.gauge, awakenLeft: p.awakenLeft, awakenUsed: p.awakenUsed,
      clones: p.sig.clones.map(c => ({ r: c.r, c: c.c })), tomoe: p.sig.tomoe, seal: p.sig.seal, gates: p.sig.gates, sand: p.sig.sand, sage: p.sig.sage,
      copies: [...p.copies],
    })),
    objects: state.objects.map(o => ({ ...o })),
    logs: (state.logs || []).map(l => ({ ...l })),
    terrain: state.terrain.map(g => g.map(row => row.map(c => (c ? { ...c } : null)))),
    charged: state.charged.map(c => ({ ...c })),
  };
}

function ev(state, e) {
  state.seq++;
  state.events.push({ seq: state.seq, turn: state.turn, ...e, snap: snapshot(state) });
  if (state.events.length > 300) state.events.splice(0, state.events.length - 300);
}

export function actionName(id) {
  if (id === 'stunned') return 'Stunned';
  if (id === 'awaken') return 'Awaken';
  return jutsuInfo(id.replace('copy:', ''))?.name || id;
}

// ------------------------------------------------------------------ setup
export function createMatch({ players, seed }) {
  const state = {
    v: 1, rng: (seed ?? Math.floor(Math.random() * 2 ** 31)) >>> 0,
    round: 1, turn: 1, wins: [0, 0], suddenDeath: false,
    stage: 'plan', phase: 'setup', reads: [null, null], players: [], objects: [], terrain: [blankTerrain(), blankTerrain()], charged: [],
    plans: [null, null], queue: [], prompt: null, events: [], seq: 0, roundResult: null, winner: null,
  };
  players.forEach((cfg, i) => state.players.push(makePlayer(cfg, i)));
  ev(state, { t: 'round', text: `Round 1 — Begin!` });
  return state;
}

function blankTerrain() { return [0, 1, 2].map(() => [null, null, null]); }

function makePlayer(cfg, id) {
  const s = SHINOBI[cfg.shinobi];
  if (!s) throw new Error('Unknown shinobi ' + cfg.shinobi);
  const p = {
    id, name: cfg.name || `Player ${id + 1}`, cpu: !!cfg.cpu, cpuLevel: cfg.cpuLevel || 'normal',
    shinobi: s.id, path: cfg.path in s.paths ? cfg.path : Object.keys(s.paths)[0],
    jutsu: (cfg.jutsu || s.jutsu.slice(0, 4)).slice(0, 4), tool: cfg.tool in TOOLS ? cfg.tool : 'pill',
  };
  resetPlayer(p);
  return p;
}

function resetPlayer(p, carry = {}) {
  const s = SHINOBI[p.shinobi];
  p.maxHp = s.hp; p.hp = s.hp;
  p.maxChakra = s.chakra; p.chakra = s.chakra; p.regen = s.regen ?? CONST.baseChakraRegen;
  p.pos = { r: 1, c: 1 };
  p.subs = CONST.subStocks + (p.shinobi === 'shikamaru' ? 1 : 0);
  p.gauge = carry.gauge || 0; p.awakenLeft = 0; p.awakenUsed = false;
  p.toolUsed = false;
  p.sweepReady = 0;
  p.copies = [];
  p.lastFireTurn = -99;
  p.st = freshStatus();
  p.sig = {
    clones: [], sage: 0,                 // Naruto
    tomoe: 0,                            // Sasuke
    seal: 0,                             // Sakura
    gates: 0, moveBonus: 0, weightsDropped: false, // Lee
    sand: 4,                             // Gaara
    peacock: false,
  };
  p.turnFlags = {};
}

function freshStatus() {
  return {
    boundNow: false, boundNext: false, stunNow: false, stunNext: false,
    noTaiNow: false, noTaiNext: false, noGuardNow: false, noGuardNext: false,
    caught: false, guardNow: false, chargingNow: false, mudWallNow: false, genImmune: false,
    blind: false, scalpel: false, burn: false, hiddenTurns: 0, thirdEye: 0,
    clayClone: false, currentNow: false, scentBy: null, scentTurns: 0, healPerTurn: 0,
  };
}

// ------------------------------------------------------------------ queries used by UI + AI
export const opp = (state, p) => state.players[1 - p.id];
export const isAwake = p => p.awakenLeft > 0;
export const usesStamina = p => !!SHINOBI[p.shinobi].stamina;

export function maxClones(p) {
  if (p.shinobi !== 'naruto') return 0;
  return p.path === 'swarm' ? 6 : p.path === 'sage' ? 2 : 4;
}
export function maxShadows(p) { return p.path === 'strategist' ? 4 : p.path === 'shadow' ? 2 : 3; }

export function terrainAt(state, side, t) { return state.terrain[side][t.r][t.c]; }
function isCracked(state, side, t) { return terrainAt(state, side, t)?.type === 'cracked'; }

export function speedOf(p) {
  let s = SHINOBI[p.shinobi].speed || 5;
  if (p.shinobi === 'lee') s += p.sig.gates;
  if (isAwake(p)) s += 1;
  return s;
}
/** Player ids, fastest first. Ties are broken by a seeded coin flip each turn. */
function speedOrder(state) {
  const [a, b] = state.players;
  const sa = speedOf(a), sb = speedOf(b);
  if (sa !== sb) return sa > sb ? [0, 1] : [1, 0];
  return rand(state) < 0.5 ? [0, 1] : [1, 0];
}

export function flickerTiles(state, p) {
  return neighbors(p.pos).filter(t => !isCracked(state, p.id, t) && !p.sig.clones.some(c => same(c, t)));
}

export function moveRange(p) {
  let r = 1 + (p.sig.moveBonus || 0);
  if (p.shinobi === 'lee' && p.sig.gates >= 3) r += 1;
  return r;
}

export function legalMoves(state, pid, opts = {}) {
  const p = state.players[pid];
  if (p.st.boundNow) return [{ ...p.pos }];
  let range = moveRange(p);
  if (opts.openGate && p.shinobi === 'lee' && p.sig.gates === 2) range += 1;
  const out = [];
  for (const t of ALL_TILES) {
    if (isCracked(state, pid, t) && !same(t, p.pos)) continue;
    if (state.turn === 1 || manhattan(t, p.pos) <= range) out.push(t);
  }
  return out;
}

export function jutsuCost(state, p, id) {
  const copied = id.startsWith('copy:');
  const jid = copied ? id.slice(5) : id;
  const j = jutsuInfo(jid);
  if (!j) return 99;
  let cost = j.cost || 0;
  if (copied) cost += 1;
  if (p.shinobi === 'naruto') {
    if (jid === 'multiClone' && (p.path === 'swarm')) cost = 2;
    if (isAwake(p) && (jid === 'multiClone')) cost = 0;
    if (isAwake(p) && jid === 'rasenshuriken') cost = 4;
  }
  if (p.shinobi === 'sakura' && p.path === 'medic' && jid === 'mysticPalm') cost = 2;
  if (p.shinobi === 'kakashi' && p.path === 'hound' && jid === 'lightningBlade') cost = 4;
  if (p.shinobi === 'gaara' && isAwake(p) && j.sand) cost = Math.max(0, cost - 2);
  if (p.shinobi === 'deidara' && p.path === 'artist' && jid === 'c3') cost = 6;
  if (p.st.scalpel && !(jid in UNIVERSAL) && !(jid in TOOLS)) cost += 2;
  return cost;
}

export function canAwaken(p) {
  if (p.awakenUsed || isAwake(p)) return false;
  if (p.gauge >= CONST.gaugeMax) return true;
  if (p.shinobi === 'sakura' && p.path === 'medic' && p.sig.seal >= 5) return true;
  return false;
}

/** All actions the player could pick this turn, with disabled reasons. */
export function actionOptions(state, pid, extraOpts = {}) {
  const p = state.players[pid];
  const s = SHINOBI[p.shinobi];
  const out = [];
  const add = (id, extra = {}) => {
    const copied = id.startsWith('copy:');
    const j = jutsuInfo(copied ? id.slice(5) : id);
    const cost = jutsuCost(state, p, id);
    const o = { id, name: (copied ? 'Copied: ' : '') + j.name, type: j.type, cost, pattern: j.pattern, desc: j.desc, target: j.target || null, charged: !!j.charged, group: extra.group || 'jutsu', disabled: null };
    if (p.st.stunNow && (extraOpts.phase || state.phase) === 'action') o.disabled = 'Stunned by Genjutsu';
    else if (cost > p.chakra) o.disabled = `Needs ${cost} ${usesStamina(p) ? 'stamina' : 'chakra'}`;
    else o.disabled = actionBlock(state, p, copied ? id.slice(5) : id, { ...extra, ...extraOpts });
    out.push(o);
  };
  for (const id of p.jutsu) {
    if (JUTSU[id]?.pattern === 'reaction') continue;
    add(id);
  }
  for (const id of p.copies) add('copy:' + id, { group: 'copy' });
  for (const id of Object.keys(UNIVERSAL)) add(id, { group: 'basic' });
  if (!p.toolUsed) add(p.tool, { group: 'tool' });
  if (p.shinobi === 'sasuke') add('sharinganGenjutsu', { group: 'signature' });
  if (canAwaken(p)) out.push({ id: 'awaken', name: `Awaken: ${s.awakening.name}`, type: 'util', cost: 0, pattern: 'self', desc: s.awakening.text, group: 'awaken', disabled: p.st.stunNow ? 'Stunned by Genjutsu' : null });
  const phase = extraOpts.phase || state.phase;
  const inSetup = o => SETUP_IDS.has(o.id.replace('copy:', ''));
  const list = out.filter(o => (phase === 'setup' ? inSetup(o) : !inSetup(o)));
  if (phase === 'action' && p.st.caught) for (const o of list) o.disabled = 'Caught in a shadow';
  return list;
}

function actionBlock(state, p, id, extra) {
  const j = jutsuInfo(id);
  if (p.st.noTaiNow && j.type === 'tai') return 'Shadow-bound: no Taijutsu';
  if (p.st.noGuardNow && id === 'guard') return 'Can\'t Guard this turn';
  if (p.shinobi === 'lee' && (j.type === 'nin' || j.type === 'gen')) return 'Lee can\'t mold chakra';
  if (j.needGate && p.path !== 'drunken') {
    const avail = p.sig.gates + (extra.openGate && p.sig.gates < 6 ? 1 : 0);
    if (p.path !== 'gates' || avail < j.needGate) return `Needs Gate ${j.needGate}`;
  }
  switch (id) {
    case 'rasenshuriken': if (p.sig.clones.length < 2) return 'Needs 2 clones'; break;
    case 'cloneAmbush': if (p.sig.clones.length < 1) return 'Needs a clone'; break;
    case 'multiClone': if (p.sig.clones.length >= maxClones(p)) return 'Clone cap reached'; break;
    case 'kirin': if (state.turn - p.lastFireTurn > 2) return 'Use a Fire jutsu first (last 2 turns)'; break;
    case 'sharinganGenjutsu': if (p.sig.tomoe < 3) return 'Needs 3 Tomoe'; break;
    case 'dropWeights': if (p.sig.weightsDropped) return 'Already dropped'; break;
    case 'mysticPalm': if ((p.sig.palms || 0) >= (p.path === 'medic' ? 3 : 2)) return 'Used up this round'; break;
    case 'flicker': if (p.st.boundNow) return 'Bound: can\'t move'; break;
    case 'sweep': if (state.turn < (p.sweepReady || 0)) return `Ready in ${p.sweepReady - state.turn} turn${p.sweepReady - state.turn > 1 ? 's' : ''}`; break;
    case 'katsu': if (!state.objects.some(o => o.kind === 'clay' && o.owner === p.id)) return 'No clay placed'; break;
    case 'thinkingPose': break;
    case 'groundShatter': break;
  }
  if (j.charged && state.charged.some(c => c.owner === p.id)) return 'Already charging';
  return null;
}

/** Sasuke's Sharingan Read (Phase 2): spend 2 Tomoe to see the type of the opponent's locked Phase 2 action. */
export function canRead(state, pid) {
  const p = state.players[pid];
  return state.stage === 'plan' && state.phase === 'action' && p.shinobi === 'sasuke' && p.sig.tomoe >= 2 && !state.reads[pid] && !!state.plans[1 - pid];
}
export function useRead(state, pid) {
  if (!canRead(state, pid)) return null;
  const p = state.players[pid];
  p.sig.tomoe -= 2;
  const plan = state.plans[1 - pid];
  const j = plan.action && plan.action.id !== 'stunned' && plan.action.id !== 'none' ? jutsuInfo(plan.action.id.replace('copy:', '')) : null;
  state.reads[pid] = { type: j ? j.type : 'none', name: j ? null : 'no action' };
  return state.reads[pid];
}

/** What `viewer` is allowed to see of `owner`'s position. */
export function positionHidden(state, owner, viewer) {
  if (owner === viewer) return false;
  const o = state.players[owner];
  if (o.st.hiddenTurns > 0 && !(state.players[viewer].st.thirdEye > 0)) return true;
  return false;
}
export function objectVisible(state, obj, viewer) {
  if (obj.owner === viewer) return true;
  if (!obj.hidden) return true;
  return state.players[viewer].st.thirdEye > 0;
}
/** Hound Path scent: Kakashi sees the type of the scented opponent's locked action. */
export function scoutInfo(state, viewer) {
  const me = state.players[viewer], o = opp(state, me);
  if (state.reads?.[viewer]) return { ...state.reads[viewer], via: 'Sharingan' };
  if (o.st.scentBy !== viewer || state.phase !== 'action') return null;
  const plan = state.plans[o.id];
  if (!plan) return { waiting: true, via: 'Ninken scent' };
  const j = plan.action && !['stunned', 'none'].includes(plan.action.id) && jutsuInfo(plan.action.id.replace('copy:', ''));
  return { type: j ? j.type : 'none', via: 'Ninken scent' };
}

// ------------------------------------------------------------------ planning
export function submitPlan(state, pid, plan) {
  if (state.stage !== 'plan') throw new Error('Not planning');
  const p = state.players[pid];
  const clean = { move: { ...p.pos }, action: null, openGate: false };
  if (state.phase === 'setup') {
    clean.openGate = !!plan.openGate && p.shinobi === 'lee' && p.path === 'gates' && p.sig.gates < 6;
    const moves = legalMoves(state, pid, { openGate: clean.openGate });
    if (plan.move && moves.some(t => same(t, plan.move))) clean.move = { r: plan.move.r, c: plan.move.c };
  }
  if (plan.action) {
    const o = actionOptions(state, pid, { openGate: clean.openGate }).find(x => x.id === plan.action.id);
    if (o && !o.disabled) {
      clean.action = { id: o.id, target: o.target ? validTile(plan.action.target) : null };
      if (o.target === 'ownTile') {
        const ok = flickerTiles(state, p);
        if (!clean.action.target || !ok.some(t => same(t, clean.action.target))) clean.action.target = ok[0] || { ...p.pos };
      } else if (o.target && !clean.action.target) clean.action.target = { r: 1, c: 1 };
    }
  }
  if (state.phase === 'action' && !clean.action) clean.action = { id: 'guard', target: null };
  if (p.st.stunNow && state.phase === 'action') clean.action = { id: 'stunned', target: null };
  else if (state.phase === 'action' && p.st.caught) clean.action = { id: 'none', target: null };
  state.plans[pid] = clean;
  if (state.plans[0] && state.plans[1]) beginResolution(state);
  return clean;
}
const validTile = t => (t && inGrid(t) ? { r: t.r, c: t.c } : null);

// ------------------------------------------------------------------ resolution machine
function beginResolution(state) {
  state.stage = 'resolve';
  state.order = speedOrder(state);
  const names = state.plans.map(pl => (pl.action ? actionName(pl.action.id) : 'no setup'));
  if (state.phase === 'setup') {
    state.players.forEach(p => { p.turnFlags = { dmgTaken: 0, usedLightning: false, missedBy: false }; });
    ev(state, { t: 'reveal', text: `Turn ${state.turn} · Phase 1 — moves and setups are locked in.`, actions: names, order: [...state.order] });
    if (state.turn === CONST.pressureTurn) ev(state, { t: 'info', text: 'Final Clash! From now on all damage is +50%.' });
    state.players.forEach(p => {
      if (state.plans[p.id].openGate) { p.sig.gates = Math.min(6, p.sig.gates + 1); ev(state, { t: 'status', p: p.id, text: `${p.name} opens Gate ${p.sig.gates}!` }); }
    });
    state.queue = [{ op: 'moves' }, { op: 'traps' }, { op: 'charged' }, { op: 'ko' }, { op: 'act' }, { op: 'ko' }, { op: 'toAction' }];
  } else {
    ev(state, { t: 'reveal', text: `Turn ${state.turn} · Phase 2 — actions are locked in.`, actions: names, order: [...state.order] });
    state.queue = [{ op: 'act' }, { op: 'ko' }, { op: 'end' }, { op: 'ko' }, { op: 'nextTurn' }];
  }
  run(state);
}

function run(state) {
  while (state.queue.length) {
    if (state.stage === 'roundOver' || state.stage === 'matchOver') { state.queue = []; return; }
    const step = state.queue.shift();
    const wait = HANDLERS[step.op](state, step);
    if (wait === 'wait') { state.queue.unshift(step); return; }
  }
}

export function answerPrompt(state, pid, answer) {
  const pr = state.prompt;
  if (!pr || pr.player !== pid) throw new Error('No prompt for this player');
  const step = state.queue[0];
  step.answer = answer || {};
  step.answered = true;
  state.prompt = null;
  state.stage = 'resolve';
  run(state);
}

const HANDLERS = {
  moves(state) {
    const [f, s2] = state.order.map(i => state.players[i]);
    const sf = speedOf(f), ss = speedOf(s2);
    ev(state, { t: 'phase', text: `Movement phase — ${f.name} is ${sf === ss ? 'quicker this turn (Speed tie)' : `faster (Speed ${sf} vs ${ss})`}` });
    for (const p of state.order.map(i => state.players[i])) {
      const pl = state.plans[p.id];
      if (p.st.boundNow) { ev(state, { t: 'status', p: p.id, text: `${p.name} is Bound and can't move!` }); continue; }
      if (same(pl.move, p.pos)) { ev(state, { t: 'move', p: p.id, from: { ...p.pos }, to: { ...p.pos }, text: `${p.name} holds position at ${tileName(p.pos)}.` }); continue; }
      const from = { ...p.pos };
      if (isCracked(state, p.id, pl.move) && !same(pl.move, from)) continue;
      p.pos = { ...pl.move };
      p.turnFlags.moved = true;
      // Naruto stepping onto a clone swaps with it
      const ci = p.sig.clones.findIndex(c => same(c, p.pos));
      if (ci >= 0) { p.sig.clones[ci].r = from.r; p.sig.clones[ci].c = from.c; }
      if (!same(from, p.pos)) ev(state, { t: 'move', p: p.id, from, to: { ...p.pos }, text: `${p.name} moves to ${tileName(p.pos)}.` });
    }
  },

  traps(state) {
    const steps = [];
    for (const d of state.order.map(i => state.players[i])) {
      const here = d.turnFlags.moved ? state.objects.filter(o => o.side === d.id && o.armed && same(o, d.pos)) : [];
      for (const o of here) {
        if (o.kind === 'shadow') {
          d.st.caught = true;
          ev(state, { t: 'trap', p: d.id, at: { ...d.pos }, kind: 'shadow', text: `${d.name} stepped into a hidden shadow — Caught! Their Action is cancelled.` });
          removeObj(state, o);
        } else if (o.kind === 'tag') {
          ev(state, { t: 'trap', p: d.id, at: { ...d.pos }, kind: 'tag', text: `An Explosive Tag goes off under ${d.name}!` });
          removeObj(state, o);
          steps.push(hitStep(o.owner, d.id, { amount: 12, label: 'Explosive Tag', kind: 'tool' }));
        }
      }
    }
    state.queue.unshift(...steps);
  },

  charged(state) {
    const landing = state.charged.filter(c => c.landTurn === state.turn).sort((x, y) => state.order.indexOf(x.owner) - state.order.indexOf(y.owner));
    state.charged = state.charged.filter(c => c.landTurn !== state.turn);
    const steps = [];
    for (const ch of landing) {
      const a = state.players[ch.owner], d = opp(state, a);
      const j = JUTSU[ch.jutsu];
      ev(state, { t: 'land', p: a.id, zone: ch.zone, jutsu: ch.jutsu, text: `${a.name}'s ${j.name} lands!` });
      popClonesIn(state, d, ch.zone);
      afterLand(state, a, d, ch);
      if (ch.zone.some(t => same(t, d.pos))) {
        const amount = calcDamage(state, a, d, j, {});
        steps.push(hitStep(a.id, d.id, { amount, label: j.name, jutsu: ch.jutsu, kind: j.type, nature: j.nature, effects: landEffects(ch) }));
      } else {
        ev(state, { t: 'miss', p: d.id, text: `${d.name} got clear of the zone!` });
        if (d.shinobi === 'shikamaru' && d.path === 'strategist') freeShadow(state, d);
      }
    }
    state.queue.unshift(...steps);
  },

  ko(state) { checkKO(state); },

  act(state) {
    const setup = state.phase === 'setup';
    if (!setup || state.plans.some(pl => pl.action)) ev(state, { t: 'phase', text: setup ? 'Setup' : 'Action phase' });
    const acts = [];
    for (const p of state.order.map(i => state.players[i])) {
      const pl = state.plans[p.id];
      const base = { pid: p.id, id: pl.action?.id || null, jid: null, target: null, skip: null };
      if (!pl.action || pl.action.id === 'none') { acts.push({ ...base, skip: p.st.caught && !setup ? 'caught' : 'none' }); continue; }
      if (pl.action.id === 'stunned') { acts.push({ ...base, skip: 'stunned' }); continue; }
      if (p.st.caught) { acts.push({ ...base, skip: 'caught' }); continue; }
      const id = pl.action.id;
      const copied = id.startsWith('copy:');
      const jid = copied ? id.slice(5) : id;
      const j = id === 'awaken' ? null : jutsuInfo(jid);
      const a = { ...base, jid, target: pl.action.target ? { ...pl.action.target } : null };
      // re-validate (state may have changed since planning) and pay now — the action is committed
      if (id !== 'awaken') {
        const cost = jutsuCost(state, p, id);
        const blocked = actionBlock(state, p, jid, {});
        if (cost > p.chakra || blocked) { acts.push({ ...a, skip: 'fizzle', why: blocked || `not enough ${usesStamina(p) ? 'stamina' : 'chakra'}` }); continue; }
        p.chakra -= cost;
        if (p.st.scalpel && !(jid in UNIVERSAL) && cost > 0) p.st.scalpel = false;
        if (j.nature === 'fire') p.lastFireTurn = state.turn;
        if (j.nature === 'lightning') p.turnFlags.usedLightning = true;
        if (jid === p.tool) p.toolUsed = true;
        if (jid === 'sharinganGenjutsu') p.sig.tomoe -= 3;
        if (a.target && p.st.blind && (j.pattern === 'tile' || j.pattern === 'cross')) { a.target = { ...pick(state, ALL_TILES) }; p.st.blind = false; a.blinded = true; }
      }
      acts.push(a);
    }
    // Actions count as simultaneous: defensive stances are up before anyone's attack lands.
    for (const a of acts) {
      if (a.skip) continue;
      const p = state.players[a.pid];
      if (a.jid === 'guard') p.st.guardNow = true;
      if (a.jid === 'charge') p.st.chargingNow = true;
      if (a.jid === 'mudWall') p.st.mudWallNow = true;
      if (a.jid === 'clayClone') p.st.clayClone = true;
      if (a.jid === 'genRelease') p.st.genImmune = true;
    }
    // Body Flicker happens before anything else in Phase 2.
    for (const a of acts) {
      if (a.skip || a.jid !== 'flicker') continue;
      const p = state.players[a.pid];
      const to = !p.st.boundNow && a.target && flickerTiles(state, p).some(t => same(t, a.target)) ? a.target : null;
      if (p.st.boundNow) ev(state, { t: 'status', p: p.id, text: `${p.name} is Bound and can't Body Flicker!` });
      if (to) { const from = { ...p.pos }; p.pos = { ...to }; ev(state, { t: 'move', p: p.id, from, to: { ...to }, text: `${p.name} Body Flickers to ${tileName(to)}!` }); }
      a.skip = 'done';
    }
    // Clash check uses where everyone will be after any dash.
    const attacks = acts.filter(a => !a.skip && a.id !== 'awaken' && !jutsuInfo(a.jid).charged && isAttack(jutsuInfo(a.jid)));
    if (attacks.length === 2) {
      const live = attacks.map(a => ({ a, p: state.players[a.pid], id: a.id, jid: a.jid, j: jutsuInfo(a.jid), target: a.target }));
      const saved = live.map(x => ({ ...x.p.pos }));
      for (const x of live) if (x.j.pattern === 'dash') { const to = dashTarget(state, x.p); if (to) x.p.pos = to; else x.dashBlocked = true; }
      for (const x of live) x.would = wouldHit(state, x, opp(state, x.p));
      live.forEach((x, i) => { x.p.pos = saved[i]; });
      if (live.every(x => x.would && clashable(x.j))) {
        const out = resolveClash(state, live);
        // the clash is announced when the first of the two actions plays out
        live[0].a.clashEvents = out;
        // both clashing shinobi dash in together when the clash plays out
        live[0].a.clashDashers = live.filter(x => x.j.pattern === 'dash').map(x => x.p.id);
        if (live[1].j.pattern === 'dash') live[1].a.dashDone = true;
        for (const x of live) if (x.cancelled) x.a.cancelled = true;
      }
    }
    state.queue.unshift(...acts.map(a => ({ op: 'actor', a })));
  },

  actor(state, step) {
    const a = step.a;
    const p = state.players[a.pid], d = opp(state, p);
    const say = (t, text, extra = {}) => ev(state, { t, p: p.id, text, ...extra });
    if (a.skip === 'none' || a.skip === 'done') return;
    if (a.skip === 'stunned') return say('status', `${p.name} is trapped in Genjutsu and can't act!`);
    if (a.skip === 'caught') return say('status', `${p.name} is held by the shadow — no action this turn.`);
    const j = a.id === 'awaken' ? null : jutsuInfo(a.jid);
    if (a.skip === 'fizzle') return say('fizzle', `${p.name} tries ${j.name}, but it fizzles (${a.why}).`);
    if (a.id === 'awaken') return awaken(state, p);
    const name = (a.id.startsWith('copy:') ? 'copied ' : '') + j.name;
    if (j.charged) return declareCharged(state, { p, id: a.id, jid: a.jid, j, target: a.target });
    if (isUtility(j)) return doUtility(state, { p, id: a.id, jid: a.jid, j, target: a.target });
    // attacks
    say('announce', `${p.name} uses ${name}${/[!?]$/.test(name) ? '' : '!'}`);
    if (a.blinded) say('status', `${p.name} is blinded — the jutsu goes astray!`);
    const live = { p, id: a.id, jid: a.jid, j, target: a.target };
    if (a.clashEvents) {
      for (const pid of a.clashDashers || []) {
        const x = { p: state.players[pid] };
        doDash(state, x);
        if (pid === p.id) live.dashBlocked = x.dashBlocked;
      }
      for (const e of a.clashEvents) ev(state, e);
    }
    if (a.cancelled) return say('fizzle', `${p.name}'s ${j.name} is overpowered in the clash.`);
    if (j.pattern === 'dash' && !a.dashDone && !(a.clashDashers || []).includes(p.id)) doDash(state, live);
    attackStep(state, { a: { pid: p.id, id: a.id, jid: a.jid, target: a.target, dashBlocked: live.dashBlocked } });
  },

  atk(state, step) { attackStep(state, step); },

  hit(state, step) { return hitStepRun(state, step); },

  end(state) { endOfTurn(state); },

  toAction(state) {
    if (state.stage === 'roundOver' || state.stage === 'matchOver') return;
    state.phase = 'action';
    state.plans = [null, null];
    state.stage = 'plan';
  },

  nextTurn(state) {
    if (state.stage === 'roundOver' || state.stage === 'matchOver') return;
    state.turn++;
    state.phase = 'setup';
    state.reads = [null, null];
    state.plans = [null, null];
    state.stage = 'plan';
  },
};

// ------------------------------------------------------------------ act helpers
function isUtility(j) { return j && (j.type === 'util' && j.pattern !== 'backcol') || (j && j.type === 'tool' && (j.pattern === 'self' || j.pattern === 'place')); }
function isAttack(j) { return !!j && !isUtility(j); }
function clashable(j) { return (j.type === 'tai' || j.type === 'nin' || j.type === 'gen') && !j.noClash && j.pattern !== 'charges'; }

function doUtility(state, a) {
  const { p, jid } = a;
  const d = opp(state, p);
  const say = text => ev(state, { t: 'status', p: p.id, text });
  if (a.id === 'awaken') return awaken(state, p);
  switch (jid) {
    case 'sweep': {
      p.sweepReady = state.turn + 3;
      const area = [{ ...p.pos }, ...neighbors(p.pos)];
      const gone = state.objects.filter(o => o.side === p.id && o.owner !== p.id && area.some(t => same(t, o)));
      state.objects = state.objects.filter(o => !gone.includes(o));
      let wiped = 0;
      for (const t of area) if (state.terrain[p.id][t.r][t.c]) { state.terrain[p.id][t.r][t.c] = null; wiped++; }
      const what = [gone.length ? `${gone.length} trap${gone.length > 1 ? 's' : ''}` : '', wiped ? `${wiped} tile${wiped > 1 ? 's' : ''} of terrain` : ''].filter(Boolean).join(' and ');
      say(`${p.name} clears the ground${what ? ` — ${what} destroyed` : ' — nothing there'}.`);
      break;
    }
    case 'guard': p.st.guardNow = true; p.chakra = Math.min(p.maxChakra, p.chakra + 1); if (p.shinobi === 'gaara') p.sig.sand = Math.min(10, p.sig.sand + 1); say(`${p.name} guards.`); break;
    case 'charge': p.st.chargingNow = true; p.chakra = Math.min(p.maxChakra, p.chakra + 4); say(`${p.name} charges chakra (+4).`); break;
    case 'multiClone': {
      const n = Math.min(2, maxClones(p) - p.sig.clones.length);
      for (let i = 0; i < n; i++) {
        const open = ALL_TILES.filter(t => !same(t, p.pos) && !p.sig.clones.some(c => same(c, t)) && !isCracked(state, p.id, t));
        if (!open.length) break;
        const t = pick(state, open); p.sig.clones.push({ r: t.r, c: t.c, age: 0 });
      }
      say(`${p.name}: Multi Shadow Clone Jutsu! (${p.sig.clones.length} clones)`); break;
    }
    case 'mysticPalm': p.sig.palms = (p.sig.palms || 0) + 1; heal(state, p, 15, 'Mystical Palm'); break;
    case 'genRelease': cleanse(p); p.st.genImmune = true; say(`${p.name} releases all Genjutsu.`); break;
    case 'dropWeights': p.sig.weightsDropped = true; p.sig.moveBonus += 1; say(`${p.name} drops the weights! (+1 movement)`); break;
    case 'sandArmor': p.sig.sand = Math.min(10, p.sig.sand + 4); say(`${p.name}'s sand gathers (+4 sand).`); break;
    case 'thirdEye': p.st.thirdEye = 3; say(`${p.name} opens the Third Eye.`); break;
    case 'layPlan': placeShadow(state, p, a.target); say(`${p.name} lays a plan…`); break;
    case 'thinkingPose': {
      p.chakra = Math.min(p.maxChakra, p.chakra + 3);
      const mine = state.objects.filter(o => o.kind === 'shadow' && o.owner === p.id);
      if (mine.length && a.target) { mine[0].r = a.target.r; mine[0].c = a.target.c; mine[0].armed = false; }
      say(`${p.name} thinks it through (+3 chakra).`); break;
    }
    case 'mudWall': p.st.mudWallNow = true; say(`${p.name} raises a Mud Wall.`); break;
    case 'hiddenMist': p.st.hiddenTurns = 1; say(`Mist rolls in — ${p.name} vanishes from sight.`); break;
    case 'c1Birds': placeClay(state, p, a.target, 3, p.path === 'saboteur'); say(`${p.name} sends out C1 birds.`); break;
    case 'c1Spiders': placeClay(state, p, a.target, 2, true); say(`${p.name} scatters C1 spiders…`); break;
    case 'clayClone': p.st.clayClone = true; say(`${p.name} leaves a Clay Clone.`); break;
    case 'tag': state.objects.push({ kind: 'tag', owner: p.id, side: d.id, r: a.target.r, c: a.target.c, hidden: true, armed: false }); say(`${p.name} hides an Explosive Tag.`); break;
    case 'smoke': p.st.hiddenTurns = 1; say(`${p.name} vanishes in a Smoke Bomb!`); break;
    case 'pill': p.chakra = Math.min(p.maxChakra, p.chakra + 5); say(`${p.name} eats a Soldier Pill (+5).`); break;
    case 'medkit': heal(state, p, 12, 'Medical Kit'); cleanse(p); break;
  }
}

function awaken(state, p) {
  const s = SHINOBI[p.shinobi];
  const viaSeal = p.gauge < CONST.gaugeMax;
  if (!viaSeal) p.gauge = 0;
  p.awakenUsed = true; p.awakenLeft = CONST.awakenTurns;
  if (p.shinobi === 'lee') { if (p.path === 'gates') p.sig.gates = 6; p.sig.peacock = true; }
  if (p.shinobi === 'sasuke') p.sig.tomoe = 3;
  if (p.shinobi === 'sakura') { p.st.healPerTurn = Math.round((8 * p.sig.seal) / 3); p.sig.seal = 0; }
  ev(state, { t: 'awaken', p: p.id, text: `${p.name} awakens — ${s.awakening.name}!` });
}

function heal(state, p, n, label) {
  if (n <= 0) return;
  const before = p.hp; p.hp = Math.min(p.maxHp, p.hp + n);
  ev(state, { t: 'heal', p: p.id, amount: p.hp - before, text: `${label}: ${p.name} heals ${p.hp - before}.` });
}
function cleanse(p) { Object.assign(p.st, { burn: false, scalpel: false, blind: false, noTaiNext: false, noGuardNext: false, stunNext: false, boundNext: false }); }

function placeShadow(state, p, t) {
  const d = opp(state, p);
  if (!t) return;
  const mine = state.objects.filter(o => o.kind === 'shadow' && o.owner === p.id);
  if (mine.length >= maxShadows(p)) removeObj(state, mine[0]);
  state.objects = state.objects.filter(o => !(o.kind === 'shadow' && o.owner === p.id && same(o, t)));
  state.objects.push({ kind: 'shadow', owner: p.id, side: d.id, r: t.r, c: t.c, hidden: true, armed: false });
}
function freeShadow(state, p) {
  const d = opp(state, p);
  const t = pick(state, ALL_TILES.filter(x => !same(x, d.pos)));
  placeShadow(state, p, t);
  ev(state, { t: 'status', p: p.id, text: `${p.name} slips another shadow into place.` });
}
function placeClay(state, p, t, n, hidden) {
  const d = opp(state, p);
  if (!t) t = { ...d.pos };
  const tiles = [t, ...shuffle(state, neighbors(t))].slice(0, n);
  for (const x of tiles) {
    state.objects = state.objects.filter(o => !(o.kind === 'clay' && o.owner === p.id && same(o, x)));
    state.objects.push({ kind: 'clay', owner: p.id, side: d.id, r: x.r, c: x.c, hidden: !!hidden, armed: true });
  }
  const mine = state.objects.filter(o => o.kind === 'clay' && o.owner === p.id);
  while (mine.length > 5) removeObj(state, mine.shift());
}
function shuffle(state, arr) { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const k = Math.floor(rand(state) * (i + 1)); [a[i], a[k]] = [a[k], a[i]]; } return a; }
function removeObj(state, o) { state.objects = state.objects.filter(x => x !== o); }

function declareCharged(state, a) {
  const { p, jid, j } = a;
  let zone;
  if (j.pattern === 'area') zone = ALL_TILES.map(t => ({ ...t }));
  else { const c = a.target || { ...opp(state, p).pos }; zone = [c, ...neighbors(c)]; }
  if (jid === 'rasenshuriken') { p.sig.clones.splice(0, 2); }
  state.charged.push({ owner: p.id, jutsu: jid, zone, landTurn: state.turn + 1, declaredTurn: state.turn });
  ev(state, { t: 'charge', p: p.id, zone, jutsu: jid, text: `${p.name} begins charging ${j.name}! The zone lights up.` });
}

function afterLand(state, a, d, ch) {
  if (ch.jutsu === 'rasenshuriken') {
    a.hp = Math.max(0, a.hp - 5);
    ev(state, { t: 'self', p: a.id, amount: 5, text: `${a.name} takes 5 recoil.` });
  }
  if (ch.jutsu === 'sandTsunami') {
    const tiles = [{ ...d.pos }, ...shuffle(state, ALL_TILES.filter(t => !same(t, d.pos)))].slice(0, 3);
    for (const t of tiles) setTerrain(state, d.id, t, 'sand', 4);
  }
  if (ch.jutsu === 'c2Dragon') {
    for (const t of shuffle(state, ALL_TILES).slice(0, 2)) state.objects.push({ kind: 'clay', owner: a.id, side: d.id, r: t.r, c: t.c, hidden: false, armed: true });
  }
  if (ch.jutsu === 'c3') for (const t of ch.zone) setTerrain(state, d.id, t, 'cracked', 3);
}
function landEffects() { return []; }

function setTerrain(state, side, t, type, turns) {
  const cur = state.terrain[side][t.r][t.c];
  if (cur?.type === 'cracked' && type !== 'cracked') return;
  state.terrain[side][t.r][t.c] = { type, turns };
}

function dashTarget(state, p) {
  if (terrainAt(state, p.id, p.pos)?.type === 'sand' && p.pos.c !== 2) return null;
  for (let c = 2; c > p.pos.c; c--) { const t = { r: p.pos.r, c }; if (!isCracked(state, p.id, t)) return t; }
  return { ...p.pos };
}
function doDash(state, a) {
  const p = a.p;
  const to = dashTarget(state, p);
  if (!to) { a.dashBlocked = true; ev(state, { t: 'status', p: p.id, text: `${p.name} is slowed by sand and can't dash!` }); return; }
  if (!same(to, p.pos)) { const from = { ...p.pos }; p.pos = to; ev(state, { t: 'move', p: p.id, from, to: { ...to }, dash: true, text: `${p.name} dashes to ${tileName(to)}!` }); }
}

/** Enemy tiles covered by an attack (in the defender's coordinates). */
export function coverage(state, a, d) {
  const { p, j } = a;
  const tgt = a.target;
  const dRows = r => [r - 1, r, r + 1].filter(x => x >= 0 && x < 3);
  const anyRow = p.shinobi === 'lee' && p.sig.peacock && isAwake(p);
  switch (j.pattern) {
    case 'row': return [0, 1, 2].map(c => ({ r: p.pos.r, c }));
    case 'col': return [0, 1, 2].map(r => ({ r, c: tgt?.c ?? 1 }));
    case 'tile': return tgt ? [tgt] : [];
    case 'cross': return tgt ? [tgt, ...neighbors(tgt)] : [];
    case 'area': return ALL_TILES.map(t => ({ ...t }));
    case 'frontcol': return [0, 1, 2].map(r => ({ r, c: 2 }));
    case 'backcol': return [0, 1, 2].map(r => ({ r, c: 0 }));
    case 'close': if (p.pos.c !== 2) return []; return (anyRow ? [0, 1, 2] : dRows(p.pos.r)).map(r => ({ r, c: 2 }));
    case 'closecross': { if (p.pos.c !== 2) return []; const c0 = { r: p.pos.r, c: 2 }; return [c0, ...neighbors(c0)]; }
    case 'dash': {
      if (a.dashBlocked) return [];
      const reach = j.reach || 3;
      const out = [];
      for (const r of (anyRow ? [0, 1, 2] : dRows(p.pos.r))) for (let c = 0; c < 3; c++) if (6 - p.pos.c - c <= reach) out.push({ r, c });
      return out;
    }
    case 'ambush': {
      const rows = [...new Set(p.sig.clones.map(c => c.r))];
      return rows.flatMap(r => [0, 1, 2].map(c => ({ r, c })));
    }
    case 'charges': return state.objects.filter(o => o.kind === 'clay' && o.owner === p.id).map(o => ({ r: o.r, c: o.c }));
    default: return [];
  }
}

function rangeOk(a, d) {
  const j = a.j;
  if (!j.range) return true;
  let [lo, hi] = j.range;
  if (a.jid === 'shadowPossession' && a.p.path === 'shadow') { lo = 2; hi = 6; }
  const dd = dist(a.p.pos, d.pos);
  return dd >= lo && dd <= hi;
}

function flightBlocks(a, d) {
  return d.shinobi === 'deidara' && d.pos.c === 0 && a.j.type === 'tai' && a.jid !== 'dynamicEntry' && ['close', 'dash', 'closecross'].includes(a.j.pattern);
}

function wouldHit(state, a, d) {
  if (a.j.pattern === 'charges') return katsuDamage(state, a.p, d) > 0;
  const cov = coverage(state, a, d);
  if (!cov.some(t => same(t, d.pos))) return false;
  if (!rangeOk(a, d)) return false;
  if (flightBlocks(a, d)) return false;
  if (a.j.needFront && a.p.pos.c !== 2) return false;
  if (d.st.mudWallNow && a.j.type === 'nin' && ['row', 'col', 'frontcol', 'backcol'].includes(a.j.pattern)) return false;
  if (a.j.pattern === 'ambush' && !a.p.sig.clones.some(c => c.r === d.pos.r)) return false;
  return true;
}

function natureOf(j) { const n = NATURES[j.nature]; return n?.counts || (j.nature ? [j.nature] : []); }
function natureBeats(j1, j2) { return natureOf(j1).some(n => natureOf(j2).includes(BEATS[n])); }

function resolveClash(state, attacks) {
  const out = [];
  const [A, B] = attacks;
  const order = { tai: 'gen', gen: 'nin', nin: 'tai' }; // key beats value
  let winner = null, both = false, cancelBoth = false;
  const tA = A.j.type, tB = B.j.type;
  const power = x => baseDamage(state, x.p, x.j, x.jid, opp(state, x.p), { peek: true });
  if (tA !== tB) {
    winner = order[tA] === tB ? A : B;
    const loser = winner === A ? B : A;
    // Hand seals take time: a faster shinobi's Taijutsu isn't stopped by a slower one's Ninjutsu — they trade
    if (loser.j.type === 'tai' && winner.j.type === 'nin' && (speedOf(loser.p) > speedOf(winner.p) || power(loser) > power(winner))) { winner = null; both = true; }
    // Lee Gate 5+: his Taijutsu beats Ninjutsu if its Power is higher
    else if (loser.p.shinobi === 'lee' && loser.p.sig.gates >= 5 && loser.j.type === 'tai' && winner.j.type === 'nin' && power(loser) > power(winner)) winner = loser;
  } else if (tA === 'tai') {
    const pa = power(A), pb = power(B);
    winner = pa > pb ? A : pb > pa ? B : null; if (!winner) both = true;
  } else if (tA === 'nin') {
    if (natureBeats(A.j, B.j) && !natureBeats(B.j, A.j)) winner = A;
    else if (natureBeats(B.j, A.j) && !natureBeats(A.j, B.j)) winner = B;
    else { const pa = power(A), pb = power(B); winner = pa > pb ? A : pb > pa ? B : null; if (!winner) cancelBoth = true; }
  } else {
    const ca = A.j.cost || 0, cb = B.j.cost || 0;
    winner = ca > cb ? A : cb > ca ? B : null; if (!winner) cancelBoth = true;
  }
  // Sasuke spends 2 Tomoe to win a clash he isn't winning
  {
    for (const x of [A, B]) {
      if (x.p.shinobi === 'sasuke' && winner !== x && x.p.sig.tomoe >= 2) {
        x.p.sig.tomoe -= 2; winner = x; both = false; cancelBoth = false;
        out.push({ t: 'status', p: x.p.id, text: `${x.p.name}'s Sharingan sees through it (−2 Tomoe)!` });
        break;
      }
    }
  }
  const nameOf = x => x.j.name;
  if (winner) {
    const loser = winner === A ? B : A;
    loser.cancelled = true;
    out.push({ t: 'clash', winner: winner.p.id, text: `CLASH! ${nameOf(winner)} overpowers ${nameOf(loser)}!`, types: [tA, tB] });
  } else if (cancelBoth) {
    A.cancelled = B.cancelled = true;
    out.push({ t: 'clash', winner: null, text: `CLASH! ${nameOf(A)} and ${nameOf(B)} cancel out in an explosion!`, types: [tA, tB] });
  } else if (both) {
    out.push({ t: 'clash', winner: null, text: `CLASH! ${nameOf(A)} and ${nameOf(B)} trade blows!`, types: [tA, tB] });
  }
  return out;
}

// ------------------------------------------------------------------ damage
function katsuDamage(state, p, d) {
  const per = p.path === 'saboteur' ? 11 : 9;
  let n = 0;
  for (const o of state.objects) if (o.kind === 'clay' && o.owner === p.id) {
    if (same(o, d.pos)) n += per; else if (manhattan(o, d.pos) === 1) n += 3;
  }
  return n;
}

function baseDamage(state, p, j, jid, d, opts = {}) {
  let dmg = j.dmg || 0;
  const clones = p.sig.clones.length;
  if (j.type === 'tai') {
    if (jid === 'uzumakiBarrage') dmg += 4 * Math.min(clones, 3);
    else if (p.shinobi === 'naruto') dmg += 3 * Math.min(clones, 3);
    if (p.shinobi === 'lee' && p.path === 'gates') dmg += 2 * p.sig.gates;
    if (p.shinobi === 'sakura' && p.path === 'brawler') dmg += 2 * countTerrain(state, d.id, 'cracked');
  }
  if (jid === 'chidori' && p.shinobi === 'sasuke' && p.path === 'avenger') dmg += 4;
  if (jid === 'rasengan' && clones > 0) dmg += p.path === 'swarm' ? 3 : 6;
  if (j.type === 'nin' && p.sig.sage > 0) dmg += 8;
  if (jid === 'sandBurial') { if (d.st.boundNow || (p.path === 'coffin' && terrainAt(state, d.id, d.pos)?.type === 'sand')) dmg = 24; }
  if (jid === 'neckBind') { if (d.st.caught || d.st.boundNow) dmg = 20; if (p.path === 'shadow') dmg += 6; }
  if (jid === 'katsu') dmg = katsuDamage(state, p, d);
  return dmg;
}
function countTerrain(state, side, type) { let n = 0; for (const t of ALL_TILES) if (terrainAt(state, side, t)?.type === type) n++; return n; }

export function calcDamage(state, p, d, j, a) {
  const jid = j.id;
  let dmg = baseDamage(state, p, j, jid, d);
  if (j.type === 'tai' && p.shinobi === 'sakura' && isAwake(p)) dmg *= 1.5;
  if (j.type === 'tai' && p.shinobi === 'lee' && p.path === 'drunken') dmg *= 0.5 + rand(state) * 1.5;
  if (j.type === 'nin' && natureOf(j).some(n => SHINOBI[d.shinobi].natures.includes(BEATS[n]))) dmg *= 1.25;
  if (natureOf(j).includes('lightning') && terrainAt(state, d.id, d.pos)?.type === 'water') dmg *= 1.5;
  const guardable = ['tai', 'nin', 'tool'].includes(j.type) && !j.pierce;
  if (d.st.guardNow && guardable) {
    if (jid === 'phoenixFlower') dmg = dmg * (10 / 12); else dmg *= 0.5;
  }
  if (d.st.chargingNow) dmg *= 1.25;
  if (d.st.mudWallNow && j.pattern === 'dash') dmg *= 0.5;
  if (state.turn >= CONST.pressureTurn) dmg *= 1.5;
  if (d.shinobi === 'lee' && j.type === 'gen') dmg *= 0.75;
  if (d.shinobi === 'sasuke' && isAwake(d)) dmg *= 0.5;
  return Math.max(0, Math.round(dmg));
}

function attackStep(state, step) {
  const p = state.players[step.a.pid], d = opp(state, p);
  const j = jutsuInfo(step.a.jid);
  const a = { p, id: step.a.id, jid: step.a.jid, j, target: step.a.target, dashBlocked: !!step.a.dashBlocked };
  const cov = coverage(state, a, d);
  // clones in the pattern pop (range permitting)
  if (j.pattern !== 'charges' && rangeOk(a, d)) popClonesIn(state, d, cov);
  // Lightning defuses clay: enemy charges on tiles a Lightning jutsu covers are destroyed
  if (natureOf(j).includes('lightning') && j.nature !== 'explosion') {
    const before = state.objects.length;
    state.objects = state.objects.filter(o => !(o.kind === 'clay' && o.owner === d.id && o.side === p.id && cov.some(t => same(t, o))));
    void before;
  }
  if (j.pattern === 'charges') popClonesIn(state, d, cov);
  // Kakashi's Copy Wheel
  if (d.shinobi === 'kakashi' && (j.type === 'nin' || j.type === 'gen') && !j.noCopy && !['katsu', 'rasenshuriken', 'sharinganGenjutsu'].includes(a.jid) && !a.id.startsWith('copy:')) {
    if (cov.some(t => t.r === d.pos.r)) copyJutsu(state, d, a.jid);
  }
  let hits = wouldHit(state, a, d);
  // Sasuke's Sharingan sees Taijutsu coming: 25% to slip a Close or Dash Taijutsu while he has a Tomoe
  if (hits && d.shinobi === 'sasuke' && d.sig.tomoe > 0 && j.type === 'tai' && ['dash', 'close', 'closecross'].includes(j.pattern) && rand(state) < 0.3) {
    ev(state, { t: 'miss', p: p.id, text: `${d.name}'s Sharingan reads ${p.name}'s ${j.name} — dodged!` });
    return;
  }
  // Naruto's Shadow Clones: a single-target attack may strike a clone instead (25% per clone, max 75%)
  if (hits && d.shinobi === 'naruto' && d.sig.clones.length && j.type === 'nin' && !j.sand && ['dash', 'close', 'tile'].includes(j.pattern) && rand(state) < Math.min(0.66, 0.33 * d.sig.clones.length)) {
    d.sig.clones.pop();
    ev(state, { t: 'pop', p: d.id, text: `Poof! ${p.name}'s ${j.name} hits a Shadow Clone instead!` });
    hits = false;
    a.decoyed = true;
  }
  // consume resources tied to the attack
  if (a.jid === 'rasengan' && p.sig.clones.length) p.sig.clones.pop();
  if (a.jid === 'cloneAmbush') {
    const i = p.sig.clones.findIndex(c => c.r === d.pos.r);
    p.sig.clones.splice(i >= 0 ? i : 0, 1);
  }
  if (a.jid === 'hiddenLotus') selfDamage(state, p, 10, 'Hidden Lotus strain');
  if (a.jid === 'primaryLotus') p.st.boundNext = true;
  if (j.type === 'nin' && p.sig.sage > 0) p.sig.sage = 0;
  if (a.jid === 'chidoriCurrent') p.st.currentNow = true;
  // terrain effects that land regardless of a dodge
  if (a.jid === 'groundShatter' && p.pos.c === 2) for (const t of cov) setTerrain(state, d.id, t, 'cracked', 3);
  if (a.jid === 'cherryImpact' && p.pos.c === 2) for (const t of cov) setTerrain(state, d.id, t, 'cracked', 3);

  if (!hits) {
    if (a.decoyed) { if (a.jid === 'katsu') state.objects = state.objects.filter(o => !(o.kind === 'clay' && o.owner === p.id)); return; }
    if (a.jid === 'katsu') state.objects = state.objects.filter(o => !(o.kind === 'clay' && o.owner === p.id));
    ev(state, { t: 'miss', p: p.id, tiles: cov, text: `${p.name}'s ${j.name} misses!` });
    if (d.shinobi === 'shikamaru' && d.path === 'strategist' && j.type !== 'util') freeShadow(state, d);
    return;
  }
  // zero-damage status attacks are not damage: no Substitution
  const effects = hitEffects(state, a, d);
  const amount = calcDamage(state, p, d, j, a);
  if (a.jid === 'katsu') state.objects = state.objects.filter(o => !(o.kind === 'clay' && o.owner === p.id));
  if (amount <= 0) {
    ev(state, { t: 'hit', p: p.id, target: d.id, amount: 0, tiles: cov, text: `${j.name} catches ${d.name}!` });
    applyEffects(state, p, d, effects, a);
    return;
  }
  state.queue.unshift(hitStep(p.id, d.id, { amount, label: j.name, jutsu: a.jid, kind: j.type, nature: j.nature, effects, tiles: cov, close: ['close', 'dash', 'closecross'].includes(j.pattern) }));
}

function hitEffects(state, a, d) {
  const e = [];
  switch (a.jid) {
    case 'fireball': e.push(['scorch']); break;
    case 'amaterasu': e.push(['burn'], ['scorch']); break;
    case 'heavenKick': e.push(['crackTile']); break;
    case 'scalpel': e.push(['scalpel']); break;
    case 'risingWind': e.push(['knockback']); break;
    case 'sandCoffin': e.push(['bound']); break;
    case 'shadowPossession': e.push(['bound'], ['noTai']); break;
    case 'flashTag': e.push(['blind']); break;
    case 'waterDragon': e.push(['water']); break;
    case 'ninken': e.push(['bound']); if (a.p.path === 'hound') e.push(['scent']); break;
    case 'thousandYears': e.push(['noGuard']); break;
    case 'wire': e.push(['bound']); break;
    case 'sharinganGenjutsu': e.push(['stun']); break;
  }
  return e;
}

function applyEffects(state, p, d, effects, a) {
  for (const [kind] of effects || []) {
    switch (kind) {
      case 'scorch': setTerrain(state, d.id, d.pos, 'scorched', p.path === 'flame' ? 99 : 2); break;
      case 'burn': d.st.burn = true; ev(state, { t: 'status', p: d.id, text: `Black flames cling to ${d.name}!` }); break;
      case 'crackTile': setTerrain(state, d.id, d.pos, 'cracked', 3); break;
      case 'scalpel': d.st.scalpel = true; break;
      case 'knockback': {
        const t = { r: d.pos.r, c: d.pos.c - 1 };
        if (t.c >= 0 && !isCracked(state, d.id, t)) { const from = { ...d.pos }; d.pos = t; ev(state, { t: 'move', p: d.id, from, to: { ...t }, text: `${d.name} is knocked back!` }); }
        break;
      }
      case 'bound':
        if (d.st.boundNow) { ev(state, { t: 'status', p: d.id, text: `${d.name} slips free — can't be Bound two turns running.` }); break; }
        d.st.boundNext = true; ev(state, { t: 'status', p: d.id, text: `${d.name} is Bound — no moving next turn!` }); break;
      case 'noTai': d.st.noTaiNext = true; break;
      case 'blind': d.st.blind = true; ev(state, { t: 'status', p: d.id, text: `${d.name} is blinded by the flash!` }); break;
      case 'water': setTerrain(state, d.id, d.pos, 'water', 3); break;
      case 'scent': d.st.scentBy = p.id; d.st.scentTurns = 2; break;
      case 'noGuard': d.st.noGuardNext = true; break;
      case 'stun':
        if (d.st.genImmune) { ev(state, { t: 'status', p: d.id, text: `${d.name} shrugs off the Genjutsu.` }); break; }
        d.st.stunNext = true; ev(state, { t: 'status', p: d.id, text: `${d.name} is caught in the Sharingan's Genjutsu!` }); break;
    }
  }
}

function popClonesIn(state, d, tiles) {
  if (!d.sig.clones.length) return;
  const before = d.sig.clones.length;
  d.sig.clones = d.sig.clones.filter(c => !tiles.some(t => same(t, c)));
  const n = before - d.sig.clones.length;
  if (n) ev(state, { t: 'pop', p: d.id, text: `Poof! ${n} of ${d.name}'s clones ${n > 1 ? 'were' : 'was'} hit.` });
}

function copyJutsu(state, k, jid) {
  if (k.copies.includes(jid) || k.jutsu.includes(jid)) return;
  k.copies.push(jid);
  const slots = k.path === 'copy' ? 2 : 1;
  while (k.copies.length > slots) k.copies.shift();
  ev(state, { t: 'status', p: k.id, text: `${k.name}'s Sharingan copies ${JUTSU[jid].name}!` });
}

function selfDamage(state, p, n, label) {
  p.hp = Math.max(0, p.hp - n);
  ev(state, { t: 'self', p: p.id, amount: n, text: `${label}: ${p.name} takes ${n}.` });
}

// ------------------------------------------------------------------ hits & substitution
function hitStep(src, tgt, inst) { return { op: 'hit', inst: { src, tgt, ...inst }, answered: false, answer: null }; }

export function reactionOptions(state, pid, inst) {
  const d = state.players[pid];
  const out = [];
  if (inst.unavoidable) return out;
  if (d.shinobi === 'kakashi' && isAwake(d) && !d.turnFlags.kamuiUsed) out.push({ id: 'kamui', name: 'Kamui (free)' });
  if (d.shinobi === 'naruto' && d.jutsu.includes('cloneSwap') && d.sig.clones.length && (d.chakra >= 1 || isAwake(d))) out.push({ id: 'cloneSwap', name: 'Clone Swap (1 chakra)' });
  if (d.subs > 0) out.push({ id: 'stock', name: `Substitution (${d.subs} left)` });
  return out;
}

function hitStepRun(state, step) {
  const { inst } = step;
  const d = state.players[inst.tgt], a = state.players[inst.src];
  if (d.hp <= 0 && !state.suddenDeath) { /* still applies */ }
  const opts = reactionOptions(state, d.id, inst);
  if (!step.answered && opts.length) {
    state.prompt = {
      kind: 'reaction', player: d.id, amount: inst.amount, label: inst.label, from: a.id, options: opts,
      lethal: inst.amount >= d.hp, text: `${inst.label} is about to hit ${d.name} for ${inst.amount}!`,
    };
    state.stage = 'prompt';
    return 'wait';
  }
  const choice = step.answer?.use;
  const ok = opts.find(o => o.id === choice);
  if (ok) {
    const from = { ...d.pos };
    if (ok.id === 'cloneSwap') {
      const c = d.sig.clones.shift();
      d.pos = { r: c.r, c: c.c };
      if (!isAwake(d)) d.chakra -= 1;
      ev(state, { t: 'sub', p: d.id, from, to: { ...d.pos }, kind: 'clone', text: `Poof! It was a clone — ${d.name} swaps out of ${inst.label}!` });
    } else {
      d.turnFlags.subbed = true;
      if (ok.id === 'kamui') d.turnFlags.kamuiUsed = true; else { d.subs -= 1; (state.logs ||= []).push({ side: d.id, r: from.r, c: from.c }); }
      const open = ALL_TILES.filter(t => !same(t, d.pos) && !isCracked(state, d.id, t) && !d.sig.clones.some(c => same(c, t)));
      const want = validTile(step.answer.tile);
      const to = want && open.some(t => same(t, want)) ? want : pick(state, open.length ? open : [d.pos]);
      d.pos = { ...to };
      if (d.st.burn) d.st.burn = false;
      ev(state, { t: 'sub', p: d.id, from, to: { ...d.pos }, kind: ok.id, text: ok.id === 'kamui' ? `${d.name} phases through with Kamui!` : `Substitution! ${d.name} leaves a log behind and dodges ${inst.label}.` });
    }
    return;
  }
  // apply the hit
  let amount = inst.amount;
  if (d.shinobi === 'gaara' && !inst.unavoidable && inst.jutsu !== 'lightningBlade' && terrainAt(state, d.id, d.pos)?.type !== 'water') {
    const cost = isAwake(d) ? 0 : d.path === 'shield' ? 2 : 3;
    if (d.sig.sand >= cost && amount > 0) { d.sig.sand -= cost; amount = Math.round(amount / 2); ev(state, { t: 'status', p: d.id, text: `Ultimate Defense! Sand absorbs half.` }); }
  }
  d.hp = Math.max(0, d.hp - amount);
  d.turnFlags.dmgTaken += amount;
  if (d.shinobi === 'sasuke' && amount > 0 && !isAwake(d) && d.sig.tomoe > 0) d.sig.tomoe -= 1;
  d.gauge = Math.min(CONST.gaugeMax, d.gauge + Math.round(amount * 0.7));
  if (a.id !== d.id) a.gauge = Math.min(CONST.gaugeMax, a.gauge + Math.round(amount * 0.9));
  ev(state, { t: 'hit', p: a.id, target: d.id, amount, tiles: inst.tiles, jutsu: inst.jutsu, text: `${inst.label} hits ${d.name} for ${amount}!` });
  applyEffects(state, a, d, inst.effects, {});
  const steps = [];
  // Taijutsu interrupts a Charged jutsu declared this turn
  if (inst.kind === 'tai') {
    const ch = state.charged.find(c => c.owner === d.id && c.declaredTurn === state.turn);
    if (ch) { state.charged = state.charged.filter(c => c !== ch); ev(state, { t: 'fizzle', p: d.id, text: `${d.name}'s ${JUTSU[ch.jutsu].name} is interrupted!` }); }
    if (d.st.currentNow) steps.push(hitStep(d.id, a.id, { amount: 12, label: 'Chidori Current', kind: 'nin', nature: 'lightning', counter: true }));
  }
  if (inst.close && d.st.clayClone) { d.st.clayClone = false; steps.push(hitStep(d.id, a.id, { amount: 10, label: 'Clay Clone', kind: 'nin', counter: true })); }
  state.queue.unshift(...steps);
}

// ------------------------------------------------------------------ end of turn
function endOfTurn(state) {
  const steps = [];
  for (const p of state.players) {
    const d = opp(state, p);
    // damage over time (each is its own instance → Substitution allowed)
    if (p.st.burn) steps.push(hitStep(d.id, p.id, { amount: 4, label: 'Amaterasu burn', kind: 'nin' }));
    if (terrainAt(state, p.id, p.pos)?.type === 'scorched') steps.push(hitStep(d.id, p.id, { amount: 3, label: 'Scorched ground', kind: 'nin' }));
    if (d.shinobi === 'deidara' && isAwake(d) && !p.turnFlags.usedLightning) steps.push(hitStep(d.id, p.id, { amount: 5, label: 'C4 Karura', kind: 'nin', unavoidable: true }));
  }
  steps.push({ op: 'endB' });
  state.queue.unshift(...steps);
}

HANDLERS.endB = function (state) {
  for (const p of state.players) {
    const d = opp(state, p);
    // Lee's gates drain
    if (p.shinobi === 'lee' && p.sig.gates > 0) selfDamage(state, p, p.sig.gates, `Gate ${p.sig.gates} strain`);
    // regen
    p.chakra = Math.min(p.maxChakra, p.chakra + p.regen);
    // signatures
    if (p.shinobi === 'sasuke') {
      if (isAwake(p)) p.sig.tomoe = 3;
      else if (!p.turnFlags.dmgTaken && !p.turnFlags.subbed) p.sig.tomoe = Math.min(3, p.sig.tomoe + 1);
    }
    if (p.shinobi === 'sakura' && p.chakra >= 5 && !isAwake(p)) p.sig.seal = Math.min(5, p.sig.seal + 1);
    if (p.shinobi === 'sakura' && isAwake(p) && p.st.healPerTurn) heal(state, p, p.st.healPerTurn, 'Strength of a Hundred');
    if (p.shinobi === 'gaara') p.sig.sand = Math.min(10, p.sig.sand + 2);
    if (p.shinobi === 'naruto') {
      for (const c of p.sig.clones) c.age = (c.age || 0) + 1;
      if (p.path === 'sage') {
        const ripe = p.sig.clones.filter(c => c.age >= 3);
        if (ripe.length) { p.sig.clones = p.sig.clones.filter(c => c.age < 3); p.sig.sage = Math.min(3, p.sig.sage + ripe.length); ev(state, { t: 'status', p: p.id, text: `${p.name}'s clone dispels and returns Sage chakra!` }); }
      }
    }
    if (p.shinobi === 'shikamaru' && isAwake(p)) {
      for (const o of state.objects) if (o.kind === 'shadow' && o.owner === p.id) {
        if (o.r !== d.pos.r) o.r += Math.sign(d.pos.r - o.r); else if (o.c !== d.pos.c) o.c += Math.sign(d.pos.c - o.c);
      }
    }
    if (p.shinobi === 'lee' && p.path === 'drunken') {
      const opts = ALL_TILES.filter(t => manhattan(t, p.pos) === 1 && !isCracked(state, p.id, t));
      if (opts.length && rand(state) < 0.6) { const from = { ...p.pos }; p.pos = { ...pick(state, opts) }; ev(state, { t: 'move', p: p.id, from, to: { ...p.pos }, text: `${p.name} stumbles!` }); }
    }
    // awakening timer
    if (p.awakenLeft > 0) {
      p.awakenLeft--;
      if (p.awakenLeft === 0) { p.sig.peacock = false; p.st.healPerTurn = 0; ev(state, { t: 'status', p: p.id, text: `${p.name}'s Awakening fades.` }); }
    }
    // statuses: "next" becomes "now"
    const st = p.st;
    st.boundNow = st.boundNext; st.boundNext = false;
    st.stunNow = st.stunNext; st.stunNext = false;
    st.noTaiNow = st.noTaiNext; st.noTaiNext = false;
    st.noGuardNow = st.noGuardNext; st.noGuardNext = false;
    st.caught = false; st.guardNow = false; st.chargingNow = false; st.mudWallNow = false; st.genImmune = false; st.currentNow = false;
    if (st.hiddenTurns > 0) st.hiddenTurns--;
    if (st.thirdEye > 0) st.thirdEye--;
    if (st.scentTurns > 0 && --st.scentTurns === 0) st.scentBy = null;
  }
  // terrain countdown
  for (const side of [0, 1]) for (const t of ALL_TILES) {
    const cell = state.terrain[side][t.r][t.c];
    if (cell && cell.turns < 90) { cell.turns--; if (cell.turns <= 0) state.terrain[side][t.r][t.c] = null; }
  }
  for (const o of state.objects) o.armed = true;
  state.logs = [];
};

function checkKO(state) {
  const [a, b] = state.players;
  if (a.hp > 0 && b.hp > 0) return;
  if (a.hp <= 0 && b.hp <= 0) {
    a.hp = 1; b.hp = 1; state.suddenDeath = true;
    ev(state, { t: 'info', text: 'Double KO! Sudden death at 1 HP!' });
    return;
  }
  const w = a.hp > 0 ? a : b, l = opp(state, w);
  state.wins[w.id]++;
  ev(state, { t: 'ko', p: l.id, text: `${l.name} is down! ${w.name} takes round ${state.round}.` });
  state.queue = [];
  state.prompt = null;
  if (state.wins[w.id] >= CONST.roundsToWin) {
    state.stage = 'matchOver'; state.winner = w.id;
    ev(state, { t: 'match', p: w.id, text: `Shōbu ari! ${w.name} wins the match!` });
  } else {
    state.stage = 'roundOver'; state.roundResult = { winner: w.id, loser: l.id };
  }
}

/** Start the next round. `swap` lets the loser change one jutsu or their tool: {pid, out, in} | {pid, tool}. */
export function nextRound(state, swap) {
  if (state.stage !== 'roundOver') return;
  if (swap && state.roundResult && swap.pid === state.roundResult.loser) {
    const p = state.players[swap.pid];
    if (swap.tool && TOOLS[swap.tool]) p.tool = swap.tool;
    if (swap.out && swap.in && p.jutsu.includes(swap.out) && !p.jutsu.includes(swap.in)) p.jutsu[p.jutsu.indexOf(swap.out)] = swap.in;
  }
  state.round++; state.turn = 1; state.suddenDeath = false;
  for (const p of state.players) {
    const leftover = p.shinobi === 'deidara' && p.path === 'artist' ? state.objects.filter(o => o.kind === 'clay' && o.owner === p.id).length * 6 : 0;
    resetPlayer(p, { gauge: Math.min(CONST.gaugeMax, leftover) });
  }
  state.objects = []; state.logs = []; state.terrain = [blankTerrain(), blankTerrain()]; state.charged = [];
  state.plans = [null, null]; state.queue = []; state.prompt = null; state.roundResult = null;
  state.stage = 'plan'; state.phase = 'setup'; state.reads = [null, null];
  ev(state, { t: 'round', text: `Round ${state.round} — Begin!` });
}

export function clone(state) { return JSON.parse(JSON.stringify(state)); }
