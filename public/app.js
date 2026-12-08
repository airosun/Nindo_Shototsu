// Nindō Shōtotsu — UI. Vanilla JS, one module. Screens: home, builder, opponent pick, battle, Dex, How to Play.
import {
  createMatch, submitPlan, answerPrompt, nextRound, actionOptions, legalMoves, coverage, dist, band, tileName,
  positionHidden, objectVisible, scoutInfo, canRead, useRead, flickerTiles, isAwake, usesStamina, maxClones, maxShadows, jutsuCost, actionName, speedOf,
} from './engine/engine.js';
import { cpuPlan, cpuReact } from './engine/ai.js';
import { SHINOBI, ROSTER, JUTSU, UNIVERSAL, TOOLS, TYPES, NATURES, PATTERNS, CONST, ROWS, COLS, jutsuInfo, jutsuPool, defaultLoadout } from './engine/data.js';

const $app = document.getElementById('app');
const $ov = document.getElementById('overlay');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const same = (a, b) => a && b && a.r === b.r && a.c === b.c;
const sleep = ms => new Promise(r => setTimeout(r, ms));

const saved = (() => { try { return JSON.parse(localStorage.getItem('ns-settings') || '{}'); } catch { return {}; } })();
const app = {
  screen: 'home', mode: 'cpu', timerOn: saved.timerOn ?? true, fast: saved.fast ?? false,
  loadouts: [null, null], builder: null, match: null,
  ui: { plan: null, planner: null, played: 0, busy: false, timer: null, reactPick: null, banner: '', bannerKind: '' },
  presets: (() => { try { return JSON.parse(localStorage.getItem('ns-presets') || '{}'); } catch { return {}; } })(),
};
function saveSettings() { try { localStorage.setItem('ns-settings', JSON.stringify({ timerOn: app.timerOn, fast: app.fast })); } catch { /* private mode */ } }
function savePresets() { try { localStorage.setItem('ns-presets', JSON.stringify(app.presets)); } catch { /* ignore */ } }

// ------------------------------------------------------------------ shared bits
const typeChip = t => `<span class="chip" style="--c:${TYPES[t]?.color || '#555'}">${esc(TYPES[t]?.name || t)}</span>`;
const natChip = n => n && NATURES[n] ? `<span class="chip" style="--c:${NATURES[n].color}">${esc(NATURES[n].name)}</span>` : '';
const face = (sid, cls = '', aw = false) => {
  const s = SHINOBI[sid];
  const src = aw && s.awakenFace ? s.awakenFace : s.face;
  return `<img class="face ${cls}" src="${src}" alt="${esc(s.name)}" draggable="false">`;
};
function topbar(info = '') {
  return `<div class="topbar"><div class="brand" data-act="home"><img src="img/konoha-orange.png" alt=""><span><span class="b1">Nindō</span> Shōtotsu</span></div><div class="spacer"></div><div class="info">${info}</div></div>`;
}
function costLabel(sid) { return SHINOBI[sid].stamina ? 'stamina' : 'chakra'; }

// ------------------------------------------------------------------ home
function renderHome() {
  app.screen = 'home';
  closeOverlay();
  $app.innerHTML = `
  <div class="title">
    <img class="leaf" src="img/konoha-orange.png" alt="">
    <div class="logo"><span class="b1">Nindō</span> <span class="b2">Shōtotsu</span></div>
    <div class="kanji">忍道衝突</div>
    <p class="tagline">Ninja Way Clash — pick a shinobi, shape their Path and jutsu, and out-read your rival on two 3×3 grids. Every shinobi plays their own way.</p>
    <div class="menu">
      <button class="primary" data-act="mode" data-mode="cpu">Duel the CPU</button>
      <button data-act="mode" data-mode="local">Local 2-Player (pass the device)</button>
      <button disabled title="Coming in a later build">Online — coming soon</button>
      <div class="row" style="justify-content:center">
        <button class="ghost" data-act="dex">Shinobi Dex</button>
        <button class="ghost" data-act="help">How to Play</button>
      </div>
    </div>
    <div class="row settings">
      <label class="tog"><input type="checkbox" data-act="fast" ${app.fast ? 'checked' : ''}> Fast playback</label>
    </div>
  </div>`;
}

