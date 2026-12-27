// Rooms: 4-letter codes, two seats, reconnect tokens, and a filtered view per seat.
// Stages: waiting (lobby) → draft (6 each, in secret) → pick (4 and formation, in secret) → playing → over
import { randomBytes, randomInt } from 'node:crypto';
import { createMatch, matchView, lockIn, answerSub, poolProblem, teamProblem } from '../public/engine/match.js';
import { cpuPool, cpuTeam, decideTurn, decideSub, simCopy } from '../public/engine/cpu.js';

const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O
const IDLE_LIMIT_MS = 30 * 60 * 1000;
const MAX_ROOMS = 2000;

export class RoomManager {
  constructor() { this.rooms = new Map(); }

  newCode() {
    let code;
    do code = Array.from({ length: 4 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
    while (this.rooms.has(code));
    return code;
  }

  create(name, { vsCpu = false } = {}) {
    if (this.rooms.size >= MAX_ROOMS) throw new Error('The server is full right now. Try again later.');
    const room = { code: this.newCode(), status: 'waiting', seats: [newSeat(name), null], cpuSeat: null, match: null, touched: Date.now() };
    this.rooms.set(room.code, room);
    if (vsCpu) {
      room.cpuSeat = 1;
      room.seats[1] = { ...newSeat('CPU'), isCpu: true, token: null };
      this.openDraft(room);
    }
    return { room, seat: 0, token: room.seats[0].token };
  }

  join(code, name) {
    const room = this.rooms.get(String(code || '').toUpperCase().trim());
    if (!room) throw new Error('No room with that code.');
    if (room.seats[1]) throw new Error('That room is full.');
    room.seats[1] = newSeat(name);
    room.touched = Date.now();
    this.openDraft(room);
    return { room, seat: 1, token: room.seats[1].token };
  }

  /** Rejoin after a refresh or a dropped connection. */
  resume(code, token) {
    const room = this.rooms.get(String(code || '').toUpperCase());
    if (!room || !token) return null;
    const seat = room.seats.findIndex(s => s && s.token === token);
    if (seat === -1) return null;
    room.touched = Date.now();
    return { room, seat, token };
  }

  openDraft(room) {
    room.status = 'draft'; room.match = null;
    for (const s of room.seats) { s.pool = s.isCpu ? cpuPool() : null; s.team = null; s.rematch = false; }
  }

  act(room, seat, intent) {
    room.touched = Date.now();
    const s = room.seats[seat];
    if (!s) throw new Error('You are not in this room.');
    const stage = x => { if (room.status !== x) throw new Error('That step is over.'); };
    switch (intent?.type) {
      case 'pool': {
        stage('draft');
        if (intent.pool === null) { s.pool = null; return; }
        const p = poolProblem(intent.pool); if (p) throw new Error(p);
        s.pool = [...intent.pool];
        if (room.seats.every(x => x?.pool)) {
          room.status = 'pick';
          for (const x of room.seats) if (x.isCpu) x.team = cpuTeam(x.pool);
        }
        return;
      }
      case 'team': {
        stage('pick');
        if (intent.team === null) { s.team = null; return; }
        const p = teamProblem(intent.team, s.pool); if (p) throw new Error(p);
        s.team = { ids: [...intent.team.ids], lanes: [...intent.team.lanes] };
        if (room.seats.every(x => x?.team)) { room.match = createMatch({ teams: room.seats.map(x => x.team), first: randomInt(2) }); room.status = 'playing'; }
        return;
      }
      case 'orders': stage('playing'); lockIn(room.match, seat, intent.orders || {}); break;
      case 'sub': stage('playing'); answerSub(room.match, seat, intent.lane ?? null); break;
      case 'surrender':
        stage('playing');
        Object.assign(room.match, { phase: 'over', winner: 1 - seat, reason: 'surrender', steps: [], prompt: null });
        break;
      case 'rematch':
        stage('over'); s.rematch = true;
        if (room.seats.every(x => x.isCpu || x.rematch)) this.openDraft(room);
        return;
      default: throw new Error('Unknown action.');
    }
    if (room.match.phase === 'over') room.status = 'over';
  }

  cpuDue(room) {
    const m = room.match, c = room.cpuSeat;
    return c !== null && room.status === 'playing' && (m.prompt ? m.prompt.seat === c : m.active === c);
  }
  playCpu(room) {
    if (!this.cpuDue(room)) return false;
    const m = room.match, c = room.cpuSeat;
    this.act(room, c, m.prompt ? { type: 'sub', lane: decideSub(simCopy(m, c)) } : { type: 'orders', orders: decideTurn(m, c) });
    return true;
  }

  sweep(now = Date.now()) {
    for (const [code, room] of this.rooms) {
      const anyoneHere = room.seats.some(s => s && !s.isCpu && s.connected);
      if (!anyoneHere && now - room.touched > IDLE_LIMIT_MS) this.rooms.delete(code);
    }
  }
}

function newSeat(name) {
  const clean = String(name || '').trim().slice(0, 20) || 'Shinobi';
  return { name: clean, token: randomBytes(12).toString('hex'), connected: true, isCpu: false, pool: null, team: null, rematch: false };
}

/** Everything a seat may see. Sixes stay secret until both are locked in, and fours until the battle starts. */
export function viewFor(room, seat, since = 0) {
  const shown = room.status !== 'waiting' && room.status !== 'draft';
  return {
    code: room.code, you: seat, status: room.status,
    seats: room.seats.map((s, i) => s && {
      name: s.name, connected: s.connected, isCpu: s.isCpu, rematch: s.rematch, hasPool: !!s.pool, hasTeam: !!s.team,
      pool: i === seat || shown ? s.pool : null, team: i === seat ? s.team : null,
    }),
    match: room.match ? matchView(room.match, seat, since) : null,
  };
}
