import { Match, autoLineup } from '../js/engine.js';
import { DEFAULT_ROSTER } from '../js/roster.js';
const N = +process.argv[2] || 40;
const fa = process.argv[3] || '4-4-2', fb = process.argv[4] || fa;
const ta = JSON.parse(process.argv[5] || '{}'), tb = JSON.parse(process.argv[6] || '{}');
let w = [0, 0, 0], g = [0, 0], sh = [0, 0];
for (let i = 0; i < N; i++) {
  const A = { name: 'A', formation: fa, ...autoLineup(DEFAULT_ROSTER, fa), tactic: ta };
  const B = { name: 'B', formation: fb, ...autoLineup(DEFAULT_ROSTER, fb), tactic: tb };
  const swap = i % 2;
  const m = new Match({ home: swap ? B : A, away: swap ? A : B, roster: DEFAULT_ROSTER, seed: 9000 + i });
  while (m.state !== 'finished') { if (m.state === 'halftime') m.resume(); m.step(); }
  const sa = m.teams[swap ? 1 : 0].score, sb = m.teams[swap ? 0 : 1].score;
  g[0] += sa; g[1] += sb; w[sa > sb ? 0 : sa === sb ? 1 : 2]++;
  const st = m.stats(); sh[0] += st[swap ? 1 : 0].shots; sh[1] += st[swap ? 0 : 1].shots;
}
console.log(`${fa} ${JSON.stringify(ta)} vs ${fb} ${JSON.stringify(tb)} : W-D-L ${w.join('-')}  goals ${(g[0] / N).toFixed(2)}:${(g[1] / N).toFixed(2)} shots ${(sh[0] / N).toFixed(1)}:${(sh[1] / N).toFixed(1)}`);
