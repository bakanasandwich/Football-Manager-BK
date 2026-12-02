// ===== Football Manager BK : GM(교사) 화면 =====
import { DEFAULT_ROSTER } from './roster.js';
import { FORMATIONS, TACTIC_OPTIONS, TACTIC_GROUPS, DEFAULT_TACTIC, STYLES, STYLE_KEYS, applyStyle, slotsOf, optLabel, TEAM_COLORS, ATTR_GROUPS, ATTR_KEYS, POSITIONS, TRAITS, HEIGHTS, BUILDS, FEET, WEAK_FOOT, ATTR_FROM_KR } from './data.js';
import { Match, autoLineup } from './engine.js';
import { HostNet, randomRoom, randomId, decodeCode, transportsFromQuery } from './net.js';
import { rosterToCSV, parseTable, tableToRoster } from './rosterio.js';
import { makeAISetup, aiManage } from './ai.js';
import { playEvent, setSound, soundOn } from './sfx.js';
import { WEATHER } from './data.js';
import { createTournament, currentMatches, roundDone, advanceRound, standings, recordResult, qualifiers, allMatches } from './tournament.js';
import { PitchRenderer, toPos, fmtClock, periodLabel, contrast, Replay } from './render.js';
import { Director } from './director.js';
import { Showrunner, DEFAULT_BANTER } from './showrunner.js';
import { setFocus } from './render.js';
import { $, $$, esc, load, save, toast, playerCardHTML, sanitizeSetup, defaultSetup, tacticSummary, gradeBadge, matchupNotes, styleName, formationLabel, edgeText, overlayHTML } from './common.js';

const KEY = 'fmbk-gm-v1';
const S = load(KEY, null) || {
  room: randomRoom(), roster: DEFAULT_ROSTER, participants: {}, order: [], tournament: null,
  config: { groups: 6, advance: 8, halfReal: 150, htReal: 40, etReal: 45, thirdPlace: true, extraTime: true },
  history: [],
};
if (!S.config.etReal) S.config.etReal = 45;
// 예전 임시 명단(선수01~18)이 저장돼 있으면 실제 명단으로 교체
if (!S.roster || S.roster.every(p => /^선수\d+$/.test(p.name))) S.roster = JSON.parse(JSON.stringify(DEFAULT_ROSTER));
if (!S.config.introSec) S.config.introSec = 8;
if (S.config.weather === undefined) S.config.weather = true;
if (S.config.overlays === undefined) S.config.overlays = true;
if (S.config.banter === undefined) S.config.banter = true;
S.pred = S.pred || {}; S.predPts = S.predPts || {};
const REACTS = ['👏', '🔥', '😱', '😂', '💪', '😭', '⚽', '🙏'];
let goalReels = load('fmbk-reels', []);
let reel = null;   // 골 모음 재생 상태
const lastReact = {};
const persist = () => save(KEY, S);

let net = null;
const runners = {};            // matchId -> Runner
const watchers = {};           // cid -> matchId (관전)
let viewId = null;             // GM 중계 화면에서 보는 경기
let paused = false, speedMul = 1;
let renderer = null;
let netStatus = {};

// ---------------------------------------------------------------- 참가자
function teamOf(cid) { return S.participants[cid]; }
function pName(cid) { const p = teamOf(cid); return p ? p.team || p.name : '?'; }

function aiParticipant(i) {
  const forms = Object.keys(FORMATIONS);
  const f = forms[(Math.random() * forms.length) | 0];
  const ai = makeAISetup(S.roster, 3);
  const cid = 'ai-' + randomId(6);
  const col = TEAM_COLORS[(S.order.length) % TEAM_COLORS.length];
  S.participants[cid] = { cid, name: `AI 감독 ${i}`, team: `AI FC ${i}`, color: col[0], color2: col[1], ai: true, setup: ai, submittedAt: Date.now() };
  S.order.push(cid);
}

// ---------------------------------------------------------------- 네트워크
function startNet() {
  if (net) net.close();
  const local = new URLSearchParams(location.search).get('local');
  net = new HostNet(S.room, {
    onMessage, transports: transportsFromQuery(),
    onStatus: st => { netStatus = st; renderTop(); },
  });
  net.strict = new URLSearchParams(location.search).has('strict');
  net.start();
}

function send(cid, msg) { if (net) net.send(cid, msg); }

function onMessage(cid, msg, via, reply) {
  if (!msg || !msg.t) return;
  const p = S.participants[cid];
  if (p) p.lastSeen = Date.now();
  // GM이 새로고침된 뒤 처음 듣는 학생: 환영 + 상태 + 진행 중 경기를 다시 보내 줌
  if (p && !liveSeen.has(cid) && msg.t !== 'hello') {
    liveSeen.add(cid);
    send(cid, { t: 'welcome', cid, room: S.room, roster: S.roster, config: S.config });
    sendState(cid);
    for (const r of Object.values(runners)) if (!r.done && (r.home === cid || r.away === cid || watchers[cid] === r.id)) send(cid, r.startMsg(cid));
  }
  if (msg.t === 'hello') liveSeen.add(cid);
  switch (msg.t) {
    case 'hello': {
      const name = String(msg.name || '').slice(0, 16).trim() || '이름없음';
      if (!p) {
        const col = TEAM_COLORS[S.order.length % TEAM_COLORS.length];
        S.participants[cid] = { cid, name, team: String(msg.team || name + ' FC').slice(0, 16), color: msg.color || col[0], color2: msg.color2 || col[1], setup: null, joinedAt: Date.now(), lastSeen: Date.now() };
        S.order.push(cid);
        toast(`👋 ${name} 입장`);
      } else {
        p.name = name; if (msg.team) p.team = String(msg.team).slice(0, 16);
        if (msg.color) { p.color = msg.color; p.color2 = msg.color2 || p.color2; }
      }
      if (msg.self !== undefined) S.participants[cid].self = msg.self || null;
      if (msg.setup) { S.participants[cid].setup = sanitizeSetup(msg.setup, S.roster); S.participants[cid].submittedAt = msg.submittedAt || Date.now(); }
      persist();
      const w = { t: 'welcome', cid, room: S.room, roster: S.roster, config: S.config };
      reply ? reply(w) : send(cid, w);
      sendState(cid);
      setTimeout(broadcastState, 300);
      // 진행 중인 경기가 있으면 다시 합류
      for (const r of Object.values(runners)) if (!r.done && (r.home === cid || r.away === cid)) send(cid, r.startMsg(cid));
      renderAll();
      break;
    }
    case 'team': {
      if (!p) return;
      if (msg.team) p.team = String(msg.team).slice(0, 16);
      if (msg.color) { p.color = msg.color; p.color2 = msg.color2 || '#fff'; }
      persist(); renderAll(); broadcastState();
      break;
    }
    case 'setup': {
      if (!p) return;
      p.setup = sanitizeSetup(msg.setup, S.roster);
      p.submittedAt = Date.now();
      if (msg.team) p.team = String(msg.team).slice(0, 16);
      if (msg.color) { p.color = msg.color; p.color2 = msg.color2 || '#fff'; }
      persist();
      send(cid, { t: 'ack', what: 'setup', ok: true, msg: '전술이 제출되었습니다! ✅' });
      renderAll();
      break;
    }
    case 'cmd': {
      const r = runners[msg.mid];
      if (!r || r.done) return send(cid, { t: 'cmdres', ok: false, msg: '경기가 진행 중이 아니에요.' });
      const side = r.home === cid ? 0 : r.away === cid ? 1 : -1;
      if (side < 0) return;
      const res = r.match.command(side, msg.cmd);
      send(cid, { t: 'cmdres', ok: res.ok, msg: res.msg || (res.ok ? '적용되었습니다.' : '실패했어요.'), kind: msg.cmd.type });
      r.sendDetail(true);
      break;
    }
    case 'watch': {
      watchers[cid] = msg.mid || null;
      const r = runners[msg.mid];
      if (r) send(cid, r.startMsg(cid));
      break;
    }
    case 'ping': break;
    case 'motto': if (p) { p.motto = String(msg.text || '').slice(0, 40); persist(); send(cid, { t: 'ack', what: 'motto', ok: true, msg: '📝 출사표 등록!' }); } break;
    case 'interview': {
      const r = runners[msg.mid]; const txt = String(msg.text || '').slice(0, 60).trim();
      if (!r || !txt || !p) return;
      const side = r.home === cid ? 0 : r.away === cid ? 1 : -1; if (side < 0) return;
      const e = { i: 'iv' + (r.bn++), type: 'interview', text: `🎤 ${p.team} ${p.name} 감독: "${txt}"`, side, min: '종료', t: 1e9 };
      r.shown.push(e);
      if (viewId === r.id) gmBanter(e);
      const h = S.history.find(x => x.id === r.id); if (h) { (h.interviews = h.interviews || []).push({ side, text: txt }); persist(); }
      for (const c of r.recipients()) send(c, { t: 'f', mid: r.id, f: r.outFrame, ev: [e] });
      send(cid, { t: 'ack', what: 'interview', ok: true, msg: '🎤 인터뷰가 중계 화면에 나갔어요!' });
      break;
    }
    case 'mvpvote': {
      const r = runners[msg.mid];
      if (!r || !r.votes || r.voteDone || r.home === cid || r.away === cid) return;
      if (!r.cands.some(c => c.key === msg.key)) return;
      r.votes[cid] = msg.key;
      send(cid, { t: 'ack', what: 'mvpvote', ok: true, msg: '🗳 투표 완료!' });
      break;
    }
    case 'badges': if (p) { p.badges = +msg.n || 0; p.title = String(msg.title || '').slice(0, 20); persist(); } break;
    case 'challenge': {
      const to = msg.to, T = S.participants[to];
      if (!p || !T || to === cid) return;
      if (busy(cid) || busy(to)) return send(cid, { t: 'ack', what: 'challenge', ok: false, msg: '지금 경기 중인 팀이 있어요.' });
      if (T.ai) { startFriendly(cid, to, true); return send(cid, { t: 'ack', what: 'challenge', ok: true, msg: `${T.team}와(과) 친선전 시작!` }); }
      if (!net || !net.connected(to)) return send(cid, { t: 'ack', what: 'challenge', ok: false, msg: '상대가 접속해 있지 않아요.' });
      pendingCh[to] = { from: cid, at: Date.now() };
      send(to, { t: 'challenge', from: cid, team: p.team, name: p.name });
      send(cid, { t: 'ack', what: 'challenge', ok: true, msg: `${T.team}에게 친선전을 신청했어요. 응답을 기다리는 중…` });
      break;
    }
    case 'chReply': {
      const pc = pendingCh[cid];
      if (!pc || pc.from !== msg.from || Date.now() - pc.at > 60000) return;
      delete pendingCh[cid];
      if (msg.ok && !busy(cid) && !busy(pc.from)) startFriendly(pc.from, cid, true);
      else send(pc.from, { t: 'ack', what: 'challenge', ok: false, msg: `${p ? p.team : '상대'}이(가) 친선전을 거절했어요.` });
      break;
    }
    case 'react': {
      const r = runners[msg.mid];
      if (!r || !REACTS.includes(msg.e)) return;
      const now = Date.now(); if (now - (lastReact[cid] || 0) < 1200) return; lastReact[cid] = now;
      const side = r.home === cid ? 0 : r.away === cid ? 1 : -1;
      const cs = side >= 0 ? side : (msg.team === 0 || msg.team === 1 ? msg.team : -1);
      if (cs >= 0 && !r.done) r.cheer[cs] = Math.min(100, r.cheer[cs] + (side >= 0 ? 3 : 6));
      const out = { t: 'react', mid: r.id, e: msg.e, side: cs, who: p ? p.team : '' };
      for (const c of r.recipients()) if (c !== cid) send(c, out);
      if (viewId === r.id && renderer) renderer.float(msg.e, side);
      break;
    }
    case 'predict': {
      const ok = canPredict(cid, msg.mid);
      if (!ok) return send(cid, { t: 'ack', what: 'predict', ok: false, msg: '지금은 이 경기를 예측할 수 없어요.' });
      if (!['H', 'D', 'A'].includes(msg.pick)) return;
      (S.pred[msg.mid] = S.pred[msg.mid] || {})[cid] = msg.pick; persist();
      send(cid, { t: 'ack', what: 'predict', ok: true, msg: '🔮 예측 완료!' }); sendState(cid);
      break;
    }
  }
}

