import { Match, autoLineup } from '../js/engine.js';
import { DEFAULT_ROSTER } from '../js/roster.js';
import { applyStyle, STYLE_KEYS, styleEdge } from '../js/data.js';
const N = +process.argv[2] || 16;
const keys = process.argv[3] ? process.argv[3].split(',') : STYLE_KEYS;
const res = {};
for (const a of keys) res[a] = { pts: 0, gf: 0, ga: 0, n: 0, adv: [0, 0, 0], advN: 0, dis: [0, 0, 0], disN: 0 };
const SH = +(process.env.SHARD || 0), SHS = +(process.env.SHARDS || 1); let pi = 0;
for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
  if ((pi++) % SHS !== SH) continue;
  const A = keys[i], B = keys[j];
  for (let k = 0; k < N; k++) {
    const mk = st => ({ name: st, formation: '4-4-2', ...autoLineup(DEFAULT_ROSTER, '4-4-2'), tactic: applyStyle(st) });
    const sw = k % 2;
    const m = new Match({ home: mk(sw ? B : A), away: mk(sw ? A : B), roster: DEFAULT_ROSTER, seed: 31 * i + 977 * j + k });
    while (m.state !== 'finished') { if (m.state === 'halftime') m.resume(); m.step(); }
    const ga = m.teams[sw ? 1 : 0].score, gb = m.teams[sw ? 0 : 1].score;
    const pa = ga > gb ? 3 : ga === gb ? 1 : 0, pb = gb > ga ? 3 : ga === gb ? 1 : 0;
    res[A].pts += pa; res[B].pts += pb; res[A].gf += ga; res[A].ga += gb; res[B].gf += gb; res[B].ga += ga; res[A].n++; res[B].n++;
    const e = styleEdge(A, B);
    if (e !== 0) { const W = e > 0 ? A : B, Lz = e > 0 ? B : A; const wp = e > 0 ? pa : pb; res[W].adv[wp === 3 ? 0 : wp === 1 ? 1 : 2]++; res[Lz].dis[wp === 3 ? 2 : wp === 1 ? 1 : 0]++; }
  }
}
if (process.env.JSON) { console.log(JSON.stringify(res)); process.exit(0); }
let favW = 0, favD = 0, favL = 0;
for (const k of keys) { const r = res[k]; favW += r.adv[0]; favD += r.adv[1]; favL += r.adv[2]; console.log(k.padEnd(11), 'ppg', (r.pts / r.n).toFixed(2), 'gf', (r.gf / r.n).toFixed(2), 'ga', (r.ga / r.n).toFixed(2), ' 유리할때 W-D-L', r.adv.join('-'), ' 불리할때', r.dis.join('-')); }
console.log('유리한 쪽 전체 W-D-L', favW, favD, favL);
