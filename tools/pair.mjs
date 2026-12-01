import { Match, autoLineup } from '../js/engine.js';
import { DEFAULT_ROSTER } from '../js/roster.js';
import { applyStyle } from '../js/data.js';
const [A, B, N = 20] = process.argv.slice(2); let w = [0, 0, 0], g = [0, 0];
for (let k = 0; k < +N; k++) {
  const mk = s => ({ name: s, formation: '4-4-2', ...autoLineup(DEFAULT_ROSTER, '4-4-2'), tactic: applyStyle(s) });
  const sw = k % 2; const m = new Match({ home: mk(sw ? B : A), away: mk(sw ? A : B), roster: DEFAULT_ROSTER, seed: 4242 + k });
  while (m.state !== 'finished') { if (m.state === 'halftime') m.resume(); m.step(); }
  const a = m.teams[sw ? 1 : 0].score, b = m.teams[sw ? 0 : 1].score; g[0] += a; g[1] += b; w[a > b ? 0 : a === b ? 1 : 2]++;
}
console.log(A, 'vs', B, 'W-D-L', w.join('-'), 'goals', (g[0] / N).toFixed(2), ':', (g[1] / N).toFixed(2));
