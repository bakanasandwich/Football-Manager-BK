import { Match, autoLineup } from '../js/engine.js';
import { DEFAULT_ROSTER } from '../js/roster.js';
const all = [];
for (let i = 0; i < 10; i++) {
  const mk = f => ({ name: f, formation: f, ...autoLineup(DEFAULT_ROSTER, f) });
  const m = new Match({ home: mk('4-4-2'), away: mk('4-3-3'), roster: DEFAULT_ROSTER, seed: 77 + i });
  while (m.state !== 'finished') { if (m.state === 'halftime') m.resume(); m.step(); }
  all.push(...m.ratings().map(r => r.rt));
}
all.sort((a, b) => a - b);
const q = k => all[Math.floor(k * (all.length - 1))];
console.log('min', q(0), 'p10', q(.1), 'med', q(.5), 'p90', q(.9), 'max', q(1));
