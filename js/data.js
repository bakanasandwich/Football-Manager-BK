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
  ace: { icon: '⭐', name: '에이스 각성', desc: '선택한 우리 선수 1명의 모든 능력치 +2 (10분). 등급 한계를 한 단계 넘을 수 있어요 (A는 최대 8).', needPlayer: true },
  oxygen: { icon: '🫁', name: '산소 탱크', desc: '우리 팀 전원의 체력을 20% 회복해요.' },
  spirit: { icon: '🔥', name: '투혼', desc: '우리 팀 전원의 멘탈을 30 회복해요.' },
  iron: { icon: '🧱', name: '철벽', desc: '10분 동안 우리 팀 수비 능력치(태클·가로채기·마크·골키퍼) +1.' },
  sniper: { icon: '🎯', name: '골 냄새', desc: '10분 동안 우리 공격진(ST·윙어·CAM)의 슛 능력치 +2.' },
  boo: { icon: '📢', name: '야유', desc: '상대 팀 전원의 멘탈 -20. 멘탈이 흔들리면 실수와 카드가 늘어요.' },
  mud: { icon: '🟫', name: '진흙탕', desc: '10분 동안 상대 팀의 속력·가속력 -1.' },
  jam: { icon: '📡', name: '전술 교란', desc: '10분 동안 상대 팀의 패스 능력치(땅볼패스·로빙패스·시야) -1.' },
};
export const HIDDEN_KEYS = Object.keys(HIDDEN_CARDS);

// ===== 날씨 =====
export const WEATHER = {
  clear: { icon: '☀️', name: '맑음', desc: '최고의 축구 날씨! 특별한 영향 없음.', w: 45 },
  rain: { icon: '🌧️', name: '비', desc: '잔디가 미끄러워 볼 트래핑 실수·태클 부상이 늘고, 골키퍼가 공을 잘 놓쳐요.', w: 20 },
  wind: { icon: '💨', name: '강풍', desc: '긴 패스·크로스·중거리슛이 바람에 흔들려요. 짧은 패스가 유리!', w: 15 },
  heat: { icon: '🥵', name: '폭염', desc: '체력이 평소보다 훨씬 빨리 닳아요. 교체 타이밍이 중요!', w: 10 },
  snow: { icon: '❄️', name: '눈', desc: '모두의 발이 느려지고 패스가 조금 부정확해져요.', w: 10 },
};
export function rollWeather(rng = Math.random) {
  let r = rng() * Object.values(WEATHER).reduce((s, x) => s + x.w, 0);
  for (const [k, v] of Object.entries(WEATHER)) { r -= v.w; if (r <= 0) return k; }
  return 'clear';
}

