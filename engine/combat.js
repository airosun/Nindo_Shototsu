// Combat: damage formula, nature cycle, strike order (attack, counter, double attack) and forecasts.
// Fully deterministic: no hit chance, no crits.

/** Each nature beats the next one in the loop: Fire > Wind > Lightning > Earth > Water > Fire. */
export const NATURE_CYCLE = ['fire', 'wind', 'lightning', 'earth', 'water'];
export const NATURE_NAMES = { fire: 'Fire', wind: 'Wind', lightning: 'Lightning', earth: 'Earth', water: 'Water', none: 'None' };
export const STYLE_NAMES = { tai: 'Taijutsu', weapon: 'Weapon', nin: 'Ninjutsu', gen: 'Genjutsu' };

export const DOUBLE_ATTACK_SPD = 5;   // strike twice if Spd is this much higher
export const NATURE_BONUS = 0.2;      // ±20% Atk
export const WIND_VS_AERIAL = 1.5;    // Wind attacks are effective against Aerial units

/** +1 if a's nature beats b's, −1 if b's beats a's, 0 otherwise (or if either has none). */
export function natureEdge(a, b) {
  const i = NATURE_CYCLE.indexOf(a), j = NATURE_CYCLE.indexOf(b);
  if (i < 0 || j < 0) return 0;
  if ((i + 1) % 5 === j) return 1;
  if ((j + 1) % 5 === i) return -1;
  return 0;
}

const hitsDef = style => style === 'tai' || style === 'weapon';

/** Damage of one hit from attacker to defender, with the parts that explain it. */
export function hitDamage(a, d) {
  const edge = natureEdge(a.nature, d.nature);
  let mult = 1 + edge * NATURE_BONUS;
  const effective = a.nature === 'wind' && d.moveType === 'aerial';
  if (effective) mult *= WIND_VS_AERIAL;
  const atk = Math.floor(a.atk * mult);
  const guard = hitsDef(a.style) ? d.def : d.res;
  return { dmg: Math.max(0, atk - guard), edge, effective, guardStat: hitsDef(a.style) ? 'Def' : 'Res' };
}

export const distance = (a, b) => Math.abs(a.r - b.r) + Math.abs(a.c - b.c);

/**
 * Runs one combat on copies and returns the strike-by-strike result.
 * `from` is the tile the attacker strikes from (it must be exactly its range from the defender).
 */
export function simulate(attacker, defender, from = attacker) {
  const a = { ...attacker, r: from.r, c: from.c };
  const d = { ...defender };
  const dist = distance(a, d);
  const counters = d.range === dist;
  const toD = hitDamage(a, d);
  const toA = hitDamage(d, a);
  const order = ['a'];
  if (counters) order.push('d');
  if (a.spd >= d.spd + DOUBLE_ATTACK_SPD) order.push('a');
  else if (counters && d.spd >= a.spd + DOUBLE_ATTACK_SPD) order.push('d');
  const strikes = [];
  for (const who of order) {
    if (a.hp <= 0 || d.hp <= 0) break;
    if (who === 'a') { d.hp = Math.max(0, d.hp - toD.dmg); strikes.push({ by: 'a', dmg: toD.dmg }); }
    else { a.hp = Math.max(0, a.hp - toA.dmg); strikes.push({ by: 'd', dmg: toA.dmg }); }
  }
  return {
    strikes, counters,
    attacker: { hpAfter: a.hp, dmg: toD.dmg, hits: order.filter(x => x === 'a').length, edge: toD.edge, effective: toD.effective, guardStat: toD.guardStat },
    defender: { hpAfter: d.hp, dmg: toA.dmg, hits: counters ? order.filter(x => x === 'd').length : 0, edge: toA.edge, effective: toA.effective, guardStat: toA.guardStat },
  };
}
