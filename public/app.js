// Nindō Shōtotsu client. A view of the server's state: it sends intents and draws what comes back.
/* global io */
const socket = io();
const app = document.getElementById('app');
const NAME_KEY = 'ns:name';
const SESSION_KEY = 'ns:session';

let view = null; // latest room view from the server
let error = '';

const TERRAIN = {
  '.': { cls: 'open', glyph: '' },
  F: { cls: 'forest', glyph: '🌲' },
  W: { cls: 'water', glyph: '〰' },
  C: { cls: 'cliff', glyph: '⛰' },
  G: { cls: 'grass', glyph: '🌾' },
  R: { cls: 'ruins', glyph: '🧱' },
};

const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const saveSession = s => { try { s ? localStorage.setItem(SESSION_KEY, JSON.stringify(s)) : localStorage.removeItem(SESSION_KEY); } catch {} };
const loadSession = () => { try { return JSON.parse(localStorage.getItem(SESSION_KEY)); } catch { return null; } };
const savedName = () => { try { return localStorage.getItem(NAME_KEY) || ''; } catch { return ''; } };

// ---------- server events ----------
socket.on('connect', () => {
  const s = loadSession();
  if (s?.code && s?.token) socket.emit('room:resume', s);
});
socket.on('room:joined', ({ code, token }) => saveSession({ code, token }));
socket.on('room:gone', () => { saveSession(null); view = null; render(); });
socket.on('room:state', v => {
  if (view?.status === 'over' && v.status === 'waiting') draft = null;
  view = v; error = ''; render();
});
socket.on('error:msg', msg => { error = msg; render(); toast(msg); });
socket.on('replay:data', data => { replay = { ...data, i: 0, playing: false }; render(); });

function act(intent) { socket.emit('room:act', intent); }

function leave() {
  replay = null; clearInterval(replayTimer);
  socket.emit('room:leave');
  saveSession(null);
  view = null;
  render();
}

// ---------- screens ----------
let page = null;     // 'howto' | 'dex' while no room is open
let dexData = null;
let dexPick = null;

function render() {
  if (!view && page === 'howto') return renderHowTo();
  if (!view && page === 'dex') return renderDex();
  if (!view) return renderTitle();
  if (view.status === 'waiting') return renderLobby();
  return renderMatch();
}

function topbar(extra = '') {
  return `<div class="topbar"><div class="brand" data-home><img src="img/konoha-orange.png" alt=""><span class="b1">Nindō</span> Shōtotsu</div><div class="spacer"></div>${extra}</div>`;
}

function renderTitle() {
  app.innerHTML = `
    ${topbar()}
    <div class="title">
      <img class="leaf" src="img/konoha-orange.png" alt="">
      <div class="logo"><span class="b1">Nindō</span> <span class="b2">Shōtotsu</span></div>
      <div class="kanji">忍道衝突</div>
      <p class="tagline">Lead a four-shinobi cell across the map. Steal the enemy's hidden Intel or wipe out their cell.</p>
      <div class="menu">
        <input id="name" maxlength="20" placeholder="Your name" value="${esc(savedName())}">
        <button class="primary" id="cpu">Play vs CPU</button>
        <button id="create">Create online room</button>
        <div class="join"><input id="code" maxlength="4" placeholder="CODE"><button id="join">Join</button></div>
        <div class="row" style="justify-content:center"><button class="ghost" id="howto">How to play</button><button class="ghost" id="dex">Shinobi Dex</button></div>
      </div>
      <div class="err">${esc(error)}</div>
    </div>`;
  const name = () => {
    const n = document.getElementById('name').value.trim();
    try { localStorage.setItem(NAME_KEY, n); } catch {}
    return n;
  };
  document.getElementById('cpu').onclick = () => socket.emit('room:create', { name: name(), vsCpu: true });
  document.getElementById('create').onclick = () => socket.emit('room:create', { name: name() });
  document.getElementById('join').onclick = () => socket.emit('room:join', { code: document.getElementById('code').value, name: name() });
  document.getElementById('howto').onclick = () => { page = 'howto'; render(); };
  document.getElementById('dex').onclick = () => { page = 'dex'; render(); };
  document.getElementById('code').onkeydown = e => { if (e.key === 'Enter') document.getElementById('join').click(); };
}

// ---------- team builder (lobby) ----------
const TEAM_KEY = 'ns:team';
let draft = null;       // { cell: [ids], leaderSkill }
let peek = null;        // shinobi id shown in the kit panel
const loadTeam = () => { try { return JSON.parse(localStorage.getItem(TEAM_KEY)); } catch { return null; } };
const saveTeam = t => { try { localStorage.setItem(TEAM_KEY, JSON.stringify(t)); } catch {} };
const MOVE_ICON = { standard: '🚶', swift: '💨', aerial: '🪽', heavy: '🛡️' };
const NATURE_ICON = { fire: '🔥', wind: '🌪️', lightning: '⚡', earth: '🪨', water: '💧', none: '·' };

function kitHtml(s, live) {
  const line = (label, k) => k ? `<div class="kit"><span class="slot">${label}</span><b>${esc(k.name)}</b>${live && label === 'Ultimate' ? ` <span class="cd ${live.cd === 0 ? 'ready' : ''}">${live.cd === 0 ? 'Ready' : `in ${live.cd}`}</span>` : ''}<div class="small muted">${esc(k.desc)}</div></div>` : '';
  return line('Jutsu', s.jutsu) + line('Ultimate', s.ultimate) + line('Support', s.support) + line('Stance', s.stance) + line('Technique', s.technique) + line('Aura', s.aura);
}