// ===== 포메이션 =====
// du = 수비라인으로부터의 거리(m, 0~40), v = 0(왼쪽 터치라인) ~ 68(오른쪽). GK는 별도 처리.
// 구역: GK / DF(du 0~8) / MF(du 8~26) / FW(du 26~40)
const S = (pos, du, v) => ({ pos, du, v });
const GK = S('GK', 0, 34);
const B4 = [S('LB', 1, 9), S('CB', 0, 26), S('CB', 0, 42), S('RB', 1, 59)];
const B3 = [S('CB', 0, 20), S('CB', 0, 34), S('CB', 0, 48)];
const B5 = [S('LB', 3, 6), S('CB', 0, 20), S('CB', 0, 34), S('CB', 0, 48), S('RB', 3, 62)];
export const FORMATIONS = {
  '4-4-2': [GK, ...B4, S('LM', 20, 10), S('CM', 17, 27), S('CM', 17, 41), S('RM', 20, 58), S('ST', 36, 27), S('ST', 36, 41)],
  '4-4-2 다이아몬드': [GK, ...B4, S('CDM', 9, 34), S('CM', 17, 20), S('CM', 17, 48), S('CAM', 25, 34), S('ST', 36, 27), S('ST', 36, 41)],
  '4-4-1-1': [GK, ...B4, S('LM', 19, 10), S('CM', 16, 27), S('CM', 16, 41), S('RM', 19, 58), S('CAM', 28, 34), S('ST', 37, 34)],
  '4-3-3': [GK, ...B4, S('CM', 17, 22), S('CDM', 10, 34), S('CM', 17, 46), S('LW', 33, 10), S('ST', 38, 34), S('RW', 33, 58)],
  '4-3-3 공격형': [GK, ...B4, S('CDM', 11, 34), S('CAM', 23, 24), S('CAM', 23, 44), S('LW', 33, 10), S('ST', 38, 34), S('RW', 33, 58)],
  '4-3-3 홀딩': [GK, ...B4, S('CDM', 10, 26), S('CDM', 10, 42), S('CM', 19, 34), S('LW', 33, 10), S('ST', 38, 34), S('RW', 33, 58)],
  '4-2-3-1': [GK, ...B4, S('CDM', 11, 27), S('CDM', 11, 41), S('LW', 28, 11), S('CAM', 26, 34), S('RW', 28, 57), S('ST', 38, 34)],
  '4-2-3-1 와이드': [GK, ...B4, S('CDM', 11, 27), S('CDM', 11, 41), S('LM', 22, 8), S('CAM', 26, 34), S('RM', 22, 60), S('ST', 38, 34)],
  '4-1-4-1': [GK, ...B4, S('CDM', 9, 34), S('LM', 21, 10), S('CM', 19, 27), S('CM', 19, 41), S('RM', 21, 58), S('ST', 37, 34)],
  '4-3-2-1 크리스마스트리': [GK, ...B4, S('CM', 15, 20), S('CDM', 11, 34), S('CM', 15, 48), S('CAM', 27, 26), S('CAM', 27, 42), S('ST', 38, 34)],
  '4-2-2-2': [GK, ...B4, S('CDM', 11, 27), S('CDM', 11, 41), S('CAM', 25, 18), S('CAM', 25, 50), S('ST', 37, 27), S('ST', 37, 41)],
  '4-2-4': [GK, ...B4, S('CM', 14, 27), S('CM', 14, 41), S('LW', 32, 9), S('ST', 37, 27), S('ST', 37, 41), S('RW', 32, 59)],
  '4-5-1': [GK, ...B4, S('LM', 18, 9), S('CM', 15, 24), S('CDM', 11, 34), S('CM', 15, 44), S('RM', 18, 59), S('ST', 34, 34)],
  '4-6-0 제로톱': [GK, ...B4, S('CDM', 11, 34), S('CM', 18, 22), S('CM', 18, 46), S('LW', 28, 10), S('CAM', 29, 34), S('RW', 28, 58)],
  '3-5-2': [GK, ...B3, S('LM', 17, 7), S('CDM', 10, 34), S('CM', 18, 24), S('CM', 18, 44), S('RM', 17, 61), S('ST', 36, 27), S('ST', 36, 41)],
  '3-4-3': [GK, ...B3, S('LM', 16, 8), S('CM', 15, 27), S('CM', 15, 41), S('RM', 16, 60), S('LW', 32, 13), S('ST', 37, 34), S('RW', 32, 55)],
  '3-4-1-2': [GK, ...B3, S('LM', 16, 8), S('CM', 14, 27), S('CM', 14, 41), S('RM', 16, 60), S('CAM', 26, 34), S('ST', 37, 27), S('ST', 37, 41)],
  '3-4-2-1': [GK, ...B3, S('LM', 16, 8), S('CM', 14, 27), S('CM', 14, 41), S('RM', 16, 60), S('CAM', 27, 24), S('CAM', 27, 44), S('ST', 38, 34)],
  '3-1-4-2': [GK, ...B3, S('CDM', 9, 34), S('LM', 18, 8), S('CM', 18, 26), S('CM', 18, 42), S('RM', 18, 60), S('ST', 36, 27), S('ST', 36, 41)],
  '5-3-2': [GK, ...B5, S('CM', 15, 21), S('CDM', 11, 34), S('CM', 15, 47), S('ST', 34, 27), S('ST', 34, 41)],
  '5-4-1': [GK, ...B5, S('LM', 16, 10), S('CM', 14, 27), S('CM', 14, 41), S('RM', 16, 58), S('ST', 33, 34)],
  '5-2-3': [GK, ...B5, S('CM', 14, 27), S('CM', 14, 41), S('LW', 31, 12), S('ST', 36, 34), S('RW', 31, 56)],
  '2-3-5 피라미드 (옛날 전술)': [GK, S('CB', 0, 24), S('CB', 0, 44), S('LM', 14, 12), S('CM', 12, 34), S('RM', 14, 56), S('LW', 32, 6), S('CAM', 30, 21), S('ST', 37, 34), S('CAM', 30, 47), S('RW', 32, 62)],
  'WM 3-2-2-3 (옛날 전술)': [GK, ...B3, S('CDM', 10, 26), S('CDM', 10, 42), S('CAM', 22, 24), S('CAM', 22, 44), S('LW', 34, 10), S('ST', 38, 34), S('RW', 34, 58)],
};

