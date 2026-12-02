// ===== Football Manager BK : 2D 경기장 렌더러 =====
const L = 105, W = 68;

// 프레임 버퍼: 수신한 프레임 사이를 보간해서 부드럽게 그림
export class FrameBuffer {
  constructor(delay = 260) { this.buf = []; this.delay = delay; }
  push(f) { f._rt = performance.now(); this.buf.push(f); if (this.buf.length > 30) this.buf.shift(); }
  latest() { return this.buf[this.buf.length - 1]; }
  sample() {
    const n = this.buf.length;
    if (!n) return null;
    const t = performance.now() - this.delay;
    let i = n - 1;
    while (i > 0 && this.buf[i - 1]._rt > t) i--;
    const b = this.buf[i], a = this.buf[i - 1];
    if (!a || b._rt <= t) return toPos(b);
    const k = Math.max(0, Math.min(1, (t - a._rt) / (b._rt - a._rt)));
    return lerpPos(toPos(a), toPos(b), k);
  }
}

// 압축 프레임 → 좌표 맵
// 프레임 객체를 직접 수정하지 않고 WeakMap에 캐시 (프레임은 네트워크로 JSON 전송되므로 순환 참조 금지)
const POS_CACHE = new WeakMap();
export function toPos(f) {
  const hit = POS_CACHE.get(f); if (hit) return hit;
  const ps = {};
  for (let i = 0; i < f.p.length; i += 4) ps[f.p[i] + ':' + f.p[i + 1]] = { side: f.p[i], id: f.p[i + 1], x: f.p[i + 2] / 10, y: f.p[i + 3] / 10 };
  const pos = { f, ps, ball: { x: f.b[0] / 10, y: f.b[1] / 10, z: f.b[2] / 10 }, owner: f.o };
  POS_CACHE.set(f, pos);
  return pos;
}
export function lerpPos(a, b, k) {
  const ps = {};
  for (const key in b.ps) {
    const pa = a.ps[key], pb = b.ps[key];
    ps[key] = pa ? { ...pb, x: pa.x + (pb.x - pa.x) * k, y: pa.y + (pb.y - pa.y) * k } : pb;
  }
  const ball = { x: a.ball.x + (b.ball.x - a.ball.x) * k, y: a.ball.y + (b.ball.y - a.ball.y) * k, z: a.ball.z + (b.ball.z - a.ball.z) * k };
  return { f: b.f, ps, ball, owner: b.owner };
}

// orientation: 'landscape' (x→오른쪽)  또는 'portrait' (focusSide 팀이 위로 공격)
export class PitchRenderer {
  constructor(canvas, opts = {}) {
    this.cv = canvas; this.ctx = canvas.getContext('2d');
    this.orient = opts.orient || 'landscape';
    this.focusSide = opts.focusSide ?? 0;
    this.teams = opts.teams || [{ color: '#e53935', color2: '#fff' }, { color: '#1e88e5', color2: '#fff' }];
    this.names = opts.names || {};   // 'side:id' -> {name, number}
    this.showNames = opts.showNames ?? true;
    this.highlight = new Set();
    this.selfId = opts.selfId || null;      // 학생 본인(선수)의 id → 빛나는 표시
    this.trail = []; this.floaters = []; this.weather = 'clear';
    this.focus = null;   // { keys:Set('side:id'), until }
    this.margin = 3;
    this.resize();
  }
  setTeams(teams, names) { this.teams = teams; this.names = names || this.names; }
  resize() {
    const r = this.cv.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.cv.width = Math.max(10, r.width * dpr); this.cv.height = Math.max(10, r.height * dpr);
    this.dpr = dpr;
    const fw = this.orient === 'landscape' ? L + this.margin * 2 : W + this.margin * 2;
    const fh = this.orient === 'landscape' ? W + this.margin * 2 : L + this.margin * 2;
    this.s = Math.min(this.cv.width / fw, this.cv.height / fh);
    // 세로 화면: 가로폭에 맞춰 확대하고 공을 따라가는 카메라 (최대 1.6배)
    this.follow = false;
    if (this.orient === 'portrait') {
      const sw = this.cv.width / fw;
      if (fh * sw > this.cv.height * 1.05) { this.s = Math.min(sw, this.s * 1.6); this.follow = fh * this.s > this.cv.height; }
    }
    this.fh = fh;
    this.ox = (this.cv.width - fw * this.s) / 2 + this.margin * this.s;
    this.oy = (this.cv.height - fh * this.s) / 2 + this.margin * this.s;
    this.camY = null;
  }
  // 월드 좌표 → 화면
  tr(x, y, dirs) {
    if (this.orient === 'landscape') return [this.ox + x * this.s, this.oy + y * this.s];
    const d = dirs ? dirs[this.focusSide] : 1;
    const u = d === 1 ? x : L - x, v = d === 1 ? y : W - y;
    return [this.ox + v * this.s, this.oy + (L - u) * this.s];
  }

