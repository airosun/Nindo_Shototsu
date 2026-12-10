# Nindō Shōtotsu (忍道衝突)

Online 1v1 Naruto grid tactics in the style of Fire Emblem Heroes' Summoner Duels. Each player brings a
4-shinobi cell with a Cell Leader. Win by collecting all 3 of the enemy's hidden Intel scrolls (each side
also hides 1 decoy) or by wiping out their cell. The match lasts 7 turns.

Design doc: https://claude.ai/artifact/8oesNzkxZF8tXrWGMbomsC

The previous game (3×3 grid battler with Charged jutsu) is kept on the `legacy-grid-battler` branch.

## Run

```
npm install
npm start        # http://localhost:3000
npm test
```

## Layout

| Path | Job |
| --- | --- |
| `server/index.js` | Static files, Socket.IO, broadcasts a filtered view to each seat |
| `server/rooms.js` | Room codes, seats, reconnect tokens, CPU seat |
| `engine/grid.js` | Map loading, zones, terrain costs, reachable tiles, attack ranges |
| `engine/match.js` | Turn and phase rules, End Action, turn limit and tiebreakers, per-seat view |
| `engine/combat.js` | Damage formula, nature cycle, strike order, forecasts |
| `engine/cpu.js` | CPU opponent (sends the same intents a player would) |
| `data/shinobi.json` | Roster data (placeholder cells for now) |
| `data/maps.json` | Maps: the top half is written, the bottom half is the top rotated 180° |
| `public/` | Browser client, fonts, sprites |

## Build phases

1. Archive and scaffold ✅
2. Grid and movement + CPU v1 ✅
3. Combat + CPU v2 ✅
4. Intel (with decoys) + CPU v3 ✅
5. Cell Leader and kits
6. Polish and playtest
