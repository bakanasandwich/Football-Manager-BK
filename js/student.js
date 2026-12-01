// ===== Football Manager BK : 학생(감독) 화면 =====
import { DEFAULT_ROSTER } from './roster.js';
import { FORMATIONS, TACTIC_OPTIONS, TACTIC_HELP, TEAM_COLORS, HIDDEN_CARDS, positionFit, fitLabel, POS_LABEL, ATTR_LABEL } from './data.js';
import { posRating } from './engine.js';
import { ClientNet, randomId, encodeCode } from './net.js';
import { PitchRenderer, FrameBuffer, fmtClock, periodLabel } from './render.js';
import { $, $$, esc, load, save, toast, playerCardHTML, sanitizeSetup, tacticSummary, gradeBadge } from './common.js';

const KEY = 'fmbk-st-v1';
const qs = new URLSearchParams(location.search);
const COL0 = TEAM_COLORS[(Math.random() * TEAM_COLORS.length) | 0];
const ME = load(KEY, null) || { cid: randomId(10), name: '', team: '', color: COL0[0], color2: COL0[1], room: '', setup: null, roster: null };
if (qs.get('room')) ME.room = qs.get('room').toUpperCase();
if (qs.get('cid')) ME.cid = qs.get('cid');     // 테스트용
let roster = ME.roster || DEFAULT_ROSTER;
let setup = sanitizeSetup(ME.setup, roster);
const persist = () => { ME.setup = setup; ME.roster = roster; save(KEY, ME); };

let net = null, connected = false, offline = false;
let state = null;             // 대회 상태
let liveList = [];
let M = null;                 // 진행 중인 경기 보기
let dirty = false, sentAt = 0;

// ---------------------------------------------------------------- 입장
function renderJoin() {
  $('#j-room').value = ME.room || '';
  $('#j-name').value = ME.name || '';
  $('#j-team').value = ME.team || '';
  $('#j-colors').innerHTML = TEAM_COLORS.map(([c, c2]) => `<button class="cbtn ${ME.color === c ? 'on' : ''}" data-c="${c}" data-c2="${c2}" style="background:${c};border-color:${c2}"></button>`).join('');
  $$('#j-colors .cbtn').forEach(b => b.onclick = () => { ME.color = b.dataset.c; ME.color2 = b.dataset.c2; $$('#j-colors .cbtn').forEach(x => x.classList.toggle('on', x === b)); });
  $('#j-go').onclick = () => {
    ME.room = $('#j-room').value.trim().toUpperCase();
    ME.name = $('#j-name').value.trim();
    ME.team = $('#j-team').value.trim() || (ME.name ? ME.name + ' FC' : '');
    if (ME.room.length !== 4) return toast('방 코드 4자리를 입력하세요');
    if (!ME.name) return toast('이름을 입력하세요');
    persist(); offline = false; enterMain(); connect();
  };
  $('#j-offline').onclick = () => {
    ME.name = $('#j-name').value.trim() || ME.name || '감독';
    ME.team = $('#j-team').value.trim() || ME.team || ME.name + ' FC';
    persist(); offline = true; enterMain();
    $('#m-conn').textContent = '오프라인'; toast('전술을 짠 뒤 [전술 코드]를 선생님께 보내세요');
  };
}

function connect() {
  if (net) return;
  const local = qs.get('local');
  net = new ClientNet(ME.room, ME.cid, { onMessage, onStatus, transports: local ? ['local'] : ['local', 'peer', 'mqtt'] });
  net.connect(hello());
  setInterval(() => { net.watchdog(); if (!net.via) net.lastHello = hello(); }, 4000);
}
function hello() { return { t: 'hello', name: ME.name, team: ME.team, color: ME.color, color2: ME.color2, setup: ME.submitted ? setup : null, submittedAt: ME.submitted }; }
function onStatus(s) {
  connected = s.startsWith('connected');
  const via = s.split(':')[1];
  $('#m-conn').innerHTML = connected ? `<span class="ok">● 연결됨</span> <small>${{ local: '탭', peer: 'P2P', mqtt: '릴레이' }[via] || ''}</small>` : s === 'reconnecting' ? '<span class="warn">재연결 중…</span>' : '연결 중…';
  if (connected && dirty) sendSetup();
  renderSaveBar();
}

function send(m) { return net ? net.send(m) : false; }

