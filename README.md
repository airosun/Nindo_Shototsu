# Nindō Shōtotsu (忍道衝突)

*Ninja Way Clash*: a 1v1 Naruto battler on two facing 3×3 grids. Every shinobi plays their own signature mechanic.

## Play

```
npm start          # http://localhost:3000
npm run balance    # CPU round-robin: win rates + design-doc matchup check
npm test           # rules-engine tests (includes a CPU match for every pairing)
npm run sim -- 4   # CPU-vs-CPU win rates and average round length
```

There are no dependencies, and it runs on Node 18+. `render.yaml` deploys it to Render as a web service.

## What's in this build

- **8 Shippuden shinobi**, each with a signature mechanic, 2 Paths and an Awakening:
  - Naruto (Shadow Clones)
  - Sasuke (Sharingan)
  - Sakura (Yin Seal and cracked tiles)
  - Rock Lee (Eight Gates)
  - Gaara (Sand Meter)
  - Shikamaru (Shadow Plans)
  - Kakashi (Copy Wheel)
  - Deidara (Clay)
- **Loadouts:** choose a shinobi, a Path, 4 jutsu and a ninja tool. Loadouts are saved per shinobi in the browser.
- **Two-phase turns, no timers:**
  - **Phase 1:** both players secretly pick a Move plus an optional setup (traps, terrain, clones, healing, prep). Moves play out fastest first, then traps, landing Charged jutsu, and setups.
  - **Phase 2:** with positions known, both players secretly pick an attack, a Charged jutsu, Guard and so on. Actions play out one at a time in Speed order but count as simultaneous.
- **Body Flicker:** a universal Phase 2 action (1 chakra) that flashes you to an adjacent tile before any attack lands.
- **Clear the Ground:** a universal action (1 chakra, every 3 turns) that destroys enemy traps and wipes terrain on your tile and the 4 around it.
- **Triangle clashes:** Taijutsu beats Genjutsu, Genjutsu beats Ninjutsu, Ninjutsu beats Taijutsu. When two Ninjutsu clash, the nature wheel decides.
- **Substitution:** 3 stocks per round. You can use one as a reaction to any instance of damage (no timer), and you choose where to land.
- **Charged jutsu:** these light up their zone and land the next turn.
- **Terrain:** water, scorched, sand and cracked tiles.
- **Hidden information:** Shikamaru's shadows, Explosive Tags, Deidara's spiders, Naruto's clones (to the opponent they look exactly like him), and Hidden Mist / Smoke Bomb.
- **Modes:** vs CPU, or local 2-player pass-the-device. Matches are best of 3, and the loser of a round may swap one jutsu or their tool.
- **Also included:** a Shinobi Dex and a How to Play screen.

## Code map

| Path | What |
| --- | --- |
| `public/engine/data.js` | Kits, jutsu, tools, constants. All the balance numbers live here. |
| `public/engine/engine.js` | Pure, serializable rules engine (turn → moves → traps → Charged → act → end; prompts for Substitution and Sasuke's Read). |
| `public/engine/ai.js` | Heuristic CPU. |
| `public/app.js`, `public/style.css` | UI. |
| `server.js` | Static server (online rooms go here later). |

The engine state is plain JSON and every random roll comes from a seeded RNG stored in the state. This is so online play can run the same engine on the server.

## Rules added during the build

- **Final Clash:** from turn 15 of a round, all damage is +50%, so rounds can't stall. See `CONST.pressureTurn`.
- **Mystical Palm:** can be used 2 times per round (3 on Medic Path).
- **Gaara's Ultimate Defense:** costs 3 sand (2 on Shield Path), and he gains 1 sand per turn.
- **Drunken Fist Lee:** the Lotuses need no gates.

Art is reused from Shinobi Showdown for now.
