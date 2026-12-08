// Nindō Shōtotsu — game data: shinobi kits, jutsu, ninja tools and constants.
// Every number here is a first-pass playtest value from the design doc.

export const CONST = {
  rows: 3,
  cols: 3,               // per side: 0 = Back, 1 = Mid, 2 = Front
  roundsToWin: 2,        // best of 3
  subStocks: 3,
  baseChakraRegen: 2,
  gaugeMax: 100,
  awakenTurns: 3,
  planSeconds: 20,
  reactSeconds: 5,
  pressureTurn: 15,      // Final Clash: from this turn, all damage +50% (keeps rounds from stalling)
};

export const ROWS = ['Top', 'Middle', 'Bottom'];
export const COLS = ['Back', 'Mid', 'Front'];

export const TYPES = {
  tai: { name: 'Taijutsu', color: '#d0483a' },
  gen: { name: 'Genjutsu', color: '#9a6cd8' },
  nin: { name: 'Ninjutsu', color: '#3f8fe0' },
  util: { name: 'Utility', color: '#8c93a8' },
  tool: { name: 'Ninja tool', color: '#a87a4a' },
};

export const NATURES = {
  fire: { name: 'Fire', color: '#ee8130' },
  wind: { name: 'Wind', color: '#6fcf7f' },
  lightning: { name: 'Lightning', color: '#e0c020' },
  earth: { name: 'Earth', color: '#b5894f' },
  water: { name: 'Water', color: '#6390f0' },
  yin: { name: 'Yin', color: '#8a6cc4' },
  explosion: { name: 'Explosion', color: '#e86a3a', counts: ['earth', 'lightning'] },
  none: { name: 'Pure chakra', color: '#8c93a8' },
};

// Fire > Wind > Lightning > Earth > Water > Fire
export const BEATS = { fire: 'wind', wind: 'lightning', lightning: 'earth', earth: 'water', water: 'fire' };

export const PATTERNS = {
  close: 'Close: both in Front, within 1 row',
  dash: 'Dash: rush to your Front column, then hit within 1 row',
  row: 'Row: every enemy tile in your row',
  col: 'Column: one enemy column, all 3 rows',
  tile: 'Tile: one chosen enemy tile',
  cross: 'Cross: a chosen tile plus the 4 around it',
  area: 'Area: the whole enemy grid',
  frontcol: 'Enemy Front column',
  backcol: 'Enemy Back column',
  closecross: 'Close Cross: the enemy Front tile in your row plus the tiles around it',
  self: 'Self',
  charges: 'Every clay charge',
  ambush: 'Any enemy tile in a clone\'s row',
  reaction: 'Reaction (not an Action)',
  place: 'Chosen enemy tile',
  sweep: 'Your tile and the 4 around it',
};

const R_ANY = [2, 6], R_CLOSE = [2, 2], R_MID = [3, 4], R_FAR = [5, 6], R_MIDFAR = [3, 6];

// ---------------------------------------------------------------- universal actions
export const UNIVERSAL = {
  strike: { id: 'strike', name: 'Strike', type: 'tai', cost: 0, pattern: 'close', range: R_CLOSE, dmg: 6, desc: '6 damage.' },
  kunai: { id: 'kunai', name: 'Kunai Throw', type: 'tool', cost: 0, pattern: 'row', range: R_ANY, dmg: 4, noClash: true, desc: '4 damage. Never clashes.' },
  guard: { id: 'guard', name: 'Guard', type: 'util', cost: 0, pattern: 'self', desc: 'Halve Taijutsu and Ninjutsu damage this turn (Genjutsu goes through). +1 chakra.' },
  charge: { id: 'charge', name: 'Charge Chakra', type: 'util', cost: 0, pattern: 'self', desc: '+4 chakra. You take +25% damage this turn.' },
  sweep: { id: 'sweep', name: 'Clear the Ground', type: 'util', cost: 1, pattern: 'sweep', cooldown: 3, desc: 'Destroy enemy traps (shadows, tags, clay) and wipe terrain on your tile and the 4 around it. Usable every 3 turns.' },
};

