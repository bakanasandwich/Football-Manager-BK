// ===== Football Manager BK : 경기 엔진 =====
// 순수 로직 (DOM 없음). GM이 모든 경기를 시뮬레이션하고 결과 프레임을 학생에게 전송한다.
import { FORMATIONS, GRADE_RANGE, GRADE_CAP, positionFit, ATTR_KEYS, DEFAULT_TACTIC, STYLES, styleEdge, validSlots, counterScore, styleFit, HIDDEN_CARDS, HIDDEN_KEYS, WEATHER, rollWeather, TEAM_TALKS, TALK_LIMIT } from './data.js';

export const PITCH_L = 105, PITCH_W = 68;
const L = PITCH_L, W = PITCH_W, DT = 0.25;
const GOAL_HALF = 3.66, BOX_U = 88.5, BOX_HALF = 20.16;
const PHYS = new Set(['speed', 'accel', 'jump', 'stamina', 'strength', 'aggression']);
const GK_ATTRS = new Set(['gkPos', 'reflex', 'diving', 'gkKick']);
const DEF_ATTRS = new Set(['slide', 'stand', 'intercept', 'marking', 'gkPos', 'reflex', 'diving']);

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const hyp = (a, b) => Math.sqrt(a * a + b * b);
const sig = x => 1 / (1 + Math.exp(-x));

// ---- 복합 능력 (능력치끼리 서로 영향을 주는 구조) ----
const COMP = {
  shortPass: { groundPass: .5, vision: .25, composure: .1, ballControl: .15 },
  longPass: { lobPass: .5, vision: .25, curve: .15, shotPower: .1 },
  through: { vision: .45, groundPass: .35, curve: .2 },
  cross: { crossing: .6, curve: .25, vision: .15 },
  dribble: { dribbling: .35, ballControl: .25, agility: .15, balance: .15, reaction: .1 },
  finish: { finishing: .5, shotPos: .2, composure: .2, curve: .1 },
  longShot: { longShot: .5, shotPower: .3, curve: .2 },
  header: { jump: .4, shotPos: .3, finishing: .2, strength: .1 },
  volley: { volley: .5, finishing: .25, balance: .15, composure: .1 },
  tackle: { stand: .4, marking: .3, reaction: .15, strength: .15 },
  slide: { slide: .5, reaction: .2, accel: .15, aggression: .15 },
  intercept: { intercept: .5, vision: .2, reaction: .2, agility: .1 },
  aerialDef: { jump: .4, marking: .3, strength: .2, reaction: .1 },
  duel: { strength: .5, balance: .25, aggression: .25 },
  pace: { speed: .6, accel: .4 },
  shotStop: { reflex: .4, diving: .35, gkPos: .25 },
  gkKick: { gkKick: .6, vision: .2, groundPass: .2 },
  claim: { gkPos: .45, jump: .3, reaction: .25 },
  pk: { penalty: .6, composure: .3, finishing: .1 },
  fk: { freeKick: .5, curve: .3, shotPower: .2 },
  control: { ballControl: .5, reaction: .25, balance: .25 },
};

const HEIGHT_B = { A: 0.8, B: 0, C: -0.8 };
const BUILD_B = { '건장': 0.7, '보통': 0, '마름': -0.7 };
const WEAK_PEN = { '능숙': 0.3, '보통': 1.0, '미흡': 2.0 };

// 포지션별 대략적인 능력 평가 (자동 라인업 / 표시용)
const POS_KEYS = {
  GK: ['gkPos', 'reflex', 'diving', 'gkKick'],
  CB: ['stand', 'marking', 'intercept', 'jump', 'strength', 'slide'],
  RB: ['stand', 'marking', 'speed', 'stamina', 'crossing', 'intercept'],
  LB: ['stand', 'marking', 'speed', 'stamina', 'crossing', 'intercept'],
  CDM: ['intercept', 'stand', 'groundPass', 'stamina', 'strength', 'vision'],
  CM: ['groundPass', 'vision', 'stamina', 'ballControl', 'lobPass', 'intercept'],
  CAM: ['vision', 'groundPass', 'ballControl', 'dribbling', 'longShot', 'finishing'],
  LM: ['crossing', 'speed', 'stamina', 'dribbling', 'groundPass'],
  RM: ['crossing', 'speed', 'stamina', 'dribbling', 'groundPass'],
  LW: ['dribbling', 'speed', 'accel', 'crossing', 'finishing', 'agility'],
  RW: ['dribbling', 'speed', 'accel', 'crossing', 'finishing', 'agility'],
  ST: ['finishing', 'shotPos', 'shotPower', 'strength', 'jump', 'speed'],
};
const GRADE_AVG = { A: 6.5, B: 4.5, C: 2, Z: 4.2 };
export function posRating(p, pos) {
  const ks = POS_KEYS[pos] || POS_KEYS.CM;
  let s = 0; for (const k of ks) s += GRADE_AVG[(p.attrs || {})[k] || 'C'] || 2;
  return s / ks.length;
}
export function overall(p) { return posRating(p, (p.positions || ['CM'])[0]); }

// 팀 전술 → 엔진 내부 파라미터
export function tacticParams(t) {
  const st = STYLES[t.style] || STYLES.balance;
  const tp = {
    style: t.style, ment: st.ment,
    counter: ['counter', 'catenaccio', 'bus'].includes(t.style),
    cpress: t.style === 'gegen',
    lineBase: { vhigh: 47, high: 41, mid: 33, low: 22, vlow: 15 }[t.line] || 33,
    press: t.press, trap: t.trap === 'on',
    dwf: { wide: 0.8, normal: 0.68, narrow: 0.56 }[t.dwidth] || 0.68,
    defStretch: { wide: 0.9, normal: 0.75, narrow: 0.6 }[t.compact] || 0.75,
    attStretch: { wide: 1.25, normal: 1.12, narrow: 1.0 }[t.compact] || 1.12,
    focus: t.buildup || 'mixed',
    attWf: { flanks: 1.0, center: 0.72, back: 0.86, mixed: 0.88 }[t.buildup] || 0.88,
    passing: t.passing, tempo: t.tempo, final: t.final, fk: t.fk, ck: t.ck, marking: t.marking, tackle: t.tackle,
    fbDu: { high: 15, normal: 7, low: 2 }[t.fbrun] ?? 7,
    drain: 1,
  };
  if (t.line === 'low' || t.line === 'vlow') tp.defStretch = Math.min(tp.defStretch, t.line === 'vlow' ? 0.55 : 0.62);
  if (t.press === 'strong') tp.drain *= 1.18;
  if (tp.cpress) tp.drain *= 1.25;
  if (t.style === 'total') tp.drain *= 1.04;
  if (t.marking === 'man') tp.drain *= 1.06;
  if (t.tempo === 'fast') tp.drain *= 1.08;
  if (t.style === 'bus') tp.lineBase = Math.min(tp.lineBase, 15);
  return tp;
}

export function autoLineup(roster, formation) {
  const slots = Array.isArray(formation) ? formation : (FORMATIONS[formation] || FORMATIONS['4-4-2']);
  const used = new Set(); const lineup = [];
  const order = slots.map((s, i) => i).sort((a, b) => (slots[a].pos === 'GK' ? -1 : 0) - (slots[b].pos === 'GK' ? -1 : 0));
  const res = new Array(slots.length).fill(null);
  for (const i of order) {
    let best = null, bv = -1;
    for (const p of roster) {
      if (used.has(p.id)) continue;
      const v = positionFit(p, slots[i].pos) * posRating(p, slots[i].pos);
      if (v > bv) { bv = v; best = p; }
    }
    if (best) { used.add(best.id); res[i] = best.id; }
  }
  lineup.push(...res);
  const bench = roster.filter(p => !used.has(p.id)).map(p => p.id).slice(0, 7);
  return { lineup, bench };
}

// ===================================================================
export class Match {
  constructor(cfg) {
    this.cfg = cfg;
    this.seed = cfg.seed || (Math.random() * 1e9) | 0;
    this.rng = mulberry32(this.seed);
    this.knockout = !!cfg.knockout;
    this.extraTime = cfg.extraTime !== false;
    this.roster = cfg.roster;
    this.rosterMap = Object.fromEntries(cfg.roster.map(p => [p.id, p]));
    this.events = [];
    this.scheduled = [];
    this.players = {};
    this.teams = [this._mkTeam(0, cfg.home), this._mkTeam(1, cfg.away)];
    this.cpressUntil = [-1, -1];
    for (const [i, c] of [cfg.home, cfg.away].entries()) this.teams[i].hiddenCard = HIDDEN_CARDS[c.hidden] ? c.hidden : HIDDEN_KEYS[(this.rng() * HIDDEN_KEYS.length) | 0];
    this._retac();
    this.period = 1; this.clock = 0; this.added = null; this.totalTime = 0;
    this.state = 'play';         // play | halftime | et_break | pens | finished
    this.mode = 'restart';       // play | restart | goal
    this.ball = { x: L / 2, y: W / 2, z: 0, owner: null, flight: null, vx: 0, vy: 0, lastTouch: 0 };
    this.restart = null;
    this.offsideMiss = null;     // VAR 검토용 : 놓친 오프사이드
    this.posTicks = [0, 0];
    this.nextFluct = 300;
    this.pens = null;
    this.counterUntil = [-1, -1];
    this.lastPasser = null;
    this.stopCount = { goals: 0, subs: 0, inj: 0, var: 0, cards: 0 };
    this.dbg = {};
    this.hist = []; this.replays = {}; this.hl = []; this.poss = null;
    this._setDirs();
    this._kickoff(0, true);
    this.weather = WEATHER[cfg.weather] ? cfg.weather : cfg.weather === 'random' ? rollWeather(this.rng) : 'clear';
    this._ev('kickoff', `${this.teams[0].name} vs ${this.teams[1].name}, 경기 시작!`, -1);
    if (this.weather !== 'clear') { const W = WEATHER[this.weather]; this._ev('weather', `${W.icon} 오늘의 날씨: ${W.name} — ${W.desc}`, -1); }
  }

  // ---------- 초기화 ----------
  _mkTeam(side, c) {
    const custom = c.formation === '커스텀' && validSlots(c.slots);
    const formation = custom ? '커스텀' : FORMATIONS[c.formation] ? c.formation : '4-4-2';
    const t = {
      side, name: c.name || (side ? '원정' : '홈'), color: c.color || (side ? '#1e88e5' : '#e53935'), color2: c.color2 || '#fff',
      formation, slots: (custom ? c.slots : FORMATIONS[formation]).map(s => ({ pos: s.pos, du: s.du, v: s.v })), tactic: { ...DEFAULT_TACTIC, ...(c.tactic || {}) },
      lineup: [], bench: [], subsUsed: 0, windowsUsed: 0, subbedOff: new Set(), score: 0, dir: 1,
      hiddenUsed: false, effects: [], pendingSubs: [], pens: [], talks: { play: 0, ht: 0 }, tacAt: -999,
      stats: { shots: 0, sot: 0, passes: 0, passOk: 0, fouls: 0, corners: 0, offsides: 0, yc: 0, rc: 0, saves: 0, tackles: 0, xg: 0 },
      zones: [0, 0, 0],
      captain: c.captain, takers: { pk: c.pk, fk: c.fk, corner: c.corner },
    };
    const ids = c.lineup || [];
    const benchIds = (c.bench || []).filter(id => this.rosterMap[id] && !ids.includes(id)).slice(0, 7);
    t.slots.forEach((s, i) => {
      const id = ids[i];
      const p = id && this.rosterMap[id] ? this._mkPlayer(side, this.rosterMap[id], i, s.pos) : null;
      t.lineup.push(p ? p.key : null);
    });
    for (const id of benchIds) { const p = this._mkPlayer(side, this.rosterMap[id], -1, null); t.bench.push(p.key); }
    return t;
  }

  _mkPlayer(side, rp, slot, pos) {
    const grades = {}, cur = {};
    for (const k of ATTR_KEYS) {
      let g = (rp.attrs || {})[k] || 'C';
      if (g === 'Z') g = ['A', 'B', 'C'][(this.rng() * 3) | 0];
      if (!GRADE_RANGE[g]) g = 'C';
      grades[k] = g;
      const [lo, hi] = GRADE_RANGE[g]; cur[k] = lo + ((this.rng() * (hi - lo + 1)) | 0);
    }
    const traits = rp.traits || [];
    const max = traits.includes('보조배터리') ? 115 : 100;
    const pl = {
      key: side + ':' + rp.id, id: rp.id, side, name: rp.name, number: rp.number, rp, traits, grades, cur,
      slot, pos, fit: pos ? positionFit(rp, pos) : 1, x: 0, y: 0, tx: 0, ty: 0,
      stamina: max, stMax: max, mental: 100, yellow: 0, red: false, injured: false, hampered: false, onPitch: slot >= 0,
      cool: 0, runT: 0, runCool: 2 + this.rng() * 4, boosts: [], rating: 6.0, dist: 0,
      st: { goals: 0, assists: 0, shots: 0, passes: 0, passOk: 0, tackles: 0, saves: 0 },
    };
    this.players[pl.key] = pl;
    return pl;
  }

  _retac() {
    for (const t of this.teams) t.tp = tacticParams(t.tactic);
    for (const t of this.teams) {
      const o = this.teams[1 - t.side];
      t.edge = styleEdge(t.tactic.style, o.tactic.style);
      t.detail = Math.max(-3, Math.min(3, counterScore(t.tactic, o.tactic).score));
      t.fit = styleFit(t.tactic.style, t.lineup.map((k, i) => ({ pos: t.slots[i] && t.slots[i].pos, player: k && this.players[k].onPitch ? this.players[k].rp : null })));
      // 전술 보정 배율 : 유형 상성 ±2%, 세부 전술 상성 최대 ±4.5%, 선수-전술 궁합 ±3%
      t.tmul = (1 + 0.02 * t.edge + 0.015 * t.detail + 0.06 * (t.fit - 0.5)) * (t.bonus || 1);
    }
  }

  _setDirs() {
    const flip = this.period === 2 || this.period === 4;
    this.teams[0].dir = flip ? -1 : 1; this.teams[1].dir = flip ? 1 : -1;
  }

  // ---------- 좌표 ----------
  tc(team, x, y) { return team.dir === 1 ? { u: x, v: y } : { u: L - x, v: W - y }; }
  wc(team, u, v) { return team.dir === 1 ? { x: u, y: v } : { x: L - u, y: W - v }; }
  pu(pl) { return this.teams[pl.side].dir === 1 ? pl.x : L - pl.x; }
  pv(pl) { return this.teams[pl.side].dir === 1 ? pl.y : W - pl.y; }

  onPitch(side) { return this.teams[side].lineup.map(k => k && this.players[k]).filter(p => p && p.onPitch); }
  allOn() { return [...this.onPitch(0), ...this.onPitch(1)]; }
  gk(side) {
    const t = this.teams[side];
    const i = t.slots.findIndex(s => s.pos === 'GK');
    const k = i >= 0 ? t.lineup[i] : null;
    return k ? this.players[k] : null;
  }

  // ---------- 능력치 ----------
  cond(pl) {
    const s = (pl.stamina / pl.stMax) * 100, m = pl.mental;
    const sf = s >= 60 ? 1 - (100 - s) * 0.001 : 0.96 - (60 - s) * 0.008;
    const mf = m >= 50 ? 1 - (100 - m) * 0.0012 : 0.94 - (50 - m) * 0.006;
    return sf * mf * (pl.hampered ? 0.85 : 1);
  }
  val(pl, k) {
    const g = pl.grades[k];
    let b = 0;
    const tr = pl.traits;
    if ((k === 'speed' || k === 'accel') && tr.includes('샵샵이')) b += 1;
    if ((k === 'intercept' || k === 'stand') && tr.includes('진공청소기')) b += 1;
    if (k === 'jump' && tr.includes('헤딩머신')) b += 1;
    if ((k === 'crossing' || k === 'lobPass') && tr.includes('택배기사')) b += 1;
    if (k === 'aggression' && tr.includes('다혈질')) b += 1;
    if (k === 'composure' && tr.includes('강심장')) b += 1;
    for (const e of pl.boosts) if (e.until > this.totalTime && (!e.attrs || e.attrs.has(k))) b += e.amt;
    for (const e of this.teams[pl.side].effects) if (e.until > this.totalTime && (!e.attrs || e.attrs.has(k)) && (!e.pos || e.pos.includes(pl.pos))) b += e.amt;
    let v = Math.max(1, Math.min(pl.cur[k] + b, GRADE_CAP[g]));
    if (!PHYS.has(k)) v *= (GK_ATTRS.has(k) && pl.pos === 'GK') ? 1 : pl.fit;
    return v * this.cond(pl) * this.teams[pl.side].tmul;
  }
  comp(pl, name) {
    const w = COMP[name]; let s = 0;
    for (const k in w) s += w[k] * this.val(pl, k);
    if (name === 'header' || name === 'aerialDef' || name === 'claim') s += HEIGHT_B[pl.rp.height] || 0;
    if (name === 'header' || name === 'aerialDef') s += pl.traits.includes('헤딩머신') ? 0.8 : 0;
    if (name === 'duel') s += (BUILD_B[pl.rp.build] || 0) + (pl.traits.includes('근육맨') ? 1.2 : 0);
    if (name === 'longShot' && pl.traits.includes('뻥축구러')) s += 0.9;
    if (name === 'shotStop' && pl.traits.includes('거미손')) s += 0.7;
    return s;
  }
  maxSpeed(pl) { return (5.4 + 0.38 * this.comp(pl, 'pace')) * (0.75 + 0.25 * Math.min(1, (pl.stamina / pl.stMax) / 0.5)) * (this.weather === 'snow' ? 0.92 : 1); }