// 구역 / 좌표 → 포지션 자동 판정 (커스텀 포메이션용)
export const ZONES = { DF: [0, 8], MF: [8, 26], FW: [26, 40] };
export function zoneOf(du) { return du < 8 ? 'DF' : du < 26 ? 'MF' : 'FW'; }
export function posFromSpot(du, v) {
  const z = zoneOf(du);
  if (z === 'DF') return v < 18 ? 'LB' : v > 50 ? 'RB' : 'CB';
  if (z === 'MF') { if (v < 15) return 'LM'; if (v > 53) return 'RM'; return du < 13 ? 'CDM' : du > 21 ? 'CAM' : 'CM'; }
  return v < 19 ? 'LW' : v > 49 ? 'RW' : 'ST';
}
export function validSlots(slots) {
  return Array.isArray(slots) && slots.length === 11 && slots.filter(s => s && s.pos === 'GK').length === 1 && slots.every(s => s && typeof s.du === 'number' && typeof s.v === 'number');
}
export function slotsOf(setup) {
  if (setup && setup.formation === '커스텀' && validSlots(setup.slots)) return setup.slots;
  return FORMATIONS[setup && setup.formation] || FORMATIONS['4-4-2'];
}
export function shapeLabel(slots) {
  const c = { DF: 0, MF: 0, FW: 0 };
  for (const s of slots) if (s.pos !== 'GK') c[zoneOf(s.du)]++;
  return `${c.DF}-${c.MF}-${c.FW}`;
}