// ---------------------------------------------------------------- ninja tools (once per round)
export const TOOLS = {
  tag: { id: 'tag', name: 'Explosive Tag', type: 'tool', cost: 0, pattern: 'place', target: 'enemyTile', desc: 'Hide a trap on an enemy tile: 12 damage to whoever ends a Move there (armed next turn).' },
  smoke: { id: 'smoke', name: 'Smoke Bomb', type: 'tool', cost: 0, pattern: 'self', desc: 'For the next turn, the opponent can\'t see which tile you\'re on.' },
  pill: { id: 'pill', name: 'Soldier Pill', type: 'tool', cost: 0, pattern: 'self', desc: '+5 chakra (or stamina) immediately.' },
  wire: { id: 'wire', name: 'Wire Strings', type: 'tool', cost: 0, pattern: 'row', range: R_ANY, dmg: 0, noClash: true, desc: 'Your row: the target is Bound (can\'t move next turn).' },
  windmill: { id: 'windmill', name: 'Windmill Shuriken', type: 'tool', cost: 0, pattern: 'row', range: R_FAR, dmg: 14, noClash: true, desc: 'Row, Far range: 14 damage. Never clashes.' },
  medkit: { id: 'medkit', name: 'Medical Kit', type: 'tool', cost: 0, pattern: 'self', desc: 'Heal 12 and remove harmful effects.' },
};

