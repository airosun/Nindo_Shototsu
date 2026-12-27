// Every number and kit in the game. Start here to rebalance or to add a shinobi.
//
// A shinobi entry is one VERSION of a character: `char` is who they are, `era` is which version.
// Part 1 and later Shippuden versions are new entries with the same `char`, their own id, stats, kit and art.
// A passive may set `enter` to change how much chakra a shinobi comes in from reserve with (normally RULES.chakraEnter),
// or `stocks` to change how many substitution stocks they start with (normally RULES.subStocks).

export const LANES = 7;
export const RULES = {
  draft: 6, cell: 4, field: 3,
  chakraMax: 100, chakraStart: 40, chakraTurn: 15, chakraBasic: 10, chakraEnter: 50, chakraSecond: 20, mold: 25,
  subStocks: 3, subDamage: 0.3, secretStocks: 2, // substituting costs stocks only, never chakra
  adv: 1.25, dis: 0.8, wet: 1.15, burn: 60, groundTurns: 3, wallTurns: 2,
  breakCost: 20, cloneDamage: 0.5, cloneMold: 0.5, cloneCombo: 0.75, pursuit: 1.25, clearCd: 3, comboCost: 25, comboCd: 3, followUp: 60, counter: 60,
  shrink: [], // lanes never close for now. To bring it back: [{ alive: 4, lanes: 5 }, { alive: 2, lanes: 3 }]
  maxTurns: 60, // safety net: then the higher share of cell HP wins
};

export const ERAS = { part1: 'Part 1', early: 'Early Shippuden', late: 'Late Shippuden' };
export const NATURES = { fire: 'Fire', wind: 'Wind', lightning: 'Lightning', earth: 'Earth', water: 'Water', none: 'No nature' };
export const BEATS = { fire: 'wind', wind: 'lightning', lightning: 'earth', earth: 'water', water: 'fire' };

export const STATUS = {
  slowed: ['Slowed', 'Moves 1 lane less.'],
  rooted: ['Rooted', "Can't move, but can still act and substitute."],
  held: ['Held', "Can't move, swap or substitute. They can still act."],
  trapped: ['Trapped', "Can't act or swap, but can still move. Sharingan genjutsu can only be broken by someone caught in it who has a Sharingan too. Other genjutsu can be broken by them or an ally in the next lane. Breaking costs 20 chakra."],
  dazed: ['Dazed', 'Their next attack deals 25% less.'],
  mist: ['Steam', 'Takes 25% less damage until their next turn.'],
  counter: ['Nunchaku', 'Answers the first basic that hits him with 60 power.'],
  spent: ['Drained', "Can't act on their next turn, but can still move."],
  hundred: ['Hundred Healings', 'Basics deal 50% more.'],
};
/** Status effects that hurt whoever has them. The board marks these loudly. */
export const BAD = ['trapped', 'held', 'spent', 'rooted', 'slowed', 'dazed'];
export const GROUND = {
  burning: ['Burning', 'Anyone who ends their turn here takes 60 damage.'],
  wet: ['Wet', 'Lightning attacks deal 15% more here.'],
  sand: ['Sand', 'Leaving this lane costs 1 extra movement.'],
  wall: ['Wall', 'Blocks the next hit on this lane, except genjutsu.'],
};

/*
 Action fields
   shape   front | sides | wide | reach (with reach: n) | any | full | sand (front, or any lane covered in Sand)
           self | ally (next lane) | allyself | own (own open lane within reach) | trap (enemy lane within reach)
   power   0 when it deals no damage. splash: power dealt to the lanes beside the target
   stat    tai | nin. Left out: the shinobi's higher attack stat
   nature, gen (genjutsu), unsub (can't be substituted), pierce (ignores walls)
   status  put on whoever is hit. deep: a Trapped that can't be broken early (leave it out for genjutsu that can).
           sharingan: with deep, a target who has a Sharingan can still break it themselves
   ground  { k, turns?, all?, lock? } left on the target lane, or on every lane hit with all
   holds   the status lasts until the user's next turn comes up in the action order
   Others  push, follow, shatter, drain, selfPct, spend, heal, healPct, hundred, give, clone, detonate, sandStocks, needBurning
*/
const A = (name, shape, power, desc, more = {}) => ({ name, shape, power, desc, ...more });