// ------------------------------------------------------------------ builder
function startBuilder(pid) {
  const prev = app.loadouts[pid];
  app.builder = prev ? { pid, ...JSON.parse(JSON.stringify(prev)) } : { pid, shinobi: null, path: null, jutsu: [], tool: 'pill' };
  app.screen = 'builder';
  renderBuilder();
}
function builderPick(sid) {
  const key = `${sid}`;
  const preset = app.presets[key];
  const d = preset || defaultLoadout(sid);
  Object.assign(app.builder, { shinobi: sid, path: d.path, jutsu: [...d.jutsu], tool: d.tool });
  renderBuilder();
}
function renderBuilder() {
  const b = app.builder;
  const who = app.mode === 'local' ? `Player ${b.pid + 1}` : 'You';
  let html = topbar(`${who} — build your loadout`) + `<div class="wrap">`;
  html += `<h3>1 · Choose a shinobi</h3><div class="roster">`;
  for (const sid of ROSTER) {
    const s = SHINOBI[sid];
    html += `<button class="rcard ${b.shinobi === sid ? 'sel' : ''}" data-act="pick" data-sid="${sid}">${face(sid)}<span class="nm">${esc(s.name)}</span><span class="ar">${esc(s.archetype)} · Spd ${s.speed}</span></button>`;
  }
  html += `</div>`;
  if (b.shinobi) {
    const s = SHINOBI[b.shinobi];
    html += `<div class="sig" style="margin-top:12px"><div class="row">${face(b.shinobi, 'lg')}<div><h2>${esc(s.name)}</h2><div class="muted small">${esc(s.era)} · ${esc(s.archetype)} · HP ${s.hp} · ${s.stamina ? 'Stamina' : 'Chakra'} ${s.chakra} · Speed ${s.speed} ${s.natures.map(natChip).join(' ')}</div><div class="small" style="margin-top:4px">${esc(s.blurb)}</div></div></div>
      <p class="small" style="margin:10px 0 0"><b>Signature — ${esc(s.signature.name)}.</b> ${esc(s.signature.text)}</p>
      <p class="small" style="margin:6px 0 0"><b>Awakening — ${esc(s.awakening.name)}.</b> ${esc(s.awakening.text)}</p></div>`;
    html += `<h3>2 · Choose a Path</h3><div class="opts">`;
    for (const [pid, p] of Object.entries(s.paths)) {
      const extra = p.jutsu ? ` Adds <b>${esc(JUTSU[p.jutsu].name)}</b>.` : '';
      html += `<button class="opt ${b.path === pid ? 'sel' : ''}" data-act="path" data-path="${pid}"><div class="t">${esc(p.name)}</div><div class="d">${esc(p.text)}${extra}</div></button>`;
    }
    html += `</div>`;
    const pool = jutsuPool(b.shinobi, b.path);
    b.jutsu = b.jutsu.filter(j => pool.includes(j));
    html += `<h3>3 · Bring 4 jutsu <span class="muted">(${b.jutsu.length}/4)</span></h3><div class="opts">`;
    for (const jid of pool) html += jutsuCard(jid, b.jutsu.includes(jid), 'jutsu');
    html += `</div><h3>4 · Ninja tool <span class="muted">(once per round)</span></h3><div class="opts">`;
    for (const t of Object.values(TOOLS)) html += `<button class="opt ${b.tool === t.id ? 'sel' : ''}" data-act="tool" data-tool="${t.id}"><div class="t">${esc(t.name)}</div><div class="d">${esc(t.desc)}</div></button>`;
    html += `</div><p class="small muted">Every shinobi also has: Strike, Kunai Throw, Guard, Charge Chakra, Body Flicker, Clear the Ground — and ${CONST.subStocks} Substitution stocks each round.</p>`;
    html += `<div class="stickybar"><button class="ghost" data-act="home">Back</button><div class="spacer"></div><button class="primary" data-act="ready" ${b.jutsu.length === 4 ? '' : 'disabled'}>${b.jutsu.length === 4 ? 'Ready' : `Pick ${4 - b.jutsu.length} more`}</button></div>`;
  } else {
    html += `<div class="stickybar"><button class="ghost" data-act="home">Back</button></div>`;
  }
  html += `</div>`;
  $app.innerHTML = html;
}
function jutsuCard(jid, sel, act) {
  const j = JUTSU[jid];
  const pat = j.pattern === 'reaction' ? 'Reaction' : (PATTERNS[j.pattern] || '').split(':')[0];
  return `<button class="opt ${sel ? 'sel' : ''}" data-act="${act}" data-jid="${jid}"><div class="t">${esc(j.name)}</div>
    <div class="d">${typeChip(j.type)} ${natChip(j.nature)} ${j.charged ? '<span class="chip" style="--c:#b8401a">Charged</span>' : ''} <span class="cost">${j.cost}</span> · ${esc(pat)}${j.path ? ' · <b>Path jutsu</b>' : ''}</div>
    <div class="d">${esc(j.desc)}</div></button>`;
}

function builderReady() {
  const b = app.builder;
  const lo = { shinobi: b.shinobi, path: b.path, jutsu: [...b.jutsu], tool: b.tool };
  app.loadouts[b.pid] = lo;
  app.presets[b.shinobi] = lo; savePresets();
  if (app.mode === 'local' && b.pid === 0) {
    showPass('Player 2 — build your loadout', 'Hand the device to Player 2.', () => startBuilder(1));
  } else if (app.mode === 'cpu') {
    renderOpponentPick();
  } else startMatch();
}

function renderOpponentPick() {
  app.screen = 'opp';
  let html = topbar('Choose your opponent') + `<div class="wrap"><h3>CPU opponent</h3><div class="roster">`;
  html += `<button class="rcard" data-act="cpuPick" data-sid="random"><div class="face" style="display:flex;align-items:center;justify-content:center;font-family:var(--display);font-size:28px">?</div><span class="nm">Random</span><span class="ar">Any shinobi</span></button>`;
  for (const sid of ROSTER) html += `<button class="rcard" data-act="cpuPick" data-sid="${sid}">${face(sid)}<span class="nm">${esc(SHINOBI[sid].name)}</span><span class="ar">${esc(SHINOBI[sid].archetype)}</span></button>`;
  html += `</div><div class="stickybar"><button class="ghost" data-act="rebuild">Back</button></div></div>`;
  $app.innerHTML = html;
}
function randomLoadout(sid) {
  return defaultLoadout(sid, Math.floor(Math.random() * 2));
}

// ------------------------------------------------------------------ match lifecycle
function startMatch() {
  app.tags = app.mode === 'cpu' ? ['You', 'CPU'] : ['P1', 'P2'];
  const short = lo => (lo.shinobi === 'lee' ? 'Lee' : SHINOBI[lo.shinobi].name.split(' ')[0]);
  const mirror = app.loadouts[0].shinobi === app.loadouts[1].shinobi;
  const players = app.loadouts.map((lo, i) => ({ ...lo, name: mirror ? `${short(lo)} (${app.tags[i]})` : short(lo), cpu: app.mode === 'cpu' && i === 1 }));
  app.match = createMatch({ players });
  app.ui = { plan: null, planner: null, played: 0, busy: false, timer: null, reactPick: null, banner: 'Round 1 — Begin!', bannerKind: '' };
  app.screen = 'battle';
  closeOverlay();
  step();
}

/** Called after every state change: play new events, then hand control to whoever must act. */
async function step() {
  const st = app.match;
  if (!st || app.screen !== 'battle') return;
  if (app.ui.busy) { app.ui.again = true; return; }
  app.ui.busy = true;
  stopTimer();
  do { app.ui.again = false; await playEvents(); } while (app.ui.again);
  app.ui.busy = false;
  if (st.stage === 'plan') return beginPlanning();
  if (st.stage === 'prompt') return beginPrompt();
  if (st.stage === 'roundOver') return showRoundOver();
  if (st.stage === 'matchOver') return showMatchOver();
}

function humanIds() { return app.mode === 'cpu' ? [0] : [0, 1]; }