// ===== 전술 =====
// ✨ 표시 = 기본안에 더해 제안으로 추가한 항목
export const STYLES = {
  balance: { name: '밸런스 ✨', ment: 0, desc: '공수 균형을 맞춘 기본 전술. 뚜렷한 강점도 약점도 없어요.', strong: [],
    preset: {} },
  possession: { name: '점유율', ment: 0, desc: '공을 오래 소유하며 상대를 지치게 합니다. 짧은 패스와 느린 템포로 안전하게 기회를 기다려요.', strong: ['catenaccio', 'wing'],
    preset: { press: 'normal', line: 'mid', buildup: 'back', passing: 'short', tempo: 'normal', final: 'patient' } },
  gegen: { name: '게겐프레싱', ment: 1, desc: '공을 잃는 순간 여러 명이 달려들어 바로 되찾습니다. 체력 소모가 매우 커요.', strong: ['possession', 'tiki', 'balance'],
    preset: { press: 'strong', line: 'high', compact: 'narrow', tackle: 'hard', passing: 'mixed', tempo: 'fast', final: 'mixed' } },
  tiki: { name: '티키타카', ment: 0, desc: '짧고 빠른 패스를 주고받으며 좁은 공간을 뚫습니다. 패스 능력이 좋아야 해요.', strong: ['bus', 'catenaccio'],
    preset: { press: 'normal', line: 'high', compact: 'narrow', buildup: 'center', passing: 'short', tempo: 'normal', final: 'patient' } },
  wing: { name: '윙 플레이', ment: 0, desc: '측면으로 넓게 벌려 돌파한 뒤 크로스로 마무리합니다. 윙어·풀백과 헤딩이 중요해요.', strong: ['bus', 'tiki'],
    preset: { buildup: 'flanks', passing: 'mixed', final: 'mixed', fbrun: 'high', dwidth: 'normal' } },
  hoof: { name: '뻥축구', ment: 0, desc: '중원을 건너뛰고 앞으로 길게 차 넣습니다. 키 크고 힘센 공격수가 있으면 무서워요.', strong: ['gegen', 'total'],
    preset: { passing: 'long', tempo: 'fast', buildup: 'mixed', final: 'high', ck: 'far' } },
  counter: { name: '역습', ment: -1, desc: '내려앉아 있다가 공을 뺏는 순간 빠르게 상대 뒷공간을 노립니다. 발 빠른 공격수가 핵심!', strong: ['possession', 'gegen', 'total'],
    preset: { press: 'own', line: 'low', passing: 'space', tempo: 'fast', final: 'early' } },
  catenaccio: { name: '카테나치오', ment: -1, desc: '빗장 수비! 대인 마크로 상대 공격수를 꽁꽁 묶고, 역습 한 방을 노립니다.', strong: ['hoof', 'counter', 'wing'],
    preset: { press: 'own', line: 'low', compact: 'narrow', marking: 'man', tackle: 'hard', passing: 'space', fbrun: 'low' } },
  bus: { name: '버스 세우기', ment: -2, desc: '골문 앞에 버스를 세운 듯 전원 수비! 실점은 적지만 득점도 어려워요. 세트피스로 한 골을 노려요.', strong: ['counter', 'hoof'],
    preset: { press: 'hold', line: 'vlow', compact: 'narrow', dwidth: 'narrow', passing: 'long', fbrun: 'low', final: 'setpiece' } },
  total: { name: '토탈 풋볼 ✨', ment: 1, desc: '모든 선수가 포지션을 바꿔가며 공격과 수비에 참여합니다. 강력하지만 체력이 빨리 닳아요.', strong: ['catenaccio', 'bus'],
    preset: { press: 'strong', line: 'high', passing: 'short', tempo: 'fast', fbrun: 'high', compact: 'normal' } },
};
export const STYLE_KEYS = Object.keys(STYLES);
export function styleWeak(k) { return STYLE_KEYS.filter(o => STYLES[o].strong.includes(k)); }
// a가 b에게 유리하면 +1, 불리하면 -1
export function styleEdge(a, b) {
  if (!STYLES[a] || !STYLES[b]) return 0;
  return (STYLES[a].strong.includes(b) ? 1 : 0) - (STYLES[b].strong.includes(a) ? 1 : 0);
}

