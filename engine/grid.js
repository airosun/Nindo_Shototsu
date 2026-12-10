// Board helpers: loading maps and working out zones. Pathfinding and attack ranges arrive in phase 2.
import { readFileSync } from 'node:fs';

const MAP_FILE = new URL('../data/maps.json', import.meta.url);
const { maps } = JSON.parse(readFileSync(MAP_FILE, 'utf8'));

export const TERRAIN = {
  '.': { id: 'open', name: 'Open ground' },
  F: { id: 'forest', name: 'Forest' },
  W: { id: 'water', name: 'Water' },
  C: { id: 'cliff', name: 'Cliff' },
  G: { id: 'grass', name: 'Tall grass' },
  R: { id: 'ruins', name: 'Ruins' },
};

export const MAP_IDS = maps.map(m => m.id);

/** Builds the full board (rows × cols of terrain letters) from a map's written top half. */
export function loadMap(id = MAP_IDS[0]) {
  const def = maps.find(m => m.id === id);
  if (!def) throw new Error(`Unknown map: ${id}`);
  const top = def.half.map(row => row.split(''));
  if (top.length * 2 !== def.rows || top.some(r => r.length !== def.cols)) throw new Error(`Map ${id} has the wrong size`);
  for (const row of top) for (const t of row) if (!TERRAIN[t]) throw new Error(`Map ${id} has unknown terrain "${t}"`);
  const bottom = top.map(r => [...r].reverse()).reverse();
  return { id: def.id, name: def.name, cols: def.cols, rows: def.rows, tiles: [...top, ...bottom] };
}

/** Seat 0 plays from the bottom (rows 5–9), seat 1 from the top (rows 0–4). */
export function rowFromBack(row, seat, rows = 10) {
  return seat === 0 ? rows - 1 - row : row; // 0 = that seat's back edge
}

/** Which zone a tile is for a given seat: 'deploy', 'intel', or null if it's the other half. */
export function zoneFor(row, seat, rows = 10) {
  const back = rowFromBack(row, seat, rows);
  if (back <= 1) return 'deploy';
  if (back <= 4) return 'intel';
  return null;
}

export function isFrontLine(row, seat, rows = 10) {
  return rowFromBack(row, seat, rows) === rows / 2 - 1;
}

export function inBounds(map, r, c) {
  return r >= 0 && c >= 0 && r < map.rows && c < map.cols;
}