function beginPlanning() {
  const st = app.match;
  // CPU plans first (so a Hound-scented human can never be "read" unfairly, and the CPU never sees human input)
  const before = st.seq;
  for (const p of st.players) if (p.cpu && !st.plans[p.id]) submitPlan(st, p.id, cpuPlan(st, p.id));
  // if that completed a phase, play it out before anyone plans the next one
  if (st.seq !== before || st.stage !== 'plan') return step();
  let next = st.players.filter(p => !p.cpu && !st.plans[p.id]).map(p => p.id);
  // a player scented by Kakashi's hounds plans first, so Kakashi can see the action type
  const waitsToRead = id => st.phase === 'action' && st.players[id].shinobi === 'sasuke' && st.players[id].sig.tomoe >= 2;
  const scouted = id => st.players[id].st.scentBy !== null || waitsToRead(1 - id);
  next.sort((a, b) => scouted(b) - scouted(a));
  const pid = next[0];
  if (pid === undefined) return;
  app.ui.plan = { move: { ...st.players[pid].pos }, action: null, target: null, openGate: false };
  app.ui.planner = pid;
  const phaseName = st.phase === 'setup' ? 'Phase 1: move & set up' : 'Phase 2: attack';
  if (app.mode === 'local') {
    renderBattle(null);
    showPass(`${app.tags[pid]} (${st.players[pid].name}) — ${phaseName}`, 'Pass the device. Only the planner should look!', () => renderBattle(pid));
  } else renderBattle(pid);
}

function lockIn() {
  const st = app.match, pid = app.ui.planner;
  if (pid === null || st.stage !== 'plan' || app.ui.busy || st.plans[pid]) return;
  stopTimer();
  const pl = app.ui.plan;
  const before = st.seq;
  submitPlan(st, pid, { move: pl.move, action: pl.action ? { id: pl.action, target: pl.target } : null, openGate: pl.openGate });
  app.ui.planner = null; app.ui.plan = null;
  // only skip playback if nothing resolved yet (the other local player still has to plan)
  if (st.seq === before && st.stage === 'plan') return beginPlanning();
  step();
}

function beginPrompt() {
  const st = app.match, pr = st.prompt, p = st.players[pr.player];
  if (p.cpu) {
    setTimeout(() => {
      answerPrompt(st, pr.player, cpuReact(st, pr.player));
      step();
    }, app.fast ? 150 : 450);
    return;
  }
  // reaction
  app.ui.reactPick = null;
  const go = () => { renderBattle(app.mode === 'local' ? pr.player : 0); showReaction(); };
  if (app.mode === 'local') showPass(`${app.tags[p.id]} (${p.name}) — incoming!`, 'Reaction window. Pass the device to the defender.', go); else go();
}
function showReaction() {
  const st = app.match, pr = st.prompt, me = st.players[pr.player];
  const att = st.players[pr.from];
  let mini = ['Back', 'Mid', 'Front'].map(x => `<div class="small muted">${x}</div>`).join('');
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    const t = { r, c };
    const pick = same(app.ui.reactPick, t);
    const here = same(me.pos, t);
    mini += `<div class="tile mine ${pick ? 'pick' : ''}" data-act="reactTile" data-r="${r}" data-c="${c}" title="${tileName(t)}">${here ? '•' : ''}</div>`;
  }
  const opts = pr.options.map(o => `<button class="${o.id === 'stock' ? 'primary' : ''}" data-act="react" data-use="${o.id}">${esc(o.name)}</button>`).join('');
  openOverlay(`<div class="modal">
    <h2>Incoming!</h2>
    <div class="muted">${esc(att.name)}'s <b>${esc(pr.label)}</b></div>
    <div class="dmg">${pr.amount}</div>
    ${pr.lethal ? '<div class="lethal">LETHAL</div>' : `<div class="muted small">You have ${me.hp} HP</div>`}
    <div class="small muted" style="margin-top:8px">Substitute to cancel this hit and reappear on a tile of your grid. Tap where to land (optional):</div>
    <div class="mini">${mini}</div>
    <div class="btns">${opts}<button class="ghost" data-act="react" data-use="none">Take the hit</button></div>
  </div>`);
}
function react(use) {
  const st = app.match, pr = st.prompt;
  if (!pr) return;
  stopTimer();
  closeOverlay();
  answerPrompt(st, pr.player, { use: use === 'none' ? null : use, tile: app.ui.reactPick });
  step();
}

// ------------------------------------------------------------------ timers
function startTimer(sec, onDone, barId, always = false) {
  stopTimer();
  if (!always && !app.timerOn) return;
  const end = Date.now() + sec * 1000;
  const tick = () => {
    const left = Math.max(0, end - Date.now());
    const bar = document.getElementById(barId);
    if (bar) bar.style.width = `${(100 * left) / (sec * 1000)}%`;
    const lbl = document.getElementById(barId + 'l');
    if (lbl) lbl.textContent = Math.ceil(left / 1000) + 's';
    if (left <= 0) { stopTimer(); onDone(); }
  };
  app.ui.timer = setInterval(tick, 250);
  tick();
}
function stopTimer() { if (app.ui.timer) clearInterval(app.ui.timer); app.ui.timer = null; }

