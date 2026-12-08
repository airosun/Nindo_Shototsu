// CPU vs CPU simulations: checks the engine never stalls and prints win rates per shinobi.
import { createMatch, submitPlan, answerPrompt, nextRound } from '../public/engine/engine.js';
import { cpuPlan, cpuReact } from '../public/engine/ai.js';
import { ROSTER, SHINOBI, jutsuPool } from '../public/engine/data.js';

export function playMatch(a, b, seed) {
  const pick = (s, k) => { const paths = Object.keys(SHINOBI[s].paths); const path = paths[k % 2]; const pool = jutsuPool(s, path); const j = pool.slice(k % 2 ? 2 : 0).concat(pool).filter((x, i, arr) => arr.indexOf(x) === i && x !== 'cloneSwap').slice(0, 4); return { shinobi: s, path, jutsu: j, tool: ['pill', 'tag', 'smoke', 'windmill', 'medkit', 'wire'][k % 6], cpu: true, name: SHINOBI[s].name }; };
  const st = createMatch({ players: [pick(a, seed), pick(b, seed + 1)], seed });
  let guard = 0, turns = 0;
  while (st.stage !== 'matchOver' && guard++ < 3000) {
    if (st.stage === 'plan') { if (st.phase === 'setup' && !st.plans[0] && !st.plans[1]) turns++; for (const p of [0, 1]) if (!st.plans[p]) submitPlan(st, p, cpuPlan(st, p)); }
    else if (st.stage === 'prompt') { const pr = st.prompt; answerPrompt(st, pr.player, cpuReact(st, pr.player)); }
    else if (st.stage === 'roundOver') nextRound(st);
    else throw new Error('stuck in stage ' + st.stage);
    if (st.turn > 250) { const err = new Error('round too long ' + a + ' vs ' + b); err.state = st; throw err; }
  }
  if (st.stage !== 'matchOver') throw new Error('match did not finish');
  return { winner: st.winner, turns, rounds: st.round };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const n = Number(process.argv[2] || 6);
  const wins = {}, games = {}; let totalTurns = 0, totalRounds = 0, matches = 0;
  for (const a of ROSTER) for (const b of ROSTER) {
    if (a === b) continue;
    for (let i = 0; i < n; i++) {
      const r = playMatch(a, b, i * 31 + a.length * 7 + b.length);
      const w = r.winner === 0 ? a : b;
      wins[w] = (wins[w] || 0) + 1; games[a] = (games[a] || 0) + 1; games[b] = (games[b] || 0) + 1;
      totalTurns += r.turns; totalRounds += r.rounds; matches++;
    }
  }
  console.log(`matches ${matches}, avg turns/round ${(totalTurns / totalRounds).toFixed(1)}`);
  for (const s of ROSTER) console.log(s.padEnd(10), ((100 * (wins[s] || 0)) / games[s]).toFixed(1) + '%');
}