  // ---------- 이벤트 ----------
  minuteLabel() {
    const base = [0, 0, 45, 90, 105][this.period];
    const len = this.period <= 2 ? 45 : 15;
    const m = Math.floor(this.clock / 60);
    if (m >= len) return `${base + len}+${m - len + 1}'`;
    return `${base + m + 1}'`;
  }
  _ev(type, text, side, extra = {}) {
    this.events.push({ i: this.events.length, type, text, side, min: this.minuteLabel(), t: this.totalTime, ...extra });
    const big = extra.big;
    const M = {
      goal: [-14, 5, 10, '⚽ 골 장면'], var: [-2, 3, 8, '📺 VAR'], red: [-8, 3, 8, '🟥 퇴장'], post: [-10, 3, 7, '🥅 골대!'],
      save: big ? [-10, 3, 6, '🧤 슈퍼 세이브'] : [-8, 2, 4, '🧤 선방'], chance: [-10, 3, 6, '😱 결정적 찬스'], miss: [-8, 2, 4, '😮 아까운 슈팅'],
      block: [-6, 2, 4, '🛡 몸을 던진 수비'], wrongcall: [-6, 3, 6, '😮 오심 논란'], hidden: [-1, 3, 5, '🃏 명장병'], yellow: [-5, 2, 3, '🟨 경고'],
      injury: big ? [-4, 2, 3, '🚑 부상'] : null, penkick: [-1, 3, 9, '🎯 승부차기'], pens: [0, 2, 9, '🎯 승부차기'],
      tackle: [-5, 2, 3, '🛡 나이스 수비'], dribble: [-6, 2, 3, '🔥 돌파'], duel: [-4, 2, 3, '💪 몸싸움'],
      foul: big ? [-8, 3, 8, '🎯 페널티킥'] : null, kickoff: [0, 3, 5, '▶ 킥오프'], period: [0, 3, 5, '▶ 킥오프'],
      halftime: [-3, 2, 6, '⏸ 전반 종료'], fulltime: [-3, 3, 6, '🏁 경기 종료'], fk: [-1, 4, 4, '🎯 프리킥'], throw: [-1, 5, 3, '💪 롱 스로인'],
    }[type];
    if (M) this.mark(M[0], M[1], M[2], M[3]);
  }
  // 하이라이트 구간 표시 (중계 연출용): 지금 기준 a초 전 ~ b초 후
  mark(a, b, imp, label) {
    const t0 = Math.max(0, this.totalTime + a), t1 = this.totalTime + b;
    const last = this.hl[this.hl.length - 1];
    if (last && t0 <= last.t1 + 1.5 && imp === last.imp) { last.t1 = Math.max(last.t1, t1); return; }
    this.hl.push({ t0, t1, imp, label });
    if (this.hl.length > 400) this.hl.splice(0, 100);
  }
  _sched(delay, fn) { this.scheduled.push({ at: this.totalTime + delay, fn }); }
  rate(pl, d) { if (pl) pl.rating = clamp(pl.rating + d, 3, 10); }
  shock(side, amt, except) {
    const ps = this.onPitch(side);
    const leader = ps.some(p => p.traits.includes('리더쉽'));
    for (const p of ps) {
      let a = amt;
      if (amt < 0) {
        a *= 1.25 - 0.06 * p.cur.mental;
        if (leader) a *= 0.6;
        if (p.traits.includes('리더쉽')) a *= 0.5;
        if (p.traits.includes('멘붕')) a *= 1.5;
      }
      if (p !== except) p.mental = clamp(p.mental + a, 0, 100);
    }
  }
  pshock(pl, amt) {
    if (!pl) return;
    let a = amt;
    if (amt < 0) {
      a *= 1.25 - 0.06 * pl.cur.mental;
      if (pl.traits.includes('리더쉽')) a *= 0.5;
      if (pl.traits.includes('멘붕')) a *= 1.6;
    }
    pl.mental = clamp(pl.mental + a, 0, 100);
  }

  // ---------- 명령 (학생 조작) ----------
  command(side, cmd) {
    const t = this.teams[side];
    if (this.state === 'finished' || this.state === 'pens') return { ok: false, msg: '지금은 바꿀 수 없어요.' };
    if (cmd.type === 'tactic') {
      const before = t.tactic.style;
      t.tacAt = this.totalTime;
      t.tactic = { ...DEFAULT_TACTIC, ...t.tactic, ...cmd.tactic };
      this._retac();
      if (cmd.tactic.style && cmd.tactic.style !== before) this._ev('tactic', `📋 ${t.name}, 전술 유형을 '${(STYLES[t.tactic.style] || {}).name}'(으)로 바꿉니다!`, side);
      return { ok: true };
    }
    if (cmd.type === 'formation') {
      const custom = cmd.formation === '커스텀' && validSlots(cmd.slots);
      if (!FORMATIONS[cmd.formation] && !custom) return { ok: false };
      // 현재 출전 선수 순서를 유지한 채 새 포메이션 슬롯에 배치
      t.formation = cmd.formation;
      const old = t.lineup.slice();
      const order = cmd.order && cmd.order.length === 11 ? cmd.order.map(id => old.find(k => k && this.players[k].id === id) || null) : old;
      t.slots = (custom ? cmd.slots : FORMATIONS[cmd.formation]).map(s => ({ pos: s.pos, du: s.du, v: s.v }));
      t.lineup = order.slice(0, 11);
      t.lineup.forEach((k, i) => { if (k) { const p = this.players[k]; p.slot = i; p.pos = t.slots[i].pos; p.fit = positionFit(p.rp, p.pos); } });
      this._retac();
      this._ev('tactic', `${t.name}, 포메이션을 ${cmd.formation}(으)로 변경합니다.`, side);
      return { ok: true };
    }
    if (cmd.type === 'swap') {
      const a = t.lineup.indexOf(side + ':' + cmd.a), b = t.lineup.indexOf(side + ':' + cmd.b);
      if (a < 0 || b < 0) return { ok: false };
      [t.lineup[a], t.lineup[b]] = [t.lineup[b], t.lineup[a]];
      for (const i of [a, b]) { const p = this.players[t.lineup[i]]; p.slot = i; p.pos = t.slots[i].pos; p.fit = positionFit(p.rp, p.pos); }
      return { ok: true };
    }
    if (cmd.type === 'sub') return this.requestSub(side, side + ':' + cmd.out, cmd.in);
    if (cmd.type === 'hidden') return this.useHidden(side, cmd.card, cmd.player);
    if (cmd.type === 'talk') return this.teamTalk(side, cmd.kind, cmd.opt, cmd.text);
    return { ok: false };
  }

  requestSub(side, outKey, inId, auto = false) {
    const t = this.teams[side];
    const inKey = side + ':' + inId;
    const half = this.state === 'halftime' || this.state === 'et_break';
    const pending = t.pendingSubs.length;
    if (t.subsUsed + pending >= 5) return { ok: false, msg: '교체 카드 5장을 모두 사용했어요.' };
    if (!half && pending === 0 && t.windowsUsed >= 3) return { ok: false, msg: '교체 기회(3번)를 모두 사용했어요. 하프타임에는 가능해요.' };
    if (!t.bench.includes(inKey) || t.pendingSubs.some(s => s.inKey === inKey)) return { ok: false, msg: '벤치에 있는 선수가 아니에요.' };
    if (t.subbedOff.has(inKey)) return { ok: false, msg: '이미 교체되어 나간 선수예요.' };
    const outP = this.players[outKey];
    if (!outP || !outP.onPitch || t.pendingSubs.some(s => s.outKey === outKey)) return { ok: false, msg: '경기장에 있는 선수가 아니에요.' };
    t.pendingSubs.push({ outKey, inKey, auto });
    if (half || this.mode === 'restart' || this.mode === 'goal') this._applySubs(side, half);
    return { ok: true, msg: half ? '교체 완료!' : '다음 경기 중단 때 교체됩니다.' };
  }

  _applySubs(side, half) {
    const t = this.teams[side];
    if (!t.pendingSubs.length) return;
    if (!half) t.windowsUsed++;
    for (const s of t.pendingSubs) {
      const o = this.players[s.outKey], n = this.players[s.inKey];
      if (!o || !o.onPitch) continue;
      const i = t.lineup.indexOf(s.outKey);
      if (i < 0) continue;
      t.lineup[i] = s.inKey; t.bench = t.bench.filter(k => k !== s.inKey); t.bench.push(s.outKey);
      t.subbedOff.add(s.outKey);
      o.onPitch = false; o.slot = -1;
      n.onPitch = true; n.slot = i; n.pos = t.slots[i].pos; n.fit = positionFit(n.rp, n.pos);
      n.x = o.x; n.y = o.y < W / 2 ? 0 : W; n.x = L / 2 + (side ? 3 : -3); n.y = W + 1;
      t.subsUsed++; this.stopCount.subs++;
      this._ev('sub', `🔁 교체 (${t.name}) : ${o.name} OUT ➜ ${n.name} IN${s.auto ? ' (부상 교체)' : ''}`, side);
    }
    t.pendingSubs = [];
    this._retac();
  }

  // ---------- 감독 한마디 ----------
  // kind: 'enc' | 'scold', opt: 옵션 키 또는 'custom', text: 직접 입력
  teamTalk(side, kind, opt, text) {
    const t = this.teams[side], o = this.teams[1 - side];
    const ht = this.state === 'halftime' || this.state === 'et_break';
    if (this.state !== 'play' && !ht) return { ok: false, msg: '지금은 말할 수 없어요.' };
    const slot = ht ? 'ht' : 'play';
    if (t.talks[slot] >= TALK_LIMIT[slot]) return { ok: false, msg: ht ? '하프타임 한마디는 이미 했어요.' : '경기 중 한마디는 두 번까지만 할 수 있어요.' };
    const K = TEAM_TALKS[kind]; if (!K) return { ok: false };
    const o2 = K.opts.find(x => x.k === opt);
    const line = String(text || (o2 && o2.text) || '').slice(0, 60);
    if (!line) return { ok: false, msg: '할 말을 골라주세요.' };
    t.talks[slot]++;
    const diff = t.score - o.score;
    const ps = this.onPitch(side);
    const avgMental = ps.reduce((s, p) => s + p.mental, 0) / Math.max(1, ps.length);
    const avgSt = ps.reduce((s, p) => s + p.stamina / p.stMax, 0) / Math.max(1, ps.length);
    const leader = ps.some(p => p.traits.includes('리더쉽'));
    const recentChange = this.totalTime - t.tacAt < 600 || ht;
    // 상황에 맞는 말일수록 긍정 반응 확률↑
    let pos, neg;
    if (kind === 'enc') {
      pos = 0.35; neg = 0.08;
      if (diff >= 0) pos += 0.12;
      if (diff >= 2) { pos -= 0.15; neg += 0.08; }          // 크게 이기는데 칭찬만 → 방심
      if (avgMental < 55) pos += 0.15;                        // 멘탈 흔들릴 땐 격려가 약
      if (o2 && o2.fit === 'change') { if (recentChange) pos += 0.2; else { pos -= 0.1; neg += 0.05; } }
      if (o2 && o2.fit === 'low' && avgMental < 60) pos += 0.1;
      if (o2 && o2.fit === 'good' && diff < 0) { pos -= 0.12; neg += 0.06; }
    } else {
      pos = 0.28; neg = 0.22;
      if (diff < 0) { pos += 0.15; neg -= 0.06; }            // 지고 있을 때 질책은 자극이 됨
      if (diff > 0) { pos -= 0.12; neg += 0.14; }            // 이기는데 혼나면 억울
      if (avgMental < 50) { neg += 0.15; pos -= 0.08; }       // 멘탈 약할 땐 역효과
      if (o2 && o2.fit === 'tired' && avgSt < 0.6) pos += 0.08;
      if (o2 && o2.fit === 'harsh') { pos += 0.06; neg += 0.1; }
    }
    if (leader) { pos += 0.06; neg -= 0.04; }
    const good = [], bad = [];
    for (const p of ps) {
      let pp = pos, nn = neg;
      if (p.traits.includes('멘붕')) nn += kind === 'scold' ? 0.15 : 0.03;
      if (p.traits.includes('다혈질') && kind === 'scold') pp += 0.08;
      if (p.traits.includes('강심장')) nn -= 0.06;
      if (p.traits.includes('리더쉽')) pp += 0.08;
      pp = Math.max(0.02, Math.min(0.85, pp)); nn = Math.max(0.02, Math.min(0.6, nn));
      const r = this.rng();
      if (r < pp) {
        p.mental = Math.min(100, p.mental + 10 + this.rng() * 15);
        p.boosts.push({ amt: 1, until: this.totalTime + 600, attrs: null, talk: true });
        good.push(p.name);
      } else if (r < pp + nn) {
        p.mental = Math.max(0, p.mental - (8 + this.rng() * 12));
        p.boosts.push({ amt: -1, until: this.totalTime + 600, attrs: null, talk: true });
        bad.push(p.name);
      }
    }
    const icon = kind === 'enc' ? '👏' : '😤';
    const res = `동기부여 ${good.length}명${bad.length ? ` · 자신감 하락 ${bad.length}명` : ''}`;
    this._ev('talk', `🗣 ${t.name} 감독${ht ? '(하프타임)' : ''}: "${line}" ${icon} ${res}`, side, { talk: { kind, line, good, bad } });
    return { ok: true, msg: `${icon} ${res}${good.length ? ` (${good.slice(0, 3).join(', ')}${good.length > 3 ? '…' : ''})` : ''}`, good, bad,
      left: TALK_LIMIT[slot] - t.talks[slot] };
  }

  useHidden(side, card, playerId) {
    const t = this.teams[side], o = this.teams[1 - side];
    if (t.hiddenUsed) return { ok: false, msg: '명장병 카드는 경기당 한 번만!' };
    if (this.state !== 'play' && this.state !== 'halftime' && this.state !== 'et_break') return { ok: false, msg: '지금은 쓸 수 없어요.' };
    const key = t.hiddenCard, c = HIDDEN_CARDS[key];
    const T = this.totalTime, DUR = 600;
    let who = '';
    if (key === 'ace') {
      const p = this.players[side + ':' + playerId];
      if (!p || !p.onPitch) return { ok: false, msg: '경기장에 있는 선수를 골라주세요.' };
      p.boosts.push({ amt: 2, until: T + DUR, attrs: null });
      this.pshock(p, 25); who = ` "${p.name}, 에이스 각성!"`;
    } else if (key === 'oxygen') {
      for (const p of this.onPitch(side)) p.stamina = Math.min(p.stMax, p.stamina + p.stMax * 0.2);
    } else if (key === 'spirit') {
      for (const p of this.onPitch(side)) p.mental = Math.min(100, p.mental + 30);
    } else if (key === 'iron') {
      t.effects.push({ amt: 1, until: T + DUR, attrs: DEF_ATTRS });
    } else if (key === 'sniper') {
      t.effects.push({ amt: 2, until: T + DUR, attrs: new Set(['finishing', 'shotPos', 'shotPower', 'longShot', 'volley']), pos: ['ST', 'LW', 'RW', 'CAM'] });
    } else if (key === 'boo') {
      for (const p of this.onPitch(o.side)) p.mental = Math.max(0, p.mental - 20);
    } else if (key === 'mud') {
      o.effects.push({ amt: -1, until: T + DUR, attrs: new Set(['speed', 'accel']), debuff: true });
    } else if (key === 'jam') {
      o.effects.push({ amt: -1, until: T + DUR, attrs: new Set(['groundPass', 'lobPass', 'vision']), debuff: true });
    } else return { ok: false };
    t.hiddenUsed = true;
    this._ev('hidden', `🃏 [명장병 발동] ${t.name} 감독의 '${c.icon} ${c.name}'!${who}`, side, { big: true, card: key });
    return { ok: true, msg: `${c.name} 발동!` };
  }

