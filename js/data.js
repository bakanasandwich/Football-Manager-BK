// ===== Football Manager BK : 기본 데이터 정의 =====

export const POSITIONS = ['GK', 'RB', 'CB', 'LB', 'CDM', 'CM', 'LM', 'RM', 'RW', 'LW', 'CAM', 'ST'];

export const POS_LABEL = {
  GK: '골키퍼', RB: '오른쪽 풀백', CB: '센터백', LB: '왼쪽 풀백', CDM: '수비형 미드필더',
  CM: '중앙 미드필더', LM: '왼쪽 미드필더', RM: '오른쪽 미드필더', RW: '오른쪽 윙어',
  LW: '왼쪽 윙어', CAM: '공격형 미드필더', ST: '스트라이커',
};

// 포지션 유사도 (주포지션이 아닌 곳에 배치했을 때의 적합도)
const SIMILAR = {
  GK: {},
  RB: { LB: 0.85, CB: 0.85, RM: 0.85, CDM: 0.75, RW: 0.75 },
  LB: { RB: 0.85, CB: 0.85, LM: 0.85, CDM: 0.75, LW: 0.75 },
  CB: { CDM: 0.85, RB: 0.8, LB: 0.8 },
  CDM: { CM: 0.9, CB: 0.82, CAM: 0.75 },
  CM: { CDM: 0.9, CAM: 0.9, LM: 0.8, RM: 0.8 },
  CAM: { CM: 0.9, ST: 0.82, LW: 0.8, RW: 0.8, CDM: 0.72 },
  LM: { LW: 0.92, RM: 0.85, CM: 0.82, LB: 0.78 },
  RM: { RW: 0.92, LM: 0.85, CM: 0.82, RB: 0.78 },
  LW: { LM: 0.92, RW: 0.86, ST: 0.82, CAM: 0.8 },
  RW: { RM: 0.92, LW: 0.86, ST: 0.82, CAM: 0.8 },
  ST: { CAM: 0.82, LW: 0.8, RW: 0.8 },
};

export function positionFit(player, slotPos) {
  if (!player) return 0;
  const ps = player.positions || [];
  if (ps[0] === slotPos) return 1;
  if (ps.includes(slotPos)) return 0.97;
  if (slotPos === 'GK') return 0.45;           // 필드 플레이어가 골키퍼
  if (ps.includes('GK')) return 0.55;          // 골키퍼가 필드에
  let best = 0.68;
  for (const p of ps) best = Math.max(best, (SIMILAR[p] || {})[slotPos] || 0);
  return best;
}

export function fitLabel(f) {
  if (f >= 0.97) return { t: '최적', c: 'fit-great' };
  if (f >= 0.85) return { t: '양호', c: 'fit-good' };
  if (f >= 0.72) return { t: '어색', c: 'fit-ok' };
  return { t: '부적합', c: 'fit-bad' };
}

// ===== 능력치 =====
export const ATTR_GROUPS = [
  { key: 'gk', label: '골키퍼', attrs: [['gkPos', '위치선정'], ['reflex', '반사신경'], ['diving', '다이빙'], ['gkKick', '골킥']] },
  { key: 'def', label: '수비', attrs: [['slide', '슬라이딩'], ['stand', '스탠딩'], ['intercept', '가로채기'], ['marking', '대인수비']] },
  { key: 'shoot', label: '슛', attrs: [['shotPos', '위치선정'], ['finishing', '결정력'], ['shotPower', '슛파워'], ['longShot', '중거리슛'], ['volley', '발리슛'], ['penalty', '페널티킥']] },
  { key: 'phys', label: '피지컬', attrs: [['speed', '속력'], ['accel', '가속력'], ['jump', '점프'], ['stamina', '체력'], ['aggression', '적극성'], ['strength', '몸싸움'], ['composure', '침착성'], ['mental', '멘탈']] },
  { key: 'drib', label: '드리블', attrs: [['agility', '민첩성'], ['balance', '밸런스'], ['reaction', '반응속도'], ['ballControl', '볼컨트롤'], ['dribbling', '드리블']] },
  { key: 'pass', label: '패스', attrs: [['vision', '시야'], ['crossing', '크로스'], ['freeKick', '프리킥'], ['groundPass', '땅볼패스'], ['lobPass', '로빙패스'], ['curve', '커브']] },
];
export const ATTR_KEYS = ATTR_GROUPS.flatMap(g => g.attrs.map(a => a[0]));
export const ATTR_LABEL = Object.fromEntries(ATTR_GROUPS.flatMap(g => g.attrs.map(a => [a[0], a[1]])));
// 한글 이름 → 키 (명단 입력용, 그룹명 포함 표기 지원)
export const ATTR_FROM_KR = (() => {
  const m = {};
  for (const g of ATTR_GROUPS) for (const [k, l] of g.attrs) {
    m[g.label + ' ' + l] = k; m[g.label + l] = k; m[g.label + '-' + l] = k;
    if (!(l in m)) m[l] = k;
  }
  m['골키퍼위치선정'] = 'gkPos'; m['슛위치선정'] = 'shotPos';
  return m;
})();

