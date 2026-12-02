// ===== 공용 유틸 =====
import { ATTR_GROUPS, TRAITS, POS_LABEL, FORMATIONS, DEFAULT_TACTIC, STYLES, TACTIC_OPTIONS, COUNTER_TIPS, styleEdge, styleWeak, slotsOf, validSlots, optLabel, shapeLabel } from './data.js';
import { autoLineup } from './engine.js';
import { contrast } from './render.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function load(key, def) { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
export function save(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { } }

export function toast(msg, ms = 2200) {
  let t = $('#toast');
  if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); }
  t.textContent = msg; t.classList.add('show');
  clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), ms);
}

export function gradeBadge(g) { return `<span class="gr gr-${g || 'C'}">${g || 'C'}</span>`; }

export function playerCardHTML(p, opts = {}) {
  const pos = (p.positions || []).map((x, i) => `<span class="pos ${i ? 'sub' : ''}">${x}</span>`).join('');
  const traits = (p.traits || []).map(t => `<span class="trait" title="${esc(TRAITS[t] || '')}">${esc(t)}</span>`).join('');
  const groups = ATTR_GROUPS.filter(g => opts.gk || g.key !== 'gk' || (p.positions || [])[0] === 'GK').map(g => `
    <div class="ag"><div class="agt">${g.label}</div>
      ${g.attrs.map(([k, l]) => `<div class="ar"><span>${l}</span>${gradeBadge((p.attrs || {})[k])}</div>`).join('')}
    </div>`).join('');
  return `
  <div class="pcard">
    <div class="pc-head"><span class="pnum">${esc(p.number ?? '')}</span><b>${esc(p.name)}</b>${pos}</div>
    <div class="pc-prof">
      <span>신장 <b>${esc(p.height)}</b></span><span>체격 <b>${esc(p.build)}</b></span>
      <span>주발 <b>${esc(p.foot)}</b></span><span>약발 <b>${esc(p.weakFoot)}</b></span>
    </div>
    <div class="pc-traits">${traits || '<span class="muted">특성 없음</span>'}</div>
    <div class="pc-attrs">${groups}</div>
  </div>`;
}

export function defaultSetup(roster, formation = '4-4-2') {
  const { lineup, bench } = autoLineup(roster, formation);
  return { formation, slots: null, lineup, bench, captain: lineup[0], pk: null, fk: null, corner: null, tactic: { ...DEFAULT_TACTIC } };
}

// 저장된 셋업이 현재 명단과 맞는지 보정
export function sanitizeSetup(setup, roster) {
  const ids = new Set(roster.map(p => p.id));
  const s = { ...defaultSetup(roster), ...(setup || {}) };
  if (!FORMATIONS[s.formation] && !(s.formation === '커스텀' && validSlots(s.slots))) s.formation = '4-4-2';
  const n = 11;
  let lineup = (s.lineup || []).slice(0, n).map(id => ids.has(id) ? id : null);
  while (lineup.length < n) lineup.push(null);
  const seen = new Set();
  lineup = lineup.map(id => (id && !seen.has(id) ? (seen.add(id), id) : null));
  // 빈자리는 자동 채움
  if (lineup.some(x => !x)) {
    let k = 0;
    const rest = roster.filter(p => !seen.has(p.id)).map(p => p.id);
    lineup = lineup.map(id => id || rest[k++] || null);
  }
  s.lineup = lineup;
  s.bench = roster.map(p => p.id).filter(id => !lineup.includes(id)).slice(0, 7);
  s.tactic = { ...DEFAULT_TACTIC, ...(s.tactic || {}) };
  for (const k in s.tactic) if (k !== 'style' && TACTIC_OPTIONS[k] && !TACTIC_OPTIONS[k].opts.some(o => o[0] === s.tactic[k])) s.tactic[k] = DEFAULT_TACTIC[k];
  for (const k in s.tactic) if (!(k in DEFAULT_TACTIC)) delete s.tactic[k];
  if (!STYLES[s.tactic.style]) s.tactic.style = 'balance';
  for (const k of ['captain', 'pk', 'fk', 'corner']) if (s[k] && !ids.has(s[k])) s[k] = null;
  return s;
}

export function formationLabel(setup) {
  if (!setup) return '-';
  if (setup.formation === '커스텀' && validSlots(setup.slots)) return `커스텀 ${shapeLabel(setup.slots)}`;
  return setup.formation;
}
export function styleName(k) { return (STYLES[k] || STYLES.balance).name.replace(' ✨', ''); }
export function tacticSummary(setup) {
  if (!setup) return '-';
  const t = { ...DEFAULT_TACTIC, ...(setup.tactic || {}) };
  return `${formationLabel(setup)} · ${styleName(t.style)} · ${optLabel('press', t.press)} · 라인 ${optLabel('line', t.line)} · ${optLabel('passing', t.passing)} · ${optLabel('final', t.final)}${t.trap === 'on' ? ' · 오프사이드 트랩' : ''}`;
}

