import { Match, autoLineup } from '../js/engine.js';
import { DEFAULT_ROSTER } from '../js/roster.js';
import { FORMATIONS, DEFAULT_TACTIC } from '../js/data.js';
const N = +process.argv[2] || 50;
const forms = Object.keys(FORMATIONS);
const agg = { goals: 0, shots: 0, sot: 0, fouls: 0, yc: 0, rc: 0, off: 0, corners: 0, inj: 0, pens: 0, var: 0, wrong: 0, passPct: 0, draws: 0, homeW: 0, subs: 0, hampered: 0 };
const t0 = Date.now();
let ticks = 0;
for (let i = 0; i < N; i++) {
  const mk = (seedOff, tac) => { const f = forms[(i + seedOff) % forms.length]; const { lineup, bench } = autoLineup(DEFAULT_ROSTER, f); return { name: 'T' + seedOff, formation: f, lineup, bench, tactic: tac }; };
  const m = new Match({ home: mk(0, process.env.TA ? JSON.parse(process.env.TA) : {}), away: mk(3, process.env.TB ? JSON.parse(process.env.TB) : {}), roster: DEFAULT_ROSTER, seed: 1000 + i, knockout: false });
  let guard = 0;
  while (m.state !== 'finished' && guard++ < 60000) { if (m.state === 'halftime' || m.state === 'et_break') m.resume(); m.step(); ticks++; }
  if (guard >= 60000) console.log('STUCK', i, m.state, m.mode, m.clock);
  const st = m.stats();
  agg.goals += m.teams[0].score + m.teams[1].score;
  for (const s of st) { agg.shots += s.shots; agg.sot += s.sot; agg.fouls += s.fouls; agg.yc += s.yc; agg.rc += s.rc; agg.off += s.offsides; agg.corners += s.corners; agg.passPct += s.passOk / Math.max(1, s.passes) / 2; }
  for (const e of m.events) { if (e.type === 'injury' && e.text.includes('부상!')) agg.inj++; if (e.text.includes('통증')) agg.hampered++; if (e.text.includes('페널티킥!!') || e.text.includes('페널티킥 선언')) agg.pens++; if (e.type === 'var') agg.var++; if (e.type === 'wrongcall') agg.wrong++; if (e.type === 'sub') agg.subs++; }
  if (m.teams[0].score === m.teams[1].score) agg.draws++; else if (m.teams[0].score > m.teams[1].score) agg.homeW++;
  if (i === 0 && process.env.SHOW) for (const e of m.events) console.log(e.min, e.text);
}
for (const k in agg) agg[k] = +(agg[k] / N).toFixed(2);
console.log(JSON.stringify(agg), 'ms/match', ((Date.now() - t0) / N).toFixed(0), 'ticks', ticks / N);
