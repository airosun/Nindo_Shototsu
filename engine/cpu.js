// CPU opponent. It sits in a room seat and sends the same intents a player would.
// v1 (phase 2): readies up, then on its phase moves a random shinobi to a random legal tile.
import { legalMoves } from './match.js';

export const CPU_NAMES = ['Kabuto', 'Yamato', 'Iruka', 'Shizune', 'Genma', 'Anko'];

export function createCpu(seat, rng = Math.random) {
  return {
    seat,
    name: `${CPU_NAMES[Math.floor(rng() * CPU_NAMES.length)]} (CPU)`,
    /** Lobby decisions; returns an intent or null. */
    decideLobby(view) {
      if (view.status === 'waiting' && !view.seats[seat]?.ready) return { type: 'ready' };
      return null;
    },
    /** Battle decisions from the full match (the server's copy); returns an intent or null. */
    decideMatch(match) {
      const options = legalMoves(match, seat);
      const moves = options.filter(o => o.type === 'move');
      if (!moves.length) return options.length ? { type: 'endAction' } : null;
      // Pick a shinobi first so units with many tiles aren't favoured, then a tile.
      const uids = [...new Set(moves.map(o => o.uid))];
      const uid = uids[Math.floor(rng() * uids.length)];
      const mine = moves.filter(o => o.uid === uid);
      return mine[Math.floor(rng() * mine.length)];
    },
  };
}