// 학생에게 보내는 대회 상태
const pendingCh = {};
const liveSeen = new Set();
function busy(cid) { return Object.values(runners).some(r => !r.done && (r.home === cid || r.away === cid)); }
function canPredict(cid, mid) {
  const T = S.tournament; if (!T) return false;
  const m = currentMatches(T).find(x => x.id === mid);
  if (!m || T.results[mid] || m.home === cid || m.away === cid) return false;
  const r = runners[mid];
  return !r || (!r.done && r.outFrame.pd === 1 && r.outFrame.st === 'play' && r.outFrame.c < 1800);
}
function predInfo(cid) {
  const T = S.tournament; if (!T) return null;
  const open = currentMatches(T).filter(m => !T.results[m.id] && m.home !== cid && m.away !== cid).map(m => ({ id: m.id, label: m.label, home: m.home, away: m.away, pick: (S.pred[m.id] || {})[cid] || null, open: canPredict(cid, m.id) }));
  const board = Object.entries(S.predPts).filter(([c]) => S.participants[c] && !S.participants[c].ai).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([c, n]) => ({ cid: c, n }));
  return { open, board, mine: S.predPts[cid] || 0 };
}
function scorePredictions(mid, res) {
  const pk = res.hs > res.as ? 'H' : res.hs < res.as ? 'A' : 'D';
  for (const [c, v] of Object.entries(S.pred[mid] || {})) if (v === pk) S.predPts[c] = (S.predPts[c] || 0) + 1;
}

// 시상: 대회 전체 기록에서 계산
function computeAwards() {
  const H = S.history.filter(h => h.players && !h.friendly);
  if (!H.length) return [];
  const nm = id => (S.roster.find(p => p.id === id) || { name: id }).name;
  const P = {};
  const pp = id => (P[id] = P[id] || { g: 0, a: 0, rt: 0, n: 0, starts: 0 });
  const M = {};
  const mm = c => (M[c] = M[c] || { pts: 0, gf: 0, ga: 0, n: 0, upset: 0, comeback: 0, wins: 0 });
  for (const h of H) {
    for (const r of h.players) { const x = pp(r.id); x.g += r.g || 0; x.a += r.a || 0; x.rt += r.rt; x.n++; }
    for (const ids of h.starters || []) for (const id of ids) if (id) pp(id).starts++;
    const sides = [h.home, h.away];
    sides.forEach((c, i) => {
      const x = mm(c), gf = i ? h.as : h.hs, ga = i ? h.hs : h.as;
      x.gf += gf; x.ga += ga; x.n++;
      const won = h.winner === c;
      if (won) { x.wins++; if ((h.edge0 || [])[i] < 0) x.upset++; if ((h.comeback || null) === c) x.comeback++; }
    });
  }
  const best = (obj, f, filt = () => true) => Object.entries(obj).filter(([k, v]) => filt(v, k)).sort((a, b) => f(b[1]) - f(a[1]))[0];
  const out = [];
  const human = c => S.participants[c] && !S.participants[c].ai;
  const tName = c => S.participants[c] ? `${S.participants[c].team} (${S.participants[c].name})` : '?';
  const T = S.tournament;
  if (T && T.champion) out.push({ icon: '🏆', title: '우승 감독', who: tName(T.champion), detail: '대회 최종 우승!' });
  let x = best(P, v => v.g * 10 + v.a); if (x && x[1].g) out.push({ icon: '⚽', title: '득점왕 (선수)', who: nm(x[0]), detail: `대회 통산 ${x[1].g}골 (모든 팀 합산)` });
  x = best(P, v => v.a * 10 + v.g); if (x && x[1].a) out.push({ icon: '🅰️', title: '도움왕 (선수)', who: nm(x[0]), detail: `대회 통산 ${x[1].a}도움` });
  x = best(P, v => v.rt / v.n, v => v.n >= 3); if (x) out.push({ icon: '⭐', title: '최고 평점 선수', who: nm(x[0]), detail: `평균 평점 ${(x[1].rt / x[1].n).toFixed(2)} (양 팀 합산 ${x[1].n}회 출전)` });
  x = best(P, v => v.starts); if (x) out.push({ icon: '👕', title: '감독들의 픽 (최다 선발)', who: nm(x[0]), detail: `${x[1].starts}번 선발 출전` });
  x = best(M, v => v.upset * 3 + v.comeback * 2, (v, c) => v.upset + v.comeback > 0); if (x) out.push({ icon: '🧠', title: '명장상', who: tName(x[0]), detail: `불리한 상성 뒤집기 ${x[1].upset}회 · 역전승 ${x[1].comeback}회` });
  x = best(M, v => v.gf / v.n); if (x) out.push({ icon: '🔥', title: '화력왕 (팀)', who: tName(x[0]), detail: `경기당 ${(x[1].gf / x[1].n).toFixed(1)}골` });
  x = best(M, v => -v.ga / v.n, v => v.n >= 2); if (x) out.push({ icon: '🧱', title: '짠물 수비 (팀)', who: tName(x[0]), detail: `경기당 ${(x[1].ga / x[1].n).toFixed(1)}실점` });
  x = Object.entries(S.predPts).filter(([c]) => human(c)).sort((a, b) => b[1] - a[1])[0]; if (x && x[1] > 0) out.push({ icon: '🔮', title: '예측왕', who: tName(x[0]), detail: `승부 예측 ${x[1]}회 적중` });
  return out;
}

function stateFor(cid) {
  const T = S.tournament;
  const teams = Object.fromEntries(S.order.map(c => { const p = S.participants[c]; return [c, { name: p.name, team: p.team, color: p.color, color2: p.color2, ai: !!p.ai, online: !!p.ai || !!(net && net.connected(c)), busy: busy(c) }]; }));
  let my = null;
  if (T) {
    const cur = currentMatches(T);
    const m = cur.find(x => x.home === cid || x.away === cid);
    if (m && !T.results[m.id]) {
      const opp = m.home === cid ? m.away : m.home;
      const last = [...S.history].reverse().find(h => h.home === opp || h.away === opp);
      const oppSetup = last ? (last.home === opp ? last.homeSetup : last.awaySetup) : null;
      my = { matchId: m.id, label: m.label, opponent: opp, home: m.home === cid, scout: oppSetup ? { formation: oppSetup.formation, tactic: oppSetup.tactic, summary: tacticSummary(oppSetup), vs: pName(last.home === opp ? last.away : last.home), score: `${last.hs}:${last.as}` } : null };
    }
  }
  const live = Object.values(runners).filter(r => !r.done).map(r => r.summary());
  return {
    t: 'state', teams, my, live, pred: predInfo(cid),
    awards: S.tournament && S.tournament.phase === 'done' ? computeAwards() : null,
    tournament: T ? {
      phase: T.phase, round: T.round, champion: T.champion,
      groups: T.groups.map(g => ({ name: g.name, table: standings(T, g.name) })),
      current: currentMatches(T).map(m => ({ ...m, res: T.results[m.id] || null })),
      knockout: T.knockout ? { names: T.knockout.names, rounds: T.knockout.rounds.map(r => r.map(m => ({ ...m, res: T.results[m.id] || null }))) } : null,
      results: allMatches(T).filter(m => T.results[m.id]).map(m => ({ ...m, res: T.results[m.id] })),
    } : null,
  };
}
function sendState(cid) { send(cid, stateFor(cid)); }
function broadcastState() { for (const cid of S.order) if (!S.participants[cid].ai) sendState(cid); }

