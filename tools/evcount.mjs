import { Match, autoLineup } from '../js/engine.js';
import { DEFAULT_ROSTER } from '../js/roster.js';
import { FORMATIONS } from '../js/data.js';
const forms = Object.keys(FORMATIONS); const c = {}; const N = 30;
for (let i = 0; i < N; i++) {
  const mk = (o) => { const f = forms[(i + o) % forms.length]; const { lineup, bench } = autoLineup(DEFAULT_ROSTER, f); return { name: 'T' + o, formation: f, lineup, bench }; };
  const m = new Match({ home: mk(0), away: mk(3), roster: DEFAULT_ROSTER, seed: 500 + i });
  while (m.state !== 'finished') { if (m.state === 'halftime') m.resume(); m.step(); }
  for (const e of m.events) { const k = e.type + ':' + e.text.replace(/선수\d+/g, 'P').replace(/\d+/g, 'n').slice(0, 38); c[k] = (c[k] || 0) + 1; }
}
Object.entries(c).sort((a, b) => b[1] - a[1]).forEach(([k, v]) => console.log((v / N).toFixed(2), k));
