// Board helpers: maps, zones, movement costs, reachable tiles and attack ranges.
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

export const MOVE_TYPES = {
  standard: { name: 'Standard', move: 2 },
  swift: { name: 'Swift', move: 3 },
  aerial: { name: 'Aerial', move: 2 },
  heavy: { name: 'Heavy', move: 1 },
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

/** Movement cost of entering a tile, or Infinity if this movement type can't enter it. */
export function moveCost(terrain, moveType) {
  if (moveType === 'aerial') return terrain === 'R' ? Infinity : 1;
  switch (terrain) {
    case 'W': case 'C': case 'R': return Infinity;
    case 'F': return moveType === 'heavy' ? 1 : 2;
    case 'G': return moveType === 'swift' ? Infinity : 1;
    default: return 1;
  }
}

export const key = (r, c) => `${r},${c}`;
const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

/**
 * Tiles a unit can end its move on, as a Map of "r,c" → movement spent.
 * It can pass through allies but not enemies, and can't stop on an occupied tile (except its own).
 */
export function reachable(map, units, unit) {
  const move = (unit.move ?? MOVE_TYPES[unit.moveType].move) + (unit.moveBonus || 0);
  const at = new Map(units.filter(u => u.hp > 0).map(u => [key(u.r, u.c), u]));
  const best = new Map([[key(unit.r, unit.c), 0]]);
  const queue = [[unit.r, unit.c, 0]];
  while (queue.length) {
    queue.sort((a, b) => a[2] - b[2]);
    const [r, c, spent] = queue.shift();
    if (spent > best.get(key(r, c))) continue;
    for (const [dr, dc] of STEPS) {
      const nr = r + dr, nc = c + dc;
      if (!inBounds(map, nr, nc)) continue;
      const other = at.get(key(nr, nc));
      if (other && other.seat !== unit.seat) continue;
      const total = spent + moveCost(map.tiles[nr][nc], unit.moveType);
      if (total > move || total >= (best.get(key(nr, nc)) ?? Infinity)) continue;
      best.set(key(nr, nc), total);
      queue.push([nr, nc, total]);
    }
  }
  for (const k of [...best.keys()]) {
    const other = at.get(k);
    if (other && other.uid !== unit.uid) best.delete(k);
  }
  return best;
}

/** Tiles exactly `range` steps from any of the given tiles (FEH-style: range 1 = adjacent, 2 = two away). */
export function attackTiles(map, fromKeys, range) {
  const out = new Set();
  for (const k of fromKeys) {
    const [r, c] = k.split(',').map(Number);
    for (let dr = -range; dr <= range; dr++) {
      const dc = range - Math.abs(dr);
      for (const cc of dc === 0 ? [c] : [c - dc, c + dc]) {
        if (inBounds(map, r + dr, cc)) out.add(key(r + dr, cc));
      }
    }
  }
  return out;
}