// ------------------------------------------------------------------ playback
async function playEvents() {
  const st = app.match;
  const fresh = st.events.filter(e => e.seq > app.ui.played);
  if (!fresh.length) return;
  const viewer = app.mode === 'cpu' ? 0 : null;
  for (const e of fresh) {
    app.ui.played = e.seq;
    app.ui.banner = e.text; app.ui.bannerKind = e.t === 'clash' ? 'clash' : e.t === 'phase' ? 'phase' : e.t === 'announce' ? 'announce' : '';
    renderBattle(viewer, true, viewFromSnap(st, e.snap));
    if (e.t === 'hit' || e.t === 'self') { flashToken(e.target ?? e.p); floatAt(e.target ?? e.p, `-${e.amount}`); }
    if (e.t === 'heal') floatAt(e.p, `+${e.amount}`, 'heal');
    if (e.t === 'sub') floatAt(e.p, e.kind === 'clone' ? 'Poof!' : 'Log!', 'sub');
    if (e.tiles || e.zone) flashTiles(e);
    const wait = e.t === 'clash' ? 1400 : e.t === 'phase' ? 1000 : e.t === 'reveal' ? 900 : ['announce', 'move', 'hit', 'sub', 'land', 'ko', 'match', 'awaken', 'charge', 'trap'].includes(e.t) ? 1100 : 800;
    await sleep(app.fast ? wait * 0.4 : wait);
  }
  renderBattle(viewer, true);
}
/** A read-only copy of the match as it stood when an event happened, for one-at-a-time playback. */
function viewFromSnap(st, snap) {
  if (!snap) return st;
  return {
    ...st, objects: snap.objects, logs: snap.logs || [], terrain: snap.terrain, charged: snap.charged,
    players: st.players.map((p, i) => {
      const s = snap.players[i];
      return { ...p, pos: s.pos, hp: s.hp, chakra: s.chakra, subs: s.subs, gauge: s.gauge, awakenLeft: s.awakenLeft, awakenUsed: s.awakenUsed, copies: s.copies,
        sig: { ...p.sig, clones: s.clones, tomoe: s.tomoe, seal: s.seal, gates: s.gates, sand: s.sand, sage: s.sage } };
    }),
  };
}
function setBanner(text, kind) {
  app.ui.banner = text; app.ui.bannerKind = kind;
  const b = document.getElementById('banner');
  if (b) { b.textContent = text; b.className = 'banner ' + (kind || ''); }
}
function appendLog(e) {
  const l = document.getElementById('log');
  if (!l) return;
  const d = document.createElement('div');
  d.className = e.t; d.textContent = e.text;
  l.prepend(d);
}
function tokenEl(pid) { return document.querySelector(`.tok[data-real="${pid}"]`); }
function flashToken(pid) { const t = tokenEl(pid); if (t) { t.classList.remove('hit'); void t.offsetWidth; t.classList.add('hit'); } }
function floatAt(pid, text, cls = '') {
  const t = tokenEl(pid);
  if (!t) return;
  const f = document.createElement('div');
  f.className = 'float ' + cls; f.textContent = text;
  t.parentElement.appendChild(f);
  setTimeout(() => f.remove(), 1000);
}
function flashTiles(e) {
  const defender = e.t === 'hit' ? e.target : e.t === 'miss' || e.t === 'land' || e.t === 'charge' ? 1 - e.p : null;
  if (defender === null || defender === undefined) return;
  for (const t of e.tiles || e.zone || []) {
    const el = document.querySelector(`.tile[data-side="${defender}"][data-r="${t.r}"][data-c="${t.c}"]`);
    if (el) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
  }
}

// ------------------------------------------------------------------ battle render
let CUR = null; // the state being drawn (live match, or a playback snapshot)
function renderBattle(viewer, playback = false, view = null) {
  const st = view || app.match;
  CUR = st;
  const leftId = viewer ?? 0, rightId = 1 - leftId;
  const planning = !playback && app.ui.planner !== null && app.ui.planner === viewer && st.stage === 'plan';
  const info = `Round ${st.round} · Turn ${st.turn}${st.turn >= CONST.pressureTurn ? ' · <b style="color:var(--bad)">Final Clash</b>' : ''}`;
  let html = topbar(info) + `<div class="battle">`;
  html += bar(st.players[rightId], viewer);
  html += arena(st, viewer, leftId, rightId, planning);
  html += bar(st.players[leftId], viewer);
  html += `<div id="banner" class="banner ${app.ui.bannerKind || ''}">${esc(app.ui.banner || '')}</div>`;
  html += `<div class="log" id="log">${app.match.events.filter(e => e.seq <= app.ui.played).slice(-40).reverse().map(e => `<div class="${e.t}">${esc(e.text)}</div>`).join('')}</div>`;
  html += `<div class="row" style="margin-top:8px"><button class="ghost small" data-act="quit">Quit match</button><div class="spacer"></div><label class="tog small"><input type="checkbox" data-act="fast" ${app.fast ? 'checked' : ''}> Fast playback</label></div>`;
  html += `</div>`;
  if (planning) html += planPanel(st, viewer);
  $app.innerHTML = html;
}

function bar(p, viewer) {
  const s = SHINOBI[p.shinobi];
  const hpPct = (100 * p.hp) / p.maxHp;
  const hpCls = hpPct < 25 ? 'low' : hpPct < 55 ? 'mid' : '';
  const st = CUR;
  const subs = Array.from({ length: CONST.subStocks }, (_, i) => `<img src="img/logSubstitute.png" class="${i < p.subs ? '' : 'used'}" alt="">`).join('');
  const wins = Array.from({ length: CONST.roundsToWin }, (_, i) => `<i class="${i < st.wins[p.id] ? 'on' : ''}"></i>`).join('');
  const tags = statusTags(p, viewer);
  return `<div class="bar p${p.id}">${face(p.shinobi, '', isAwake(p))}
  <div>
    <div class="nm"><span class="tag">${esc(app.tags?.[p.id] || '')}</span> ${esc(p.name)} <span class="pips wins">${wins}</span> ${tags}</div>
    <div class="meter hp"><i class="${hpCls}" style="width:${hpPct}%"></i></div>
    <div class="stats"><span>HP <span class="v">${p.hp}/${p.maxHp}</span></span>
      <span>${usesStamina(p) ? 'Stamina' : 'Chakra'} <span class="v">${p.chakra}/${p.maxChakra}</span></span>
      <span title="Speed: the faster shinobi moves and acts first">Spd <span class="v">${speedOf(p)}</span></span>
      <span class="subs" title="Substitution stocks">${subs}</span>
      <span>${sigReadout(p, viewer)}</span></div>
    <div class="meter gg" title="Awakening gauge"><i style="width:${p.awakenUsed && !isAwake(p) ? 0 : p.gauge}%"></i></div>
  </div></div>`;
}