  // ===================================================================
  // 메인 루프
  step() {
    if (this.state === 'halftime' || this.state === 'et_break' || this.state === 'finished') return;
    if (this.state === 'pens') return this._stepPens();
    this.clock += DT; this.totalTime += DT;
    // 예약된 이벤트 (VAR 등)
    if (this.scheduled.length) {
      const due = this.scheduled.filter(s => s.at <= this.totalTime);
      if (due.length) { this.scheduled = this.scheduled.filter(s => s.at > this.totalTime); for (const s of due) s.fn(); }
    }
    if (this.clock >= this.nextFluct) { this.nextFluct += 300; this._fluctuate(); }
    if (this._replayFor != null && this.totalTime >= this._replayAt) { this.replays[this._replayFor] = this.hist.slice(); this._replayFor = null; }

    if (this.mode === 'goal') {
      this.restartTimer -= DT;
      this._moveAll();
      if (this.restartTimer <= 0 && !this.scheduled.some(s => s.blocking)) this._kickoff(this.goalKickoffSide);
    } else if (this.mode === 'restart') {
      this._moveAll();
      this.restart.timer -= DT;
      if (this.restart.timer <= 0) this._execRestart();
    } else {
      this._updateBall();
      if (this.mode === 'play') {
        if (this.ball.owner) this._ownerAct();
        this._moveAll();
        this._tackles();
        if (!this.ball.owner && !this.ball.flight) this._loosePickup();
      }
    }
    if (this.ball.owner && !this.players[this.ball.owner].onPitch) this._loose(this.ball.x, this.ball.y);   // 안전장치
    if (this.ball.owner && this.mode === 'play') {
      const op = this.players[this.ball.owner];
      this.posTicks[op.side]++;
      if (this.pu(op) > 52) { const v = this.pv(op); this.teams[op.side].zones[v < 28 ? 0 : v > 40 ? 2 : 1]++; }
    }
    if (this.mode !== 'goal' || this.restartTimer > 3.5) { this.hist.push(this.frame()); if (this.hist.length > 44) this.hist.shift(); }
    this._drain();
    this._checkPeriodEnd();
  }

  // ---------- 컨디션 변동 (등급 범위 안에서 수치가 계속 바뀜) ----------
  _fluctuate() {
    for (const k in this.players) {
      const p = this.players[k];
      for (const a of ATTR_KEYS) { const [lo, hi] = GRADE_RANGE[p.grades[a]]; p.cur[a] = lo + ((this.rng() * (hi - lo + 1)) | 0); }
      if (p.onPitch && p.traits.includes('멘붕') && this.rng() < 0.35) {
        const d = 8 + this.rng() * 14; p.mental = Math.max(0, p.mental - d);
        if (d > 19) this._ev('mental', `😵 ${p.name}, 멘탈이 흔들리는 모습입니다.`, p.side);
      }
    }
  }

  _drain() {
    for (const p of this.allOn()) {
      const tp = this.teams[p.side].tp;
      const sp = p._spd || 0, ms = this.maxSpeed(p) || 7;
      let d = DT * (0.0042 + 0.0125 * Math.min(1.4, (sp / ms) ** 2));
      d *= 1.36 - 0.07 * p.cur.stamina;
      d *= tp.drain * (this.weather === 'heat' ? 1.25 : 1);
      const otp = this.teams[1 - p.side].tp;
      if ((otp.style === 'possession' || otp.style === 'tiki') && this.ball.owner && this.players[this.ball.owner].side !== p.side) d *= 1.2;
      if (p.pos === 'GK') d *= 0.35;
      p.stamina = Math.max(0, p.stamina - d * 100 / 100 * (p.stMax / 100) * 1.0);
      p.mental = Math.max(0, p.mental - DT * 0.0016 * (1.3 - 0.06 * p.cur.mental) * (p.traits.includes('리더쉽') ? 0.5 : 1));
      // 저체력 근육 부상
      if (p.stamina / p.stMax < 0.3 && this.rng() < DT * 0.00006 * this._fragile(p)) this._injure(p, '근육 경련');
    }
  }
  _fragile(p) {
    let f = 1;
    if (p.traits.includes('쿠크다스')) f *= 2.2;
    if (p.traits.includes('아이언맨')) f *= 0.35;
    f *= { '건장': 0.85, '보통': 1, '마름': 1.2 }[p.rp.build] || 1;
    const s = p.stamina / p.stMax;
    return f * (1 + 2.5 * (1 - s) ** 2);
  }

  // ---------- 경기 시간 ----------
  _checkPeriodEnd() {
    const len = this.period <= 2 ? 2700 : 900;
    if (this.added === null && this.clock >= len) {
      const s = this.stopCount;
      this.added = Math.round(clamp(1 + s.goals * 0.5 + s.subs * 0.2 + s.inj * 0.8 + s.var * 0.7 + s.cards * 0.15 + this.rng(), 1, 7));
      if (this.period >= 3) this.added = Math.min(this.added, 2);
      this._ev('added', `⏱ 추가시간 ${this.added}분이 주어집니다.`, -1);
    }
    if (this.added !== null && this.clock >= len + this.added * 60) {
      const calm = this.mode === 'restart' ? !['pk', 'corner'].includes(this.restart.type) : this.danger() < 0.6;
      if (this.mode !== 'goal' && (calm || this.clock >= len + this.added * 60 + 25)) this._endPeriod();
    }
  }

  _endPeriod() {
    const [a, b] = [this.teams[0].score, this.teams[1].score];
    this.ball.owner = null; this.ball.flight = null;
    if (this.period === 1) {
      this.state = 'halftime';
      this._ev('halftime', `⏸ 전반 종료! ${this.teams[0].name} ${a} : ${b} ${this.teams[1].name}`, -1, { big: true });
      for (const p of Object.values(this.players)) { p.stamina = Math.min(p.stMax, p.stamina + 10); p.mental = Math.min(100, p.mental + 6); }
    } else if (this.period === 2) {
      if (this.knockout && a === b) {
        if (this.extraTime) {
          this.state = 'et_break';
          this._ev('halftime', `⏸ 후반 종료, ${a} : ${b} 동점! 연장전에 돌입합니다!`, -1, { big: true });
          for (const p of Object.values(this.players)) p.stamina = Math.min(p.stMax, p.stamina + 5);
        } else this._startPens();
      } else this._finish();
    } else if (this.period === 3) {
      this.period = 4; this.clock = 0; this.added = null; this.nextFluct = 300; this._setDirs();
      this._ev('period', `연장 전반 종료 ${a} : ${b}. 곧바로 연장 후반 시작!`, -1);
      this._kickoff(0, true);
    } else {
      if (a === b) this._startPens(); else this._finish();
    }
  }

  resume() {
    if (this.state === 'halftime') {
      this.state = 'play'; this.period = 2; this.clock = 0; this.added = null; this.nextFluct = 300;
      for (const t of this.teams) this._applySubs(t.side, true);
      this._setDirs(); this.stopCount = { goals: 0, subs: 0, inj: 0, var: 0, cards: 0 };
      this._ev('period', '▶ 후반전 시작!', -1);
      this._kickoff(1, true);
    } else if (this.state === 'et_break') {
      this.state = 'play'; this.period = 3; this.clock = 0; this.added = null; this.nextFluct = 300;
      for (const t of this.teams) this._applySubs(t.side, true);
      this._setDirs();
      this._ev('period', '▶ 연장 전반 시작!', -1);
      this._kickoff(0, true);
    }
  }

  _finish() {
    this.state = 'finished';
    const [a, b] = [this.teams[0].score, this.teams[1].score];
    let txt = `🏁 경기 종료! ${this.teams[0].name} ${a} : ${b} ${this.teams[1].name}`;
    if (this.pens) txt += ` (승부차기 ${this.pens.score[0]} : ${this.pens.score[1]})`;
    this._ev('fulltime', txt, -1, { big: true });
  }

  winner() {
    if (this.state !== 'finished') return null;
    const [a, b] = [this.teams[0].score, this.teams[1].score];
    if (a !== b) return a > b ? 0 : 1;
    if (this.pens) return this.pens.score[0] > this.pens.score[1] ? 0 : 1;
    return -1;
  }

  // ---------- 리스타트 ----------
  _kickoff(side, snap) {
    this.ball.owner = null; this.ball.flight = null;
    this.ball.x = L / 2; this.ball.y = W / 2; this.ball.z = 0;
    for (const t of this.teams) this._applySubs(t.side, false);
    if (snap !== false) {
      for (const p of this.allOn()) {
        const tm = this.teams[p.side];
        const tgt = this._slotTarget(p, false, 30, 34, true);
        const w = this.wc(tm, Math.min(tgt.u, 50), tgt.v); p.x = w.x; p.y = w.y;
      }
    }
    this._setRestart('kickoff', side, L / 2, W / 2, 2.5);
  }

  _setRestart(type, side, x, y, timer) {
    this.mode = 'restart';
    this.ball.owner = null; this.ball.flight = null; this.ball.vx = this.ball.vy = 0;
    this.ball.x = clamp(x, 0, L); this.ball.y = clamp(y, 0, W); this.ball.z = 0;
    const taker = this._pickTaker(type, side, this.ball.x, this.ball.y);
    this.restart = { type, side, x: this.ball.x, y: this.ball.y, timer, taker: taker ? taker.key : null };
    if (type === 'corner') this.mark(0, timer + 6, 4, '🚩 코너킥');
    if (type === 'fk' && side >= 0) { const tu = this.tc(this.teams[side], this.ball.x, this.ball.y).u; if (tu > 72) this.mark(0, timer + 6, 4, '🎯 세트피스'); }
    if (type === 'pk') this.mark(0, timer + 6, 9, '🎯 페널티킥');
    for (const t of this.teams) this._applySubs(t.side, false);
    // 부상자 자동 교체
    for (const t of this.teams) for (const k of t.lineup) {
      const p = k && this.players[k];
      if (p && p.injured && p.onPitch) this._injurySub(p);
    }
  }

  _pickTaker(type, side, x, y) {
    const ps = this.onPitch(side);
    if (!ps.length) return null;
    const t = this.teams[side];
    const want = type === 'pk' ? t.takers.pk : type === 'corner' ? t.takers.corner : type === 'fk' ? t.takers.fk : null;
    if (want) { const p = this.players[side + ':' + want]; if (p && p.onPitch) return p; }
    if (type === 'goalkick') return this.gk(side) || ps[0];
    if (type === 'kickoff') return ps.filter(p => p.pos === 'ST' || p.pos === 'CAM')[0] || ps[ps.length - 1];
    if (type === 'pk') return ps.slice().sort((a, b) => this.comp(b, 'pk') - this.comp(a, 'pk'))[0];
    if (type === 'corner') return ps.filter(p => p.pos !== 'GK').sort((a, b) => this.comp(b, 'cross') - this.comp(a, 'cross'))[0];
    // 가장 가까운 필드 선수
    let best = null, bd = 1e9;
    for (const p of ps) { if (p.pos === 'GK' && type !== 'fk_own') continue; const d = hyp(p.x - x, p.y - y); if (d < bd) { bd = d; best = p; } }
    return best || ps[0];
  }

  _execRestart() {
    const r = this.restart;
    const taker = r.taker && this.players[r.taker];
    this.mode = 'play';
    if (!taker || !taker.onPitch) { this._loose(r.x, r.y); return; }
    taker.x = r.x; taker.y = r.y;
    this._setOwner(taker, true);
    const t = this.teams[r.side];
    if (r.type === 'kickoff') {
      const mates = this.onPitch(r.side).filter(p => p !== taker && p.pos !== 'GK');
      const back = mates.sort((a, b) => this.pu(a) - this.pu(b)).find(p => this.pu(p) > 25) || mates[0];
      if (back) this._doPass(taker, back, 'ground', true);
    } else if (r.type === 'corner') {
      t.stats.corners++;
      const ck = t.tp.ck;
      if (ck === 'short') {
        const m = this.onPitch(r.side).filter(p => p !== taker && p.pos !== 'GK').sort((a, b) => hyp(a.x - r.x, a.y - r.y) - hyp(b.x - r.x, b.y - r.y))[0];
        if (m) { this._doPass(taker, m, 'ground', true); return; }
      }
      this._doCross(taker, ck === 'near' ? 'corner_near' : ck === 'far' ? 'corner_far' : 'corner');
    } else if (r.type === 'pk') {
      this._doPenalty(taker);
    } else if (r.type === 'fk') {
      const { u, v } = this.tc(t, r.x, r.y);
      const d = hyp(L - u, 34 - v);
      const fk = t.tp.fk;
      const inRange = d < 30 && Math.abs(v - 34) < 22 && u > 72;
      if (inRange && fk === 'direct') this._shoot(taker, 'fk');
      else if (inRange && fk === 'second') {
        const sec = this.onPitch(r.side).filter(p => p !== taker && p.pos !== 'GK').sort((a, b) => (this.comp(b, 'longShot') - hyp(b.x - r.x, b.y - r.y) * 0.08) - (this.comp(a, 'longShot') - hyp(a.x - r.x, a.y - r.y) * 0.08))[0];
        if (sec) { const w2 = this.wc(t, u, v + (v < 34 ? 2 : -2)); sec.x = w2.x; sec.y = w2.y; this.ball.x = w2.x; this.ball.y = w2.y; this.ball.owner = null; this._ev('fk', `🎯 프리킥! ${taker.name}가 살짝 내주고 ${sec.name}의 슈팅!`, r.side); this._shoot(sec, 'fk2'); }
        else this._shoot(taker, 'fk');
      }
      else if (u > 72 && Math.abs(v - 34) >= 14 && fk !== 'pass') this._doCross(taker, 'fk');
      else this.decisionT = 0.1;
    } else if (r.type === 'throw') {
      const { u } = this.tc(t, r.x, r.y);
      if (u > 72 && taker.traits.includes('투석기') && this.rng() < 0.8) {
        this._ev('throw', `💪 ${taker.name}의 투석기 같은 롱 스로인!`, r.side);
        this._doCross(taker, 'throw');
      } else this.decisionT = 0.2;
    } else if (r.type === 'goalkick') {
      this._gkDistribute(taker, true);
    } else this.decisionT = 0.3;
  }

  // ---------- 볼 소유 ----------
  _setOwner(pl, quiet) {
    if (!this.poss || this.poss.side !== pl.side) this.poss = { side: pl.side, t: this.totalTime, u: this.pu(pl), passes: 0 };
    const b = this.ball;
    const prevSide = b.owner ? this.players[b.owner].side : b.lastTouch;
    b.owner = pl.key; b.flight = null; b.vx = b.vy = 0; b.z = 0; b.lastTouch = pl.side;
    if (!quiet && prevSide !== pl.side) {
      if (this.teams[pl.side].tp.counter) this.counterUntil[pl.side] = this.totalTime + 7;
      if (this.teams[1 - pl.side].tp.cpress) this.cpressUntil[1 - pl.side] = this.totalTime + 5;
    }
    const tempo = this.teams[pl.side].tactic.tempo;
    this.decisionT = ({ slow: 1.5, normal: 1.1, fast: 0.75 }[tempo] || 1.1) + this.rng() * 0.6;
    if (this.counterUntil[pl.side] > this.totalTime) this.decisionT *= 0.6;
  }

  _loose(x, y, vx = 0, vy = 0) {
    const b = this.ball; b.owner = null; b.flight = null; b.x = clamp(x, -1, L + 1); b.y = clamp(y, -1, W + 1); b.vx = vx; b.vy = vy; b.z = 0;
  }

  _updateBall() {
    const b = this.ball;
    if (b.owner) {
      const p = this.players[b.owner];
      const t = this.teams[p.side];
      b.x = p.x + t.dir * 0.6; b.y = p.y; b.z = 0;
      return;
    }
    if (b.flight) {
      const f = b.flight; f.t += DT;
      const k = Math.min(1, f.t / f.dur);
      b.x = f.x0 + (f.x1 - f.x0) * k; b.y = f.y0 + (f.y1 - f.y0) * k; b.z = f.h * 4 * k * (1 - k);
      if (k >= 1) { b.flight = null; b.z = 0; f.done(); }
      return;
    }
    // 굴러가는 공
    b.x += b.vx * DT; b.y += b.vy * DT; b.vx *= 0.8; b.vy *= 0.8;
    this._checkOut();
  }