// 등급 → 수치 범위.  C:1~3  B:4~5  A:6~7  (특수 효과로 한 단계 위까지, A는 최대 8)
export const GRADE_RANGE = { C: [1, 3], B: [4, 5], A: [6, 7] };
export const GRADE_CAP = { C: 4, B: 6, A: 8 };

// ===== 기본 프로필 =====
export const HEIGHTS = ['A', 'B', 'C'];        // A 큰 키 ~ C 작은 키
export const BUILDS = ['건장', '보통', '마름'];
export const FEET = ['오른발', '왼발', '양발'];
export const WEAK_FOOT = ['능숙', '보통', '미흡'];

// ===== 선수 특성 =====
export const TRAITS = {
  '멘붕': '멘탈이 쉽게 흔들려 경기 상황에 따라 멘탈이 랜덤하게 크게 떨어진다.',
  '리더쉽': '함께 뛰는 팀원들의 멘탈 하락을 줄여주고, 본인 멘탈도 잘 떨어지지 않는다.',
  '쿠크다스': '부상 위험이 남들보다 크다.',
  '아이언맨': '부상 위험이 낮다.',
  '근육맨': '몸싸움 경합에서 이길 확률이 높다.',
  '뻥축구러': '중거리슛 파워가 세다.',
  '몽골인': '패스 성공 확률이 다소 높다.',
  '샵샵이': '속력과 가속력이 다소 빠르다.',
  '투석기': '스로인을 크로스처럼 멀리 던질 수 있다.',
  '보조배터리': '체력바가 조금 더 길다.',
  '강심장': '페널티킥·결정적 찬스에서 침착성이 올라간다.',
  '거미손': '골키퍼 선방 확률이 다소 높다.',
  '헤딩머신': '공중볼 경합과 헤딩슛이 강하다.',
  '택배기사': '크로스·로빙패스의 정확도가 높다.',
  '진공청소기': '가로채기와 태클 성공률이 높다.',
  '다혈질': '파울과 카드가 잦다. 대신 적극성이 높다.',
};

// ===== 히든카드 (명장병) : 경기당 1회 =====
export const HIDDEN_CARDS = {
  ace: { name: '에이스 각성', desc: '선택한 선수 1명의 모든 능력치가 15분간 등급 한계를 넘어선다 (+2, A는 최대 8).', needPlayer: true },
  spirit: { name: '투혼', desc: '팀 전원의 멘탈이 회복되고 10분간 모든 능력치 +1.', needPlayer: false },
  wall: { name: '버스 세우기', desc: '10분간 팀 전체 수비 능력치 +2, 수비라인이 내려간다.', needPlayer: false },
};

// ===== 포메이션 =====
// 좌표: u = 자기 골라인에서 앞으로의 깊이 기준값(수비라인 기준 상대 거리), v = 0(왼쪽 터치라인) ~ 68(오른쪽)
// du 는 수비라인으로부터의 거리(m).  GK는 별도 처리.
const S = (pos, du, v) => ({ pos, du, v });
export const FORMATIONS = {
  '4-4-2': [S('GK', 0, 34), S('LB', 1, 9), S('CB', 0, 26), S('CB', 0, 42), S('RB', 1, 59), S('LM', 20, 10), S('CM', 17, 27), S('CM', 17, 41), S('RM', 20, 58), S('ST', 36, 27), S('ST', 36, 41)],
  '4-3-3': [S('GK', 0, 34), S('LB', 1, 9), S('CB', 0, 26), S('CB', 0, 42), S('RB', 1, 59), S('CM', 17, 22), S('CDM', 10, 34), S('CM', 17, 46), S('LW', 33, 10), S('ST', 38, 34), S('RW', 33, 58)],
  '4-2-3-1': [S('GK', 0, 34), S('LB', 1, 9), S('CB', 0, 26), S('CB', 0, 42), S('RB', 1, 59), S('CDM', 11, 27), S('CDM', 11, 41), S('LW', 28, 11), S('CAM', 26, 34), S('RW', 28, 57), S('ST', 38, 34)],
  '4-1-4-1': [S('GK', 0, 34), S('LB', 1, 9), S('CB', 0, 26), S('CB', 0, 42), S('RB', 1, 59), S('CDM', 9, 34), S('LM', 21, 10), S('CM', 19, 27), S('CM', 19, 41), S('RM', 21, 58), S('ST', 37, 34)],
  '4-4-2 다이아몬드': [S('GK', 0, 34), S('LB', 1, 9), S('CB', 0, 26), S('CB', 0, 42), S('RB', 1, 59), S('CDM', 9, 34), S('CM', 17, 20), S('CM', 17, 48), S('CAM', 25, 34), S('ST', 36, 27), S('ST', 36, 41)],
  '3-5-2': [S('GK', 0, 34), S('CB', 0, 20), S('CB', 0, 34), S('CB', 0, 48), S('LM', 17, 7), S('CDM', 10, 34), S('CM', 18, 24), S('CM', 18, 44), S('RM', 17, 61), S('ST', 36, 27), S('ST', 36, 41)],
  '3-4-3': [S('GK', 0, 34), S('CB', 0, 20), S('CB', 0, 34), S('CB', 0, 48), S('LM', 16, 8), S('CM', 15, 27), S('CM', 15, 41), S('RM', 16, 60), S('LW', 32, 13), S('ST', 37, 34), S('RW', 32, 55)],
  '5-3-2': [S('GK', 0, 34), S('LB', 3, 6), S('CB', 0, 20), S('CB', 0, 34), S('CB', 0, 48), S('RB', 3, 62), S('CM', 15, 21), S('CDM', 11, 34), S('CM', 15, 47), S('ST', 34, 27), S('ST', 34, 41)],
  '4-5-1': [S('GK', 0, 34), S('LB', 1, 9), S('CB', 0, 26), S('CB', 0, 42), S('RB', 1, 59), S('LM', 18, 9), S('CM', 15, 24), S('CDM', 11, 34), S('CM', 15, 44), S('RM', 18, 59), S('ST', 34, 34)],
};