// 내 전술 vs 상대 전술 상성 분석
export function matchupNotes(my, opp) {
  my = { ...DEFAULT_TACTIC, ...my }; opp = { ...DEFAULT_TACTIC, ...opp };
  const good = [], bad = [];
  const has = (t, cond) => Object.entries(cond).every(([k, v]) => Array.isArray(v) ? v.includes(t[k]) : t[k] === v);
  const any = (t, cond) => Object.entries(cond).some(([k, v]) => (Array.isArray(v) ? v : [v]).includes(t[k]));
  for (const c of COUNTER_TIPS) {
    if (c.beat) { if (has(opp, c.if) && any(my, c.beat)) good.push(c.text); if (has(my, c.if) && any(opp, c.beat)) bad.push(c.text); }
    if (c.weak) { if (has(my, c.if) && any(opp, c.weak)) good.push(c.text); if (has(opp, c.if) && any(my, c.weak)) bad.push(c.text); }
  }
  const edge = styleEdge(my.style, opp.style);
  const advice = [];
  const weak = styleWeak(opp.style).map(styleName);
  if (weak.length) advice.push(`상대 '${styleName(opp.style)}'은(는) ${weak.join(', ')}에 약해요.`);
  if (opp.line === 'high' || opp.line === 'vhigh') advice.push('상대 수비 라인이 높아요 → 공간 패스·얼리 크로스로 뒷공간을 노려보세요.');
  if (opp.line === 'low' || opp.line === 'vlow') advice.push('상대가 깊게 내려섰어요 → 측면 크로스·중거리슛·세트피스를 노려보세요.');
  if (opp.press === 'strong') advice.push('상대가 강하게 압박해요 → 긴 패스로 압박을 건너뛰거나 역습을 노려보세요.');
  if (opp.dwidth === 'narrow') advice.push('상대가 좁게 서요 → 측면 벌리기가 효과적이에요.');
  if (opp.marking === 'man') advice.push('상대가 대인 방어 중 → 빠른 템포·공간 패스로 끌어내 보세요.');
  return { edge, good, bad, advice };
}
export function edgeText(e) { return e > 0 ? '👍 전술 상성 유리' : e < 0 ? '⚠️ 전술 상성 불리' : '⚖️ 전술 상성 대등'; }

export { POS_LABEL, slotsOf };

// ===== 중계 오버레이 카드 =====
export function overlayHTML(ov, teams) {
  const T = i => teams[i] || { name: '?', color: '#888' };
  const sw = i => `<span class="swatch" style="background:${esc(T(i).color)}"></span>`;
  const head = (icon, title) => `<div class="ov-h">${icon} ${title}<span class="ov-min">${ov.min}'</span></div>`;
  const bar3 = (vals, color) => `<div class="ov-bar3">${vals.map((v, i) => `<div style="flex:${Math.max(v, 4)};background:${color};opacity:${[0.6, 0.9, 0.6][i]};color:${contrast(color)};text-shadow:none"><b>${v}%</b></div>`).join('')}</div>`;
  switch (ov.type) {
    case 'key': return head('🔑', '오늘의 키플레이어') + ov.items.map(i => `<div class="ov-row">${sw(i.side)}<b>${esc(i.name)}</b><span class="ov-note">${esc(i.note || '')}</span><span class="ov-rt">${i.rt.toFixed(1)}</span></div>`).join('');
    case 'ratings': return head('📊', '실시간 평점 TOP 3') + `<div class="ov-cols">${ov.items.map((list, s) => `<div><div class="ov-team">${sw(s)}${esc(T(s).name)}</div>${list.map((p, k) => `<div class="ov-row sm"><span class="ov-rank">${k + 1}</span>${esc(p.name)}<span class="ov-rt">${p.rt.toFixed(1)}</span></div>`).join('')}</div>`).join('')}</div>`;
    case 'zones': return head('🧭', '공격 방향 (좌 · 중앙 · 우)') + ov.z.map((z, s) => `<div class="ov-zone"><div class="ov-team">${sw(s)}${esc(T(s).name)}</div>${bar3(z, T(s).color)}</div>`).join('');
    case 'xg': return head('🎯', '기대 득점 (xG)') + `<div class="ov-vs"><div>${sw(0)}<b class="big">${ov.xg[0].toFixed(2)}</b><small>슈팅 ${ov.shots[0]} (유효 ${ov.sot[0]})</small></div><div class="ov-mid">xG</div><div><b class="big">${ov.xg[1].toFixed(2)}</b>${sw(1)}<small>슈팅 ${ov.shots[1]} (유효 ${ov.sot[1]})</small></div></div><div class="ov-note c">점유율 ${ov.poss[0]}% : ${ov.poss[1]}%</div>`;
    case 'winprob': return head('📈', '실시간 승리 확률') + `<div class="ov-wp"><div style="flex:${ov.wp[0] + 2};background:${esc(T(0).color)};color:${contrast(T(0).color)};text-shadow:none">${ov.wp[0]}%</div><div style="flex:${ov.wp[1] + 2}" class="draw">무 ${ov.wp[1]}%</div><div style="flex:${ov.wp[2] + 2};background:${esc(T(1).color)};color:${contrast(T(1).color)};text-shadow:none">${ov.wp[2]}%</div></div><div class="ov-cols sm"><span>${esc(T(0).name)}</span><span>${esc(T(1).name)}</span></div>`;
    case 'run': return head('🏃', '가장 많이 뛴 선수') + ov.items.map(i => `<div class="ov-row">${sw(i.side)}<b>${esc(i.name)}</b><span class="ov-rt">${i.km.toFixed(1)}km</span></div>`).join('');
    case 'tired': return head('🔋', '체력 경고') + ov.items.map(i => `<div class="ov-row">${sw(i.side)}<b>${esc(i.name)}</b><span class="ov-batt"><i style="width:${i.st}%"></i></span><span class="ov-rt warn">${i.st}%</span></div>`).join('') + '<div class="ov-note c">교체 타이밍을 고민해 볼 때!</div>';
  }
  return '';
}
