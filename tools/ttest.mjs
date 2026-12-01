import { createTournament, currentMatches, recordResult, advanceRound, standings, qualifiers } from '../js/tournament.js';
const ids = Array.from({ length: 18 }, (_, i) => 's' + (i + 1));
const T = createTournament(ids, { groups: 6, advance: 8, thirdPlace: true });
console.log(T.groups.map(g => g.name + ':' + g.members.join(',')).join(' | '), 'rounds', T.rounds.length, T.rounds.map(r => r.length));
let guard = 0;
while (T.phase !== 'done' && guard++ < 20) {
  const ms = currentMatches(T);
  console.log(T.phase, T.round, ms.map(m => `${m.label}:${m.home}v${m.away}`).join('  '));
  for (const m of ms) { const hs = (Math.random() * 4) | 0, as = (Math.random() * 4) | 0; const w = hs > as ? m.home : hs < as ? m.away : (Math.random() < .5 ? m.home : m.away); recordResult(T, m.id, { hs, as, winner: w }); }
  if (T.phase === 'group' && T.round === T.rounds.length - 1) console.log('Q', qualifiers(T).map(q => q.id + q.group + q.rank).join(' '));
  advanceRound(T);
}
console.log('champ', T.champion);
