import { Match, autoLineup } from '../js/engine.js';
import { DEFAULT_ROSTER } from '../js/roster.js';
import { applyStyle } from '../js/data.js';
const st = process.argv[2] || 'bus';
const agg = {}; let ga = 0; const kinds = {};
for (let i = 0; i < 8; i++) {
  const mk = (s) => ({ name: s, formation: '4-4-2', ...autoLineup(DEFAULT_ROSTER, '4-4-2'), tactic: applyStyle(s) });
  const m = new Match({ home: mk('balance'), away: mk(st), roster: DEFAULT_ROSTER, seed: 5 + i });
  while (m.state !== 'finished') { if (m.state === 'halftime') m.resume(); m.step(); }
  ga += m.teams[0].score;
  for (const [k, v] of Object.entries(m.dbg)) if (k.startsWith('shot_d') || k.startsWith('A_')) agg[k] = (agg[k] || 0) + v;
  for (const e of m.events) if (e.type === 'goal' && e.side === 0) { const k = e.text.match(/의 (\S+)!/); kinds[k ? k[1] : '?'] = (kinds[k ? k[1] : '?'] || 0) + 1; }
}
console.log('conceded/match', ga / 8, kinds, Object.fromEntries(Object.entries(agg).map(([k, v]) => [k, (v / 8).toFixed(1)])));
