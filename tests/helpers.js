import { createMatch, applyIntent, randomPlacement } from '../engine/match.js';
/** A match with both sides' Intel already hidden, so the battle has begun. */
export function battleMatch(opts) {
  const m = createMatch(opts);
  for (const seat of [0, 1]) applyIntent(m, seat, { type: 'hideIntel', scrolls: randomPlacement(m, seat) });
  return m;
}