// ---------------------------------------------------------------- shinobi
export const SHINOBI = {
  naruto: {
    id: 'naruto', name: 'Naruto Uzumaki', era: 'Shippuden', archetype: 'Swarm',
    hp: 110, chakra: 12, speed: 7, natures: ['wind'],
    sprite: 'sprites/naruto-shippuden.webp', face: 'sprites/naruto-shippuden-face.webp',
    awakenSprite: 'sprites/naruto-kurama-link-mode.webp', awakenFace: 'sprites/naruto-kurama-link-mode-face.webp',
    blurb: 'The never-give-up brawler who wins by numbers.',
    signature: { name: 'Shadow Clones', text: 'Clones stand on empty tiles of his grid and look exactly like him to the opponent. Any attack that covers a clone pops it; Naruto is only hurt if his own tile is covered. Each clone adds +3 to his Taijutsu (up to 3 clones).' },
    jutsu: ['multiClone', 'uzumakiBarrage', 'rasengan', 'cloneSwap', 'cloneAmbush', 'rasenshuriken'],
    paths: {
      swarm: { name: 'Swarm Path', text: 'Multi Shadow Clone costs 2 and the cap is 6 clones, but Rasengan only gets +3 from a clone.' },
      sage: { name: 'Sage Path', text: 'Max 2 clones. A clone that survives 3 turns becomes a Sage charge (+8 to his next Ninjutsu).', jutsu: 'frogKata' },
    },
    awakening: { name: 'Nine-Tails Chakra Mode', text: 'Clones cost 0 and Rasenshuriken costs 4.' },
  },
  sasuke: {
    id: 'sasuke', name: 'Sasuke Uchiha', era: 'Shippuden', archetype: 'Duelist',
    hp: 100, chakra: 11, speed: 9, natures: ['fire', 'lightning'],
    sprite: 'sprites/sasuke-shippuden.webp', face: 'sprites/sasuke-shippuden-face.webp',
    awakenSprite: 'sprites/sasuke-susanoo.webp', awakenFace: 'sprites/sasuke-susanoo-face.webp',
    blurb: 'He wins one perfect read at a time.',
    signature: { name: 'Sharingan', text: 'Gains 1 Tomoe (max 3) each turn he takes no damage. 1 Tomoe is spent automatically to win a same-type clash. 2 Tomoe: Read (lock only a Move; pick the Action after seeing moves). 3 Tomoe: Genjutsu: Sharingan.' },
    jutsu: ['fireball', 'phoenixFlower', 'chidori', 'chidoriCurrent', 'lionCombo', 'kirin'],
    paths: {
      avenger: { name: 'Avenger Path', text: 'Lightning jutsu cost 1 less.' },
      flame: { name: 'Flame Path', text: 'Fire Scorch lasts the whole round.', jutsu: 'amaterasu' },
    },
    awakening: { name: 'Mangekyō Sharingan (Susano\'o)', text: 'Takes half damage from everything, and Tomoe refill to 3 each turn.' },
  },
  sakura: {
    id: 'sakura', name: 'Sakura Haruno', era: 'Shippuden', archetype: 'Rushdown',
    hp: 105, chakra: 10, speed: 6, natures: ['earth', 'water'],
    sprite: 'sprites/sakura-shippuden.webp', face: 'sprites/sakura-shippuden-face.webp',
    awakenSprite: 'sprites/sakura-strength-of-a-hundred.webp', awakenFace: 'sprites/sakura-strength-of-a-hundred-face.webp',
    blurb: 'She breaks the battlefield and outlasts you.',
    signature: { name: 'Yin Seal & Cracked earth', text: 'Each turn she ends with 5+ chakra, the Yin Seal gains 1 (max 5). Her heavy Taijutsu cracks the enemy tiles it hits: Cracked tiles can\'t be stood on for 2 turns.' },
    jutsu: ['cherryImpact', 'heavenKick', 'groundShatter', 'scalpel', 'mysticPalm', 'genRelease'],
    paths: {
      medic: { name: 'Medic Path', text: 'Mystical Palm costs 2. At 5 seals she can release Strength of a Hundred early.' },
      brawler: { name: 'Brawler Path', text: 'Her Taijutsu gets +2 damage for every Cracked enemy tile.' },
    },
    awakening: { name: 'Strength of a Hundred', text: 'Spends the Yin Seal to heal 8 per seal over 3 turns, and her Taijutsu deals +50%.' },
  },
  lee: {
    id: 'lee', name: 'Rock Lee', era: 'Shippuden', archetype: 'Rushdown',
    hp: 105, chakra: 10, speed: 10, stamina: true, regen: 3, natures: [],
    sprite: 'sprites/rock-lee-shippuden.webp', face: 'sprites/rock-lee-shippuden-face.webp',
    awakenSprite: 'sprites/rock-lee-shippuden-gates.webp', awakenFace: 'sprites/rock-lee-shippuden-gates-face.webp',
    blurb: 'All-in Taijutsu that pays for power with his own HP.',
    signature: { name: 'Eight Gates', text: 'Open one gate per turn for free (up to Gate 6). Each gate: +2 Taijutsu damage, but lose HP equal to gates open at the end of each turn. Gate 3+: move 2 tiles. Gate 5+: his Taijutsu beats Ninjutsu in a clash if its Power is higher. Can\'t use Ninjutsu or Genjutsu; takes 25% less from Genjutsu. Uses Stamina (+3/turn).' },
    jutsu: ['leafHurricane', 'dynamicEntry', 'primaryLotus', 'hiddenLotus', 'dropWeights', 'risingWind'],
    paths: {
      gates: { name: 'Gates Path', text: 'The Eight Gates as described.' },
      drunken: { name: 'Drunken Fist Path', text: 'No gates (Lotuses need none). Each Taijutsu deals a random ×0.5 to ×2, and at the end of each turn he may stumble 1 tile at random.' },
    },
    awakening: { name: 'Morning Peacock (Gate 6)', text: 'Gates jump to 6 (Gates Path). For 3 turns his Close Taijutsu reach any row.' },
  },
  gaara: {
    id: 'gaara', name: 'Gaara', era: 'Shippuden (Kazekage)', archetype: 'Zoner',
    hp: 95, chakra: 13, speed: 3, natures: ['earth', 'wind'],
    sprite: 'sprites/gaara-shippuden.webp', face: 'sprites/gaara-shippuden-face.webp',
    blurb: 'An unbreakable wall that buries you from the Back column.',
    signature: { name: 'Sand Meter', text: 'Gains 1 sand per turn (+2 more when he Guards), max 10. Ultimate Defense spends 3 sand automatically whenever he\'s hit, halving the damage.' },
    jutsu: ['sandCoffin', 'sandBurial', 'sandShuriken', 'sandTsunami', 'sandArmor', 'thirdEye'],
    paths: {
      shield: { name: 'Shield Path', text: 'Ultimate Defense costs only 2 sand.' },
      coffin: { name: 'Coffin Path', text: 'Sand Burial does full damage to any target standing on a Sand tile, Bound or not.' },
    },
    awakening: { name: 'Absolute Defense', text: 'Ultimate Defense is free, and his sand jutsu cost 2 less.' },
  },
  shikamaru: {
    id: 'shikamaru', name: 'Shikamaru Nara', era: 'Shippuden', archetype: 'Trapper',
    hp: 95, chakra: 11, speed: 4, natures: ['yin', 'fire'],
    sprite: 'sprites/shikamaru-shippuden.webp', face: 'sprites/shikamaru-shippuden-face.webp',
    blurb: 'He wins the fight three turns before it happens.',
    signature: { name: 'Shadow Plans', text: 'Keeps up to 3 hidden shadows on enemy tiles (the opponent only sees the count). A shadow arms the turn after it\'s placed. If the opponent ends a Move on an armed shadow, they\'re Caught: their Action that turn is cancelled.' },
    jutsu: ['layPlan', 'shadowPossession', 'neckBind', 'shadowSewing', 'flashTag', 'thinkingPose'],
    paths: {
      strategist: { name: 'Strategist Path', text: 'Up to 4 shadows, and he hides a free shadow whenever an attack misses him.' },
      shadow: { name: 'Shadow Path', text: 'Only 2 shadows, but Shadow Possession reaches any range and Neck Bind gets +6.' },
    },
    awakening: { name: 'Checkmate', text: 'Every hidden shadow creeps 1 tile toward the opponent each turn.' },
  },
  kakashi: {
    id: 'kakashi', name: 'Kakashi Hatake', era: 'Shippuden', archetype: 'Adapter',
    hp: 100, chakra: 10, speed: 8, regen: 1, natures: ['lightning', 'water', 'earth'],
    sprite: 'sprites/kakashi.webp', face: 'sprites/kakashi-face.webp',
    awakenSprite: 'sprites/kakashi-mangekyo.webp', awakenFace: 'sprites/kakashi-mangekyo-face.webp',
    blurb: 'He shows up with a plan for whatever you brought.',
    signature: { name: 'Copy Wheel', text: 'When the opponent uses a Ninjutsu or Genjutsu that hits him or passes through his row, he copies it into his Copy slot for the round. Copied jutsu cost +1. Chakra regen is +1 (Sharingan drain).' },
    jutsu: ['lightningBlade', 'waterDragon', 'mudWall', 'ninken', 'hiddenMist', 'thousandYears'],
    paths: {
      copy: { name: 'Copy Ninja Path', text: '2 Copy slots.' },
      hound: { name: 'Hound Path', text: 'A target hit by Ninken has its next Action type shown to Kakashi before he locks his own. Lightning Blade costs 4.' },
    },
    awakening: { name: 'Mangekyō Sharingan (Kamui)', text: 'One free Substitution each turn that doesn\'t spend a stock.' },
  },
  deidara: {
    id: 'deidara', name: 'Deidara', era: 'Shippuden', archetype: 'Zoner / Trapper',
    hp: 90, chakra: 12, speed: 5, natures: ['earth', 'lightning'],
    sprite: 'sprites/deidara.webp', face: 'sprites/deidara-face.webp',
    blurb: 'He turns your side of the arena into a minefield.',
    signature: { name: 'Clay Charges', text: 'Places clay on enemy tiles (max 5). Katsu! detonates them all: 10 to a shinobi on a charge, 4 if next to one. Flight: while in his Back column, Dash and Close attacks can\'t reach him.' },
    jutsu: ['c1Birds', 'c1Spiders', 'katsu', 'c2Dragon', 'c3', 'clayClone'],
    paths: {
      artist: { name: 'Artist Path', text: 'C3 costs 6, and each charge left at the end of a round becomes Awakening gauge for the next.' },
      saboteur: { name: 'Saboteur Path', text: 'All C1 charges are hidden, and Katsu! deals 12 per charge.' },
    },
    awakening: { name: 'C4 Karura', text: 'For 3 turns the opponent takes 5 unavoidable damage each turn, unless they used a Lightning jutsu that turn.' },
  },
};

