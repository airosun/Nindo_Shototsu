// Nindō Shōtotsu icon set: small original SVG icons used everywhere in place of emoji.
// Each icon is drawn on a 24×24 grid and takes its colour from CSS (currentColor) unless noted.

const svg = (body, cls = '', vb = '0 0 24 24') =>
  `<svg class="ico ${cls}" viewBox="${vb}" aria-hidden="true" focusable="false">${body}</svg>`;

export const ICON = {
  // Movement types
  standard: svg('<path d="M9 3.5a2 2 0 1 1 0 .1zM8 8h3l2 4 3 1-.6 1.8-3.8-1.3-.8-1.6-1.2 3.6 2.6 2.6V22h-2v-3.2l-2.6-2.4L6.8 22H4.7l3-8.3.8-2.6-1.8.9V14H4.9v-3.3z" fill="currentColor"/>', 'mv'),
  swift: svg('<path d="M14 4.5a2 2 0 1 1 0 .1zM12.5 8.2l3.3.4 2.2 3.4 2.6.6-.4 1.8-3.4-.8-1-1.5-1.5 3.2 2.2 2.3-1 4.4-1.9-.4.8-3.4-2.7-2.3-2 4.2-5.8.5-.2-1.9 4.6-.4 3.3-7-2-.1-1.6 2.6-1.6-1 2.2-3.7z" fill="currentColor"/><path d="M2 8h5M1 11h4M2 14h4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>', 'mv'),
  aerial: svg('<path d="M3 15c3-7 9-10 18-10-2 2-3.5 3.6-4.6 5.6 1.4-.4 2.6-.5 3.6-.4-2.2 2.6-4.7 4.4-8 5.3 1 .1 2 .3 3 .6C11 19 6.6 19 3 15z" fill="currentColor"/>', 'mv'),
  heavy: svg('<path d="M12 2.5 20 5.5v6c0 5-3.4 8.6-8 10-4.6-1.4-8-5-8-10v-6z" fill="currentColor"/><path d="M12 6v12M8 10h8" stroke="#0007" stroke-width="1.6"/>', 'mv'),
  // Range
  melee: svg('<path d="M4 20 15.5 8.5M15.5 8.5 19 5l1-1-.3 2.2-3.2 3.3M3 17l4 4M6 21l-3-3" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>', 'rg'),
  ranged: svg('<circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="2.4" fill="currentColor"/><path d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4" stroke="currentColor" stroke-width="2"/>', 'rg'),
  // Natures (own colours)
  fire: svg('<path d="M12 2.5c1 3.6 5.5 5.6 5.5 11a5.5 5.5 0 0 1-11 0c0-2.6 1.3-4.2 2.6-5.4.1 1.6.7 2.8 1.8 3.4C10.6 8.6 11 5.2 12 2.5z" fill="#ff6a3d"/><path d="M12 12.5c.8 1.6 2.6 2.4 2.6 4.4a2.6 2.6 0 0 1-5.2 0c0-1.6 1.6-2.6 2.6-4.4z" fill="#ffd35c"/>', 'nat'),
  wind: svg('<path d="M3 8.5h11a3 3 0 1 0-3-3M3 12.5h16a3 3 0 1 1-3 3M3 16.5h8" stroke="#8fe3c8" stroke-width="2.2" fill="none" stroke-linecap="round"/>', 'nat'),
  lightning: svg('<path d="M13.5 2 5 13.5h5.5L9 22l9-12h-5.7z" fill="#ffd84a"/>', 'nat'),
  earth: svg('<path d="m2.5 19 5.5-9 3.5 5 3-4.5 7 8.5z" fill="#c79a5a"/><path d="m8 10 1.6 2.4L11 11z" fill="#e8c48a"/>', 'nat'),
  water: svg('<path d="M12 2.5c3.5 5 6.5 8.5 6.5 12a6.5 6.5 0 0 1-13 0c0-3.5 3-7 6.5-12z" fill="#4fb3ff"/><path d="M9 15a3 3 0 0 0 3 3" stroke="#d8f0ff" stroke-width="1.6" fill="none" stroke-linecap="round"/>', 'nat'),
  none: svg('<circle cx="12" cy="12" r="5" fill="none" stroke="#9a8f7c" stroke-width="2"/>', 'nat'),
  // Board markers
  leader: svg('<path d="m12 2.8 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.6l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" fill="#ffc845" stroke="#4a2a00" stroke-width="1.2" stroke-linejoin="round"/>', 'lead'),
  scroll: svg('<rect x="5" y="5" width="14" height="14" rx="1.5" fill="#f1e2bf" stroke="#5a3a14" stroke-width="1.4"/><rect x="3" y="3.5" width="18" height="3.4" rx="1.7" fill="#b8452e" stroke="#5a1a0e" stroke-width="1.2"/><rect x="3" y="17.1" width="18" height="3.4" rx="1.7" fill="#b8452e" stroke="#5a1a0e" stroke-width="1.2"/><path d="M8.5 10h7M8.5 12.6h7M8.5 15.2h4.5" stroke="#5a3a14" stroke-width="1.2" stroke-linecap="round"/>', 'scr'),
  check: svg('<path d="m5 12.5 4.5 4.5L19 7.5" stroke="currentColor" stroke-width="2.6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>', 'chk'),
  bound: svg('<rect x="3" y="8" width="9" height="8" rx="4" fill="none" stroke="currentColor" stroke-width="2.2"/><rect x="12" y="8" width="9" height="8" rx="4" fill="none" stroke="currentColor" stroke-width="2.2"/>', 'st'),
  poison: svg('<path d="M12 3c3 4.3 5.5 7.3 5.5 10.3a5.5 5.5 0 0 1-11 0C6.5 10.3 9 7.3 12 3z" fill="#a35bd8"/><circle cx="10" cy="13" r="1.3" fill="#e9d4ff"/><circle cx="14" cy="15.5" r="1" fill="#e9d4ff"/>', 'st'),
  debuff: svg('<path d="M12 20 4 10h5V4h6v6h5z" fill="#ff5a4d"/>', 'st'),
  buff: svg('<path d="M12 4 20 14h-5v6H9v-6H4z" fill="#6cc24a"/>', 'st'),
  sensor: svg('<path d="M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3.2" fill="currentColor"/>', 'st'),
  // Replay controls
  first: svg('<path d="M6 5v14M19 5 9 12l10 7z" stroke="currentColor" stroke-width="2.2" fill="currentColor" stroke-linejoin="round"/>', 'ctl'),
  prev: svg('<path d="M17 5 7 12l10 7z" fill="currentColor"/>', 'ctl'),
  next: svg('<path d="m7 5 10 7-10 7z" fill="currentColor"/>', 'ctl'),
  last: svg('<path d="M18 5v14M5 5l10 7-10 7z" stroke="currentColor" stroke-width="2.2" fill="currentColor" stroke-linejoin="round"/>', 'ctl'),
};

