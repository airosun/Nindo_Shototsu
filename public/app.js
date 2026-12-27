// Nindō Shōtotsu client. It sends orders and plays back what the server says happened.
/* global io */
import { ICON } from './icons.js';
import { SHINOBI, BY_ID, RULES, ERAS, NATURES, SHARINGAN, BEATS, STATUS, BAD, GROUND, COMBOS, NAMED, LANES, BASIC, MOLD, CLEAR, moveRange, stocksOf, COST, COOLDOWN } from './engine/data.js';
import * as E from './engine/match.js';

const socket = io(), app = document.getElementById('app'), dlg = document.getElementById('dlg');
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = { get: (k, d = null) => { try { return JSON.parse(localStorage.getItem(`ns:${k}`)) ?? d; } catch { return d; } }, set: (k, v) => { try { v === null ? localStorage.removeItem(`ns:${k}`) : localStorage.setItem(`ns:${k}`, JSON.stringify(v)); } catch { /* storage is a convenience */ } } };
const COLOR = { fire: '#ff6a3d', wind: '#8fe3c8', lightning: '#ffd84a', earth: '#c79a5a', water: '#4fb3ff', gen: '#c22a22', none: '#f8eedb' };
const face = id => `sprites/${BY_ID[id].art}-face.webp`, art = id => `sprites/${BY_ID[id].art}.webp`;
const manyEras = new Set(SHINOBI.map(s => s.era)).size > 1;

let view = null, page = null, error = '';
let shown = null;        // the battlefield on screen
let queue = [], playing = false, log = [];
let plan = null;         // { orders, sel, aim }
let run = null; // the actions playing out right now: { seat, list, cur, done }
let subPick = { n: 0, lane: null }; // the lane chosen for a substitution, waiting for confirmation
let drag = null, quitArmed = false;
let draft = [], form = { ids: [], lanes: {}, focus: null }, focus = SHINOBI[0].id, dexSort = 'id';
let fast = store.get('fast', false);
window.nsBusy = () => playing;

/* ---------- server ---------- */
const act = intent => socket.emit('room:act', intent);
socket.on('connect', () => { const s = store.get('session'); if (s?.code) socket.emit('room:resume', s); });
socket.on('room:joined', ({ code, token }) => { store.set('session', { code, token }); reset(); });
socket.on('room:gone', () => { store.set('session', null); view = null; render(); });
socket.on('error:msg', msg => { error = msg; toast(msg); if (!view || view.status === 'waiting') render(); });
socket.on('disconnect', () => { if (view) toast('Connection lost. Reconnecting…'); });
socket.on('room:state', v => { queue.push(v); if (!playing) drain(); });
function reset() { run = null; queue = []; shown = null; plan = null; log = []; view = null; }
async function drain() {
  playing = true;
  while (queue.length) {
    const v = queue.shift(), old = view;
    if (v.status === 'draft' && old?.status !== 'draft') { draft = v.seats[v.you].pool || store.get('pool', []).filter(id => BY_ID[id]).slice(0, RULES.draft); form = { ids: [], lanes: {}, focus: null }; shown = null; log = []; plan = null; quitArmed = false; dlg.close(); }
    view = v; error = '';
    if (v.match) {
      if (!shown) { shown = v.match.events[0]?.snap || v.match; plan = null; window.scrollTo(0, 0); }
      const evs = v.match.events;
      if (evs.length) { plan = null; render(); for (const e of evs) { if (view !== v) break; try { await playEvent(e); } catch (x) { console.warn(x); } } }
      shown = v.match;
      if (v.match.phase === 'battle' && v.match.active === v.you && !v.match.prompt && !plan) plan = newPlan();
    }
    render();
  }
  playing = false;
  if (view?.match) render();
}
function leave() { socket.emit('room:leave'); store.set('session', null); reset(); quitArmed = false; render(); }

/* ---------- small pieces ---------- */
let toastT;
function toast(msg) { $('.toast')?.remove(); const d = document.createElement('div'); d.className = 'toast'; d.setAttribute('role', 'status'); d.textContent = msg; document.body.append(d); clearTimeout(toastT); toastT = setTimeout(() => d.remove(), 2600); }
function openDialog(html) { dlg.innerHTML = `<button class="close" data-close>Close</button>${html}`; if (!dlg.open) dlg.showModal(); dlg.scrollTop = 0; }
dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('[data-close]')) dlg.close(); });
const topbar = (extra = '') => `<div class="topbar"><button class="brand ghost" style="border:0;padding:0" data-home><img src="img/konoha-orange.png" alt=""><span class="b1">Nindō</span> Shōtotsu</button><div class="spacer"></div>${extra}</div>`;
const on = (sel, fn) => $$(sel).forEach(el => { el.onclick = e => fn(el, e); });
const label = s => `${esc(s.name)}${manyEras ? `<span class="era">${ERAS[s.era]}</span>` : ''}`;

/** Little lane pictures: where a move lands, seen from a shinobi in the middle lane. */
function shapeIcon(a) {
  const c = 3, cells = Array(7).fill('');
  const mark = (l, k) => { if (l >= 0 && l < 7) cells[l] = k; };
  const own = E.aimsOwnSide(a);
  if (a.shape === 'full') cells.fill('h'); else if (a.shape === 'any') cells.fill('r');
  else if (a.shape === 'wide') [2, 3, 4].forEach(l => mark(l, 'h')); else if (a.shape === 'sides') [2, 4].forEach(l => mark(l, 'h'));
  else if (a.shape === 'reach' || a.shape === 'trap') for (let l = c - a.reach; l <= c + a.reach; l++) mark(l, 'r');
  else if (a.shape === 'own') for (let l = c - a.reach; l <= c + a.reach; l++) mark(l, l === c ? '' : 'g');
  else if (a.shape === 'ally') { mark(2, 'g'); mark(4, 'g'); } else if (a.shape === 'allyself') [2, 3, 4].forEach(l => mark(l, 'g'));
  else if (a.shape === 'self') mark(3, 'g'); else mark(3, 'h');
  if (a.clear) [2, 3, 4].forEach(l => mark(l, 'g'));
  return `<span class="shape" title="${own ? 'Your lanes' : 'Enemy lanes'}">${cells.map((k, i) => `<i class="${k} ${i === c ? 'me' : ''}"></i>`).join('')}</span>`;
}
const SHAPE = { front: 'Front', wide: 'Wide (3 lanes)', sides: 'Both sides, not front', any: 'Any lane', full: 'Every lane', sand: 'Front or any Sand lane', self: 'Self', ally: 'Ally in the next lane', allyself: 'Self or next lane' };
const shapeText = a => SHAPE[a.shape] || (a.shape === 'reach' ? `Up to ${a.reach} from front` : a.shape === 'trap' ? `Enemy lane up to ${a.reach} from front` : `Own open lane up to ${a.reach} away`);

function kitRow(s, kind, a) {
  const cost = (a.cost ?? COST[kind]) - (s?.passive.id === 'control' && (kind === 'j1' || kind === 'j2') ? 5 : 0), cd = a.cd ?? COOLDOWN[kind];
  const stat = a.power ? (a.stat || (['j1', 'j2', 'secret'].includes(kind) ? 'nin' : s ? (s.tai > s.nin ? 'tai' : 'nin') : null)) : null;
  return `<div class="kit">${ICON[kind] || ICON.combo}<div><b>${esc(a.name)}</b>${a.nature ? ` ${ICON[a.nature]}` : ''}
    <div class="meta">${a.power ? `<span>Power <b>${a.power}</b></span>` : ''}${cost ? `<span>Chakra <b>${cost}</b></span>` : ''}${cd ? `<span>Cooldown <b>${cd}</b></span>` : ''}${stat ? `<span>${a.gen ? 'Genjutsu' : stat === 'tai' ? 'Taijutsu' : 'Ninjutsu'}</span>` : ''}<span>${shapeIcon(a)} ${shapeText(a)}</span></div>
    <div>${esc(a.desc)}</div></div></div>`;
}
function sheet(id, u = null) {
  const s = BY_ID[id];
  const now = u && !u.clone ? `<p>${u.hp} of ${u.max} HP, ${u.chakra} chakra, ${u.stocks} substitution stock${u.stocks === 1 ? '' : 's'} left.</p>` : u ? '<p>A Shadow Clone. It vanishes after any hit and can\'t substitute.</p>' : '';
  const sts = u ? Object.keys(u.st).filter(k => STATUS[k] && !(k === 'spent' && u.st[k] < 1)).map(k => `<p>${ICON[k]} <b>${STATUS[k][0]}.</b> ${STATUS[k][1]}</p>`).join('') : '';
  const cds = u ? Object.entries(u.cd || {}).map(([k, n]) => `${k === 'combo' ? 'Combo jutsu' : k === 'clear' ? 'Clear Ground' : s[k]?.name} in ${n}`).join(', ') : '';
  const weak = Object.keys(BEATS).find(n => BEATS[n] === s.nature), strong = BEATS[s.nature];
  return `<div class="sheet"><div class="top"><img src="${art(id)}" alt=""><div><h2>${esc(s.name)}</h2><div class="muted small">${ERAS[s.era]}</div><div>${esc(s.style)}</div>
    <div style="margin-top:4px">${ICON[s.nature]} ${NATURES[s.nature]}${weak ? `<div class="small muted">Weak to ${NATURES[weak]}, resists ${NATURES[strong]}</div>` : ''}</div>
    <div class="st"><span>HP <b>${s.hp}</b></span><span>Taijutsu <b>${s.tai}</b></span><span>Ninjutsu <b>${s.nin}</b></span><span>Defense <b>${s.def}</b></span><span>Resist <b>${s.res}</b></span><span>Speed <b>${u?.speed || s.speed}</b></span><span>Moves <b>${moveRange(u?.speed || s.speed)}</b></span><span>Stocks <b>${stocksOf(s)}</b></span></div></div></div>
    ${now}${sts}${cds ? `<p class="small muted">Cooling down: ${esc(cds)}.</p>` : ''}
    <div class="kit">${ICON.info}<div><b>${esc(s.passive.name)}</b> <span class="muted small">Passive</span><div>${esc(s.passive.desc)}</div></div></div>${s.sharingan ? `<div class="kit">${ICON.copy}<div><b>${SHARINGAN.name}</b> <span class="muted small">Trait</span><div>${SHARINGAN.desc}</div></div></div>` : ''}
    ${kitRow(s, 'basic', BASIC)}${kitRow(s, 'tool', s.tool)}${kitRow(s, 'j1', s.j1)}${kitRow(s, 'j2', s.j2)}${kitRow(s, 'secret', s.secret)}</div>`;
}