// ---------------------------------------------------------------- 경기 진행
class Runner {
  constructor(def, opts = {}) {
    this.def = def; this.id = def.id; this.home = def.home; this.away = def.away;
    this.rid = Math.random().toString(36).slice(2, 9);
    const H = S.participants[def.home], A = S.participants[def.away];
    const hs = sanitizeSetup(H.setup, S.roster), as = sanitizeSetup(A.setup, S.roster);
    if (!H.setup) H.setup = hs; if (!A.setup) A.setup = as;
    this.setups = [hs, as];
    let c2 = A.color;
    if (similar(H.color, A.color)) c2 = A.color2 && !similar(A.color2, H.color) ? A.color2 : (similar(H.color, '#ffffff') ? '#212121' : '#ffffff');
    const mk = (p, s, color) => ({ name: p.team || p.name, color, color2: color === p.color ? p.color2 : (p.color || '#000'), formation: s.formation, slots: s.slots, tactic: s.tactic, lineup: s.lineup, bench: s.bench, captain: s.captain, pk: s.pk, fk: s.fk, corner: s.corner });
    this.match = new Match({ home: mk(H, hs, H.color), away: mk(A, as, c2), roster: S.roster, knockout: def.stage !== 'group', extraTime: S.config.extraTime, weather: S.config.weather ? 'random' : 'clear' });
    this.introUntil = performance.now() + (opts.noIntro ? 0 : S.config.introSec * 1000);
    this.acc = 0; this.periodStart = this.introUntil; this.lastFrame = 0; this.lastDetail = 0; this.evSent = 0;
    this.edge0 = this.match.teams.map(t => t.edge); this.replaySent = new Set();
    const pn = id => S.roster.find(p => p.id === id) || { name: '?', number: '' };
    this.intro = this.match.teams.map((t, i) => ({
      name: t.name, color: t.color, color2: t.color2, manager: (i ? A : H).name + ((i ? A : H).title ? ' · ' + (i ? A : H).title : ''), formation: formationLabel(this.setups[i]), motto: (i ? A : H).motto || '',
      lineup: this.setups[i].lineup.map((id, k) => ({ pos: t.slots[k].pos, name: pn(id).name, number: pn(id).number, du: t.slots[k].du, v: t.slots[k].v })),
    }));
    this.done = false; this.htUntil = 0; this.endAt = 0;
    this.dir = new Director(this.match, { halfReal: S.config.halfReal, etReal: S.config.etReal, speedMul: () => speedMul });
    this.shown = this.match.events.slice(); this.dir.evIdx = this.shown.length;
    this.show = new Showrunner(this.match, this.dir, { overlays: S.config.overlays, banter: S.config.banter, banterLines: S.banterLines });
    this.extraEv = []; this.bn = 0;
    this.cheer = [0, 0]; this.cheerCd = [0, 0]; this.lastCheerT = performance.now();
    this.final = /결승/.test(def.label || '');
    if (this.final) this.introUntil = performance.now() + Math.max(14, S.config.introSec) * 1000;
    this.outFrame = this.match.frame();
    this.info = this.match.info();
    this.label = def.label;
  }
  summary() {
    const m = this.match;
    const f = this.outFrame;
    return { id: this.id, label: this.label, home: this.home, away: this.away, names: [m.teams[0].name, m.teams[1].name], colors: [m.teams[0].color, m.teams[1].color], score: f.s, clock: f.c, state: f.st, pen: f.pen ? f.pen.s : null, done: this.done };
  }
  startMsg(cid) {
    const side = this.home === cid ? 0 : this.away === cid ? 1 : -1;
    return { t: 'match', rid: this.rid, mid: this.id, side, info: this.info, label: this.label, events: this.shown.slice(-12), detail: side >= 0 ? this.match.teamDetail(side) : null, frame: this.outFrame, htUntil: this.htUntil ? Date.now() + (this.htUntil - performance.now()) : 0,
      intro: this.introUntil > performance.now() ? { until: Date.now() + (this.introUntil - performance.now()), teams: this.intro, weather: this.match.weather, final: this.final } : null };
  }
  recipients() {
    const r = [this.home, this.away].filter(c => !S.participants[c].ai);
    for (const [c, mid] of Object.entries(watchers)) if (mid === this.id && !r.includes(c)) r.push(c);
    return r;
  }
  tick(dt) {
    const m = this.match;
    if (this.done) return;
    const now = performance.now();
    if (now < this.introUntil) { if (now - this.lastFrame > 500) { this.lastFrame = now; this.sendFrame(); } return; }
    const st = this.htUntil ? m.state : this.dir.advance(dt);
    this.outFrame = this.dir.frameAt().f;
    if (st === 'halftime' || st === 'et_break') {
      if (!this.htUntil) {
        if (!this.htScore) this.htScore = [m.teams[0].score, m.teams[1].score];
        this.htUntil = now + S.config.htReal * 1000;
        const until = Date.now() + S.config.htReal * 1000;
        const stats = m.stats();
        for (const c of this.recipients()) {
          const side = c === this.home ? 0 : c === this.away ? 1 : -1;
          let ana = null;
          if (side >= 0) {
            const ti = m.tacticInfo(side);
            ana = { notes: matchupNotes(ti.my, ti.opp), oppSummary: tacticSummary({ formation: ti.oppFormation, slots: m.teams[1 - side].slots, tactic: ti.opp }), stats };
          }
          send(c, { t: 'ht', mid: this.id, until, et: m.state === 'et_break', ana });
        }
        m._ev('ht', `📋 하프타임 — ${m.teams[0].name}: ${styleName(m.teams[0].tactic.style)} vs ${m.teams[1].name}: ${styleName(m.teams[1].tactic.style)} · ${m.teams[0].name} 기준 ${edgeText(m.teams[0].edge)}`, -1);
      }
      if (now >= this.htUntil) { this.htUntil = 0; m.resume(); this.dir.resumed(); }
    } else if (st === 'finished') {
      this.finish();
    } else {
      // 응원 게이지
      const cdt = (now - this.lastCheerT) / 1000; this.lastCheerT = now;
      for (const s of [0, 1]) {
        if (this.cheer[s] >= 99 && now > this.cheerCd[s]) {
          this.cheer[s] = 0; this.cheerCd[s] = now + 45000;
          for (const p of m.onPitch(s)) p.mental = Math.min(100, p.mental + 8);
          const f = this.outFrame;
          this.extraEv.push({ i: 'c' + (this.bn++), type: 'cheer', text: `📣 ${m.teams[s].name} 관중석이 들썩입니다! 응원의 힘으로 선수들이 힘을 얻습니다! (멘탈 회복)`, side: s, min: (Math.floor(f.c / 60) + 1) + "'", t: this.dir.cursor, big: true });
        }
        this.cheer[s] = Math.max(0, this.cheer[s] - 1.2 * cdt);
      }
      const o = this.show.tick();
      if (o.overlay) {
        const msg = { t: 'ov', mid: this.id, ov: o.overlay };
        for (const c of this.recipients()) send(c, msg);
        if (viewId === this.id) gmOverlay(o.overlay, this);
      }
      if (o.banter) {
        const f = this.outFrame;
        this.extraEv.push({ i: 'b' + (this.bn++), type: 'banter', text: o.banter.text, side: o.banter.side, min: (Math.floor(f.c / 60) + 1) + "'", t: this.dir.cursor, focus: [[o.banter.side, o.banter.id]] });
      }
    }
    if (now - this.lastFrame > 200) { this.lastFrame = now; this.sendFrame(); }
    if (now - this.lastDetail > 1000) {
      this.lastDetail = now; this.sendDetail();
      [this.home, this.away].forEach((c, side) => { if (S.participants[c] && S.participants[c].ai) aiManage(m, side, 3); });
    }
  }
  speed(now) {
    const m = this.match;
    if (m.state === 'pens') return 2.2;
    if (m.mode === 'goal') return 3.5;
    const et = m.period >= 3;
    const PL = et ? 900 : 2700, R = et ? S.config.etReal : S.config.halfReal;
    const G = PL + (m.added != null ? m.added * 60 : et ? 60 : 180);
    const base = G / R;
    const e = (now - this.periodStart) / 1000;
    const need = Math.max(30, G - m.clock) / Math.max(4, R - e);
    const k = Math.max(0.45, Math.min(4, need / base));
    const d = m.danger();
    const f = d >= 0.7 ? 0.22 : d >= 0.3 ? 0.7 : 1.8;
    return Math.min(Math.max(80, base * 2), Math.max(2.5, base * f * k));
  }
  sendFrame() {
    const m = this.match;
    const ev = [...this.dir.takeEvents(), ...this.extraEv.splice(0)]; this.shown.push(...ev);
    const msg = { t: 'f', rid: this.rid, mid: this.id, f: this.outFrame, ev, ff: this.dir.ff, hl: this.dir.label, cg: this.cheer.map(Math.round) };
    for (const c of this.recipients()) send(c, msg);
    if (ev.length) { renderLiveList(); }
    for (const k of Object.keys(m.replays)) {
      if (this.replaySent.has(k) || +k >= this.dir.evIdx) continue;
      this.replaySent.add(k);
      const e = m.events[+k];
      const rp = { t: 'replay', mid: this.id, ev: +k, side: e.side, scorer: e.scorer, frames: m.replays[k], cancelled: !!e.cancelled };
      for (const c of this.recipients()) send(c, rp);
      if (viewId === this.id) gmReplayQueue.push(rp);
    }
  }
  sendDetail(force) {
    const m = this.match;
    const stats = this.dir.stats();
    for (const [c, side] of [[this.home, 0], [this.away, 1]]) if (!S.participants[c].ai) send(c, { t: 'd', mid: this.id, detail: m.teamDetail(side), stats });
    for (const [c, mid] of Object.entries(watchers)) if (mid === this.id && c !== this.home && c !== this.away) send(c, { t: 'd', mid: this.id, stats });
  }
  finish() {
    if (this.done) return;
    this.done = true; this.endAt = performance.now();
    const m = this.match;
    this.dir.cursor = 1e9; this.outFrame = m.frame();
    this.sendFrame();
    const w = m.winner();
    const res = { hs: m.teams[0].score, as: m.teams[1].score, pens: m.pens ? m.pens.score : null, winner: w === 0 ? this.home : w === 1 ? this.away : null };
    if (S.tournament) recordResult(S.tournament, this.id, res);
    const ratings = m.ratings().sort((a, b) => b.rt - a.rt);
    const mom = ratings[0];
    // 역전승 여부
    let sc = [0, 0], behind = [false, false];
    for (const e of m.events) if (e.type === 'goal' && !e.cancelled) { sc[e.side]++; if (sc[0] < sc[1]) behind[0] = true; if (sc[1] < sc[0]) behind[1] = true; }
    const comeback = w === 0 && behind[0] ? this.home : w === 1 && behind[1] ? this.away : null;
    scorePredictions(this.id, res);
    S.history.push({ id: this.id, label: this.label, home: this.home, away: this.away, hs: res.hs, as: res.as, pens: res.pens, winner: res.winner, comeback, edge0: this.edge0, friendly: !!this.friendly,
      players: ratings.map(r => ({ id: r.id, side: r.side, g: r.g, a: r.a, rt: r.rt })), starters: this.setups.map(s => s.lineup), homeSetup: this.setups[0], awaySetup: this.setups[1], mom: mom ? { name: mom.name, side: mom.side, rt: mom.rt } : null, scorers: m.events.filter(e => e.type === 'goal' && !e.cancelled).map(e => ({ side: e.side, min: e.min, text: e.text })) });
    persist();
    const tsum = m.teams.map(t => tacticSummary({ formation: t.formation, slots: t.slots, tactic: t.tactic }));
    const end = { t: 'end', mid: this.id, res, stats: m.stats(), ratings, mom, names: [m.teams[0].name, m.teams[1].name], events: m.events.filter(e => e.big || ['tactic', 'sub', 'hidden', 'goal'].includes(e.type)),
      edge: this.edge0, ht: this.htScore || null, weather: m.weather, tactics: tsum, startTactics: this.setups.map(s => tacticSummary(s)), label: this.label };
    const hh = S.history[S.history.length - 1]; hh.weather = m.weather; hh.ht = this.htScore || null; hh.tactics = tsum; hh.names = end.names; hh.stats = end.stats; persist();
    // 관중 MVP 투표 (관전자만)
    this.cands = ratings.slice(0, 6).map(r => ({ key: r.side + ':' + r.id, name: r.name, team: m.teams[r.side].name, rt: r.rt }));
    this.votes = {}; this.voteUntil = performance.now() + 40000; this.voteDone = false;
    // 골 모음 저장
    for (const [k, frames] of Object.entries(m.replays)) {
      const e = m.events[+k]; if (!e || e.cancelled) continue;
      const names = {}; for (const [side, t] of this.info.teams.entries()) for (const pl of t.players) names[side + ':' + pl.id] = { name: pl.name, number: pl.number };
      goalReels.push({ label: this.label, text: e.text.replace(/^⚽ 골!!! /, ''), min: e.min, side: e.side, frames, teams: m.teams.map(t => ({ name: t.name, color: t.color, color2: t.color2 })), names, friendly: !!this.friendly });
    }
    if (goalReels.length > 60) goalReels = goalReels.slice(-60);
    try { localStorage.setItem('fmbk-reels', JSON.stringify(goalReels)); } catch (e) { goalReels = goalReels.slice(-20); try { localStorage.setItem('fmbk-reels', JSON.stringify(goalReels)); } catch (e2) { } }
    end.final = this.final;
    for (const c of this.recipients()) {
      const spec = c !== this.home && c !== this.away;
      send(c, spec ? { ...end, vote: this.cands } : end);
    }
    if (this.final && res.winner) showTrophy(S.participants[res.winner]);
    renderAll(); broadcastState();
  }
}

function similar(a, b) {
  const h = s => { s = (s || '#000').replace('#', ''); if (s.length === 3) s = s.split('').map(c => c + c).join(''); return [0, 2, 4].map(i => parseInt(s.slice(i, i + 2), 16)); };
  const [x, y] = [h(a), h(b)];
  return Math.abs(x[0] - y[0]) + Math.abs(x[1] - y[1]) + Math.abs(x[2] - y[2]) < 140;
}

