// Nindō Shōtotsu icon set: original SVG icons used everywhere in place of emoji.
const svg = (body, cls = '') => `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`;
const S = 'stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"';

export const ICON = {
  // Natures (own colours)
  fire: svg('<path d="M12 2.5c1 3.6 5.5 5.6 5.5 11a5.5 5.5 0 0 1-11 0c0-2.6 1.3-4.2 2.6-5.4.1 1.6.7 2.8 1.8 3.4C10.6 8.6 11 5.2 12 2.5z" fill="#ff6a3d"/><path d="M12 12.5c.8 1.6 2.6 2.4 2.6 4.4a2.6 2.6 0 0 1-5.2 0c0-1.6 1.6-2.6 2.6-4.4z" fill="#ffd35c"/>', 'nat'),
  wind: svg('<path d="M3 8.5h11a3 3 0 1 0-3-3M3 12.5h16a3 3 0 1 1-3 3M3 16.5h8" stroke="#8fe3c8" stroke-width="2.2" fill="none" stroke-linecap="round"/>', 'nat'),
  lightning: svg('<path d="M13.5 2 5 13.5h5.5L9 22l9-12h-5.7z" fill="#ffd84a"/>', 'nat'),
  earth: svg('<path d="m2.5 19 5.5-9 3.5 5 3-4.5 7 8.5z" fill="#c79a5a"/><path d="m8 10 1.6 2.4L11 11z" fill="#e8c48a"/>', 'nat'),
  water: svg('<path d="M12 2.5c3.5 5 6.5 8.5 6.5 12a6.5 6.5 0 0 1-13 0c0-3.5 3-7 6.5-12z" fill="#4fb3ff"/><path d="M9 15a3 3 0 0 0 3 3" stroke="#d8f0ff" stroke-width="1.6" fill="none" stroke-linecap="round"/>', 'nat'),
  none: svg('<circle cx="12" cy="12" r="5" fill="none" stroke="#9a8f7c" stroke-width="2"/>', 'nat'),
  // Actions
  basic: svg('<path d="M6 11V8.2a1.6 1.6 0 0 1 3.2 0V7a1.6 1.6 0 0 1 3.2 0v.4a1.6 1.6 0 0 1 3.2 0v1a1.6 1.6 0 0 1 3.2 0V14a6 6 0 0 1-6 6h-1.4C8 20 6 17.6 6 14.6l-1.6-1.2a1.7 1.7 0 0 1 0-2.6z" fill="currentColor"/>'),
  tool: svg('<path d="M20.5 3.5 17 13l-3-3-3-3z" fill="currentColor"/><path d="M13 11 7.5 16.5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><circle cx="5.4" cy="18.6" r="2.3" stroke="currentColor" stroke-width="1.8" fill="none"/>'),
  j1: svg(`<circle cx="12" cy="12" r="8" ${S}/><path d="M12 4a4 4 0 0 1 0 8 4 4 0 0 0 0 8" ${S}/>`),
  j2: svg('<path d="m12 2 2.4 6.2L21 6l-3.4 5.6L22 16l-6.5.3L14 22l-3.6-4.8L4 20l1.6-6L2 9.5l6.4-.7z" fill="currentColor"/>'),
  copy: svg('<circle cx="12" cy="12" r="9" fill="#c22a22"/><circle cx="12" cy="12" r="5.4" fill="none" stroke="#1a0505" stroke-width="1.2"/><circle cx="12" cy="12" r="2" fill="#1a0505"/><circle cx="12" cy="6.6" r="1.7" fill="#1a0505"/><circle cx="16.7" cy="14.7" r="1.7" fill="#1a0505"/><circle cx="7.3" cy="14.7" r="1.7" fill="#1a0505"/>'),
  secret: svg('<rect x="5" y="5" width="14" height="14" fill="#f1e2bf"/><rect x="3" y="3" width="18" height="3.6" rx="1.8" fill="#c8452e"/><rect x="3" y="17.4" width="18" height="3.6" rx="1.8" fill="#c8452e"/><path d="M12 8.2v7.6M9 10h6M9.4 13.8l5.2-1.6" stroke="#3a2410" stroke-width="1.6" stroke-linecap="round"/>'),
  mold: svg(`<path d="M12 21c-4 0-6.5-2.6-6.5-6 0-4.5 4-5.5 4-11 3.5 1.8 4 4.5 3.6 6.5 1.2-.4 1.9-1.3 2.1-2.5 2.2 2 3.3 4.3 3.3 7 0 3.4-2.5 6-6.5 6z" ${S}/>`),
  clear: svg(`<path d="M14 3 9.5 12M6 12h8l2 9H4zM8 21l.5-4M12 21l-.5-4" ${S}/>`),
  support: svg('<path d="M4 20 15 9l3-6 3 3-6 3zM20 20 14 14M4 4l6 6M3 8l5-5" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>'),
  combo: svg(`<circle cx="8.5" cy="12" r="5.5" ${S}/><circle cx="15.5" cy="12" r="5.5" ${S}/>`),
  swap: svg(`<path d="M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4" ${S}/>`),
  weights: svg('<path d="M12 21 5 13h4V3h6v10h4z" fill="currentColor"/>'),
  // Battlefield
  log: svg('<rect x="3" y="8" width="15" height="9" rx="2" fill="#a9713c"/><ellipse cx="18" cy="12.5" rx="3" ry="4.5" fill="#e0b27a"/><ellipse cx="18" cy="12.5" rx="1.3" ry="2.1" fill="none" stroke="#8a5a2c" stroke-width="1"/><path d="M6 11h7M5 14h6" stroke="#7c4f25" stroke-width="1.3" stroke-linecap="round"/>'),
  trap: svg('<path d="M7 3h10v18H7z" fill="#f1e2bf" stroke="#5a3a14" stroke-width="1.2"/><path d="M9.5 7h5M12 5v9M9.5 11h5M10 17h4" stroke="#b22a1c" stroke-width="1.6" stroke-linecap="round"/>'),
  burning: svg('<path d="M12 2.500c1 3.6 5.5 5.6 5.5 11a5.5 5.5 0 0 1-11 0c0-2.6 1.3-4.2 2.6-5.4.1 1.6.7 2.8 1.8 3.400C10.6 8.6 11 5.2 12 2.500z" fill="#ff6a3d"/><path d="M12 12.500c.8 1.6 2.6 2.4 2.6 4.400a2.6 2.6 0 0 1-5.2 0c0-1.6 1.6-2.6 2.6-4.400z" fill="#ffd35c"/>'),
  wet: svg('<path d="M12 2.500c3.5 5 6.5 8.5 6.5 12a6.5 6.5 0 0 1-13 0c0-3.5 3-7 6.5-12z" fill="#4fb3ff"/>'),
  sand: svg('<path d="M2 19c3-6 6-6 9-2 2-5 6-6 11 2z" fill="#d9b26a"/><circle cx="7" cy="9" r="1.2" fill="#d9b26a"/><circle cx="13" cy="7" r="1.2" fill="#d9b26a"/><circle cx="17" cy="10" r="1.2" fill="#d9b26a"/>'),
  wall: svg('<path d="M3 5h18v14H3z" fill="#9a7a58"/><path d="M3 9.700h18M3 14.300h18M9 5v4.700M15 5v4.700M6 9.700v4.600M12 9.700v4.600M18 9.700v4.600M9 14.300V19M15 14.300V19" stroke="#4e3a26" stroke-width="1.3"/>'),
  // Status
  slowed: svg(`<path d="M12 4v13M6 12l6 6 6-6" ${S}/>`),
  rooted: svg(`<path d="M12 3v9M12 12c-1 4-4 5-7 8M12 12c1 4 4 5 7 8M12 12v9" ${S}/>`),
  held: svg(`<rect x="3" y="8" width="9" height="8" rx="4" ${S}/><rect x="12" y="8" width="9" height="8" rx="4" ${S}/>`),
  trapped: svg('<path d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12z" fill="#f4e6e6"/><circle cx="12" cy="12" r="5" fill="#c22a22"/><circle cx="12" cy="12" r="1.7" fill="#1a0505"/>'),
  dazed: svg(`<path d="M12 12a2 2 0 1 1 2 2 4.5 4.5 0 1 1 4-5M12 12a5.5 5.5 0 0 0 9 4" ${S}/>`),
  mist: svg(`<path d="M4 8c3-3 5 3 8 0s5 3 8 0M4 13c3-3 5 3 8 0s5 3 8 0M4 18c3-3 5 3 8 0s5 3 8 0" ${S}/>`),
  counter: svg('<path d="M4 4l6 7M20 4l-6 7" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"/><path d="M10 11c1 2 3 2 4 0" stroke="currentColor" stroke-width="1.6" fill="none"/>'),
  spent: svg(`<rect x="3" y="7" width="16" height="10" rx="2" ${S}/><path d="M21 10.500v3M6.5 10v4" ${S}/>`),
  hundred: svg('<path d="m12 2 5 10-5 10-5-10z" fill="#c58cff"/>'),
  info: svg(`<circle cx="12" cy="12" r="9" ${S}/><path d="M12 11v5.500M12 7.500v.1" ${S}/>`),
};
