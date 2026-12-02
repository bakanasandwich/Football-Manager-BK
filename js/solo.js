// ===== 1인 모드 : 학생 폰 안에서 AI와 경기 (GM·인터넷 불필요) =====
import { Match } from './engine.js';
import { Director } from './director.js';
import { Showrunner } from './showrunner.js';
import { makeAISetup, aiManage, AI_LEVELS, AI_BONUS } from './ai.js';
import { TEAM_COLORS } from './data.js';
import { matchupNotes, tacticSummary, formationLabel, sanitizeSetup } from './common.js';

const AI_NAMES = ['루키 유나이티드', '아마추어 FC', '프로 시티', '명장 레알', '레전드 올스타'];

export class LocalGame {
  constructor({ roster, setup, me, level, onMessage, halfReal = 120, htReal = 25, knockout = false }) {
    this.roster = roster; this.level = level; this.out = onMessage;
    this.halfReal = halfReal; this.htReal = htReal;
    this.id = 'solo-' + Date.now().toString(36);
    const my = sanitizeSetup(setup, roster);
    const ai = makeAISetup(roster, level, my);
    let aiCol = TEAM_COLORS[(level * 3) % TEAM_COLORS.length];
    if (aiCol[0] === me.color) aiCol = TEAM_COLORS[(level * 3 + 5) % TEAM_COLORS.length];
    const mk = (name, s, color, color2) => ({ name, color, color2, formation: s.formation, slots: s.slots, tactic: s.tactic, lineup: s.lineup, bench: s.bench, captain: s.captain, pk: s.pk, fk: s.fk, corner: s.corner });
    this.setups = [my, ai];
    this.match = new Match({ home: mk(me.team || '우리 팀', my, me.color, me.color2), away: mk(AI_NAMES[level - 1], ai, aiCol[0], aiCol[1]), roster, knockout, extraTime: false, weather: 'random' });
    this.match.teams[1].bonus = AI_BONUS[level] || 1; this.match._retac();
    this.edge0 = this.match.teams.map(t => t.edge);
    this.dir = new Director(this.match, { halfReal, etReal: 40 });
    this.dir.evIdx = this.match.events.length;
    this.show = new Showrunner(this.match, this.dir, {}); this.extraEv = []; this.bn = 0;
    this.label = `AI 챌린지 Lv.${level} ${AI_LEVELS[level - 1].icon} ${AI_LEVELS[level - 1].name}`;
    this.acc = 0; this.htUntil = 0; this.done = false; this.evSent = 0; this.lastFrame = 0; this.lastDetail = 0; this.lastAI = 0; this.replaySent = new Set();
    const now = performance.now();
    this.introUntil = now + 6000; this.periodStart = this.introUntil;
    const pn = id => roster.find(p => p.id === id) || { name: '?', number: '' };
    this.intro = this.match.teams.map((t, i) => ({ name: t.name, color: t.color, color2: t.color2, manager: i ? 'AI ' + AI_LEVELS[level - 1].name : (me.name || '나'), motto: i ? ['오늘도 몸풀기다!', '최선을 다하겠습니다.', '프로의 품격을 보여주지.', '네 전술은 이미 읽었다.', '전설은 지지 않는다.'][level - 1] : (me.motto || ''), formation: formationLabel(this.setups[i]),
      lineup: this.setups[i].lineup.map((id, k) => ({ pos: t.slots[k].pos, name: pn(id).name, number: pn(id).number, du: t.slots[k].du, v: t.slots[k].v })) }));
  }
  start() {
    const m = this.match;
    this.out({ t: 'match', mid: this.id, side: 0, info: m.info(), label: this.label, events: m.events.slice(), detail: m.teamDetail(0), frame: m.frame(), intro: { until: Date.now() + 6000, teams: this.intro, weather: m.weather } });
    this.last = performance.now();
    this.timer = setInterval(() => this.tick(), 33);
  }
  stop() { clearInterval(this.timer); this.done = true; }
  handle(msg) {
    if (msg.t === 'cmd' && msg.mid === this.id && !this.done) {
      const res = this.match.command(0, msg.cmd);
      this.out({ t: 'cmdres', ok: res.ok, msg: res.msg || (res.ok ? '적용되었습니다.' : '실패했어요.'), kind: msg.cmd.type });
      this.out({ t: 'd', mid: this.id, detail: this.match.teamDetail(0), stats: this.match.stats() });
    }
  }
  speed(now) {
    const m = this.match;
    if (m.state === 'pens') return 2.2;
    if (m.mode === 'goal') return 3.5;
    const G = 2700 + (m.added != null ? m.added * 60 : 180), R = this.halfReal, base = G / R;
    const e = (now - this.periodStart) / 1000;
    const k = Math.max(0.45, Math.min(4, (Math.max(30, G - m.clock) / Math.max(4, R - e)) / base));
    const d = m.danger();
    return Math.min(Math.max(80, base * 2), Math.max(2.5, base * (d >= 0.7 ? 0.22 : d >= 0.3 ? 0.7 : 1.8) * k));
  }
  tick() {
    if (this.done) return;
    const m = this.match, now = performance.now();
    const dt = Math.min(0.25, (now - this.last) / 1000); this.last = now;
    if (now < this.introUntil) return;
    const st = this.htUntil ? m.state : this.dir.advance(dt);
    if (st === 'halftime') {
      if (!this.htUntil) {
        if (!this.htScore) this.htScore = [m.teams[0].score, m.teams[1].score];
        this.htUntil = now + this.htReal * 1000;
        const ti = m.tacticInfo(0);
        aiManage(m, 1, this.level);
        this.out({ t: 'ht', mid: this.id, until: Date.now() + this.htReal * 1000, ana: { notes: matchupNotes(ti.my, ti.opp), oppSummary: tacticSummary({ formation: ti.oppFormation, slots: m.teams[1].slots, tactic: ti.opp }), stats: m.stats() } });
      }
      if (now >= this.htUntil) { this.htUntil = 0; m.resume(); this.dir.resumed(); }
    } else if (st === 'finished') return this.finish();
    else {
      if (now - this.lastAI > 1000) { this.lastAI = now; aiManage(m, 1, this.level); }
      const o = this.show.tick();
      if (o.overlay) this.out({ t: 'ov', mid: this.id, ov: o.overlay });
      if (o.banter) { const f = this.dir.frameAt().f; this.extraEv.push({ i: 'b' + (this.bn++), type: 'banter', text: o.banter.text, side: o.banter.side, min: (Math.floor(f.c / 60) + 1) + "'", t: this.dir.cursor, focus: [[o.banter.side, o.banter.id]] }); }
    }
    if (now - this.lastFrame > 120) {
      this.lastFrame = now;
      const ev = [...this.dir.takeEvents(), ...this.extraEv.splice(0)];
      this.out({ t: 'f', mid: this.id, f: this.dir.frameAt().f, ev, ff: this.dir.ff, hl: this.dir.label });
      for (const k of Object.keys(m.replays)) if (!this.replaySent.has(k) && +k < this.dir.evIdx) { this.replaySent.add(k); const e = m.events[+k]; this.out({ t: 'replay', mid: this.id, ev: +k, side: e.side, scorer: e.scorer, frames: m.replays[k] }); }
    }
    if (now - this.lastDetail > 1000) { this.lastDetail = now; this.out({ t: 'd', mid: this.id, detail: m.teamDetail(0), stats: this.dir.stats() }); }
  }
  finish() {
    if (this.done) return;
    this.stop();
    const m = this.match;
    this.dir.cursor = 1e9;
    const ev = this.dir.takeEvents();
    this.out({ t: 'f', mid: this.id, f: m.frame(), ev, ff: false });
    const ratings = m.ratings().sort((a, b) => b.rt - a.rt);
    const w = m.winner();
    const res = { hs: m.teams[0].score, as: m.teams[1].score, pens: m.pens ? m.pens.score : null, winner: w };
    this.out({ t: 'end', mid: this.id, res, stats: m.stats(), ratings, mom: ratings[0], names: [m.teams[0].name, m.teams[1].name], events: m.events.filter(e => e.big || ['tactic', 'sub', 'hidden', 'goal'].includes(e.type)),
      edge: this.edge0, ht: this.htScore || null, weather: m.weather, label: this.label,
      tactics: m.teams.map(t => tacticSummary({ formation: t.formation, slots: t.slots, tactic: t.tactic })), startTactics: this.setups.map(s => tacticSummary(s)), solo: { level: this.level, win: w === 0, draw: w === -1 } });
  }
}