  drawPitch(dirs) {
    const c = this.ctx, s = this.s;
    c.fillStyle = '#2e7d32'; c.fillRect(0, 0, this.cv.width, this.cv.height);
    // 잔디 줄무늬
    for (let i = 0; i < 12; i++) {
      if (i % 2) continue;
      const a = this.tr(i * L / 12, 0, dirs), b = this.tr((i + 1) * L / 12, W, dirs);
      c.fillStyle = '#388e3c';
      c.fillRect(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]));
    }
    c.strokeStyle = 'rgba(255,255,255,0.85)'; c.lineWidth = Math.max(1, s * 0.18);
    const line = (pts) => { c.beginPath(); pts.forEach(([x, y], i) => { const p = this.tr(x, y, dirs); i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]); }); c.stroke(); };
    line([[0, 0], [L, 0], [L, W], [0, W], [0, 0]]);
    line([[L / 2, 0], [L / 2, W]]);
    for (const gx of [0, L]) {
      const dx = gx ? -1 : 1;
      line([[gx, W / 2 - 20.16], [gx + dx * 16.5, W / 2 - 20.16], [gx + dx * 16.5, W / 2 + 20.16], [gx, W / 2 + 20.16]]);
      line([[gx, W / 2 - 9.16], [gx + dx * 5.5, W / 2 - 9.16], [gx + dx * 5.5, W / 2 + 9.16], [gx, W / 2 + 9.16]]);
      // 골대
      c.save(); c.strokeStyle = '#fff'; c.lineWidth = Math.max(2, s * 0.5);
      line([[gx, W / 2 - 3.66], [gx - dx * 1.5, W / 2 - 3.66], [gx - dx * 1.5, W / 2 + 3.66], [gx, W / 2 + 3.66]]);
      c.restore();
      const ps = this.tr(gx + dx * 11, W / 2, dirs); c.fillStyle = '#fff'; c.beginPath(); c.arc(ps[0], ps[1], s * 0.3, 0, 7); c.fill();
    }
    const cc = this.tr(L / 2, W / 2, dirs);
    c.beginPath(); c.arc(cc[0], cc[1], 9.15 * s, 0, 7); c.stroke();
  }

  float(text, side) { this.floaters.push({ text, side, t0: performance.now(), x: 0.15 + Math.random() * 0.7 }); if (this.floaters.length > 30) this.floaters.shift(); }
  draw(pos, dirs, extra = {}) {
    const c = this.ctx, s = this.s;
    c.setTransform(1, 0, 0, 1, 0, 0);
    if (this.follow && pos) {
      // 공의 화면 y (오프셋 제외)
      const d = dirs ? dirs[this.focusSide] : 1;
      const u = d === 1 ? pos.ball.x : L - pos.ball.x;
      const by = (L - u) * s + this.margin * s;
      const want = Math.max(this.cv.height - this.fh * s, Math.min(0, this.cv.height / 2 - by));
      this.camY = this.camY == null ? want : this.camY + (want - this.camY) * 0.08;
      this.oy = this.camY + this.margin * s;
    }
    this.drawPitch(dirs);
    if (!pos) { this._drawFloaters(); return; }
    const R = Math.max(5, s * 1.35);
    // 리플레이: 선수 이동 궤적
    if (extra.trails) {
      for (const [key, pts] of Object.entries(extra.trails)) {
        if (pts.length < 2) continue;
        const t = this.teams[+key.split(':')[0]] || {};
        c.beginPath(); pts.forEach(([x, y], i) => { const q = this.tr(x, y, dirs); i ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]); });
        c.strokeStyle = (t.color || '#fff') + 'aa'; c.lineWidth = Math.max(1.5, s * 0.3); c.stroke();
      }
    }
    // 공 궤적
    { const lt = this.trail[this.trail.length - 1];
      if (lt && Math.hypot(lt[0] - pos.ball.x, lt[1] - pos.ball.y) > 6) this.trail = [];   // 빨리감기·장면 전환 시 궤적 초기화
      this.trail.push([pos.ball.x, pos.ball.y]); if (this.trail.length > 16) this.trail.shift(); }
    for (let i = 1; i < this.trail.length; i++) {
      const a = this.tr(this.trail[i - 1][0], this.trail[i - 1][1], dirs), b = this.tr(this.trail[i][0], this.trail[i][1], dirs);
      c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]);
      c.strokeStyle = `rgba(255,255,255,${i / this.trail.length * 0.5})`; c.lineWidth = Math.max(1, s * 0.25); c.stroke();
    }
    // 패스 경로 (점선)
    const fl = pos.f && pos.f.fl;
    if (fl) {
      const a = this.tr(fl[0] / 10, fl[1] / 10, dirs), b = this.tr(fl[2] / 10, fl[3] / 10, dirs);
      c.save(); c.setLineDash([s * 1.2, s * 0.9]); c.strokeStyle = 'rgba(255,235,59,0.75)'; c.lineWidth = Math.max(1.5, s * 0.28);
      c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke(); c.restore();
      c.beginPath(); c.arc(b[0], b[1], s * 0.8, 0, 7); c.strokeStyle = 'rgba(255,235,59,0.6)'; c.stroke();
    }
    // 선수
    const list = Object.values(pos.ps).sort((a, b) => a.y - b.y);
    for (const p of list) {
      const [x, y] = this.tr(p.x, p.y, dirs);
      const t = this.teams[p.side] || {};
      const key = p.side + ':' + p.id;
      const info = this.names[key] || {};
      const isGk = info.gk;
      const focused = this.focus && this.focus.until > performance.now() && this.focus.keys.has(key);
      if (focused) {
        const ph = 1.9 + 0.35 * Math.sin(performance.now() / 140);
        c.beginPath(); c.arc(x, y, R * ph, 0, 7); c.strokeStyle = 'rgba(0,229,255,0.9)'; c.lineWidth = Math.max(2, R * 0.28); c.stroke();
        c.beginPath(); c.arc(x, y, R * (ph + 0.6), 0, 7); c.strokeStyle = 'rgba(0,229,255,0.35)'; c.lineWidth = Math.max(1, R * 0.16); c.stroke();
      }
      if (this.selfId && p.id === this.selfId) {
        const pulse = 1.6 + 0.25 * Math.sin(performance.now() / 180);
        c.beginPath(); c.arc(x, y, R * pulse, 0, 7); c.fillStyle = 'rgba(255,215,64,0.35)'; c.fill();
        c.font = `${Math.round(R * 1.1)}px system-ui`; c.textAlign = 'center'; c.fillText('⭐', x, y - R * 1.7);
      }
      c.beginPath(); c.arc(x, y + R * 0.25, R, 0, 7); c.fillStyle = 'rgba(0,0,0,0.25)'; c.fill();
      c.beginPath(); c.arc(x, y, R, 0, 7);
      const fill = isGk ? (t.gk || '#222') : t.color || '#e53935';
      c.fillStyle = fill; c.fill();
      c.lineWidth = Math.max(1.5, R * 0.18);
      c.strokeStyle = pos.owner === key ? '#ffeb3b' : (this.highlight.has(key) ? '#00e5ff' : (contrast(fill) === '#111' ? '#333' : (t.color2 || '#fff')));
      if (pos.owner === key) c.lineWidth *= 1.8;
      c.stroke();
      if (info.number != null) {
        c.fillStyle = contrast(fill);
        c.font = `bold ${Math.round(R * 1.05)}px system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(info.number, x, y + R * 0.05);
      }
      if (info.name && (focused || (this.showNames && (this.showNames === true || pos.owner === key || this.showNames === p.side)))) {
        c.font = `600 ${Math.round(R * 0.85)}px system-ui, sans-serif`;
        c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,0.6)'; c.strokeText(info.name, x, y + R * 1.9);
        c.fillStyle = '#fff'; c.fillText(info.name, x, y + R * 1.9);
      }
    }
    // 공
    const b = pos.ball;
    const [bx, by] = this.tr(b.x, b.y, dirs);
    const br = Math.max(3, s * 0.55) * (1 + b.z * 0.06);
    c.beginPath(); c.arc(bx + b.z * s * 0.25, by + b.z * s * 0.35, br * 0.9, 0, 7); c.fillStyle = 'rgba(0,0,0,0.35)'; c.fill();
    const lift = this.orient === 'landscape' ? b.z * s * 0.5 : b.z * s * 0.5;
    c.beginPath(); c.arc(bx, by - lift, br, 0, 7); c.fillStyle = '#fff'; c.fill();
    c.lineWidth = 1; c.strokeStyle = '#111'; c.stroke();
    if (extra.label) {
      const fs = Math.round(Math.max(14, this.cv.width * 0.035));
      c.font = `900 ${fs}px system-ui`; c.textAlign = 'left'; c.textBaseline = 'top';
      c.fillStyle = 'rgba(0,0,0,0.55)'; c.fillRect(8, 8, c.measureText(extra.label).width + 20, fs + 14);
      c.fillStyle = '#ff5252'; c.fillText(extra.label, 18, 15);
    }
    this._weatherFx();
    this._drawFloaters();
  }
  _weatherFx() {
    const w = this.weather; if (!w || w === 'clear') return;
    const c = this.ctx, W = this.cv.width, H = this.cv.height, t = performance.now() / 1000;
    const h = i => ((Math.sin(i * 127.1) * 43758.5453) % 1 + 1) % 1;
    c.save();
    if (w === 'rain') {
      c.strokeStyle = 'rgba(180,210,255,0.35)'; c.lineWidth = Math.max(1, W / 700);
      for (let i = 0; i < 90; i++) { const x = (h(i) * W + t * 60) % W, y = (h(i + 99) * H + t * (500 + h(i + 7) * 300)) % H; c.beginPath(); c.moveTo(x, y); c.lineTo(x - 4, y + 14); c.stroke(); }
      c.fillStyle = 'rgba(40,60,90,0.12)'; c.fillRect(0, 0, W, H);
    } else if (w === 'snow') {
      c.fillStyle = 'rgba(255,255,255,0.8)';
      for (let i = 0; i < 70; i++) { const x = (h(i) * W + Math.sin(t + i) * 20) % W, y = (h(i + 50) * H + t * (30 + h(i + 3) * 40)) % H; c.beginPath(); c.arc(x, y, 1.5 + h(i + 9) * 2.5, 0, 7); c.fill(); }
      c.fillStyle = 'rgba(255,255,255,0.08)'; c.fillRect(0, 0, W, H);
    } else if (w === 'wind') {
      c.strokeStyle = 'rgba(255,255,255,0.18)'; c.lineWidth = Math.max(1, W / 600);
      for (let i = 0; i < 18; i++) { const y = h(i) * H, x = (h(i + 30) * W + t * (250 + h(i + 5) * 200)) % (W + 200) - 100; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + 40, y - 8, x + 90, y); c.stroke(); }
    } else if (w === 'heat') {
      c.fillStyle = `rgba(255,120,0,${0.08 + 0.03 * Math.sin(t * 2)})`; c.fillRect(0, 0, W, H);
    }
    c.restore();
  }
  _drawFloaters() {
    const c = this.ctx, now = performance.now();
    this.floaters = this.floaters.filter(f => now - f.t0 < 2600);
    for (const f of this.floaters) {
      const k = (now - f.t0) / 2600;
      const size = Math.round(Math.max(22, this.cv.width * 0.05) * (1 + 0.3 * Math.sin(k * 3.14)));
      c.globalAlpha = 1 - k; c.font = `${size}px system-ui`; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(f.text, this.cv.width * f.x, this.cv.height * (0.85 - 0.6 * k));
      c.globalAlpha = 1;
    }
  }
}

export function contrast(hex) {
  let s = String(hex || '#000').replace('#', '');
  if (s.length === 3) s = s.split('').map(c => c + c).join('');
  const [r, g, b] = [0, 2, 4].map(i => parseInt(s.slice(i, i + 2), 16) / 255);
  return 0.299 * r + 0.587 * g + 0.114 * b > 0.62 ? '#111' : '#fff';
}
export function fmtClock(sec) {
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
export function periodLabel(pd, st) {
  if (st === 'halftime') return '하프타임';
  if (st === 'et_break') return '연장 대기';
  if (st === 'pens') return '승부차기';
  if (st === 'finished') return '경기 종료';
  return ['', '전반', '후반', '연장 전반', '연장 후반'][pd] || '';
}

// 골 리플레이 재생기 : 엔진이 0.25초 간격으로 저장한 프레임을 슬로모션으로 재생
export class Replay {
  constructor(frames, msPerFrame = 190) { this.frames = frames.map(toPos); this.ms = msPerFrame; this.t0 = performance.now(); }
  get done() { return performance.now() - this.t0 > this.frames.length * this.ms + 600; }
  sample() {
    const t = (performance.now() - this.t0) / this.ms;
    const i = Math.min(this.frames.length - 1, Math.floor(t)), k = Math.min(1, t - i);
    const a = this.frames[i], b = this.frames[Math.min(this.frames.length - 1, i + 1)];
    const ps = {};
    for (const key in b.ps) { const pa = a.ps[key] || b.ps[key], pb = b.ps[key]; ps[key] = { ...pb, x: pa.x + (pb.x - pa.x) * k, y: pa.y + (pb.y - pa.y) * k }; }
    const ball = { x: a.ball.x + (b.ball.x - a.ball.x) * k, y: a.ball.y + (b.ball.y - a.ball.y) * k, z: a.ball.z + (b.ball.z - a.ball.z) * k };
    // 궤적: 처음부터 현재까지
    const trails = {};
    for (let j = 0; j <= i; j++) for (const key in this.frames[j].ps) (trails[key] = trails[key] || []).push([this.frames[j].ps[key].x, this.frames[j].ps[key].y]);
    for (const key in ps) (trails[key] = trails[key] || []).push([ps[key].x, ps[key].y]);
    return { pos: { f: b.f, ps, ball, owner: b.owner }, dirs: b.f.d, trails };
  }
}

export function setFocus(renderer, pairs, ms = 6000) {
  if (!renderer || !pairs || !pairs.length) return;
  renderer.focus = { keys: new Set(pairs.map(([s, id]) => s + ':' + id)), until: performance.now() + ms };
}