function sigReadout(p, viewer) {
  const st = CUR;
  const mine = viewer === p.id;
  switch (p.shinobi) {
    case 'naruto': return `Clones <span class="v">${p.sig.clones.length}/${maxClones(p)}</span>${p.path === 'sage' ? ` · Sage <span class="v">${p.sig.sage}</span>` : ''}`;
    case 'sasuke': return `Tomoe <span class="pips">${[0, 1, 2].map(i => `<i class="${i < p.sig.tomoe ? 'on' : ''}"></i>`).join('')}</span>`;
    case 'sakura': return `Yin Seal <span class="v">${p.sig.seal}/5</span>`;
    case 'lee': return p.path === 'gates' ? `Gate <span class="v">${p.sig.gates}</span>` : 'Drunken Fist';
    case 'gaara': return `Sand <span class="v">${p.sig.sand}/10</span>`;
    case 'shikamaru': { const n = st.objects.filter(o => o.kind === 'shadow' && o.owner === p.id).length; return `Shadows <span class="v">${n}/${maxShadows(p)}</span>${mine ? '' : ' hidden'}`; }
    case 'kakashi': return `Copy <span class="v">${p.copies.length ? p.copies.map(j => esc(JUTSU[j].name)).join(', ') : '—'}</span>`;
    case 'deidara': { const n = st.objects.filter(o => o.kind === 'clay' && o.owner === p.id).length; return `Clay <span class="v">${n}/5</span>`; }
  }
  return '';
}
function statusTags(p, viewer) {
  const t = [];
  if (isAwake(p)) t.push(`<span class="tag aw">${esc(SHINOBI[p.shinobi].awakening.name)} ${p.awakenLeft}</span>`);
  else if (p.gauge >= CONST.gaugeMax && !p.awakenUsed) t.push('<span class="tag aw">Awaken ready</span>');
  if (p.st.boundNow) t.push('<span class="tag bad">Bound</span>');
  if (p.st.stunNow) t.push('<span class="tag bad">Genjutsu</span>');
  if (p.st.noTaiNow) t.push('<span class="tag bad">No Taijutsu</span>');
  if (p.st.noGuardNow) t.push('<span class="tag bad">No Guard</span>');
  if (p.st.burn) t.push('<span class="tag bad">Black flames</span>');
  if (p.st.blind) t.push('<span class="tag bad">Blinded</span>');
  if (p.st.scalpel) t.push('<span class="tag bad">Scalpel +2</span>');
  if (p.st.hiddenTurns > 0) t.push('<span class="tag good">Hidden</span>');
  if (p.st.thirdEye > 0) t.push('<span class="tag good">Third Eye</span>');
  const ch = CUR.charged.find(c => c.owner === p.id);
  if (ch) t.push(`<span class="tag aw">Charging ${esc(JUTSU[ch.jutsu].name)}</span>`);
  return `<span class="status-tags">${t.join('')}</span>`;
}

function arena(st, viewer, leftId, rightId, planning) {
  const me = planning ? st.players[viewer] : null;
  const plan = planning ? app.ui.plan : null;
  const setupPhase = st.phase === 'setup';
  const legal = planning && setupPhase ? legalMoves(st, viewer, { openGate: plan.openGate }) : [];
  let cover = [], aimable = false, selfCover = [], ownAim = [];
  if (planning && plan.action) {
    const j = jutsuInfo(plan.action.replace('copy:', ''));
    const near = t => [t, { r: t.r - 1, c: t.c }, { r: t.r + 1, c: t.c }, { r: t.r, c: t.c - 1 }, { r: t.r, c: t.c + 1 }].filter(x => x.r >= 0 && x.r < 3 && x.c >= 0 && x.c < 3);
    if (j?.pattern === 'dash') selfCover = [{ r: plan.move.r, c: 2 }];
    else if (j?.pattern === 'sweep') selfCover = near(plan.move);
    else if (j && ['self', 'place'].includes(j.pattern)) selfCover = [plan.move];
    else if (j?.pattern === 'flicker') { ownAim = flickerTiles(st, me); selfCover = plan.target ? [plan.target] : []; }
    if (j && j.pattern && !['self', 'place', 'reaction'].includes(j.pattern)) {
      const pos = j.pattern === 'dash' ? { r: plan.move.r, c: 2 } : plan.move;
      const fakeMe = { ...me, pos };
      cover = coverage(st, { p: fakeMe, j, target: plan.target }, st.players[1 - viewer]);
    }
    aimable = !!j?.target && j.target !== 'ownTile';
  }
  const hdr = side => (side === leftId ? [0, 1, 2] : [2, 1, 0]).map(c => `<div class="colhdr">${COLS[c]}</div>`).join('');
  let html = `<div class="arena-wrap"><div class="arena">${hdr(leftId)}<div></div>${hdr(rightId)}`;
  for (let r = 0; r < 3; r++) {
    for (const c of [0, 1, 2]) html += tile(st, leftId, { r, c }, viewer, leftId, { legal, cover, aimable, plan, planning, selfCover, ownAim });
    if (r === 0) html += `<div class="river"></div>`;
    for (const c of [2, 1, 0]) html += tile(st, rightId, { r, c }, viewer, leftId, { legal, cover, aimable, plan, planning, selfCover, ownAim });
  }
  html += `</div>`;
  if (viewer !== null && !positionHidden(st, 1 - viewer, viewer)) {
    const moving = planning && setupPhase;
    const myPos = moving ? plan.move : st.players[viewer].pos;
    const d = dist(myPos, st.players[1 - viewer].pos);
    html += `<div class="rangebadge">${moving ? 'After your move' : 'Now'}: distance <b>${d}</b> · <b>${band(d)}</b> range${moving ? ' (if they stay put)' : ''}</div>`;
  }
  html += `</div>`;
  return html;
}

function tile(st, side, t, viewer, leftId, o) {
  const cls = ['tile', side === leftId ? 'mine' : 'theirs'];
  let attrs = `data-side="${side}" data-r="${t.r}" data-c="${t.c}"`;
  const planner = o.planning ? viewer : null;
  if (o.planning) {
    if (side === planner && o.legal.some(x => same(x, t))) { cls.push('legal'); attrs += ` data-act="move"`; }
    if (side === planner && same(o.plan.move, t) && st.phase === 'setup') cls.push('dest');
    if (side === planner && o.selfCover.some(x => same(x, t))) cls.push('cover-self');
    if (side === planner && o.ownAim.some(x => same(x, t))) { cls.push('legal'); attrs += ` data-act="aim"`; }
    if (side !== planner) {
      if (o.cover.some(x => same(x, t))) cls.push('cover');
      if (o.aimable) { cls.push('aimable'); attrs += ` data-act="aim"`; }
      if (same(o.plan.target, t)) cls.push('target');
    }
  }
  for (const ch of st.charged) if (ch.owner !== side && ch.zone.some(z => same(z, t))) { cls.push('zone'); if (ch.owner === viewer) cls.push('myzone'); }
  let inner = '';
  const terr = st.terrain[side][t.r][t.c];
  if (terr) inner += `<div class="terr ${terr.type}" title="${terr.type}"></div>`;
  for (const ob of st.objects) {
    if (ob.side !== side || !same(ob, t)) continue;
    const vis = viewer === null ? !ob.hidden : objectVisible(st, ob, viewer);
    if (!vis) continue;
    const label = ob.kind === 'shadow' ? '影' : ob.kind === 'clay' ? 'C1' : 'Tag';
    inner += `<span class="obj ${ob.kind} ${ob.hidden ? 'hid' : ''}">${label}</span>`;
  }
  if ((st.logs || []).some(l => l.side === side && same(l, t))) inner += `<img class="sublog" src="img/logSubstitute.png" alt="Substitution log">`;
  const p = st.players[side];
  const hidden = positionHidden(st, side, viewer ?? (1 - side));
  const aw = isAwake(p);
  const src = aw && SHINOBI[p.shinobi].awakenFace ? SHINOBI[p.shinobi].awakenFace : SHINOBI[p.shinobi].face;
  if (!hidden) {
    if (same(p.pos, t)) inner += `<img class="tok p${side} ${aw ? 'aw' : ''}" data-real="${side}" src="${src}" alt="">`;
    for (const cl of p.sig.clones) if (same(cl, t)) inner += `<img class="tok p${side} ${viewer === side ? 'clone' : ''}" src="${src}" alt="">`;
  } else if (side !== viewer) {
    // hidden: show nothing on the tile
  }
  return `<div class="${cls.join(' ')}" ${attrs} title="${tileName(t)}">${inner}</div>`;
}