/**
 * Terrain art: each fills its whole square (100×100, stretched to the tile) and sits under the units.
 * Open ground gets a light texture; the rest are drawn as small scenes.
 */
const T = body => `<svg class="terrain" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${body}</svg>`;
const tree = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})"><rect x="-3" y="10" width="6" height="12" fill="#5a3a1c"/><path d="M0-22 18 6H-18z" fill="#1f5a26"/><path d="M0-30 14-6H-14z" fill="#2d7a33"/><path d="M0-36 9-16H-9z" fill="#3d9440"/></g>`;
export const TERRAIN_ART = {
  '.': T('<rect width="100" height="100" fill="#6a8f45"/><path d="M14 22l3-6 3 6M68 30l3-6 3 6M38 70l3-6 3 6M80 78l3-6 3 6M22 86l2-5 2 5" stroke="#7fa654" stroke-width="2" fill="none"/><circle cx="52" cy="44" r="1.6" fill="#86ad5b"/><circle cx="30" cy="48" r="1.2" fill="#86ad5b"/>'),
  F: T(`<rect width="100" height="100" fill="#2f5a2a"/><circle cx="20" cy="88" r="16" fill="#284d24"/><circle cx="82" cy="90" r="18" fill="#284d24"/>${tree(28, 52, 1.05)}${tree(70, 40, 1.15)}${tree(56, 80, 0.85)}`),
  W: T('<rect width="100" height="100" fill="#2a6aa0"/><rect width="100" height="100" fill="url(#none)"/><path d="M0 22q12.5-9 25 0t25 0 25 0 25 0M0 50q12.5-9 25 0t25 0 25 0 25 0M0 78q12.5-9 25 0t25 0 25 0 25 0" stroke="#7cc3f2" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M0 36q12.5-6 25 0t25 0 25 0 25 0M0 64q12.5-6 25 0t25 0 25 0 25 0" stroke="#3f86bf" stroke-width="3" fill="none"/>'),
  C: T('<rect width="100" height="100" fill="#5e4a38"/><path d="M0 100 18 30 38 52 56 10 78 46 100 24V100z" fill="#7a6048"/><path d="M56 10 64 40 50 62 38 52z" fill="#927457"/><path d="M18 30 28 70 10 100H0z" fill="#6b5440"/><path d="M78 46 86 76 100 70V24z" fill="#6b5440"/><path d="M0 100 18 30 38 52 56 10 78 46 100 24" stroke="#3e2f22" stroke-width="2.5" fill="none" stroke-linejoin="round"/>'),
  G: T('<rect width="100" height="100" fill="#7d9a3c"/><path d="M6 100C8 70 4 54 0 44M14 100c0-28 6-44 12-52M24 100c-2-26-6-40-12-50M36 100c2-30 8-48 16-56M46 100c-1-24-4-40-10-50M58 100c0-26 6-42 14-52M68 100c-2-30-6-46-12-54M80 100c2-28 8-44 16-50M90 100c0-24-4-38-10-48M98 100c0-20 2-32 2-40" stroke="#a9c457" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M10 100c2-22 6-34 10-40M42 100c0-20 4-30 8-36M74 100c0-22 4-32 8-38" stroke="#5f7a2a" stroke-width="4" fill="none" stroke-linecap="round"/>'),
  R: T('<rect width="100" height="100" fill="#6a6158"/><rect x="8" y="58" width="36" height="30" fill="#8d8378" stroke="#3f3a34" stroke-width="2.5"/><rect x="50" y="64" width="40" height="24" fill="#8d8378" stroke="#3f3a34" stroke-width="2.5"/><path d="M18 58V30h22v12l-6 4v12" fill="#9a9085" stroke="#3f3a34" stroke-width="2.5"/><path d="M58 64V44h16l-4 8 8 4v8" fill="#9a9085" stroke="#3f3a34" stroke-width="2.5"/><path d="M8 73h36M50 76h40M26 58v30M70 64v24" stroke="#5c544b" stroke-width="2"/>'),
};

/** A tiny chip of icons for a shinobi: movement, range, nature. */
export function tagIcons(s) {
  return `${ICON[s.moveType]}${s.range === 1 ? ICON.melee : ICON.ranged}${ICON[s.nature] || ICON.none}`;
}