export const ROSTER = ['naruto', 'sasuke', 'sakura', 'lee', 'gaara', 'shikamaru', 'kakashi', 'deidara'];

// ---------------------------------------------------------------- jutsu
export const JUTSU = {
  // Naruto
  multiClone: { name: 'Multi Shadow Clone', type: 'util', cost: 3, pattern: 'self', desc: 'Create 2 clones on random open tiles of your grid.' },
  uzumakiBarrage: { name: 'Uzumaki Barrage', type: 'tai', cost: 2, pattern: 'close', range: R_CLOSE, dmg: 8, desc: '8, +4 per clone (up to 3). Clones stay.' },
  rasengan: { name: 'Rasengan', type: 'nin', nature: 'none', cost: 4, pattern: 'dash', dmg: 18, desc: '18. Consumes a clone for +6 if you have one.' },
  cloneSwap: { name: 'Clone Swap', type: 'util', cost: 1, pattern: 'reaction', desc: 'Reaction: when about to be hit, pop a clone and take its place instead of spending a Substitution stock.' },
  cloneAmbush: { name: 'Clone Ambush', type: 'tai', cost: 2, pattern: 'ambush', dmg: 10, desc: 'Spend 1 clone: 10 to the opponent if they stand in that clone\'s row. Ignores range.' },
  rasenshuriken: { name: 'Wind Style: Rasenshuriken', type: 'nin', nature: 'wind', cost: 7, pattern: 'cross', range: R_MIDFAR, dmg: 30, charged: true, target: 'enemyTile', desc: 'Charged. 30. Needs and consumes 2 clones. 5 recoil to Naruto.' },
  frogKata: { name: 'Frog Kata', type: 'tai', cost: 2, pattern: 'close', range: R_CLOSE, dmg: 12, pierce: true, path: true, desc: '12. Hits through Guard.' },

  // Sasuke
  fireball: { name: 'Fire Style: Fireball', type: 'nin', nature: 'fire', cost: 3, pattern: 'row', range: R_MID, dmg: 14, desc: '14. Scorches the tile hit.' },
  phoenixFlower: { name: 'Phoenix Flower', type: 'nin', nature: 'fire', cost: 2, pattern: 'row', range: R_FAR, dmg: 12, desc: '3 hits of 4. Guard only blocks 1 hit.' },
  chidori: { name: 'Chidori', type: 'nin', nature: 'lightning', cost: 4, pattern: 'dash', dmg: 20, desc: '20.' },
  chidoriCurrent: { name: 'Chidori Current', type: 'nin', nature: 'lightning', cost: 3, pattern: 'frontcol', dmg: 10, desc: '10 to the enemy Front column. A Taijutsu that hits him this turn takes 8 back.' },
  lionCombo: { name: 'Lion Combo', type: 'tai', cost: 2, pattern: 'close', range: R_CLOSE, dmg: 14, desc: '14.' },
  kirin: { name: 'Kirin', type: 'nin', nature: 'lightning', cost: 7, pattern: 'area', dmg: 28, charged: true, desc: 'Charged. 28 to the whole enemy grid. Only if he used a Fire jutsu in the last 2 turns.' },
  amaterasu: { name: 'Amaterasu', type: 'nin', nature: 'fire', cost: 5, pattern: 'tile', range: R_ANY, dmg: 12, target: 'enemyTile', path: true, desc: '12, and the target burns for 4 per turn until they Substitute.' },
  sharinganGenjutsu: { name: 'Genjutsu: Sharingan', type: 'gen', cost: 0, pattern: 'row', range: R_ANY, dmg: 0, special: true, desc: 'Spend 3 Tomoe. Your row, any range: the target can\'t act next turn.' },

  // Sakura
  cherryImpact: { name: 'Cherry Blossom Impact', type: 'tai', cost: 3, pattern: 'closecross', dmg: 16, desc: '16. Cracks every tile hit.' },
  heavenKick: { name: 'Heavenly Kick of Pain', type: 'tai', cost: 4, pattern: 'dash', dmg: 18, desc: '18. Cracks the target\'s tile.' },
  groundShatter: { name: 'Ground Shatter', type: 'tai', cost: 4, pattern: 'frontcol', dmg: 12, needFront: true, desc: '12 to the enemy Front column; cracks the whole column. Sakura must be in her Front column.' },
  scalpel: { name: 'Chakra Scalpel', type: 'tai', cost: 2, pattern: 'close', range: R_CLOSE, dmg: 8, desc: '8. The target\'s next jutsu costs +2.' },
  mysticPalm: { name: 'Mystical Palm', type: 'util', cost: 3, pattern: 'self', desc: 'Heal 15. Twice per round (3 times on Medic Path).' },
  genRelease: { name: 'Genjutsu Release', type: 'util', cost: 1, pattern: 'self', desc: 'Remove harmful effects; immune to Genjutsu this turn.' },

  // Rock Lee
  leafHurricane: { name: 'Leaf Hurricane', type: 'tai', cost: 1, pattern: 'close', range: R_CLOSE, dmg: 10, pierce: true, desc: '10. Breaks Guard.' },
  dynamicEntry: { name: 'Dynamic Entry', type: 'tai', cost: 2, pattern: 'dash', reach: 4, dmg: 12, desc: '12. Dash that reaches one column further.' },
  primaryLotus: { name: 'Primary Lotus', type: 'tai', cost: 3, pattern: 'close', range: R_CLOSE, dmg: 22, needGate: 1, desc: '22. Needs Gate 1. Lee can\'t move next turn.' },
  hiddenLotus: { name: 'Hidden Lotus', type: 'tai', cost: 5, pattern: 'close', range: R_CLOSE, dmg: 36, needGate: 3, desc: '36. Needs Gate 3. Lee takes 10.' },
  dropWeights: { name: 'Drop the Weights', type: 'util', cost: 0, pattern: 'self', desc: 'Once per round: +1 movement for the rest of the round.' },
  risingWind: { name: 'Leaf Rising Wind', type: 'tai', cost: 2, pattern: 'close', range: R_CLOSE, dmg: 10, desc: '10. Knocks the target back 1 column.' },

  // Gaara
  sandCoffin: { name: 'Sand Coffin', type: 'nin', nature: 'earth', cost: 3, pattern: 'tile', range: R_ANY, dmg: 6, target: 'enemyTile', sand: true, desc: '6. The target is Bound (can\'t move next turn).' },
  sandBurial: { name: 'Sand Burial', type: 'nin', nature: 'earth', cost: 5, pattern: 'tile', range: R_ANY, dmg: 10, target: 'enemyTile', sand: true, desc: '28 against a Bound target, otherwise 10.' },
  sandShuriken: { name: 'Sand Shuriken', type: 'nin', nature: 'earth', cost: 1, pattern: 'row', range: R_ANY, dmg: 7, sand: true, desc: '7.' },
  sandTsunami: { name: 'Sand Tsunami', type: 'nin', nature: 'earth', cost: 5, pattern: 'area', dmg: 20, charged: true, sand: true, desc: 'Charged. 20 to the whole enemy grid; puts Sand on 3 enemy tiles.' },
  sandArmor: { name: 'Sand Armor', type: 'util', cost: 2, pattern: 'self', sand: true, desc: '+4 sand.' },
  thirdEye: { name: 'Third Eye', type: 'util', cost: 1, pattern: 'self', desc: 'For 2 turns, see the opponent\'s hidden pieces (clones, traps, mist).' },

  // Shikamaru
  layPlan: { name: 'Lay a Plan', type: 'util', cost: 1, pattern: 'place', target: 'enemyTile', desc: 'Hide a shadow on an enemy tile.' },
  shadowPossession: { name: 'Shadow Possession', type: 'nin', nature: 'yin', cost: 3, pattern: 'row', range: R_MID, dmg: 0, desc: 'Bound, and the target can\'t use Taijutsu next turn.' },
  neckBind: { name: 'Shadow Neck Bind', type: 'nin', nature: 'yin', cost: 4, pattern: 'tile', range: R_ANY, dmg: 8, target: 'enemyTile', desc: '22 against a Caught or Bound target, otherwise 8.' },
  shadowSewing: { name: 'Shadow Sewing', type: 'nin', nature: 'yin', cost: 4, pattern: 'row', range: R_ANY, dmg: 12, desc: '12.' },
  flashTag: { name: 'Flash Tag', type: 'tool', cost: 1, pattern: 'row', range: R_ANY, dmg: 0, noClash: true, desc: 'Blinds: the target\'s next aimed jutsu lands on a random tile.' },
  thinkingPose: { name: 'Thinking Pose', type: 'util', cost: 0, pattern: 'place', target: 'enemyTile', desc: '+3 chakra, and move your oldest shadow to the chosen tile.' },

  // Kakashi
  lightningBlade: { name: 'Lightning Blade', type: 'nin', nature: 'lightning', cost: 5, pattern: 'dash', dmg: 24, desc: '24.' },
  waterDragon: { name: 'Water Dragon', type: 'nin', nature: 'water', cost: 4, pattern: 'row', range: R_MIDFAR, dmg: 16, desc: '16. Turns the tile hit into Water (Lightning deals +50% there).' },
  mudWall: { name: 'Earth Style: Mud Wall', type: 'util', cost: 3, pattern: 'self', desc: 'Blocks every Row and Column Ninjutsu aimed at you this turn.' },
  ninken: { name: 'Summoning: Ninken', type: 'util', cost: 3, pattern: 'backcol', dmg: 6, desc: '6 to anyone in the enemy Back column; a target hit is Bound.' },
  hiddenMist: { name: 'Hidden Mist', type: 'util', cost: 2, pattern: 'self', desc: 'For 2 turns, the opponent can\'t see which tile he\'s on.' },
  thousandYears: { name: 'One Thousand Years of Death', type: 'tai', cost: 0, pattern: 'close', range: R_CLOSE, dmg: 5, desc: '5. The target can\'t Guard next turn.' },

  // Deidara
  c1Birds: { name: 'C1 Birds', type: 'util', cost: 2, pattern: 'place', target: 'enemyTile', desc: 'Place 3 visible charges: the chosen tile and 2 next to it.' },
  c1Spiders: { name: 'C1 Spiders', type: 'util', cost: 2, pattern: 'place', target: 'enemyTile', desc: 'Place 2 hidden charges: the chosen tile and 1 next to it.' },
  katsu: { name: 'Katsu!', type: 'nin', nature: 'explosion', cost: 1, pattern: 'charges', dmg: 10, desc: 'Detonate every charge: 10 on a charge, 4 next to one.' },
  c2Dragon: { name: 'C2 Dragon', type: 'nin', nature: 'explosion', cost: 5, pattern: 'area', dmg: 16, charged: true, desc: 'Charged. 16 to the whole enemy grid; leaves 2 visible charges.' },
  c3: { name: 'C3', type: 'nin', nature: 'explosion', cost: 7, pattern: 'cross', range: R_ANY, dmg: 30, charged: true, target: 'enemyTile', desc: 'Charged. 30; cracks every tile hit.' },
  clayClone: { name: 'Clay Clone', type: 'util', cost: 2, pattern: 'self', desc: 'The next Close or Dash attacker to hit him takes 10.' },
};
for (const [id, j] of Object.entries(JUTSU)) j.id = id;

export function jutsuInfo(id) {
  return JUTSU[id] || UNIVERSAL[id] || TOOLS[id] || null;
}

export function defaultLoadout(shinobiId) {
  const s = SHINOBI[shinobiId];
  const pathIds = Object.keys(s.paths);
  return { shinobi: shinobiId, path: pathIds[0], jutsu: s.jutsu.slice(0, 4), tool: 'pill' };
}

export function jutsuPool(shinobiId, path) {
  const s = SHINOBI[shinobiId];
  const extra = s.paths[path]?.jutsu;
  return extra ? [...s.jutsu, extra] : [...s.jutsu];
}