function planPanel(st, pid) {
  const p = st.players[pid];
  const plan = app.ui.plan;
  const setup = st.phase === 'setup';
  let html = `<div class="panel"><div class="panel-in">`;
  html += `<div class="hd"><div><div class="small muted">Turn ${st.turn} · ${setup ? 'Phase 1 of 2' : 'Phase 2 of 2'}</div><b>${setup ? 'Move &amp; set up' : 'Attack, charge or defend'}</b></div><div class="spacer"></div><button class="primary" data-act="lock">Lock in</button></div>`;
  const s = scoutInfo(st, pid);
  if (s) html += `<div class="scout">${esc(s.via)}: ${s.waiting ? 'your target hasn\'t locked in yet.' : `they locked in <b>${s.type === 'none' ? 'no action' : esc(TYPES[s.type]?.name || s.type)}</b>.`}</div>`;
  if (setup) {
    html += `<div class="hint">${st.turn === 1 ? '<b>Turn 1:</b> pick your secret starting tile anywhere on your grid. ' : ''}Tap a <b>blue tile</b> to move (default: stay). Optionally add a <b>setup</b>: traps, terrain, clones, healing or prep. Attacks come in Phase 2, once you can see where everyone ended up.${p.st.boundNow ? ' <b>You are Bound — no moving.</b>' : ''}</div>`;
    if (p.shinobi === 'lee' && p.path === 'gates' && p.sig.gates < 6) html += `<div class="row" style="margin:6px 0"><label class="tog"><input type="checkbox" data-act="gate" ${plan.openGate ? 'checked' : ''}> Open Gate ${p.sig.gates + 1} (free; costs ${p.sig.gates + 1} HP per turn)</label></div>`;
  } else {
    html += `<div class="hint">Everyone has moved. Pick what to do: <b>orange</b> tiles show what it will hit. No pick = Guard.${p.st.caught ? ' <b>You are Caught in a shadow — no action this turn.</b>' : ''}</div>`;
    if (canRead(st, pid)) html += `<div class="row" style="margin:6px 0"><button data-act="useRead">Sharingan Read (2 Tomoe): see their action type</button></div>`;
    else if (p.shinobi === 'sasuke' && p.sig.tomoe >= 2 && !st.reads[pid] && !st.plans[1 - pid]) html += `<div class="hint">Sharingan Read is available once your opponent locks in.</div>`;
  }
  if (plan.action) {
    const j = jutsuInfo(plan.action.replace('copy:', ''));
    if (j?.target === 'ownTile') html += `<div class="hint" style="margin:4px 0"><b>Body Flicker:</b> tap a blue tile next to you${plan.target ? ` — flashing to ${tileName(plan.target)}` : ''}.</div>`;
    else if (j?.target) html += `<div class="hint" style="margin:4px 0"><b>Aim:</b> tap a red enemy tile${plan.target ? ` — aiming at ${tileName(plan.target)}` : ''}.</div>`;
  }
  const opts = actionOptions(st, pid, { openGate: plan.openGate });
  const groups = [['jutsu', 'Jutsu'], ['signature', 'Signature'], ['copy', 'Copied (Copy Wheel)'], ['awaken', 'Awakening'], ['basic', 'Basic'], ['tool', 'Ninja tool']];
  html += `<div class="acts">`;
  if (setup) html += `<button class="act ${!plan.action ? 'sel' : ''}" style="--c:#555" data-act="noSetup"><div class="t">No setup</div><div class="d">Just move.</div></button>`;
  for (const [g, label] of groups) {
    const list = opts.filter(o => o.group === g);
    if (!list.length) continue;
    html += `<div class="grouplbl">${label}</div>`;
    for (const o of list) {
      const pat = (PATTERNS[o.pattern] || '').split(':')[0];
      html += `<button class="act ${plan.action === o.id ? 'sel' : ''}" style="--c:${TYPES[o.type]?.color}" data-act="action" data-id="${esc(o.id)}" ${o.disabled ? 'disabled' : ''}>
        <div class="t">${esc(o.name)}${o.charged ? ' <span class="chip" style="--c:#b8401a">Charged</span>' : ''}<span class="cost">${o.cost}</span></div>
        <div class="d">${esc(TYPES[o.type]?.name || '')}${pat ? ' · ' + esc(pat) : ''}</div>
        ${o.disabled ? `<div class="why">${esc(o.disabled)}</div>` : `<div class="d">${esc(o.desc)}</div>`}</button>`;
    }
  }
  html += `</div></div></div>`;
  return html;
}