export const TACTIC_OPTIONS = {
  // ---- 수비 ----
  press: { group: 'def', label: '압박 세기', help: '상대가 공을 가졌을 때 얼마나 적극적으로 달려드는지 정해요.', opts: [
    ['strong', '강한 압박', '어디서든 2~3명이 달려들어 공을 뺏어요. 상대 실수를 많이 유도하지만 체력 소모가 크고, 롱볼·공간 패스에 뒷공간이 뚫려요.'],
    ['normal', '보통 압박', '가까운 선수 1명이 압박하고 나머지는 자리를 지켜요.'],
    ['own', '수비 지역에서만', '상대가 우리 진영에 들어왔을 때만 압박해요. 체력은 아끼지만 상대가 편하게 공을 돌려요.'],
    ['hold', '자리 지키기', '거의 압박하지 않고 수비 대형을 유지해요. 뚫리기는 어렵지만 공을 되찾기도 어려워요.']] },
  line: { group: 'def', label: '수비 라인', help: '수비수들이 얼마나 위에 서 있는지 정해요.', opts: [
    ['vhigh', '매우 높음', '하프라인 근처까지 올라가 상대를 가둬요. 스루패스·빠른 공격수에게 매우 위험!'],
    ['high', '높음', '상대 진영 가까이에서 수비해요. 뒷공간이 생겨요.'],
    ['mid', '보통', '균형 잡힌 높이.'],
    ['low', '낮음', '우리 진영 깊숙이 내려서요. 뒷공간은 없지만 상대가 슈팅할 기회가 늘어요.'],
    ['vlow', '매우 낮음', '페널티 박스 앞까지 내려앉아요. 크로스·중거리슛·세트피스에 약해요.']] },
  trap: { group: 'def', label: '오프사이드 트랩', help: '수비 라인을 한꺼번에 끌어올려 상대 공격수를 오프사이드에 빠뜨려요.', opts: [
    ['on', '사용', '오프사이드를 자주 유도하지만, 실패하면 골키퍼와 일대일 위기!'],
    ['off', '사용 안 함', '안정적으로 수비 라인을 지켜요.']] },
  dwidth: { group: 'def', label: '사이드 간격', help: '수비할 때 좌우로 얼마나 넓게 서는지 정해요.', opts: [
    ['wide', '넓게', '측면을 잘 막지만 중앙 사이 공간이 벌어져요.'],
    ['normal', '보통', '균형.'],
    ['narrow', '좁게', '중앙을 단단히 잠그지만 측면 돌파와 크로스에 약해요.']] },
  compact: { group: 'def', label: '공수 간격', help: '수비수와 공격수 사이의 앞뒤 거리를 정해요.', opts: [
    ['wide', '넓게', '공격수가 앞에 남아 역습이 쉽지만, 중원에 빈 공간이 생겨요.'],
    ['normal', '보통', '균형.'],
    ['narrow', '좁게', '촘촘하게 뭉쳐 중앙 패스를 막아요. 대신 롱볼 한 번에 넘어가기 쉬워요.']] },
  marking: { group: 'def', label: '마킹 방식 ✨', help: '상대 선수를 따라다닐지, 자기 구역을 지킬지 정해요.', opts: [
    ['zonal', '지역 방어', '각자 맡은 구역을 지켜요. 크로스·세트피스 수비에 강해요.'],
    ['man', '대인 방어', '정해진 상대를 끝까지 따라가 몸싸움·공중볼에 강해요. 대신 침투 움직임에 끌려나가 공간이 생기고 체력이 더 들어요.']] },
  tackle: { group: 'def', label: '태클 강도 ✨', help: '얼마나 과감하게 태클을 할지 정해요.', opts: [
    ['careful', '신중하게', '파울·카드가 적지만 공을 덜 뺏어요.'],
    ['normal', '보통', '균형.'],
    ['hard', '거칠게', '공을 잘 뺏지만 파울·카드·부상이 늘어요.']] },
  // ---- 공격 ----
  buildup: { group: 'att', label: '빌드업', help: '공격을 어디서부터, 어느 방향으로 풀어갈지 정해요.', opts: [
    ['mixed', '상황에 따라 ✨', '빈 곳을 보고 자유롭게 풀어가요.'],
    ['back', '후방 빌드업', '골키퍼·수비수부터 짧게 차근차근 올라가요. 안정적이지만 강한 압박에 걸리면 위험!'],
    ['flanks', '측면 벌리기', '좌우로 넓게 벌려 측면으로 공격해요. 좁게 서는 수비에 효과적.'],
    ['center', '중앙 공략', '가운데로 파고들어요. 스루패스·중거리슛이 많아지고, 넓게 서는 수비에 효과적.']] },
  passing: { group: 'att', label: '패스 방식', help: '어떤 패스를 주로 쓸지 정해요.', opts: [
    ['short', '짧은 패스 위주', '정확하지만 전진이 느리고 강한 압박에 막히기 쉬워요.'],
    ['mixed', '혼합형', '상황에 맞게 섞어요.'],
    ['long', '긴 패스 위주', '압박을 건너뛰고 한 번에 전방으로! 정확도는 낮아요.'],
    ['space', '공간 패스 위주', '수비 뒷공간으로 찔러줘요. 높은 수비 라인을 상대로 아주 위협적이지만 오프사이드가 늘어요.']] },
  tempo: { group: 'att', label: '템포', help: '공격 속도를 정해요.', opts: [
    ['fast', '빠르게', '상대가 자리 잡기 전에 공격! 실수가 늘고 체력이 빨리 닳아요.'],
    ['normal', '보통', '균형.'],
    ['slow', '천천히', '여유 있게 공을 돌려 실수를 줄여요. 상대 수비가 정비할 시간을 줘요.']] },
  final: { group: 'att', label: '파이널 서드', help: '상대 진영 마지막 1/3 지역에서 어떻게 골을 노릴지 정해요.', opts: [
    ['mixed', '혼합 크로스', '높고 낮은 크로스를 섞어요.'],
    ['high', '높은 크로스', '공중으로 띄워 헤딩 싸움! 키 큰 공격수가 있으면 좋고, 지역 방어에 약간 막혀요.'],
    ['early', '얼리 크로스', '수비가 자리 잡기 전에 일찍 올려요. 높은 수비 라인을 상대로 효과적.'],
    ['low', '낮은 크로스', '땅볼로 깔아주는 컷백! 키가 작아도 OK, 깊게 내려선 수비에 효과적.'],
    ['patient', '침착하게 골찬스 만들기', '확실한 기회가 올 때까지 기다려요. 슈팅은 적지만 정확해요.'],
    ['shoot', '슛 난사하기', '기회만 보이면 슈팅! 중거리슛이 많아지고, 내려선 수비를 상대로 쓸 만해요.'],
    ['setpiece', '세트피스 노리기', '파울·코너킥을 얻어내려 해요. 세트피스 헤딩이 강해져요.']] },
  fbrun: { group: 'att', label: '풀백 공격 가담 ✨', help: '측면 수비수가 얼마나 공격에 올라갈지 정해요.', opts: [
    ['high', '적극적', '풀백이 높이 올라가 측면 숫자 싸움에 유리! 대신 역습에 뒷공간이 비어요.'],
    ['normal', '보통', '균형.'],
    ['low', '자제', '풀백은 수비에 집중해요.']] },
  // ---- 세트피스 ----
  fk: { group: 'set', label: '프리킥', help: '골문 근처 프리킥을 어떻게 처리할지 정해요.', opts: [
    ['direct', '직접 차기', '전담 키커가 바로 골문을 노려요. 프리킥 능력이 좋을 때!'],
    ['second', '두 번째 선수가 차기', '옆으로 살짝 내주고 두 번째 선수가 슈팅해요. 수비벽을 피하기 쉬워요. 중거리슛이 좋은 선수가 있을 때!'],
    ['pass', '되도록 패스하기', '무리하지 않고 패스로 공격을 이어가요.']] },
  ck: { group: 'set', label: '코너킥', help: '코너킥을 어떻게 처리할지 정해요.', opts: [
    ['short', '짧게 패스하기', '가까운 선수에게 짧게 주고 다시 공격을 만들어요.'],
    ['near', '짧게 올리기', '니어포스트로 빠르게 올려요. 지역 방어의 빈틈을 노려요.'],
    ['far', '길게 올리기', '파포스트로 높게! 키 크고 점프 좋은 선수가 있을 때.']] },
};
export const TACTIC_GROUPS = [
  { key: 'def', label: '🛡 수비 전술' },
  { key: 'att', label: '⚔️ 공격 전술' },
  { key: 'set', label: '🎯 세트피스 전술' },
];
export const DEFAULT_TACTIC = {
  style: 'balance', press: 'normal', line: 'mid', trap: 'off', dwidth: 'normal', compact: 'normal', marking: 'zonal', tackle: 'normal',
  buildup: 'mixed', passing: 'mixed', tempo: 'normal', final: 'mixed', fbrun: 'normal', fk: 'direct', ck: 'far',
};
export function applyStyle(styleKey) {
  return { ...DEFAULT_TACTIC, ...(STYLES[styleKey] ? STYLES[styleKey].preset : {}), style: styleKey };
}
export function optLabel(k, v) { const o = TACTIC_OPTIONS[k]; const x = o && o.opts.find(z => z[0] === v); return x ? x[1] : v; }
// 세부 전술 상성 점수 : my 기준 유리한 항목 / 불리한 항목
export function counterScore(my, opp) {
  my = { ...DEFAULT_TACTIC, ...my }; opp = { ...DEFAULT_TACTIC, ...opp };
  const good = [], bad = [];
  const has = (t, cond) => Object.entries(cond).every(([k, v]) => Array.isArray(v) ? v.includes(t[k]) : t[k] === v);
  const any = (t, cond) => Object.entries(cond).some(([k, v]) => (Array.isArray(v) ? v : [v]).includes(t[k]));
  for (const c of COUNTER_TIPS) {
    if (c.beat) { if (has(opp, c.if) && any(my, c.beat)) good.push(c.text); if (has(my, c.if) && any(opp, c.beat)) bad.push(c.text); }
    if (c.weak) { if (has(my, c.if) && any(opp, c.weak)) good.push(c.text); if (has(opp, c.if) && any(my, c.weak)) bad.push(c.text); }
  }
  return { good, bad, score: good.length - bad.length };
}

