// CPU against CPU. Usage: node scripts/sim.js [games=200] [--tries=60]
import { SHINOBI, KINDS, createMatch, lockIn, answerSub, get } from '../public/engine/match.js';
import { cpuPool, cpuTeam, decideTurn, decideSub, simCopy } from '../public/engine/cpu.js';
const args = process.argv.slice(2), N = Number(args.find(a => /^\d+$/.test(a)) || 200), tries = Number(args.find(a => a.startsWith('--tries='))?.slice(8) || 60);
const stat = Object.fromEntries(SHINOBI.map(s => [s.id, { p: 0, w: 0, k: {}, n: 0 }]));
let turns = 0, time = 0, firstWins = 0, idle = 0, acts = 0, miss = 0, atk = 0, subs = 0, long = 0, shrunk = 0;
for (let g = 0; g < N; g++) {
  const teams = [0, 1].map(() => cpuTeam(cpuPool())), m = createMatch({ teams, first: g % 2 });
  let seen = 0;
  const read = () => { for (const e of m.events) if (e.n > seen) { seen = e.n; if (e.t === 'act') { const u = get(m, e.uid); if (!u.clone) { stat[u.id].k[e.kind] = (stat[u.id].k[e.kind] || 0) + 1; stat[u.id].n++; } acts++; if (e.lanes.length) atk++; } if (e.t === 'miss') miss++; if (e.t === 'sub') subs++; } };
  while (m.phase !== 'over') { const o = decideTurn(m, m.active, { tries, tweaks: Math.round(tries / 2) }); lockIn(m, m.active, o); read(); while (m.prompt) { answerSub(m, m.prompt.seat, decideSub(simCopy(m, m.prompt.seat))); read(); } }
  turns += m.turn; long = Math.max(long, m.turn); if (m.reason === 'time') time++; if (m.winner === m.first) firstWins++; if (m.hi - m.lo < 6) shrunk++;
  teams.forEach((t, s) => t.ids.forEach(id => { stat[id].p++; if (m.winner === s) stat[id].w++; }));
}
const pct = (a, b) => `${Math.round(100 * a / Math.max(1, b))}%`;
console.log(`${N} games: ${(turns / N).toFixed(1)} turns on average (longest ${long}), first side wins ${pct(firstWins, N)}, decided on time ${pct(time, N)}, lanes closed in ${pct(shrunk, N)}`);
console.log(`Attacks that found nobody ${pct(miss, atk)}, substitutions per game ${(subs / N).toFixed(1)}`);
for (const s of SHINOBI) { const x = stat[s.id]; console.log(`${s.name.padEnd(10)} wins ${pct(x.w, x.p).padStart(4)}  ${KINDS.filter(k => x.k[k]).map(k => `${k} ${pct(x.k[k], x.n)}`).join('  ')}`); }
