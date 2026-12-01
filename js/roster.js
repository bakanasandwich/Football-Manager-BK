// ===== 동아리 선수 명단 (18명) =====
// ※ 실제 명단을 받기 전까지 쓰는 임시 데이터입니다. GM 화면 > 선수 명단에서 수정/가져오기 할 수 있습니다.
//
// 형식:
// {
//   id: 'p1', name: '홍길동', number: 7,
//   positions: ['ST', 'LW'],                 // 첫 번째가 주 포지션
//   height: 'A'|'B'|'C', build: '건장'|'보통'|'마름',
//   foot: '오른발'|'왼발'|'양발', weakFoot: '능숙'|'보통'|'미흡',
//   traits: ['리더쉽', ...],
//   attrs: { finishing: 'A', speed: 'Z', ... }   // A/B/C/Z  (Z = 경기마다 A·B·C 중 랜덤)
// }
import { ATTR_KEYS } from './data.js';

// 포지션별 기본 능력 성향 (임시 데이터 생성용)
const ARCH = {
  GK: { gkPos: 'A', reflex: 'A', diving: 'B', gkKick: 'B', jump: 'B', composure: 'B', mental: 'B' },
  CB: { stand: 'A', slide: 'B', intercept: 'B', marking: 'A', jump: 'A', strength: 'A', aggression: 'B', composure: 'B' },
  RB: { stand: 'B', slide: 'B', intercept: 'B', marking: 'B', speed: 'A', accel: 'B', stamina: 'A', crossing: 'B' },
  LB: { stand: 'B', slide: 'B', intercept: 'B', marking: 'B', speed: 'A', accel: 'B', stamina: 'A', crossing: 'B' },
  CDM: { stand: 'A', intercept: 'A', marking: 'B', groundPass: 'B', stamina: 'A', strength: 'B', vision: 'B' },
  CM: { groundPass: 'A', vision: 'B', lobPass: 'B', stamina: 'B', ballControl: 'B', longShot: 'B', composure: 'B' },
  CAM: { vision: 'A', groundPass: 'A', ballControl: 'A', dribbling: 'B', longShot: 'B', curve: 'B', agility: 'B' },
  LM: { crossing: 'A', speed: 'B', stamina: 'A', dribbling: 'B', groundPass: 'B' },
  RM: { crossing: 'A', speed: 'B', stamina: 'A', dribbling: 'B', groundPass: 'B' },
  LW: { dribbling: 'A', speed: 'A', accel: 'A', agility: 'B', crossing: 'B', finishing: 'B' },
  RW: { dribbling: 'A', speed: 'A', accel: 'A', agility: 'B', crossing: 'B', finishing: 'B' },
  ST: { finishing: 'A', shotPos: 'A', shotPower: 'B', volley: 'B', jump: 'B', strength: 'B', penalty: 'B' },
};

function mk(n, name, number, positions, profile, traits, tweaks = {}) {
  const base = ARCH[positions[0]];
  const attrs = {};
  // 결정적 의사난수 (명단이 매번 같도록)
  let s = n * 9301 + 49297;
  const rnd = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  for (const k of ATTR_KEYS) {
    const isGk = ['gkPos', 'reflex', 'diving', 'gkKick'].includes(k);
    if (positions[0] !== 'GK' && isGk) { attrs[k] = 'C'; continue; }
    if (base[k]) { attrs[k] = base[k]; continue; }
    const r = rnd();
    attrs[k] = r < 0.12 ? 'Z' : r < 0.45 ? 'C' : r < 0.9 ? 'B' : 'A';
  }
  Object.assign(attrs, tweaks);
  const [height, build, foot, weakFoot] = profile;
  return { id: 'p' + n, name, number, positions, height, build, foot, weakFoot, traits, attrs };
}

export const DEFAULT_ROSTER = [
  mk(1, '선수01', 1, ['GK'], ['A', '건장', '오른발', '미흡'], ['리더쉽']),
  mk(2, '선수02', 21, ['GK'], ['B', '보통', '오른발', '보통'], ['멘붕']),
  mk(3, '선수03', 4, ['CB'], ['A', '건장', '오른발', '보통'], ['근육맨']),
  mk(4, '선수04', 5, ['CB', 'CDM'], ['A', '보통', '왼발', '미흡'], ['아이언맨']),
  mk(5, '선수05', 15, ['CB'], ['B', '건장', '오른발', '미흡'], ['쿠크다스']),
  mk(6, '선수06', 2, ['RB', 'RM'], ['B', '마름', '오른발', '보통'], ['샵샵이']),
  mk(7, '선수07', 3, ['LB', 'LM'], ['C', '보통', '왼발', '보통'], ['투석기']),
  mk(8, '선수08', 6, ['CDM', 'CM'], ['B', '건장', '오른발', '보통'], ['보조배터리']),
  mk(9, '선수09', 8, ['CM', 'CAM'], ['B', '보통', '양발', '능숙'], ['몽골인']),
  mk(10, '선수10', 10, ['CAM', 'CM'], ['C', '마름', '왼발', '능숙'], ['몽골인', '멘붕']),
  mk(11, '선수11', 14, ['CM', 'CDM'], ['B', '보통', '오른발', '보통'], []),
  mk(12, '선수12', 11, ['LM', 'LW'], ['C', '마름', '왼발', '보통'], ['샵샵이']),
  mk(13, '선수13', 7, ['RW', 'RM'], ['B', '마름', '오른발', '미흡'], ['샵샵이', '쿠크다스']),
  mk(14, '선수14', 17, ['LW', 'ST'], ['C', '보통', '오른발', '보통'], []),
  mk(15, '선수15', 9, ['ST'], ['A', '건장', '오른발', '보통'], ['근육맨', '뻥축구러']),
  mk(16, '선수16', 19, ['ST', 'RW'], ['B', '보통', '양발', '능숙'], ['리더쉽']),
  mk(17, '선수17', 16, ['RM', 'RB'], ['B', '보통', '오른발', '미흡'], ['보조배터리']),
  mk(18, '선수18', 13, ['CB', 'RB'], ['B', '보통', '오른발', '보통'], ['아이언맨']),
];