// ------------------------------------------------------------------ round / match end
function showRoundOver() {
  const st = app.match, rr = st.roundResult;
  const w = st.players[rr.winner], l = st.players[rr.loser];
  let swap = '';
  if (!l.cpu) {
    const pool = jutsuPool(l.shinobi, l.path).filter(j => !l.jutsu.includes(j));
    swap = `<div class="small muted" style="margin-top:10px">${esc(l.name)} may swap one jutsu or their tool:</div>
      <div class="row" style="justify-content:center;margin-top:6px">
        <select id="swOut"><option value="">— keep jutsu —</option>${l.jutsu.map(j => `<option value="${j}">${esc(JUTSU[j].name)}</option>`).join('')}</select>
        <span>→</span>
        <select id="swIn">${pool.map(j => `<option value="${j}">${esc(JUTSU[j].name)}</option>`).join('')}</select>
      </div>
      <div class="row" style="justify-content:center;margin-top:6px"><span class="small muted">or tool:</span>
        <select id="swTool"><option value="">— keep ${esc(TOOLS[l.tool].name)} —</option>${Object.values(TOOLS).filter(t => t.id !== l.tool).map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}</select></div>`;
  }
  openOverlay(`<div class="modal"><div class="big">Round ${st.round}</div><h2>${esc(w.name)} takes it!</h2>
    <div class="row" style="justify-content:center;margin-top:8px">${face(w.shinobi, 'lg')}</div>
    <div class="muted" style="margin-top:6px">Rounds: ${st.wins[0]} – ${st.wins[1]}</div>${swap}
    <div class="btns"><button class="primary" data-act="nextRound">Next round</button></div></div>`);
}
function doNextRound() {
  const st = app.match, rr = st.roundResult;
  let swap = null;
  const out = document.getElementById('swOut')?.value, inn = document.getElementById('swIn')?.value, tool = document.getElementById('swTool')?.value;
  if (tool) swap = { pid: rr.loser, tool };
  else if (out && inn) swap = { pid: rr.loser, out, in: inn };
  nextRound(st, swap);
  closeOverlay();
  app.ui.banner = `Round ${st.round} — Begin!`;
  step();
}
function showMatchOver() {
  const st = app.match, w = st.players[st.winner];
  openOverlay(`<div class="modal"><div class="shobu">Shōbu ari!</div>
    <div class="row" style="justify-content:center;margin-top:8px">${face(w.shinobi, 'lg', true)}</div>
    <h2 style="margin-top:8px">${esc(w.name)} wins</h2><div class="muted">Rounds ${st.wins[0]} – ${st.wins[1]}</div>
    <div class="btns"><button class="primary" data-act="rematch">Rematch</button><button data-act="rebuild">Change loadouts</button><button class="ghost" data-act="home">Home</button></div></div>`);
}

// ------------------------------------------------------------------ overlays
function openOverlay(html) { $ov.innerHTML = html; $ov.classList.remove('hidden'); }
function closeOverlay() { $ov.classList.add('hidden'); $ov.innerHTML = ''; }
let passCb = null;
function showPass(title, sub, cb) {
  passCb = cb;
  openOverlay(`<div class="modal"><img src="img/konoha-orange.png" style="width:70px" alt=""><h2 style="margin-top:6px">${esc(title)}</h2><div class="muted">${esc(sub)}</div><div class="btns"><button class="primary" data-act="passGo">I'm ready</button></div></div>`);
}

// ------------------------------------------------------------------ Dex + Help
function renderDex() {
  app.screen = 'dex';
  let html = topbar('Shinobi Dex') + `<div class="wrap"><div class="dexgrid">`;
  for (const sid of ROSTER) {
    const s = SHINOBI[sid];
    html += `<div class="card"><div class="row">${face(sid, 'lg')}<div><h2>${esc(s.name)}</h2><div class="muted small">${esc(s.era)} · ${esc(s.archetype)} · HP ${s.hp} · ${s.stamina ? 'Stamina' : 'Chakra'} ${s.chakra} · Speed ${s.speed} ${s.natures.map(natChip).join(' ')}</div></div></div>
      <p class="small"><b style="color:var(--accent)">${esc(s.signature.name)}.</b> ${esc(s.signature.text)}</p>
      <p class="small">${Object.values(s.paths).map(p => `<b>${esc(p.name)}:</b> ${esc(p.text)}${p.jutsu ? ` (adds ${esc(JUTSU[p.jutsu].name)})` : ''}`).join('<br>')}</p>
      <p class="small"><b>Awakening — ${esc(s.awakening.name)}:</b> ${esc(s.awakening.text)}</p>
      <table class="jt"><tr><th>Jutsu</th><th>Type</th><th>Cost</th><th>Effect</th></tr>
      ${jutsuPool(sid, Object.keys(s.paths).find(k => s.paths[k].jutsu) || Object.keys(s.paths)[0]).map(j => { const x = JUTSU[j]; return `<tr><td><b>${esc(x.name)}</b>${x.path ? '<br><span class="small muted">Path jutsu</span>' : ''}</td><td>${typeChip(x.type)} ${natChip(x.nature)}</td><td>${x.cost}</td><td class="small">${esc((PATTERNS[x.pattern] || '').split(':')[0])}. ${esc(x.desc)}</td></tr>`; }).join('')}
      </table></div>`;
  }
  html += `</div><h3>Ninja tools</h3><table class="jt">${Object.values(TOOLS).map(t => `<tr><td><b>${esc(t.name)}</b></td><td class="small">${esc(t.desc)}</td></tr>`).join('')}</table>
  <div class="stickybar"><button class="ghost" data-act="home">Back</button></div></div>`;
  $app.innerHTML = html;
}