function renderLobby() {
  const me = view.seats[view.you];
  const roster = view.roster || [];
  const byId = Object.fromEntries(roster.map(s => [s.id, s]));
  if (!draft) {
    const saved = me.team || loadTeam();
    draft = saved && saved.cell?.every(id => byId[id]) ? { cell: [...saved.cell], leaderSkill: saved.leaderSkill } : { cell: [], leaderSkill: view.leaderSkillList[0].id };
    if (!me.team && draft.cell.length === 4) act({ type: 'team', ...draft });
  }
  const sent = me.team && JSON.stringify(me.team) === JSON.stringify(draft);
  const seat = (s, i) => s
    ? `<div class="card seat p${i}"><span class="dot"></span><b>${esc(s.name)}</b>${i === view.you ? ' <span class="muted small">(you)</span>' : ''}
         <span class="state ${s.ready ? 'ok' : ''}">${s.ready ? 'Ready' : !s.connected ? 'Disconnected' : s.team ? 'Cell picked' : 'Picking a cell'}</span></div>`
    : `<div class="card seat empty"><span class="dot"></span>Waiting for an opponent…</div>`;
  const online = !view.seats.some(s => s?.isCpu);
  const ls = view.leaderSkillList.find(l => l.id === draft.leaderSkill);
  const p = peek && byId[peek];
  app.innerHTML = `
    ${topbar('<button class="ghost" id="leave">Leave</button>')}
    <div class="wrap"><div class="lobby wide">
      ${online ? `<div class="muted small" style="text-align:center">Room code. Share it with your opponent.</div><div class="code">${esc(view.code)}</div>` : '<h2 style="text-align:center">Match vs CPU</h2>'}
      <div class="seats">${view.seats.map(seat).join('')}</div>
      <div class="card"><h3>Map</h3>
        ${view.you === 0
          ? `<select id="mappick"><option value="random" ${view.mapChoice === 'random' ? 'selected' : ''}>Random</option>${view.mapList.map(mp => `<option value="${mp.id}" ${view.mapChoice === mp.id ? 'selected' : ''}>${esc(mp.name)}</option>`).join('')}</select>`
          : `<div>${esc(view.mapChoice === 'random' ? 'Random' : view.mapList.find(mp => mp.id === view.mapChoice)?.name)}</div><div class="small muted">The room host picks the map.</div>`}
      </div>
      <div class="card">
        <h3>Your cell (${draft.cell.length}/4)</h3>
        <div class="cell">${[0, 1, 2, 3].map(i => {
          const s = byId[draft.cell[i]];
          return s ? `<button class="cellslot" data-slot="${i}"><img src="sprites/${esc(s.sprite)}" alt=""><span>${i === 0 ? '★ ' : ''}${esc(s.name)}</span></button>`
                   : `<div class="cellslot empty">${i === 0 ? '★ Leader' : 'Empty'}</div>`;
        }).join('')}</div>
        <p class="small muted">The first slot is your Cell Leader (★, worth 2 KO points). Tap a picked shinobi to make it the leader; tap it again in the list to remove it.</p>
        <label class="small muted">Leader Skill</label>
        <select id="lskill">${view.leaderSkillList.map(l => `<option value="${l.id}" ${l.id === draft.leaderSkill ? 'selected' : ''}>${esc(l.name)}</option>`).join('')}</select>
        <div class="small muted" style="margin-top:6px">${esc(ls?.desc)}</div>
      </div>
      <div class="roster">${roster.map(s => `
        <button class="rcard ${draft.cell.includes(s.id) ? 'picked' : ''} ${peek === s.id ? 'peek' : ''}" data-id="${s.id}">
          <img src="sprites/${esc(s.sprite)}" alt="">
          <b>${esc(s.name)}</b>
          <span class="tags">${MOVE_ICON[s.moveType]} ${s.range === 1 ? '⚔️1' : '🎯2'} ${NATURE_ICON[s.nature]}</span>
        </button>`).join('')}</div>
      ${p ? `<div class="card info-kit"><div class="row"><img class="face" src="sprites/${esc(p.sprite)}" alt=""><div><b>${esc(p.name)}</b>
          <div class="small muted">${MOVE_NAMES[p.moveType]} (Move ${p.moveType === 'swift' ? 3 : p.moveType === 'heavy' ? 1 : 2}) · Range ${p.range} · ${STYLE[p.style]} · ${NATURE[p.nature]}</div>
          <div class="stats"><span>HP <b>${p.hp}</b></span><span>Atk <b>${p.atk}</b></span><span>Spd <b>${p.spd}</b></span><span>Def <b>${p.def}</b></span><span>Res <b>${p.res}</b></span></div></div></div>
          ${kitHtml(p)}</div>` : ''}
      <div class="actionbar sticky">
        <button id="randomteam">Random cell</button>
        <button id="saveteam" ${draft.cell.length === 4 && !sent ? '' : 'disabled'}>${sent ? 'Cell saved' : 'Save cell'}</button>
        <button class="primary" id="ready" ${me.team || draft.cell.length === 4 ? "" : "disabled"}>${me.ready ? 'Cancel ready' : 'Ready'}</button>
      </div>
      <div class="err">${esc(error)}</div>
    </div></div>`;
  document.getElementById('leave').onclick = () => { draft = null; leave(); };
  document.getElementById('ready').onclick = () => {
    if (!sent && draft.cell.length === 4) { saveTeam(draft); act({ type: 'team', ...draft }); }
    act({ type: 'ready' });
  };
  document.getElementById('saveteam').onclick = () => { saveTeam(draft); act({ type: 'team', ...draft }); };
  document.getElementById('randomteam').onclick = () => {
    const pool = [...roster].sort(() => Math.random() - 0.5);
    draft.cell = pool.slice(0, 4).map(s => s.id);
    draft.leaderSkill = view.leaderSkillList[Math.floor(Math.random() * view.leaderSkillList.length)].id;
    render();
  };
  document.getElementById('mappick')?.addEventListener('change', e => act({ type: 'map', map: e.target.value }));
  document.getElementById('lskill').onchange = e => { draft.leaderSkill = e.target.value; render(); };
  app.querySelectorAll('.rcard').forEach(b => b.onclick = () => {
    const id = b.dataset.id;
    peek = id;
    const i = draft.cell.indexOf(id);
    if (i >= 0) draft.cell.splice(i, 1);
    else if (draft.cell.length < 4) draft.cell.push(id);
    else toast('Your cell is full. Tap a picked shinobi to remove it.');
    render();
  });
  app.querySelectorAll('.cellslot[data-slot]').forEach(b => b.onclick = () => {
    const i = Number(b.dataset.slot);
    peek = draft.cell[i];
    if (i > 0) { const [x] = draft.cell.splice(i, 1); draft.cell.unshift(x); }
    render();
  });
}

