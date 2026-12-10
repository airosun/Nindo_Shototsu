// Combat: damage formula, nature cycle, kit effects, Ultimates, strike order and forecasts.
// Fully deterministic: no hit chance, no crits.

/** Each nature beats the next one in the loop: Fire > Wind > Lightning > Earth > Water > Fire. */
export const NATURE_CYCLE = ['fire', 'wind', 'lightning', 'earth', 'water'];
export const NATURE_NAMES = { fire: 'Fire', wind: 'Wind', lightning: 'Lightning', earth: 'Earth', water: 'Water', none: 'None' };
export const STYLE_NAMES = { tai: 'Taijutsu', weapon: 'Weapon', nin: 'Ninjutsu', gen: 'Genjutsu' };

export const DOUBLE_ATTACK_SPD = 5;   // strike twice if Spd is this much higher
export const NATURE_BONUS = 0.2;      // ±20% Atk
export const WIND_VS_AERIAL = 1.5;    // Wind attacks are effective against Aerial units
const STATS = ['atk', 'spd', 'def', 'res'];

/** +1 if a's nature beats b's, −1 if b's beats a's, 0 otherwise (or if either has none). */
export function natureEdge(a, b) {
  const i = NATURE_CYCLE.indexOf(a), j = NATURE_CYCLE.indexOf(b);
  if (i < 0 || j < 0) return 0;
  if ((i + 1) % 5 === j) return 1;
  if ((j + 1) % 5 === i) return -1;
  return 0;
}

export const distance = (a, b) => Math.abs(a.r - b.r) + Math.abs(a.c - b.c);

/** Every combat modifier a unit carries (jutsu, stance, technique). Copy Ninja adds the foe's Jutsu. */
export function kitMods(u, foe) {
  const mods = [...(u.jutsu?.mods || []), ...(u.stance?.mods || []), ...(u.technique?.mods || [])];
  if (u.technique?.type === 'copyJutsu' && foe?.jutsu?.mods) mods.push(...foe.jutsu.mods);
  return mods;
}
const tech = (u, type) => u.technique?.type === type;

function applies(mod, role, u) {
  if (mod.when === 'initiate' && role !== 'a') return false;
  if (mod.when === 'defend' && role !== 'd') return false;
  if (mod.cond?.hpBelowPct && u.hp > (u.maxHp * mod.cond.hpBelowPct) / 100) return false;
  return true;
}

/**
 * A unit's stats and flags for one combat: base + turn buffs + its own mods + the foe's mods
 * aimed at it + auras from allies within range of where it fights.
 */
function combatProfile(u, role, foe, pos, units) {
  const st = Object.fromEntries(STATS.map(k => [k, u[k] + (u.buffs?.[k] || 0) + (u.perm?.[k] || 0) + (u.debuffs?.[k] || 0)]));
  const flags = { noCounter: false, counterAny: false, targetLower: false, heal: 0 };
  for (const m of kitMods(u, foe)) {
    if (!applies(m, role, u)) continue;
    for (const k of STATS) st[k] += m.self?.[k] || 0;
    if (m.noCounter) flags.noCounter = true;
    if (m.counterAny) flags.counterAny = true;
    if (m.targetLower) flags.targetLower = true;
    if (m.heal) flags.heal += m.heal;
  }
  const foeRole = role === 'a' ? 'd' : 'a';
  for (const m of kitMods(foe, u)) {
    if (!applies(m, foeRole, foe)) continue;
    for (const k of STATS) st[k] += m.foe?.[k] || 0;
  }
  for (const ally of units || []) {
    if (ally === u || ally.uid === u.uid || ally.seat !== u.seat || ally.hp <= 0 || !ally.aura) continue;
    if (distance(ally, pos) <= ally.aura.range) for (const k of STATS) st[k] += ally.aura.stats[k] || 0;
  }
  for (const k of STATS) st[k] = Math.max(0, st[k]);
  return { st, flags };
}

function baseHit(a, aSt, aFlags, d, dSt) {
  const edge = natureEdge(a.nature, d.nature);
  let mult = 1 + edge * NATURE_BONUS;
  const effective = a.nature === 'wind' && d.moveType === 'aerial';
  if (effective) mult *= WIND_VS_AERIAL;
  const atk = Math.floor(aSt.atk * mult);
  const physical = a.style === 'tai' || a.style === 'weapon';
  let guard = physical ? dSt.def : dSt.res;
  let guardStat = physical ? 'Def' : 'Res';
  if (aFlags.targetLower && Math.min(dSt.def, dSt.res) < guard) { guard = Math.min(dSt.def, dSt.res); guardStat = dSt.def < dSt.res ? 'Def' : 'Res'; }
  return { atk, dmg: Math.max(0, atk - guard), edge, effective, guardStat };
}

/** Damage of one plain hit (no Ultimate), for quick estimates. */
export function hitDamage(a, d, units = []) {
  const A = combatProfile(a, 'a', d, a, units), D = combatProfile(d, 'd', a, d, units);
  return baseHit(a, A.st, A.flags, d, D.st);
}

