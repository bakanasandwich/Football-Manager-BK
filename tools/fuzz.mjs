// 엔진 퍼즈 테스트: 무작위 셋업 + 무작위 경기 중 명령으로 예외·멈춤·불변식 위반을 찾는다
import { Match, autoLineup } from '../js/engine.js';
import { DEFAULT_ROSTER as R } from '../js/roster.js';
import { FORMATIONS, STYLE_KEYS, applyStyle, TACTIC_OPTIONS, posFromSpot, HIDDEN_KEYS, TEAM_TALKS } from '../js/data.js';
import { aiManage } from '../js/ai.js';

const N = +process.argv[2] || 100;
const seed0 = +process.argv[3] || 1;
let rs = seed0 * 7919;
const rnd = () => { rs = (rs * 16807) % 2147483647; return rs / 2147483647; };
const pick = a => a[(rnd() * a.length) | 0];
const fails = [];
const forms = Object.keys(FORMATIONS);

function randTactic() {
  const t = applyStyle(pick(STYLE_KEYS));
  for (const k in TACTIC_OPTIONS) if (rnd() < 0.4) t[k] = pick(TACTIC_OPTIONS[k].opts)[0];
  return t;
}
function randCustom() {
  const slots = [{ pos: 'GK', du: 0, v: 34 }];
  for (let i = 0; i < 10; i++) { const du = rnd() * 40, v = 1 + rnd() * 66; slots.push({ pos: posFromSpot(du, v), du, v }); }
  return slots;
}
function team(name) {
  const custom = rnd() < 0.2;
  const formation = custom ? '커스텀' : pick(forms);
  const slots = custom ? randCustom() : null;
  let { lineup, bench } = autoLineup(R, custom ? slots : formation);
  if (rnd() < 0.3) lineup = lineup.slice().sort(() => rnd() - 0.5);          // 엉망 배치
  if (rnd() < 0.1) { bench = bench.slice(0, (rnd() * 7) | 0); }                // 벤치 부족
  return { name, formation, slots, lineup, bench, tactic: randTactic(), pk: rnd() < 0.5 ? pick(R).id : null, fk: null, corner: null, hidden: pick(HIDDEN_KEYS) };
}

const t0 = Date.now();
for (let n = 0; n < N; n++) {
  const ko = rnd() < 0.4;
  let m;
  try {
    m = new Match({ home: team('H'), away: team('A'), roster: R, seed: 1000 + n + seed0 * 100000, knockout: ko, extraTime: rnd() < 0.7, weather: 'random' });
    let steps = 0, lastProgress = 0, lastTT = 0;
    while (m.state !== 'finished') {
      if (m.state === 'halftime' || m.state === 'et_break') {
        // 하프타임 명령
        for (const s of [0, 1]) {
          if (rnd() < 0.5) m.command(s, { type: 'talk', kind: pick(['enc', 'scold']), opt: pick(['keep', 'change', 'trust', 'wake', 'focus', 'warn', 'custom']), text: '힘내!' });
          if (rnd() < 0.5) m.command(s, { type: 'formation', formation: pick(forms) });
          aiManage(m, s, 3);
        }
        m.resume();
      }
      m.step(); steps++;
      // 무작위 경기 중 명령
      if (steps % 97 === 0) {
        const s = (rnd() * 2) | 0, t = m.teams[s];
        const onp = m.onPitch(s);
        const r = rnd();
        if (r < 0.25 && onp.length && t.bench.length) m.command(s, { type: 'sub', out: pick(onp).id, in: m.players[pick(t.bench)].id });
        else if (r < 0.4) m.command(s, { type: 'tactic', tactic: randTactic() });
        else if (r < 0.5) m.command(s, { type: 'formation', formation: pick(forms) });
        else if (r < 0.55) m.command(s, { type: 'formation', formation: '커스텀', slots: randCustom() });
        else if (r < 0.62 && onp.length) m.command(s, { type: 'hidden', player: pick(onp).id });
        else if (r < 0.7) m.command(s, { type: 'talk', kind: pick(['enc', 'scold']), opt: pick(['keep', 'wake', 'custom']), text: 'ㅎㅇ' });
        else if (r < 0.75 && onp.length > 1) m.command(s, { type: 'swap', a: onp[0].id, b: onp[1].id });
        else if (r < 0.85) aiManage(m, s, 4);
      }
      // 불변식
      if (steps % 50 === 0) {
        for (const s of [0, 1]) {
          const t = m.teams[s];
          const on = m.onPitch(s);
          if (on.length > 11) throw new Error(`선수 ${on.length}명 (side ${s})`);
          if (t.subsUsed > 5) throw new Error(`교체 ${t.subsUsed}회`);
          if (t.windowsUsed > 4) throw new Error(`교체 기회 ${t.windowsUsed}회`);
          const keys = t.lineup.filter(Boolean);
          if (new Set(keys).size !== keys.length) throw new Error('라인업 중복');
          for (const p of on) {
            if (!isFinite(p.x) || !isFinite(p.y)) throw new Error('좌표 NaN ' + p.name);
            if (p.stamina < 0 || p.mental < 0 || p.mental > 100) throw new Error('컨디션 범위 ' + p.name);
          }
        }
        const b = m.ball;
        if (!isFinite(b.x) || !isFinite(b.y)) throw new Error('공 좌표 NaN');
        if (b.owner && !m.players[b.owner].onPitch) { const p = m.players[b.owner]; throw new Error('경기장 밖 선수가 공 소유: red=' + p.red + ' inj=' + p.injured + ' subbedOff=' + m.teams[p.side].subbedOff.has(p.key) + ' mode=' + m.mode + ' last=' + m.events.slice(-3).map(e => e.type + ':' + e.text.slice(0, 30)).join(' / ')); }
        // 진행 감시: totalTime이 계속 증가하는지
        if (m.totalTime > lastTT) { lastTT = m.totalTime; lastProgress = steps; }
        if (steps - lastProgress > 2000) throw new Error('시간 정지 상태 ' + m.state + '/' + m.mode);
      }
      if (steps > 60000) throw new Error('무한 경기 (state ' + m.state + ', mode ' + m.mode + ', period ' + m.period + ', clock ' + m.clock.toFixed(0) + ')');
    }
    if (ko && m.winner() === -1) throw new Error('토너먼트인데 무승부로 끝남');
    if (m.teams[0].score < 0 || m.teams[1].score < 0) throw new Error('음수 점수');
    JSON.stringify(m.frame()); JSON.stringify(m.teamDetail(0)); JSON.stringify(m.stats()); JSON.stringify(m.ratings());
    for (const k in m.replays) JSON.stringify(m.replays[k]);
  } catch (e) {
    fails.push(`#${n} ${e.message}${e.stack ? ' @' + (e.stack.split('\n')[1] || '').trim() : ''}`);
  }
}
console.log(`${N}경기 · ${((Date.now() - t0) / 1000).toFixed(0)}초 · 실패 ${fails.length}`);
const uniq = {};
for (const f of fails) { const k = f.replace(/^#\d+ /, ''); uniq[k] = (uniq[k] || 0) + 1; }
for (const [k, v] of Object.entries(uniq)) console.log(v + '× ' + k);
