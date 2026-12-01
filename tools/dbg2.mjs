import { Match, autoLineup } from '../js/engine.js';
import { DEFAULT_ROSTER } from '../js/roster.js';
const mk = (f) => { const { lineup, bench } = autoLineup(DEFAULT_ROSTER, f); return { name: f, formation: f, lineup, bench }; };
const m = new Match({ home: mk('4-4-2'), away: mk('4-3-3'), roster: DEFAULT_ROSTER, seed: 7 });
const buck = {}; const o = m._duel.bind(m);
m._duel = (d, a, t) => { const b = Math.floor(m.pu(a) / 15) * 15; buck[b] = (buck[b] || 0) + 1; return o(d, a, t); };
const of = m._foul.bind(m); const fb = {};
m._foul = (d, a, k) => { const b = Math.floor(m.pu(a) / 15) * 15; fb[b] = (fb[b] || 0) + 1; return of(d, a, k); };
let samples = [];
let n=0;
while (m.state !== 'finished') { if (m.state === 'halftime') m.resume(); m.step(); n++;
  if (n % 2000 === 0 && m.ball.owner) { const p = m.players[m.ball.owner]; samples.push([p.name, p.side, m.pu(p).toFixed(0), m.pv(p).toFixed(0), m.onPitch(1-p.side).map(q=>m.pu(q).toFixed(0)).join(',')]); } }
console.log('duels by attacker u', buck, 'fouls', fb);
console.log(samples);