function renderHelp() {
  app.screen = 'help';
  $app.innerHTML = topbar('How to Play') + `<div class="wrap help">
  <div class="card"><h2>1 · The arena</h2>
    <p>Each player owns a 3×3 grid. Rows are lanes (Top, Middle, Bottom); columns are Back, Mid and Front. You only move on your own grid.</p>
    <p><b>Range</b> is the number of columns between you: both in Front = <b>Close (2)</b>, 3–4 = <b>Mid</b>, 5–6 = <b>Far</b>. Switching rows is how you dodge.</p></div>
  <div class="card" style="margin-top:10px"><h2>2 · A turn</h2>
    <ol><li><b>Phase 1: move &amp; set up.</b> Both players secretly pick a Move (stay, or step one tile) and, optionally, a setup: traps, terrain, clones, healing or prep. Both moves play out (faster <b>Speed</b> first), traps trigger, any Charged jutsu from last turn lands, then setups resolve.</li>
    <li><b>Phase 2: attack.</b> Now you can see where everyone stands. Both players secretly pick an attack, a Charged jutsu, Guard, Charge Chakra and so on. The read is <i>what</i> they'll do: hit now, wind up something huge, or brace.</li>
    <li>Phase 2 actions play out one at a time in Speed order but count as simultaneous: a KO'd shinobi's attack still lands that turn. There are no timers.</li>
    <li>Whenever damage is about to land, the defender may spend a <b>Substitution stock</b> (${CONST.subStocks} per round) to cancel it and reappear anywhere on their grid.</li></ol></div>
  <div class="card" style="margin-top:10px"><h2>3 · The triangle</h2>
    <div class="tri">${typeChip('tai')} beats ${typeChip('gen')} beats ${typeChip('nin')} beats ${typeChip('tai')}</div>
    <p>If both attacks would hit each other, they <b>clash</b>: the triangle winner lands and the loser is cancelled. Same type: higher Power wins (Ninjutsu checks the nature wheel first: Fire › Wind › Lightning › Earth › Water › Fire). Hand seals take time: if a Taijutsu user is <b>faster</b> than the Ninjutsu user, or their blow has more Power, the two simply trade.</p></div>
  <div class="card" style="margin-top:10px"><h2>Dodging in Phase 2</h2>
    <p><b>Body Flicker</b> (1 chakra) flashes you to an adjacent tile before any Phase 2 attack lands. It beats aimed attacks, but it's your whole action — and you can't Flicker while Bound.</p></div>
  <div class="card" style="margin-top:10px"><h2>Clearing traps</h2>
    <p><b>Clear the Ground</b> (1 chakra, every 3 turns) destroys enemy shadows, tags and clay — and wipes terrain — on your tile and the 4 around it.</p></div>
  <div class="card" style="margin-top:10px"><h2>4 · Charged jutsu</h2>
    <p>The biggest jutsu are declared one turn and land the next, right after movement. Their zone lights up for both players — get out, or Substitute. Taking Taijutsu damage on the declare turn interrupts the charge.</p></div>
  <div class="card" style="margin-top:10px"><h2>5 · Signatures, Paths & Awakening</h2>
    <p>Every shinobi has a signature mechanic — clones, gates, sand, hidden shadows, clay, Sharingan reads. Pick one of two <b>Paths</b> to bend it, and bring 4 of their jutsu plus a ninja tool. Dealing and taking damage fills the <b>Awakening</b> gauge; when it's full, awaken as your Action for 3 turns, once per round.</p></div>
  <div class="card" style="margin-top:10px"><h2>6 · Winning</h2>
    <p>Reduce the opponent to 0 HP. Best of 3 rounds. From turn ${CONST.pressureTurn} of a round, <b>Final Clash</b>: all damage +50%.</p></div>
  <div class="stickybar"><button class="ghost" data-act="home">Back</button></div></div>`;
}

// ------------------------------------------------------------------ input
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const act = el.dataset.act;
  const st = app.match;
  switch (act) {
    case 'home': if (app.screen === 'battle' && st && st.stage !== 'matchOver' && !confirm('Leave this match?')) return; stopTimer(); app.match = null; app.screen = 'home'; renderHome(); break;
    case 'quit': if (confirm('Leave this match?')) { stopTimer(); app.match = null; renderHome(); } break;
    case 'mode': app.mode = el.dataset.mode; app.loadouts = [null, null]; startBuilder(0); break;
    case 'dex': renderDex(); break;
    case 'help': renderHelp(); break;
    case 'pick': builderPick(el.dataset.sid); break;
    case 'path': app.builder.path = el.dataset.path; renderBuilder(); break;
    case 'jutsu': {
      const b = app.builder, j = el.dataset.jid;
      if (b.jutsu.includes(j)) b.jutsu = b.jutsu.filter(x => x !== j);
      else if (b.jutsu.length < 4) b.jutsu.push(j);
      renderBuilder(); break;
    }
    case 'tool': app.builder.tool = el.dataset.tool; renderBuilder(); break;
    case 'ready': builderReady(); break;
    case 'rebuild': closeOverlay(); app.match = null; startBuilder(0); break;
    case 'cpuPick': {
      const sid = el.dataset.sid === 'random' ? ROSTER[Math.floor(Math.random() * ROSTER.length)] : el.dataset.sid;
      app.loadouts[1] = randomLoadout(sid);
      startMatch(); break;
    }
    case 'passGo': { const cb = passCb; passCb = null; closeOverlay(); cb && cb(); break; }
    case 'move': if (app.ui.plan) { app.ui.plan.move = { r: +el.dataset.r, c: +el.dataset.c }; renderBattle(app.ui.planner); } break;
    case 'aim': if (app.ui.plan) { app.ui.plan.target = { r: +el.dataset.r, c: +el.dataset.c }; renderBattle(app.ui.planner); } break;
    case 'action': {
      const pl = app.ui.plan;
      pl.action = el.dataset.id;
      const j = jutsuInfo(pl.action.replace('copy:', ''));
      if (j?.target === 'ownTile') pl.target = flickerTiles(st, st.players[app.ui.planner])[0] || null;
      else if (j?.target && !pl.target && st) { const foe = st.players[1 - app.ui.planner]; pl.target = positionHidden(st, foe.id, app.ui.planner) ? { r: 1, c: 1 } : { ...foe.pos }; }
      renderBattle(app.ui.planner); break;
    }
    case 'lock': lockIn(); break;
    case 'noSetup': app.ui.plan.action = null; app.ui.plan.target = null; renderBattle(app.ui.planner); break;
    case 'useRead': useRead(app.match, app.ui.planner); renderBattle(app.ui.planner); break;
    case 'react': react(el.dataset.use); break;
    case 'reactTile': app.ui.reactPick = { r: +el.dataset.r, c: +el.dataset.c }; document.querySelectorAll('.mini .tile').forEach(t => t.classList.toggle('pick', +t.dataset.r === app.ui.reactPick.r && +t.dataset.c === app.ui.reactPick.c)); break;
    case 'nextRound': doNextRound(); break;
    case 'rematch': closeOverlay(); startMatch(); break;
  }
});
document.addEventListener('change', e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  switch (el.dataset.act) {
    case 'timer': app.timerOn = el.checked; saveSettings(); break;
    case 'fast': app.fast = el.checked; saveSettings(); break;
    case 'gate': app.ui.plan.openGate = el.checked; if (!legalMoves(app.match, app.ui.planner, { openGate: el.checked }).some(t => same(t, app.ui.plan.move))) app.ui.plan.move = { ...app.match.players[app.ui.planner].pos }; renderBattle(app.ui.planner); break;
  }
});

renderHome();