function startRound() {
  const T = S.tournament; if (!T) return toast('먼저 조 추첨을 해주세요.');
  const ms = currentMatches(T).filter(m => !T.results[m.id] && !runners[m.id]);
  if (!ms.length) return toast('시작할 경기가 없습니다.');
  for (const m of ms) runners[m.id] = new Runner(m);
  for (const r of Object.values(runners)) if (!r.done) for (const c of r.recipients()) send(c, r.startMsg(c));
  // 쉬는 학생은 첫 경기 관전
  const firstId = ms[0].id;
  for (const cid of S.order) {
    if (S.participants[cid].ai) continue;
    if (!ms.some(m => m.home === cid || m.away === cid)) { watchers[cid] = firstId; send(cid, runners[firstId].startMsg(cid)); }
  }
  if (!viewId || !runners[viewId] || runners[viewId].done) viewId = ms[ms.length - 1].id;
  setTab('live');
  renderAll(); broadcastState();
}

function startFriendly(h, a, quiet, label) {
  const id = 'F' + Date.now().toString(36);
  runners[id] = new Runner({ id, home: h, away: a, stage: label ? 'ko' : 'group', label: label || '친선 경기' });
  runners[id].friendly = true;
  for (const c of runners[id].recipients()) send(c, runners[id].startMsg(c));
  const otherLive = Object.values(runners).some(r => !r.done && !r.friendly);
  if (!quiet || !otherLive) { viewId = id; if (!quiet) setTab('live'); }
  renderAll(); broadcastState();
}

// GM 루프 (탭이 백그라운드여도 멈추지 않도록 워커 타이머 사용)
let lastT = performance.now();
function loop() {
  const now = performance.now();
  const dt = Math.min(0.25, (now - lastT) / 1000); lastT = now;
  if (!paused) for (const r of Object.values(runners)) r.tick(dt);
  // 끝난 경기 정리 (2분 후)
  for (const r of Object.values(runners)) if (r.done && r.votes && !r.voteDone && (now > r.voteUntil)) tallyVotes(r);
  for (const [id, r] of Object.entries(runners)) if (r.done && now - r.endAt > 120000 && id !== viewId) delete runners[id];
}
try {
  const w = new Worker(URL.createObjectURL(new Blob(['setInterval(()=>postMessage(0),33)'], { type: 'text/javascript' })));
  w.onmessage = loop;
} catch (e) { setInterval(loop, 33); }

// ---------------------------------------------------------------- 렌더링
function setTab(t) {
  $$('.gm-tab').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  $$('.gm-panel').forEach(p => p.classList.toggle('on', p.id === 'panel-' + t));
  if (t === 'live') setTimeout(() => renderer && renderer.resize(), 30);
}

