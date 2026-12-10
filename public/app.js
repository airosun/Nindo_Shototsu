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
socket.on('room:state', v => { view = v; error = ''; render(); });
socket.on('error:msg', msg => { error = msg; render(); toast(msg); });

function act(intent) { socket.emit('room:act', intent); }

function leave() {
  socket.emit('room:leave');
  saveSession(null);
  view = null;
  render();
}

// ---------- screens ----------
function render() {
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
  document.getElementById('code').onkeydown = e => { if (e.key === 'Enter') document.getElementById('join').click(); };
}

function renderLobby() {
  const me = view.seats[view.you];
  const seat = (s, i) => s
    ? `<div class="card seat p${i}"><span class="dot"></span><b>${esc(s.name)}</b>${i === view.you ? ' <span class="muted small">(you)</span>' : ''}
         <span class="state ${s.ready ? 'ok' : ''}">${s.ready ? 'Ready' : s.connected ? 'Not ready' : 'Disconnected'}</span></div>`
    : `<div class="card seat empty"><span class="dot"></span>Waiting for an opponent…</div>`;
  const online = !view.seats.some(s => s?.isCpu);
  app.innerHTML = `
    ${topbar('<button class="ghost" id="leave">Leave</button>')}
    <div class="wrap"><div class="lobby">
      ${online ? `<div class="muted small" style="text-align:center">Room code. Share it with your opponent.</div><div class="code">${esc(view.code)}</div>` : '<h2 style="text-align:center">Match vs CPU</h2>'}
      ${view.seats.map(seat).join('')}
      <button class="primary" id="ready">${me.ready ? 'Cancel ready' : 'Ready'}</button>
      <div class="err">${esc(error)}</div>
    </div></div>`;
  document.getElementById('ready').onclick = () => act({ type: 'ready' });
  document.getElementById('leave').onclick = leave;
}

let selected = null; // uid of the shinobi being moved
let target = null;   // "r,c" chosen for it, waiting for Confirm
let inspect = null;  // uid shown in the info panel
let attackTarget = null; // enemy uid picked for the selected shinobi
let showDanger = false;
let seenCombat = 0;
const NATURE = { fire: 'Fire', wind: 'Wind', lightning: 'Lightning', earth: 'Earth', water: 'Water', none: 'No nature' };
const STYLE = { tai: 'Taijutsu', weapon: 'Weapon', nin: 'Ninjutsu', gen: 'Genjutsu' };

const MOVE_NAMES = { standard: 'Standard', swift: 'Swift', aerial: 'Aerial', heavy: 'Heavy' };
const COLS = 'ABCDEFGH';
const tileLabel = (r, c) => (view.you === 0 ? `${COLS[c]}${10 - r}` : `${COLS[7 - c]}${r + 1}`);