/* ---------- screens ---------- */
function render() {
  document.body.classList.toggle('inbattle', !!view?.match);
  if (!view) return page === 'dex' ? dexScreen() : titleScreen();
  if (view.status === 'waiting') return waitScreen();
  if (view.status === 'draft') return draftScreen();
  if (view.status === 'pick') return pickScreen();
  return battleScreen();
}
function titleScreen() {
  document.title = 'Nindō Shōtotsu — 忍道衝突';
  app.innerHTML = `${topbar()}<div class="title"><img class="leaf" src="img/konoha-orange.png" alt=""><div class="logo"><span class="b1">Nindō</span> <span class="b2">Shōtotsu</span></div><div class="kanji">忍道衝突</div>
    <p class="tagline">Seven lanes, three shinobi and one in reserve. Set your traps, read the substitution and wipe out the enemy cell.</p>
    <div class="menu"><input id="name" maxlength="20" placeholder="Your name" aria-label="Your name" value="${esc(store.get('name', ''))}"><button class="primary" id="cpu">Play vs CPU</button><button id="create">Create online room</button>
    <div class="join"><input id="code" maxlength="4" placeholder="CODE" aria-label="Room code"><button id="join">Join</button></div>
    <div class="row" style="justify-content:center"><button class="ghost" id="how">How to play</button><button class="ghost" id="dex">Shinobi Dex</button><button class="ghost" id="chart">Natures</button></div></div><div class="err">${esc(error)}</div></div>`;
  const name = () => { const n = $('#name').value.trim(); store.set('name', n); return n; };
  on('#cpu', () => socket.emit('room:create', { name: name(), vsCpu: true })); on('#create', () => socket.emit('room:create', { name: name() }));
  on('#join', () => socket.emit('room:join', { code: $('#code').value, name: name() })); $('#code').onkeydown = e => { if (e.key === 'Enter') $('#join').click(); };
  on('#how', howTo); on('#chart', chart); on('#dex', () => { page = 'dex'; render(); });
}
function howTo() {
  openDialog(`<h2>How to play</h2>
  <p><b>Win</b> by knocking out all 4 enemy shinobi. You field 3 and keep 1 in reserve.</p>
  <h3>Your turn</h3><p>Move each shinobi and give it an action, then lock in. Everyone moves first. Then actions go off from your fastest shinobi to your slowest.</p>
  <p>Speed under 100 moves 1 lane, 100 or more moves 2, and 140 or more moves 3. Drag a shinobi to a lane, or tap it and then tap the lane.</p>
  <p>Attacks aim at lanes, not shinobi. If a target slips away, slower allies aiming at that lane miss.</p>
  <h3>Chakra</h3><p>Everyone on the field gains 15 each turn, and 10 for landing a basic. Jutsu cost chakra and have cooldowns. A secret technique takes the full bar of 100.</p>
  <h3>Substitution ${ICON.log}</h3><p>When you are about to be hit, the battle stops and you choose: take the hit, or spend 1 stock to take only 30% of the damage, ignore added effects and slip to an open lane in your movement range. It costs no chakra. Everyone starts with ${RULES.subStocks} stocks unless a passive gives more, and they never refill. Secret techniques cost 2 stocks, and genjutsu can't be substituted.</p>
  <h3>Joint attacks ${ICON.combo}</h3><p>Drag a shinobi onto an ally in range. The ally leads, both use their action, and it goes off at the slower one's Speed. A support attack is free. A combo jutsu costs both 25 chakra.</p>
  <h3>The ground</h3>${Object.entries(GROUND).map(([k, x]) => `<p>${ICON[k]} <b>${x[0]}.</b> ${x[1]}</p>`).join('')}<p>${ICON.trap} <b>Paper Bomb.</b> Hidden from the enemy. It goes off when someone stops in the lane, even by substituting, and can't be substituted. Clear Ground removes traps and ground effects.</p>
  <h3>Reserve</h3><p>Swapping takes the place of a move, and the newcomer can act right away. A shinobi comes in from reserve with ${RULES.chakraEnter} chakra. Then wait a turn before swapping again. After a knockout, your reserve comes in free on your next turn.</p>
  <h3>Long battles</h3><p>If a battle reaches turn ${RULES.maxTurns}, the cell with more of its HP left wins.</p>
  <h3>Status effects</h3>${Object.entries(STATUS).map(([k, x]) => `<p>${ICON[k]} <b>${x[0]}.</b> ${x[1]}</p>`).join('')}`);
}
function chart() {
  const rows = Object.entries(COMBOS).filter(([k]) => k.includes('+')).map(([k, a]) => { const [x, y] = k.split('+'); return `<tr><td>${ICON[x]}${ICON[y]}</td><td><b>${a.name}</b><br>${shapeText(a)}, ${a.power}. ${esc(a.desc)}</td></tr>`; }).join('');
  const same = Object.entries(COMBOS.same).map(([k, a]) => `<tr><td>${ICON[k]}${ICON[k]}</td><td><b>${a.name}</b><br>${shapeText(a)}, ${a.power}. ${esc(a.desc)}</td></tr>`).join('');
  const nm = Object.entries(NAMED).map(([k, a]) => `<tr><td>${k.split('+').map(c => { const s = SHINOBI.find(x => x.char === c); return s ? `<img src="${face(s.id)}" alt="${s.name}" width="34" height="34" style="border-radius:8px">` : c; }).join('')}</td><td><b>${esc(a.name)}</b><br>${shapeText(a)}, ${a.power}. ${esc(a.desc)}</td></tr>`).join('');
  openDialog(`<h2>Natures and combos</h2><p>${['fire', 'wind', 'lightning', 'earth', 'water', 'fire'].map(n => `${ICON[n]} ${NATURES[n]}`).join(' beats ')}.</p><p>An advantage deals 25% more and a disadvantage 20% less. Combo jutsu use the leader's nature.</p>
    <h3>Named pairs</h3><table class="t">${nm}</table><h3>By nature</h3><table class="t">${rows}${same}<tr><td>${ICON.none}+</td><td><b>${COMBOS.none.name}</b><br>Front, ${COMBOS.none.power}. ${COMBOS.none.desc}</td></tr></table>`);
}
const card = (s, cls = '', tick = '') => `<button class="sc ${cls}" data-id="${s.id}" aria-pressed="${cls.includes('on')}"><span class="nt">${ICON[s.nature]}</span>${tick ? `<span class="tick">${tick}</span>` : ''}<img src="${art(s.id)}" alt=""><b>${label(s)}</b></button>`;
function dexScreen() {
  const list = [...SHINOBI]; if (dexSort !== 'id') list.sort((a, b) => b[dexSort] - a[dexSort]);
  app.innerHTML = `${topbar('<button class="ghost" id="back">Back</button>')}<div class="narrow"><h2>Shinobi Dex</h2><label class="small muted">Sort by <select id="sort" style="font:inherit;color:inherit;background:var(--panel2);border:1px solid var(--line);border-radius:8px;padding:6px">${Object.entries({ id: 'Dex order', hp: 'HP', tai: 'Taijutsu', nin: 'Ninjutsu', def: 'Defense', res: 'Resistance', speed: 'Speed' }).map(([k, t]) => `<option value="${k}" ${k === dexSort ? 'selected' : ''}>${t}</option>`).join('')}</select></label><div class="cards">${list.map(s => card(s, '', dexSort === 'id' ? '' : s[dexSort])).join('')}</div></div>`;
  on('#back', () => { page = null; render(); }); $('#sort').onchange = e => { dexSort = e.target.value; render(); }; on('.sc', el => openDialog(sheet(el.dataset.id)));
}
function waitScreen() {
  app.innerHTML = `${topbar('<button class="ghost" data-leave>Leave</button>')}<div class="narrow" style="text-align:center"><h2 style="margin-top:30px">Waiting for an opponent</h2><p class="muted">Share this room code. The battle opens as soon as they join.</p><div class="code">${esc(view.code)}</div></div>`;
  on('[data-leave]', leave);
}
const foe = () => view.seats[1 - view.you];
function draftScreen() {
  const mine = view.seats[view.you], locked = mine.hasPool;
  app.innerHTML = `${topbar('<button class="ghost" data-leave>Leave</button>')}<div class="narrow"><h2>Choose 6 shinobi</h2><p class="muted" style="margin:4px 0">You will see ${esc(foe().name)}'s 6 before you pick your 4. They can choose the same shinobi as you.</p>
    <div class="cards">${SHINOBI.map(s => card(s, `${draft.includes(s.id) ? 'on' : ''} ${focus === s.id ? 'focus' : ''}`, draft.includes(s.id) ? draft.indexOf(s.id) + 1 : '')).join('')}</div><div class="card">${sheet(focus)}</div></div>
    <div class="footbar">${locked ? `<span class="small">Locked in. ${foe().hasPool ? '' : `Waiting for ${esc(foe().name)}…`}</span><button id="un">Change my 6</button>` : `<button id="rnd">Random 6</button><button class="primary" id="lock" ${draft.length === RULES.draft ? '' : 'disabled'}>${draft.length === RULES.draft ? 'Lock in 6' : `${draft.length} of ${RULES.draft} chosen`}</button>`}</div>`;
  on('[data-leave]', leave); on('#un', () => act({ type: 'pool', pool: null }));
  on('.sc', el => { focus = el.dataset.id; if (!locked) { const i = draft.indexOf(focus); if (i >= 0) draft.splice(i, 1); else if (draft.length < RULES.draft) draft.push(focus); else toast('You have 6. Tap one of yours to remove it.'); } render(); });
  on('#rnd', () => { draft = SHINOBI.map(s => s.id).sort(() => Math.random() - 0.5).slice(0, RULES.draft); render(); });
  on('#lock', () => { store.set('pool', draft); act({ type: 'pool', pool: draft }); });
}
function pickScreen() {
  const mine = view.seats[view.you], locked = mine.hasTeam; if (locked && mine.team && !form.ids.length) { form.ids = [...mine.team.ids]; form.lanes = Object.fromEntries(mine.team.lanes.map((l, i) => [l, mine.team.ids[i]])); }
  const starters = Object.values(form.lanes), bench = form.ids.find(id => !starters.includes(id)), ready = starters.length === 3 && !!bench;
  app.innerHTML = `${topbar('<button class="ghost" data-leave>Leave</button>')}<div class="narrow"><h3>${esc(foe().name)}'s 6</h3><div class="six">${foe().pool.map(id => `<button data-peek="${id}"><img src="${face(id)}" alt="">${esc(BY_ID[id].name)}</button>`).join('')}</div>
    <h3>Your 6: pick 3 starters and 1 reserve</h3><div class="six">${mine.pool.map(id => `<button data-mine="${id}" class="${form.ids.includes(id) ? 'on' : ''} ${form.focus === id ? 'focus' : ''}"><img src="${face(id)}" alt="">${esc(BY_ID[id].name)}</button>`).join('')}</div>
    <h3>Formation</h3><div class="form">${Array.from({ length: LANES }, (_, l) => { const id = form.lanes[l]; return `<button data-lane="${l}" class="${id && id === form.focus ? 'focus' : ''}" aria-label="Lane ${l + 1}${id ? `, ${BY_ID[id].name}` : ', open'}">${id ? `<img src="${art(id)}" alt="">` : ''}<span class="muted">${l + 1}</span></button>`; }).join('')}</div>
    <div class="row" style="margin-top:8px"><button class="bench ${bench && bench === form.focus ? 'focus' : ''}" id="bench">${bench ? `<img src="${art(bench)}" alt="">` : ''}<span class="muted">Reserve</span></button><p class="small muted" style="flex:1">Tap a shinobi to add it, then tap a lane or the reserve to move it. Tap it again up top to take it out.${mine.pool.some(id => BY_ID[id].passive.id === 'ahead') ? ' Shikamaru hides his first Paper Bomb only if he starts.' : ''}</p></div>
    ${form.focus ? `<div class="card" style="margin-top:12px">${sheet(form.focus)}</div>` : ''}</div>
    <div class="footbar">${locked ? `<span class="small">Locked in. Waiting for ${esc(foe().name)}…</span><button id="un">Change</button>` : `<button id="rnd">Random</button><button class="primary" id="lock" ${ready ? '' : 'disabled'}>${ready ? 'Start battle' : `${form.ids.length} of 4 picked`}</button>`}</div>`;
  const laneOf = id => Object.keys(form.lanes).find(l => form.lanes[l] === id);
  const add = id => { if (form.ids.some(x => BY_ID[x].char === BY_ID[id].char)) return toast('A cell can hold only one version of the same shinobi.'); if (form.ids.length >= 4) return toast('You have 4. Tap one of them to take it out.'); form.ids.push(id); if (Object.keys(form.lanes).length < 3) { const l = [3, 1, 5, 2, 4, 0, 6].find(x => !form.lanes[x]); form.lanes[l] = id; } };
  const drop = id => { form.ids = form.ids.filter(x => x !== id); const l = laneOf(id); if (l !== undefined) { delete form.lanes[l]; const b = form.ids.find(x => !Object.values(form.lanes).includes(x)); if (b) form.lanes[l] = b; } };
  on('[data-leave]', leave); on('#un', () => act({ type: 'team', team: null })); on('[data-peek]', el => openDialog(sheet(el.dataset.peek)));
  if (locked) return;
  on('[data-mine]', el => { const id = el.dataset.mine; if (!form.ids.includes(id)) { add(id); form.focus = id; } else if (form.focus === id) { drop(id); form.focus = null; } else form.focus = id; render(); });
  on('[data-lane]', el => { const l = Number(el.dataset.lane), here = form.lanes[l], f = form.focus; if (!f || !form.ids.includes(f) || f === here) form.focus = here === f ? null : here || null; else { const from = laneOf(f); if (from !== undefined) delete form.lanes[from]; form.lanes[l] = f; if (here && from !== undefined) form.lanes[from] = here; if (from === undefined && !here && Object.keys(form.lanes).length > 3) { const x = Object.keys(form.lanes).find(k => form.lanes[k] !== f); delete form.lanes[x]; } } render(); });
  on('#bench', () => { const f = form.focus, l = f && laneOf(f); if (l !== undefined && l && bench) { form.lanes[l] = bench; } else form.focus = bench || null; render(); });
  on('#rnd', () => { form = { ids: [], lanes: {}, focus: null }; for (const id of [...mine.pool].sort(() => Math.random() - 0.5)) if (form.ids.length < 4 && !form.ids.some(x => BY_ID[x].char === BY_ID[id].char)) form.ids.push(id); const ls = [0, 1, 2, 3, 4, 5, 6].sort(() => Math.random() - 0.5); form.ids.slice(0, 3).forEach((id, i) => { form.lanes[ls[i]] = id; }); render(); });
  on('#lock', () => { const ls = Object.keys(form.lanes).map(Number).sort((a, b) => a - b); act({ type: 'team', team: { ids: [...ls.map(l => form.lanes[l]), bench], lanes: ls } }); });
}

