// Nindō Shōtotsu server: static files + Socket.IO rooms. The server holds all game state.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { RoomManager, viewFor, MAP_LIST } from './rooms.js';
import { ROSTER_LIST, LEADER_SKILLS, RULES } from '../engine/match.js';

const ROOT = join(fileURLToPath(new URL('..', import.meta.url)), 'public');
const PORT = process.env.PORT || 3000;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.ico': 'image/x-icon',
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    if (url.pathname === '/healthz') { res.writeHead(200); return res.end('ok'); }
    if (url.pathname === '/api/roster') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ roster: ROSTER_LIST, leaderSkills: LEADER_SKILLS, maps: MAP_LIST, rules: RULES }));
    }
    const p = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
    if (p.includes('..')) { res.writeHead(400); return res.end('bad path'); }
    let file = join(ROOT, p || 'index.html');
    const s = await stat(file).catch(() => null);
    if (!s) file = join(ROOT, 'index.html');
    else if (s.isDirectory()) file = join(file, 'index.html');
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(body);
  } catch {
    res.writeHead(500); res.end('server error');
  }
});

const io = new Server(server);
const rooms = new RoomManager();

/** Sends every connected seat its own filtered view of the room. */
function broadcast(room) {
  for (const [id, sock] of io.of('/').sockets) {
    if (sock.data.code === room.code) sock.emit('room:state', viewFor(room, sock.data.seat));
  }
}

const CPU_DELAY_MS = 1200; // the client also queues states, so animations never overlap
/** Plays the CPU's battle moves one at a time with a short pause, so players can follow them. */
function scheduleCpu(room) {
  if (room.cpuTimer || !rooms.cpuIntent(room)) return;
  room.cpuTimer = setTimeout(() => {
    room.cpuTimer = null;
    const intent = rooms.cpuIntent(room);
    if (!intent) return;
    try { rooms.act(room, room.cpu.seat, intent); } catch (e) { console.error('CPU error', e); return; }
    broadcast(room);
    scheduleCpu(room);
  }, CPU_DELAY_MS);
}

function enter(socket, { room, seat, token }) {
  socket.data.code = room.code;
  socket.data.seat = seat;
  room.seats[seat].connected = true;
  socket.join(room.code);
  socket.emit('room:joined', { code: room.code, seat, token });
  rooms.runCpu(room);
  broadcast(room);
  scheduleCpu(room);
}

io.on('connection', socket => {
  const guard = fn => (payload = {}) => {
    try { fn(payload); } catch (e) { socket.emit('error:msg', e.message || 'Something went wrong.'); }
  };

  socket.on('room:create', guard(({ name, vsCpu }) => enter(socket, rooms.create(name, { vsCpu: !!vsCpu }))));
  socket.on('room:join', guard(({ code, name }) => enter(socket, rooms.join(code, name))));
  socket.on('room:resume', guard(({ code, token }) => {
    const found = rooms.resume(code, token);
    if (!found) return socket.emit('room:gone');
    enter(socket, found);
  }));
  socket.on('room:act', guard(intent => {
    const room = rooms.rooms.get(socket.data.code);
    if (!room) throw new Error('That room has closed.');
    rooms.act(room, socket.data.seat, intent);
    rooms.runCpu(room);
    broadcast(room);
    scheduleCpu(room);
  }));
  socket.on('replay:get', guard(() => {
    const room = rooms.rooms.get(socket.data.code);
    if (!room) throw new Error('That room has closed.');
    socket.emit('replay:data', rooms.replay(room));
  }));
  socket.on('room:leave', () => leave(socket));
  socket.on('disconnect', () => leave(socket));
});

function leave(socket) {
  const room = rooms.rooms.get(socket.data.code);
  if (!room) return;
  const seat = room.seats[socket.data.seat];
  if (seat) seat.connected = false;
  socket.leave(room.code);
  socket.data.code = null;
  broadcast(room);
}

setInterval(() => rooms.sweep(), 5 * 60 * 1000).unref();
server.listen(PORT, () => console.log(`Nindō Shōtotsu on http://localhost:${PORT}`));
