// ===== 중계 연출 (하이라이트 편집) =====
// 엔진을 화면보다 약 20초 앞서 시뮬레이션해 두고,
// 주요 장면(골·선방·찬스·빌드업·세트피스·카드…)이 오면 그 "직전부터" 거의 실제 속도로 보여주고
// 지루한 구간은 빨리감기한다. 실제 축구 하이라이트 영상처럼.
import { lerpPos, toPos } from './render.js';

const PERIOD_BASE = [0, 0, 2700, 5400, 6300];

export class Director {
  constructor(match, { halfReal = 150, etReal = 45, speedMul = () => 1 } = {}) {
    this.m = match; this.halfReal = halfReal; this.etReal = etReal; this.mul = speedMul;
    this.buf = [{ tt: match.totalTime, f: match.frame() }];
    this.cursor = match.totalTime; this.evIdx = 0;
    this.lead = 22; this.hl = null; this.curSpeed = 1;
    this.pd = 1; this.pStart = performance.now();
  }
  // 하프타임 후 재개
  resumed() { this.pStart = performance.now(); }

  _hlAt(t, th) {
    let best = null;
    for (let i = this.m.hl.length - 1; i >= 0; i--) {
      const h = this.m.hl[i];
      if (h.t1 < t - 60) break;
      if (h.t0 <= t && t <= h.t1 && h.imp >= th && (!best || h.imp > best.imp)) best = h;
    }
    return best;
  }

  advance(dt) {
    const m = this.m;
    let guard = 0;
    while ((m.state === 'play' || m.state === 'pens') && m.totalTime < this.cursor + this.lead && guard++ < 800) {
      m.step(); this.buf.push({ tt: m.totalTime, f: m.frame(), st: (this._n = (this._n || 0) + 1) % 8 === 0 ? m.stats() : null });
    }
    const last = this.buf[this.buf.length - 1].tt;
    // 현재 재생 위치의 기간·시계
    const f = this.frameAt().f;
    if (f.pd !== this.pd) { this.pd = f.pd; this.pStart = performance.now(); }
    const et = f.pd >= 3;
    const PL = et ? 900 : 2700, R = et ? this.etReal : this.halfReal;
    const pclock = f.c - (PERIOD_BASE[f.pd] || 0);
    const G = PL + (et ? 60 : 180);
    const e = (performance.now() - this.pStart) / 1000;
    const base = G / R;
    const k = (Math.max(20, G - pclock) / Math.max(3, R - e)) / base;   // >1 이면 일정보다 늦음
    // 늦을수록 덜 중요한 장면은 건너뜀
    let th = f.st === 'pens' ? 0 : k < 0.75 ? 3 : k < 1.25 ? 4 : k < 1.8 ? 5 : k < 2.6 ? 6 : 8;
    if (f.st !== 'pens' && e > R) th = 9;   // 시간 초과: 골·PK만
    const h = this._hlAt(this.cursor, th);
    let sp;
    if (f.st === 'pens') sp = 1.8;
    else if (h) sp = Math.min(3.2, Math.max(1.5, 1.6 * Math.max(1, k * 0.8)));
    else sp = Math.max(12, Math.min(220, base * 2.4 * Math.max(0.6, k)));
    sp *= this.mul();
    this.hl = h; this.curSpeed = sp;
    this.cursor = Math.min(last, this.cursor + sp * dt);
    // 오래된 프레임 정리
    let cut = 0; while (cut < this.buf.length - 2 && this.buf[cut + 1].tt < this.cursor - 1) cut++;
    if (cut > 0) this.buf.splice(0, cut);
    const caught = this.cursor >= last - 1e-6;
    if (caught && m.state !== 'play' && m.state !== 'pens') return m.state;
    return 'play';
  }

  // 재생 위치의 프레임 (보간용 a,b,k 포함)
  frameAt() {
    const b = this.buf;
    let i = 0; while (i < b.length - 1 && b[i + 1].tt <= this.cursor) i++;
    const a = b[i], n = b[i + 1];
    return { f: a.f, a, b: n, k: n ? Math.max(0, Math.min(1, (this.cursor - a.tt) / (n.tt - a.tt || 1))) : 0 };
  }
  // 부드러운 화면용 보간 좌표
  sample() {
    const { a, b, k } = this.frameAt();
    if (!b) return toPos(a.f);
    // 빨리감기 중엔 보간이 오히려 어색하므로 가까운 프레임
    return lerpPos(toPos(a.f), toPos(b.f), k);
  }
  // 재생 위치까지 도달한 이벤트 (한 번만 반환)
  takeEvents() {
    const out = [];
    const ev = this.m.events;
    while (this.evIdx < ev.length && ev[this.evIdx].t <= this.cursor + 0.01) out.push(ev[this.evIdx++]);
    return out;
  }
  // 재생 위치 기준 통계 (엔진은 앞서 있으므로 스포일러 방지)
  stats() {
    for (let i = this.buf.length - 1; i >= 0; i--) if (this.buf[i].tt <= this.cursor && this.buf[i].st) { this._lastSt = this.buf[i].st; break; }
    return this._lastSt || this.m.stats();
  }
  get ff() { return !this.hl && this.curSpeed > 8; }
  get label() { return this.hl ? this.hl.label : null; }
}