let selected = null; // uid of the shinobi being moved
let target = null;   // "r,c" chosen for it, waiting for Confirm
let inspect = null;  // uid shown in the info panel
let attackTarget = null; // enemy uid picked for the selected shinobi
let supportTarget = null; // ally uid picked for the selected shinobi's support jutsu
let showDanger = false;
let showFullLog = false;
let confirmSurrender = false;
let replay = null;      // { map, frames, i, playing }
let seenCombat = 0;
const NATURE = { fire: 'Fire', wind: 'Wind', lightning: 'Lightning', earth: 'Earth', water: 'Water', none: 'No nature' };
const STYLE = { tai: 'Taijutsu', weapon: 'Weapon', nin: 'Ninjutsu', gen: 'Genjutsu' };

const MOVE_NAMES = { standard: 'Standard', swift: 'Swift', aerial: 'Aerial', heavy: 'Heavy' };
const COLS = 'ABCDEFGH';
const tileLabel = (r, c) => (view.you === 0 ? `${COLS[c]}${10 - r}` : `${COLS[7 - c]}${r + 1}`);

// ---------- Intel hiding (setup) ----------
let plan = [];        // [{ r, c, decoy }]
let planMode = 'real';

function planProblem(m) {
  const rules = m.setup.rules;
  const real = plan.filter(x => !x.decoy), decoys = plan.filter(x => x.decoy);
  if (real.length < rules.realScrolls || decoys.length < rules.decoys)
    return `Place ${rules.realScrolls - real.length} more real scroll(s) and ${rules.decoys - decoys.length} more decoy.`;
  for (let i = 0; i < plan.length; i++) for (let j = i + 1; j < plan.length; j++)
    if (Math.max(Math.abs(plan[i].r - plan[j].r), Math.abs(plan[i].c - plan[j].c)) < 2) return 'Scrolls need at least 1 tile between them.';
  const front = r => (view.you === 0 ? m.map.rows - 1 - r : r) === m.map.rows / 2 - 1;
  if (!real.some(x => front(x.r))) return 'At least 1 real scroll goes on your front line (dashed row).';
  return null;
}

function randomPlan(m) {
  const tiles = m.setup.hideable.map(k => k.split(',').map(Number));
  for (let t = 0; t < 3000; t++) {
    plan = [...tiles].sort(() => Math.random() - 0.5).slice(0, 4).map(([r, c], i) => ({ r, c, decoy: i === 3 }));
    if (!planProblem(m)) return;
  }
  plan = [];
}

function boardTiles(m, decorate) {
  const flip = view.you === 1;
  const rows = [...Array(m.map.rows).keys()], cols = [...Array(m.map.cols).keys()];
  const order = flip ? [...rows].reverse() : rows;
  const colOrder = flip ? [...cols].reverse() : cols;
  const fromBack = (r, seat) => (seat === 0 ? m.map.rows - 1 - r : r);
  return order.map(r => colOrder.map(c => {
    const k = `${r},${c}`;
    const t = TERRAIN[m.map.tiles[r][c]];
    const mine = fromBack(r, view.you), theirs = fromBack(r, 1 - view.you);
    const cls = ['tile', t.cls];
    if (mine <= 1) cls.push('zone-deploy-own');
    else if (theirs <= 1) cls.push('zone-deploy-enemy');
    else if (mine <= 4) cls.push('zone-intel-own');
    if (mine === 4) cls.push('front');
    const extra = decorate(r, c, k, cls) || '';
    return `<div class="${cls.join(' ')}" data-k="${k}"><span class="glyph">${t.glyph}</span>${extra}</div>`;
  }).join('')).join('');
}

