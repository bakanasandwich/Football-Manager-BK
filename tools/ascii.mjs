import { Match, autoLineup } from '../js/engine.js';
import { DEFAULT_ROSTER } from '../js/roster.js';
const mk = (f) => { const { lineup, bench } = autoLineup(DEFAULT_ROSTER, f); return { name: f, formation: f, lineup, bench }; };
const m = new Match({ home: mk('4-4-2'), away: mk('4-3-3'), roster: DEFAULT_ROSTER, seed: 7 });
let n = 0;
const at = (process.argv[2] || '400,800,1200,1600,2000').split(',').map(Number);
while (n < Math.max(...at)) { m.step(); n++;
  if (at.includes(n)) {
    const g = Array.from({ length: 18 }, () => Array(54).fill('.'));
    for (const p of m.allOn()) { const x = Math.round(p.x / 2), y = Math.round(p.y / 4); if (g[y] && x >= 0 && x < 54) g[y][x] = p.side ? 'x' : 'o'; }
    const b = m.ball; g[Math.round(b.y / 4)][Math.round(b.x / 2)] = '@';
    const ow = b.owner ? m.players[b.owner] : null;
    console.log(`t=${m.minuteLabel()} mode=${m.mode} owner=${ow ? ow.name + '(' + ow.side + ')' : '-'} dir0=${m.teams[0].dir} score=${m.teams[0].score}:${m.teams[1].score}`);
    console.log(g.map(r => r.join('')).join('\n'));
  }
}