  _checkOut() {
    const b = this.ball;
    if (b.y < 0 || b.y > W) {
      const side = 1 - b.lastTouch;
      this._setRestart('throw', side, clamp(b.x, 1, L - 1), b.y < 0 ? 0 : W, 2.5);
      return true;
    }
    if (b.x < 0 || b.x > L) {
      const goalEnd = b.x > L ? 1 : -1;
      const attSide = this.teams[0].dir === goalEnd ? 0 : 1; // 그 골대를 공격하는 팀
      if (b.lastTouch === attSide) this._setRestart('goalkick', 1 - attSide, goalEnd > 0 ? L - 5.5 : 5.5, W / 2 + (this.rng() - 0.5) * 18, 4);
      else this._setRestart('corner', attSide, goalEnd > 0 ? L : 0, b.y < W / 2 ? 0 : W, 6);
      return true;
    }
    return false;
  }

  _loosePickup() {
    const b = this.ball;
    const near = this.allOn().map(p => ({ p, d: hyp(p.x - b.x, p.y - b.y) })).filter(o => o.d < 1.6).sort((a, c) => a.d - c.d);
    if (!near.length) return;
    const sides = new Set(near.map(o => o.p.side));
    if (sides.size === 2) {
      const a = near.find(o => o.p.side === 0).p, c = near.find(o => o.p.side === 1).p;
      const sa = this.comp(a, 'duel') + this.comp(a, 'control') * 0.5, sc = this.comp(c, 'duel') + this.comp(c, 'control') * 0.5;
      const w = this.rng() < sig((sa - sc) * 0.5) ? a : c;
      this._setOwner(w);
      if ((w.traits.includes('근육맨')) && this.rng() < 0.04) this._ev('duel', `💪 ${w.name}, 몸싸움으로 공을 따냅니다!`, w.side);
      this._injuryCheck([a, c], 0.0005);
    } else if (near[0].d < 1.1) this._setOwner(near[0].p);
  }

  // ---------- 볼 가진 선수의 판단 ----------
  _ownerAct() {
    const pl = this.players[this.ball.owner];
    this.decisionT -= DT;
    { const nd = this._nearestOppDist(pl); if (this.decisionT > 0.45 && nd < 3) this.decisionT = 0.45; if (pl.dribTo && nd < 2.4 && this.decisionT > 0.1 && !pl.reDecided) { this.decisionT = 0.1; pl.reDecided = true; } }
    if (this.decisionT > 0) return;
    const t = this.teams[pl.side], o = this.teams[1 - pl.side];
    const u = this.pu(pl), v = this.pv(pl);
    const opp = this.onPitch(o.side);
    const press = opp.filter(q => hyp(q.x - pl.x, q.y - pl.y) < 3.5).length;
    if (pl.pos === 'GK' && u < 18) return this._gkDistribute(pl, false);
    const noise = 0.16 - 0.012 * this.val(pl, 'vision');
    const counter = this.counterUntil[pl.side] > this.totalTime;
    const tac = t.tactic, tp = t.tp, otp = o.tp;
    // 가치 함수 (기대 득점 x10 스케일)
    const uw = 0.0006 * (tac.tempo === 'fast' ? 1.3 : tac.tempo === 'slow' ? 0.88 : 1) * (counter ? 1.8 : 1) * (1 + 0.08 * tp.ment) * (tp.focus === 'back' ? 0.93 : 1);
    const crowd = (uu, vv) => { let n = 0; for (const q of opp) { const qq = this.tc(t, q.x, q.y); if (hyp(qq.u - uu, qq.v - vv) < 6) n++; } return n; };
    const V = (uu, vv) => 10 * (0.01 + uw * uu + 0.6 * this._xg(uu, vv) / (1 + 0.45 * crowd(uu, vv)));
    const LOSS = (uu, vv) => 10 * (0.01 + 0.0006 * (L - uu) + 0.6 * this._xg(L - uu, W - vv));
    const here = V(u, v), hereLoss = LOSS(u, v);
    const holdKeep = clamp(0.95 - 0.12 * press, 0.5, 0.97);
    let best = { u: holdKeep * here - (1 - holdKeep) * hereLoss - 0.03 + this.rng() * noise, a: 'hold' };
    const consider = (val, a, data) => { const x = val + this.rng() * noise; if (x > best.u) best = { u: x, a, data }; };

    // 1) 슈팅
    const dist = hyp(L - u, 34 - v);
    if (dist < 33) {
      const sk = dist > 20 ? this.comp(pl, 'longShot') : this.comp(pl, 'finish');
      let w = (0.6 + 0.1 * sk) * (1 - 0.1 * Math.min(press, 3));
      if (dist > 20) w *= (tp.ment > 0 ? 1.2 : 1) * (tp.focus === 'center' ? 1.1 : 1) * (tp.final === 'shoot' ? 1.6 : 1) * (pl.traits.includes('뻥축구러') ? 1.4 : 1);
      if (tp.ment > 0) w *= 1.08;
      if (tp.final === 'shoot') w *= 1.3;
      let sx = this._xg(u, v) * w * 1.45 / (1 + 0.3 * Math.max(0, crowd(u, v) - 1));
      if (tp.final === 'patient' && this._xg(u, v) < 0.1) sx *= 0.85;
      consider(7.5 * (sx + (1 - sx) * 0.012), 'shoot');
    }
    // 2) 크로스
    if (u > (tp.final === 'early' ? 62 : 76) && Math.abs(v - 34) > 12) {
      const inBox = this.onPitch(t.side).filter(q => q !== pl && this.pu(q) > 84 && Math.abs(this.pv(q) - 34) < 18).length;
      const pc = clamp(0.32 + 0.05 * (this.comp(pl, 'cross') - 4) + 0.06 * inBox, 0.05, 0.75);
      const f = (tp.focus === 'flanks' ? 1.3 : tp.focus === 'center' ? 0.75 : 1) * ({ high: 1.15, early: 1.2, low: 1.15, mixed: 1.05, patient: 0.85, shoot: 0.8, setpiece: 1 }[tp.final] || 1) * (tp.style === 'wing' ? 1.15 : 1);
      if (inBox) consider((pc * V(95, 34) * 0.55 - (1 - pc) * LOSS(75, 34) * 0.5) * f, 'cross');
    }
    // 3) 패스
    for (const r of this.onPitch(t.side)) {
      if (r === pl) continue;
      const ru = this.pu(r), rv = this.pv(r);
      const d = hyp(r.x - pl.x, r.y - pl.y);
      if (d < 4 || d > 50) continue;
      if (r.pos === 'GK' && (u > 35 || press === 0)) continue;
      const kind = d > 26 ? 'long' : 'ground';
      const p = this._passProb(pl, r, kind, press);
      let bias = 1;
      if (tp.passing === 'short') bias *= d < 18 ? 1.1 : d > 26 ? 0.8 : 1;
      if (tp.passing === 'long') bias *= d > 24 ? 1.08 : 1;
      if (tp.focus === 'flanks' && Math.abs(rv - 34) > 18 && ru > 45) bias *= 1.1;
      if (tp.focus === 'center' && Math.abs(rv - 34) < 14 && ru > 45) bias *= 1.1;
      if (tp.focus === 'back' && u < 50) bias *= d < 22 && ru > u - 2 ? 1.06 : 1;
      if (tp.final === 'patient' && u > 70) bias *= 1.06;
      const offLn = this._offLine(t.side);
      const offRisk = ru > 52.5 && ru > offLn + 0.2 && ru > u ? clamp(0.55 + 0.06 * this.val(pl, 'vision'), 0, 0.98) : 0;
      const val = (p * V(ru, rv) * bias - (1 - p) * LOSS((u + ru) / 2, (v + rv) / 2)) * (1 - offRisk);
      consider(val, 'pass', { r, kind });
      // 스루패스
      if (r.runT > 0 && ru > u + 3 && ru > 45 && ru < offLn + 1.2 && d < (tp.passing === 'long' || tp.passing === 'space' ? 50 : 35)) {
        const pt = this._throughProb(pl, r);
        const tu = Math.min(ru + 9, 101);
        consider((pt * V(tu, rv) * (tp.focus === 'center' ? 1.12 : 1) * (tp.passing === 'space' ? 1.3 : tp.passing === 'long' ? 1.15 : 1) - (1 - pt) * LOSS(ru, rv)) , 'through', { r });
      }
    }
    // 4) 드리블
    {
      const ahead = opp.filter(q => { const qu = this.pu(q), qv = this.pv(q); return qu > u - 1 && qu - u < 9 && Math.abs(qv - v) < 6; });
      const dsk = this.comp(pl, 'dribble');
      const au2 = Math.min(u + 6, 97), av2 = v + (34 - v) * (u > 80 ? 0.35 : 0.1);
      let pk;
      if (!ahead.length) pk = clamp(0.88 + 0.01 * dsk - 0.1 * press, 0.4, 0.96);
      else if (otp.lineBase >= 41 && u > 50) pk = 0.12 + sig((dsk - this.comp(ahead[0], 'tackle')) * 0.45 - 0.5) * 0.8;
      else pk = sig((dsk - this.comp(ahead[0], 'tackle')) * 0.45 - 0.75) * 0.8 * Math.pow(0.7, ahead.length - 1);
      if (u < 96) consider(pk * V(au2, av2) - (1 - pk) * hereLoss + (dsk - 5) * 0.02, 'dribble');
    }
    // 5) 걷어내기
    if (u < 22 && press > 0) consider(0.6 * V(55, 34) - 0.4 * LOSS(55, 34), 'clear');

    const tempo = { slow: 1.5, normal: 1.1, fast: 0.75 }[tac.tempo] || 1.1;
    this._d('A_' + best.a);
    pl.reDecided = false;
    switch (best.a) {
      case 'shoot': this._shoot(pl, 'normal'); break;
      case 'cross': this._doCross(pl, 'cross'); break;
      case 'pass': this._doPass(pl, best.data.r, best.data.kind); break;
      case 'through': this._doThrough(pl, best.data.r); break;
      case 'clear': this._clear(pl); break;
      case 'dribble': {
        const opp2 = this._nearestOpp(pl);
        let tv = v;
        if (opp2) { const ov = this.pv(opp2); tv = clamp(v + (v > ov ? 3 : -3), 3, W - 3); }
        if (u > 85) tv = v + (34 - v) * 0.3;
        const tw = this.wc(t, Math.min(u + 8, L - 2), tv);
        pl.dribTo = { x: tw.x, y: tw.y };
        this.decisionT = tempo * 0.9 + this.rng() * 0.5;
        break;
      }
      default: pl.dribTo = null; this.decisionT = 0.6 + this.rng() * 0.6;
    }
  }

  _d(k) { this.dbg[k] = (this.dbg[k] || 0) + 1; }
  _xg(u, v) {
    const d = hyp(L - u, 34 - v);
    const cos = (L - u) / Math.max(d, 0.5);
    return 0.62 * Math.exp(-d / 7.5) * (0.35 + 0.65 * cos);
  }
  _nearestOpp(pl) {
    let best = null, bd = 1e9;
    for (const q of this.onPitch(1 - pl.side)) { const d = hyp(q.x - pl.x, q.y - pl.y); if (d < bd) { bd = d; best = q; } }
    return best;
  }
  _nearestOppDist(pl) { const q = this._nearestOpp(pl); return q ? hyp(q.x - pl.x, q.y - pl.y) : 99; }
  _offLine(side) {
    // side 팀 기준 오프사이드 라인 (상대 뒤에서 두번째 선수의 u)
    const t = this.teams[side];
    const us = this.onPitch(1 - side).map(q => this.tc(t, q.x, q.y).u).sort((a, b) => b - a);
    return Math.max(us[1] ?? 52.5, 52.5);
  }

  _laneBlockers(a, bx, by) {
    const res = [];
    const dx = bx - a.x, dy = by - a.y, len = hyp(dx, dy) || 1;
    for (const q of this.onPitch(1 - a.side)) {
      const t = ((q.x - a.x) * dx + (q.y - a.y) * dy) / (len * len);
      if (t < 0.1 || t > 0.95) continue;
      const px = a.x + dx * t, py = a.y + dy * t;
      const d = hyp(q.x - px, q.y - py);
      if (d < 2.2) res.push({ q, d, t });
    }
    return res;
  }

  _passProb(pl, r, kind, press) {
    const d = hyp(r.x - pl.x, r.y - pl.y);
    const sk = kind === 'long' ? this.comp(pl, 'longPass') : this.comp(pl, 'shortPass');
    let p = 0.74 + 0.035 * sk;
    if (this.weather === 'rain') p -= 0.02;
    if (this.weather === 'snow') p -= 0.03;
    if (this.weather === 'wind' && kind === 'long') p -= 0.08;
    p -= kind === 'long' ? 0.0045 * Math.max(0, d - 15) : 0.007 * Math.max(0, d - 10);
    p -= 0.05 * press;
    const md = this._nearestOppDist(r);
    if (md < 1.2) p -= 0.12; else if (md < 3) p -= 0.04;
    if (kind !== 'long') { let lp = 0; for (const b of this._laneBlockers(pl, r.x, r.y)) lp += 0.07 * (0.6 + 0.08 * this.comp(b.q, 'intercept')) * (1 - b.d / 2.6); p -= Math.min(lp, 0.22); }
    if (pl.traits.includes('몽골인')) p += 0.06;
    const o = this.teams[1 - pl.side].tp, my = this.teams[pl.side].tp;
    const pu0 = this.pu(pl), rvv = this.pv(r);
    if (o.press === 'strong' && pu0 < 45) p -= (my.passing === 'short' ? 0.07 : my.passing === 'long' ? 0 : 0.035) + (my.focus === 'back' ? 0.04 : 0);
    if (o.press === 'strong' && kind === 'long') p += 0.05;      // 전방 압박 뒷공간
    if (my.passing === 'long' && kind === 'long') p += my.style === 'hoof' ? 0.05 : 0.07;
    if (my.passing === 'short' && kind !== 'long') p += 0.03;
    if (my.style === 'tiki' && kind !== 'long') p += 0.07;
    if (my.style === 'total' && kind !== 'long') p += 0.04;
    if (my.style === 'possession' && kind !== 'long') p += 0.05;
    if (my.focus === 'back' && pu0 < 50 && kind !== 'long' && o.press !== 'strong') p += 0.03;
    if ((o.press === 'own' || o.press === 'hold') && my.passing === 'short' && pu0 < 60) p += 0.04;  // 내려선 상대에겐 점유가 쉽다
    if (o.lineBase >= 41 && kind === 'long' && this.pu(r) > pu0 + 10) p += 0.05;
    if (my.focus === 'center' && Math.abs(rvv - 34) < 14 && this.pu(r) > 45) p += o.defStretch <= 0.6 ? -0.05 : o.defStretch >= 0.9 ? 0.05 : 0;
    if (my.focus === 'center' && o.dwf >= 0.8 && Math.abs(rvv - 34) < 14) p += 0.04;
    if (my.focus === 'flanks' && o.dwf <= 0.56 && Math.abs(rvv - 34) > 18) p += 0.04;
    if (o.defStretch <= 0.6 && kind === 'long') p += 0.04;
    if (my.tempo === 'fast') p -= 0.03;
    if (my.tempo === 'slow') p += 0.02;
    return clamp(p, 0.05, 0.97);
  }

  _throughProb(pl, r) {
    const sk = this.comp(pl, 'through');
    const t = this.teams[pl.side];
    const ru = this.pu(r), rv = this.pv(r);
    const tgt = this.wc(t, Math.min(ru + 9, 101), rv);
    let defPace = 0, nearD = 99;
    for (const q of this.onPitch(1 - pl.side)) {
      if (q.pos === 'GK') continue;
      const d = hyp(q.x - tgt.x, q.y - tgt.y);
      if (d < nearD) { nearD = d; defPace = this.comp(q, 'pace'); }
    }
    let p = 0.3 + 0.05 * (sk - 4) + 0.05 * (this.comp(r, 'pace') - defPace) + 0.012 * Math.min(nearD, 12);
    const ot = this.teams[1 - pl.side].tp, mt = t.tp;
    p += { 47: 0.2, 41: 0.13, 33: 0, 22: -0.09, 15: -0.14 }[ot.lineBase] ?? 0;   // 높은 라인 = 뒷공간
    if (mt.counter && this.counterUntil[pl.side] > this.totalTime) p += ot.ment > 0 ? 0.07 : 0.03;
    if (ot.marking === 'man') p += 0.06;
    if (ot.fbDu >= 15 && Math.abs(this.pv(r) - 34) > 14) p += 0.06;
    if (mt.passing === 'space') p += 0.05;
    if (mt.style === 'tiki') p += 0.07;
    if (pl.traits.includes('몽골인')) p += 0.05;
    const lofted = mt.passing === 'long' || mt.passing === 'space';
    for (const b of this._laneBlockers(pl, tgt.x, tgt.y)) p -= lofted ? 0.03 : 0.09;
    if (lofted) p += 0.04;
    return clamp(p, 0.05, 0.85);
  }

