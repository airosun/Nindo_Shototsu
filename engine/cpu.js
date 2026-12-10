// CPU opponent. It sits in a room seat and sends the same intents a player would.
// Phase 1: it only readies up. Phase 2 adds random legal moves; later phases make it smarter.

export const CPU_NAMES = ['Kabuto', 'Yamato', 'Iruka', 'Shizune', 'Genma', 'Anko'];

export function createCpu(seat) {
  return {
    seat,
    name: `${CPU_NAMES[Math.floor(Math.random() * CPU_NAMES.length)]} (CPU)`,
    /** Called whenever the room changes; returns an intent to send, or null. */
    decide(view) {
      if (view.status === 'waiting' && !view.seats[seat]?.ready) return { type: 'ready' };
      return null;
    },
  };
}
