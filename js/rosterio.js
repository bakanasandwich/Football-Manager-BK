// ===== 선수 명단 표(엑셀/구글시트) 가져오기·내보내기 =====
import { ATTR_GROUPS, ATTR_KEYS, POSITIONS, TRAITS, HEIGHTS, BUILDS, FEET, WEAK_FOOT } from './data.js';

const BASE_COLS = ['번호', '이름', '포지션', '신장', '체격', '주발', '약발', '특성'];
export const ATTR_COLS = ATTR_GROUPS.flatMap(g => g.attrs.map(([k, l]) => [k, `${g.label}-${l}`]));
export const HEADER = [...BASE_COLS, ...ATTR_COLS.map(c => c[1])];

function csvCell(v) { v = String(v ?? ''); return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }

export function rosterToCSV(roster) {
  const rows = [HEADER];
  for (const p of roster) rows.push([p.number, p.name, (p.positions || []).join('/'), p.height, p.build, p.foot, p.weakFoot, (p.traits || []).join('/'), ...ATTR_COLS.map(([k]) => (p.attrs || {})[k] || 'C')]);
  return '﻿' + rows.map(r => r.map(csvCell).join(',')).join('\r\n');
}

// CSV 또는 TSV(엑셀에서 복사·붙여넣기) 파싱
export function parseTable(text) {
  text = String(text || '').replace(/^﻿/, '');
  const first = text.split(/\r?\n/)[0] || '';
  const delim = (first.match(/\t/g) || []).length >= (first.match(/,/g) || []).length ? '\t' : ',';
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"') q = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(c => String(c).trim()));
}

const norm = s => String(s || '').replace(/\s+/g, '').replace(/[()]/g, '');
const pick = (v, list, def) => { v = String(v || '').trim(); return list.includes(v) ? v : def; };
const split = v => String(v || '').split(/[\/,·\s]+/).map(x => x.trim()).filter(Boolean);

// 표 → 명단. 문제가 있으면 warnings에 담아 돌려줌
export function tableToRoster(rows) {
  const hi = rows.findIndex(r => r.some(c => norm(c) === '이름'));
  if (hi < 0) throw new Error("머리글('이름' 칸)을 찾지 못했어요. 머리글 줄까지 함께 복사해 주세요.");
  const head = rows[hi].map(norm);
  rows = [rows[hi], ...rows.slice(hi + 1).filter(r => { const nm = String(r[head.indexOf('이름')] || '').trim(); return nm && !nm.startsWith('(예시)'); })];
  if (rows.length < 2) throw new Error('선수 행이 없어요.');
  const col = name => head.indexOf(norm(name));
  const attrIdx = ATTR_COLS.map(([k, label]) => {
    let i = col(label);
    if (i < 0) i = head.indexOf(norm(label.split('-')[1]));   // 그룹명 없이 써도 (중복 이름 제외) 인식
    return [k, i];
  });
  const warnings = [];
  const roster = rows.slice(1).map((r, n) => {
    const g = i => (i >= 0 ? String(r[i] ?? '').trim() : '');
    const name = g(col('이름')) || `선수${n + 1}`;
    const positions = split(g(col('포지션'))).map(x => x.toUpperCase()).filter(x => POSITIONS.includes(x));
    if (!positions.length) warnings.push(`${name}: 포지션을 인식하지 못해 CM으로 넣었어요`);
    const traits = split(g(col('특성')));
    for (const t of traits) if (!TRAITS[t]) warnings.push(`${name}: '${t}' 특성은 아직 효과가 없는 새 특성이에요`);
    const attrs = {};
    for (const [k, i] of attrIdx) {
      let v = g(i).toUpperCase();
      if (!v) v = 'C';
      if (!['A', 'B', 'C', 'Z'].includes(v)) { warnings.push(`${name}: ${k} 값 '${v}' → C로 처리`); v = 'C'; }
      attrs[k] = v;
    }
    const hRaw = g(col('신장')).toUpperCase().replace(/[^ABC]/g, '');
    return {
      id: 'p' + (n + 1), name, number: +g(col('번호')) || n + 1,
      positions: positions.length ? positions : ['CM'],
      height: pick(hRaw, HEIGHTS, 'B'), build: pick(g(col('체격')), BUILDS, '보통'),
      foot: pick(g(col('주발')), FEET, '오른발'), weakFoot: pick(g(col('약발')), WEAK_FOOT, '보통'),
      traits, attrs,
    };
  });
  return { roster, warnings };
}