  // ---------- 오프사이드 판정 ----------
  _offsideCheck(passer, r, extraNoise = 0) {
    const t = this.teams[passer.side];
    const ru = this.pu(r), bu = this.pu(passer);
    if (ru <= 52.5 || ru <= bu) return false;
    const line = this._offLine(passer.side);
    const o = this.teams[1 - passer.side];
    const timing = 1.1 - 0.05 * (this.val(r, 'shotPos') + this.val(r, 'reaction')) / 2;
    let margin = ru - line - 0.45 + (this.rng() - 0.5) * 1.2 * Math.max(0.3, timing) + extraNoise;
    const trap = o.tp.trap;
    if (trap) margin += 0.6;
    const truly = margin > 0;
    const close = Math.abs(margin) < 0.4 ? 0.985 : Math.abs(margin) < 1.0 ? 0.996 : 1;
    const correct = this.rng() < close;
    const flagged = correct ? truly : !truly;
    if (flagged) {
      t.stats.offsides++;
      if (truly) this._ev('offside', `🚩 오프사이드! ${r.name}의 침투가 조금 빨랐습니다.${trap ? ' 오프사이드 트랩 성공!' : ''}`, passer.side);
      else this._ev('wrongcall', `🚩 오프사이드 선언... 그런데 느린 화면으로 보니 온사이드였습니다! 오심입니다! (${r.name})`, passer.side, { big: true });
      const w = this.wc(t, ru, this.pv(r));
      this._setRestart('fk', 1 - passer.side, w.x, w.y, 2.5);
      return true;
    }
    if (truly) this.offsideMiss = { side: passer.side, name: r.name, at: this.totalTime };
    if (!truly && trap && this.rng() < 0.5) {
      this.trapBeat = r.key;
      if (!this._trapMsgAt || this.totalTime - this._trapMsgAt > 300) { this._trapMsgAt = this.totalTime; this._ev('chance', `⚠️ 오프사이드 트랩이 뚫렸습니다! ${r.name} 뒷공간 침투!`, passer.side); }
    }
    return false;
  }

  // ---------- 패스 실행 ----------
  _flight(x1, y1, dur, h, done) {
    const b = this.ball;
    b.owner = null; b.flight = { x0: b.x, y0: b.y, x1, y1, t: 0, dur: Math.max(DT, dur), h, done };
  }

  _doPass(pl, r, kind, safe) {
    const t = this.teams[pl.side];
    const press = safe ? 0 : this.onPitch(1 - pl.side).filter(q => hyp(q.x - pl.x, q.y - pl.y) < 3.5).length;
    let p = safe ? 0.98 : this._passProb(pl, r, kind, press);
    if (!safe && this._weakFoot(pl)) p -= 0.06 * WEAK_PEN[pl.rp.weakFoot];
    t.stats.passes++; pl.st.passes++;
    this.lastPasser = pl.key; pl.dribTo = null;
    if (!safe && this._offsideCheck(pl, r)) return;
    const d = hyp(r.x - pl.x, r.y - pl.y);
    const sk = kind === 'long' ? this.comp(pl, 'longPass') : this.comp(pl, 'shortPass');
    const dur = kind === 'long' ? d / 19 + 0.4 : d / (14 + 1.5 * sk);
    const h = kind === 'long' ? 3 + d * 0.07 : 0;
    // 리시버가 받으러 가는 지점 (약간 앞)
    const lead = this.wc(t, Math.min(this.pu(r) + 1.5, L - 1), this.pv(r));
    this._d(kind + (p < 0.5 ? '_lowp' : '_ok_p'));
    if (this.rng() < p) {
      r.recvAt = { x: lead.x, y: lead.y };
      this._flight(lead.x, lead.y, dur, h, () => this._receive(r, pl));
    } else {
      // 실패: 가로채기 / 루즈볼 / 아웃
      const blockers = this._laneBlockers(pl, r.x, r.y);
      const marker = this._nearestOpp(r);
      const roll = this.rng();
      this._d('passfail');
      if (blockers.length && roll < 0.6 && kind !== 'long') {
        const q = blockers[0].q;
        this._flight(q.x, q.y, dur * blockers[0].t, 0, () => { this._setOwner(q); q.st.tackles++; this.rate(q, 0.03); });
      } else if (marker && roll < 0.75 && hyp(marker.x - r.x, marker.y - r.y) < 5) {
        this._flight(marker.x, marker.y, dur, h, () => { this._setOwner(marker); this.rate(marker, 0.02); });
      } else {
        const ex = lead.x + (this.rng() - 0.5) * 10, ey = lead.y + (this.rng() - 0.5) * 12;
        this._flight(ex, ey, dur, h, () => { this.ball.lastTouch = pl.side; if (!this._checkOut()) this._loose(ex, ey, (this.rng() - 0.5) * 3, (this.rng() - 0.5) * 3); });
      }
      this.rate(pl, -0.03);
    }
    pl.recvFrom = null;
  }

  _receive(r, passer) {
    const b = this.ball;
    if (!r.onPitch || hyp(r.x - b.x, r.y - b.y) > 3.5) {
      this._d('recv_far');
      // 리시버가 못 왔으면 근처 선수
      const near = this.allOn().map(p => ({ p, d: hyp(p.x - b.x, p.y - b.y) })).sort((a, c) => a.d - c.d)[0];
      if (near && near.d < 2.5) { this._setOwner(near.p); return; }
      this._loose(b.x, b.y); return;
    }
    const t = this.teams[r.side];
    const press = this._nearestOppDist(r) < 2.5 ? 1 : 0;
    const miss = 0.05 - 0.007 * (this.comp(r, 'control') - 4) + 0.06 * press + (this.weather === 'rain' ? 0.04 : 0);
    if (this.rng() < miss) {
      this._d('recv_miss');
      this._loose(r.x + t.dir * 2, r.y + (this.rng() - 0.5) * 3, t.dir * 2, (this.rng() - 0.5) * 3);
      this.rate(r, -0.02);
      return;
    }
    t.stats.passOk++; passer.st.passOk++;
    if (this.poss && this.poss.side === r.side) this.poss.passes++;
    this.rate(passer, 0.004);
    r.assistFrom = passer.key; r.assistAt = this.totalTime;
    this._setOwner(r, true);
    r.recvAt = null;
  }

  _doThrough(pl, r) {
    const t = this.teams[pl.side];
    t.stats.passes++; pl.st.passes++;
    this.lastPasser = pl.key; pl.dribTo = null;
    if (this._offsideCheck(pl, r)) return;
    const ru = this.pu(r), rv = this.pv(r);
    const tgt = this.wc(t, Math.min(ru + 9, 101), rv);
    let p = this._throughProb(pl, r);
    if (this.trapBeat === r.key) p += 0.15;
    if (this._weakFoot(pl)) p -= 0.05 * WEAK_PEN[pl.rp.weakFoot];
    const d = hyp(tgt.x - pl.x, tgt.y - pl.y);
    const dur = d / (15 + this.comp(pl, 'through'));
    r.recvAt = { x: tgt.x, y: tgt.y }; r.runT = Math.max(r.runT, dur + 1);
    if (this.rng() < p) {
      this._flight(tgt.x, tgt.y, dur, 0, () => {
        if (hyp(r.x - tgt.x, r.y - tgt.y) < 4) {
          t.stats.passOk++; pl.st.passOk++; this.rate(pl, 0.06);
          r.assistFrom = pl.key; r.assistAt = this.totalTime;
          this._setOwner(r, true); r.recvAt = null;
          if (this.pu(r) > 80 && this.rng() < 0.5) this._ev('chance', `⚡ ${pl.name}의 킬패스! ${r.name} 수비 뒷공간 침투!`, pl.side);
        } else this._receive(r, pl);
      });
    } else {
      // 수비/골키퍼가 끊어냄
      let best = null, bd = 1e9;
      for (const q of this.onPitch(1 - pl.side)) { const dd = hyp(q.x - tgt.x, q.y - tgt.y); if (dd < bd) { bd = dd; best = q; } }
      const fx = best && bd < 12 ? best.x : tgt.x, fy = best && bd < 12 ? best.y : tgt.y;
      this._flight(fx, fy, dur, 0, () => { if (best && bd < 12) { this._setOwner(best); this.rate(best, 0.06); } else { this.ball.lastTouch = pl.side; if (!this._checkOut()) this._loose(fx, fy, t.dir * 3, 0); } });
    }
    this.trapBeat = null;
  }

  _clear(pl) {
    const t = this.teams[pl.side];
    const u = this.pu(pl);
    const tu = Math.min(u + 35 + this.rng() * 15, 90), tv = 10 + this.rng() * 48;
    const w = this.wc(t, tu, tv);
    this.ball.lastTouch = pl.side; pl.dribTo = null;
    this._flight(w.x, w.y, 1.8, 9, () => { if (!this._checkOut()) this._loose(w.x, w.y); });
  }

  _gkDistribute(gk, goalKick) {
    const t = this.teams[gk.side];
    const mates = this.onPitch(gk.side).filter(p => p !== gk);
    const oppHigh = this.teams[1 - gk.side].tp.press === 'strong';
    const goLong = t.tp.focus !== 'back' && (t.tp.passing === 'long' || t.tp.style === 'hoof' || (oppHigh && t.tp.passing !== 'short' && this.rng() < 0.6) || this.rng() < 0.2);
    if (!goLong) {
      const opts = mates.filter(p => this.pu(p) < 45 && this._nearestOppDist(p) > 5);
      if (opts.length) { this._doPass(gk, opts[(this.rng() * opts.length) | 0], 'ground'); return; }
    }
    const fwd = mates.filter(p => this.pu(p) > 50);
    const r = fwd.length ? fwd[(this.rng() * fwd.length) | 0] : mates[(this.rng() * mates.length) | 0];
    if (!r) return;
    // 롱킥 → 공중볼 경합
    const sk = this.comp(gk, 'gkKick');
    const w = { x: r.x + (this.rng() - 0.5) * (12 - sk), y: r.y + (this.rng() - 0.5) * (12 - sk) };
    t.stats.passes++;
    this._flight(w.x, w.y, 2.2, 14, () => this._aerial(w.x, w.y, gk.side, gk));
  }

  _aerial(x, y, side, passer) {
    if (this._checkOut()) return;
    const cands = this.allOn().filter(p => p.pos !== 'GK').map(p => ({ p, d: hyp(p.x - x, p.y - y) })).filter(o => o.d < 6).sort((a, b) => a.d - b.d);
    const a = cands.find(o => o.p.side === side), d = cands.find(o => o.p.side !== side);
    if (!a && !d) { this._loose(x, y); return; }
    if (!a || !d) { const w = (a || d).p; this._setOwner(w); if (w.side === side && passer) { this.teams[side].stats.passOk++; } return; }
    const sa = this.comp(a.p, 'header') - a.d * 0.3 + (this.teams[side].tp.style === 'hoof' ? 0.05 : 0), sd = this.comp(d.p, 'aerialDef') - d.d * 0.3 + (this.teams[d.p.side].tp.marking === 'man' ? 0.25 : 0);
    const win = this.rng() < sig((sa - sd) * 0.45) ? a.p : d.p;
    this._injuryCheck([a.p, d.p], 0.0008);
    if (this.mode !== 'play') return;
    // 헤딩으로 떨어뜨린 공
    const mates = this.onPitch(win.side).filter(p => p !== win && hyp(p.x - win.x, p.y - win.y) < 15);
    if (mates.length && this.rng() < 0.6) { const m = mates[(this.rng() * mates.length) | 0]; this.ball.lastTouch = win.side; this._flight(m.x, m.y, 0.8, 1.5, () => this._receive(m, win)); }
    else this._loose(win.x + (this.rng() - 0.5) * 6, win.y + (this.rng() - 0.5) * 6);
  }

  _weakFoot(pl) { return pl.rp.foot !== '양발' && this.rng() < 0.28; }

  // ---------- 크로스 / 세트피스 공중볼 ----------
  _doCross(pl, kind) {
    const t = this.teams[pl.side], o = this.teams[1 - pl.side];
    pl.dribTo = null;
    this.lastPasser = pl.key;
    const ttp = t.tp, otp = o.tp;
    const lowCross = kind === 'cross' && (ttp.final === 'low' || (ttp.final === 'mixed' && this.rng() < 0.3));
    const atk = this.onPitch(t.side).filter(p => p !== pl && p.pos !== 'GK' && this.pu(p) > (lowCross ? 78 : 82) && Math.abs(this.pv(p) - 34) < 20);
    const cornerSideV = this.pv(pl) < 34 ? -1 : 1;
    let tgtU = 94 + this.rng() * 6, tgtV = 34 + (this.rng() - 0.5) * 14;
    if (kind === 'corner_near') { tgtU = 99; tgtV = 34 + cornerSideV * 4; }
    if (kind === 'corner_far') { tgtU = 95; tgtV = 34 - cornerSideV * 7; }
    if (lowCross) { tgtU = 92; tgtV = 34 + (this.rng() - 0.5) * 10; }
    const tw = this.wc(t, tgtU, tgtV);
    const sk = kind === 'throw' ? (this.val(pl, 'strength') * 0.5 + this.comp(pl, 'cross') * 0.5) : kind === 'fk' ? this.comp(pl, 'fk') * 0.5 + this.comp(pl, 'cross') * 0.5 : this.comp(pl, 'cross');
    const setp = kind !== 'cross';
    let good = 0.42 + 0.055 * (sk - 4) + (setp ? 0.05 : 0) - (this.weather === 'wind' ? 0.08 : 0);
    if (otp.lineBase <= 22) good += otp.lineBase <= 15 ? 0.08 : 0.05;   // 내려선 수비 상대로는 크로스가 통한다
    if (otp.dwf <= 0.56 && kind === 'cross') good += 0.06;
    if (ttp.final === 'early' && otp.lineBase >= 41) good += 0.07;
    if (ttp.final === 'high' && otp.marking === 'zonal') good -= 0.04;
    if (lowCross && otp.marking === 'zonal') good += 0.05;
    if (ttp.style === 'wing' && kind === 'cross') good += 0.02;
    if (kind === 'corner_near' && otp.marking === 'zonal') good += 0.05;
    if (kind === 'cross' && this._weakFoot(pl)) good -= 0.07 * WEAK_PEN[pl.rp.weakFoot];
    if (kind !== 'throw') { t.stats.passes++; pl.st.passes++; }
    const gk = this.gk(o.side);
    this.ball.lastTouch = pl.side;
    const h = lowCross ? 0.4 : kind === 'throw' ? 5 : kind === 'corner_near' ? 5 : 7;
    this._flight(tw.x, tw.y, 1.3, h, () => {
      if (!atk.length || this.rng() > good) {
        // 수비 걷어냄
        const dfn = this.onPitch(o.side).filter(p => p.pos !== 'GK').sort((a, b) => hyp(a.x - tw.x, a.y - tw.y) - hyp(b.x - tw.x, b.y - tw.y))[0];
        if (dfn && this.rng() < 0.7) {
          this.ball.lastTouch = o.side;
          if (this.rng() < 0.3) { this._setRestart('corner', t.side, t.dir === 1 ? L : 0, this.rng() < 0.5 ? 0 : W, 6); this._ev('corner', `수비가 걷어낸 공이 라인 밖으로, 코너킥!`, t.side); return; }
          const cw = this.wc(t, 62 + this.rng() * 15, 10 + this.rng() * 48);
          this._flight(cw.x, cw.y, 1.2, 6, () => this._aerial(cw.x, cw.y, o.side, dfn));
        } else if (gk && this.rng() < 0.6) { this._setOwner(gk); gk.st.saves++; this._ev('save', `🧤 ${gk.name}가 크로스를 안전하게 잡아냅니다.`, o.side); }
        else { this.ball.lastTouch = t.side; const ox = t.dir === 1 ? L + 1 : -1; this.ball.x = ox; this._checkOut(); }
        return;
      }
      // 낮은 크로스 (컷백) : 헤딩 대신 발로 마무리
      if (lowCross) {
        const shooter = atk.slice().sort((a, b) => this.comp(b, 'finish') - this.comp(a, 'finish') + (this.rng() - 0.5) * 2)[0];
        const mk = this.onPitch(o.side).filter(p => p.pos !== 'GK').sort((a, b) => hyp(a.x - tw.x, a.y - tw.y) - hyp(b.x - tw.x, b.y - tw.y))[0];
        const ws = this.comp(shooter, 'control') - (mk ? this.comp(mk, 'intercept') : 0) + (otp.marking === 'zonal' ? 0.4 : 0);
        if (mk && this.rng() > sig(ws * 0.5 + 0.2)) { this._setOwner(mk); return; }
        shooter.x = tw.x; shooter.y = tw.y; shooter.assistFrom = pl.key; shooter.assistAt = this.totalTime;
        this.ball.owner = null; this.ball.x = tw.x; this.ball.y = tw.y;
        this._shoot(shooter, 'normal'); return;
      }
      // GK 공중볼 처리
      if (gk && this.rng() < 0.1 + 0.03 * (this.comp(gk, 'claim') - 4) - (kind === 'corner_far' ? 0.03 : 0)) {
        this._setOwner(gk); gk.st.saves++; this.rate(gk, 0.05);
        this._ev('save', `🧤 ${gk.name}, 높이 뛰어올라 공을 펀칭... 아니 캐치합니다!`, o.side); return;
      }
      // 공격수 선택 (헤딩 능력 가중)
      const weights = atk.map(p => Math.max(0.3, this.comp(p, 'header')) ** (kind === 'corner_far' ? 3 : 2));
      let r = this.rng() * weights.reduce((a, b) => a + b, 0), target = atk[0];
      for (let i = 0; i < atk.length; i++) { r -= weights[i]; if (r <= 0) { target = atk[i]; break; } }
      const marker = this.onPitch(o.side).filter(p => p.pos !== 'GK').sort((a, b) => hyp(a.x - target.x, a.y - target.y) - hyp(b.x - target.x, b.y - target.y))[0];
      const sa = this.comp(target, 'header') + (setp && ttp.final === 'setpiece' ? 0.4 : 0) + (kind === 'corner_near' && otp.marking === 'zonal' ? 0.3 : 0) + (kind === 'corner_far' ? (HEIGHT_B[target.rp.height] || 0) * 0.5 : 0);
      const sd = marker ? this.comp(marker, 'aerialDef') + (otp.marking === 'man' ? 0.25 : 0) + (otp.marking === 'zonal' && ttp.final === 'high' ? 0.2 : 0) : 0;
      const md = marker ? hyp(marker.x - target.x, marker.y - target.y) : 10;
      const win = this.rng() < sig((sa - sd) * 0.5 - 0.1 + (md > 3 ? 0.8 : 0));
      if (marker) this._injuryCheck([target, marker], 0.001);
      if (this.mode !== 'play' || !target.onPitch) return;
      // 공중 경합 중 파울
      if (marker && this.rng() < 0.05) { this._foul(marker, target, 'aerial'); return; }
      if (win) {
        target.x = tw.x; target.y = tw.y;
        target.assistFrom = pl.key; target.assistAt = this.totalTime;
        this.ball.owner = null; this.ball.x = tw.x; this.ball.y = tw.y;
        this._shoot(target, kind === 'cross' && this.rng() < 0.3 ? 'volley' : 'header');
      } else {
        this.ball.lastTouch = o.side;
        if (this.rng() < (ttp.final === 'setpiece' ? 0.5 : 0.35)) { this._setRestart('corner', t.side, t.dir === 1 ? L : 0, this.rng() < 0.5 ? 0 : W, 6); }
        else { const cw = this.wc(t, 64 + this.rng() * 14, 12 + this.rng() * 44); this._flight(cw.x, cw.y, 1.1, 5, () => this._aerial(cw.x, cw.y, o.side, marker)); }
      }
    });
  }

