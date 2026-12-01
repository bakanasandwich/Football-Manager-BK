// 하이라이트 구간이 경기당 얼마나 되는지 측정
import { Match, autoLineup } from '../js/engine.js';
import { DEFAULT_ROSTER } from '../js/roster.js';
const N = +process.argv[2] || 8;
const cov = {}, cnt = {};
for (let i = 0; i < N; i++) {
  const mk = f => ({ name: f, formation: f, ...autoLineup(DEFAULT_ROSTER, f) });
  const m = new Match({ home: mk('4-4-2'), away: mk('4-3-3'), roster: DEFAULT_ROSTER, seed: 40 + i });
  while (m.state !== 'finished') { if (m.state === 'halftime') m.resume(); m.step(); }
  for (const th of [3, 4, 5, 6, 8]) {
    // 겹침 합치기
    const iv = m.hl.filter(h => h.imp >= th).map(h => [h.t0, h.t1]).sort((a, b) => a[0] - b[0]);
    let tot = 0, cur = null, c = 0;
    for (const [a, b] of iv) { if (!cur || a > cur[1]) { if (cur) tot += cur[1] - cur[0]; cur = [a, b]; c++; } else cur[1] = Math.max(cur[1], b); }
    if (cur) tot += cur[1] - cur[0];
    cov[th] = (cov[th] || 0) + tot; cnt[th] = (cnt[th] || 0) + c;
  }
}
for (const th in cov) console.log(`중요도>=${th}: 경기당 ${(cov[th] / N).toFixed(0)}초(게임) · ${(cnt[th] / N).toFixed(1)}장면`);
