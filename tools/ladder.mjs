import { Match } from '../js/engine.js';
import { DEFAULT_ROSTER } from '../js/roster.js';
import { makeAISetup, aiManage, AI_BONUS } from '../js/ai.js';
import { defaultSetup } from '../js/common.js';
const lvl = +process.argv[2], N = +process.argv[3] || 12; let w = [0, 0, 0];
for (let k = 0; k < N; k++) {
  const me = defaultSetup(DEFAULT_ROSTER, '4-3-3'); const ai = makeAISetup(DEFAULT_ROSTER, lvl, me);
  const mk = (n, s) => ({ name: n, formation: s.formation, tactic: s.tactic, lineup: s.lineup, bench: s.bench });
  const m = new Match({ home: mk('me', me), away: mk('ai', ai), roster: DEFAULT_ROSTER, seed: 70 + k });
  m.teams[1].bonus = AI_BONUS[lvl]; m._retac();
  let i = 0;
  while (m.state !== 'finished') { if (m.state === 'halftime') { aiManage(m, 1, lvl); m.resume(); } m.step(); if (++i % 240 === 0) aiManage(m, 1, lvl); }
  const a = m.teams[0].score, b = m.teams[1].score; w[a > b ? 0 : a === b ? 1 : 2]++;
}
console.log('Lv' + lvl, '사용자(기본 전술) W-D-L', w.join('-'));