export const SHINOBI = [
  {
    id: 'naruto-early', char: 'naruto', name: 'Naruto', era: 'early', art: 'naruto-shippuden', nature: 'wind',
    hp: 1100, tai: 95, nin: 110, def: 90, res: 90, speed: 95, style: 'Crowds the lanes and never runs dry',
    passive: { id: 'giveup', name: 'Never Give Up', desc: 'The first time he drops below 30% HP, he gains 40 chakra.' },
    tool: A('Fūma Shuriken', 'reach', 60, 'Can be thrown 1 lane to either side. If the target substitutes, it also hits them in their new lane.', { reach: 1, follow: true }),
    j1: A('Shadow Clone', 'own', 0, 'Summons a clone in an open lane. From next turn it moves and acts on its own at 50% damage, molds half as much chakra for Naruto and can join joint attacks. Any hit makes it vanish.', { reach: 2, clone: true }),
    j2: A('Giant Rasengan', 'front', 400, 'Pushes the target 1 lane if one is open.', { push: true }),
    secret: A('Rasenshuriken', 'reach', 500, 'Also deals 200 power to the lanes beside the target.', { reach: 2, nature: 'wind', splash: 200 }),
  },
  {
    id: 'sasuke-early', char: 'sasuke', name: 'Sasuke', era: 'early', sharingan: true, art: 'sasuke-shippuden', nature: 'lightning',
    hp: 900, tai: 100, nin: 115, def: 80, res: 85, speed: 115, style: 'Punishes anyone who substitutes',
    passive: { id: 'pursuit', name: 'Sharingan Pursuit', desc: 'Deals 25% more damage to anyone who substituted this turn or on his previous turn.' },
    tool: A('Wire Shuriken', 'reach', 50, 'Can be thrown 1 lane to either side. The target is Slowed.', { reach: 1, status: 'slowed' }),
    j1: A('Great Fireball', 'wide', 170, 'Leaves the front lane Burning.', { nature: 'fire', ground: { k: 'burning' } }),
    j2: A('Chidori', 'reach', 380, 'Lunges at a lane up to 1 from front.', { reach: 1, nature: 'lightning' }),
    secret: A('Kirin', 'any', 600, "Can't be substituted. Only usable while an enemy lane is Burning.", { nature: 'lightning', unsub: true, needBurning: true }),
  },
  {
    id: 'sakura-early', char: 'sakura', name: 'Sakura', era: 'early', art: 'sakura-shippuden', nature: 'water',
    hp: 1100, tai: 110, nin: 80, def: 100, res: 80, speed: 80, style: 'Durable healer who breaks through walls',
    passive: { id: 'control', name: 'Precise Control', desc: 'Her jutsu cost 5 less chakra.' },
    tool: A('Soldier Pill', 'ally', 0, 'Gives 20 chakra to an ally in the next lane.', { give: 20, cd: 3 }),
    j1: A('Mystical Palm', 'allyself', 0, 'Heals herself or an ally in the next lane for 200 HP.', { heal: 200, cd: 3 }),
    j2: A('Cherry Blossom Impact', 'front', 400, 'Destroys any wall or trap in the lane and still hits.', { stat: 'tai', shatter: true }),
    secret: A('Hundred Healings', 'self', 0, 'Heals 40% of her max HP. Her basics deal 50% more for her next 3 turns.', { healPct: 40, hundred: 3 }),
  },
  {
    id: 'kakashi-early', char: 'kakashi', name: 'Kakashi', era: 'early', sharingan: true, art: 'kakashi', nature: 'lightning',
    hp: 900, tai: 95, nin: 110, def: 80, res: 90, speed: 105, style: 'Flexible answer to any cell',
    passive: { id: 'copy', name: 'Copy Ninja', desc: 'Once per battle, he can use the last jutsu 1 an enemy used in place of his own.' },
    tool: A('Flash Bomb', 'reach', 40, "The target is Dazed, so their next attack deals 25% less.", { reach: 2, status: 'dazed' }),
    j1: A('Water Dragon', 'front', 280, 'Leaves the lane Wet.', { nature: 'water', ground: { k: 'wet' } }),
    j2: A('Lightning Blade', 'front', 400, 'Ignores walls.', { nature: 'lightning', pierce: true }),
    secret: A('Kamui', 'reach', 450, "Can't be substituted. Kakashi can't act on his next turn.", { reach: 2, unsub: true, spend: true }),
  },
  {
    id: 'lee-early', char: 'lee', name: 'Lee', era: 'early', art: 'rock-lee-shippuden', nature: 'none',
    hp: 1000, tai: 130, nin: 40, def: 80, res: 60, speed: 120, style: 'Pure taijutsu burst',
    passive: { id: 'weights', name: 'Drop the Weights', desc: 'Once per battle, as a free action, he goes to 150 Speed (3 lanes) and loses 15 Defense for the rest of the battle.' },
    tool: A('Nunchaku', 'front', 60, 'Until his next turn, the first basic that hits him is answered with 60 power.', { counter: true }),
    j1: A('Leaf Hurricane', 'sides', 220, 'Hits the lanes either side of front, but not front.', { stat: 'tai' }),
    j2: A('Primary Lotus', 'front', 400, 'A heavy taijutsu slam.', { stat: 'tai' }),
    secret: A('Morning Peacock', 'front', 600, 'Lee loses 15% of his max HP.', { stat: 'tai', selfPct: 15 }),
  },
  {
    id: 'shikamaru-early', char: 'shikamaru', name: 'Shikamaru', era: 'early', art: 'shikamaru-shippuden', nature: 'fire',
    hp: 1000, tai: 80, nin: 100, def: 95, res: 105, speed: 85, style: 'Traps and holds that set up allies',
    passive: { id: 'ahead', name: 'Ten Moves Ahead', desc: 'If he starts on the field, one Paper Bomb is already hidden in a random open enemy lane.' },
    tool: A('Paper Bomb', 'trap', 100, 'Hides a trap that goes off when an enemy stops in the lane. He can have 2 out at once.', { reach: 3, trap: true }),
    j1: A('Shadow Possession', 'reach', 0, "The target is Held until Shikamaru's next turn comes up, so every ally can follow up. Ends early if he is knocked out or swapped out. Can be substituted.", { reach: 2, status: 'held', holds: true, cost: 30 }),
    j2: A('Shadow Sewing', 'wide', 200, 'Everyone hit is Slowed.', { status: 'slowed' }),
    secret: A('Shadow Neck Bind', 'reach', 400, 'Sets off every Paper Bomb he has out.', { reach: 2, detonate: true }),
  },
  {
    id: 'gaara-early', char: 'gaara', name: 'Gaara', era: 'early', art: 'gaara-shippuden', nature: 'earth',
    hp: 1150, tai: 60, nin: 105, def: 105, res: 75, speed: 70, style: 'Owns the ground',
    passive: { id: 'shield', name: 'Shield of Sand', desc: 'The first basic or ninja tool that hits him each enemy turn deals half damage.' },
    tool: A('Sand Shuriken', 'reach', 40, 'Scatters Sand over the lane.', { reach: 2, ground: { k: 'sand' } }),
    j1: A('Sand Coffin', 'sand', 200, 'The target is Rooted. Can reach any lane covered in Sand.', { nature: 'earth', status: 'rooted' }),
    j2: A('Sand Burial', 'sand', 400, 'Costs 2 stocks to substitute if the target stands in Sand. Can reach any lane covered in Sand.', { nature: 'earth', sandStocks: true }),
    secret: A('Grand Sand Mausoleum', 'full', 300, 'Covers every enemy lane in Sand.', { nature: 'earth', ground: { k: 'sand', all: true } }),
  },
  {
    id: 'itachi-early', char: 'itachi', name: 'Itachi', era: 'early', sharingan: true, art: 'itachi', nature: 'fire',
    hp: 800, tai: 85, nin: 115, def: 80, res: 95, speed: 110, style: 'Fragile genjutsu controller',
    passive: { id: 'crow', name: 'Crow Clone', desc: 'When he substitutes, the attacker loses 10 chakra.' },
    tool: A('Shuriken Volley', 'wide', 40, 'A quick spread.'),
    j1: A('Genjutsu: Sharingan', 'reach', 120, "Genjutsu, so it can't be substituted. The target is Trapped and only their own Sharingan can break it.", { reach: 2, gen: true, status: 'trapped', deep: true, sharingan: true, cost: 30, cd: 3 }),
    j2: A('Amaterasu', 'front', 250, "The lane is Burning for 5 rounds and can't be cleared. Itachi loses 5% of his max HP.", { nature: 'fire', ground: { k: 'burning', turns: 5, lock: true }, selfPct: 5 }),
    secret: A('Tsukuyomi', 'front', 450, "Genjutsu, so it can't be substituted. The target is Trapped and only their own Sharingan can break it.", { gen: true, status: 'trapped', deep: true, sharingan: true }),
  },
];
/** What having a Sharingan does. Set `sharingan: true` on each version that has one. */
export const SHARINGAN = { name: 'Sharingan', desc: 'Can break free of Sharingan genjutsu for 20 chakra, without using an action.' };
export const BY_ID = Object.fromEntries(SHINOBI.map(s => [s.id, s]));

