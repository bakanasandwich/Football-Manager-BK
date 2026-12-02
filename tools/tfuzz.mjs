// 대회 경계값 테스트
import { createTournament, currentMatches, recordResult, advanceRound, standings, qualifiers, roundDone } from '../js/tournament.js';
const cases = [[2, 1, 2], [3, 1, 2], [5, 2, 4], [6, 6, 8], [7, 2, 4], [8, 2, 4], [12, 4, 8], [17, 6, 8], [18, 6, 8], [18, 3, 8], [18, 6, 16], [18, 1, 4], [4, 12, 8], [9, 3, 2]];
for (const [n, g, adv] of cases) {
  const out = [];
  try {
    const ids = Array.from({ length: n }, (_, i) => 's' + i);
    const T = createTournament(ids, { groups: g, advance: adv, thirdPlace: true });
    const sizes = T.groups.map(x => x.members.length);
    let guard = 0, matches = 0;
    while (T.phase !== 'done' && guard++ < 60) {
      const ms = currentMatches(T);
      if (!ms.length && T.phase !== 'done') throw new Error('경기 없는 라운드 (' + T.phase + ')');
      for (const m of ms) {
        if (!m.home || !m.away || m.home === m.away) throw new Error('잘못된 대진 ' + m.home + ' v ' + m.away);
        const hs = (Math.random() * 3) | 0, as = (Math.random() * 3) | 0;
        const w = hs > as ? m.home : hs < as ? m.away : (m.stage === 'group' ? null : (Math.random() < .5 ? m.home : m.away));
        recordResult(T, m.id, { hs, as, winner: w, pens: w && hs === as ? [4, 3] : null }); matches++;
      }
      if (!roundDone(T)) throw new Error('라운드 미완료');
      advanceRound(T);
    }
    if (T.phase !== 'done') throw new Error('대회가 끝나지 않음');
    if (!T.champion) throw new Error('우승자 없음');
    console.log(`${n}명 ${g}조 진출${adv}: 조 크기 [${sizes}] · 총 ${matches}경기 · 토너먼트 ${T.knockout ? T.knockout.size + '강' : '-'} · 우승 ${T.champion}`);
  } catch (e) { console.log(`❌ ${n}명 ${g}조 진출${adv}: ${e.message}`); }
}
