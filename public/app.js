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

function renderMatch() {
  const m = view.match;
  const flip = view.you === 1; // each player sees their own side at the bottom
  const rows = [...Array(m.map.rows).keys()];
  const cols = [...Array(m.map.cols).keys()];
  const order = flip ? [...rows].reverse() : rows;
  const colOrder = flip ? [...cols].reverse() : cols;
  const fromBack = (r, seat) => (seat === 0 ? m.map.rows - 1 - r : r);
  const tiles = order.map(r => colOrder.map(c => {
    const t = TERRAIN[m.map.tiles[r][c]];
    const mine = fromBack(r, view.you);
    const theirs = fromBack(r, 1 - view.you);
    const cls = ['tile', t.cls];
    if (mine <= 1) cls.push('zone-deploy-own');
    else if (theirs <= 1) cls.push('zone-deploy-enemy');
    else if (mine <= 4) cls.push('zone-intel-own');
    if (mine === 4) cls.push('front');
    return `<div class="${cls.join(' ')}" data-r="${r}" data-c="${c}"><span class="glyph">${t.glyph}</span></div>`;
  }).join('')).join('');
  const opp = view.seats[1 - view.you];
  app.innerHTML = `
    ${topbar('<button class="ghost" id="leave">Leave</button>')}
    <div class="wrap"><div class="match">
      <div class="hud">
        <span class="pill">vs <b>${esc(opp?.name)}</b></span>
        <span class="pill">Turn <b>${m.turn}</b> / ${m.maxTurns}</span>
        <span class="pill">${esc(m.map.name)}</span>
      </div>
      <div class="board">${tiles}</div>
      <div class="legend">
        <span style="--c:#4fa8ff">Your deployment</span>
        <span style="--c:#ffc83d55">Your Intel zone</span>
        <span style="--c:#ff6a4d">Enemy deployment</span>
      </div>
      <p class="muted small note">Board and rooms are live. Shinobi, movement and the CPU's turns arrive in the next build phase.</p>
    </div></div>`;
  document.getElementById('leave').onclick = leave;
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