/* ---------- battle: planning ---------- */
const M = () => view.match, me = () => view.you;
const newPlan = () => { const p = { orders: E.emptyOrders(), sel: null, aim: null }; const f = E.planField(M(), me(), p.orders); p.sel = E.actionOrder(M(), f)[0] || null; return p; };
const planning = () => plan && !playing && view.status === 'playing' && !M().prompt && M().active === me();
const field = (o = plan.orders) => E.planField(M(), me(), o);
const unit = uid => M().units.find(u => u.uid === uid);
const mateOf = (f, uid) => f.mates[uid] && unit(f.mates[uid]);
/** Tries a change to the plan. Keeps it only if it is legal, then drops actions that no longer work. */
function change(fn) {
  const o = structuredClone(plan.orders); fn(o); const f = field(o);
  if (f.error) { toast(f.error); return false; }
  for (const [id, x] of Object.entries(o.act)) { const u = unit(id); if (!f.pos[id] && f.pos[id] !== 0) { delete o.act[id]; continue; } if (E.actProblem(M(), f, u, x.kind)) { delete o.act[id]; continue; } const ts = E.targetsOf(M(), u, E.actionOf(M(), u, x.kind, mateOf(f, id)), f.pos[id], f.pos); if (x.target !== undefined && !ts.includes(x.target)) delete o.act[id]; }
  plan.orders = o; plan.aim = null; if (!(plan.sel in f.pos)) plan.sel = Object.keys(f.pos)[0] || null; return true;
}
const unjoin = (o, id) => { delete o.join[id]; for (const [a, b] of Object.entries(o.join)) if (b === id) delete o.join[a]; };
const reachOf = (f, u) => (f.enter === u ? 9 : f.swapIn === u || u.lane === null ? 0 : E.moveOf(M(), u, f.speed[u.uid]));
function moveTo(uid, lane) { return change(o => { unjoin(o, uid); const u = unit(uid); if (u.lane === lane) delete o.place[uid]; else o.place[uid] = lane; }); }
function joinTo(uid, lead) { const ok = change(o => { unjoin(o, uid); unjoin(o, lead); if (field().enter?.uid !== uid) delete o.place[uid]; delete o.act[uid]; delete o.act[lead]; o.join[uid] = lead; }); if (ok) plan.sel = lead; return ok; }
function setAct(uid, kind, target) { change(o => { o.act[uid] = { kind, ...(target === undefined ? {} : { target }) }; }); const f = field(), left = E.actionOrder(M(), f).find(id => !plan.orders.act[id] && E.KINDS.some(k => !E.actProblem(M(), f, unit(id), k))); if (left && !['support', 'combo'].includes(kind)) plan.next = left; }
function tapLane(seat, lane) {
  if (view.status === 'over') return;
  const s = planning() ? planSnap() : shown, there = s.units.find(u => u.seat === seat && u.lane === lane && !u.ko);
  if (M()?.prompt?.seat === me() && !playing && seat === me() && M().prompt.lanes.includes(lane)) { subPick = { n: M().n, lane }; return render(); }
  if (!planning()) { if (there) openDialog(sheet(there.id, unit(there.uid) || there)); return; }
  if (plan.aim) {
    if (plan.aim.lanes.includes(lane) && seat === (plan.aim.own ? me() : 1 - me())) { setAct(plan.sel, plan.aim.kind, lane); advance(); return render(); }
    plan.aim = null;
    if (seat !== me()) return render();
  }
  if (seat !== me()) { if (there) openDialog(sheet(there.id, unit(there.uid))); return; }
  if (there) plan.sel = there.uid;
  else if (plan.sel) { const f = field(), u = unit(plan.sel); if (f.enter !== u && Math.abs(lane - u.lane) > reachOf(f, u)) toast(whyStuck(f, u) || `${E.nameOf(u)} can only move ${reachOf(f, u)} lane${reachOf(f, u) === 1 ? '' : 's'}.`); else moveTo(plan.sel, lane); }
  render();
}
function advance() { if (plan.next) { plan.sel = plan.next; plan.next = null; } }
/** The battlefield as it will stand after planned moves. */
function planSnap() {
  const s = E.snapshot(M()), f = field(); if (f.error) return s;
  for (const u of s.units) if (u.seat === me() && !u.ko) { u.lane = u.uid in f.pos ? f.pos[u.uid] : null; if (f.freed.has(u.uid)) delete u.st.trapped; }
  return s;
}

