// ===== 중계 연출 2 : 정보 오버레이 + 해설 만담 =====
// 하이라이트 장면에는 절대 끼어들지 않고, 빨리감기 구간에만 가끔 등장한다.

// ---- 해설 만담 (선생님이 GM에서 수정 가능) ----
// {name} 선수 이름, {team} 팀 이름, {pos} 포지션
export const DEFAULT_BANTER = [
  '{name} 선수, 오늘 아침 훈련 중에 급똥이 마려워서 바지에 쌀 뻔했다는 후문이 있습니다. 다행히 지금은 컨디션 최상이라고 하네요!',
  '{name} 선수는 경기 전날 밤 긴장해서 잠을 설쳤다고 합니다. 그런데 움직임을 보니 전혀 그렇게 안 보이는데요?',
  '{name} 선수, 급식에 좋아하는 메뉴가 나오면 경기력이 두 배가 된다는 소문이 있습니다. 오늘 메뉴가 뭐였을까요?',
  '{name} 선수의 오늘 축구화, 새로 산 거라고 하는데요. 새 신발 효과가 나올지 지켜보시죠.',
  '아, {name} 선수! 경기 전 라커룸에서 "오늘은 내가 주인공"이라고 외쳤다고 합니다. 과연 그 말이 현실이 될까요?',
  '{team}의 {name} 선수, 취미가 혼자 프리킥 연습하기라고 하는데요. 그 성과를 오늘 볼 수 있을까요?',
  '{name} 선수는 경기 전에 꼭 오른발부터 경기장에 들어선다고 합니다. 축구선수들의 루틴, 참 다양하죠.',
  '중계석에서 보니 {name} 선수가 방금 하늘을 한번 쳐다봤는데요, 비가 올까 걱정하는 걸까요, 아니면 점심 메뉴 생각일까요?',
  '{name} 선수, 지난주 체육 시간에 넘어지고도 웃으며 일어나서 친구들 사이에서 "오뚝이"로 불린다고 합니다.',
  '{name} 선수의 응원 소리가 관중석에서 가장 크게 들리는데요, 오늘 응원단장이 따로 있는 것 같습니다!',
];
const TRAIT_BANTER = {
  '샵샵이': ['{name} 선수, 등굣길에 지각할 뻔한 날 교문까지 전력질주해서 기록을 세웠다는 전설이 있죠. 오늘도 빠릅니다!'],
  '근육맨': ['{name} 선수는 오늘 아침에도 팔굽혀펴기 100개로 하루를 시작했다고 합니다. 몸싸움에선 지지 않겠다는 각오네요.'],
  '리더쉽': ['{name} 선수가 계속 동료들에게 손짓하며 위치를 잡아주고 있습니다. 경기장 위의 감독이라는 별명이 괜히 붙은 게 아니죠.'],
  '멘붕': ['{name} 선수, 표정을 보니 오늘 멘탈 관리가 관건일 것 같은데요. 침착하게! 침착하게!'],
  '쿠크다스': ['{name} 선수는 몸 관리에 특히 신경 쓰는 선수입니다. 오늘은 부디 아프지 말고 끝까지 뛰어주길 바랍니다.'],
  '아이언맨': ['{name} 선수, 지금까지 다쳐서 빠진 적이 한 번도 없다고 하죠. 이름 그대로 아이언맨입니다!'],
  '뻥축구러': ['{name} 선수의 슈팅은 골대 뒤 그물을 찢을 기세인데요. 오늘 몇 번이나 시원하게 차 줄지 기대됩니다.'],
  '몽골인': ['{name} 선수, 시력이 좋아서 운동장 반대편 친구 얼굴도 알아본다는데요. 그래서 패스가 그렇게 정확한 걸까요?'],
  '투석기': ['{name} 선수의 스로인은 거의 코너킥 수준입니다. 공을 던질 때마다 관중석이 술렁이죠.'],
  '보조배터리': ['{name} 선수는 쉬는 시간에도 계속 뛰어다닌다고 하는데요. 체력이 도대체 어디서 나오는 걸까요?'],
  '강심장': ['{name} 선수는 큰 경기일수록 더 침착해진다고 합니다. 승부처에서 공을 맡기고 싶은 선수죠.'],
  '거미손': ['{name} 선수, 손이 골문을 다 덮을 것 같다는 평가를 받고 있는데요. 오늘도 거미손 기대합니다!'],
  '헤딩머신': ['{name} 선수는 공이 공중에 뜨면 눈빛이 달라집니다. 헤딩 경합, 쉽지 않을 거예요.'],
  '택배기사': ['{name} 선수의 크로스는 마치 택배처럼 정확하게 동료 머리 위에 배달되죠. 오늘도 배송 시작합니다!'],
  '진공청소기': ['{name} 선수 근처로 가면 공이 사라진다는 말이 있습니다. 중원의 진공청소기!'],
  '다혈질': ['{name} 선수, 승부욕이 정말 대단한데요. 다만 오늘은 카드 조심! 주심이 지켜보고 있습니다.'],
};