export const BASIC = A('Basic attack', 'front', 100, 'Hits the lane in front. Landing it gives 10 chakra.', { basic: true });
export const MOLD = A('Mold Chakra', 'self', 0, 'Gain 25 chakra.', { mold: true });
export const CLEAR = A('Clear Ground', 'self', 0, 'Remove traps and ground effects from your lane and the lanes beside it.', { clear: true });
export const SUPPORT = A('Support attack', 'front', 100, 'The leader uses their basic, then the partner adds a 60-power hit.', { basic: true, support: true });

const pair = (a, b) => [a, b].sort().join('+');
/** Combo jutsu by the two shinobi's natures. */
export const COMBOS = {
  [pair('fire', 'wind')]: A('Inferno Gale', 'wide', 300, 'Leaves the front lane Burning.', { ground: { k: 'burning' } }),
  [pair('fire', 'lightning')]: A('Plasma Burst', 'front', 450, 'The target loses 20 chakra.', { drain: 20 }),
  [pair('fire', 'earth')]: A('Lava Flow', 'front', 400, 'The lane is Burning for 5 rounds.', { ground: { k: 'burning', turns: 5 } }),
  [pair('fire', 'water')]: A('Scalding Steam', 'wide', 250, 'Both partners take 25% less damage until their next turn.', { mist: true }),
  [pair('wind', 'lightning')]: A('Thunder Gale', 'reach', 400, 'Ignores walls.', { reach: 2, pierce: true }),
  [pair('wind', 'earth')]: A('Sandstorm', 'wide', 250, 'Covers all 3 lanes in Sand.', { ground: { k: 'sand', all: true } }),
  [pair('wind', 'water')]: A('Ice Prison', 'front', 400, 'The target is Rooted.', { status: 'rooted' }),
  [pair('lightning', 'earth')]: A('Explosion Release', 'front', 400, 'Destroys walls and traps in the lane, and deals 100 power to the lanes beside it.', { shatter: true, splash: 100 }),
  [pair('lightning', 'water')]: A('Storm Surge', 'wide', 300, 'Leaves the front lane Wet.', { ground: { k: 'wet' } }),
  [pair('earth', 'water')]: A('Wood Binding', 'front', 350, 'The target is Held.', { status: 'held' }),
  same: {
    fire: A('Twin Blaze', 'front', 450, 'Leaves the lane Burning.', { ground: { k: 'burning' } }),
    water: A('Twin Torrent', 'front', 450, 'Leaves the lane Wet.', { ground: { k: 'wet' } }),
    earth: A('Twin Quake', 'front', 450, 'Covers the lane in Sand.', { ground: { k: 'sand' } }),
    wind: A('Twin Cyclone', 'front', 450, 'A single crushing gust.'),
    lightning: A('Twin Bolt', 'front', 450, 'A single crushing bolt.'),
  },
  none: A('All-Out Assault', 'front', 450, "Uses the partner's nature, whoever leads."),
};
/** Named pairs belong to the character, so every version can use them. They replace the nature combo. */
export const NAMED = {
  [pair('naruto', 'sasuke')]: A('Scorching Rasenshuriken', 'wide', 350, 'Leaves all 3 lanes Burning. Needs Naruto himself, not a clone.', { ground: { k: 'burning', all: true }, noClone: true }),
  [pair('sasuke', 'kakashi')]: A('Twin Chidori', 'front', 500, 'Ignores walls.', { pierce: true }),
  [pair('sasuke', 'itachi')]: A("Brothers' Crossfire", 'wide', 300, "The front target is also Trapped and only their own Sharingan can break it.", { status: 'trapped', statusFront: true, deep: true, sharingan: true }),
  [pair('lee', 'gaara')]: A('Sand-Bound Lotus', 'front', 450, 'Costs 2 stocks to substitute if the target stands in Sand.', { sandStocks: true }),
};
export function comboFor(leadId, mateId, withClone = false) {
  const a = BY_ID[leadId], b = BY_ID[mateId];
  let named = NAMED[pair(a.char, b.char)]; if (withClone && named?.noClone) named = null;
  const nature = a.nature === 'none' ? b.nature : a.nature;
  const base = named || (a.nature === 'none' || b.nature === 'none' ? COMBOS.none : a.nature === b.nature ? COMBOS.same[a.nature] : COMBOS[pair(a.nature, b.nature)]);
  return { ...base, nature, combo: true, named: !!named };
}

export const COST = { basic: 0, tool: 0, j1: 25, copy: 25, j2: 40, secret: 100, mold: 0, clear: 0, support: 0, combo: 25 };
export const COOLDOWN = { basic: 0, tool: 2, j1: 2, copy: 2, j2: 3, secret: 5, mold: 0, clear: 3, support: 0, combo: 3 };
export const stocksOf = s => s.passive.stocks ?? RULES.subStocks;
export const moveRange = speed => (speed >= 140 ? 3 : speed >= 100 ? 2 : 1);