/* ---------- battle: drawing ---------- */
/** Why someone can't move freely right now, in words, or null. */
function whyStuck(f, u) {
  const n = E.nameOf(u);
  if (u.fresh) return `${n} can move from next turn.`;
  if (u.st.held) return `${n} can't move: Held by ${u.src.held || 'an enemy'}.`;
  if (u.st.rooted) return `${n} can't move: Rooted by ${u.src.rooted || 'an enemy'}.`;
  const sand = u.lane !== null && M().sides[u.seat][u.lane].ground?.k === 'sand', slow = !!u.st.slowed;
  if (sand || slow) return `${n} moves ${reachOf(f, u) || 'no'} lane${reachOf(f, u) === 1 ? '' : 's'} this turn: ${[sand && 'standing in Sand', slow && `Slowed by ${u.src.slowed}`].filter(Boolean).join(' and ')}.`;
  return null;
}
/** Everything holding this shinobi back, spelled out above their actions. */
function troubleHtml(f, u) {
  const until = k => (k === 'held' && u.heldBy ? `Ends when ${E.nameOf(unit(u.heldBy))}'s next turn comes up.` : 'Ends after this turn.');
  const rows = BAD.filter(k => u.st[k] && !(k === 'trapped' && f.freed.has(u.uid))).map(k => `<div class="trouble tag-${k}">${ICON[k]}<div><b>${STATUS[k][0]}</b>${u.src[k] ? ` by ${esc(u.src[k])}` : ''}<br>${k === 'trapped' ? (u.st.trapped === 2 ? "Can't act or swap, but can still move. Only a Sharingan could break this." : `Can't act or swap until it's broken${u.st.trapped === 3 ? ' with their own Sharingan' : ''} for 20 chakra.${f.chakra[u.uid] < RULES.breakCost ? ` ${esc(E.nameOf(u))} has only ${f.chakra[u.uid]}.` : ''}`) : esc(k === 'spent' ? "Can't act this turn, but can still move." : STATUS[k][1])} ${until(k)}</div></div>`);
  if (u.lane !== null && M().sides[u.seat][u.lane].ground?.k === 'sand' && !u.st.held && !u.st.rooted) rows.push(`<div class="trouble tag-sand">${ICON.sand}<div><b>Standing in Sand</b><br>${reachOf(f, u) ? `Can move only ${reachOf(f, u)} lane${reachOf(f, u) === 1 ? '' : 's'}.` : "Can't move out. Swap, or use Clear Ground so they can move next turn."}</div></div>`);
  return rows.join('');
}
const afflicted = () => { const f = field(), xs = E.fielded(M(), me()).filter(u => f.pos[u.uid] !== undefined).flatMap(u => { const k = BAD.find(x => u.st[x] && !(x === 'trapped' && f.freed.has(u.uid))); return k ? [`<b>${esc(E.nameOf(u))}</b> is ${STATUS[k][0]}`] : []; }); return xs.length ? `<span>${xs.join('. ')}. Tap to see why.</span>` : ''; };
const sideName = s => (s === me() ? 'You' : view.seats[s].name);
function plate(u) {
  const s = BY_ID[u.id]; if (u.clone) return `<span class="plate"><span class="nm">Clone</span></span>`;
  const r = u.hp / u.max;
  return `<span class="plate"><span class="nm ${s.name.length > 7 ? 'long' : ''}">${esc(s.name)}</span><span>${u.hp}</span><span class="bar ${r <= 0.3 ? 'low' : r <= 0.6 ? 'half' : ''}"><i style="width:${r * 100}%"></i></span><span class="bar ck ${u.chakra >= 100 ? 'full' : ''}"><i style="width:${u.chakra}%"></i></span><span class="pips">${Array.from({ length: Math.max(stocksOf(s), u.stocks) }, (_, i) => `<i class="${i < u.stocks ? '' : 'no'}"></i>`).join('')}</span></span>`;
}
function boardHtml(s, o = {}) {
  const top = 1 - me();
  const lane = (seat, l) => {
    const u = s.units.find(x => x.seat === seat && x.lane === l && !x.ko), c = s.sides[seat][l], open = l >= s.lo && l <= s.hi, mk = o.marks?.[`${seat}-${l}`] || {};
    const cut = s.closing ? (LANES - s.closing.to) / 2 : 0, soon = s.closing && open && (l < cut || l > LANES - 1 - cut);
    const sts = u ? Object.keys(u.st).filter(k => STATUS[k] && u.st[k]) : [], bad = BAD.filter(k => sts.includes(k)), good = sts.filter(k => !bad.includes(k));
    const say = [`${seat === me() ? 'Your' : 'Enemy'} lane ${l + 1}`, u ? `${E.nameOf(u)}${u.clone ? '' : `, ${u.hp} of ${u.max} HP, ${u.chakra} chakra`}` : open ? 'open' : 'closed', c.ground && GROUND[c.ground.k][0], c.trap && 'your trap', ...sts.map(k => STATUS[k][0]), soon && 'closing soon'].filter(Boolean).join(', ');
    return `<button class="lane ${seat === me() ? 'me' : 'foe'} ${open ? '' : 'shut'} ${soon ? 'warnshut' : ''} ${mk.cls || ''} ${u && o.sel === u.uid ? 'sel' : ''} ${u && playing && run && (run.cur === u.uid || run.list.find(x => x.uid === run.cur)?.mate === u.uid) ? 'acting' : ''} ${bad.length ? `ill ill-${bad[0]}` : ''}" data-lane="${l}" data-seat="${seat}" ${open ? '' : 'disabled'} aria-label="${esc(say)}">
      ${c.ground ? `<span class="gnd ${c.ground.k}"></span><span class="gtag">${ICON[c.ground.k]}${c.ground.left}</span>` : ''}${c.trap ? `<span class="ttag">${ICON.trap}</span>` : ''}
      ${u ? `<span class="fig ${u.clone ? 'clone' : ''} ${o.dim?.includes(u.uid) ? 'dim' : ''} ${drag?.uid === u.uid && drag.on ? 'lifted' : ''}" data-uid="${u.uid}"><img src="${art(u.id)}" alt="" draggable="false"></span>${bad.length ? `<span class="hex">${ICON[bad[0]]}</span>` : ''}${sts.length ? `<span class="sts">${good.map(k => `<span class="ok">${ICON[k]}</span>`).join('')}${bad.map(k => `<b class="tag-${k}">${STATUS[k][0]}</b>`).join('')}</span>` : ''}${plate(u)}` : ''}
      ${u && o.order?.[u.uid] ? `<span class="ord ${o.order[u.uid].set ? 'set' : ''}">${o.order[u.uid].n}${o.order[u.uid].ico || ''}</span>` : ''}${mk.tag ? `<span class="fore ${mk.tagCls || ''}">${mk.tag}</span>` : ''}</button>`;
  };
  const strip = seat => {
    const r = s.units.find(u => u.seat === seat && !u.ko && !u.clone && u.lane === null), out = s.units.filter(u => u.seat === seat && u.ko && !u.clone), x = view.seats[seat];
    return `<div class="strip ${seat === me() ? 's-me' : 's-foe'}"><span class="who">${esc(sideName(seat))}</span>${!x.connected && !x.isCpu ? '<span class="muted small">disconnected</span>' : ''}<span class="outs">${out.map(u => `<img src="${face(u.id)}" alt="${esc(BY_ID[u.id].name)} knocked out">`).join('')}</span>${r ? `<button class="rchip" data-info="${r.uid}"><img src="${face(r.id)}" alt=""><span>${esc(BY_ID[r.id].name)} in reserve, ${r.hp} HP</span></button>` : ''}</div>`;
  };
  const row = seat => `<div class="rowl">${Array.from({ length: LANES }, (_, l) => lane(seat, l)).join('')}</div>`;
  return `${strip(top)}<div class="field">${row(top)}<div class="mid" aria-hidden="true">${Array.from({ length: LANES }, (_, l) => `<span>${l + 1}</span>`).join('')}</div>${row(me())}<div id="fx"></div></div>${strip(me())}`;
}
/** Redraws the board and glides anyone who changed lanes. */
function putBoard(html, glide = true) {
  const box = $('#board'); if (!box) return; const was = {}; if (glide) $$('#board .fig').forEach(el => { was[el.dataset.uid] = el.getBoundingClientRect(); });
  const fx = $('#fx'); box.innerHTML = html; if (fx) $('#fx').replaceWith(fx);
  if (glide) $$('#board .fig').forEach(el => { const a = was[el.dataset.uid], b = el.getBoundingClientRect(); if (a && Math.abs(a.left - b.left) > 3) el.animate([{ transform: `translateX(${a.left - b.left}px)` }, { transform: 'none' }], { duration: fast ? 180 : 340, easing: 'ease-out' }); });
}
function planOverlay() {
  const m = M(), f = field(), foeS = 1 - me(), marks = {}, order = {};
  E.actionOrder(m, f).forEach((id, i) => { order[id] = { n: i + 1, set: !!plan.orders.act[id], ico: f.mates[id] ? ICON.combo : '' }; });
  for (const [a, b] of Object.entries(plan.orders.join)) order[a] = { n: '', set: true, ico: `${ICON.combo}${order[b].n}` };
  const u = plan.sel && unit(plan.sel), snap = planSnap();
  const showHits = (kind, target) => {
    const a = E.actionOf(m, u, kind, mateOf(f, u.uid)); if (!a) return;
    const from = { ...u, lane: f.pos[u.uid], speed: f.speed[u.uid] }, fm = { ...m, units: snap.units.map(x => ({ ...m.units.find(y => y.uid === x.uid), lane: x.lane })) };
    if (E.aimsOwnSide(a)) { if (target !== undefined && a.shape !== 'self') marks[`${me()}-${target}`] = { cls: 'helped' }; return; }
    if (a.trap && target !== undefined) { marks[`${foeS}-${target}`] = { cls: 'hit', tag: ICON.trap }; return; }
    for (const h of E.hitLanes(m, a, f.pos[u.uid], target)) {
      const t = E.unitAt(m, foeS, h.lane); let tag = '', tagCls = '';
      if (t) { let d = E.damage(fm, from, t, a, h.power); if (a.support) { const x = mateOf(f, u.uid); d += E.damage(fm, x, t, { stat: BY_ID[x.id].tai > BY_ID[x.id].nin ? 'tai' : 'nin' }, RULES.followUp); } tag = t.clone ? 'Pop' : d ? `-${d}` : a.status ? STATUS[a.status][0] : ''; if (!t.clone && d >= t.hp) { tag = 'KO'; tagCls = 'ko'; } }
      marks[`${foeS}-${h.lane}`] = { cls: 'hit', tag, tagCls };
    }
  };
  if (u && plan.aim) for (const l of plan.aim.lanes) marks[`${plan.aim.own ? me() : foeS}-${l}`] = { cls: 'aim' };
  else if (u) {
    const n = reachOf(f, u); if (n) for (const l of E.openLanes(m)) if ((n === 9 || Math.abs(l - u.lane) <= n) && !Object.values(f.pos).includes(l)) marks[`${me()}-${l}`] = { cls: 'can' };
    const x = plan.orders.act[u.uid]; if (x) showHits(x.kind, x.target);
  }
  return { marks, order, sel: plan.sel, dim: E.fielded(m, me()).filter(x => !f.able(x)).map(x => x.uid) };
}
function battleScreen() {
  const m = M(); document.title = 'Battle — Nindō Shōtotsu';
  if (!$('#board')) {
    app.innerHTML = `${topbar(`<button class="ghost" id="speed" style="padding:7px 10px"></button><button class="ghost" id="log" style="padding:7px 10px">Log</button><button class="ghost" id="more" style="padding:7px 10px">Menu</button>`)}<div class="battle"><div id="board"></div><div class="say" id="say" role="status"></div><div id="order"></div><div id="panel"></div></div><div id="foot"></div>`;
    on('#log', showLog); on('#more', menu); on('#speed', () => { fast = !fast; store.set('fast', fast); $('#speed').textContent = fast ? '2x' : '1x'; }); $('#speed').textContent = fast ? '2x' : '1x';
  }
  const p = m.prompt, mine = p?.seat === me() && !playing;
  let o = {}; if (planning()) o = planOverlay();
  else if (p && !playing) { o.marks = { [`${p.seat}-${p.lane}`]: { cls: 'hit' } }; if (mine) p.lanes.forEach(l => { o.marks[`${p.seat}-${l}`] = { cls: l === pickedLane() ? 'helped' : 'can' }; }); }
  putBoard(boardHtml(planning() ? planSnap() : shown, o), !planning() || !drag);
  if (!playing) say(view.status === 'over' ? 'The battle is over.' : planning() ? (plan.aim ? `Tap a lane for ${esc(plan.aim.name)}.` : m.closing ? `The outer lanes close in ${m.closing.at - m.turn} turn${m.closing.at - m.turn === 1 ? '' : 's'}.` : afflicted() || 'Your turn. Plan, then lock in.') : mine ? `${esc(E.nameOf(unit(p.by)))} is attacking!` : p ? `${esc(sideName(p.seat))} may substitute…` : `${esc(sideName(m.active))} ${m.active === me() ? 'are' : 'is'} planning…`);
  $('#panel').innerHTML = playing ? '' : view.status === 'over' ? overPanel() : mine ? promptPanel(p) : planning() ? planPanel() : '';
  $('#foot').innerHTML = planning() ? `<div class="footbar"><button id="undo">Reset</button><button class="primary" id="lock">${lockText()}</button></div>` : '';
  if (planning() || view.status === 'over') run = null;
  drawOrder(); wireBattle();
}
/** Everyone acting this turn, fastest first, with the current one marked. */
function drawOrder() {
  const box = $('#order'); if (!box) return; if (!run) { box.innerHTML = ''; return; }
  const u = id => shown.units.find(x => x.uid === id);
  box.innerHTML = `<ol class="order ${run.seat === me() ? 'mine' : ''}">${run.list.map((x, i) => { const a = u(x.uid), b = x.mate && u(x.mate); return `<li class="${run.cur === x.uid ? 'now' : run.done.includes(x.uid) ? 'done' : ''}"${run.cur === x.uid ? ' aria-current="step"' : ''}><span class="k">${i + 1}</span><span class="fs"><img src="${face(a.id)}" alt="">${b ? `<img src="${face(b.id)}" alt="">` : ''}</span><span class="w"><b>${esc(a.clone ? 'Clone' : BY_ID[a.id].name)}</b><br>Speed ${x.speed}</span></li>`; }).join('')}</ol>`;
}
const lockText = () => { const f = field(), ids = E.actionOrder(M(), f).filter(id => E.KINDS.some(k => !E.actProblem(M(), f, unit(id), k))), n = ids.filter(id => plan.orders.act[id]).length; return n === ids.length ? 'Lock in' : `Lock in (${n} of ${ids.length})`; };
const say = t => { const el = $('#say'); if (el) el.innerHTML = `<span>${t}</span>`; };
function planPanel() {
  const m = M(), f = field(), u = plan.sel && unit(plan.sel); if (!u) return '';
  const s = BY_ID[u.id], joined = plan.orders.join[u.uid], mate = mateOf(f, u.uid), cur = plan.orders.act[u.uid];
  const kinds = mate ? ['support', 'combo'] : u.clone ? ['basic', 'tool', 'mold', 'clear'] : ['basic', 'tool', 'j1', ...(s.passive.id === 'copy' ? ['copy'] : []), 'j2', 'secret', 'mold', 'clear'];
  const btn = k => {
    const a = E.actionOf(m, u, k, mate), why = E.actProblem(m, f, u, k);
    const nm = a ? a.name : 'Copy Ninja', sub = why || [a.cost ? `${a.cost} chakra` : '', a.power ? `${u.clone && !a.combo ? a.power / 2 : a.power} power` : '', a.copied ? `from ${a.copied}` : '', k === 'mold' ? `+${E.moldAmount(u)} chakra${u.clone ? ` for ${BY_ID[u.id].name}` : ''}` : k === 'clear' ? 'Your lane and beside' : ''].filter(Boolean).join(', ') || shapeText(a);
    const tl = cur?.kind === k && cur.target !== undefined ? `Lane ${cur.target + 1}, ` : '';
    return `<button class="act ${k} ${cur?.kind === k ? 'on' : ''} ${plan.aim?.kind === k ? 'aiming' : ''}" data-kind="${k}" ${why ? 'disabled' : ''}>${ICON[k]}<b>${a?.nature ? ICON[a.nature] : ''} ${esc(nm)}</b><span class="sub">${tl}${esc(sub)}</span></button>`;
  };
  const near = E.fielded(m, me()).concat(f.enter || [], f.swapIn || []).filter(x => x !== u && x.uid in f.pos);
  const extras = [], breaks = [];
  if (joined) extras.push(`<button data-unjoin="${u.uid}">Cancel joint attack</button>`);
  else if (mate) extras.push(`<button data-unjoin="${mate.uid}">Cancel joint attack</button>`);
  else if (f.able(u)) for (const x of near) { const from = u.lane ?? f.pos[u.uid]; if (f.able(x) && !plan.orders.join[x.uid] && !f.mates[x.uid] && Math.abs(from - f.pos[x.uid]) <= (reachOf(f, u) === 9 ? 0 : reachOf(f, u))) extras.push(`<button data-join="${x.uid}">${ICON.combo} Join ${esc(E.nameOf(x))}</button>`); }
  if ((u.st.trapped === 1 || u.st.trapped === 3) && !f.freed.has(u.uid)) for (const by of [u, ...near.filter(x => u.st.trapped === 1 && !x.clone && x.lane !== null && Math.abs(x.lane - u.lane) === 1 && !x.st.trapped)]) if (f.chakra[by.uid] >= RULES.breakCost) breaks.push(`<button class="primary" data-break="${by.uid}">Break genjutsu${u.st.trapped === 3 ? ' with Sharingan' : by === u ? '' : ` with ${esc(BY_ID[by.id].name)}`} (20 chakra)</button>`);
  if (f.freed.has(u.uid)) extras.push('<button class="on" data-unbreak>Genjutsu broken. Undo</button>');
  if (s.passive.id === 'weights' && !u.clone && !u.used.weights && u.lane !== null) extras.push(`<button data-weights class="${plan.orders.weights.includes(u.uid) ? 'on' : ''}">${ICON.weights} Drop the Weights</button>`);
  const res = E.reserve(m, me());
  if (res && !f.enter && !u.clone && u.lane !== null && !plan.orders.swap && m.swapTurn[me()] !== m.turn - 2) extras.push(`<button data-swap="${u.uid}">${ICON.swap} Swap for ${esc(BY_ID[res.id].name)}</button>`);
  if (plan.orders.swap) extras.push('<button class="on" data-unswap>Undo swap</button>');
  if (u.uid in plan.orders.place && f.enter !== u) extras.push('<button data-stay>Undo move</button>');
  const lead = joined && unit(joined);
  return `<div class="panel"><div class="phead"><img src="${face(u.id)}" alt=""><div style="flex:1"><div class="n">${esc(E.nameOf(u))} <span class="muted small">Speed ${u.clone ? unit(u.of).speed : f.speed[u.uid]}</span></div><div class="small muted">${u.clone ? `Half damage. Uses ${BY_ID[u.id].name}'s ${f.chakra[u.of]} chakra` : `${f.chakra[u.uid]} chakra, ${u.stocks} stock${u.stocks === 1 ? '' : 's'}`}${f.enter === u ? '. Coming in: pick a lane' : ''}</div></div><button data-info="${u.uid}">Details</button></div>
    ${troubleHtml(f, u)}${breaks.length ? `<div class="breaks">${breaks.join('')}</div>` : ''}${joined ? `<p style="margin:4px 0 8px">Joining ${esc(E.nameOf(lead))}. Choose the attack from ${esc(E.nameOf(lead))}.</p>` : `<div class="acts">${kinds.map(btn).join('')}</div>`}${extras.length ? `<div class="extras">${extras.join('')}</div>` : ''}</div>`;
}
const pickedLane = () => (subPick.n === M().n ? subPick.lane : null);
function promptPanel(p) {
  const u = unit(p.uid), ko = p.damage >= u.hp;
  return `<div class="panel prompt"><b style="font-size:17px">${esc(p.name)} is about to hit ${esc(E.nameOf(u))}</b><div class="muted small">${u.hp} HP, ${u.stocks} stock${u.stocks === 1 ? '' : 's'}, ${u.chakra} chakra</div>
    <div class="opts"><button data-sub="no" class="hitbtn">Take the hit: ${ko ? 'KO' : p.damage ? `-${p.damage} HP` : ''}${p.status ? `${p.damage ? ', ' : ''}${STATUS[p.status][0]}` : ''}</button>
    <div>${ICON.log} Or substitute: ${p.reduced ? `-${p.reduced} HP` : 'no damage'}, costs ${p.stocks} of ${u.stocks} stock${u.stocks === 1 ? '' : 's'}. Pick a lane, then confirm.</div><div class="lanes">${p.lanes.map(l => `<button data-pick="${l}" class="${pickedLane() === l ? 'on' : ''}" aria-pressed="${pickedLane() === l}">Lane ${l + 1}</button>`).join('')}</div>
    <button class="primary" data-sub="${pickedLane() ?? ''}" ${pickedLane() === null ? 'disabled' : ''}>${pickedLane() === null ? 'Substitute' : `Substitute to lane ${pickedLane() + 1}`}</button></div></div>`;
}
function overPanel() {
  const m = M(), r = m.winner === null ? 'draw' : m.winner === me() ? 'win' : 'lose', other = foe(), mine = view.seats[me()];
  return `<div class="panel over"><div class="r ${r}">${{ win: 'Victory', lose: 'Defeat', draw: 'Draw' }[r]}</div><p>${m.reason === 'surrender' ? `${m.winner === me() ? esc(other.name) : 'You'} surrendered.` : m.reason === 'time' ? `Turn ${RULES.maxTurns} reached. Decided on HP left.` : `The ${r === 'win' ? 'enemy' : 'whole'} cell was wiped out on turn ${m.turn}.`}</p><div class="row" style="justify-content:center"><button class="primary" id="again" ${mine.rematch ? 'disabled' : ''}>${mine.rematch ? 'Waiting for them…' : 'Rematch'}</button><button data-leave>Main menu</button></div>${other.rematch && !mine.rematch ? `<p class="small">${esc(other.name)} wants a rematch.</p>` : ''}</div>`;
}
function menu() {
  openDialog(`<h2>Menu</h2><div class="menu"><button id="m-how">How to play</button><button id="m-chart">Natures and combos</button>${view.status === 'playing' ? `<button class="danger" id="m-quit">Surrender</button>` : ''}<button id="m-leave">Leave to main menu</button></div>`);
  on('#m-how', howTo); on('#m-chart', chart); on('#m-leave', () => { dlg.close(); leave(); });
  on('#m-quit', el => { if (!quitArmed) { quitArmed = true; el.textContent = 'Tap again to surrender'; return; } quitArmed = false; dlg.close(); act({ type: 'surrender' }); });
}
const showLog = () => openDialog(`<h2>Battle log</h2><ul class="loglist">${[...log].reverse().map(x => `<li class="${x.turn ? 'turn' : ''}">${x.text}</li>`).join('') || '<li>Nothing yet.</li>'}</ul>`);
function wireBattle() {
  on('[data-leave]', leave); on('#again', () => act({ type: 'rematch' })); on('[data-info]', el => { const u = unit(el.dataset.info); openDialog(sheet(u.id, u)); });
  on('[data-pick]', el => { subPick = { n: M().n, lane: Number(el.dataset.pick) }; render(); });
  on('[data-sub]', el => { $$('[data-sub]').forEach(b => { b.disabled = true; }); act({ type: 'sub', lane: el.dataset.sub === 'no' ? null : Number(el.dataset.sub) }); });
  $$('.lane').forEach(el => { el.onclick = e => { if (e.detail === 0) tapLane(Number(el.dataset.seat), Number(el.dataset.lane)); }; }); // keyboard; pointers are handled below
  if (!planning()) return;
  on('#undo', () => { plan = newPlan(); render(); });
  on('#lock', () => { const o = plan.orders, c = E.checkOrders(M(), me(), o); if (c.error) return toast(c.error); $('#lock').disabled = true; act({ type: 'orders', orders: o }); });
  on('[data-kind]', el => {
    const k = el.dataset.kind, id = plan.sel, f = field(), u = unit(id);
    if (plan.aim?.kind === k) { plan.aim = null; return render(); } if (plan.orders.act[id]?.kind === k) { change(o => { delete o.act[id]; }); return render(); }
    const a = E.actionOf(M(), u, k, mateOf(f, id)), ts = E.targetsOf(M(), u, a, f.pos[id], f.pos), fixed = !['reach', 'any', 'sand', 'trap', 'own', 'ally', 'allyself'].includes(a.shape);
    if (fixed || ts.length === 1) { setAct(id, k, fixed ? undefined : ts[0]); plan.next = null; } else plan.aim = { kind: k, lanes: ts, own: E.aimsOwnSide(a), name: a.name };
    render();
  });
  on('[data-join]', el => { joinTo(plan.sel, el.dataset.join); render(); }); on('[data-unjoin]', el => { change(o => { const l = o.join[el.dataset.unjoin]; delete o.join[el.dataset.unjoin]; delete o.act[l]; }); render(); });
  on('[data-break]', el => { change(o => o.break.push({ of: plan.sel, by: el.dataset.break })); render(); }); on('[data-unbreak]', () => { change(o => { o.break = o.break.filter(b => b.of !== plan.sel); unjoin(o, plan.sel); }); render(); });
  on('[data-weights]', () => { change(o => { const i = o.weights.indexOf(plan.sel); if (i >= 0) { o.weights.splice(i, 1); delete o.place[plan.sel]; unjoin(o, plan.sel); } else o.weights.push(plan.sel); }); render(); });
  on('[data-swap]', el => { const id = el.dataset.swap, r = E.reserve(M(), me()).uid; if (change(o => { unjoin(o, id); delete o.place[id]; delete o.act[id]; o.swap = id; })) plan.sel = r; render(); });
  on('[data-unswap]', () => { change(o => { const r = E.reserve(M(), me()).uid; unjoin(o, r); delete o.act[r]; o.swap = null; }); render(); }); on('[data-stay]', () => { change(o => { delete o.place[plan.sel]; }); render(); });
}

/* ---------- dragging ---------- */
const laneAt = (x, y) => { const el = document.elementFromPoint(x, y)?.closest?.('.lane'); return el && !el.disabled ? { seat: Number(el.dataset.seat), lane: Number(el.dataset.lane), el } : null; };
document.addEventListener('pointerdown', e => {
  const el = e.target.closest?.('#board .lane'); if (!el || el.disabled || e.button) return;
  const seat = Number(el.dataset.seat), lane = Number(el.dataset.lane), u = planning() && seat === me() && planSnap().units.find(x => x.seat === seat && x.lane === lane && !x.ko);
  drag = { x: e.clientX, y: e.clientY, seat, lane, uid: u && !plan.aim ? u.uid : null, on: false };
});
document.addEventListener('pointermove', e => {
  if (!drag) return;
  if (!drag.on) { if (!drag.uid || Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 9) return; drag.on = true; plan.sel = drag.uid; const g = document.createElement('img'); g.className = 'ghost-fig'; g.src = art(unit(drag.uid).id); document.body.append(g); drag.g = g; render(); }
  drag.g.style.left = `${e.clientX}px`; drag.g.style.top = `${e.clientY}px`; $$('.lane.over').forEach(x => x.classList.remove('over')); const t = laneAt(e.clientX, e.clientY); if (t?.seat === me()) t.el.classList.add('over');
});
const endDrag = (e, cancel) => {
  const d = drag; drag = null; if (!d) return; d.g?.remove();
  const t = laneAt(e.clientX, e.clientY);
  if (!d.on) { if (!cancel && t && t.seat === d.seat && t.lane === d.lane) tapLane(d.seat, d.lane); return; }
  if (!cancel && t?.seat === me() && planning() && t.lane !== d.lane) { const there = planSnap().units.find(u => u.seat === me() && u.lane === t.lane && !u.ko); if (there) joinTo(d.uid, there.uid); else moveTo(d.uid, t.lane); }
  render();
};
document.addEventListener('pointerup', e => endDrag(e)); document.addEventListener('pointercancel', e => endDrag(e, true));
document.addEventListener('click', e => { if (e.target.closest?.('[data-home]')) { if (view) menuOrLeave(); else { page = null; render(); } } });
const menuOrLeave = () => (view.match ? menu() : leave());

/* ---------- playback ---------- */
const wait = ms => new Promise(r => setTimeout(r, fast ? ms * 0.5 : ms));
const spot = (seat, lane, up = 0.45) => { const el = $(`.lane[data-seat="${seat}"][data-lane="${lane}"]`), f = $('.field'); if (!el || !f) return null; const a = el.getBoundingClientRect(), b = f.getBoundingClientRect(); return { x: a.left - b.left + a.width / 2, y: a.top - b.top + a.height * up }; };
function fx(cls, p, html = '', life = 1300) { const box = $('#fx'); if (!box || !p) return null; const d = document.createElement('div'); d.className = cls; d.style.left = `${p.x}px`; d.style.top = `${p.y}px`; d.innerHTML = html; box.append(d); setTimeout(() => d.remove(), life); return d; }
const pop = (u, html, cls = '') => u && u.lane !== null && fx(`pop ${cls}`, spot(u.seat, u.lane, 0.22), html);
const poof = p => { if (!p) return; for (let i = 0; i < 9; i++) { const a = i / 9 * 6.28, d = fx('smoke', p, '', 700); d?.animate([{ transform: 'scale(.4)', opacity: 1 }, { transform: `translate(${Math.cos(a) * 34}px, ${Math.sin(a) * 30}px) scale(1.7)`, opacity: 0 }], { duration: 650, easing: 'ease-out', fill: 'forwards' }); } };
const ring = (p, c, size = 5) => fx('ring', p, '', 500)?.animate([{ transform: 'scale(.5)', opacity: 1, borderColor: c }, { transform: `scale(${size})`, opacity: 0, borderColor: c }], { duration: 480, fill: 'forwards' });
function cutin(e, u) {
  const c = COLOR[e.gen ? 'gen' : e.nature || 'none'], box = $('#fx'); if (!box) return; const m = e.mate && e.snap.units.find(x => x.uid === e.mate), d = document.createElement('div');
  d.className = `cutin ${e.kind === 'secret' || e.kind === 'combo' ? 'big' : ''}`; d.style.setProperty('--c', c); d.style.animationDuration = `${(e.kind === 'secret' || e.kind === 'combo' ? 1.4 : 1.05) * (fast ? 0.5 : 1)}s`;
  d.innerHTML = `<img src="${face(u.id)}" alt="">${m ? `<img src="${face(m.id)}" alt="">` : ''}<div><div class="t">${esc(e.name)}</div><div class="s">${esc(E.nameOf(u))}${m ? ` and ${esc(E.nameOf(m))}` : ''}${e.copied ? `, copied from ${esc(e.copied)}` : ''}</div></div>`; box.append(d); setTimeout(() => d.remove(), 1450);
}
async function strike(e, u) {
  const foeSeat = 1 - u.seat, c = COLOR[e.gen ? 'gen' : e.nature || 'none'], from = spot(u.seat, u.lane, 0.4), up = u.seat === me() ? -1 : 1;
  const body = $(`.fig[data-uid="${u.uid}"]`); body?.animate([{ transform: 'none' }, { transform: `translateY(${-up * 7}px)`, offset: 0.25 }, { transform: `translateY(${up * (e.stat === 'tai' ? 46 : 16)}px)`, offset: 0.55 }, { transform: 'none' }], { duration: 480, easing: 'ease-in-out' });
  const m = e.mate && e.snap.units.find(x => x.uid === e.mate); if (m) $(`.fig[data-uid="${m.uid}"]`)?.animate([{ transform: 'none' }, { transform: `translateX(${((spot(u.seat, u.lane)?.x || 0) - (spot(m.seat, m.lane)?.x || 0)) * 0.7}px)`, offset: 0.5 }, { transform: 'none' }], { duration: 620, easing: 'ease-in-out' });
  await wait(190);
  const glyph = e.gen ? ICON.trapped : e.nature && ICON[e.nature] || (e.kind === 'tool' || e.kind === 'basic' && e.stat === 'nin' ? ICON.tool : e.stat === 'tai' ? ICON.basic : ICON.j1);
  for (const l of e.lanes) {
    const to = spot(foeSeat, l, 0.45); if (!to) continue;
    if (e.gen) { const d = fx('shot', to, glyph, 800); d?.animate([{ transform: 'scale(.2)', opacity: 0 }, { transform: 'scale(2.1)', opacity: 1, offset: 0.6 }, { transform: 'scale(2.6)', opacity: 0 }], { duration: 700, fill: 'forwards' }); continue; }
    if (e.name === 'Kirin') { const d = fx('beam', { x: to.x, y: 0 }, '', 600); if (d) { d.style.height = `${to.y + 30}px`; d.style.background = `linear-gradient(#fff, ${c})`; d.style.boxShadow = `0 0 26px ${c}`; d.animate([{ opacity: 0 }, { opacity: 1 }, { opacity: .3 }, { opacity: 1 }, { opacity: 0 }], { duration: 560, fill: 'forwards' }); } ring(to, c, 8); continue; }
    const d = fx('shot', from, glyph, 560); if (d) { d.style.color = c; const big = e.kind === 'secret' || e.kind === 'combo' ? 1.9 : e.kind === 'j2' ? 1.4 : 1; d.animate([{ transform: `scale(${big * 0.6})` }, { transform: `translate(${to.x - from.x}px, ${to.y - from.y}px) scale(${big}) rotate(${e.kind === 'tool' ? 540 : 0}deg)` }], { duration: fast ? 200 : 320, easing: 'ease-in', fill: 'forwards' }); }
    setTimeout(() => ring(to, c, e.kind === 'secret' || e.kind === 'combo' ? 7 : 4), fast ? 190 : 300);
  }
  await wait(360);
}
const say2 = (text, turn = false) => { log.push({ text, turn }); say(text); };
/** Marks whose action is playing, with a pause between one action and the next. */
async function turnTo(uid) {
  if (!run) return; if (run.cur && run.cur !== uid) { run.done.push(run.cur); run.cur = null; drawOrder(); await wait(500); }
  run.cur = uid; drawOrder();
}
async function playEvent(e) {
  const before = shown, at = uid => e.snap.units.find(u => u.uid === uid), was = uid => before.units.find(u => u.uid === uid), u = at(e.uid), nm = x => `<b>${esc(x.seat === me() ? '' : 'Enemy ')}${esc(E.nameOf(x))}</b>`;
  const show = () => { shown = e.snap; putBoard(boardHtml(shown)); };
  switch (e.t) {
    case 'turn': if (run) { await wait(450); run = null; drawOrder(); } show(); say2(e.seat === me() ? `Turn ${e.turn}: your turn` : `Turn ${e.turn}: ${esc(sideName(e.seat))}'s turn`, true); return wait(620);
    case 'move': show(); if (e.pushed) say2(`${nm(at(e.uids[0]))} is pushed aside.`); return wait(430);
    case 'swap': poof(spot(at(e.uid).seat, at(e.uid).lane)); show(); say2(`${nm(at(e.uid))} swaps in for ${esc(E.nameOf(at(e.out)))}.`); return wait(650);
    case 'enter': show(); poof(spot(u.seat, u.lane)); say2(`${nm(u)} comes in from reserve.`); return wait(650);
    case 'order': show(); run = { seat: e.seat, list: e.list, cur: null, done: [] }; drawOrder(); say2(`Fastest first: ${e.list.map(x => esc(E.nameOf(at(x.uid)))).join(', ')}.`); return wait(750);
    case 'act': {
      await turnTo(e.uid); show(); if (e.secret || e.name === 'Paper Bomb') { say2(`${nm(u)} hides a Paper Bomb${e.trapLane !== undefined ? ` in lane ${e.trapLane + 1}` : ''}.`); cutin(e, u); return wait(1050); }
      say2(`${nm(u)}${e.mate ? ` and ${esc(E.nameOf(at(e.mate)))}` : ''}: ${esc(e.name)}`);
      e.lanes.forEach(l => $(`.lane[data-seat="${1 - u.seat}"][data-lane="${l}"]`)?.classList.add('hit'));
      cutin(e, u); await wait(e.kind === 'secret' || e.kind === 'combo' ? 1400 : 1050); // the banner clears before the hit lands
      if (e.lanes.length) await strike(e, u); return;
    }
    case 'damage': {
      const old = was(e.uid), c = e.mult > 1 ? '<small>Super effective</small>' : e.mult < 1 ? '<small>Resisted</small>' : e.why === 'trap' ? '<small>Trap</small>' : e.why === 'burn' ? '<small>Burning</small>' : e.guarded ? '<small>Shield of Sand</small>' : '';
      pop(old?.lane != null ? old : u, `-${e.amount}${c}`); show(); $(`.fig[data-uid="${e.uid}"]`)?.classList.add('shake'); say2(`${nm(u)} takes ${e.amount} damage${{ burn: ' from the fire', trap: ' from the Paper Bomb', self: ' from the strain', counter: ' from the counter' }[e.why] || ''}.`); return wait(800);
    }
    case 'sub': { const p = spot(u.seat, e.from); poof(p); const d = fx('logimg', p, '<img src="img/logSubstitute.png" alt="" style="width:100%">', 900); d?.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(26px) rotate(80deg)', opacity: 0 }], { duration: 850, easing: 'ease-in', fill: 'forwards' }); shown = e.snap; putBoard(boardHtml(shown), false); poof(spot(u.seat, e.to)); say2(`${nm(u)} substitutes to lane ${e.to + 1}!`); return wait(800); }
    case 'ko': { const old = was(e.uid), p = spot(u.seat, e.lane); if (p) fx('pop ko', p, 'KO'); const el = $(`.fig[data-uid="${e.uid}"]`); el?.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(18px)' }], { duration: 420, fill: 'forwards' }); say2(`${nm(old)} is knocked out!`); await wait(700); return show(); }
    case 'poof': { const old = was(e.uid); poof(spot(old.seat, old.lane)); show(); say2(`${nm(old)} vanishes.`); return wait(500); }
    case 'clone': show(); poof(spot(u.seat, u.lane)); say2(`${nm(at(e.of))} makes a clone in lane ${u.lane + 1}.`); return wait(560);
    case 'blast': { const p = spot(e.seat, e.lane); ring(p, '#ff6a3d', 8); ring(p, '#ffd35c', 5); fx('shot', p, ICON.burning, 450)?.animate([{ transform: 'scale(1)' }, { transform: 'scale(2.6)', opacity: 0 }], { duration: 430, fill: 'forwards' }); show(); say2(`A Paper Bomb goes off in lane ${e.lane + 1}!`); return wait(480); }
    case 'heal': show(); pop(u, `+${e.amount}`, 'heal'); say2(`${nm(u)} recovers ${e.amount} HP.`); return wait(620);
    case 'chakra': show(); pop(u, `${e.amount > 0 ? '+' : ''}${e.amount} chakra`, 'ck'); say2(`${nm(u)} ${e.amount > 0 ? 'gains' : 'loses'} ${Math.abs(e.amount)} chakra.`); return wait(560);
    case 'status': show(); pop(u, `${ICON[e.k]} ${STATUS[e.k][0]}`, 'hexed'); ring(spot(u.seat, u.lane), '#c03cff', 6); say2(`${nm(u)} is <b>${STATUS[e.k][0]}</b> by ${esc(e.by)}. ${esc(STATUS[e.k][1].split('. ')[0].replace(/\.$/, ''))}.`); return wait(1250);
    case 'note': show(); pop(u, esc(e.text), 'info'); say2(`${nm(u)}. ${esc(e.text)}.`); return wait(700);
    case 'fizzle': await turnTo(e.uid); show(); say2(`${nm(u)} can't act. ${esc(e.text)}.`); return wait(600);
    case 'miss': show(); say2(`${nm(u)} hits nobody.`); return wait(430);
    case 'blocked': show(); pop(u, 'Blocked', 'info'); say2('A wall takes the hit.'); return wait(560);
    case 'ground': show(); say2(`${e.lanes.length > 1 ? 'Lanes' : 'Lane'} ${e.lanes.map(l => l + 1).sort().join(', ')}: ${GROUND[e.k][0]}.`); return wait(380);
    case 'cleared': show(); say2('The ground is cleared.'); return wait(420);
    case 'closing': show(); say2(`The field is shrinking to ${e.to} lanes. Striped lanes close after a full round.`); return wait(1000);
    case 'shrink': show(); say2(`The outer lanes close. ${e.lanes} lanes are left.`); return wait(800);
    case 'over': show(); return wait(300);
    default: return show();
  }
}
render();