function renderSetup() {
  const m = view.match;
  const done = m.setup.hidden[view.you];
  const unitAt = new Map(m.units.map(u => [`${u.r},${u.c}`, u]));
  const hideable = new Set(m.setup.hideable);
  if (done) plan = m.intel.own.map(x => ({ r: x.r, c: x.c, decoy: x.decoy }));
  const tiles = boardTiles(m, (r, c, k, cls) => {
    const p = plan.find(x => x.r === r && x.c === c);
    if (!done && hideable.has(k)) cls.push('hideable');
    const u = unitAt.get(k);
    let html = u ? `<div class="unit ${u.seat === view.you ? 'own' : 'enemy'}"><img src="sprites/${esc(u.sprite)}" alt="${esc(u.name)}" draggable="false">${u.leader ? '<span class="crown">★</span>' : ''}</div>` : '';
    if (p) html += `<span class="scroll own ${p.decoy ? 'decoy' : ''}">📜${p.decoy ? '<i>D</i>' : ''}</span>`;
    return html;
  });
  const real = plan.filter(x => !x.decoy).length, decoys = plan.filter(x => x.decoy).length;
  const rules = m.setup.rules;
  const problem = planProblem(m);
  const opp = view.seats[1 - view.you];
  app.innerHTML = `
    ${topbar('<button class="ghost" id="leave">Leave</button>')}
    <div class="wrap"><div class="match">
      <h2>Hide your Intel</h2>
      ${done
        ? `<div class="phase own">Intel hidden. Waiting for ${esc(opp?.name)}…</div>`
        : `<p class="muted small note">Tap the highlighted tiles in your Intel zone. ${rules.realScrolls} real scrolls and ${rules.decoys} decoy, at least 1 tile apart, with at least 1 real scroll on your front line. Tap a scroll to pick it up again.</p>
           <div class="actionbar">
             <button class="pill toggle ${planMode === 'real' ? 'on' : ''}" id="mode-real">Real scroll · ${rules.realScrolls - real} left</button>
             <button class="pill toggle ${planMode === 'decoy' ? 'on' : ''}" id="mode-decoy">Decoy · ${rules.decoys - decoys} left</button>
           </div>`}
      <div class="board">${tiles}</div>
      ${done ? '' : `<div class="err">${problem && plan.length === 4 ? esc(problem) : ''}</div>
        <div class="actionbar"><button id="random">Randomize</button><button id="clear" class="ghost">Clear</button>
        <button class="primary" id="hide" ${problem ? 'disabled' : ''}>Confirm hiding spots</button></div>`}
    </div></div>`;
  document.getElementById('leave').onclick = leave;
  if (done) return;
  document.getElementById('mode-real').onclick = () => { planMode = 'real'; render(); };
  document.getElementById('mode-decoy').onclick = () => { planMode = 'decoy'; render(); };
  document.getElementById('random').onclick = () => { randomPlan(m); render(); };
  document.getElementById('clear').onclick = () => { plan = []; render(); };
  document.getElementById('hide').onclick = () => act({ type: 'hideIntel', scrolls: plan });
  app.querySelector('.board').onclick = e => {
    const tile = e.target.closest('.tile');
    if (!tile || !hideable.has(tile.dataset.k)) return;
    const [r, c] = tile.dataset.k.split(',').map(Number);
    const i = plan.findIndex(x => x.r === r && x.c === c);
    if (i >= 0) plan.splice(i, 1);
    else {
      const left = mode => (mode === 'real' ? rules.realScrolls - plan.filter(x => !x.decoy).length : rules.decoys - plan.filter(x => x.decoy).length);
      if (left(planMode) <= 0) planMode = planMode === 'real' ? 'decoy' : 'real';
      if (left(planMode) <= 0) return toast('All scrolls placed. Tap one to move it.');
      plan.push({ r, c, decoy: planMode === 'decoy' });
      if (left(planMode) <= 0) planMode = planMode === 'real' ? 'decoy' : 'real';
    }
    render();
  };
}