function renderMatch() {
  const m = view.match;
  const myPhase = m.phase === 'battle' && m.activeSeat === view.you;
  if (!myPhase || (selected && !m.options[selected])) { selected = null; target = null; attackTarget = null; }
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
    let u = unitAt.get(k);
    if (selected && target) {
      const sel = m.units.find(x => x.uid === selected);
      if (u === sel && target !== k) u = null; // it's shown at the target instead
      if (target === k) u = sel;
    }
    const unit = u ? `<div class="unit ${u.seat === view.you ? 'own' : 'enemy'} ${u.acted ? 'acted' : ''} ${u.uid === selected ? 'sel' : ''} ${targetable.has(u.uid) ? 'targetable' : ''} ${u.uid === attackTarget ? 'aimed' : ''}" data-uid="${u.uid}">
        <img src="sprites/${esc(u.sprite)}" alt="${esc(u.name)}" draggable="false">
        ${u.leader ? '<span class="crown" title="Cell Leader">★</span>' : ''}
        <span class="hpbar"><i style="width:${Math.round((u.hp / u.maxHp) * 100)}%"></i></span>
      </div>` : '';
    return `<div class="${cls.join(' ')}" data-k="${k}"><span class="glyph">${t.glyph}</span>${unit}</div>`;
  }).join('')).join('');

  const opp = view.seats[1 - view.you];
  const info = inspect && m.units.find(u => u.uid === inspect);
  const sel = selected && m.units.find(u => u.uid === selected);
  let bar;
  if (m.phase === 'over') {
    const res = m.winner === null ? 'Draw' : m.winner === view.you ? 'Victory' : 'Defeat';
    bar = `<div class="result ${res.toLowerCase()}">${res}</div><button class="primary" id="leave2">Back to title</button>`;
  } else if (!myPhase) {
    bar = `<div class="phase enemy">${esc(opp?.name)}'s phase…</div>`;
  } else if (sel && attackTarget) {
    const foe = m.units.find(x => x.uid === attackTarget);
    const f = opt.targets[attackTarget].forecast;
    const tag = side => (side.effective ? ' <span class="eff">Effective!</span>' : side.edge > 0 ? ' <span class="adv">▲ Nature</span>' : side.edge < 0 ? ' <span class="dis">▼ Nature</span>' : '');
    bar = `<div class="forecast">
        <div class="fside own"><b>${esc(sel.name)}</b><div class="hpline">${sel.hp} → <b class="${f.attacker.hpAfter === 0 ? 'ko' : ''}">${f.attacker.hpAfter}</b></div>
          <div class="dmg">${f.attacker.dmg}${f.attacker.hits > 1 ? ' ×2' : ''}${tag(f.attacker)}</div></div>
        <div class="vs">VS</div>
        <div class="fside enemy"><b>${esc(foe.name)}</b><div class="hpline">${foe.hp} → <b class="${f.defender.hpAfter === 0 ? 'ko' : ''}">${f.defender.hpAfter}</b></div>
          <div class="dmg">${f.counters ? `${f.defender.dmg}${f.defender.hits > 1 ? ' ×2' : ''}${tag(f.defender)}` : '<span class="muted">No counter</span>'}</div></div>
      </div>
      <button class="danger" id="attack">Attack</button><button class="ghost" id="cancel">Cancel</button>`;
  } else if (sel && target) {
    bar = `<div class="phase own">Move ${esc(sel.name)} to ${tileLabel(...target.split(',').map(Number))}?</div>
      <button class="primary" id="confirm">Wait here</button><button class="ghost" id="cancel">Cancel</button>`;
  } else if (sel) {
    bar = `<div class="phase own">Pick a blue tile${targetable.size ? ' or an enemy to attack' : ''} for ${esc(sel.name)}.</div><button class="ghost" id="cancel">Cancel</button>`;
  } else {
    bar = `<div class="phase own">Your phase: pick a shinobi.</div><button class="ghost" id="end">End Action</button>`;
  }
  const fmt = l => esc(l)
    .replace(/@(\d)/g, (_, n) => (Number(n) === view.you ? 'You' : esc(view.seats[n]?.name || 'Opponent')))
    .replace(/#(\d+),(\d+)#/g, (_, r, c) => tileLabel(Number(r), Number(c)));
  const lastLog = m.log.slice(-6).reverse().map(l => `<li>${fmt(l)}</li>`).join('');

  app.innerHTML = `
    ${topbar('<button class="ghost" id="leave">Leave</button>')}
    <div class="wrap"><div class="match">
      <div class="hud">
        <span class="pill">vs <b>${esc(opp?.name)}</b></span>
        <span class="pill">Turn <b>${m.turn}</b> / ${m.maxTurns}</span>
        <span class="pill">KOs <b>${m.score[view.you].ko}</b> – ${m.score[1 - view.you].ko}</span>
        <button class="pill toggle ${showDanger ? 'on' : ''}" id="danger">Danger zone</button>
      </div>
      <div class="actionbar">${bar}</div>
      <div class="board">${tiles}</div>
      ${info ? `<div class="card info"><img src="sprites/${esc(info.sprite)}" alt="">
        <div><b>${esc(info.name)}</b>${info.leader ? ' <span class="muted small">★ Cell Leader</span>' : ''}
        <div class="small muted">${info.seat === view.you ? 'Your cell' : 'Enemy cell'} · ${MOVE_NAMES[info.moveType]} (Move ${info.move}) · Range ${info.range} · ${STYLE[info.style]} · ${NATURE[info.nature]}${info.acted ? ' · Done this turn' : ''}</div>
        <div class="stats"><span>HP <b>${info.hp}</b>/${info.maxHp}</span><span>Atk <b>${info.atk}</b></span><span>Spd <b>${info.spd}</b></span><span>Def <b>${info.def}</b></span><span>Res <b>${info.res}</b></span></div></div></div>` : ''}
      <ul class="log card">${lastLog}</ul>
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
  document.getElementById('cancel')?.addEventListener('click', () => { selected = null; target = null; attackTarget = null; render(); });
  document.getElementById('danger').onclick = () => { showDanger = !showDanger; render(); };
  document.getElementById('attack')?.addEventListener('click', () => {
    const [r, c] = target.split(',').map(Number);
    act({ type: 'move', uid: selected, r, c, attack: attackTarget });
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
    if (myPhase && selected && u && opt.targets[u.uid]) {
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
      } else if (u && m.options[u.uid]) { selected = u.uid; target = null; attackTarget = null; }
      else if (!u) { selected = null; target = null; attackTarget = null; }
    } else if (!u) inspect = null;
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

document.addEventListener('click', e => { if (e.target.closest('[data-home]') && !view) render(); });
render();
