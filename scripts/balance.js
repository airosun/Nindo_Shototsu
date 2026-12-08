// Balance report: CPU vs CPU round-robin. Prints each shinobi's overall win rate, the full matchup
// table, and whether the design doc's intended matchups (FAVORED) come out on the right side.
import { createMatch, submitPlan, answerPrompt, nextRound } from '../public/engine/engine.js';
import { cpuPlan, cpuReact } from '../public/engine/ai.js';
import { ROSTER, SHINOBI, defaultLoadout } from '../public/engine/data.js';

// [winner, loser] pairs from the design doc's matchup table
export const FAVORED = [
  ['naruto', 'sasuke'], ['naruto', 'shikamaru'], ['deidara', 'naruto'], ['gaara', 'naruto'],
  ['sasuke', 'lee'], ['sasuke', 'kakashi'], ['sakura', 'gaara'], ['sakura', 'naruto'],
  ['lee', 'shikamaru'], ['lee', 'sakura'], ['gaara', 'lee'], ['shikamaru', 'deidara'],
  ['shikamaru', 'gaara'], ['kakashi', 'gaara'], ['kakashi', 'sakura'], ['deidara', 'sakura'],
  ['sasuke', 'deidara'], ['lee', 'kakashi'],
];

function loadout(sid, k) {
  return { ...defaultLoadout(sid, k), cpu: true, name: sid === 'lee' ? 'Lee' : SHINOBI[sid].name.split(' ')[0] };
}

export function match(a, b, k) {
  const st = createMatch({ seed: 1000 + k * 97 + a.length * 13 + b.length * 7, players: [loadout(a, k), loadout(b, Math.floor(k / 2))] });
  let guard = 0, turns = 0;
  while (st.stage !== 'matchOver' && guard++ < 6000) {
    if (st.stage === 'plan') { if (st.phase === 'setup' && !st.plans[0] && !st.plans[1]) turns++; for (const p of [0, 1]) if (!st.plans[p]) submitPlan(st, p, cpuPlan(st, p)); }
    else if (st.stage === 'prompt') answerPrompt(st, st.prompt.player, cpuReact(st, st.prompt.player));
    else if (st.stage === 'roundOver') nextRound(st);
  }
  return { winner: st.winner, turns, rounds: st.round };
}

export function report(n = 10) {
  const W = {}, G = {};
  let turns = 0, rounds = 0;
  for (const a of ROSTER) { W[a] = {}; for (const b of ROSTER) W[a][b] = 0; }
  for (const a of ROSTER) for (const b of ROSTER) {
    if (a === b) continue;
    for (let k = 0; k < n; k++) {
      const r = match(a, b, k);
      const w = r.winner === 0 ? a : b, l = w === a ? b : a;
      W[w][l]++; turns += r.turns; rounds += r.rounds;
    }
  }
  const pct = (a, b) => (100 * W[a][b]) / (W[a][b] + W[b][a] || 1);
  const overall = {};
  for (const a of ROSTER) { let w = 0, g = 0; for (const b of ROSTER) if (a !== b) { w += W[a][b]; g += W[a][b] + W[b][a]; } overall[a] = (100 * w) / g; }
  return { W, pct, overall, avgTurns: turns / rounds };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const n = Number(process.argv[2] || 10);
  const { pct, overall, avgTurns } = report(n);
  console.log(`avg turns per round: ${avgTurns.toFixed(1)}\n`);
  console.log('overall win %');
  for (const a of [...ROSTER].sort((x, y) => overall[y] - overall[x])) console.log('  ' + a.padEnd(10) + overall[a].toFixed(1));
  console.log('\nmatchups (row beats column %)');
  console.log(''.padEnd(10) + ROSTER.map(b => b.slice(0, 5).padStart(6)).join(''));
  for (const a of ROSTER) console.log(a.padEnd(10) + ROSTER.map(b => (a === b ? '   -  ' : pct(a, b).toFixed(0).padStart(6))).join(''));
  console.log('\ndoc matchups (want 55-72%)');
  let ok = 0;
  for (const [a, b] of FAVORED) { const v = pct(a, b); const good = v >= 55 && v <= 72; if (good) ok++; console.log(`  ${good ? 'ok ' : 'XX '} ${a} > ${b}: ${v.toFixed(0)}%`); }
  console.log(`  ${ok}/${FAVORED.length} on target`);
}