function renderMatch() {
  const m = view.match;
  if (replay) return renderReplay();
  if (m.phase === 'setup') return renderSetup();
  plan = [];
  const myPhase = m.phase === 'battle' && m.activeSeat === view.you;
  if (!myPhase || (selected && !m.options[selected])) { selected = null; target = null; attackTarget = null; supportTarget = null; }
  if (inspect && !m.units.some(u => u.uid === inspect && u.hp > 0)) inspect = null;
  const flip = view.you === 1; // each player sees their own side at the bottom
  const rows = [...Array(m.map.rows).keys()];
  const cols = [...Array(m.map.cols).keys()];
  const order = flip ? [...rows].reverse() : rows;
  const colOrder = flip ? [...cols].reverse() : cols;
  const fromBack = (r, seat) => (seat === 0 ? m.map.rows - 1 - r : r);
  const unitAt = new Map(m.units.filter(u => u.hp > 0).map(u => [`${u.r},${u.c}`, u]));
  const opt = selected ? m.options[selected] : null;
  // Range preview: the selected shinobi, or else whichever unit is being inspected.
  const previewUid = selected || inspect;
  const preview = previewUid ? m.reach[previewUid] : null;
  const moveSet = new Set(preview?.moves || []);
  const atkSet = new Set((preview?.threat || []).filter(k => !moveSet.has(k)));
  const faint = !selected; // inspecting only: lighter colours
  const dangerSet = new Set();
  if (showDanger) for (const u of m.units) if (u.hp > 0 && u.seat !== view.you) for (const k of m.reach[u.uid].threat) dangerSet.add(k);
  const targetable = new Set(Object.keys(opt?.targets || {}));
  const supportable = new Set(Object.keys(opt?.supports || {}));
  const collectSet = new Set(opt?.collect || []);
  const searchedSet = new Set(m.searched || []);

  const tiles = order.map(r => colOrder.map(c => {
    const k = `${r},${c}`;
    const t = TERRAIN[m.map.tiles[r][c]];
    const mine = fromBack(r, view.you);
    const theirs = fromBack(r, 1 - view.you);
    const cls = ['tile', t.cls];
    if (mine <= 1) cls.push('zone-deploy-own');
    else if (theirs <= 1) cls.push('zone-deploy-enemy');
    else if (mine <= 4) cls.push('zone-intel-own');
    if (mine === 4) cls.push('front');
    if (moveSet.has(k)) cls.push(faint ? 'see-move' : 'can-move');
    if (atkSet.has(k)) cls.push(faint ? 'see-attack' : 'can-attack');
    if (dangerSet.has(k)) cls.push('danger');
    if (target === k) cls.push('target');
    if (collectSet.has(k)) cls.push('can-collect');
    if (searchedSet.has(k) && fromBack(r, 1 - view.you) >= 2 && fromBack(r, 1 - view.you) <= 4) cls.push('searched');
    const ownScroll = m.intel.own.find(x => x.r === r && x.c === c);
    const foeScroll = m.intel.enemy.find(x => x.r === r && x.c === c);
    const scroll = ownScroll
      ? `<span class="scroll own ${ownScroll.decoy ? 'decoy' : ''} ${ownScroll.collected ? 'gone' : ''} ${ownScroll.revealed ? 'exposed' : ''}" title="${ownScroll.decoy ? 'Your decoy' : 'Your Intel'}${ownScroll.revealed ? ' (revealed)' : ''}">📜${ownScroll.decoy ? '<i>D</i>' : ''}</span>`
      : foeScroll
        ? `<span class="scroll enemy ${foeScroll.collected ? 'gone' : ''}" title="Enemy scroll">📜${foeScroll.collected && foeScroll.decoy ? '<i>D</i>' : ''}</span>`
        : '';
    let u = unitAt.get(k);
    if (selected && target) {
      const sel = m.units.find(x => x.uid === selected);
      if (u === sel && target !== k) u = null; // it's shown at the target instead
      if (target === k) u = sel;
    }
    const unit = u ? `<div class="unit ${u.seat === view.you ? 'own' : 'enemy'} ${u.acted ? 'acted' : ''} ${u.uid === selected ? 'sel' : ''} ${targetable.has(u.uid) ? 'targetable' : ''} ${supportable.has(u.uid) ? 'supportable' : ''} ${u.uid === attackTarget || u.uid === supportTarget ? 'aimed' : ''}" data-uid="${u.uid}">
        <img src="sprites/${esc(u.sprite)}" alt="${esc(u.name)}" draggable="false">
        ${u.leader ? '<span class="crown" title="Cell Leader">★</span>' : ''}
        <span class="hpbar"><i style="width:${Math.round((u.hp / u.maxHp) * 100)}%"></i></span>
      </div>` : '';
    return `<div class="${cls.join(' ')}" data-k="${k}"><span class="glyph">${t.glyph}</span>${scroll}${unit}</div>`;
  }).join('')).join('');

  const opp = view.seats[1 - view.you];
  const info = inspect && m.units.find(u => u.uid === inspect);
  const sel = selected && m.units.find(u => u.uid === selected);
  let bar;
  if (m.phase === 'over') {
    const res = m.winner === null ? 'Draw' : m.winner === view.you ? 'Victory' : 'Defeat';
    const why = { intel: 'Full Intel', wipe: 'Wipe-out', time: 'Time-out', surrender: 'Surrender' }[m.endReason] || '';
    const asked = view.seats[view.you]?.rematch;
    const theyAsked = view.seats[1 - view.you]?.rematch;
    bar = `<div class="result ${res.toLowerCase()}">${res}</div><span class="pill">${why}</span><button id="replay">Watch replay</button>
      <button class="primary" id="rematch" ${asked ? 'disabled' : ''}>${asked ? 'Waiting for rematch…' : theyAsked ? 'Accept rematch' : 'Rematch'}</button><button class="primary" id="leave2">Back to title</button>`;
  } else if (!myPhase) {
    bar = `<div class="phase enemy">${esc(opp?.name)}'s phase…</div>`;
  } else if (sel && supportTarget) {
    const a = m.units.find(x => x.uid === supportTarget);
    const what = sel.support.type === 'heal' ? `+${Math.min(sel.support.amount, a.maxHp - a.hp)} HP` : sel.support.type === 'swap' ? 'trade places' : 'buff for the turn';
    bar = `<div class="phase own">${esc(sel.support.name)} on ${esc(a.name)} (${what})?</div>
      <button class="primary" id="dosupport">Use ${esc(sel.support.name)}</button><button class="ghost" id="cancel">Cancel</button>`;
  } else if (sel && attackTarget) {
    const foe = m.units.find(x => x.uid === attackTarget);
    const f = opt.targets[attackTarget].forecasts[target];
    const tag = side => (side.effective ? ' <span class="eff">Effective!</span>' : side.edge > 0 ? ' <span class="adv">▲ Nature</span>' : side.edge < 0 ? ' <span class="dis">▼ Nature</span>' : '');
    bar = `<div class="forecast">
        <div class="fside own"><b>${esc(sel.name)}</b><div class="hpline">${sel.hp} → <b class="${f.attacker.hpAfter === 0 ? 'ko' : ''}">${f.attacker.hpAfter}</b></div>
          <div class="dmg">${f.attacker.dmg}${f.attacker.hits > 1 ? ' ×2' : ''}${tag(f.attacker)}${f.attacker.ult ? ` <span class="eff">${esc(sel.ultimate.name)}!</span>` : ''}</div></div>
        <div class="vs">VS</div>
        <div class="fside enemy"><b>${esc(foe.name)}</b><div class="hpline">${foe.hp} → <b class="${f.defender.hpAfter === 0 ? 'ko' : ''}">${f.defender.hpAfter}</b></div>
          <div class="dmg">${f.counters ? `${f.defender.dmg}${f.defender.hits > 1 ? ' ×2' : ''}${tag(f.defender)}` : '<span class="muted">No counter</span>'}${f.defender.ult ? ` <span class="eff">${esc(foe.ultimate.name)}!</span>` : ''}</div></div>
      </div>
      <button class="danger" id="attack">Attack</button><button class="ghost" id="cancel">Cancel</button>`;
  } else if (sel && target) {
    bar = `<div class="phase own">Move ${esc(sel.name)} to ${tileLabel(...target.split(',').map(Number))}?</div>
      ${collectSet.has(target) ? '<button class="primary gold" id="collect">Collect scroll</button>' : ''}
      <button class="${collectSet.has(target) ? '' : 'primary'}" id="confirm">Wait here</button><button class="ghost" id="cancel">Cancel</button>`;
  } else if (sel) {
    bar = `<div class="phase own">Pick a blue tile${targetable.size ? ' or an enemy to attack' : ''} for ${esc(sel.name)}.</div><button class="ghost" id="cancel">Cancel</button>`;
  } else {
    bar = `<div class="phase own">Your phase: pick a shinobi.</div>${m.canFeint ? '<button class="gold" id="feint">Shadow Clone Feint</button>' : ''}<button class="ghost" id="end">End Action</button>`;
  }
  const fmt = l => esc(l)
    .replace(/@(\d)/g, (_, n) => (Number(n) === view.you ? 'You' : esc(view.seats[n]?.name || 'Opponent')))
    .replace(/#(\d+),(\d+)#/g, (_, r, c) => tileLabel(Number(r), Number(c)));
  const lastLog = (showFullLog ? m.log : m.log.slice(-6)).slice().reverse().map(l => `<li>${fmt(l)}</li>`).join('');

  app.innerHTML = `
    ${topbar('<button class="ghost" id="leave">Leave</button>')}
    <div class="wrap"><div class="match">
      <div class="hud">
        <span class="pill">vs <b>${esc(opp?.name)}</b></span>
        <span class="pill">Turn <b>${m.turn}</b> / ${m.maxTurns}</span>
        <span class="pill">Intel <b>${m.score[view.you].intel}</b>/3 – ${m.score[1 - view.you].intel}/3</span>
        <span class="pill">KOs <b>${m.score[view.you].ko}</b> – ${m.score[1 - view.you].ko}</span>
        <button class="pill toggle ${showDanger ? 'on' : ''}" id="danger">Danger zone</button>
        ${(() => { const L = id => view.leaderSkillList.find(l => l.id === id)?.name || '—'; const me2 = m.leaderSkills[view.you], op = m.leaderSkills[1 - view.you];
          const fmt2 = x => `${esc(L(x.picked))}${x.cancelled ? ' (cancelled)' : !x.active ? ' (leader down)' : ''}`;
          return `<span class="pill small" title="Leader Skills">★ ${fmt2(me2)} · vs ${fmt2(op)}</span>`; })()}
      </div>
      <div class="actionbar">${bar}</div>
      <div class="board">${tiles}</div>
      ${info ? `<div class="card info"><img src="sprites/${esc(info.sprite)}" alt="">
        <div><b>${esc(info.name)}</b>${info.leader ? ' <span class="muted small">★ Cell Leader</span>' : ''}
        <div class="small muted">${info.seat === view.you ? 'Your cell' : 'Enemy cell'} · ${MOVE_NAMES[info.moveType]} (Move ${info.move}) · Range ${info.range} · ${STYLE[info.style]} · ${NATURE[info.nature]}${info.acted ? ' · Done this turn' : ''}</div>
        <div class="stats"><span>HP <b>${info.hp}</b>/${info.maxHp}</span>${['atk', 'spd', 'def', 'res'].map(k => `<span>${k[0].toUpperCase() + k.slice(1)} <b>${info[k]}</b>${info.buffs?.[k] ? `<i class="buff">+${info.buffs[k]}</i>` : ''}</span>`).join('')}</div>
        <details class="kitbox"><summary class="small">Kit</summary>${kitHtml(info, info)}</details></div></div>` : ''}
      ${m.phase !== 'over' && opp && !opp.connected && !opp.isCpu ? `<div class="card banner">${esc(opp.name)} disconnected. The match is saved; they can rejoin from the same browser.</div>` : ''}
      ${m.phase !== 'over' ? `<button class="ghost small surrender ${confirmSurrender ? 'armed' : ''}" id="surrender">${confirmSurrender ? 'Tap again to surrender' : 'Surrender'}</button>` : ''}
      <ul class="log card ${showFullLog ? 'full' : ''}">${lastLog}<li class="logtoggle"><button class="ghost small" id="fulllog">${showFullLog ? 'Show less' : 'Full log'}</button></li></ul>
    </div></div>`;

  if (m.lastCombat && m.lastCombat.seq !== seenCombat) {
    seenCombat = m.lastCombat.seq;
    const total = by => m.lastCombat.strikes.filter(x => x.by === by).reduce((n, x) => n + x.dmg, 0);
    const pop = (uid, n) => {
      const unitEl = app.querySelector(`.unit[data-uid="${uid}"]`);
      const tile = unitEl?.parentElement || null;
      if (!tile) return;
      unitEl.classList.add('hit');
      const el = document.createElement('span');
      el.className = 'popdmg';
      el.textContent = `-${n}`;
      tile.appendChild(el);
    };
    pop(m.lastCombat.defender, total('a'));
    if (m.lastCombat.strikes.some(x => x.by === 'd')) pop(m.lastCombat.attacker, total('d'));
  }
  document.getElementById('leave').onclick = leave;
  document.getElementById('leave2')?.addEventListener('click', leave);
  document.getElementById('end')?.addEventListener('click', () => act({ type: 'endAction' }));
  document.getElementById('cancel')?.addEventListener('click', () => { selected = null; target = null; attackTarget = null; supportTarget = null; render(); });
  document.getElementById('feint')?.addEventListener('click', () => act({ type: 'feint' }));
  document.getElementById('fulllog').onclick = () => { showFullLog = !showFullLog; render(); };
  document.getElementById('replay')?.addEventListener('click', () => socket.emit('replay:get'));
  document.getElementById('rematch')?.addEventListener('click', () => { draft = null; act({ type: 'rematch' }); });
  document.getElementById('surrender')?.addEventListener('click', () => {
    if (confirmSurrender) { confirmSurrender = false; act({ type: 'surrender' }); }
    else { confirmSurrender = true; render(); setTimeout(() => { confirmSurrender = false; render(); }, 3000); }
  });
  document.getElementById('dosupport')?.addEventListener('click', () => {
    const [r, c] = target.split(',').map(Number);
    act({ type: 'move', uid: selected, r, c, support: supportTarget });
    selected = null; target = null; supportTarget = null;
  });
  document.getElementById('danger').onclick = () => { showDanger = !showDanger; render(); };
  document.getElementById('attack')?.addEventListener('click', () => {
    const [r, c] = target.split(',').map(Number);
    act({ type: 'move', uid: selected, r, c, attack: attackTarget });
    selected = null; target = null; attackTarget = null;
  });
  document.getElementById('collect')?.addEventListener('click', () => {
    const [r, c] = target.split(',').map(Number);
    act({ type: 'move', uid: selected, r, c, collect: true });
    selected = null; target = null; attackTarget = null;
  });
  document.getElementById('confirm')?.addEventListener('click', () => {
    const [r, c] = target.split(',').map(Number);
    act({ type: 'move', uid: selected, r, c });
    selected = null; target = null;
  });
  app.querySelector('.board').onclick = e => {
    const tile = e.target.closest('.tile');
    if (!tile) return;
    const k = tile.dataset.k;
    const u = unitAt.get(k);
    if (myPhase && selected && u && opt.supports?.[u.uid]) {
      const from = opt.supports[u.uid];
      const sel = m.units.find(x => x.uid === selected);
      supportTarget = u.uid; attackTarget = null;
      target = from.includes(target) ? target : from.includes(`${sel.r},${sel.c}`) ? `${sel.r},${sel.c}` : from[0];
      inspect = u.uid;
      return render();
    }
    if (myPhase && selected && u && opt.targets[u.uid]) {
      supportTarget = null;
      // Attack: strike from the chosen tile if it works, else from where it stands, else the first tile that does.
      const from = opt.targets[u.uid].from;
      const sel = m.units.find(x => x.uid === selected);
      attackTarget = u.uid;
      target = from.includes(target) ? target : from.includes(`${sel.r},${sel.c}`) ? `${sel.r},${sel.c}` : from[0];
      inspect = u.uid;
      return render();
    }
    if (u) inspect = u.uid;
    if (myPhase) {
      if (selected && moveSet.has(k) && !(u && u.uid !== selected)) {
        target = k;
        if (attackTarget && !opt.targets[attackTarget].from.includes(k)) attackTarget = null;
        if (supportTarget && !opt.supports[supportTarget].includes(k)) supportTarget = null;
      } else if (u && m.options[u.uid]) { selected = u.uid; target = null; attackTarget = null; supportTarget = null; }
      else if (!u) { selected = null; target = null; attackTarget = null; supportTarget = null; }
    } else if (!u) inspect = null;
    render();
  };
}

// ---------- replay viewer ----------
let replayTimer = null;
function renderReplay() {
  const R = replay, f = R.frames[R.i];
  if (!f) { replay = null; return render(); }
  const unitAt = new Map(f.units.filter(u => u.hp > 0).map(u => [`${u.r},${u.c}`, u]));
  const tiles = boardTiles({ map: R.map }, (r, c, k) => {
    const u = unitAt.get(k);
    let html = '';
    for (const seat of [0, 1]) {
      const x = f.intel[seat].find(s => s.r === r && s.c === c);
      if (x) html += `<span class="scroll ${seat === view.you ? 'own' : 'enemy'} ${x.collected ? 'gone' : ''}">📜${x.decoy ? '<i>D</i>' : ''}</span>`;
    }
    if (u) html += `<div class="unit ${u.seat === view.you ? 'own' : 'enemy'}"><img src="sprites/${esc(u.sprite)}" alt="${esc(u.name)}">${u.leader ? '<span class="crown">★</span>' : ''}
      <span class="hpbar"><i style="width:${Math.round((u.hp / u.maxHp) * 100)}%"></i></span></div>`;
    return html;
  });
  const fmt = l => esc(l)
    .replace(/@(\d)/g, (_, n) => (Number(n) === view.you ? 'You' : esc(view.seats[n]?.name || 'Opponent')))
    .replace(/#(\d+),(\d+)#/g, (_, r, c) => tileLabel(Number(r), Number(c)));
  app.innerHTML = `
    ${topbar('<button class="ghost" id="closereplay">Close replay</button>')}
    <div class="wrap"><div class="match">
      <div class="hud">
        <span class="pill">Replay · step <b>${R.i + 1}</b> / ${R.frames.length}</span>
        <span class="pill">Turn <b>${f.turn}</b></span>
        <span class="pill">Intel <b>${f.score[view.you].intel}</b> – ${f.score[1 - view.you].intel}</span>
        <span class="pill">KOs <b>${f.score[view.you].ko}</b> – ${f.score[1 - view.you].ko}</span>
      </div>
      <div class="board">${tiles}</div>
      <input type="range" id="scrub" min="0" max="${R.frames.length - 1}" value="${R.i}" style="width:min(100%,520px)">
      <div class="actionbar">
        <button id="r-first">⏮</button><button id="r-prev">◀</button>
        <button class="primary" id="r-play">${R.playing ? 'Pause' : 'Play'}</button>
        <button id="r-next">▶</button><button id="r-last">⏭</button>
      </div>
      <ul class="log card">${f.log.map(l => `<li>${fmt(l)}</li>`).join('') || '<li class="muted">…</li>'}</ul>
      <p class="small muted note">Both sides' scrolls are shown; D marks a decoy.</p>
    </div></div>`;
  const go = i => { R.i = Math.max(0, Math.min(R.frames.length - 1, i)); render(); };
  const stop = () => { R.playing = false; clearInterval(replayTimer); replayTimer = null; };
  document.getElementById('closereplay').onclick = () => { stop(); replay = null; render(); };
  document.getElementById('r-first').onclick = () => { stop(); go(0); };
  document.getElementById('r-prev').onclick = () => { stop(); go(R.i - 1); };
  document.getElementById('r-next').onclick = () => { stop(); go(R.i + 1); };
  document.getElementById('r-last').onclick = () => { stop(); go(R.frames.length - 1); };
  document.getElementById('scrub').oninput = e => { stop(); go(Number(e.target.value)); };
  document.getElementById('r-play').onclick = () => {
    if (R.playing) { stop(); return render(); }
    R.playing = true;
    if (R.i >= R.frames.length - 1) R.i = 0;
    replayTimer = setInterval(() => { if (R.i >= R.frames.length - 1) { stop(); render(); } else go(R.i + 1); }, 700);
    render();
  };
}

function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

document.addEventListener('click', e => { if (e.target.closest('[data-home]') && !view) { page = null; render(); } });

function backButton() { return '<button class="ghost" id="back">Back</button>'; }
function wireBack() { document.getElementById('back').onclick = () => { page = null; render(); }; }

function renderHowTo() {
  app.innerHTML = `
    ${topbar(backButton())}
    <div class="wrap"><div class="card howto">
      <h2>How to play</h2>
      <h3>Goal</h3>
      <p>Two players each lead a cell of 4 shinobi on an 8 × 10 board. Win instantly by collecting all 3 of the enemy's real Intel scrolls or by KO'ing their whole cell. After 10 turns, the side with more Intel wins, then more KO points, then whoever's Cell Leader is still standing, then the higher share of HP left.</p>
      <h3>Before the battle</h3>
      <p>Pick 4 shinobi. The first one is your Cell Leader (★): it carries your Leader Skill and is worth 2 KO points instead of 1. Then hide 3 real scrolls and 1 decoy in your Intel zone (the 3 rows in front of your starting rows). Scrolls need a tile between them, and at least one real scroll goes on your front line.</p>
      <h3>Turns</h3>
      <p>Players take turns acting with one shinobi at a time. A shinobi moves (blue tiles), then attacks (red), uses a support jutsu, collects a scroll or waits. End Action passes all your remaining shinobi. When both cells have acted, the next turn starts.</p>
      <h3>Combat</h3>
      <p>Damage is Atk minus the foe's Def (Taijutsu and weapons) or Res (Ninjutsu and Genjutsu). Natures follow the loop Fire › Wind › Lightning › Earth › Water › Fire for ±20% Atk, and Wind hits Aerial units ×1.5. The defender counters if the attacker is within its range. A shinobi 5+ Spd faster strikes twice. The forecast shows the exact result before you confirm.</p>
      <h3>Kits</h3>
      <p>Every shinobi has a Jutsu and an Ultimate, plus a unique Technique, and some have a Support, Stance or Aura. Ultimates charge by 1 for every hit dealt or taken and fire on their own.</p>
      <h3>Intel</h3>
      <p>Enemy scrolls are hidden. End a move next to one to reveal it (Sensors reveal from farther away). Move onto a revealed scroll and choose Collect instead of attacking. A decoy looks real until it's collected, and then the action is wasted.</p>
      <h3>Movement types</h3>
      <p>Standard moves 2. Swift moves 3 but can't enter tall grass. Aerial moves 2 over any terrain except ruins. Heavy moves 1, isn't slowed by forest and can't be pushed. Forest costs 2 for Standard and Swift. Water and cliffs are Aerial only.</p>
    </div></div>`;
  wireBack();
}

async function renderDex() {
  if (!dexData) {
    app.innerHTML = `${topbar(backButton())}<div class="wrap"><p class="muted">Loading…</p></div>`;
    wireBack();
    try { dexData = await (await fetch('/api/roster')).json(); } catch { return toast('Could not load the Dex.'); }
  }
  const roster = dexData.roster;
  const p = roster.find(x => x.id === dexPick) || roster[0];
  dexPick = p.id;
  app.innerHTML = `
    ${topbar(backButton())}
    <div class="wrap"><div class="lobby wide">
      <h2 style="text-align:center">Shinobi Dex</h2>
      <div class="roster">${roster.map(s => `
        <button class="rcard ${s.id === p.id ? 'peek' : ''}" data-id="${s.id}"><img src="sprites/${esc(s.sprite)}" alt=""><b>${esc(s.name)}</b>
          <span class="tags">${MOVE_ICON[s.moveType]} ${s.range === 1 ? '⚔️1' : '🎯2'} ${NATURE_ICON[s.nature]}</span></button>`).join('')}</div>
      <div class="card info-kit"><div class="row"><img class="face" src="sprites/${esc(p.sprite)}" alt=""><div><b>${esc(p.name)}</b>
        <div class="small muted">${MOVE_NAMES[p.moveType]} (Move ${p.moveType === 'swift' ? 3 : p.moveType === 'heavy' ? 1 : 2}) · Range ${p.range} · ${STYLE[p.style]} · ${NATURE[p.nature]}</div>
        <div class="stats"><span>HP <b>${p.hp}</b></span><span>Atk <b>${p.atk}</b></span><span>Spd <b>${p.spd}</b></span><span>Def <b>${p.def}</b></span><span>Res <b>${p.res}</b></span></div></div></div>
        ${kitHtml(p)}</div>
      <div class="card"><h3>Leader Skills</h3>${dexData.leaderSkills.map(l => `<div class="kit"><b>${esc(l.name)}</b><div class="small muted">${esc(l.desc)}</div></div>`).join('')}</div>
    </div></div>`;
  wireBack();
  app.querySelectorAll('.rcard').forEach(b => b.onclick = () => { dexPick = b.dataset.id; renderDex(); });
}
render();