function onMessage(m) {
  switch (m.t) {
    case 'welcome':
      if (m.roster) { roster = m.roster; setup = sanitizeSetup(setup, roster); persist(); renderMainTabs(); }
      if (!ME.submitted) { dirty = true; }
      sendSetup();
      break;
    case 'roster': roster = m.roster; setup = sanitizeSetup(setup, roster); persist(); renderMainTabs(); toast('선수 명단이 업데이트되었어요'); break;
    case 'state': state = m; liveList = m.live || liveList; renderNext(); if (curTab === 'cup') renderCup(); break;
    case 'live': liveList = m.live; if (curTab === 'cup') renderCup(); if (M && M.side < 0) renderSpec(); break;
    case 'ack': if (m.what === 'setup') { dirty = false; ME.submitted = Date.now(); persist(); renderSaveBar(); } break;
    case 'match': openMatch(m); break;
    case 'f': if (M && M.mid === m.mid) onFrame(m); break;
    case 'd': if (M && M.mid === m.mid) { if (m.detail) M.detail = m.detail; if (m.stats) M.stats = m.stats; if (xTab !== 'tactic' || !M.detail) renderXPanel(); } break;
    case 'ht': if (M && M.mid === m.mid) showHT(m.until, m.et); break;
    case 'cmdres': toast(m.msg || (m.ok ? '적용!' : '실패')); if (m.ok && m.kind === 'sub') { M.subOut = null; } renderXPanel(); break;
    case 'end': if (M && M.mid === m.mid) showEnd(m); break;
  }
}

