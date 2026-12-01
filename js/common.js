// ===== 공용 유틸 =====
import { ATTR_GROUPS, TRAITS, POS_LABEL, FORMATIONS, DEFAULT_TACTIC } from './data.js';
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
  return { formation, lineup, bench, captain: lineup[0], pk: null, fk: null, corner: null, tactic: { ...DEFAULT_TACTIC } };
}

// 저장된 셋업이 현재 명단과 맞는지 보정
export function sanitizeSetup(setup, roster) {
  const ids = new Set(roster.map(p => p.id));
  const s = { ...defaultSetup(roster), ...(setup || {}) };
  if (!FORMATIONS[s.formation]) s.formation = '4-4-2';
  const n = FORMATIONS[s.formation].length;
  let lineup = (s.lineup || []).slice(0, n).map(id => ids.has(id) ? id : null);
  while (lineup.length < n) lineup.push(null);
  const seen = new Set();
  lineup = lineup.map(id => (id && !seen.has(id) ? (seen.add(id), id) : null));
  // 빈자리는 자동 채움
  if (lineup.some(x => !x)) {
    const auto = autoLineup(roster.filter(p => !seen.has(p.id)), s.formation).lineup;
    let k = 0;
    const rest = roster.filter(p => !seen.has(p.id)).map(p => p.id);
    lineup = lineup.map(id => id || rest[k++] || null);
  }
  s.lineup = lineup;
  s.bench = roster.map(p => p.id).filter(id => !lineup.includes(id)).slice(0, 7);
  s.tactic = { ...DEFAULT_TACTIC, ...(s.tactic || {}) };
  for (const k of ['captain', 'pk', 'fk', 'corner']) if (s[k] && !ids.has(s[k])) s[k] = null;
  return s;
}

export function tacticSummary(setup) {
  if (!setup) return '-';
  const t = setup.tactic || {};
  const m = { defensive: '수비적', balanced: '균형', attacking: '공격적' }[t.mentality] || '';
  const p = { short: '짧은패스', mixed: '혼합패스', long: '롱볼' }[t.passing] || '';
  const pr = { low: '내려서기', mid: '보통압박', high: '전방압박' }[t.press] || '';
  const ln = { low: '낮은라인', mid: '보통라인', high: '높은라인' }[t.line] || '';
  return `${setup.formation} · ${m} · ${p} · ${pr} · ${ln}${t.counter === 'on' ? ' · 역습' : ''}${t.trap === 'on' ? ' · 오프사이드트랩' : ''}`;
}

export { POS_LABEL };