// ---- 승리 확률 (남은 시간 동안의 득점을 포아송 분포로 계산) ----
function poisson(l, k) { let p = Math.exp(-l); for (let i = 1; i <= k; i++) p *= l / i; return p; }
export function winProb(score, xg, minute, total = 90) {
  const rem = Math.max(0, total - minute) / 90;
  const played = Math.max(15, minute);
  const rate = i => Math.max(0.15, 0.5 * 1.3 + 0.5 * Math.min(3, xg[i] * 90 / played));
  const lh = rate(0) * rem, la = rate(1) * rem;
  let H = 0, D = 0, A = 0;
  for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
    const p = poisson(lh, i) * poisson(la, j);
    const d = score[0] + i - (score[1] + j);
    if (d > 0) H += p; else if (d < 0) A += p; else D += p;
  }
  const s = H + D + A || 1;
  return [H / s, D / s, A / s].map(x => Math.round(x * 100));
}

const pick = a => a[(Math.random() * a.length) | 0];

export class Showrunner {
  constructor(match, director, { overlays = true, banter = true, banterLines = null } = {}) {
    this.m = match; this.d = director; this.ovOn = overlays; this.bOn = banter;
    this.lines = (banterLines && banterLines.length ? banterLines : DEFAULT_BANTER);
    const now = performance.now();
    this.nextOv = now + 22000 + Math.random() * 8000;
    this.nextBanter = now + 38000 + Math.random() * 15000;
    this.banterCount = 0; this.ovIdx = (Math.random() * 3) | 0; this.used = new Set();
    this.ovUntil = 0;
  }
  calm() {
    const f = this.d.frameAt().f;
    return f.st === 'play' && !this.d.hl && this.m.mode !== 'goal';
  }
  // 반환: { overlay, banter } (없으면 null)
  tick() {
    const now = performance.now();
    const out = {};
    if (!this.calm()) {
      // 장면이 이어지면 조금 미룸
      if (now > this.nextOv - 2000) this.nextOv = Math.max(this.nextOv, now + 3000);
      if (now > this.nextBanter - 2000) this.nextBanter = Math.max(this.nextBanter, now + 4000);
      return out;
    }
    if (this.ovOn && now >= this.nextOv && now > this.ovUntil) {
      const ov = this.makeOverlay();
      if (ov) { out.overlay = ov; this.ovUntil = now + ov.dur; }
      this.nextOv = now + 30000 + Math.random() * 12000;
      if (this.nextBanter < now + 9000) this.nextBanter = now + 9000;
    } else if (this.bOn && now >= this.nextBanter && this.banterCount < 5 && now > this.ovUntil + 2000) {
      const b = this.makeBanter();
      if (b) { out.banter = b; this.banterCount++; }
      this.nextBanter = now + 55000 + Math.random() * 30000;
      if (this.nextOv < now + 9000) this.nextOv = now + 9000;
    }
    return out;
  }
  onPitch(side) { return this.m.onPitch(side).filter(p => p.onPitch); }
  makeOverlay() {
    const m = this.m, f = this.d.frameAt().f, st = this.d.stats();
    const minute = Math.floor(f.c / 60) + 1;
    const types = ['key', 'zones', 'winprob', 'ratings', 'xg', 'run', 'tired'];
    for (let tries = 0; tries < types.length; tries++) {
      const type = types[this.ovIdx++ % types.length];
      const base = { type, dur: 5800, min: minute };
      if (type === 'key') {
        const items = [0, 1].map(s => { const p = this.onPitch(s).sort((a, b) => b.rating - a.rating)[0]; return p && { side: s, id: p.id, name: p.name, rt: +p.rating.toFixed(1), note: [p.st.goals ? `⚽${p.st.goals}` : '', p.st.assists ? `🅰${p.st.assists}` : '', p.pos === 'GK' && p.st.saves ? `🧤${p.st.saves}` : ''].filter(Boolean).join(' ') }; }).filter(Boolean);
        if (items.length) return { ...base, items, focus: items.map(i => [i.side, i.id]) };
      } else if (type === 'ratings') {
        const items = [0, 1].map(s => this.onPitch(s).sort((a, b) => b.rating - a.rating).slice(0, 3).map(p => ({ side: s, name: p.name, rt: +p.rating.toFixed(1) })));
        return { ...base, items };
      } else if (type === 'zones') {
        const z = m.teams.map(t => { const s = t.zones[0] + t.zones[1] + t.zones[2] || 1; return t.zones.map(x => Math.round(x / s * 100)); });
        if (m.teams.every(t => t.zones[0] + t.zones[1] + t.zones[2] > 20)) return { ...base, z };
      } else if (type === 'xg') {
        if (minute > 12) return { ...base, xg: st.map(s => +(s.xg || 0).toFixed(2)), shots: st.map(s => s.shots), sot: st.map(s => s.sot), poss: st.map(s => s.poss) };
      } else if (type === 'winprob') {
        if (minute > 15 && minute < 82) return { ...base, wp: winProb(f.s, st.map(s => s.xg || 0), minute, f.pd >= 3 ? 120 : 90), score: f.s };
      } else if (type === 'run') {
        if (minute > 20) {
          const items = [0, 1].map(s => { const p = this.onPitch(s).filter(x => x.pos !== 'GK').sort((a, b) => b.dist - a.dist)[0]; return p && { side: s, id: p.id, name: p.name, km: +(p.dist / 1000 * 0.48).toFixed(1) }; }).filter(Boolean);
          return { ...base, items, focus: items.map(i => [i.side, i.id]) };
        }
      } else if (type === 'tired') {
        const items = [0, 1].map(s => { const p = this.onPitch(s).filter(x => x.pos !== 'GK').sort((a, b) => a.stamina / a.stMax - b.stamina / b.stMax)[0]; return p && { side: s, id: p.id, name: p.name, st: Math.round(p.stamina / p.stMax * 100) }; }).filter(i => i && i.st < 55);
        if (items.length) return { ...base, items, focus: items.map(i => [i.side, i.id]) };
      }
    }
    return null;
  }
  makeBanter() {
    const all = [0, 1].flatMap(s => this.onPitch(s).map(p => ({ s, p })));
    if (!all.length) return null;
    for (let tries = 0; tries < 8; tries++) {
      const { s, p } = pick(all);
      const tr = (p.traits || []).filter(t => TRAIT_BANTER[t]);
      const pool = [...this.lines, ...tr.flatMap(t => TRAIT_BANTER[t]), ...tr.flatMap(t => TRAIT_BANTER[t])];
      const line = pick(pool);
      const key = line + p.id;
      if (this.used.has(line)) continue;
      this.used.add(line);
      const text = '🎙 ' + line.replace(/\{name\}/g, p.name).replace(/\{team\}/g, this.m.teams[s].name).replace(/\{pos\}/g, p.pos || '');
      return { text, side: s, id: p.id };
    }
    return null;
  }
}
