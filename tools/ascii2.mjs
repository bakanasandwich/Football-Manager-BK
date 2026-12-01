import { Match, autoLineup } from '../js/engine.js';
import { DEFAULT_ROSTER } from '../js/roster.js';
const mk = (f) => { const { lineup, bench } = autoLineup(DEFAULT_ROSTER, f); return { name: f, formation: f, lineup, bench }; };
const m = new Match({ home: mk('4-4-2'), away: mk('4-3-3'), roster: DEFAULT_ROSTER, seed: 7 });
const hist = [];
const draw = () => { const g = Array.from({ length: 18 }, () => Array(54).fill('.'));
  for (const p of m.allOn()) { const x = Math.round(p.x / 2), y = Math.round(p.y / 4); if (g[y] && x >= 0 && x < 54) g[y][x] = p.side ? 'x' : 'o'; }
  const b = m.ball; if (g[Math.round(b.y / 4)]) g[Math.round(b.y / 4)][Math.round(b.x / 2)] = '@'; return g.map(r => r.join('')).join('\n'); };
let shots = 0; const os = m._shoot.bind(m);
m._shoot = (pl, k) => { shots++; if (shots >= 3 && shots <= 5) { console.log('--- 8s before'); console.log(hist[0]); console.log('--- shot by', pl.name, pl.side, k, m.dbgLast); console.log(draw()); } return os(pl, k); };
const oa = m._ownerAct.bind(m);
while (shots < 6) { m.step(); hist.push(draw() + '\n' + (m.ball.owner ? m.players[m.ball.owner].name + m.players[m.ball.owner].side : '')); if (hist.length > 32) hist.shift(); }
