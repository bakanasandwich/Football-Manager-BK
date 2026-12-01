import { Match, autoLineup } from '../js/engine.js';
import { DEFAULT_ROSTER } from '../js/roster.js';
let w = [0, 0, 0], g = [0, 0]; const N = 16;
for (let k = 0; k < N; k++) {
  const good = autoLineup(DEFAULT_ROSTER, '4-4-2');
  // 나쁜 라인업: 같은 11명을 거꾸로 배치 (GK는 유지)
  const bad = { lineup: [good.lineup[0], ...good.lineup.slice(1).reverse()], bench: good.bench };
  const A = { name: 'good', formation: '4-4-2', ...good }, B = { name: 'bad', formation: '4-4-2', ...bad };
  const sw = k % 2; const m = new Match({ home: sw ? B : A, away: sw ? A : B, roster: DEFAULT_ROSTER, seed: 600 + k });
  while (m.state !== 'finished') { if (m.state === 'halftime') m.resume(); m.step(); }
  const a = m.teams[sw ? 1 : 0].score, b = m.teams[sw ? 0 : 1].score; g[0] += a; g[1] += b; w[a > b ? 0 : a === b ? 1 : 2]++;
}
console.log('적재적소 vs 포지션 뒤죽박죽: W-D-L', w.join('-'), 'goals', g[0] / N, ':', g[1] / N);