// 전술 유형 ↔ 선발 선수 궁합 (0~1). 선수 강점을 살리는 전술일수록 높음
const G_AVG = { A: 6.5, B: 4.5, C: 2, Z: 4.2 };
const FIT_RULES = {
  possession: [['ALL', ['groundPass', 'composure', 'ballControl']]],
  gegen: [['ALL', ['stamina', 'aggression', 'accel']]],
  tiki: [['MF', ['groundPass', 'vision', 'agility']], ['FW', ['ballControl', 'agility']]],
  wing: [['WIDE', ['crossing', 'speed', 'dribbling']], ['ST', ['jump', 'shotPos']]],
  hoof: [['ST', ['jump', 'strength', 'HEIGHT']], ['DF', ['lobPass']]],
  counter: [['FW', ['speed', 'accel', 'finishing']], ['MF', ['vision']]],
  catenaccio: [['DF', ['marking', 'stand', 'composure']]],
  bus: [['DF', ['stand', 'strength', 'marking']], ['MF', ['stand', 'intercept']]],
  total: [['ALL', ['stamina', 'vision', 'ballControl']]],
};
const GROUPS = {
  ALL: p => p !== 'GK', DF: p => ['CB', 'LB', 'RB'].includes(p), MF: p => ['CDM', 'CM', 'CAM', 'LM', 'RM'].includes(p),
  FW: p => ['ST', 'LW', 'RW'].includes(p), ST: p => p === 'ST' || p === 'CAM', WIDE: p => ['LB', 'RB', 'LM', 'RM', 'LW', 'RW'].includes(p),
};
export function styleFit(style, lineup) {
  // lineup: [{ pos, player }]
  const rules = FIT_RULES[style];
  if (!rules) return 0.5;
  let sum = 0, n = 0;
  for (const [g, attrs] of rules) {
    for (const { pos, player } of lineup) {
      if (!player || !GROUPS[g](pos)) continue;
      for (const a of attrs) { sum += a === 'HEIGHT' ? ({ A: 6.5, B: 4.5, C: 2 }[player.height] || 4) : (G_AVG[(player.attrs || {})[a] || 'C'] || 2); n++; }
    }
  }
  if (!n) return 0.3;
  return Math.max(0, Math.min(1, (sum / n - 2.5) / 3.5));
}

