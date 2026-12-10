import { createMatch, applyIntent, randomPlacement } from '../engine/match.js';
/** A match with both sides' Intel already hidden, so the battle has begun. */
export function battleMatch(opts) {
  const m = createMatch(opts);
  for (const seat of [0, 1]) applyIntent(m, seat, { type: 'formation', positions: Object.fromEntries(m.units.filter(u => u.seat === seat).map(u => [u.uid, [u.r, u.c]])) });
  for (const seat of [0, 1]) applyIntent(m, seat, { type: 'hideIntel', scrolls: randomPlacement(m, seat) });
  return m;
}

/** Both seats keep their default starting tiles, so the match moves on to hiding Intel. */
export function formAll(m) {
  for (const seat of [0, 1]) applyIntent(m, seat, { type: 'formation', positions: Object.fromEntries(m.units.filter(u => u.seat === seat).map(u => [u.uid, [u.r, u.c]])) });
}
