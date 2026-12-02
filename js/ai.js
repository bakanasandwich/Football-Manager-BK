// ===== AI 감독 : 전술 선택 + 경기 중 운영 =====
import { FORMATIONS, STYLES, STYLE_KEYS, applyStyle, styleFit, DEFAULT_TACTIC, HIDDEN_CARDS } from './data.js';
import { autoLineup, posRating } from './engine.js';
import { positionFit } from './data.js';

// 난이도별 AI 팀 능력 배율 (레벨이 오를수록 '투지'가 강해짐)
export const AI_BONUS = { 1: 0.95, 2: 1.0, 3: 1.03, 4: 1.06, 5: 1.1 };
export const AI_LEVELS = [
  { key: 1, name: '루키', desc: '전술도 배치도 대충대충. 몸풀기 상대!', icon: '🐣' },
  { key: 2, name: '아마추어', desc: '무난한 전술을 쓰는 평범한 감독.', icon: '⚽' },
  { key: 3, name: '프로', desc: '선수 장점에 맞는 전술을 고르고 경기 운영도 한다.', icon: '🧢' },
  { key: 4, name: '명장', desc: '당신의 전술을 읽고 상성을 노린다!', icon: '🧠' },
  { key: 5, name: '레전드', desc: '상성 + 세부 전술 카운터 + 선수들의 투지까지. 이길 수 있을까?', icon: '👑' },
];

const COMMON = ['4-4-2', '4-3-3', '4-2-3-1', '3-5-2', '4-1-4-1', '5-3-2', '4-4-2 다이아몬드', '3-4-3'];
const pick = (a, rng) => a[(rng() * a.length) | 0];

function lineupFor(roster, formation) { return autoLineup(roster, formation); }
function fitOf(roster, formation, lineup, style) {
  const slots = FORMATIONS[formation];
  return styleFit(style, lineup.map((id, i) => ({ pos: slots[i].pos, player: roster.find(p => p.id === id) })));
}

// 상대(사용자) 세부 전술을 보고 카운터
function counterDetails(t, opp) {
  if (!opp) return t;
  t = { ...t };
  if (opp.line === 'high' || opp.line === 'vhigh') { t.passing = 'space'; t.final = 'early'; }
  if (opp.line === 'low' || opp.line === 'vlow') { t.final = Math.random() < 0.5 ? 'high' : 'shoot'; }
  if (opp.press === 'strong') { t.passing = t.passing === 'space' ? 'space' : 'long'; if (t.buildup === 'back') t.buildup = 'mixed'; }
  if (opp.dwidth === 'narrow') t.buildup = 'flanks';
  if (opp.dwidth === 'wide') t.buildup = 'center';
  if (opp.marking === 'man') t.tempo = 'fast';
  if (opp.marking === 'zonal' && t.final !== 'shoot') t.final = 'low';
  if (opp.passing === 'long' || opp.passing === 'space') { if (t.line === 'high' || t.line === 'vhigh') t.line = 'mid'; t.trap = 'off'; }
  if (opp.final === 'setpiece') t.tackle = 'careful';
  if (opp.buildup === 'back' || opp.passing === 'short') t.press = 'strong';
  return t;
}