// 세부 옵션끼리의 상성 설명 (툴팁·하프타임 조언용)
export const COUNTER_TIPS = [
  { if: { press: 'strong' }, beat: { passing: ['long', 'space'] }, text: '강한 압박 ↔ 긴 패스·공간 패스에 뒷공간이 뚫려요' },
  { if: { press: 'strong' }, weak: { buildup: ['back'], passing: ['short'] }, text: '강한 압박 → 후방 빌드업·짧은 패스를 괴롭혀요' },
  { if: { line: ['high', 'vhigh'] }, beat: { passing: ['space'], final: ['early'] }, text: '높은 수비 라인 ↔ 공간 패스·얼리 크로스에 약해요' },
  { if: { line: ['low', 'vlow'] }, beat: { final: ['high', 'low', 'shoot', 'setpiece'] }, text: '낮은 수비 라인 ↔ 크로스·중거리슛·세트피스에 약해요' },
  { if: { dwidth: 'narrow' }, beat: { buildup: ['flanks'] }, text: '좁은 사이드 간격 ↔ 측면 벌리기에 약해요' },
  { if: { dwidth: 'wide' }, beat: { buildup: ['center'] }, text: '넓은 사이드 간격 ↔ 중앙 공략에 약해요' },
  { if: { compact: 'narrow' }, beat: { passing: ['long'] }, text: '좁은 공수 간격 ↔ 롱볼 한 방에 넘어가요 (대신 중앙 공략은 잘 막아요)' },
  { if: { marking: 'man' }, beat: { passing: ['space'], tempo: ['fast'] }, text: '대인 방어 ↔ 빠른 침투에 끌려나가요' },
  { if: { marking: 'zonal' }, beat: { final: ['low'] }, text: '지역 방어 ↔ 낮은 크로스(컷백)에 약해요 (높은 크로스는 잘 막아요)' },
  { if: { trap: 'on' }, beat: { passing: ['space'] }, text: '오프사이드 트랩 ↔ 공간 패스: 성공하면 오프사이드, 실패하면 일대일!' },
  { if: { fbrun: 'high' }, beat: { passing: ['space', 'long'] }, text: '풀백 공격 가담 ↔ 측면 뒷공간 역습에 약해요' },
  { if: { tempo: 'slow' }, weak: { press: ['own', 'hold'] }, text: '느린 템포 → 내려선 상대를 상대로 실수 없이 공을 돌려요' },
  { if: { press: ['own', 'hold'] }, beat: { final: ['shoot'] }, text: '수비 지역 압박·자리 지키기 ↔ 중거리슛을 쏠 공간을 내줘요' },
  { if: { tackle: 'hard' }, beat: { final: ['setpiece'] }, text: '거친 태클 ↔ 세트피스를 노리는 상대에게 프리킥을 헌납해요' },
  { if: { compact: 'wide' }, beat: { buildup: ['center'], passing: ['short'] }, text: '넓은 공수 간격 ↔ 중앙 짧은 패스에 허리가 뚫려요' },
];