// ===== 팀 전술 옵션 =====
export const TACTIC_OPTIONS = {
  mentality: { label: '공격 성향', opts: [['defensive', '수비적'], ['balanced', '균형'], ['attacking', '공격적']] },
  passing: { label: '패스 스타일', opts: [['short', '짧은 패스'], ['mixed', '혼합'], ['long', '롱볼']] },
  tempo: { label: '템포', opts: [['slow', '느리게'], ['normal', '보통'], ['fast', '빠르게']] },
  focus: { label: '공격 방향', opts: [['center', '중앙'], ['mixed', '혼합'], ['flanks', '측면']] },
  width: { label: '공격 폭', opts: [['narrow', '좁게'], ['normal', '보통'], ['wide', '넓게']] },
  line: { label: '수비 라인', opts: [['low', '낮게'], ['mid', '보통'], ['high', '높게']] },
  press: { label: '압박 강도', opts: [['low', '내려서기'], ['mid', '보통'], ['high', '전방 압박']] },
  tackle: { label: '태클 강도', opts: [['careful', '신중하게'], ['normal', '보통'], ['hard', '거칠게']] },
  counter: { label: '역습', opts: [['off', '안 함'], ['on', '적극 역습']] },
  trap: { label: '오프사이드 트랩', opts: [['off', '안 함'], ['on', '사용']] },
};

export const TACTIC_HELP = {
  mentality: '공격적이면 많은 선수가 올라가 골을 노리지만 뒷공간이 비어 역습에 약해집니다.',
  passing: '짧은 패스는 정확하지만 전방 압박에 막히기 쉽고, 롱볼은 압박을 피하지만 정확도가 낮습니다.',
  tempo: '빠른 템포는 상대를 흔들지만 실수가 늘고 체력이 빨리 닳습니다.',
  focus: '측면 공격은 크로스와 헤딩, 중앙 공격은 스루패스와 중거리슛이 많아집니다.',
  width: '넓게 벌리면 상대 수비가 벌어지고, 좁히면 중앙 숫자 싸움에 유리합니다.',
  line: '높은 라인은 상대를 좁은 공간에 가두지만 빠른 공격수에게 뒷공간을 내줍니다.',
  press: '전방 압박은 공을 빨리 되찾지만 체력 소모가 크고, 뚫리면 위험합니다.',
  tackle: '거친 태클은 공을 잘 뺏지만 파울·카드·부상을 부릅니다.',
  counter: '공을 뺏는 순간 빠르게 전진합니다. 상대가 공격적일 때 효과가 큽니다.',
  trap: '수비 라인을 한꺼번에 올려 오프사이드를 유도합니다. 실패하면 일대일 위기!',
};

export const DEFAULT_TACTIC = {
  mentality: 'balanced', passing: 'mixed', tempo: 'normal', focus: 'mixed', width: 'normal',
  line: 'mid', press: 'mid', tackle: 'normal', counter: 'off', trap: 'off',
};

export const TEAM_COLORS = [
  ['#e53935', '#ffffff'], ['#1e88e5', '#ffffff'], ['#43a047', '#ffffff'], ['#fdd835', '#222222'],
  ['#8e24aa', '#ffffff'], ['#fb8c00', '#222222'], ['#00acc1', '#222222'], ['#f06292', '#222222'],
  ['#212121', '#ffeb3b'], ['#ffffff', '#c62828'], ['#6d4c41', '#ffffff'], ['#3949ab', '#ffeb3b'],
  ['#00897b', '#ffffff'], ['#c0ca33', '#222222'], ['#5e35b1', '#ffffff'], ['#d81b60', '#ffffff'],
  ['#546e7a', '#ffffff'], ['#ff7043', '#ffffff'],
];