/**
 * Runs one combat on copies and returns the strike-by-strike result.
 * `from` is the tile the attacker strikes from (it must be exactly its range from the defender).
 * `units` (the board) is used for auras.
 */
export function simulate(attacker, defender, from = attacker, units = []) {
  const a = { ...attacker, r: from.r, c: from.c };
  const d = { ...defender };
  const A = combatProfile(a, 'a', d, a, units);
  const D = combatProfile(d, 'd', a, d, units);
  const dist = distance(a, d);
  const counters = !A.flags.noCounter && (d.range === dist || D.flags.counterAny);
  const toD = baseHit(a, A.st, A.flags, d, D.st);
  const toA = baseHit(d, D.st, D.flags, a, A.st);
  const order = ['a'];
  if (counters) order.push('d');
  const need = x => (tech(x, 'quickStrikes') ? x.technique.threshold : DOUBLE_ATTACK_SPD);
  const aDouble = A.st.spd >= D.st.spd + need(a) && !d.technique?.noFoeFollowUp;
  const dDouble = counters && D.st.spd >= A.st.spd + need(d) && !a.technique?.noFoeFollowUp;
  if (aDouble) order.push('a');
  else if (dDouble) order.push('d');
  const fullAtStart = { a: a.hp === a.maxHp, d: d.hp === d.maxHp };
  const sturdyUsed = { a: false, d: false };
  const rage = { a: false, d: false };

  const cd = { a: a.cd ?? 99, d: d.cd ?? 99 };
  const subUsed = { a: !!a.subUsed, d: !!d.subUsed };
  const side = { a, d }, hit = { a: toD, d: toA }, prof = { a: A, d: D };
  const strikes = [];
  for (const who of order) {
    if (a.hp <= 0 || d.hp <= 0) break;
    const them = who === 'a' ? 'd' : 'a';
    const me = side[who], foe = side[them];
    let dmg = hit[who].dmg;
    let ult = null;
    if (me.ultimate?.type === 'strike' && cd[who] === 0) {
      dmg += Math.floor((prof[who].st.atk * me.ultimate.pct) / 100);
      ult = me.ultimate.name;
      cd[who] = me.ultimate.cd;
    } else cd[who] = Math.max(0, cd[who] - 1);
    let guarded = null;
    if (foe.ultimate?.type === 'guard' && cd[them] === 0) {
      dmg = Math.floor((dmg * (100 - foe.ultimate.pct)) / 100);
      guarded = foe.ultimate.name;
      cd[them] = foe.ultimate.cd;
    } else cd[them] = Math.max(0, cd[them] - 1);
    if (tech(foe, 'antiMelee') && me.range === 1) dmg = Math.max(0, dmg - foe.technique.amount);
    let substituted = false, negated = false;
    if (tech(foe, 'crowClone') && !subUsed[them]) { dmg = 0; subUsed[them] = true; negated = true; }
    if (dmg >= foe.hp && foe.hp > 1) {
      if (!subUsed[them] && (tech(foe, 'substitution') || tech(foe, 'neverGiveUp'))) {
        dmg = foe.hp - 1; subUsed[them] = true; substituted = true;
        if (tech(foe, 'neverGiveUp')) rage[them] = true;
      } else if (tech(foe, 'sturdy') && fullAtStart[them] && !sturdyUsed[them]) {
        dmg = foe.hp - 1; sturdyUsed[them] = true; substituted = true;
      }
    }
    if (tech(me, 'chakraFeast') && foe.ultimate && dmg > 0) cd[them] = Math.min(foe.ultimate.cd, cd[them] + 1);
    foe.hp = Math.max(0, foe.hp - dmg);
    if (ult && me.ultimate.drainPct) me.hp = Math.min(me.maxHp, me.hp + Math.floor((dmg * me.ultimate.drainPct) / 100));
    strikes.push({ by: who, dmg, ult, guarded, substituted, negated });
  }
  // After-combat healing for survivors.
  for (const who of ['a', 'd']) {
    const u = side[who];
    if (u.hp > 0 && prof[who].flags.heal) u.hp = Math.min(u.maxHp, u.hp + prof[who].flags.heal);
  }
  const summary = (who, h) => ({
    hpAfter: side[who].hp, dmg: h.dmg, hits: strikes.filter(x => x.by === who).length || (who === 'a' ? 1 : 0),
    edge: h.edge, effective: h.effective, guardStat: h.guardStat,
    ult: strikes.some(x => x.by === who && x.ult), cdAfter: cd[who], subUsed: subUsed[who], stats: prof[who].st,
    rage: rage[who], landed: strikes.some(x => x.by === who && x.dmg > 0),
  });
  return {
    strikes, counters,
    attacker: { ...summary('a', toD), hits: order.filter(x => x === 'a').length },
    defender: { ...summary('d', toA), hits: counters ? order.filter(x => x === 'd').length : 0 },
  };
}