export const TEAM_COLORS = [
  ['#e53935', '#ffffff'], ['#1e88e5', '#ffffff'], ['#43a047', '#ffffff'], ['#fdd835', '#222222'],
  ['#8e24aa', '#ffffff'], ['#fb8c00', '#222222'], ['#00acc1', '#222222'], ['#f06292', '#222222'],
  ['#212121', '#ffeb3b'], ['#ffffff', '#c62828'], ['#6d4c41', '#ffffff'], ['#3949ab', '#ffeb3b'],
  ['#00897b', '#ffffff'], ['#c0ca33', '#222222'], ['#5e35b1', '#ffffff'], ['#d81b60', '#ffffff'],
  ['#546e7a', '#ffffff'], ['#ff7043', '#ffffff'],
];

// ===== 감독 한마디 =====
export const TEAM_TALKS = {
  enc: { name: '격려하기', icon: '👏', opts: [
    { k: 'keep', text: '잘하고 있어. 계속 이대로 가자!', fit: 'good' },
    { k: 'change', text: '우리 잘 버텼어. 이제부터 다르게 해보자!', fit: 'change' },
    { k: 'trust', text: '실수해도 괜찮아. 서로 믿고 뛰자!', fit: 'low' },
  ] },
  scold: { name: '질책하기', icon: '😤', opts: [
    { k: 'wake', text: '정신 차려! 이게 우리 실력이야?', fit: 'bad' },
    { k: 'focus', text: '집중력이 너무 떨어졌어. 한 발 더 뛰어!', fit: 'tired' },
    { k: 'warn', text: '이렇게 할 거면 다 바꿔버린다!', fit: 'harsh' },
  ] },
};
export const TALK_LIMIT = { play: 2, ht: 1 };
