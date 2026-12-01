// ===== 감독 칭호 / 업적 =====
// 순서 = 자랑스러운 순서 (칭호로는 가장 위에 있는 것을 씀)
export const BADGES = [
  ['champion', '🏆', '챔피언', '대회에서 우승하기'],
  ['ai5', '👑', '레전드 격파', 'AI 챌린지 Lv.5 레전드를 이기기'],
  ['comeback', '🔄', '역전의 명수', '지고 있던 경기를 뒤집고 승리하기'],
  ['underdog', '💪', '상성 극복', '전술 상성이 불리한데도 승리하기'],
  ['ht_turn', '🧠', '하프타임 마법사', '전반에 지거나 비기다가 후반에 역전해서 승리하기'],
  ['late', '⏱️', '극장골', '85분 이후에 골 넣기'],
  ['pens', '🎯', '강심장', '승부차기에서 이기기'],
  ['card', '🃏', '명장병 적중', '명장병 카드를 쓰고 승리하기'],
  ['ai4', '🎓', '명장 격파', 'AI 챌린지 Lv.4 명장을 이기기'],
  ['goals4', '💥', '골 폭풍', '한 경기에서 4골 이상 넣기'],
  ['collector', '📚', '전술 수집가', '서로 다른 전술 유형 3개로 각각 승리하기'],
  ['weather', '⛈️', '악천후 승부사', '비·눈·강풍·폭염 속에서 승리하기'],
  ['oracle', '🔮', '예언자', '승부 예측 3번 맞히기'],
  ['self', '🌟', '내가 해냈다', '"나"로 고른 선수가 우리 팀에서 골 넣기'],
  ['wall', '🧱', '철벽 수비', '상대 유효슈팅을 1개 이하로 막기'],
  ['possession', '⚽', '점유율 장인', '점유율 60% 이상으로 승리하기'],
  ['clean', '🧤', '무실점', '실점 없이 경기 끝내기'],
  ['first_win', '🥇', '첫 승리', '첫 승리 거두기'],
];
export const BADGE = Object.fromEntries(BADGES.map(([k, i, n, d]) => [k, { icon: i, name: n, desc: d }]));
const minOf = s => { const m = String(s || '').match(/(\d+)(?:\+(\d+))?/); return m ? +m[1] + (+m[2] || 0) : 0; };

// 경기 종료 메시지로 새로 얻은 칭호 계산. store: { badges:{}, styleWins:[] } (폰에 저장)
export function evalMatch(end, side, ctx, store) {
  if (side < 0) return [];
  const got = [];
  const give = k => { if (!store.badges[k]) { store.badges[k] = Date.now(); got.push(k); } };
  const my = side === 0 ? end.res.hs : end.res.as, op = side === 0 ? end.res.as : end.res.hs;
  const pensWin = end.res.pens && end.res.pens[side] > end.res.pens[1 - side];
  const win = my > op || (my === op && pensWin);
  const st = end.stats || [];
  const goals = (ctx.events || []).filter(e => e.type === 'goal' && !e.cancelled);
  if (win) give('first_win');
  if (op === 0) give('clean');
  if (my >= 4) give('goals4');
  if (pensWin) give('pens');
  if (st[1 - side] && st[1 - side].sot <= 1) give('wall');
  if (win && st[side] && st[side].poss >= 60) give('possession');
  if (goals.some(e => e.side === side && minOf(e.min) >= 85)) give('late');
  if (ctx.self && goals.some(e => e.side === side && e.scorer === ctx.self)) give('self');
  if (win) {
    let sc = [0, 0], behind = false;
    for (const e of goals) { sc[e.side]++; if (sc[side] < sc[1 - side]) behind = true; }
    if (behind) give('comeback');
    if (end.ht && end.ht[side] <= end.ht[1 - side]) give('ht_turn');
    if (end.edge && end.edge[side] < 0) give('underdog');
    if (ctx.cardUsed) give('card');
    if (end.weather && end.weather !== 'clear') give('weather');
    if (ctx.style) { store.styleWins = [...new Set([...(store.styleWins || []), ctx.style])]; if (store.styleWins.length >= 3) give('collector'); }
    if (end.solo && end.solo.level >= 4) give('ai4');
    if (end.solo && end.solo.level >= 5) give('ai5');
  }
  return got;
}
export function evalState(state, cid, store) {
  const got = [];
  const give = k => { if (!store.badges[k]) { store.badges[k] = Date.now(); got.push(k); } };
  if (state && state.tournament && state.tournament.champion === cid) give('champion');
  if (state && state.pred && state.pred.mine >= 3) give('oracle');
  return got;
}
export function titleOf(store) {
  const b = BADGES.find(([k]) => store.badges && store.badges[k]);
  return b ? `${b[1]} ${b[2]}` : '';
}