// ---------------------------------------------------------------- 메인
let curTab = 'lineup';
function enterMain() {
  $('#join').classList.remove('on'); $('#main').classList.add('on');
  $('#m-team').textContent = ME.team; $('#m-name').textContent = ME.name + ' 감독';
  $('#m-swatch').style.background = ME.color; $('#m-swatch').style.borderColor = ME.color2;
  $$('.st-nav button').forEach(b => b.onclick = () => showTab(b.dataset.tab));
  $('.st-team').onclick = () => {
    openSheet(`<h3>내 정보</h3><label class="col">팀 이름<input id="e-team" maxlength="14" value="${esc(ME.team)}"></label>
      <div class="colors mt">${TEAM_COLORS.map(([c, c2]) => `<button class="cbtn ${ME.color === c ? 'on' : ''}" data-c="${c}" data-c2="${c2}" style="background:${c};border-color:${c2}"></button>`).join('')}</div>
      <button id="e-save" class="primary full mt">저장</button><button id="e-out" class="link full mt">처음 화면으로 (방 코드·이름 다시 입력)</button>`);
    let col = [ME.color, ME.color2];
    $$('#sheet .cbtn').forEach(x => x.onclick = () => { col = [x.dataset.c, x.dataset.c2]; $$('#sheet .cbtn').forEach(y => y.classList.toggle('on', y === x)); });
    $('#e-save').onclick = () => {
      ME.team = $('#e-team').value.trim() || ME.team; [ME.color, ME.color2] = col; persist();
      send({ t: 'team', team: ME.team, color: ME.color, color2: ME.color2 });
      $('#m-team').textContent = ME.team; $('#m-swatch').style.background = ME.color; closeSheet();
    };
    $('#e-out').onclick = () => { if (confirm('처음 화면으로 갈까요? (전술은 폰에 남아있어요)')) { ME.room = ''; persist(); location.href = location.pathname; } };
  };
  renderMainTabs(); renderSaveBar();
}
function showTab(t) {
  curTab = t;
  $$('.st-nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  $$('.st-tab').forEach(x => x.classList.toggle('on', x.id === 'tab-' + t));
  if (t === 'cup') renderCup();
  $('.st-body').scrollTop = 0;
}
function renderMainTabs() { renderLineup(); renderTactic(); renderSquad(); renderCup(); }

const R = id => roster.find(p => p.id === id);
function changed() {
  persist(); dirty = true; renderSaveBar();
  clearTimeout(changed._t); changed._t = setTimeout(sendSetup, 900);
}
function sendSetup() {
  if (!connected) return;
  if (send({ t: 'setup', setup, team: ME.team, color: ME.color, color2: ME.color2 })) sentAt = Date.now();
}
function renderSaveBar() {
  const el = $('#m-save');
  if (offline || !connected) el.innerHTML = `<span class="muted">${offline ? '오프라인 모드' : '연결 대기 중'} — 변경 내용은 폰에 저장돼요</span><button id="b-code" class="sm">전술 코드</button>`;
  else if (dirty) el.innerHTML = `<span class="warn">저장 중…</span><button id="b-code" class="sm">전술 코드</button>`;
  else el.innerHTML = `<span class="ok">✅ 선생님께 전술이 제출되었어요 (바꾸면 자동 저장)</span><button id="b-code" class="sm">전술 코드</button>`;
  $('#b-code').onclick = () => {
    const code = encodeCode({ setup, team: ME.team, color: ME.color, color2: ME.color2, name: ME.name });
    openSheet(`<h3>전술 코드</h3><p class="muted small">인터넷 연결이 안 될 때, 이 코드를 복사해서 선생님께 보내주세요.</p><textarea class="full mono" rows="6" readonly>${esc(code)}</textarea><button id="cc" class="primary full mt">복사하기</button>`);
    $('#cc').onclick = () => { navigator.clipboard && navigator.clipboard.writeText(code).then(() => toast('복사했어요!')); };
  };
}

// ----- 라인업 -----
function slotXY(s) {
  if (s.pos === 'GK') return { left: 50, top: 91 };
  return { left: 6 + s.v / 68 * 88, top: 80 - s.du / 40 * 66 };
}
function renderLineup() {
  const slots = FORMATIONS[setup.formation];
  const chips = slots.map((s, i) => {
    const p = R(setup.lineup[i]);
    const f = p ? positionFit(p, s.pos) : 0, fl = fitLabel(f);
    const { left, top } = slotXY(s);
    return `<button class="chip ${fl.c}" data-slot="${i}" style="left:${left}%;top:${top}%">
      <span class="cpos">${s.pos}</span><span class="cname">${p ? esc(p.name) : '비어있음'}</span>${p && p.id === setup.captain ? '<span class="cap">C</span>' : ''}</button>`;
  }).join('');
  const bench = setup.bench.map(id => { const p = R(id); return `<button class="bchip" data-bench="${id}"><b>${esc(p.name)}</b><span>${(p.positions || []).join('·')}</span></button>`; }).join('');
  const opt = (sel) => `<option value="">자동</option>` + setup.lineup.map(id => { const p = R(id); return p ? `<option value="${p.id}" ${sel === p.id ? 'selected' : ''}>${esc(p.name)}</option>` : ''; }).join('');
  $('#tab-lineup').innerHTML = `
    <div class="forms">${Object.keys(FORMATIONS).map(f => `<button class="fbtn ${f === setup.formation ? 'on' : ''}" data-f="${f}">${f}</button>`).join('')}</div>
    <div class="lpitch"><div class="lp-lines"></div>${chips}</div>
    <p class="muted small center">선수를 눌러 바꿀 수 있어요 · <span class="fit-great">최적</span> <span class="fit-good">양호</span> <span class="fit-ok">어색</span> <span class="fit-bad">부적합</span></p>
    <h4>벤치 (교체 선수 7명)</h4><div class="bench">${bench}</div>
    <h4>주장 · 전담 키커</h4>
    <div class="takers">
      <label>주장 <select data-k="captain">${opt(setup.captain)}</select></label>
      <label>페널티킥 <select data-k="pk">${opt(setup.pk)}</select></label>
      <label>프리킥 <select data-k="fk">${opt(setup.fk)}</select></label>
      <label>코너킥 <select data-k="corner">${opt(setup.corner)}</select></label>
    </div>
    <button id="b-auto" class="sm mt">🪄 자동 배치 (추천 라인업)</button>`;
  $$('#tab-lineup .fbtn').forEach(b => b.onclick = () => {
    setup.formation = b.dataset.f;
    setup = sanitizeSetup(setup, roster);
    renderLineup(); changed();
  });
  $$('#tab-lineup .chip').forEach(b => b.onclick = () => pickPlayer(+b.dataset.slot));
  $$('#tab-lineup .bchip').forEach(b => b.onclick = () => showPlayer(b.dataset.bench));
  $$('#tab-lineup .takers select').forEach(s => s.onchange = () => { setup[s.dataset.k] = s.value || null; changed(); renderLineup(); });
  $('#b-auto').onclick = () => { setup = { ...sanitizeSetup({ formation: setup.formation, tactic: setup.tactic }, roster) }; renderLineup(); changed(); toast('추천 라인업으로 배치했어요'); };
}

function pickPlayer(slot) {
  const pos = FORMATIONS[setup.formation][slot].pos;
  const cur = setup.lineup[slot];
  const list = roster.slice().sort((a, b) => positionFit(b, pos) * posRating(b, pos) - positionFit(a, pos) * posRating(a, pos));
  openSheet(`<h3>${pos} <small class="muted">${POS_LABEL[pos]}</small></h3>
    <div class="plist">${list.map(p => {
      const f = fitLabel(positionFit(p, pos));
      const where = setup.lineup.indexOf(p.id);
      return `<button class="pl ${p.id === cur ? 'on' : ''}" data-id="${p.id}">
        <span class="pnum">${esc(p.number)}</span><b>${esc(p.name)}</b><span class="pos">${(p.positions || []).join('·')}</span>
        <span class="${f.c} fitl">${f.t}</span><span class="rt">${posRating(p, pos).toFixed(1)}</span>
        <span class="small muted">${where >= 0 ? (p.id === cur ? '현재' : '선발 ' + FORMATIONS[setup.formation][where].pos) : '벤치'}</span></button>`;
    }).join('')}</div>`);
  $$('#sheet .pl').forEach(b => b.onclick = () => {
    const id = b.dataset.id;
    const other = setup.lineup.indexOf(id);
    if (other >= 0) { setup.lineup[other] = cur; }
    setup.lineup[slot] = id;
    setup = sanitizeSetup(setup, roster);
    closeSheet(); renderLineup(); changed();
  });
}

// ----- 전술 -----
function renderTactic() {
  const t = setup.tactic;
  $('#tab-tactic').innerHTML = `<h3>팀 전술</h3>` + Object.entries(TACTIC_OPTIONS).map(([k, o]) => `
    <div class="topt"><div class="row between"><b>${o.label}</b></div>
      <div class="seg">${o.opts.map(([v, l]) => `<button data-k="${k}" data-v="${v}" class="${t[k] === v ? 'on' : ''}">${l}</button>`).join('')}</div>
      <p class="muted small">${TACTIC_HELP[k]}</p></div>`).join('') +
    `<div class="card tip"><b>💡 전술 상성 힌트</b><ul class="small">
      <li>전방 압박 ↔ 롱볼과 역습에 약해요</li><li>높은 수비라인 ↔ 빠른 공격수의 침투에 약해요</li>
      <li>내려서기 ↔ 측면 크로스에 약해요</li><li>공격적 성향 ↔ 상대의 역습에 약해요</li></ul></div>`;
  $$('#tab-tactic .seg button').forEach(b => b.onclick = () => { setup.tactic[b.dataset.k] = b.dataset.v; renderTactic(); changed(); });
}

// ----- 선수단 -----
function renderSquad() {
  $('#tab-squad').innerHTML = `<h3>선수단 (${roster.length}명)</h3><p class="muted small">능력치 A(6~7) B(4~5) C(1~3) · Z는 경기마다 A·B·C 중 랜덤! 경기 중에도 컨디션에 따라 수치가 조금씩 바뀌어요.</p>` +
    roster.map(p => `<button class="sq" data-id="${p.id}"><span class="pnum">${esc(p.number)}</span><b>${esc(p.name)}</b><span class="pos">${(p.positions || []).join('·')}</span><span class="small muted">${(p.traits || []).join(' · ')}</span></button>`).join('');
  $$('#tab-squad .sq').forEach(b => b.onclick = () => showPlayer(b.dataset.id));
}
function showPlayer(id) { const p = R(id); if (p) openSheet(playerCardHTML(p)); }

// ----- 대회 -----
function renderNext() {
  const el = $('#m-next');
  const my = state && state.my;
  if (!my) { el.innerHTML = ''; el.classList.remove('show'); return; }
  const opp = state.teams[my.opponent] || {};
  el.classList.add('show');
  el.innerHTML = `<div>다음 경기 · ${esc(my.label)}</div><div class="vs"><b>${esc(ME.team)}</b> vs <span class="swatch" style="background:${esc(opp.color)}"></span><b>${esc(opp.team)}</b></div>
    ${my.scout ? `<div class="small">🔎 상대 지난 경기: ${esc(my.scout.summary)} (vs ${esc(my.scout.vs)} ${esc(my.scout.score)})</div>` : '<div class="small muted">상대 전술 정보 없음 (첫 경기)</div>'}`;
}
function renderCup() {
  const el = $('#tab-cup');
  if (!state || !state.tournament) { el.innerHTML = `<h3>대회</h3><p class="muted">선생님이 조 추첨을 하면 여기에 대진표가 나와요.</p>${liveHTML()}`; bindLive(); return; }
  const T = state.tournament, teams = state.teams;
  const tag = c => { const t = teams[c] || {}; return `<span class="swatch" style="background:${esc(t.color)}"></span>${esc(t.team || '?')}${c === ME.cid ? ' <b class="me">(나)</b>' : ''}`; };
  const groups = T.groups.map(g => `<div class="card"><h4>${g.name}조</h4><table class="tbl small"><thead><tr><th></th><th>팀</th><th>승</th><th>무</th><th>패</th><th>득실</th><th>점</th></tr></thead><tbody>
    ${g.table.map((r, i) => `<tr class="${r.id === ME.cid ? 'mine' : ''}"><td>${i + 1}</td><td>${tag(r.id)}</td><td>${r.w}</td><td>${r.d}</td><td>${r.l}</td><td>${r.gd}</td><td><b>${r.pts}</b></td></tr>`).join('')}</tbody></table></div>`).join('');
  const ko = T.knockout ? `<div class="card"><h4>토너먼트</h4>${T.knockout.rounds.map((r, i) => `<div class="kround"><b>${T.knockout.names[i]}</b>${r.map(m => `<div class="kmatch">${tag(m.home)} <b>${m.res ? m.res.hs + ':' + m.res.as : 'vs'}</b> ${tag(m.away)}${m.res && m.res.pens ? ` <small>(PK ${m.res.pens[0]}:${m.res.pens[1]})</small>` : ''}</div>`).join('')}</div>`).join('')}</div>` : '';
  const champ = T.champion ? `<div class="card champion"><div class="trophy">🏆</div><h3>우승 ${tag(T.champion)}</h3></div>` : '';
  const results = T.results.slice().reverse().slice(0, 12).map(m => `<div class="kmatch small">${esc(m.label)} · ${tag(m.home)} <b>${m.res.hs}:${m.res.as}</b> ${tag(m.away)}</div>`).join('');
  el.innerHTML = `${champ}${liveHTML()}${ko}${groups}<div class="card"><h4>최근 결과</h4>${results || '<p class="muted small">아직 없음</p>'}</div>`;
  bindLive();
}
function liveHTML() {
  if (!liveList || !liveList.length) return '';
  const T = state && state.teams || {};
  return `<div class="card"><h4>📺 진행 중인 경기 (눌러서 관전)</h4>${liveList.map(l => `<button class="lv" data-mid="${l.id}"><span class="small muted">${esc(l.label)} ${fmtClock(l.clock)}</span><div><span class="swatch" style="background:${l.colors[0]}"></span>${esc(l.names[0])} <b>${l.score[0]}:${l.score[1]}</b> ${esc(l.names[1])}<span class="swatch" style="background:${l.colors[1]}"></span></div></button>`).join('')}</div>`;
}
function bindLive() { $$('.lv').forEach(b => b.onclick = () => send({ t: 'watch', mid: b.dataset.mid })); }

// ---------------------------------------------------------------- 경기 화면
let renderer = null, xTab = 'status';
function openMatch(m) {
  const fresh = !M || M.mid !== m.mid;
  if (fresh) {
    M = { mid: m.mid, side: m.side, info: m.info, label: m.label, fb: new FrameBuffer(300), events: [], detail: m.detail, stats: null, ff: false, subOut: null, hidden: null };
  } else { M.side = m.side; M.detail = m.detail || M.detail; }
  for (const e of (m.events || [])) if (!M.events.some(x => x.i === e.i)) M.events.push(e);
  if (m.frame) M.fb.push(m.frame);
  closeSheet();
  $('#main').classList.remove('on'); $('#match').classList.add('on');
  $('#x-end').classList.remove('show');
  if (m.htUntil && m.htUntil > Date.now()) showHT(m.htUntil); else $('#x-ht').classList.remove('show');
  const focus = m.side >= 0 ? m.side : 0;
  const names = {};
  m.info.teams.forEach((t, side) => t.players.forEach(p => names[side + ':' + p.id] = { name: p.name, number: p.number }));
  if (!renderer) renderer = new PitchRenderer($('#x-canvas'), { orient: 'portrait', focusSide: focus, showNames: focus });
  renderer.focusSide = focus; renderer.showNames = m.side >= 0 ? m.side : true;
  renderer.setTeams(m.info.teams.map(t => ({ color: t.color, color2: t.color2, gk: '#212121' })), names);
  setTimeout(() => renderer.resize(), 50);
  $('#x-controls').style.display = m.side >= 0 ? '' : 'none';
  $('#x-spec').style.display = m.side >= 0 ? 'none' : '';
  $$('.x-tabs button').forEach(b => b.onclick = () => { xTab = b.dataset.x; $$('.x-tabs button').forEach(x => x.classList.toggle('on', x === b)); renderXPanel(); });
  renderScore(); renderTicker(); renderXPanel(); if (m.side < 0) renderSpec();
}
function onFrame(m) {
  M.fb.push(m.f); M.ff = m.ff;
  if (m.ev && m.ev.length) {
    for (const e of m.ev) {
      M.events.push(e);
      if (e.big) banner(e);
      if (e.type === 'var' && e.cancel) M.events.forEach(x => { if (x.type === 'goal' && !x.cancelled && x.t < e.t) x.cancelled = true; });
    }
    renderTicker();
  }
  renderScore();
}
function banner(e) {
  const b = $('#x-banner');
  const mine = M.side >= 0 && e.side === M.side;
  b.className = 'banner show ' + e.type + (mine ? ' mine' : '');
  b.textContent = e.type === 'goal' ? (M.side < 0 ? '⚽ GOAL!' : mine ? '⚽ 골!!! 우리 팀!' : '😱 실점...') : shortLabel(e);
  clearTimeout(banner._t); banner._t = setTimeout(() => b.classList.remove('show'), 2600);
  if (navigator.vibrate && e.type === 'goal') navigator.vibrate(mine ? [80, 60, 160] : 200);
}
export function shortLabel(e) {
  const t = e.text;
  if (e.type === 'red') return '🟥 퇴장!';
  if (e.type === 'var') return t.includes('취소') ? '❌ VAR: 판정 번복!' : t.includes('판독 중') ? '📺 VAR 판독 중…' : t.includes('번복') ? '📺 VAR: 판정 번복!' : '📺 VAR 확인 완료';
  if (e.type === 'wrongcall') return '😮 오심 논란!';
  if (e.type === 'hidden') return '🃏 히든카드 발동!';
  if (e.type === 'glt') return '📡 골라인 판독';
  if (e.type === 'post') return '🥅 골대 강타!';
  if (e.type === 'save') return '🧤 선방!';
  if (e.type === 'halftime') return '⏸ ' + (t.includes('연장') ? '연장전 돌입!' : '전반 종료');
  if (e.type === 'fulltime') return '🏁 경기 종료';
  if (e.type === 'pens') return '🎯 승부차기!';
  if (e.type === 'penkick') return e.pk ? '⚽ 성공!' : '❌ 실패!';
  if (e.type === 'foul') return '🟥 페널티킥!';
  if (e.type === 'injury') return '🚑 부상!';
  return t.length > 30 ? t.slice(0, 30) + '…' : t;
}
function renderScore() {
  const f = M.fb.latest(); if (!f) return;
  const t = M.info.teams;
  $('#x-score').innerHTML = `
    <div class="xs-t ${M.side === 0 ? 'mine' : ''}"><span class="swatch" style="background:${t[0].color};border-color:${t[0].color2}"></span>${esc(t[0].name)}</div>
    <div class="xs-s">${f.s[0]} : ${f.s[1]}${f.pen ? `<small>PK ${f.pen.s[0]}:${f.pen.s[1]}</small>` : ''}</div>
    <div class="xs-t ${M.side === 1 ? 'mine' : ''}">${esc(t[1].name)}<span class="swatch" style="background:${t[1].color};border-color:${t[1].color2}"></span></div>
    <div class="xs-c">${esc(M.label)} · ${periodLabel(f.pd, f.st)} ${f.st === 'play' ? fmtClock(f.c) : ''}</div>`;
  $('#x-ff').classList.toggle('show', !!M.ff && f.st === 'play');
}
function renderTicker() {
  $('#x-ticker').innerHTML = M.events.slice(-4).reverse().map(e => `<div class="ev ev-${e.type} ${e.cancelled ? 'cancelled' : ''}"><span class="min">${e.min}</span>${e.side >= 0 ? `<span class="swatch" style="background:${M.info.teams[e.side].color}"></span>` : ''}${esc(e.text)}</div>`).join('');
}
function pinfo(id) { return R(id) || { name: id }; }
function renderXPanel() {
  if (!M || M.side < 0) return;
  const el = $('#x-panel'), d = M.detail;
  if (!d) { el.innerHTML = '<p class="muted">불러오는 중…</p>'; return; }
  const onP = d.players.filter(p => p.on);
  if (xTab === 'status') {
    el.innerHTML = `<div class="pstat-list">${onP.sort((a, b) => a.slot - b.slot).map(p => `
      <div class="pstat"><span class="pp">${p.pos}</span><b>${esc(pinfo(p.id).name)}</b>
        ${p.y ? '<span class="ycard"></span>' : ''}${p.hp ? '🤕' : ''}${p.boost ? '🔥' : ''}${p.g ? '⚽'.repeat(p.g) : ''}
        <span class="rt">${p.rt.toFixed(1)}</span>
        <div class="bars"><div class="bar st" title="체력"><i style="width:${p.st}%;background:${p.st > 60 ? '#43a047' : p.st > 35 ? '#fdd835' : '#e53935'}"></i></div>
        <div class="bar mt" title="멘탈"><i style="width:${p.mt}%;background:${p.mt > 60 ? '#29b6f6' : p.mt > 35 ? '#ab47bc' : '#e53935'}"></i></div></div>
      </div>`).join('')}</div><p class="muted small">초록 막대 = 체력 · 파란 막대 = 멘탈. 낮아지면 실력 발휘가 어렵고 부상·카드 위험이 커져요.</p>
      ${M.stats ? statsHTML(M.stats) : ''}`;
  } else if (xTab === 'subs') {
    const bench = d.players.filter(p => !p.on && !d.subbedOff.includes(p.id) && !p.r);
    el.innerHTML = `<div class="row between"><b>교체 ${d.subsUsed}/5 · 교체 기회 ${d.windowsUsed}/3</b>${d.pending ? '<span class="warn small">대기 중인 교체 있음</span>' : ''}</div>
      <p class="muted small">① 뺄 선수 → ② 넣을 선수를 고르세요. 공이 멈출 때 교체돼요.</p>
      <div class="subgrid"><div><h5>① OUT</h5>${onP.sort((a, b) => a.slot - b.slot).map(p => `<button class="sb ${M.subOut === p.id ? 'on' : ''}" data-out="${p.id}"><span class="pp">${p.pos}</span>${esc(pinfo(p.id).name)}<i class="mini" style="width:${p.st}%"></i></button>`).join('')}</div>
      <div><h5>② IN</h5>${bench.map(p => `<button class="sb" data-in="${p.id}" ${M.subOut ? '' : 'disabled'}>${esc(pinfo(p.id).name)}<small>${(pinfo(p.id).positions || []).join('·')}</small></button>`).join('') || '<p class="muted small">교체 가능한 선수 없음</p>'}</div></div>`;
    $$('#x-panel [data-out]').forEach(b => b.onclick = () => { M.subOut = b.dataset.out; renderXPanel(); });
    $$('#x-panel [data-in]').forEach(b => b.onclick = () => { send({ t: 'cmd', mid: M.mid, cmd: { type: 'sub', out: M.subOut, in: b.dataset.in } }); });
  } else if (xTab === 'tactic') {
    const t = d.tactic;
    el.innerHTML = `<div class="row gap wrap"><label>포메이션 <select id="xf">${Object.keys(FORMATIONS).map(f => `<option ${f === d.formation ? 'selected' : ''}>${f}</option>`).join('')}</select></label></div>` +
      Object.entries(TACTIC_OPTIONS).map(([k, o]) => `<div class="topt mini"><b>${o.label}</b><div class="seg">${o.opts.map(([v, l]) => `<button data-k="${k}" data-v="${v}" class="${t[k] === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>`).join('');
    $('#xf').onchange = e => send({ t: 'cmd', mid: M.mid, cmd: { type: 'formation', formation: e.target.value } });
    $$('#x-panel .seg button').forEach(b => b.onclick = () => { send({ t: 'cmd', mid: M.mid, cmd: { type: 'tactic', tactic: { [b.dataset.k]: b.dataset.v } } }); d.tactic[b.dataset.k] = b.dataset.v; renderXPanel(); });
  } else if (xTab === 'card') {
    if (d.hiddenUsed) { el.innerHTML = '<p class="center">🃏 이번 경기의 히든카드를 이미 사용했어요.</p>'; return; }
    el.innerHTML = `<p class="small">🃏 <b>명장병 히든카드</b> — 경기당 딱 한 번! 결정적인 순간에 쓰세요.</p>` + Object.entries(HIDDEN_CARDS).map(([k, c]) => `
      <div class="hcard"><b>${c.name}</b><p class="small">${c.desc}</p>
      ${c.needPlayer ? `<select id="hp-${k}">${onP.map(p => `<option value="${p.id}">${p.pos} ${esc(pinfo(p.id).name)}</option>`).join('')}</select>` : ''}
      <button class="primary sm" data-card="${k}">사용하기</button></div>`).join('');
    $$('#x-panel [data-card]').forEach(b => b.onclick = () => {
      const k = b.dataset.card; const sel = $('#hp-' + k);
      if (!confirm(`'${HIDDEN_CARDS[k].name}' 카드를 사용할까요? (경기당 1회)`)) return;
      send({ t: 'cmd', mid: M.mid, cmd: { type: 'hidden', card: k, player: sel ? sel.value : null } });
    });
  }
}
function statsHTML(st) {
  const t = M.info.teams;
  const row = (l, k) => `<div class="strow"><span>${st[0][k]}</span><label>${l}</label><span>${st[1][k]}</span></div>`;
  return `<div class="stats mini"><div class="strow head"><span>${esc(t[0].name)}</span><label></label><span>${esc(t[1].name)}</span></div>${row('점유율%', 'poss')}${row('슈팅', 'shots')}${row('유효슈팅', 'sot')}${row('코너킥', 'corners')}${row('파울', 'fouls')}${row('경고', 'yc')}${row('오프사이드', 'offsides')}</div>`;
}
function renderSpec() {
  const others = (liveList || []).filter(l => !M || l.id !== M.mid);
  $('#x-spec').innerHTML = `<div class="row between"><b>👀 관전 중</b><button id="xs-back" class="sm">대회 화면으로</button></div>
    ${others.length ? '<div class="small muted">다른 경기 보기</div>' + others.map(l => `<button class="lv" data-mid="${l.id}">${esc(l.names[0])} <b>${l.score[0]}:${l.score[1]}</b> ${esc(l.names[1])}</button>`).join('') : ''}
    ${M && M.stats ? statsHTML(M.stats) : ''}`;
  $('#xs-back').onclick = () => { send({ t: 'watch', mid: null }); M = null; $('#match').classList.remove('on'); $('#main').classList.add('on'); showTab('cup'); };
  bindLive();
}
function showHT(until, et) {
  const el = $('#x-ht');
  el.classList.add('show');
  const tick = () => {
    const s = Math.max(0, Math.ceil((until - Date.now()) / 1000));
    if (!M || s <= 0) { el.classList.remove('show'); clearInterval(showHT._t); return; }
    const f = M.fb.latest();
    el.innerHTML = `<div class="ht-box"><h2>${et ? '연장전 준비' : '하프타임'}</h2><div class="ht-score">${f ? f.s[0] + ' : ' + f.s[1] : ''}</div><div class="ht-count">${s}</div>
      <p>${M.side >= 0 ? '지금 교체·전술 변경을 하세요! (하프타임 교체는 교체 기회를 쓰지 않아요)' : '잠시 후 경기가 재개됩니다.'}</p>
      ${M.side >= 0 ? '<button id="ht-close" class="primary">교체/전술 열기</button>' : ''}</div>`;
    const c = $('#ht-close'); if (c) c.onclick = () => { el.classList.remove('show'); xTab = 'subs'; $$('.x-tabs button').forEach(x => x.classList.toggle('on', x.dataset.x === 'subs')); renderXPanel(); };
  };
  clearInterval(showHT._t); showHT._t = setInterval(tick, 500); tick();
}
function showEnd(m) {
  const el = $('#x-end');
  const [a, b] = [m.res.hs, m.res.as];
  const me = M.side;
  const win = me >= 0 && ((me === 0 && (a > b || (m.res.pens && m.res.pens[0] > m.res.pens[1]))) || (me === 1 && (b > a || (m.res.pens && m.res.pens[1] > m.res.pens[0]))));
  const draw = a === b && !m.res.pens;
  const title = me < 0 ? '경기 종료' : win ? '🎉 승리!' : draw ? '🤝 무승부' : '😢 패배';
  const mine = m.ratings.filter(r => me < 0 || r.side === me).slice(0, 11);
  el.innerHTML = `<div class="end-box"><h2>${title}</h2>
    <div class="end-score"><span>${esc(m.names[0])}</span><b>${a} : ${b}</b><span>${esc(m.names[1])}</span></div>
    ${m.res.pens ? `<div class="center">승부차기 ${m.res.pens[0]} : ${m.res.pens[1]}</div>` : ''}
    ${m.mom ? `<div class="mom">⭐ 경기 MVP: <b>${esc(m.mom.name)}</b> (${esc(m.names[m.mom.side])}) 평점 ${m.mom.rt}</div>` : ''}
    <div class="ev-list">${m.events.filter(e => ['goal', 'red', 'var', 'hidden', 'pens', 'wrongcall'].includes(e.type)).map(e => `<div class="ev ${e.cancelled ? 'cancelled' : ''}"><span class="min">${e.min}</span>${esc(e.text)}</div>`).join('')}</div>
    <h4>평점</h4><div class="ratings">${mine.map(r => `<div><span>${esc(r.name)}${r.g ? ' ⚽' + r.g : ''}${r.a ? ' 🅰' + r.a : ''}</span><b class="${r.rt >= 7.5 ? 'hi' : r.rt < 6 ? 'lo' : ''}">${r.rt.toFixed(1)}</b></div>`).join('')}</div>
    ${statsHTMLEnd(m)}
    <button id="end-ok" class="primary full mt">확인</button></div>`;
  el.classList.add('show');
  $('#end-ok').onclick = () => { el.classList.remove('show'); M = null; $('#match').classList.remove('on'); $('#main').classList.add('on'); showTab('cup'); };
}
const pct = s => Math.round(s.passOk / Math.max(1, s.passes) * 100);
function statsHTMLEnd(m) { const st = m.stats; return `<div class="stats mini">${[['점유율%', 'poss'], ['슈팅', 'shots'], ['유효슈팅', 'sot'], ['패스 성공률%', 'pp'], ['코너킥', 'corners'], ['파울', 'fouls'], ['경고', 'yc']].map(([l, k]) => `<div class="strow"><span>${k === 'pp' ? pct(st[0]) : st[0][k]}</span><label>${l}</label><span>${k === 'pp' ? pct(st[1]) : st[1][k]}</span></div>`).join('')}</div>`; }

function drawLoop() {
  requestAnimationFrame(drawLoop);
  if (!M || !renderer || !$('#match').classList.contains('on')) return;
  const pos = M.fb.sample();
  const f = M.fb.latest();
  renderer.draw(pos, f ? f.d : [1, -1]);
}

// ---------------------------------------------------------------- 시트
function openSheet(html) { $('#sheet-body').innerHTML = html; $('#sheet').classList.add('show'); }
function closeSheet() { $('#sheet').classList.remove('show'); }

window.addEventListener('DOMContentLoaded', () => {
  renderJoin();
  $('#sheet').onclick = e => { if (e.target.id === 'sheet') closeSheet(); };
  window.addEventListener('resize', () => renderer && renderer.resize());
  requestAnimationFrame(drawLoop);
  // 이전에 접속한 적 있으면 자동 재입장
  if (ME.room && ME.name && (qs.get('room') ? qs.get('room').toUpperCase() === ME.room : true) && qs.get('auto') !== '0') {
    enterMain(); connect();
  }
  window.__st = { ME, get setup() { return setup; }, get M() { return M; } };
});
