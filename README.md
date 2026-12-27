# Nindō Shōtotsu (忍道衝突)

Online 1v1 Naruto lane battler. Each side has 7 lanes, 3 shinobi on the field and 1 in reserve. Plan a move and an action for each, lock in, and they go off from fastest to slowest. Wipe out the enemy cell to win.

Design doc: https://claude.ai/artifact/7BntRG1MfqtQcEWBUKu7v1

Earlier versions are kept on branches: `legacy-feh-tactics` (Fire Emblem Heroes style, hidden Intel) and `legacy-grid-battler` (3x3 grid).

## Run

```
npm install
npm start                       # http://localhost:3000
npm test
npm run sim -- 500 --tries=200  # CPU against CPU: win rates, game length, action use
```

## Layout

| Path | Job |
| --- | --- |
| `public/engine/data.js` | Every number and kit: shinobi, combo jutsu, rules. Start here to rebalance |
| `public/engine/match.js` | The rules. Used by the server, the CPU and the browser's previews |
| `public/engine/cpu.js` | CPU opponent. It never sees hidden traps |
| `public/app.js`, `icons.js`, `style.css` | Screens, planning, playback |
| `public/sprites/` | `<art>.webp` (full body) and `<art>-face.webp` |
| `server/` | Static files, rooms, and a filtered view for each seat |

## Adding a version of a shinobi

Each entry in `SHINOBI` is one version of a character. For Part 1 Naruto, add an entry with `char: 'naruto'`, `era: 'part1'`, its own `id`, stats, kit and `art`, then add the two sprite files. A cell can hold only one version of the same `char`, and named combo jutsu work for every version. Era labels appear on cards once more than one era is in the roster.

Stat budget: HP / 10 + higher attack stat + Defense + Resistance = 400 below 100 Speed, or 370 at 100 and above. The tests check this for every entry.