  // ---------- 슈팅 ----------
  _shoot(pl, kind) {
    const t = this.teams[pl.side], o = this.teams[1 - pl.side];
    const u = this.pu(pl), v = this.pv(pl);
    const dist = hyp(L - u, 34 - v);
    const cos = (L - u) / Math.max(dist, 0.5);
    let sk = kind === 'header' ? this.comp(pl, 'header') : kind === 'volley' ? this.comp(pl, 'volley') : kind === 'fk' ? this.comp(pl, 'fk') : kind === 'fk2' ? this.comp(pl, 'longShot') + 0.3 : dist > 20 ? this.comp(pl, 'longShot') : this.comp(pl, 'finish');
    if (kind !== 'header' && this._weakFoot(pl)) sk -= WEAK_PEN[pl.rp.weakFoot];
    const press = kind === 'fk' || kind === 'fk2' ? 0 : this.onPitch(o.side).filter(q => hyp(q.x - pl.x, q.y - pl.y) < 2.5).length;
    sk -= 0.5 * press;
    if (pl.traits.includes('강심장') && dist < 16) sk += 0.5;
    t.stats.shots++; pl.st.shots++;
    t.stats.xg += kind === 'fk' || kind === 'fk2' ? 0.06 : this._xg(u, v) * (kind === 'header' ? 0.8 : 1);
    pl.dribTo = null;
    const gk = this.gk(o.side);
    const goalX = t.dir === 1 ? L : 0;
    this.ball.lastTouch = pl.side;
    // 블록
    let block = 0;
    if (kind === 'fk') block = 0.2;
    if (kind === 'fk2') block = 0.12;
    else if (kind === 'normal') for (const b of this._laneBlockers(pl, goalX, W / 2)) block += 0.17 * (0.6 + 0.08 * this.comp(b.q, 'slide'));
    if (o.tp.lineBase <= 22 && kind === 'normal') block += o.tp.lineBase <= 15 ? 0.22 : 0.17;
    if (o.tp.style === 'bus' && kind === 'normal') block += 0.12;
    if (t.tp.final === 'shoot' && o.tp.lineBase <= 22 && dist > 16) block -= 0.06;
    block = Math.min(block, 0.55);
    let pOn = clamp(0.37 + 0.05 * (sk - 3.5) - 0.008 * Math.max(0, dist - 8) + 0.12 * (cos - 0.7), 0.1, 0.78);
    if (this.weather === 'wind' && dist > 18) pOn -= 0.07;
    if (this.weather === 'rain') pOn -= 0.02;
    if (kind === 'header') pOn -= 0.06;
    if (o.tp.style === 'bus') pOn -= 0.04;
    if (t.tp.final === 'patient') pOn += 0.06;
    if (o.tp.lineBase <= 22 && dist > 16) pOn -= t.tp.final === 'shoot' ? 0.02 : 0.07;
    const gkS = gk ? this.comp(gk, 'shotStop') + (gk.pos === 'GK' ? 0 : -2) : 0;
    let pG = clamp(1.85 * Math.exp(-dist / 11.5) * (kind === 'header' ? 0.85 : 1) + 0.03 * (sk - 3.5) - 0.04 * (gkS - 4.5), 0.03, 0.88);
    if (t.tp.final === 'patient') pG += 0.04;
    if (t.tp.style === 'tiki' && dist < 18) pG += 0.03;
    if (!gk) pG = 0.95;
    const big = dist < 12 && press === 0;
    { const ps = this.poss;
      if (ps && ps.side === pl.side && ps.passes >= 4 && ps.u < 45 && this.totalTime - ps.t < 35) this.mark(ps.t - 1 - this.totalTime, 3, 5, ps.u < 20 ? '⚡ 골키퍼부터 시작된 빌드업' : '⚡ 멋진 빌드업');
      else this.mark(-7, 2, dist < 20 ? 4 : 3, '💥 슈팅'); }
    this._d('shot_d' + Math.min(30, Math.floor(dist / 5) * 5));
    const desc = kind === 'header' ? '헤딩슛' : kind === 'volley' ? '발리슛' : kind === 'fk' || kind === 'fk2' ? '프리킥' : dist > 20 ? '중거리슛' : '슈팅';
    const roll = this.rng();
    let outcome;
    if (this.rng() < block) outcome = 'block';
    else if (roll < pOn) outcome = this.rng() < pG ? 'goal' : 'save';
    else outcome = this.rng() < 0.035 ? 'post' : 'miss';
    let ty = W / 2 + (this.rng() - 0.5) * 2 * (outcome === 'goal' || outcome === 'save' ? GOAL_HALF * 0.9 : GOAL_HALF + 2 + this.rng() * 5);
    if (outcome === 'post') ty = W / 2 + (this.rng() < 0.5 ? -1 : 1) * GOAL_HALF;
    const speed = 22 + 2 * this.val(pl, 'shotPower');
    const dur = Math.max(0.3, hyp(goalX - this.ball.x, ty - this.ball.y) / speed);
    const h = outcome === 'miss' && this.rng() < 0.5 ? 4 : kind === 'header' ? 1 : 1.2;
    if (big && outcome !== 'goal' && this.rng() < 0.6) this._ev('chance', `😱 ${pl.name}, 결정적인 찬스를 놓칩니다!`, t.side);
    if (outcome === 'block') {
      const bl = this._laneBlockers(pl, goalX, W / 2)[0];
      const bx = bl ? bl.q.x : this.ball.x + t.dir * 3, by = bl ? bl.q.y : this.ball.y;
      this._flight(bx, by, 0.25, 0.5, () => {
        this._ev('block', `🛡 ${pl.name}의 ${desc}, 수비가 몸으로 막아냅니다!`, t.side);
        if (bl) this.rate(bl.q, 0.12);
        if (this.rng() < (t.tp.final === 'setpiece' ? 0.6 : 0.4)) this._setRestart('corner', t.side, goalX, this.rng() < 0.5 ? 0 : W, 6);
        else this._loose(bx - t.dir * 4, by + (this.rng() - 0.5) * 8, -t.dir * 3, 0);
      });
      return;
    }
    this._flight(goalX, ty, dur, h, () => {
      if (outcome === 'goal') this._goal(pl, desc);
      else if (outcome === 'save') {
        t.stats.sot++; o.stats.saves++;
        if (gk) { gk.st.saves++; this.rate(gk, dist < 14 ? 0.2 : 0.1); }
        this.rate(pl, 0.05);
        const glt = dist < 9 && this.rng() < 0.07;
        if (glt) this._ev('glt', `📡 골라인 판독기 확인... 공이 라인을 완전히 넘지 않았습니다! 노골!`, t.side, { big: true });
        const catchP = gk ? 0.35 + 0.04 * (this.comp(gk, 'shotStop') - 4) - (dist < 12 ? 0.15 : 0) - (this.weather === 'rain' ? 0.15 : 0) : 0;
        if (gk && this.rng() < catchP) {
          this._ev('save', `🧤 ${pl.name}의 ${desc}! ${gk.name}가 잡아냅니다.`, t.side);
          gk.x = this.ball.x - t.dir * 0.5; gk.y = this.ball.y; this._setOwner(gk);
        } else if (this.rng() < 0.45) {
          this._ev('save', `🧤 ${pl.name}의 ${desc}! ${gk ? gk.name : '수비'}의 슈퍼 세이브! 코너킥!`, t.side, { big: dist < 14 });
          this._setRestart('corner', t.side, goalX, ty < W / 2 ? 0 : W, 6);
        } else {
          this._ev('save', `🧤 ${pl.name}의 ${desc}! ${gk ? gk.name : '수비'}가 쳐냅니다! 리바운드!`, t.side);
          this._loose(goalX - t.dir * (5 + this.rng() * 6), W / 2 + (this.rng() - 0.5) * 16);
        }
      } else if (outcome === 'post') {
        this._ev('post', `🥅 ${pl.name}의 ${desc}이 골대를 맞고 나옵니다!!`, t.side, { big: true });
        this._loose(goalX - t.dir * 6, W / 2 + (this.rng() - 0.5) * 14, -t.dir * 3, 0);
      } else {
        if (dist < 16 || this.rng() < 0.2) this._ev('miss', `${pl.name}의 ${desc}, 골문을 벗어납니다.`, t.side);
        this.ball.x = goalX + t.dir; this.ball.y = ty; this.ball.lastTouch = t.side;
        this._setRestart('goalkick', o.side, t.dir === 1 ? L - 5.5 : 5.5, W / 2 + (this.rng() - 0.5) * 18, 4);
      }
    });
  }

  _goal(pl, desc) {
    const t = this.teams[pl.side], o = this.teams[1 - pl.side];
    t.score++; t.stats.sot++;
    pl.st.goals++; pl.st.shots;
    this.rate(pl, 1.0);
    let assist = null;
    if (pl.assistFrom && this.totalTime - (pl.assistAt || 0) < 8 && pl.assistFrom !== pl.key) { assist = this.players[pl.assistFrom]; assist.st.assists++; this.rate(assist, 0.6); }
    const gk = this.gk(o.side); if (gk) this.rate(gk, -0.45);
    for (const d of this.onPitch(o.side)) if (d !== gk && ['CB', 'LB', 'RB', 'CDM'].includes(d.pos)) this.rate(d, -0.12);
    this.stopCount.goals++;
    this.mode = 'goal'; this.restartTimer = 5; this.goalKickoffSide = o.side;
    this.ball.owner = null; this.ball.flight = null;
    const score = `${this.teams[0].score} : ${this.teams[1].score}`;
    this._ev('goal', `⚽ 골!!! ${pl.name}의 ${desc}! ${assist ? `(도움: ${assist.name}) ` : ''}${score}`, t.side, { big: true, scorer: pl.id, assist: assist && assist.id, replay: true });
    this._replayFor = this.events.length - 1; this._replayAt = this.totalTime + 0.75;
    this.shock(pl.side, 7); this.shock(o.side, -9);
    if (this.rng() < 0.05) this._ev('glt', `📡 골라인 판독기: 공이 라인을 완전히 넘었습니다. 골 인정!`, t.side);
    // VAR 검토
    const om = this.offsideMiss && this.offsideMiss.side === pl.side && this.totalTime - this.offsideMiss.at < 15 ? this.offsideMiss : null;
    this.offsideMiss = null;
    if (om || this.rng() < 0.15) {
      this.stopCount.var++;
      const ev = this.events[this.events.length - 1];
      this._sched(2, () => this._ev('var', `📺 VAR 판독 중... 득점 상황을 다시 확인합니다.`, -1, { big: true }));
      const job = {
        at: this.totalTime + 7, blocking: true, fn: () => {
          if (om && this.rng() < 0.93) {
            t.score--; pl.st.goals--; this.rate(pl, -1.0); if (assist) { assist.st.assists--; this.rate(assist, -0.6); }
            ev.cancelled = true;
            this._ev('var', `❌ VAR 결과: ${om.name} 오프사이드! 골이 취소됩니다! (${this.teams[0].score} : ${this.teams[1].score})`, -1, { big: true, cancel: true });
            this.shock(pl.side, -10); this.shock(o.side, 8);
            this.goalKickoffSide = null;
            const w = this.wc(t, 70, 34);
            this.mode = 'play';
            this._setRestart('fk', o.side, w.x, w.y, 2);
          } else {
            this._ev('var', om ? `✅ VAR 결과: 오프사이드 아님... 골 인정! (오심 논란이 남겠네요)` : `✅ VAR 결과: 이상 없음, 골 인정!`, -1);
          }
        },
      };
      this.scheduled.push(job);
      this.restartTimer = 9;
    }
  }

  // ---------- 페널티킥 ----------
  _doPenalty(taker) {
    const t = this.teams[taker.side], o = this.teams[1 - taker.side];
    const gk = this.gk(o.side);
    const res = this._pkRoll(taker, gk, false);
    const goalX = t.dir === 1 ? L : 0;
    const ty = W / 2 + (this.rng() - 0.5) * 2 * (res === 'miss' ? 5.5 : 3);
    t.stats.shots++; taker.st.shots++;
    this._flight(goalX, ty, 0.5, res === 'miss' ? 3 : 1, () => {
      if (res === 'goal') this._goal(taker, '페널티킥');
      else if (res === 'save') {
        t.stats.sot++; o.stats.saves++; if (gk) { gk.st.saves++; this.rate(gk, 0.8); }
        this._ev('save', `🧤 ${gk ? gk.name : '골키퍼'}, 페널티킥을 막아냅니다!!!`, o.side, { big: true });
        this.shock(o.side, 6); this.shock(t.side, -6);
        this._loose(goalX - t.dir * 6, W / 2 + (this.rng() - 0.5) * 10);
      } else {
        this._ev('miss', `😱 ${taker.name}의 페널티킥이 골문을 벗어납니다!`, t.side, { big: true });
        this.shock(t.side, -6); this.rate(taker, -0.6);
        this._setRestart('goalkick', o.side, t.dir === 1 ? L - 5.5 : 5.5, W / 2, 4);
      }
    });
  }
  _pkRoll(taker, gk, shootout) {
    let sk = this.comp(taker, 'pk');
    if (taker.traits.includes('강심장')) sk += 0.8;
    if (shootout) sk -= (100 - taker.mental) * 0.012;
    const gs = gk ? this.comp(gk, 'shotStop') : 0;
    const pMiss = clamp(0.09 - 0.012 * (sk - 4), 0.02, 0.2);
    const pSave = clamp(0.17 - 0.02 * (sk - 4) + 0.025 * (gs - 4), 0.05, 0.35);
    const r = this.rng();
    return r < pMiss ? 'miss' : r < pMiss + pSave ? 'save' : 'goal';
  }

