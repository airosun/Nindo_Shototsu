// CPU-vs-CPU batch simulator for tuning. Usage:
//   node scripts/sim.js [games=300] [--turns=7] [--map=konoha-forest|river-valley|chunin-arena]
import { createMatch, applyIntent, ROSTER_LIST, LEADER_SKILLS } from '../engine/match.js';
import { createCpu, pickTeam } from '../engine/cpu.js';
import { MAP_IDS } from '../engine/grid.js';

const args = Object.fromEntries(process.argv.slice(2).map(a => (a.startsWith('--') ? a.slice(2).split('=') : ['games', a])));
const N = Number(args.games || 300);
const maxTurns = Number(args.turns || 10);
const maps = args.map ? [args.map] : MAP_IDS;

const ends = { intel: 0, wipe: 0, time: 0 };
const perMap = {};
const pick = {}, win = {}, lsPick = {}, lsWin = {};
let ko = 0, intel = 0, decoys = 0, turns = 0, draws = 0;
for (let g = 0; g < N; g++) {
  const mapId = maps[g % maps.length];
  const teams = [pickTeam(), pickTeam()];
  const m = createMatch({ mapId, maxTurns, cells: teams.map(t => t.cell), leaderSkills: teams.map(t => t.leaderSkill) });
  const cpus = [createCpu(0), createCpu(1)];
  for (let k = 0; k < 2; k++) for (const s of [0, 1]) { const pre = cpus[s].decideMatch(m); if (pre) applyIntent(m, s, pre); }
  let steps = 0;
  while (m.phase !== 'over' && steps++ < 2000) applyIntent(m, m.activeSeat, cpus[m.activeSeat].decideMatch(m));
  ends[m.endReason]++;
  (perMap[mapId] ||= { intel: 0, wipe: 0, time: 0 })[m.endReason]++;
  ko += m.units.filter(u => u.hp <= 0).length;
  intel += m.score[0].intel + m.score[1].intel;
  decoys += m.intel.flat().filter(x => x.decoy && x.collected).length;
  turns += m.turn;
  if (m.winner === null) draws++;
  teams.forEach((t, s) => {
    t.cell.forEach(id => { pick[id] = (pick[id] || 0) + 1; if (m.winner === s) win[id] = (win[id] || 0) + 1; });
    lsPick[t.leaderSkill] = (lsPick[t.leaderSkill] || 0) + 1;
    if (m.winner === s) lsWin[t.leaderSkill] = (lsWin[t.leaderSkill] || 0) + 1;
  });
}
const pct = (a, b) => `${Math.round((100 * a) / b)}%`;
console.log(`${N} games, ${maxTurns}-turn limit, maps: ${maps.join(', ')}`);
console.log(`Endings: Full Intel ${pct(ends.intel, N)}, Wipe-out ${pct(ends.wipe, N)}, Time-out ${pct(ends.time, N)}, draws ${pct(draws, N)}`);
for (const [id, e] of Object.entries(perMap)) {
  const n = e.intel + e.wipe + e.time;
  console.log(`  ${id}: Intel ${pct(e.intel, n)}, Wipe ${pct(e.wipe, n)}, Time ${pct(e.time, n)}`);
}
console.log(`Per game: ${(ko / N).toFixed(2)} KOs, ${(intel / N).toFixed(2)} real scrolls, ${(decoys / N).toFixed(2)} decoys collected, ${(turns / N).toFixed(1)} turns played`);
console.log('\nShinobi win rate (when picked):');
console.log(ROSTER_LIST.map(s => `  ${s.name.padEnd(10)} ${pct(win[s.id] || 0, pick[s.id] || 1)}`).join('\n'));
console.log('\nLeader Skill win rate:');
console.log(LEADER_SKILLS.map(l => `  ${l.name.padEnd(24)} ${pct(lsWin[l.id] || 0, lsPick[l.id] || 1)}`).join('\n'));