function studentURL() {
  const base = location.href.replace(/gm\.html.*$/, '').replace(/[?#].*$/, '');
  return `${base}student.html?room=${S.room}`;
}

function renderTop() {
  const online = S.order.filter(c => !S.participants[c].ai && net && net.connected(c)).length;
  const humans = S.order.filter(c => !S.participants[c].ai).length;
  const dot = k => `<span class="ndot ${netStatus[k] === 'on' ? 'on' : netStatus[k] === 'fail' || netStatus[k] === 'id-taken' ? 'bad' : 'wait'}" title="${k}: ${netStatus[k] || 'off'}">${{ local: '탭', peer: 'P2P', mqtt: '릴레이' }[k]}</span>`;
  $('#top-info').innerHTML = `
    <div class="room">방 코드 <b>${S.room}</b></div>
    <div class="online">👥 접속 ${online} / ${humans}명</div>
    <div class="nets">${dot('local')}${dot('peer')}${dot('mqtt')}</div>`;
  if (netStatus.peer === 'id-taken') $('#top-info').insertAdjacentHTML('beforeend', `<div class="warn">이 방 코드가 다른 창에서 사용 중이에요</div>`);
}

function renderParticipants() {
  const rows = S.order.map((cid, i) => {
    const p = S.participants[cid];
    const on = p.ai || (net && net.connected(cid));
    return `<tr>
      <td>${i + 1}</td>
      <td><span class="swatch" style="background:${esc(p.color)};border-color:${esc(p.color2)}"></span> <b>${esc(p.team)}</b><div class="muted">${esc(p.name)}${p.ai ? ' 🤖' : ''}${p.title ? ` · <span class="ok">${esc(p.title)}</span> (칭호 ${p.badges})` : ''}</div></td>
      <td>${p.ai ? '🤖' : on ? '<span class="ok">● 접속</span>' : '<span class="muted">○ 끊김</span>'}</td>
      <td>${p.setup && p.submittedAt ? `<span class="ok">✅ 제출</span><div class="muted small">${esc(tacticSummary(p.setup))}</div>` : '<span class="muted">미제출 (자동 배치)</span>'}</td>
      <td class="acts">
        <button class="sm" data-act="view" data-cid="${cid}">전술 보기</button>
        <button class="sm" data-act="code" data-cid="${cid}">코드 입력</button>
        <button class="sm danger" data-act="del" data-cid="${cid}">삭제</button>
      </td></tr>`;
  }).join('');
  $('#participants').innerHTML = `
    <div class="row gap wrap">
      <div class="card grow qr-card">
        <div><h3>학생 접속 방법</h3>
        <ol><li>휴대폰으로 QR을 찍거나 주소로 들어가요</li><li>방 코드 <b class="big">${S.room}</b> 와 이름을 입력해요</li></ol>
        <div class="url">${esc(studentURL())}</div>
        <div class="row gap"><button id="btn-copyurl" class="sm">주소 복사</button><button id="btn-newroom" class="sm">방 코드 새로 만들기</button><button id="btn-bigqr" class="sm">QR 크게 보기</button></div></div>
        <div id="qr" class="qr"></div>
      </div>
    </div>
    <div class="card">
      <div class="row between"><h3>참가자 (${S.order.length}명)</h3>
        <div class="row gap"><button id="btn-addai" class="sm">🤖 AI 팀 추가</button><button id="btn-friendly" class="sm">친선전 (선택 2팀)</button></div></div>
      <table class="tbl"><thead><tr><th>#</th><th>팀</th><th>접속</th><th>전술</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan=5 class="muted center">아직 참가자가 없습니다. 학생들이 접속하면 여기에 나타나요.</td></tr>'}</tbody></table>
    </div>`;
  drawQR($('#qr'), studentURL(), 4);
  $('#btn-copyurl').onclick = () => { navigator.clipboard && navigator.clipboard.writeText(studentURL()); toast('주소를 복사했어요'); };
  $('#btn-newroom').onclick = () => { if (!confirm('방 코드를 바꾸면 학생들이 다시 접속해야 해요. 바꿀까요?')) return; S.room = randomRoom(); persist(); startNet(); renderAll(); };
  $('#btn-bigqr').onclick = () => modal(`<div class="center"><h2>방 코드 <span class="huge">${S.room}</span></h2><div id="bigqr" class="qr big"></div><div class="url">${esc(studentURL())}</div></div>`, () => drawQR($('#bigqr'), studentURL(), 9));
  $('#btn-addai').onclick = () => { const n = S.order.filter(c => S.participants[c].ai).length + 1; aiParticipant(n); persist(); renderAll(); };
  $('#btn-friendly').onclick = () => {
    const opts = S.order.map(c => `<option value="${c}">${esc(pName(c))}</option>`).join('');
    modal(`<h3>친선 경기</h3><p class="muted">대회와 상관없이 두 팀의 경기를 돌려봅니다. (테스트·연습용)</p>
      <div class="row gap"><select id="fh">${opts}</select> vs <select id="fa">${opts}</select></div><div class="row gap mt"><button id="fgo" class="primary">경기 시작</button></div>`, () => {
      if (S.order[1]) $('#fa').value = S.order[1];
      $('#fgo').onclick = () => { const h = $('#fh').value, a = $('#fa').value; if (h === a) return toast('서로 다른 팀을 고르세요'); closeModal(); startFriendly(h, a); };
    });
  };
  $$('#participants [data-act]').forEach(b => b.onclick = () => {
    const cid = b.dataset.cid, p = S.participants[cid];
    if (b.dataset.act === 'del') {
      const inT = S.tournament && S.tournament.groups.some(g => g.members.includes(cid));
      const live = Object.values(runners).some(r => !r.done && (r.home === cid || r.away === cid));
      if (inT || live) {
        if (p.ai) return toast('이미 AI가 맡고 있는 팀이에요.');
        if (confirm(`${p.team}은(는) 대회에 참가 중이라 삭제할 수 없어요.\n대신 AI 감독이 이 팀을 맡게 할까요? (지금 전술 그대로, 교체·카드는 AI가 운영)`)) { p.ai = true; p.name = p.name + ' (AI 대행)'; persist(); renderAll(); broadcastState(); toast('🤖 AI가 대신 맡았어요'); }
        return;
      }
      if (confirm(`${p.team} 을(를) 삭제할까요?`)) { delete S.participants[cid]; S.order = S.order.filter(c => c !== cid); persist(); renderAll(); }
    }
    if (b.dataset.act === 'view') showSetup(cid);
    if (b.dataset.act === 'code') modal(`<h3>${esc(p.team)} 전술 코드 입력</h3><p class="muted">학생 화면의 '전술 코드'를 카톡 등으로 받아서 붙여넣으세요.</p><textarea id="codein" rows="4" class="full"></textarea><button id="codego" class="primary mt">등록</button>`, () => {
      $('#codego').onclick = () => {
        try {
          const o = decodeCode($('#codein').value);
          p.setup = sanitizeSetup(o.setup || o, S.roster); p.submittedAt = Date.now();
          if (o.team) p.team = o.team; if (o.color) { p.color = o.color; p.color2 = o.color2 || p.color2; }
          persist(); closeModal(); renderAll(); toast('전술 코드 등록 완료');
        } catch (e) { toast('코드를 읽을 수 없어요'); }
      };
    });
  });
}

function showSetup(cid) {
  const p = S.participants[cid];
  const s = sanitizeSetup(p.setup, S.roster);
  const nm = id => { const r = S.roster.find(x => x.id === id); return r ? r.name : '-'; };
  const slots = slotsOf(s);
  modal(`<h3>${esc(p.team)} <span class="muted">(${esc(p.name)})</span></h3>
    <p>${esc(tacticSummary(s))}</p>
    <div class="row gap wrap">
      <div><h4>선발</h4><ol>${s.lineup.map((id, i) => `<li><b>${slots[i].pos}</b> ${esc(nm(id))}${id === s.captain ? ' (C)' : ''}</li>`).join('')}</ol></div>
      <div><h4>벤치</h4><ul>${s.bench.map(id => `<li>${esc(nm(id))}</li>`).join('')}</ul>
      <h4>전담 키커</h4><p>PK: ${esc(nm(s.pk))} · FK: ${esc(nm(s.fk))} · CK: ${esc(nm(s.corner))}</p></div>
      <div><h4>전술 유형: ${esc(styleName(s.tactic.style))}</h4>${TACTIC_GROUPS.map(g => `<h5>${g.label}</h5><ul>${Object.entries(TACTIC_OPTIONS).filter(([, o]) => o.group === g.key).map(([k, o]) => `<li>${o.label}: <b>${esc(optLabel(k, s.tactic[k]))}</b></li>`).join('')}</ul>`).join('')}</div>
    </div>`);
}

// ----- 선수 명단 -----
function renderRoster() {
  const rows = S.roster.map((p, i) => `<tr>
    <td><input class="in-num" data-i="${i}" data-f="number" value="${esc(p.number)}"></td>
    <td><input class="in-name" data-i="${i}" data-f="name" value="${esc(p.name)}"></td>
    <td><input class="in-pos" data-i="${i}" data-f="positions" value="${esc((p.positions || []).join(','))}"></td>
    <td>${sel(HEIGHTS, p.height, i, 'height')}</td><td>${sel(BUILDS, p.build, i, 'build')}</td>
    <td>${sel(FEET, p.foot, i, 'foot')}</td><td>${sel(WEAK_FOOT, p.weakFoot, i, 'weakFoot')}</td>
    <td><input class="in-tr" data-i="${i}" data-f="traits" value="${esc((p.traits || []).join(','))}"></td>
    <td><button class="sm" data-attr="${i}">능력치</button></td></tr>`).join('');
  $('#roster').innerHTML = `
    <div class="card">
      <div class="row between"><h3>동아리 선수 명단 (${S.roster.length}명)</h3>
        <div class="row gap"><button id="r-push" class="primary sm">학생들에게 반영</button><button id="r-tpl" class="sm">📥 엑셀 양식 받기</button><button id="r-import" class="sm">📤 표 붙여넣기/파일</button><button id="r-export" class="sm">내보내기</button><button id="r-reset" class="sm danger">기본값</button></div></div>
      <p class="muted small">포지션은 쉼표로 구분 (첫 번째가 주포지션): ${POSITIONS.join(' ')} · 특성: ${Object.keys(TRAITS).join(', ')}</p>
      <table class="tbl roster"><thead><tr><th>번호</th><th>이름</th><th>포지션</th><th>신장</th><th>체격</th><th>주발</th><th>약발</th><th>특성</th><th></th></tr></thead><tbody>${rows}</tbody></table>
    </div>`;
  $$('#roster input, #roster select').forEach(el => el.onchange = () => {
    const p = S.roster[+el.dataset.i], f = el.dataset.f;
    if (f === 'positions') p.positions = el.value.toUpperCase().split(/[,\s/]+/).filter(x => POSITIONS.includes(x));
    else if (f === 'traits') p.traits = el.value.split(/[,\s/]+/).filter(Boolean);
    else if (f === 'number') p.number = +el.value || el.value;
    else p[f] = el.value;
    persist();
  });
  $$('#roster [data-attr]').forEach(b => b.onclick = () => editAttrs(+b.dataset.attr));
  $('#r-push').onclick = () => { for (const c of S.order) if (!S.participants[c].ai) send(c, { t: 'roster', roster: S.roster }); toast('명단을 학생들에게 보냈어요'); };
  $('#r-export').onclick = () => modal(`<h3>명단 내보내기 (JSON)</h3><textarea rows="18" class="full mono">${esc(JSON.stringify(S.roster, null, 1))}</textarea>`);
  $('#r-reset').onclick = () => { if (confirm('기본(임시) 명단으로 되돌릴까요?')) { S.roster = JSON.parse(JSON.stringify(DEFAULT_ROSTER)); persist(); renderRoster(); } };
  $('#r-tpl').onclick = () => {
    const blob = new Blob([rosterToCSV(S.roster)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = '선수명단_양식.csv'; a.click();
  };
  $('#r-import').onclick = () => modal(`<h3>명단 가져오기</h3>
    <p class="small">엑셀·구글시트에서 <b>머리글까지 포함해 표 전체를 복사</b>한 뒤 아래에 붙여넣거나, CSV 파일을 선택하세요. (내보내기한 JSON도 가능)</p>
    <input type="file" id="rfile" accept=".csv,.tsv,.txt,.json"><textarea id="rin" rows="12" class="full mono mt" placeholder="번호	이름	포지션	신장	..."></textarea>
    <div id="rprev" class="small"></div><button id="rgo" class="primary mt">가져오기</button>`, () => {
    $('#rfile').onchange = e => { const f = e.target.files[0]; if (f) f.text().then(t => { $('#rin').value = t; }); };
    $('#rgo').onclick = () => {
      const txt = $('#rin').value.trim();
      try {
        let roster, warnings = [];
        if (txt.startsWith('[')) roster = JSON.parse(txt).map(normalizePlayer);
        else ({ roster, warnings } = tableToRoster(parseTable(txt)));
        if (!roster.length) throw new Error('선수가 없어요');
        S.roster = roster; persist(); renderRoster();
        if (warnings.length) modal(`<h3>✅ ${roster.length}명 가져옴</h3><p class="small">확인이 필요한 부분:</p><ul class="small">${warnings.slice(0, 40).map(w => `<li>${esc(w)}</li>`).join('')}</ul>`);
        else { closeModal(); toast(`${roster.length}명 가져옴`); }
      } catch (e) { $('#rprev').innerHTML = `<span class="warn">읽을 수 없어요: ${esc(e.message || e)}</span>`; }
    };
  });
}
function normalizePlayer(p, i) {
  const attrs = {};
  for (const [k, v] of Object.entries(p.attrs || {})) { const key = ATTR_KEYS.includes(k) ? k : ATTR_FROM_KR[k]; if (key) attrs[key] = String(v).toUpperCase(); }
  return { id: p.id || 'p' + (i + 1), name: p.name || '선수' + (i + 1), number: p.number ?? i + 1, positions: p.positions || ['CM'], height: p.height || 'B', build: p.build || '보통', foot: p.foot || '오른발', weakFoot: p.weakFoot || '보통', traits: p.traits || [], attrs };
}
function sel(opts, v, i, f) { return `<select data-i="${i}" data-f="${f}">${opts.map(o => `<option ${o === v ? 'selected' : ''}>${o}</option>`).join('')}</select>`; }
function editAttrs(i) {
  const p = S.roster[i];
  modal(`<h3>${esc(p.name)} 능력치</h3><div class="attr-edit">${ATTR_GROUPS.map(g => `<div><h4>${g.label}</h4>${g.attrs.map(([k, l]) => `<label>${l} <select data-k="${k}">${['A', 'B', 'C', 'Z'].map(x => `<option ${(p.attrs[k] || 'C') === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label>`).join('')}</div>`).join('')}</div>
  <p class="muted small">A: 6~7 · B: 4~5 · C: 1~3 · Z: 경기마다 A/B/C 중 랜덤</p>`, () => {
    $$('.attr-edit select').forEach(s => s.onchange = () => { p.attrs[s.dataset.k] = s.value; persist(); });
  });
}

// ----- 대회 -----
function renderTournament() {
  const T = S.tournament;
  const C = S.config;
  const n = S.order.length;
  let html = `<div class="card"><div class="row between wrap"><h3>대회 설정</h3>
    <div class="row gap wrap">
      <label>조 개수 <input id="c-groups" type="number" min="1" max="12" value="${C.groups}" class="in-num"></label>
      <label>토너먼트 진출 <select id="c-adv">${[2, 4, 8, 16].map(x => `<option ${C.advance === x ? 'selected' : ''}>${x}</option>`).join('')}</select>팀</label>
      <label>하프 길이 <input id="c-half" type="number" min="40" max="600" value="${C.halfReal}" class="in-num">초</label>
      <label>하프타임 <input id="c-ht" type="number" min="10" max="180" value="${C.htReal}" class="in-num">초</label>
      <label><input id="c-et" type="checkbox" ${C.extraTime ? 'checked' : ''}> 연장전</label>
      <label><input id="c-3rd" type="checkbox" ${C.thirdPlace ? 'checked' : ''}> 3·4위전</label>
      <label><input id="c-weather" type="checkbox" ${C.weather ? 'checked' : ''}> 날씨 이벤트</label>
      <label><input id="c-ov" type="checkbox" ${C.overlays ? 'checked' : ''}> 정보 오버레이</label>
      <label><input id="c-banter" type="checkbox" ${C.banter ? 'checked' : ''}> 해설 만담</label>
      <button id="c-banter-edit" class="sm">🎙 만담 문구</button>
    </div></div>
    ${(() => {
      const g = Math.max(1, Math.min(C.groups, Math.floor(n / 2) || 1)), big = Math.ceil(n / g);
      const gr = n >= 2 ? (big % 2 ? big : big - 1) : 0;
      let adv = 1; while (adv * 2 <= Math.min(C.advance, n)) adv *= 2;
      const kr = adv > 1 ? Math.log2(adv) : 0;
      const per = (C.halfReal * 2 + C.htReal + C.introSec + 25) / 60 + 1;   // 경기 + 라운드 사이 준비 1분
      const tot = Math.round((gr + kr) * per);
      return `<p class="small ${tot > 95 ? 'warn' : 'muted'}">참가 ${n}팀 → ${g}개 조 (조당 최대 ${big}팀) · 1경기 약 ${Math.round(per - 1)}분 · 조별리그 ${gr}라운드 + 토너먼트 ${kr}라운드 = <b>예상 전체 약 ${tot}분</b>${tot > 95 ? ' ⚠️ 동아리 시간을 넘을 수 있어요. 조를 늘리거나 하프 길이를 줄여 보세요.' : ''}</p>`;
    })()}
    <div class="row gap"><button id="t-draw" class="primary">${T ? '조 다시 추첨' : '🎲 조 추첨'}</button>${T ? '<button id="t-reset" class="danger sm">대회 초기화</button>' : ''}</div></div>`;
  if (T) {
    const cur = currentMatches(T);
    const live = cur.some(m => runners[m.id] && !runners[m.id].done);
    const done = roundDone(T);
    const stageName = T.phase === 'group' ? `조별리그 ${T.round + 1}라운드 / ${T.rounds.length}` : T.phase === 'knockout' ? T.knockout.names[T.knockout.round] : '대회 종료';
    html += `<div class="card"><div class="row between"><h3>현재: ${stageName}</h3><div class="row gap">
      ${T.phase !== 'done' && !done && !live ? `<button id="t-start" class="primary big">${cur.some(m => T.results[m.id]) ? '▶ 남은 경기 시작' : '▶ 이번 라운드 시작'}</button>` : ''}
      ${live ? '<span class="live-badge">● 경기 중</span><button id="t-golive" class="sm">중계 보기</button>' : ''}
      ${done && T.phase !== 'done' ? '<button id="t-next" class="primary big">다음 라운드로 ➜</button>' : ''}
    </div></div>
    <div class="matches">${cur.map(m => matchRow(m)).join('')}</div></div>`;
    if (T.phase === 'done') html += `<div class="card champion"><div class="trophy">🏆</div><h2>우승: ${esc(pName(T.champion))}</h2><p>${esc((S.participants[T.champion] || {}).name || '')} 감독</p></div>`;
    const pb = Object.entries(S.predPts).filter(([c]) => S.participants[c] && !S.participants[c].ai).sort((x, y) => y[1] - x[1]).slice(0, 10);
    html += `<div class="row gap wrap"><div class="card grow"><div class="row between"><h3>🏅 시상식</h3><div class="row gap"><button id="t-reel" class="sm">🎬 골 모음 재생</button><button id="t-report" class="sm">📄 경기 리포트 (인쇄)</button><button id="t-awards" class="primary">🏆 시상식 진행</button></div></div><p class="small muted">지금까지 기록으로 득점왕·최고 평점·명장상·예측왕 등을 발표해요. (대회가 끝나면 학생 화면에도 표시)</p></div>
      <div class="card grow"><h3>🔮 승부 예측 순위</h3>${pb.length ? `<ol class="small">${pb.map(([c, n]) => `<li>${teamTag(c)} <b>${n}</b>회 적중</li>`).join('')}</ol>` : '<p class="small muted">아직 적중 기록이 없어요.</p>'}</div></div>`;
    html += `<div class="groups">${T.groups.map(g => groupTable(T, g)).join('')}</div>`;
    if (T.knockout) html += bracketHTML(T);
  }
  $('#tournament').innerHTML = html;
  const cfg = () => { C.groups = +$('#c-groups').value || 6; C.advance = +$('#c-adv').value; C.halfReal = +$('#c-half').value || 150; C.htReal = +$('#c-ht').value || 40; C.extraTime = $('#c-et').checked; C.thirdPlace = $('#c-3rd').checked; C.weather = $('#c-weather').checked; C.overlays = $('#c-ov').checked; C.banter = $('#c-banter').checked; persist(); };
  $$('#tournament .card input, #tournament .card select').forEach(el => el.onchange = () => { cfg(); renderTournament(); });
  $('#c-banter-edit').onclick = () => modal(`<h3>🎙 해설 만담 문구</h3>
    <p class="small muted">한 줄에 하나씩. <b>{name}</b> = 선수 이름, <b>{team}</b> = 팀 이름, <b>{pos}</b> = 포지션. 경기당 최대 5번, 지루한 구간에만 나와요. 선수 특성(샵샵이·근육맨 등)에 맞춘 문구는 자동으로 섞여요.<br>실제 학생 이름이 나오니 놀림이 되지 않는 가벼운 내용으로 써 주세요.</p>
    <textarea id="bl" rows="14" class="full">${esc((S.banterLines && S.banterLines.length ? S.banterLines : DEFAULT_BANTER).join('\n'))}</textarea>
    <div class="row gap mt"><button id="bl-save" class="primary">저장</button><button id="bl-reset" class="sm">기본 문구로</button></div>`, () => {
    $('#bl-save').onclick = () => { S.banterLines = $('#bl').value.split('\n').map(x => x.trim()).filter(Boolean); persist(); closeModal(); toast(`만담 ${S.banterLines.length}개 저장 (다음 경기부터 적용)`); };
    $('#bl-reset').onclick = () => { S.banterLines = null; persist(); closeModal(); toast('기본 문구로 되돌렸어요'); };
  });
  $('#t-draw').onclick = () => {
    if (S.order.length < 2) return toast('참가자가 2명 이상 필요해요');
    if (T && !confirm('조를 다시 추첨하면 지금까지의 대회 기록이 지워져요. 계속할까요?')) return;
    cfg();
    S.tournament = createTournament(S.order.slice(), { groups: C.groups, advance: C.advance, thirdPlace: C.thirdPlace });
    persist(); renderAll(); broadcastState(); drawAnimation();
  };
  const tr = $('#t-reset'); if (tr) tr.onclick = () => { if (confirm('대회를 초기화할까요?')) { S.tournament = null; S.history = []; persist(); renderAll(); broadcastState(); } };
  const ts = $('#t-start'); if (ts) ts.onclick = startRound;
  const tn = $('#t-next'); if (tn) tn.onclick = () => { advanceRound(S.tournament); persist(); renderAll(); broadcastState(); };
  const tg = $('#t-golive'); if (tg) tg.onclick = () => setTab('live');
  const ta = $('#t-awards'); if (ta) ta.onclick = showAwards;
  const tr2 = $('#t-report'); if (tr2) tr2.onclick = printReport;
  const trl = $('#t-reel'); if (trl) trl.onclick = startReel;
}
function matchRow(m) {
  const T = S.tournament; const r = T.results[m.id]; const run = runners[m.id];
  const sc = r ? `${r.hs} : ${r.as}${r.pens ? ` <small>(PK ${r.pens[0]}:${r.pens[1]})</small>` : ''}` : run ? `<span class="live">${run.match.teams[0].score} : ${run.match.teams[1].score}</span>` : 'vs';
  return `<div class="mrow ${r ? 'done' : ''}"><span class="lbl">${esc(m.label)}</span>
    <span class="t h ${r && r.winner === m.home ? 'win' : ''}">${teamTag(m.home)}</span><span class="sc">${sc}</span><span class="t a ${r && r.winner === m.away ? 'win' : ''}">${teamTag(m.away)}</span>
    ${run && !run.done ? `<button class="sm" data-watch="${m.id}">보기</button>` : ''}</div>`;
}
function teamTag(cid) { const p = S.participants[cid]; if (!p) return '?'; return `<span class="swatch" style="background:${esc(p.color)};border-color:${esc(p.color2)}"></span>${esc(p.team)}`; }
function groupTable(T, g) {
  const tb = standings(T, g.name);
  const q = new Set(T.phase !== 'group' && T.knockout ? T.knockout.rounds[0].flatMap(m => [m.home, m.away]) : []);
  return `<div class="card gtable"><h4>${g.name}조</h4><table class="tbl"><thead><tr><th></th><th>팀</th><th>경기</th><th>승</th><th>무</th><th>패</th><th>득실</th><th>승점</th></tr></thead><tbody>
  ${tb.map((r, i) => `<tr class="${q.has(r.id) ? 'q' : ''}"><td>${i + 1}</td><td>${teamTag(r.id)}</td><td>${r.p}</td><td>${r.w}</td><td>${r.d}</td><td>${r.l}</td><td>${r.gd > 0 ? '+' : ''}${r.gd}</td><td><b>${r.pts}</b></td></tr>`).join('')}
  </tbody></table></div>`;
}
function bracketHTML(T) {
  const K = T.knockout;
  return `<div class="card"><h3>토너먼트</h3><div class="bracket">${K.rounds.map((r, i) => `<div class="bcol"><h4>${K.names[i]}</h4>${r.map(m => {
    const res = T.results[m.id];
    return `<div class="bm ${m.stage === 'third' ? 'third' : ''}"><div class="${res && res.winner === m.home ? 'win' : ''}">${teamTag(m.home)}<b>${res ? res.hs : ''}</b></div><div class="${res && res.winner === m.away ? 'win' : ''}">${teamTag(m.away)}<b>${res ? res.as : ''}</b></div>${res && res.pens ? `<small>PK ${res.pens[0]}:${res.pens[1]}</small>` : ''}${m.stage === 'third' ? '<small>3·4위전</small>' : ''}</div>`;
  }).join('')}</div>`).join('')}</div></div>`;
}

function printReport() {
  const H = S.history.filter(h => h.names);
  if (!H.length) return toast('아직 기록된 경기가 없어요');
  const aw = computeAwards();
  const tn = c => S.participants[c] ? `${esc(S.participants[c].team)} <small>(${esc(S.participants[c].name)})</small>` : '?';
  const rows = H.map(h => `<section><h3>${esc(h.label)}${h.friendly ? ' (친선)' : ''} ${h.weather && WEATHER[h.weather] ? WEATHER[h.weather].icon : ''}</h3>
    <table><tr><th>${tn(h.home)}</th><th class="sc">${h.hs} : ${h.as}${h.pens ? `<br><small>PK ${h.pens[0]}:${h.pens[1]}</small>` : ''}</th><th>${tn(h.away)}</th></tr>
    <tr><td>${esc((h.tactics || [])[0] || '')}</td><td class="sc small">최종 전술</td><td>${esc((h.tactics || [])[1] || '')}</td></tr>
    ${h.ht ? `<tr><td></td><td class="sc small">전반 ${h.ht[0]}:${h.ht[1]}</td><td></td></tr>` : ''}
    ${h.stats ? `<tr><td>점유율 ${h.stats[0].poss}% · 슈팅 ${h.stats[0].shots}(${h.stats[0].sot})</td><td class="sc small">기록</td><td>점유율 ${h.stats[1].poss}% · 슈팅 ${h.stats[1].shots}(${h.stats[1].sot})</td></tr>` : ''}</table>
    <p class="small">⚽ ${(h.scorers || []).map(s => `${esc(s.min)} ${esc(s.text.replace(/^⚽ 골!!! /, ''))}`).join(' / ') || '득점 없음'}${h.mom ? ` · MVP ${esc(h.mom.name)} (${h.mom.rt})` : ''}</p></section>`).join('');
  const w = window.open('', '_blank');
  if (!w) return toast('팝업이 차단되었어요. 팝업을 허용해 주세요.');
  w.document.write(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>Football Manager BK 경기 리포트</title><style>
    body{font-family:system-ui,'Malgun Gothic',sans-serif;margin:24px;color:#111} h1{margin:0 0 4px} section{border:1px solid #ccc;border-radius:10px;padding:10px 14px;margin:10px 0;page-break-inside:avoid}
    table{width:100%;border-collapse:collapse} th,td{padding:4px 6px;text-align:left;vertical-align:top;font-size:13px} th:last-child,td:last-child{text-align:right} .sc{text-align:center!important;width:110px;font-size:18px} .small{font-size:12px;color:#555}
    .aw{display:inline-block;border:1px solid #e0c060;background:#fff8e0;border-radius:8px;padding:6px 10px;margin:4px;font-size:13px} @media print{button{display:none}}</style></head><body>
    <button onclick="print()" style="float:right;padding:8px 14px">🖨 인쇄 / PDF 저장</button>
    <h1>⚽ Football Manager BK 경기 리포트</h1><p class="small">${new Date().toLocaleString('ko-KR')} · 총 ${H.length}경기</p>
    ${aw.length ? `<h2>🏅 시상</h2>${aw.map(a => `<span class="aw">${a.icon} <b>${esc(a.title)}</b> — ${esc(a.who)}</span>`).join('')}` : ''}
    <h2>경기 기록</h2>${rows}</body></html>`);
  w.document.close();
}

function showAwards() {
  const list = computeAwards();
  if (!list.length) return toast('아직 기록된 경기가 없어요');
  let i = -1;
  const render = () => {
    const shown = list.slice(0, i + 1);
    modal(`<div class="awards"><h2 class="center">🏆 Football Manager BK 시상식</h2>
      <div class="aw-list">${shown.map((a, k) => `<div class="aw ${k === i ? 'new' : ''}"><div class="aw-icon">${a.icon}</div><div><div class="aw-title">${esc(a.title)}</div><div class="aw-who">${esc(a.who)}</div><div class="small muted">${esc(a.detail)}</div></div></div>`).join('')}</div>
      <div class="center mt">${i < list.length - 1 ? `<button id="aw-next" class="primary big">${i < 0 ? '시상 시작' : '다음 상 발표 ➜'}</button>` : '<p><b>🎉 모두 수고했어요!</b></p>'}</div></div>`, () => {
      const b = $('#aw-next'); if (b) b.onclick = () => { i++; render(); };
    });
  };
  render();
}

function drawAnimation() {
  const T = S.tournament;
  modal(`<h2 class="center">🎲 조 추첨 결과</h2><div class="draw-grid">${T.groups.map(g => `<div class="card"><h3>${g.name}조</h3>${g.members.map((c, i) => `<div class="draw-item" style="animation-delay:${(i * T.groups.length + T.groups.indexOf(g)) * 0.25}s">${teamTag(c)}</div>`).join('')}</div>`).join('')}</div>`);
}

// ----- 중계 -----
function renderLive() {
  const list = Object.values(runners).sort((a, b) => a.id < b.id ? -1 : 1);
  if (!viewId || !runners[viewId]) viewId = list.length ? list[list.length - 1].id : null;
  renderLiveList();
  setupRenderer();
}
function renderLiveList() {
  const el = $('#live-list'); if (!el) return;
  const list = Object.values(runners).sort((a, b) => a.id < b.id ? -1 : 1);
  el.innerHTML = list.length ? list.map(r => {
    const s = r.summary();
    return `<div class="lm ${r.id === viewId ? 'on' : ''} ${r.done ? 'done' : ''}" data-id="${r.id}">
      <div class="small muted">${esc(r.label)} ${r.done ? '· 종료' : '· ' + fmtClock(s.clock)}</div>
      <div><span class="swatch" style="background:${s.colors[0]}"></span>${esc(s.names[0])} <b>${s.score[0]} : ${s.score[1]}</b> ${esc(s.names[1])}<span class="swatch" style="background:${s.colors[1]}"></span>${s.pen ? ` <small>(PK ${s.pen[0]}:${s.pen[1]})</small>` : ''}</div></div>`;
  }).join('') : '<p class="muted">진행 중인 경기가 없습니다. [대회] 탭에서 라운드를 시작하세요.</p>';
  $$('#live-list .lm').forEach(d => d.onclick = () => { viewId = d.dataset.id; setupRenderer(true); renderLiveList(); });
}
let lastEvLen = -1, lastViewForEv = null, bannerUntil = 0;
const gmReplayQueue = []; let gmReplay = null;
function gmOverlay(ov, r) {
  const el = $('#gm-ov'); if (!el) return;
  el.innerHTML = overlayHTML(ov, r.match.teams.map(t => ({ name: t.name, color: t.color })));
  el.classList.add('show');
  if (ov.focus) setFocus(renderer, ov.focus, ov.dur);
  clearTimeout(gmOverlay._t); gmOverlay._t = setTimeout(() => el.classList.remove('show'), ov.dur);
}
function tallyVotes(r) {
  r.voteDone = true;
  const cnt = {}; for (const k of Object.values(r.votes)) cnt[k] = (cnt[k] || 0) + 1;
  const best = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0];
  if (!best) return;
  const c = r.cands.find(x => x.key === best[0]);
  const e = { i: 'mv' + (r.bn++), type: 'fanmvp', text: `👥 관중이 뽑은 MVP: ${c.name} (${c.team}) — ${best[1]}표 / 총 ${Object.keys(r.votes).length}표`, side: +best[0].split(':')[0], min: '종료', t: 1e9, big: true };
  r.shown.push(e);
  const h = S.history.find(x => x.id === r.id); if (h) { h.fanMvp = { name: c.name, team: c.team, n: best[1] }; persist(); }
  if (viewId === r.id) gmBanter(e);
  for (const cid of r.recipients()) send(cid, { t: 'fanmvp', mid: r.id, text: e.text });
}
function showTrophy(p) {
  const el = $('#gm-trophy'); if (!el || !p) return;
  el.innerHTML = `<div class="trophy-box"><div class="trophy-icon">🏆</div><div class="trophy-t">CHAMPION</div><div class="trophy-team" style="color:${esc(p.color)}">${esc(p.team)}</div><div class="trophy-m">${esc(p.name)} 감독</div></div>`;
  el.classList.add('show'); confetti(el);
  el.onclick = () => el.classList.remove('show');
}
function confetti(host) {
  const colors = ['#ffd54f', '#e53935', '#43a047', '#1e88e5', '#ffffff', '#ab47bc'];
  for (let i = 0; i < 140; i++) {
    const d = document.createElement('i'); d.className = 'cf';
    d.style.left = Math.random() * 100 + '%'; d.style.background = colors[i % colors.length];
    d.style.animationDelay = (Math.random() * 2.5) + 's'; d.style.animationDuration = (2.5 + Math.random() * 2.5) + 's';
    d.style.transform = `rotate(${Math.random() * 360}deg)`;
    host.appendChild(d);
  }
  setTimeout(() => host.querySelectorAll('.cf').forEach(x => x.remove()), 9000);
}
function gmBanter(e) {
  const el = $('#gm-cap'); if (!el) return;
  el.textContent = e.text; el.classList.add('show');
  if (e.focus) setFocus(renderer, e.focus, 7000);
  clearTimeout(gmBanter._t); gmBanter._t = setTimeout(() => el.classList.remove('show'), 7000);
}
let tts = false;
function speak(e) {
  if (!tts || !window.speechSynthesis) return;
  if (!e.big && !['goal', 'save', 'post', 'chance', 'banter', 'talk', 'interview'].includes(e.type)) return;
  const txt = e.text.replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\uFE0F]/gu, '').replace(/\(.*?\)/g, '').trim();
  if (speechSynthesis.pending) speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(txt); u.lang = 'ko-KR'; u.rate = e.type === 'goal' ? 1.15 : 1.05; u.pitch = e.type === 'goal' ? 1.3 : 1;
  speechSynthesis.speak(u);
}
function introHTML(teams, secs) {
  const card = (t) => `<div class="intro-team" style="--c:${t.color};--c2:${contrast(t.color)}">
    <div class="it-head">${esc(t.name)}<small>${esc(t.manager)} 감독 · ${esc(t.formation)}</small>${t.motto ? `<div class="it-motto">“${esc(t.motto)}”</div>` : ''}</div>
    <div class="it-pitch">${t.lineup.map(p => `<span class="it-dot" style="left:${p.pos === 'GK' ? 50 : 6 + p.v / 68 * 88}%;top:${p.pos === 'GK' ? 92 : 82 - p.du / 40 * 70}%"><b>${esc(p.number)}</b><i>${esc(p.name)}</i></span>`).join('')}</div>
    <ol class="it-list">${t.lineup.map(p => `<li><span>${p.pos}</span>${esc(p.name)}</li>`).join('')}</ol></div>`;
  const W = WEATHER[(runners[viewId] || {}).match ? runners[viewId].match.weather : 'clear'] || WEATHER.clear;
  const fin = runners[viewId] && runners[viewId].final;
  return `${fin ? '<div class="final-banner">🏆 FINAL · 결승전</div>' : ''}<div class="intro ${fin ? 'final' : ''}">${card(teams[0])}<div class="it-vs">VS<div class="it-count">${secs}</div><div class="it-w">${W.icon}<small>${W.name}</small></div></div>${card(teams[1])}</div>`;
}
function setupRenderer(force) {
  const cv = $('#gm-pitch'); if (!cv) return;
  if (!renderer) renderer = new PitchRenderer(cv, { orient: 'landscape', showNames: true });
  const r = runners[viewId];
  if (r && (force || renderer._mid !== r.id)) {
    renderer._mid = r.id;
    const names = {};
    for (const [side, t] of r.info.teams.entries()) for (const p of t.players) names[side + ':' + p.id] = { name: p.name, number: p.number };
    renderer.setTeams(r.match.teams.map(t => ({ color: t.color, color2: t.color2, gk: '#212121' })), names);
    renderer.weather = r.match.weather;
    lastEvLen = -1;
  }
}
function startReel() {
  let list = goalReels.filter(g => !g.friendly);
  if (!list.length) list = goalReels.slice();
  if (!list.length) return toast('아직 저장된 골 장면이 없어요');
  reel = { list, i: -1, rp: null };
  setTab('live'); nextReel();
}
function nextReel() {
  reel.i++;
  if (reel.i >= reel.list.length) { reel = null; $('#gm-cap').classList.remove('show'); renderer && renderer.setTeams(renderer.teams, renderer.names); renderer && (renderer._mid = null); toast('🎬 골 모음 끝!'); return; }
  const g = reel.list[reel.i];
  renderer.setTeams(g.teams.map(t => ({ ...t, gk: '#212121' })), g.names); renderer._mid = null; renderer.weather = 'clear';
  reel.rp = new Replay(g.frames, 170); reel.rp.side = g.side;
  const cap = $('#gm-cap'); cap.textContent = `⚽ ${g.label} · ${g.min} ${g.text}`; cap.classList.add('show');
}
function drawReel() {
  if (!renderer) setupRenderer();
  const g = reel.list[reel.i];
  if (!reel.rp || reel.rp.done) return nextReel();
  const sm = reel.rp.sample();
  const trails = Object.fromEntries(Object.entries(sm.trails).filter(([k]) => +k.split(':')[0] === g.side));
  renderer.draw(sm.pos, sm.dirs, { trails, label: `🎬 골 모음 ${reel.i + 1}/${reel.list.length}` });
  $('#gm-score').innerHTML = `<div class="sb-team" style="--c:${g.teams[0].color};--c2:${contrast(g.teams[0].color)}">${esc(g.teams[0].name)}</div><div class="sb-score">🎬</div><div class="sb-team" style="--c:${g.teams[1].color};--c2:${contrast(g.teams[1].color)}">${esc(g.teams[1].name)}</div><div class="sb-clock">골 하이라이트 모음 · 화면을 클릭하면 다음 골 · <a href="#" id="reel-stop">그만 보기</a></div>`;
  const st = $('#reel-stop'); if (st) st.onclick = ev => { ev.preventDefault(); reel.i = reel.list.length; nextReel(); };
}

function gmFrame() {
  requestAnimationFrame(gmFrame);
  if (!$('#panel-live').classList.contains('on')) return;
  const r = runners[viewId];
  if (!renderer) return;
  if (!r) { renderer.draw(null); $('#gm-score').innerHTML = ''; return; }
  setupRenderer();
  const m = r.match;
  // 입장 연출
  const introEl = $('#gm-intro');
  const left = r.introUntil - performance.now();
  if (left > 0) {
    const secs = Math.ceil(left / 1000);
    if (introEl._mid !== r.id || introEl._s !== secs) { introEl.innerHTML = introHTML(r.intro, secs); introEl._mid = r.id; introEl._s = secs; }
    introEl.classList.add('show');
  } else introEl.classList.remove('show');
  // 골 모음 재생
  if (reel) { drawReel(); return; }
  // 골 리플레이 (배너가 끝난 뒤 재생)
  if (!gmReplay && gmReplayQueue.length && !bannerUntil) {
    const q = gmReplayQueue.shift();
    if (q.mid === viewId) { gmReplay = new Replay(q.frames); gmReplay.side = q.side; }
  }
  if (gmReplay) {
    if (gmReplay.done) gmReplay = null;
    else {
      const sm = gmReplay.sample();
      const trails = Object.fromEntries(Object.entries(sm.trails).filter(([k]) => +k.split(':')[0] === gmReplay.side));
      renderer.draw(sm.pos, sm.dirs, { trails, label: '⏪ 골 리플레이' });
      return;
    }
  }
  const names = renderer.names;
  for (const side of [0, 1]) for (const p of m.onPitch(side)) { const k = side + ':' + p.id; if (names[k]) names[k].gk = p.pos === 'GK'; }
  const f = r.done ? m.frame() : r.outFrame;
  renderer.draw(r.done ? toPos(f) : r.dir.sample(), f.d, { label: r.dir.label && !r.done ? '🎬 ' + r.dir.label : null });
  const ffOn = !r.done && r.dir.ff && f.st === 'play';
  $('#gm-ff').classList.toggle('show', ffOn);
  $('#gm-score').innerHTML = `
    <div class="sb-team" style="--c:${m.teams[0].color};--c2:${contrast(m.teams[0].color)}">${esc(m.teams[0].name)}<i class="cheer" style="width:${r.cheer[0]}%"></i></div>
    <div class="sb-score">${f.s[0]} : ${f.s[1]}${f.pen ? `<small>PK ${f.pen.s[0]}:${f.pen.s[1]}</small>` : ''}</div>
    <div class="sb-team" style="--c:${m.teams[1].color};--c2:${contrast(m.teams[1].color)}">${esc(m.teams[1].name)}<i class="cheer" style="width:${r.cheer[1]}%"></i></div>
    <div class="sb-clock">${WEATHER[m.weather] ? WEATHER[m.weather].icon + ' ' : ''}${periodLabel(f.pd, f.st)} ${f.st === 'play' ? fmtClock(f.c) : ''} ${ffOn ? '<span class="ff">⏩</span>' : ''}${r.htUntil ? ` · 후반까지 ${Math.max(0, Math.ceil((r.htUntil - performance.now()) / 1000))}초` : ''}</div>`;
  const SE = r.shown;
  if (lastEvLen !== SE.length || lastViewForEv !== viewId) {
    if (lastViewForEv === viewId && lastEvLen >= 0) for (const e of SE.slice(lastEvLen)) { speak(e); playEvent(e); if (e.type === 'banter' || e.type === 'talk' || e.type === 'cheer') gmBanter(e); }
    lastEvLen = SE.length; lastViewForEv = viewId;
    const evs = SE.slice(-40).reverse();
    $('#gm-feed').innerHTML = evs.map(e => `<div class="ev ev-${e.type} ${e.big ? 'big' : ''} ${e.cancelled ? 'cancelled' : ''}"><span class="min">${e.min}</span>${e.side >= 0 ? `<span class="swatch" style="background:${m.teams[e.side].color}"></span>` : ''}${esc(e.text)}</div>`).join('');
    const last = SE[SE.length - 1];
    if (last && last.big && (last.type === 'goal' || last.type === 'red' || last.type === 'var' || last.type === 'hidden' || last.type === 'wrongcall' || last.type === 'fulltime')) {
      const b = $('#gm-banner'); b.innerHTML = last.type === 'goal' ? `⚽ GOAL!<div class="sub">${esc(last.text.replace(/^⚽ 골!!! /, ''))}</div>` : esc(last.text.length > 60 ? last.text.slice(0, 60) + '…' : last.text); b.className = 'banner show ' + last.type; bannerUntil = performance.now() + 3200;
    }
    // 통계
    const st = r.done ? m.stats() : r.dir.stats();
    const row = (l, a, b) => `<div class="strow"><span>${a}</span><label>${l}</label><span>${b}</span><div class="bar"><i style="width:${(Number(a) + Number(b)) ? Number(a) / (Number(a) + Number(b)) * 100 : 50}%;background:${m.teams[0].color}"></i></div></div>`;
    $('#gm-stats').innerHTML = row('점유율 %', st[0].poss, st[1].poss) + row('슈팅', st[0].shots, st[1].shots) + row('유효슈팅', st[0].sot, st[1].sot) + row('패스 성공률 %', Math.round(st[0].passOk / Math.max(1, st[0].passes) * 100), Math.round(st[1].passOk / Math.max(1, st[1].passes) * 100)) + row('코너킥', st[0].corners, st[1].corners) + row('파울', st[0].fouls, st[1].fouls) + row('경고', st[0].yc, st[1].yc) + row('퇴장', st[0].rc, st[1].rc) + row('오프사이드', st[0].offsides, st[1].offsides)
      + `<div class="tac-sum"><div><b>${esc(m.teams[0].name)}</b> ${esc(tacticSummary({ formation: m.teams[0].formation, slots: m.teams[0].slots, tactic: m.teams[0].tactic }))}</div><div><b>${esc(m.teams[1].name)}</b> ${esc(tacticSummary({ formation: m.teams[1].formation, slots: m.teams[1].slots, tactic: m.teams[1].tactic }))}</div><div>상성: ${esc(m.teams[0].name)} 기준 ${edgeText(m.teams[0].edge)}</div></div>`;
  }
  if (bannerUntil && performance.now() > bannerUntil) { $('#gm-banner').className = 'banner'; bannerUntil = 0; }
}

// ---------------------------------------------------------------- 모달 / QR
function modal(html, after) {
  $('#modal-body').innerHTML = html; $('#modal').classList.add('show');
  if (after) after();
}
function closeModal() { $('#modal').classList.remove('show'); }
function drawQR(el, text, cell) {
  if (!el || !window.qrcode) return;
  const q = window.qrcode(0, 'M'); q.addData(text); q.make();
  el.innerHTML = q.createSvgTag({ cellSize: cell, margin: 2, scalable: true });
}

function renderAll() {
  renderTop(); renderParticipants(); renderRoster(); renderTournament(); renderLive();
}

// ---------------------------------------------------------------- 시작
window.addEventListener('DOMContentLoaded', () => {
  $$('.gm-tab').forEach(b => b.onclick = () => setTab(b.dataset.tab));
  $('#btn-help').onclick = () => modal(HELP);
  $('#modal').onclick = e => { if (e.target.id === 'modal' || e.target.classList.contains('mclose')) closeModal(); };
  $('#gm-pitch').addEventListener('click', () => { if (reel && reel.rp) reel.rp.t0 = -1e9; });
  $('#btn-full').onclick = () => { const el = $('#live-main'); if (document.fullscreenElement) document.exitFullscreen(); else el.requestFullscreen && el.requestFullscreen(); setTimeout(() => renderer && renderer.resize(), 200); };
  $('#btn-pause').onclick = () => { paused = !paused; $('#btn-pause').textContent = paused ? '▶ 재개' : '⏸ 일시정지'; };
  $('#btn-speed').onclick = () => { speedMul = speedMul === 1 ? 2 : speedMul === 2 ? 0.5 : 1; $('#btn-speed').textContent = `속도 x${speedMul}`; };
  $('#btn-sfx').onclick = () => { setSound(!soundOn()); $('#btn-sfx').textContent = soundOn() ? '🔊 효과음 ON' : '🔈 효과음'; if (soundOn()) playEvent({ type: 'kickoff' }); };
  $('#btn-tts').onclick = () => { tts = !tts; $('#btn-tts').textContent = tts ? '🔊 음성 중계 ON' : '🔇 음성 중계'; if (tts && window.speechSynthesis) speechSynthesis.speak(new SpeechSynthesisUtterance('음성 중계를 시작합니다')); };
  $('#btn-skipht').onclick = () => { const r = runners[viewId]; if (r && r.htUntil) r.htUntil = performance.now(); };
  window.addEventListener('resize', () => renderer && renderer.resize());
  document.addEventListener('fullscreenchange', () => setTimeout(() => renderer && renderer.resize(), 100));
  startNet();
  renderAll();
  setTab(S.tournament ? 'tournament' : 'people');
  requestAnimationFrame(gmFrame);
  setInterval(() => { renderTop(); broadcastLive(); }, 3000);
  setInterval(() => { if ($('#panel-tournament').classList.contains('on')) renderTournament(); if ($('#panel-people').classList.contains('on')) { const a = document.activeElement; if (!a || a.tagName !== 'TEXTAREA') renderParticipants(); } }, 4000);
  // 테스트용 핸들
  window.__gm = { S, runners, startRound, friendly: startFriendly, tally: tallyVotes, reel: startReel, computeAwards, showAwards, printReport, aiParticipant, persist, renderAll, speed: v => { speedMul = v; }, advance: () => { advanceRound(S.tournament); persist(); renderAll(); broadcastState(); } };
});

const HELP = `<h2>📖 진행 가이드</h2>
<h3>추천 시간표 (13:50 ~ 15:40)</h3>
<table class="tbl"><tbody>
<tr><td>13:50 – 14:00</td><td><b>접속 · 팀 만들기</b> — [참가자] 탭의 QR을 프로젝터에 띄우고 학생 입장. 팀 이름·색상 정하기</td></tr>
<tr><td>14:00 – 14:15</td><td><b>전술 짜기</b> — 포메이션·선발 11명·전술 선택 (자동 저장). [참가자] → 친선전으로 시범 경기 한 판 보여주기</td></tr>
<tr><td>14:15 – 14:40</td><td><b>조별리그 3라운드</b> — [대회] → 조 추첨 → 라운드 시작. 한 라운드 약 7분 (조당 3팀이면 매 라운드 1팀 휴식·관전)</td></tr>
<tr><td>14:40 – 14:50</td><td><b>8강</b> (동시 진행, 프로젝터로 한 경기 중계)</td></tr>
<tr><td>14:50 – 15:00</td><td><b>4강</b></td></tr>
<tr><td>15:00 – 15:15</td><td><b>결승 · 3·4위전</b> — 결승은 [대회 설정]에서 하프 길이를 늘려도 좋아요 (예: 240초)</td></tr>
<tr><td>15:15 – 15:40</td><td>시상 · 정리 (여유 시간)</td></tr>
</tbody></table>
<h3>운영 팁</h3>
<ul>
<li>경기는 모두 <b>이 GM 화면에서 계산</b>됩니다. 경기 중에는 이 탭을 닫거나 새로고침하지 마세요. (대회 기록은 자동 저장됩니다)</li>
<li>학생은 경기 중에 <b>교체(5명, 3번의 기회 + 하프타임) · 전술 변경 · 감독 한마디 · 명장병(경기당 1회)</b>를 할 수 있어요.</li>
<li>참가자가 전술을 제출하지 않으면 추천 라인업으로 자동 출전합니다.</li>
<li>결석생 자리는 <b>🤖 AI 팀 추가</b>로 채울 수 있어요.</li>
<li><b>인터넷이 불안정할 때</b>: 학생 화면 아래의 [전술 코드]를 카톡으로 받아 [참가자] → 코드 입력. 경기는 프로젝터 화면으로 함께 봅니다.</li>
<li>접속 경로 표시: <b>P2P</b>(학생 폰과 직접 연결) / <b>릴레이</b>(인터넷 중계 서버). 둘 중 하나만 초록색이어도 됩니다.</li>
<li>중계 화면: ⛶ 전체화면, ⏸ 일시정지, 속도 조절, 하프타임 건너뛰기.</li>
<li><b>🔊 음성 중계</b>: 중계 화면에서 켜면 골·선방 등 주요 장면을 한국어 음성으로 읽어줘요 (교실 스피커 연결 추천).</li>
<li><b>가벼운 모드</b>: 학생이 [대회] 탭에서 다른 팀에게 <b>🤝 친선전</b>을 신청할 수 있어요 (이 GM 화면이 자동 진행, 대회 기록 제외). <b>🤖 AI 챌린지</b>는 학생 폰 안에서 혼자 돌아가서 GM·인터넷이 없어도 돼요 (Lv.1~5). 대회 경기가 시작되면 AI 챌린지는 자동 중단됩니다.</li>
</ul>
<h3>경기 규칙</h3>
<p class="small">FIFA 규칙 기반: 오프사이드 · 파울/프리킥/페널티킥 · 경고 누적 퇴장/다이렉트 퇴장 · 부상 · 5명 교체(3번의 기회) · VAR(득점·PK·레드카드 확인) · 골라인 판독기 · 낮은 확률의 오심 · 추가시간 · 토너먼트는 연장전과 승부차기.</p>`;

function broadcastLive() {
  const live = Object.values(runners).filter(r => !r.done).map(r => r.summary());
  for (const cid of S.order) if (!S.participants[cid].ai && net && net.connected(cid)) send(cid, { t: 'live', live });
}