  _startPens() {
    this.state = 'pens';
    this.pens = { score: [0, 0], kicks: [[], []], turn: 0, timer: 3, round: 0 };
    this._ev('pens', `🎯 승부차기에 돌입합니다!`, -1, { big: true });
    for (const t of this.teams) {
      const ps = this.onPitch(t.side).filter(p => p.pos !== 'GK' || this.onPitch(t.side).length < 3);
      const order = ps.slice().sort((a, b) => this.comp(b, 'pk') - this.comp(a, 'pk'));
      if (t.takers.pk) { const i = order.findIndex(p => p.id === t.takers.pk); if (i > 0) order.unshift(order.splice(i, 1)[0]); }
      const gkp = this.gk(t.side); if (gkp && !order.includes(gkp)) order.push(gkp);
      t.pkOrder = order.map(p => p.key);
    }
    this.ball.x = L - 11; this.ball.y = W / 2;
    for (const p of this.allOn()) { if (p.pos !== 'GK') { p.x = L / 2 + (this.rng() - 0.5) * 10; p.y = W / 2 + (p.side ? 4 : -4) + (this.rng() - 0.5) * 4; } }
  }

  _stepPens() {
    const P = this.pens;
    this.totalTime += DT;
    this._moveAll();
    P.timer -= DT;
    if (P.timer > 0) return;
    const side = P.turn;
    const t = this.teams[side], o = this.teams[1 - side];
    const idx = P.kicks[side].length;
    const taker = this.players[t.pkOrder[idx % t.pkOrder.length]];
    const gk = this.gk(o.side);
    // 승부차기는 오른쪽 골대에서
    if (gk) { gk.x = L - 0.5; gk.y = W / 2; }
    taker.x = L - 12; taker.y = W / 2;
    this.ball.x = L - 11; this.ball.y = W / 2; this.ball.z = 0;
    const res = this._pkRoll(taker, gk, true);
    const ty = W / 2 + (this.rng() - 0.5) * 2 * (res === 'miss' ? 5.5 : 3);
    this.ball.owner = null; this.ball.flight = { x0: L - 11, y0: W / 2, x1: L, y1: ty, t: 0, dur: 0.5, h: res === 'miss' ? 3 : 1, done: () => { } };
    P.kicks[side].push(res === 'goal');
    if (res === 'goal') P.score[side]++;
    this._ev('penkick', `${t.name} ${idx + 1}번 키커 ${taker.name}... ${res === 'goal' ? '⚽ 성공!' : res === 'save' ? '🧤 막혔습니다!' : '❌ 실축!'}  (${P.score[0]} : ${P.score[1]})`, side, { big: true, pk: res === 'goal' });
    if (res !== 'goal') this.shock(side, -5);
    // 종료 판정
    const k0 = P.kicks[0].length, k1 = P.kicks[1].length;
    const done = (() => {
      if (k0 <= 5 && k1 <= 5) {
        const rem0 = 5 - k0, rem1 = 5 - k1;
        if (P.score[0] + rem0 < P.score[1] || P.score[1] + rem1 < P.score[0]) return true;
        if (k0 === 5 && k1 === 5) return P.score[0] !== P.score[1];
        return false;
      }
      return k0 === k1 && P.score[0] !== P.score[1];
    })();
    P.turn = 1 - side; P.timer = 3;
    if (done) { this._sched(0, () => { }); this._finish(); }
  }

  // ---------- 태클 / 파울 ----------
  _tackles() {
    const b = this.ball;
    if (!b.owner) return;
    const pl = this.players[b.owner];
    for (const q of this.onPitch(1 - pl.side)) {
      if (q.cool > 0) { q.cool -= DT; continue; }
      const d = hyp(q.x - pl.x, q.y - pl.y);
      if (d > 2.2) continue;
      const tac = this.teams[q.side].tactic.tackle;
      const aggr = { careful: 0.7, normal: 1, hard: 1.3 }[tac] || 1;
      if (pl.dribTo && d < 1.5 && this.rng() < 0.4) { this._duel(q, pl, tac); return; }
      const boxD = this.pu(pl) > 83 && d < 2.0;
      if (boxD && this.rng() < 0.08 * (this.teams[q.side].tp.lineBase <= 22 ? 2.2 : 1)) { this._duel(q, pl, tac); return; }
      if (this.rng() > (this.pu(pl) > 68 ? 0.08 : 0.045) * aggr * (0.8 + 0.05 * this.val(q, 'aggression'))) continue;
      this._duel(q, pl, tac);
      return;
    }
  }

  _duel(def, att, tac) {
    this._d('duel' + (att.dribTo ? '_drib' : '_hold'));
    const t = this.teams[def.side];
    const qu = this.pu(def);
    const slideP = tac === 'hard' ? 0.45 : tac === 'careful' ? 0.12 : 0.25;
    const sliding = this.rng() < slideP;
    const ds = (sliding ? this.comp(def, 'slide') : this.comp(def, 'tackle')) + 0.25 * this.comp(def, 'duel') + (tac === 'hard' ? 0.35 : tac === 'careful' ? -0.3 : 0)
      + (this.teams[att.side].tp.focus === 'center' && this.teams[def.side].tp.dwf < 0.8 ? 0.1 : 0)
      + (this.teams[def.side].tp.lineBase <= 22 && this.pu(def) < 36 ? 0.55 : 0)
      + (this.teams[def.side].tp.style === 'bus' && this.pu(def) < 25 ? 0.5 : 0)
      + (this.teams[def.side].tp.marking === 'man' ? 0.15 : 0)
      + (this.teams[def.side].tp.style === 'catenaccio' ? 0.15 : 0)
      - (this.teams[def.side].tp.lineBase >= 41 && this.pu(att) > 50 ? (this.teams[def.side].tp.lineBase >= 47 ? 0.55 : 0.4) : 0);
    const as = this.comp(att, 'dribble') + 0.25 * this.comp(att, 'duel');
    const pWin = sig((ds - as) * 0.3 + 0.45 + (sliding ? 0.15 : 0));
    let pf = 0.025 + (sliding ? 0.03 : 0) + (tac === 'hard' ? 0.03 : tac === 'careful' ? -0.015 : 0);
    pf += (100 - def.mental) * 0.0008 + 0.005 * (this.val(def, 'aggression') - 4);
    if (def.traits.includes('다혈질')) pf += 0.02;
    def.cool = 1.2;
    const win = this.rng() < pWin;
    if (!win) pf *= 1.25;
    pf *= 0.32;
    if (this.teams[att.side].tp.final === 'setpiece' && this.pu(att) > 60) pf *= 1.4;
    if (this.pu(att) > BOX_U - 4) pf *= this.teams[def.side].tp.lineBase <= 22 ? 0.1 : 0.17;
    if (def.yellow) pf *= 0.4;
    this._injuryCheck([att, def], (sliding ? 0.0008 : 0.0004) * (this.weather === 'rain' ? 1.6 : 1));
    if (this.mode !== 'play' || !att.onPitch || !def.onPitch) return;   // 부상으로 경기가 멈췄으면 중단
    if (this.rng() < pf) { this._foul(def, att, sliding ? 'slide' : 'stand'); return; }
    // 박스 안 시뮬레이션 (오심 유도)
    const au = this.pu(att), av = this.pv(att);
    if (win) {
      t.stats.tackles++; def.st.tackles++; this.rate(def, 0.025); this.rate(att, -0.02);
      if (au > 80) this.mark(-5, 1, 3, '🛡 나이스 수비');
      if (au > BOX_U && Math.abs(av - 34) < BOX_HALF && this.rng() < 0.004) { this._wrongPenalty(def, att); return; }
      if (this.rng() < 0.7) this._setOwner(def);
      else this._loose(def.x + (this.rng() - 0.5) * 6, def.y + (this.rng() - 0.5) * 6, (this.rng() - 0.5) * 4, (this.rng() - 0.5) * 4);
      if (sliding && this.rng() < 0.04) this._ev('tackle', `🦵 ${def.name}의 깔끔한 슬라이딩 태클!`, def.side);
    } else {
      def.cool = 2.2; this.rate(att, 0.03); this.rate(def, -0.02);
      if (au > 75 && this.rng() < 0.05) this._ev('dribble', `🔥 ${att.name}, ${def.name}를 제치고 돌파합니다!`, att.side);
    }
  }

  _foul(def, att, kind) {
    this._d('foul_' + kind + (this.pu(att) > BOX_U ? '_deep' : ''));
    const t = this.teams[def.side], ta = this.teams[att.side];
    const au = this.pu(att), av = this.pv(att);
    t.stats.fouls++;
    const inBox = au > BOX_U && Math.abs(av - 34) < BOX_HALF;
    // 심판이 박스 안 파울을 놓치는 오심
    if (inBox && this.rng() < 0.08) {
      this._ev('wrongcall', `😮 박스 안에서 ${att.name}가 넘어졌는데... 주심은 그대로 진행! `, att.side, { big: true });
      this.stopCount.var++;
      this._sched(3, () => {
        if (this.rng() < 0.65 && this.mode === 'play') {
          this._ev('var', `📺 VAR 온필드 리뷰! ... 판정 번복, 페널티킥 선언!`, att.side, { big: true });
          const w = this.wc(ta, L - 11, 34); this._setRestart('pk', att.side, w.x, w.y, 6);
        } else this._ev('var', `📺 VAR 확인 결과 그대로 진행... 오심 논란이 일어납니다.`, -1);
      });
      if (this.rng() < 0.7) this._setOwner(def); else this._loose(att.x, att.y);
      return;
    }
    const lastMan = au > 80 && Math.abs(av - 34) < 18 && this.onPitch(def.side).filter(p => p !== def && p.pos !== 'GK' && this.pu(p) < L - au).length === 0;
    let pY = 0.05 + (kind === 'slide' ? 0.07 : 0) + (t.tactic.tackle === 'hard' ? 0.06 : 0) + (100 - def.mental) * 0.002 + (au > 70 ? 0.08 : 0);
    if (def.traits.includes('다혈질')) pY += 0.05;
    if (def.yellow) pY *= 0.45;
    let pR = 0.002 + (kind === 'slide' ? 0.003 : 0) + (t.tactic.tackle === 'hard' ? 0.004 : 0) + (def.mental < 30 ? 0.01 : 0);
    if (lastMan && !inBox) pR += 0.08;
    this.shock(att.side, 0); this.pshock(att, -2); this.pshock(def, -2);
    const w = { x: att.x, y: att.y };
    // 부상 (파울 당한 선수)
    if (this.rng() < 0.02 * this._fragile(att)) this._sched(0.1, () => this._injure(att, '파울'));
    const card = this.rng() < pR ? 'red' : this.rng() < pY ? 'yellow' : null;
    if (inBox) {
      this._ev('foul', `🟥 박스 안에서 ${def.name}의 파울! 페널티킥!!`, att.side, { big: true });
      const pw = this.wc(ta, L - 11, 34);
      this._setRestart('pk', att.side, pw.x, pw.y, 7);
      this.shock(att.side, 3);
    } else {
      this._ev('foul', `${def.name}, ${att.name}에게 ${kind === 'slide' ? '깊은 슬라이딩 태클' : '파울'}.`, def.side);
      this._setRestart('fk', att.side, w.x, w.y, au > 70 ? 5 : 2.5);
    }
    if (card) this._card(def, card, lastMan);
  }

  _card(pl, card, lastMan) {
    const t = this.teams[pl.side];
    this.stopCount.cards++;
    if (card === 'yellow') {
      pl.yellow++; t.stats.yc++; this.rate(pl, -0.3); this.pshock(pl, -8);
      if (pl.yellow >= 2) {
        t.stats.rc++;
        this._ev('red', `🟨🟨➜🟥 ${pl.name} 경고 누적 퇴장!!`, pl.side, { big: true });
        this._sendOff(pl);
      } else this._ev('yellow', `🟨 ${pl.name} 옐로카드.`, pl.side);
    } else {
      this._ev('red', `🟥 ${pl.name} 다이렉트 레드카드!!${lastMan ? ' (명백한 득점 기회 저지)' : ''}`, pl.side, { big: true });
      // VAR 검토: 과한 판정이면 경고로 감경
      this.stopCount.var++;
      const harsh = !lastMan && this.rng() < 0.45;
      this._sendOff(pl);
      t.stats.rc++;
      if (harsh) {
        this._sched(3, () => {
          if (this.rng() < 0.7) {
            this._ev('var', `📺 VAR 온필드 리뷰... 레드카드 취소, 옐로카드로 감경됩니다!`, pl.side, { big: true });
            t.stats.rc--; pl.red = false; pl.yellow++; t.stats.yc++;
            if (pl.yellow >= 2) { this._ev('red', `...하지만 이미 경고가 있어 결국 퇴장!`, pl.side); pl.red = true; t.stats.rc++; return; }
            pl.onPitch = true;
          } else this._ev('var', `📺 VAR 확인 결과 레드카드 유지.`, -1);
        });
      }
    }
  }

  _sendOff(pl) {
    const t = this.teams[pl.side];
    pl.red = true; pl.onPitch = false;
    this.rate(pl, -1.5);
    this.shock(pl.side, -6);
    if (pl.pos === 'GK') this._replaceGK(pl.side, pl);
  }

  _replaceGK(side, oldGk) {
    const t = this.teams[side];
    const gi = t.slots.findIndex(s => s.pos === 'GK');
    const benchGk = t.bench.map(k => this.players[k]).find(p => p.rp.positions[0] === 'GK' && !t.subbedOff.has(p.key));
    if (benchGk && t.subsUsed < 5) {
      // 필드 플레이어를 빼고 GK 투입
      const outs = this.onPitch(side).filter(p => p.pos !== 'GK').sort((a, b) => b.slot - a.slot);
      const out = outs[0];
      if (out) {
        t.lineup[gi] = benchGk.key; t.lineup[out.slot] = null;
        t.bench = t.bench.filter(k => k !== benchGk.key); t.bench.push(out.key); t.subbedOff.add(out.key);
        out.onPitch = false; benchGk.onPitch = true; benchGk.slot = gi; benchGk.pos = 'GK'; benchGk.fit = positionFit(benchGk.rp, 'GK');
        t.subsUsed++; t.windowsUsed++;
        this._ev('sub', `🔁 ${t.name}: ${out.name} OUT ➜ 골키퍼 ${benchGk.name} IN`, side);
        return;
      }
    }
    const fp = this.onPitch(side).filter(p => p.pos !== 'GK').sort((a, b) => this.comp(b, 'shotStop') - this.comp(a, 'shotStop'))[0];
    if (fp) {
      t.lineup[fp.slot] = null; t.lineup[gi] = fp.key; fp.slot = gi; fp.pos = 'GK'; fp.fit = positionFit(fp.rp, 'GK');
      this._ev('sub', `🧤 ${fp.name}가 골키퍼 장갑을 낍니다!`, side);
    } else t.lineup[gi] = null;
  }

  _wrongPenalty(def, att) {
    const ta = this.teams[att.side];
    this._ev('wrongcall', `😲 ${att.name}가 넘어지자 주심이 페널티킥을 선언합니다!`, att.side, { big: true });
    this.stopCount.var++;
    this.mode = 'restart';
    this.restart = { type: 'hold', side: att.side, x: this.ball.x, y: this.ball.y, timer: 99, taker: null };
    this._sched(4, () => {
      this._ev('var', `📺 VAR 판독 중... 접촉이 있었는지 확인합니다.`, -1, { big: true });
      this._sched(4, () => {
        if (this.rng() < 0.82) {
          this._ev('var', `❌ VAR 결과: 접촉 없음! 페널티킥 취소, ${att.name}에게는 시뮬레이션 경고!`, -1, { big: true });
          this._card(att, 'yellow');
          const t = this.teams[def.side];
          this._setRestart('fk', def.side, att.x, att.y, 2);
        } else {
          this._ev('var', `✅ VAR 결과: 페널티킥 유지. (오심 논란!)`, -1);
          const pw = this.wc(ta, L - 11, 34); this._setRestart('pk', att.side, pw.x, pw.y, 5);
        }
      });
    });
  }

