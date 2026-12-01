import { Match, autoLineup } from '../js/engine.js';
import { DEFAULT_ROSTER } from '../js/roster.js';
const mk = (f) => { const { lineup, bench } = autoLineup(DEFAULT_ROSTER, f); return { name: f, formation: f, lineup, bench }; };
const m = new Match({ home: mk('4-4-2'), away: mk('4-3-3'), roster: DEFAULT_ROSTER, seed: 7 });
const cnt = {}; const orig = {};
for (const fn of ['_duel', '_doPass', '_doThrough', '_shoot', '_doCross', '_clear', '_setOwner', '_loose', '_gkDistribute', '_setRestart', '_aerial', '_receive']) {
  orig[fn] = m[fn].bind(m); m[fn] = (...a) => { cnt[fn] = (cnt[fn] || 0) + 1; if (fn === '_setRestart') cnt['R_' + a[0]] = (cnt['R_' + a[0]] || 0) + 1; return orig[fn](...a); };
}
while (m.state !== 'finished') { if (m.state === 'halftime') m.resume(); m.step(); }
console.log(cnt, m.stats(), m.teams.map(t => t.score));
console.log(m.dbg);
