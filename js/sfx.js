// ===== 효과음 (WebAudio로 직접 합성: 파일 다운로드 없음) =====
let ctx = null, on = false, master = null;

function ac() {
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ctx = new C(); master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}
export function setSound(v) { on = v; if (v) ac(); }
export function soundOn() { return on; }

function noise(dur) {
  const c = ctx, b = c.createBuffer(1, c.sampleRate * dur, c.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s = c.createBufferSource(); s.buffer = b; return s;
}
function env(g, t, a, peak, dur) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); }

// 휘슬: 떨리는 고음
function whistle(times = 1, long = false) {
  const c = ctx; let t = c.currentTime;
  for (let i = 0; i < times; i++) {
    const o = c.createOscillator(), g = c.createGain(), lfo = c.createOscillator(), lg = c.createGain();
    o.type = 'sine'; o.frequency.value = 2800; lfo.frequency.value = 28; lg.gain.value = 140;
    lfo.connect(lg); lg.connect(o.frequency); o.connect(g); g.connect(master);
    const d = long ? 0.9 : 0.28; env(g, t, 0.02, 0.35, d);
    o.start(t); lfo.start(t); o.stop(t + d + 0.05); lfo.stop(t + d + 0.05);
    t += d + 0.12;
  }
}
// 관중 함성: 필터링한 노이즈가 커졌다 작아짐
function crowd(dur = 2.6, peak = 0.6, freq = 900) {
  const c = ctx, t = c.currentTime, n = noise(dur), f = c.createBiquadFilter(), g = c.createGain();
  f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.6;
  n.connect(f); f.connect(g); g.connect(master);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + 0.25); g.gain.exponentialRampToValueAtTime(peak * 0.6, t + dur * 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  n.start(t); n.stop(t + dur);
}
// "우~" 탄식: 내려가는 사람 목소리 느낌
function ooh() {
  const c = ctx, t = c.currentTime;
  crowd(1.4, 0.3, 500);
  for (const fr of [220, 277, 330]) {
    const o = c.createOscillator(), g = c.createGain(); o.type = 'sawtooth';
    o.frequency.setValueAtTime(fr * 1.3, t); o.frequency.exponentialRampToValueAtTime(fr, t + 1.1);
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 800;
    o.connect(lp); lp.connect(g); g.connect(master); env(g, t, 0.15, 0.04, 1.2); o.start(t); o.stop(t + 1.3);
  }
}
// 골 경적 (응원 나팔)
function horn() {
  const c = ctx; let t = c.currentTime + 0.15;
  for (const [fr, d] of [[392, 0.18], [392, 0.18], [523, 0.5]]) {
    const o = c.createOscillator(), g = c.createGain(); o.type = 'square'; o.frequency.value = fr;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800;
    o.connect(lp); lp.connect(g); g.connect(master); env(g, t, 0.02, 0.12, d); o.start(t); o.stop(t + d + 0.02); t += d + 0.04;
  }
}
// 카드/알림: 짧은 '띵'
function ding(fr = 880) {
  const c = ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain();
  o.type = 'triangle'; o.frequency.value = fr; o.connect(g); g.connect(master); env(g, t, 0.01, 0.25, 0.5); o.start(t); o.stop(t + 0.55);
}
// 히든카드: 반짝이는 상승음
function sparkle() {
  const c = ctx; let t = c.currentTime;
  for (const fr of [523, 659, 784, 1047]) { const o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.value = fr; o.connect(g); g.connect(master); env(g, t, 0.01, 0.18, 0.25); o.start(t); o.stop(t + 0.3); t += 0.07; }
}

// 경기 이벤트 → 효과음
export function playEvent(e) {
  if (!on || !ac()) return;
  try {
    switch (e.type) {
      case 'kickoff': case 'period': whistle(1); break;
      case 'halftime': whistle(2); break;
      case 'fulltime': whistle(3, true); crowd(3, 0.4); break;
      case 'goal': crowd(3.2, 0.8); horn(); break;
      case 'post': case 'chance': ooh(); break;
      case 'save': if (e.big) ooh(); break;
      case 'foul': whistle(1); break;
      case 'offside': whistle(1); break;
      case 'yellow': ding(988); break;
      case 'red': whistle(1); ding(330); crowd(1.5, 0.35, 400); break;
      case 'var': ding(660); break;
      case 'hidden': sparkle(); break;
      case 'penkick': if (e.pk) crowd(1.6, 0.6); else ooh(); break;
    }
  } catch (err) { }
}