  // ---------- 부상 ----------
  _injuryCheck(ps, base) {
    for (const p of ps) if (p.onPitch && !p.injured && this.rng() < base * this._fragile(p) * 0.6) this._injure(p, '충돌');
  }
  _injure(p, why) {
    if (!p.onPitch || p.injured) return;
    if (this.rng() < 0.4) {
      p.hampered = true;
      this._ev('injury', `🤕 ${p.name}, ${why} 후 통증을 느끼지만 계속 뜁니다.`, p.side);
      this.pshock(p, -5);
      return;
    }
    p.injured = true; this.stopCount.inj++;
    this._ev('injury', `🚑 ${p.name} 부상! (${why}) 더 이상 뛸 수 없습니다.`, p.side, { big: true });
    this.shock(p.side, -3);
    if (this.mode === 'play') {
      const b = this.ball;
      const owner = b.owner ? this.players[b.owner] : null;
      this._setRestart('drop', owner && owner !== p ? owner.side : p.side, b.x, b.y, 3);
    }
  }
  _injurySub(p) {
    const t = this.teams[p.side];
    const slotPos = t.slots[p.slot] ? t.slots[p.slot].pos : 'CM';
    const cands = t.bench.map(k => this.players[k]).filter(c => !t.subbedOff.has(c.key) && !c.injured && !t.pendingSubs.some(s => s.inKey === c.key));
    const ok = t.subsUsed + t.pendingSubs.length < 5 && (t.windowsUsed < 3 || t.pendingSubs.length);
    if (ok && cands.length) {
      const best = cands.sort((a, b) => positionFit(b.rp, slotPos) * posRating(b.rp, slotPos) - positionFit(a.rp, slotPos) * posRating(a.rp, slotPos))[0];
      t.pendingSubs.push({ outKey: p.key, inKey: best.key, auto: true });
      this._applySubs(p.side, false);
    } else {
      p.onPitch = false;
      this._ev('injury', `${t.name}는 교체 카드가 없어 ${p.name} 없이 10명으로 싸웁니다.`, p.side);
      if (p.pos === 'GK') this._replaceGK(p.side, p);
    }
  }

  // ---------- 선수 움직임 ----------
  _slotTarget(p, attacking, ballU, ballV, kickoff) {
    const t = this.teams[p.side];
    const tp = t.tp;
    const s = t.slots[p.slot] || { du: 15, v: 34, pos: 'CM' };
    const wall = false;
    const lineBase = wall ? 16 : tp.lineBase;
    const ment = tp.ment * 5;
    let defLine, stretch, wf, shift;
    if (kickoff) { defLine = 22; stretch = 0.75; wf = 0.85; shift = 0; }
    else if (attacking) {
      defLine = clamp(ballU - 30 + ment, 18, 60);
      stretch = tp.attStretch + ment * 0.012;
      wf = tp.attWf;
      shift = 0.15;
    } else {
      defLine = clamp(Math.min(lineBase + (ballU - 52) * 0.3, ballU - 5), 7, lineBase + 12);
      if (tp.trap && ballU > 40) defLine += 2;
      stretch = wall ? 0.6 : tp.defStretch;
      wf = wall ? 0.56 : tp.dwf; shift = 0.32;
    }
    let du = s.du;
    if (attacking && (s.pos === 'LB' || s.pos === 'RB')) du += tp.fbDu;
    if (attacking && tp.style === 'total' && s.pos !== 'GK' && !['CB'].includes(s.pos)) du += 2;
    let u = defLine + du * stretch;
    if (!attacking && !kickoff && (tp.counter || tp.defStretch >= 0.9) && s.pos === 'ST') u = Math.max(u, defLine + 34);
    let v = 34 + (s.v - 34) * wf + (ballV - 34) * shift;
    if (s.pos === 'GK') { u = attacking ? clamp(defLine * 0.3, 3, 18) : clamp(2 + (ballU < 30 ? 2 : 0), 1, 6); v = 34 + (ballV - 34) * 0.12; }
    return { u: clamp(u, 0.5, L - 0.5), v: clamp(v, 1, W - 1) };
  }

  _moveAll() {
    const b = this.ball;
    const owner = b.owner ? this.players[b.owner] : null;
    const possSide = owner ? owner.side : (b.flight ? b.lastTouch : -1);
    const r = this.mode === 'restart' ? this.restart : null;
    // 루즈볼 추적자
    const chasers = new Set();
    if (!owner && (this.mode === 'play')) {
      const bp = b.flight ? { x: b.flight.x1, y: b.flight.y1 } : { x: b.x + b.vx, y: b.y + b.vy };
      for (const s of [0, 1]) {
        const ps = this.onPitch(s).filter(p => p.pos !== 'GK' || hyp(p.x - bp.x, p.y - bp.y) < 14).map(p => ({ p, d: hyp(p.x - bp.x, p.y - bp.y) })).sort((a, c) => a.d - c.d);
        if (ps[0] && !(b.flight && s === b.lastTouch && ps[0].p.recvAt)) chasers.add(ps[0].p);
        if (ps[1] && ps[1].d < 10) chasers.add(ps[1].p);
      }
    }
    // 압박 담당
    const pressers = new Set();
    if (owner && this.mode === 'play') {
      const ds = 1 - owner.side;
      const tp = this.teams[ds].tp;
      const ou = this.tc(this.teams[ds], owner.x, owner.y).u; // 수비팀 기준 u
      let n = { strong: 2, normal: 1, own: ou < 52 ? 1 : 0, hold: ou < 40 ? 1 : 0 }[tp.press] ?? 1;
      if (this.cpressUntil[ds] > this.totalTime) n = Math.max(n, 2);
      if (ou < (tp.press === 'hold' ? 25 : 35)) n = Math.max(n, 2);
      const near = this.onPitch(ds).filter(p => p.pos !== 'GK').map(p => ({ p, d: hyp(p.x - owner.x, p.y - owner.y) })).sort((a, c) => a.d - c.d);
      for (let i = 0; i < Math.max(1, n) && i < near.length; i++) if (n > 0 || near[i].d < 5) pressers.add(near[i].p);
    }
    const ballSideU = s => this.tc(this.teams[s], b.x, b.y);
    for (const p of this.allOn()) {
      const t = this.teams[p.side];
      const bt = ballSideU(p.side);
      const attacking = possSide === p.side;
      let tu, tv, urgent = false;
      if (p === owner) {
        if (p.dribTo) { tu = null; p.tx = p.dribTo.x; p.ty = p.dribTo.y; urgent = true; }
        else { const st = this._slotTarget(p, true, bt.u, bt.v); const w = this.wc(t, Math.max(st.u, this.pu(p)), st.v); p.tx = (w.x + p.x * 3) / 4; p.ty = (w.y + p.y * 3) / 4; }
      } else if (r) {
        const pos = this._restartPos(p, r, bt);
        p.tx = pos.x; p.ty = pos.y; urgent = pos.urgent;
      } else if (p.recvAt && b.flight) {
        p.tx = p.recvAt.x; p.ty = p.recvAt.y; urgent = true;
      } else if (chasers.has(p)) {
        const bp = b.flight ? { x: b.flight.x1, y: b.flight.y1 } : { x: b.x, y: b.y };
        p.tx = bp.x; p.ty = bp.y; urgent = true;
      } else if (pressers.has(p)) {
        const gx = t.dir === 1 ? 0 : L;
        // 골대 쪽에서 압박
        const dx = gx - owner.x, dy = W / 2 - owner.y, dl = hyp(dx, dy) || 1;
        const gap = p.cool > 0 ? 3 : 1.9;
        p.tx = owner.x + dx / dl * gap; p.ty = owner.y + dy / dl * gap; urgent = true;
      } else {
        const st = this._slotTarget(p, attacking, bt.u, bt.v);
        tu = st.u; tv = st.v;
        if (attacking) {
          const line = this._offLine(p.side);
          const fwd = ['ST', 'LW', 'RW', 'CAM'].includes(p.pos) || ((p.pos === 'LM' || p.pos === 'RM') && t.tp.ment > 0);
          if (p.runT > 0) { tu = Math.min(line + 12, 100); tv = tv + (34 - tv) * 0.3; urgent = true; }
          else {
            if (fwd) tu = Math.max(tu, Math.min(line - 0.6, bt.u + 25));
            if (tu > line - 0.4 && tu > bt.u) tu = Math.max(line - 0.6, bt.u);
          }
          p.runCool -= DT;
          if (fwd && p.runT <= 0 && p.runCool <= 0 && bt.u > 35 && bt.u < 88 && this.pu(p) > line - 4) {
            const otp = this.teams[1 - p.side].tp;
            const pr = (t.tp.tempo === 'fast' ? 0.07 : 0.045) * (this.counterUntil[p.side] > this.totalTime ? 1.8 : 1) * (otp.lineBase >= 47 ? 2.3 : otp.lineBase >= 41 ? 1.9 : 1) * (t.tp.passing === 'space' ? 1.5 : 1) * (t.tp.style === 'total' ? 1.3 : 1);
            if (this.rng() < pr) { p.runT = 3 + this.rng(); p.runCool = 5 + this.rng() * 4; }
          }
        } else {
          // 지역 수비 + 가까운 상대 마크
          if (p.pos !== 'GK') {
            let near = null, nd = 12;
            for (const q of this.onPitch(1 - p.side)) {
              const qt = this.tc(t, q.x, q.y);
              const d = hyp(qt.u - tu, qt.v - tv);
              if (d < nd) { nd = d; near = qt; }
            }
            if (near) { const k = ['CB', 'LB', 'RB', 'CDM'].includes(p.pos) ? 0.5 : 0.3; tu = tu + (near.u - 1.5 - tu) * k; tv = tv + (near.v - tv) * k; }
          }
        }
        const w = this.wc(t, tu, tv); p.tx = w.x; p.ty = w.y;
      }
      if (p.runT > 0) p.runT -= DT;
      this._moveTo(p, urgent, !attacking && possSide >= 0);
    }
  }

  _restartPos(p, r, bt) {
    const t = this.teams[p.side];
    const att = r.side === p.side;
    if (r.taker === p.key) return { x: r.x, y: r.y, urgent: true };
    const ru = this.tc(t, r.x, r.y);
    if (r.type === 'corner' || (r.type === 'fk' && (att ? ru.u : L - ru.u) > 70) || (r.type === 'throw' && att && ru.u > 72)) {
      const s = t.slots[p.slot] || {};
      const h = (p.key.charCodeAt(p.key.length - 1) * 7 + p.slot * 13) % 100 / 100;
      if (p.pos === 'GK') { const w = this.wc(t, att ? 30 : 1.5, 34); return { x: w.x, y: w.y }; }
      if (att) {
        if (['CB', 'ST', 'CAM', 'CDM', 'CM', 'LW', 'RW'].includes(s.pos) && !(s.pos === 'CB' && p.slot % 2 === 0 && t.tp.ment < 0)) {
          const w = this.wc(t, 92 + h * 9, 24 + ((p.slot * 37) % 20)); return { x: w.x, y: w.y, urgent: true };
        }
        const w = this.wc(t, 70 + h * 8, 15 + h * 38); return { x: w.x, y: w.y };
      } else {
        if (s.pos === 'ST' && t.tp.counter) { const w = this.wc(t, 45, 34); return { x: w.x, y: w.y }; }
        const w = this.wc(t, 3 + h * 12, 22 + ((p.slot * 41) % 24)); return { x: w.x, y: w.y, urgent: true };
      }
    }
    if (r.type === 'pk') {
      if (p.pos === 'GK' && !att) { const w = this.wc(t, 0.5, 34); return { x: w.x, y: w.y }; }
      const h = ((p.slot * 37) % 30);
      const w = this.wc(t, att ? 80 : L - 80, 19 + h); return { x: w.x, y: w.y };
    }
    const st = this._slotTarget(p, att, bt.u, bt.v, r.type === 'kickoff');
    let { u, v } = st;
    if (r.type === 'kickoff') u = Math.min(u, 51);
    if (!att) { const d = hyp(p.x - r.x, p.y - r.y); if (d < 9.15) { const w = this.wc(t, u, v); return { x: w.x + (p.x - r.x) * 0.3, y: w.y }; } }
    const w = this.wc(t, u, v); return { x: w.x, y: w.y };
  }

  _moveTo(p, urgent, defending) {
    const dx = p.tx - p.x, dy = p.ty - p.y, d = hyp(dx, dy);
    const ms = this.maxSpeed(p);
    let sp = urgent ? ms : defending ? (d > 2 ? ms * 0.85 : ms * 0.4) : d > 10 ? ms * 0.7 : d > 3 ? ms * 0.45 : ms * 0.25;
    if (this.ball.owner === p.key) sp *= 0.74;
    const step = Math.min(d, sp * DT);
    p._spd = step / DT;
    p.dist += step;
    if (d > 0.01) { p.x += dx / d * step; p.y += dy / d * step; }
    p.x = clamp(p.x, -2, L + 2); p.y = clamp(p.y, -2, W + 2);
  }

  tacticInfo(side) {
    const t = this.teams[side], o = this.teams[1 - side];
    return { my: { ...t.tactic }, opp: { ...o.tactic }, oppFormation: o.formation, edge: t.edge };
  }

  // ---------- 재생 속도용 위험도 ----------
  danger() {
    if (this.state === 'pens') return 1;
    if (this.mode === 'goal') return 0.9;
    if (this.mode === 'restart') return ['corner', 'pk'].includes(this.restart.type) ? 1 : this.restart.type === 'fk' ? 0.6 : 0.1;
    const b = this.ball;
    const side = b.owner ? this.players[b.owner].side : b.lastTouch;
    const u = this.tc(this.teams[side], b.x, b.y).u;
    if (b.flight && b.flight.h > 0 && u > 75) return 1;
    return u > 82 ? 1 : u > 68 ? 0.7 : u > 55 ? 0.3 : 0;
  }

  // ---------- 직렬화 ----------
  order(side) { const t = this.teams[side]; return [...t.lineup.filter(Boolean), ...t.bench].map(k => this.players[k].id); }
  // 경기 시작 시 1회 전송하는 정보
  info() {
    return {
      seed: this.seed, knockout: this.knockout, weather: this.weather,
      teams: this.teams.map(t => ({
        name: t.name, color: t.color, color2: t.color2, formation: t.formation,
        players: Object.values(this.players).filter(p => p.side === t.side).map(p => ({ id: p.id, name: p.name, number: p.number, grades: p.grades })),
      })),
    };
  }
  // 위치 프레임 (자주 전송)
  frame() {
    const b = this.ball;
    const ps = [];
    for (const p of Object.values(this.players)) {
      if (!p.onPitch) continue;
      ps.push(p.side, p.id, Math.round(p.x * 10), Math.round(p.y * 10));
    }
    return {
      c: this.clockSec(), pd: this.period, s: [this.teams[0].score, this.teams[1].score], st: this.state, m: this.mode,
      b: [Math.round(b.x * 10), Math.round(b.y * 10), Math.round(b.z * 10)],
      o: b.owner ? b.owner : null, p: ps, d: [this.teams[0].dir, this.teams[1].dir],
      fl: b.flight ? [Math.round(b.flight.x0 * 10), Math.round(b.flight.y0 * 10), Math.round(b.flight.x1 * 10), Math.round(b.flight.y1 * 10)] : null,
      pen: this.pens ? { s: this.pens.score, k: this.pens.kicks } : null,
    };
  }
  clockSec() { return ([0, 0, 2700, 5400, 6300][this.period] || 0) + this.clock; }
  // 팀 상세 (덜 자주 전송)
  teamDetail(side) {
    const t = this.teams[side];
    const pl = k => {
      const p = this.players[k];
      return { id: p.id, slot: p.slot, pos: p.pos, st: Math.round(p.stamina / p.stMax * 100), mt: Math.round(p.mental), y: p.yellow, r: p.red, inj: p.injured, hp: p.hampered, on: p.onPitch, rt: +p.rating.toFixed(1), fit: p.fit, g: p.st.goals, boost: p.boosts.some(e => e.until > this.totalTime && e.amt > 0), down: p.boosts.some(e => e.until > this.totalTime && e.amt < 0) };
    };
    return {
      side, formation: t.formation, tactic: t.tactic, lineup: t.lineup.map(k => k ? this.players[k].id : null),
      bench: t.bench.map(k => this.players[k].id), players: [...t.lineup.filter(Boolean), ...t.bench].map(pl),
      subsUsed: t.subsUsed, windowsUsed: t.windowsUsed, hiddenUsed: t.hiddenUsed, talks: { ...t.talks }, hidden: t.hiddenCard, pending: t.pendingSubs.length,
      buffs: t.effects.filter(e => e.until > this.totalTime).map(e => ({ amt: e.amt, left: Math.round((e.until - this.totalTime) / 60) })), fit: +t.fit.toFixed(2),
      subbedOff: [...t.subbedOff].map(k => this.players[k].id),
    };
  }
  stats() {
    const tot = this.posTicks[0] + this.posTicks[1] || 1;
    return this.teams.map((t, i) => ({ ...t.stats, poss: Math.round(this.posTicks[i] / tot * 100) }));
  }
  ratings() {
    return Object.values(this.players).filter(p => p.onPitch || p.st.passes || p.red || p.injured || p.slot >= 0 || this.teams[p.side].subbedOff.has(p.key))
      .map(p => ({ side: p.side, id: p.id, name: p.name, rt: +p.rating.toFixed(1), g: p.st.goals, a: p.st.assists }));
  }
}
