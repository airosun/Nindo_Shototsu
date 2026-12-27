// Nindō Shōtotsu server: static files + Socket.IO rooms. The server holds all game state.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { RoomManager, viewFor } from './rooms.js';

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
    if (sock.data.code === room.code) {
      if (sock.data.match !== room.match) { sock.data.match = room.match; sock.data.seen = 0; }
      sock.emit('room:state', viewFor(room, sock.data.seat, sock.data.seen));
      sock.data.seen = room.match?.n || 0; // each battle event is sent once
    }
  }
}

const CPU_DELAY_MS = 500; // the client plays events one at a time, so nothing overlaps
/** Lets the CPU answer a substitution prompt or take its turn. */
function scheduleCpu(room) {
  if (room.cpuTimer || !rooms.cpuDue(room)) return;
  room.cpuTimer = setTimeout(() => {
    room.cpuTimer = null;
    try { if (!rooms.playCpu(room)) return; } catch (e) { console.error('CPU error', e); return; }
    broadcast(room);
    scheduleCpu(room);
  }, CPU_DELAY_MS);
}

function enter(socket, { room, seat, token }) {
  socket.data.code = room.code;
  socket.data.seat = seat;
  room.seats[seat].connected = true;
  socket.data.match = room.match;
  socket.data.seen = room.match?.n || 0;
  socket.join(room.code);
  socket.emit('room:joined', { code: room.code, seat, token });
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
    broadcast(room);
    scheduleCpu(room);
  }));
  socket.on('room:leave', () => leave(socket));
  socket.on('disconnect', () => leave(socket));
});

function leave(socket) {
  const room = rooms.rooms.get(socket.data.code);
  if (!room) return;
  const seat = room.seats[socket.data.seat];
  const again = [...io.of('/').sockets.values()].some(x => x !== socket && x.data.code === room.code && x.data.seat === socket.data.seat);
  if (seat && !again) seat.connected = false;
  socket.leave(room.code);
  socket.data.code = null;
  broadcast(room);
}

setInterval(() => rooms.sweep(), 5 * 60 * 1000).unref();
server.listen(PORT, () => console.log(`Nindō Shōtotsu on http://localhost:${PORT}`));