// level 1~5, oppSetup: 사용자의 셋업(4·5단계에서 읽음)
export function makeAISetup(roster, level = 2, oppSetup = null, rng = Math.random) {
  let formation = pick(COMMON, rng), style, tactic;
  if (level <= 2) {
    style = pick(STYLE_KEYS, rng);
  } else {
    // 선수 궁합이 좋은 유형 (4·5단계는 상대에게 강한 유형 우선)
    const oppStyle = oppSetup && oppSetup.tactic ? oppSetup.tactic.style : null;
    const cands = STYLE_KEYS.filter(k => k !== 'balance');
    const scored = [];
    for (const f of COMMON) {
      const { lineup } = lineupFor(roster, f);
      for (const k of cands) {
        const edge = level >= 4 && oppStyle ? (STYLES[k].strong.includes(oppStyle) ? 1 : 0) - (STYLES[oppStyle] && STYLES[oppStyle].strong.includes(k) ? 1 : 0) : 0;
        scored.push({ v: fitOf(roster, f, lineup, k) + 0.12 * edge + rng() * 0.1, k, f });
      }
    }
    scored.sort((a, b) => b.v - a.v);
    // 3단계: 상위 유형 중 랜덤 (팀마다 다양하게), 4·5단계: 최선
    const uniq = []; for (const x of scored) if (!uniq.some(u => u.k === x.k)) uniq.push(x);
    const ch = level === 3 ? uniq[(rng() * Math.min(4, uniq.length)) | 0] : uniq[0];
    style = ch.k; formation = ch.f;
  }
  tactic = applyStyle(style);
  if (level >= 4) tactic = counterDetails(tactic, oppSetup && oppSetup.tactic);
  let { lineup, bench } = lineupFor(roster, formation);
  if (level === 1) {
    // 루키: 몇 명을 엉뚱한 자리에
    for (let k = 0; k < 3; k++) { const a = 1 + ((rng() * 10) | 0), b = 1 + ((rng() * 10) | 0); [lineup[a], lineup[b]] = [lineup[b], lineup[a]]; }
  }
  const sorted = lineup.slice().filter(Boolean).map(id => roster.find(p => p.id === id));
  const best = attr => sorted.slice().sort((a, b) => ((b.attrs || {})[attr] || 'C').localeCompare((a.attrs || {})[attr] || 'C') * -1)[0];
  return {
    formation, slots: null, lineup, bench, captain: lineup[0],
    pk: level >= 3 ? (best('penalty') || {}).id : null, fk: level >= 3 ? (best('freeKick') || {}).id : null, corner: level >= 3 ? (best('crossing') || {}).id : null,
    tactic,
  };
}

// 경기 중 AI 운영: 교체·명장병 카드·하프타임 조정. 러너가 1초마다 호출
export function aiManage(match, side, level = 3) {
  const t = match.teams[side], o = match.teams[1 - side];
  const min = match.clockSec() / 60;
  if (match.state !== 'play' && match.state !== 'halftime') return;
  const ps = match.onPitch(side);
  // 교체: 지친 선수 (2단계 이상)
  if (level >= 2 && min > 55 && t.subsUsed < 5 && !t.pendingSubs.length && (t.windowsUsed < 3 || match.state === 'halftime')) {
    const tired = ps.filter(p => p.pos !== 'GK' && (p.stamina / p.stMax < 0.45 || p.yellow && min > 70)).sort((a, b) => a.stamina - b.stamina)[0];
    if (tired) {
      const slotPos = t.slots[tired.slot].pos;
      const cand = t.bench.map(k => match.players[k]).filter(c => !t.subbedOff.has(c.key) && !c.injured && !c.red)
        .sort((a, b) => positionFit(b.rp, slotPos) * posRating(b.rp, slotPos) - positionFit(a.rp, slotPos) * posRating(a.rp, slotPos))[0];
      if (cand && positionFit(cand.rp, slotPos) >= 0.8) match.requestSub(side, tired.key, cand.id);
    }
  }
  // 하프타임 한마디
  if (match.state === 'halftime' && level >= 2 && t.talks && t.talks.ht === 0) {
    const diff = t.score - o.score;
    match.teamTalk(side, diff < 0 ? 'scold' : 'enc', diff < 0 ? 'wake' : diff === 0 ? 'change' : 'keep');
  }
  // 명장병 카드
  if (!t.hiddenUsed && level >= 2) {
    const diff = t.score - o.score;
    const when = (min > 62 && diff < 0) || min > 75 || (level >= 4 && min > 50 && diff <= 0);
    if (when) {
      const card = t.hiddenCard;
      let player = null;
      if (HIDDEN_CARDS[card] && HIDDEN_CARDS[card].needPlayer) player = ps.filter(p => p.pos === 'ST' || p.pos === 'CAM' || p.pos === 'LW' || p.pos === 'RW')[0] || ps[ps.length - 1];
      match.useHidden(side, card, player && player.id);
    }
  }
  // 지고 있으면 공격적으로 (3단계 이상, 70분 이후 1회)
  if (level >= 3 && min > 70 && !t._aiPush && t.score < o.score) {
    t._aiPush = true;
    match.command(side, { type: 'tactic', tactic: { tempo: 'fast', final: 'shoot', fbrun: 'high', line: t.tactic.line === 'vlow' ? 'low' : t.tactic.line } });
  }
  // 이기고 있으면 잠그기 (4단계 이상)
  if (level >= 4 && min > 78 && !t._aiLock && t.score > o.score) {
    t._aiLock = true;
    match.command(side, { type: 'tactic', tactic: { tempo: 'slow', press: 'own', line: 'low', fbrun: 'low' } });
  }
}
