// Rooms: 4-letter codes, two seats, reconnect tokens, and a filtered view per seat.
import { randomBytes } from 'node:crypto';
import { createMatch, matchView, applyIntent, teamProblem, ROSTER_LIST, LEADER_SKILLS, replayFrames } from '../engine/match.js';
import { MAP_IDS, loadMap } from '../engine/grid.js';

export const MAP_LIST = MAP_IDS.map(id => ({ id, name: loadMap(id).name }));
import { createCpu } from '../engine/cpu.js';

const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O
const IDLE_LIMIT_MS = 30 * 60 * 1000;

export class RoomManager {
  constructor() { this.rooms = new Map(); }

  newCode() {
    let code;
    do code = Array.from({ length: 4 }, () => CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)]).join('');
    while (this.rooms.has(code));
    return code;
  }

  create(name, { vsCpu = false } = {}) {
    const room = {
      code: this.newCode(),
      status: 'waiting', // waiting → playing → over
      seats: [newSeat(name), null],
      mapChoice: 'random',
      cpu: null,
      match: null,
      touched: Date.now(),
    };
    if (vsCpu) {
      room.cpu = createCpu(1);
      room.seats[1] = { ...newSeat(room.cpu.name), isCpu: true, connected: true, token: null };
    }
    this.rooms.set(room.code, room);
    return { room, seat: 0, token: room.seats[0].token };
  }

  join(code, name) {
    const room = this.rooms.get(String(code || '').toUpperCase().trim());
    if (!room) throw new Error('No room with that code.');
    const seat = room.seats.findIndex(s => s === null);
    if (seat === -1) throw new Error('That room is full.');
    room.seats[seat] = newSeat(name);
    room.touched = Date.now();
    return { room, seat, token: room.seats[seat].token };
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

  /** Applies a lobby intent from a seat. Match intents arrive in phase 2. */
  act(room, seat, intent) {
    room.touched = Date.now();
    const s = room.seats[seat];
    if (!s) throw new Error('You are not in this room.');
    switch (intent?.type) {
      case 'team': {
        if (room.status !== 'waiting') throw new Error('The match has already started.');
        const team = { cell: intent.cell, leaderSkill: intent.leaderSkill };
        const problem = teamProblem(team);
        if (problem) throw new Error(problem);
        s.team = { cell: [...team.cell], leaderSkill: team.leaderSkill };
        s.ready = false;
        return;
      }
      case 'map':
        if (room.status !== 'waiting') throw new Error('The match has already started.');
        if (seat !== 0) throw new Error('Only the room host picks the map.');
        if (intent.map !== 'random' && !MAP_IDS.includes(intent.map)) throw new Error('Unknown map.');
        room.mapChoice = intent.map;
        for (const x of room.seats) if (x && !x.isCpu) x.ready = false;
        return;
      case 'rematch': {
        if (room.status !== 'over') throw new Error('The match is not over yet.');
        s.rematch = true;
        if (room.seats.every(x => x && (x.isCpu || x.rematch))) {
          room.status = 'waiting';
          room.match = null; room.replayCache = null;
          for (const x of room.seats) { x.ready = false; x.rematch = false; }
        }
        return;
      }
      case 'ready':
        if (room.status !== 'waiting') throw new Error('The match has already started.');
        if (!s.team) throw new Error('Pick your cell first.');
        s.ready = !s.ready;
        if (room.seats.every(x => x && x.ready)) {
          room.status = 'playing';
          const mapId = room.mapChoice === 'random' ? MAP_IDS[Math.floor(Math.random() * MAP_IDS.length)] : room.mapChoice;
          room.match = createMatch({ mapId, cells: room.seats.map(x => x.team.cell), leaderSkills: room.seats.map(x => x.team.leaderSkill) });
        }
        return;
      default:
        if (room.status !== 'playing' || !room.match) throw new Error(room.status === 'over' ? 'The match is over.' : 'The match has not started.');
        applyIntent(room.match, seat, intent);
        if (room.match.phase === 'over') room.status = 'over';
    }
  }

  /** Replay frames, once the match is over (both sides' Intel is public by then). */
  replay(room) {
    if (!room.match || room.match.phase !== 'over') throw new Error('Replays are ready once the match ends.');
    return (room.replayCache ||= replayFrames(room.match));
  }

  /** The CPU's next battle intent, or null when it isn't the CPU's phase. */
  cpuIntent(room) {
    if (!room.cpu || room.status !== 'playing') return null;
    const m = room.match;
    const cs = room.cpu.seat;
    if (m.phase === 'formation' ? m.formed[cs] : m.phase === 'setup' ? m.hidden[cs] : m.activeSeat !== cs) return null;
    return room.cpu.decideMatch(room.match);
  }

  /** Lets the CPU handle the lobby (instantly). Battle moves are paced by the server. */
  runCpu(room) {
    if (!room.cpu) return;
    for (let i = 0; i < 5; i++) {
      const intent = room.cpu.decideLobby(viewFor(room, room.cpu.seat));
      if (!intent) return;
      this.act(room, room.cpu.seat, intent);
    }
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
  return { name: clean, token: randomBytes(12).toString('hex'), ready: false, connected: true, isCpu: false, team: null };
}

/** Everything a seat may see. Tokens never leave the server. */
export function viewFor(room, seat) {
  return {
    code: room.code,
    you: seat,
    status: room.status,
    // Your own team is shown in full; the opponent's stays secret until the match starts.
    seats: room.seats.map((s, i) => (s ? { name: s.name, ready: s.ready, connected: s.connected, isCpu: s.isCpu, rematch: !!s.rematch,
      team: i === seat ? s.team || null : s.team ? true : null } : null)),
    roster: room.status === 'waiting' ? ROSTER_LIST : undefined,
    mapChoice: room.mapChoice, mapList: MAP_LIST,
    leaderSkillList: LEADER_SKILLS,
    match: room.match ? matchView(room.match, seat) : null,
  };
}
