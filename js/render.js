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
export function toPos(f) {
  if (f._pos) return f._pos;
  const ps = {};
  for (let i = 0; i < f.p.length; i += 4) ps[f.p[i] + ':' + f.p[i + 1]] = { side: f.p[i], id: f.p[i + 1], x: f.p[i + 2] / 10, y: f.p[i + 3] / 10 };
  f._pos = { f, ps, ball: { x: f.b[0] / 10, y: f.b[1] / 10, z: f.b[2] / 10 }, owner: f.o };
  return f._pos;
}
function lerpPos(a, b, k) {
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

  draw(pos, dirs) {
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
    if (!pos) return;
    const R = Math.max(5, s * 1.35);
    // 선수
    const list = Object.values(pos.ps).sort((a, b) => a.y - b.y);
    for (const p of list) {
      const [x, y] = this.tr(p.x, p.y, dirs);
      const t = this.teams[p.side] || {};
      const key = p.side + ':' + p.id;
      const info = this.names[key] || {};
      const isGk = info.gk;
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
      if (this.showNames && info.name && (this.showNames === true || pos.owner === key || this.showNames === p.side)) {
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
