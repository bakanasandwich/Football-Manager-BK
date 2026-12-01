// ===== 공용 유틸 =====
import { ATTR_GROUPS, TRAITS, POS_LABEL, FORMATIONS, DEFAULT_TACTIC, STYLES, TACTIC_OPTIONS, COUNTER_TIPS, styleEdge, styleWeak, slotsOf, validSlots, optLabel, shapeLabel } from './data.js';
import { autoLineup } from './engine.js';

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
