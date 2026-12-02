// ===== Football Manager BK : 학생(감독) 화면 =====
import { DEFAULT_ROSTER } from './roster.js';
import { FORMATIONS, TACTIC_OPTIONS, TACTIC_GROUPS, STYLES, STYLE_KEYS, COUNTER_TIPS, TEAM_COLORS, HIDDEN_CARDS, positionFit, fitLabel, POS_LABEL, applyStyle, styleWeak, styleFit, posFromSpot, validSlots, shapeLabel, slotsOf } from './data.js';
import { posRating, autoLineup } from './engine.js';
import { ClientNet, randomId, encodeCode, transportsFromQuery } from './net.js';
import { LocalGame } from './solo.js';
import { AI_LEVELS } from './ai.js';
import { playEvent, setSound, soundOn } from './sfx.js';
import { WEATHER, TEAM_TALKS, TALK_LIMIT } from './data.js';
import { BADGES, BADGE, evalMatch, evalState, titleOf } from './badges.js';
import { PitchRenderer, FrameBuffer, fmtClock, periodLabel, contrast, Replay, setFocus } from './render.js';
import { $, $$, esc, load, save, toast, playerCardHTML, sanitizeSetup, tacticSummary, formationLabel, styleName, edgeText, overlayHTML } from './common.js';

const KEY = 'fmbk-st-v1';
const qs = new URLSearchParams(location.search);
const COL0 = TEAM_COLORS[(Math.random() * TEAM_COLORS.length) | 0];
const ME = load(KEY, null) || { cid: randomId(10), name: '', team: '', color: COL0[0], color2: COL0[1], room: '', setup: null, roster: null };
if (qs.get('room')) ME.room = qs.get('room').toUpperCase();
if (qs.get('cid')) ME.cid = qs.get('cid');     // 테스트용
let roster = ME.roster && !ME.roster.every(p => /^선수\d+$/.test(p.name)) ? ME.roster : DEFAULT_ROSTER;
let setup = sanitizeSetup(ME.setup, roster);
const persist = () => { ME.setup = setup; ME.roster = roster; save(KEY, ME); };

let net = null, connected = false, offline = false;
let state = null;             // 대회 상태
let liveList = [];
let M = null;                 // 진행 중인 경기 보기
let dirty = false, sentAt = 0;
let solo = null;               // 1인 모드 경기
ME.ach = ME.ach || { badges: {}, styleWins: [] };
ME.reports = ME.reports || [];
function sendBadges() { send({ t: 'badges', n: Object.keys(ME.ach.badges).length, title: titleOf(ME.ach) }); }
function badgePopup(keys) {
  if (!keys.length) return;
  toast(`🏅 새 칭호! ${keys.map(k => BADGE[k].icon + ' ' + BADGE[k].name).join(', ')}`, 3500);
  persist(); sendBadges();
}

// ---------------------------------------------------------------- 입장
function renderJoin() {
  $('#j-room').value = ME.room || '';
  $('#j-name').value = ME.name || '';
  $('#j-team').value = ME.team || '';
  $('#j-self').innerHTML = `<option value="">선택 안 함</option>` + roster.map(p => `<option value="${p.id}" ${ME.self === p.id ? 'selected' : ''}>${esc(p.number)}. ${esc(p.name)} (${(p.positions || []).join('·')})</option>`).join('');
  $('#j-colors').innerHTML = TEAM_COLORS.map(([c, c2]) => `<button class="cbtn ${ME.color === c ? 'on' : ''}" data-c="${c}" data-c2="${c2}" style="background:${c};border-color:${c2}"></button>`).join('');
  $$('#j-colors .cbtn').forEach(b => b.onclick = () => { ME.color = b.dataset.c; ME.color2 = b.dataset.c2; $$('#j-colors .cbtn').forEach(x => x.classList.toggle('on', x === b)); });
  $('#j-go').onclick = () => {
    ME.room = $('#j-room').value.trim().toUpperCase();
    ME.name = $('#j-name').value.trim();
    ME.team = $('#j-team').value.trim() || (ME.name ? ME.name + ' FC' : '');
    ME.self = $('#j-self').value || null;
    if (ME.room.length !== 4) return toast('방 코드 4자리를 입력하세요');
    if (!ME.name) return toast('이름을 입력하세요');
    persist(); offline = false; enterMain(); connect();
  };
  $('#j-solo').onclick = () => {
    ME.name = $('#j-name').value.trim() || ME.name || '감독';
    ME.team = $('#j-team').value.trim() || ME.team || ME.name + ' FC';
    ME.self = $('#j-self').value || ME.self || null;
    persist(); offline = true; enterMain(); showTab('cup');
    $('#m-conn').textContent = '🤖 1인 모드';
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
  net = new ClientNet(ME.room, ME.cid, { onMessage, onStatus, transports: transportsFromQuery() });
  net.connect(hello());
  setInterval(() => { net.watchdog(); if (!net.via) net.lastHello = hello(); else net.send({ t: 'ping' }); }, 3000);
}
function hello() { return { t: 'hello', name: ME.name, team: ME.team, self: ME.self || null, color: ME.color, color2: ME.color2, setup: ME.submitted ? setup : null, submittedAt: ME.submitted }; }
function onStatus(s) {
  connected = s.startsWith('connected');
  const via = s.split(':')[1];
  $('#m-conn').innerHTML = connected ? `<span class="ok">● 연결됨</span> <small>${{ local: '탭', peer: 'P2P', mqtt: '릴레이' }[via] || ''}</small>` : s === 'reconnecting' ? '<span class="warn">재연결 중…</span>' : '연결 중…';
  if (connected && dirty) sendSetup();
  renderSaveBar();
}

function send(m) {
  if (solo && !solo.done && m.t === 'cmd' && m.mid === solo.id) { solo.handle(m); return true; }
  if (solo && !solo.done && m.t === 'react') return true;
  return net ? net.send(m) : false;
}

function onMessage(m) {
  switch (m.t) {
    case 'welcome':
      if (m.roster) { roster = m.roster; setup = sanitizeSetup(setup, roster); persist(); renderMainTabs(); }
      if (!ME.submitted) { dirty = true; }
      sendSetup(); sendBadges(); if (ME.motto) send({ t: 'motto', text: ME.motto });
      break;
    case 'roster': roster = m.roster; setup = sanitizeSetup(setup, roster); persist(); renderMainTabs(); toast('선수 명단이 업데이트되었어요'); break;
    case 'state': state = m; liveList = m.live || liveList; renderNext(); badgePopup(evalState(m, ME.cid, ME.ach)); if (curTab === 'cup') renderCup(); break;
    case 'live': liveList = m.live; if (curTab === 'cup') renderCup(); if (M && M.side < 0) renderSpec(); break;
    case 'fanmvp': if (m.text) { toast(m.text, 4000); const fv = $('#fan-mvp'); if (fv) fv.textContent = m.text; } break;
    case 'ack': if (['predict', 'challenge', 'motto', 'interview', 'mvpvote'].includes(m.what)) { toast(m.msg); break; } if (m.what === 'setup') { dirty = false; ME.submitted = Date.now(); persist(); renderSaveBar(); } break;
    case 'match':
      if (solo && !solo.done && m.mid !== solo.id) { solo.stop(); solo = null; toast('선생님이 경기를 시작했어요! AI 챌린지는 중단됩니다.'); }
      openMatch(m); break;
    case 'challenge':
      openSheet(`<h3>🤝 친선전 신청!</h3><p><b>${esc(m.team)}</b> (${esc(m.name)} 감독)이 친선전을 신청했어요.</p><p class="small muted">결과는 대회 기록에 들어가지 않아요. 지금 내 전술로 바로 경기합니다.</p>
        <div class="row gap"><button id="ch-yes" class="primary grow">수락</button><button id="ch-no" class="grow">거절</button></div>`);
      $('#ch-yes').onclick = () => { send({ t: 'chReply', from: m.from, ok: true }); closeSheet(); };
      $('#ch-no').onclick = () => { send({ t: 'chReply', from: m.from, ok: false }); closeSheet(); };
      break;
    case 'f': if (M && M.mid === m.mid && (!m.rid || !M.rid || M.rid === m.rid)) onFrame(m); break;
    case 'd': if (M && M.mid === m.mid) { if (m.detail) { M.detail = m.detail; revealCard(); } if (m.stats) M.stats = m.stats; if (xTab !== 'tactic' || !M.detail) renderXPanel(); } break;
    case 'ht': if (M && M.mid === m.mid) { M.ana = m.ana || null; M.htUntil = m.until; showHT(m.until, m.et); } break;
    case 'cmdres': if (m.kind === 'talk' && M) { M.talkRes = m.msg; if (m.ok && M.detail) { const ht = M.htUntil && M.htUntil > Date.now(); M.detail.talks = M.detail.talks || { play: 0, ht: 0 }; M.detail.talks[ht ? 'ht' : 'play']++; } }
      toast(m.msg || (m.ok ? '적용!' : '실패')); if (m.ok && m.kind === 'hidden' && M) M.cardUsed = true; if (m.ok && m.kind === 'sub') { M.subOut = null; } renderXPanel(); break;
    case 'end': if (M && M.mid === m.mid) showEnd(m); break;
    case 'replay': if (M && M.mid === m.mid) M.replays.push(m); break;
    case 'ov': if (M && M.mid === m.mid) showOverlay(m.ov); break;
    case 'react': if (M && M.mid === m.mid && renderer) renderer.float(m.e, m.side); break;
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
      <label class="col mt">⭐ 나는 누구? (동아리 선수 중 나)<select id="e-self"><option value="">선택 안 함</option>${roster.map(p => `<option value="${p.id}" ${ME.self === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label>
      <div class="colors mt">${TEAM_COLORS.map(([c, c2]) => `<button class="cbtn ${ME.color === c ? 'on' : ''}" data-c="${c}" data-c2="${c2}" style="background:${c};border-color:${c2}"></button>`).join('')}</div>
      <button id="e-save" class="primary full mt">저장</button><button id="e-out" class="link full mt">처음 화면으로 (방 코드·이름 다시 입력)</button>`);
    let col = [ME.color, ME.color2];
    $$('#sheet .cbtn').forEach(x => x.onclick = () => { col = [x.dataset.c, x.dataset.c2]; $$('#sheet .cbtn').forEach(y => y.classList.toggle('on', y === x)); });
    $('#e-save').onclick = () => {
      ME.team = $('#e-team').value.trim() || ME.team; [ME.color, ME.color2] = col; ME.self = $('#e-self').value || null; persist(); renderLineup();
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
let editMode = false;
function curSlots() { return slotsOf(setup); }
function slotXY(s) {
  if (s.pos === 'GK') return { left: 50, top: 91 };
  return { left: 6 + s.v / 68 * 88, top: 80 - s.du / 40 * 66 };
}
function xyToSlot(left, top) {
  const v = Math.max(1, Math.min(67, (left - 6) / 88 * 68));
  const du = Math.max(0, Math.min(40, (80 - top) / 66 * 40));
  return { du: Math.round(du * 10) / 10, v: Math.round(v * 10) / 10 };
}
function renderLineup() {
  const slots = curSlots();
  const chips = slots.map((s, i) => {
    const p = R(setup.lineup[i]);
    const f = p ? positionFit(p, s.pos) : 0, fl = fitLabel(f);
    const { left, top } = slotXY(s);
    return `<button class="chip ${fl.c} ${editMode && s.pos !== 'GK' ? 'drag' : ''} ${p && p.id === ME.self ? 'me' : ''}" data-slot="${i}" style="left:${left}%;top:${top}%">
      <span class="cpos">${s.pos}</span><span class="cname">${p ? esc(p.name) : '비어있음'}</span>${p && p.id === setup.captain ? '<span class="cap">C</span>' : ''}</button>`;
  }).join('');
  const zones = editMode ? `
    <div class="zone z-fw" style="top:14%;height:23.1%"><span>FW 공격</span></div>
    <div class="zone z-mf" style="top:37.1%;height:29.7%"><span>MF 미드필드</span></div>
    <div class="zone z-df" style="top:66.8%;height:15.2%"><span>DF 수비</span></div>
    <div class="zone z-gk" style="top:84%;height:16%"><span>GK</span></div>` : '';
  const bench = setup.bench.map(id => { const p = R(id); return `<button class="bchip" data-bench="${id}"><b>${esc(p.name)}</b><span>${(p.positions || []).join('·')}</span></button>`; }).join('');
  const opt = (sel) => `<option value="">자동</option>` + setup.lineup.map(id => { const p = R(id); return p ? `<option value="${p.id}" ${sel === p.id ? 'selected' : ''}>${esc(p.name)}</option>` : ''; }).join('');
  const isCustom = setup.formation === '커스텀';
  const shape = shapeLabel(slots).split('-').map(Number);
  const warn = shape[0] === 0 ? '⚠️ 수비수가 한 명도 없어요! 괜찮을까요?' : shape[2] === 0 ? '⚠️ 공격수가 없어요 (제로톱).' : shape[0] >= 6 ? '⚠️ 수비수가 아주 많아요.' : '';
  $('#tab-lineup').innerHTML = `
    <div class="forms">${['커스텀', ...Object.keys(FORMATIONS)].map(f => `<button class="fbtn ${f === setup.formation ? 'on' : ''}" data-f="${f}">${f === '커스텀' ? '✏️ 커스텀' : f}</button>`).join('')}</div>
    <div class="row between edit-bar"><b>${esc(formationLabel(setup))}</b>
      <button id="b-edit" class="sm ${editMode ? 'primary' : ''}">${editMode ? '✅ 편집 완료' : '✏️ 포메이션 직접 편집'}</button></div>
    ${editMode ? '<p class="small hint">선수를 끌어서 원하는 자리에 놓으세요. 놓은 구역과 위치에 따라 포지션(CB·CM·LW…)이 자동으로 정해져요. 탭하면 선수 교체.</p>' : ''}
    ${warn && (isCustom || editMode) ? `<p class="small warn">${warn}</p>` : ''}
    <div class="lpitch ${editMode ? 'editing' : ''}"><div class="lp-lines"></div>${zones}${chips}</div>
    <p class="muted small center">선수를 눌러 바꿀 수 있어요 · <span class="fit-great">최적</span> <span class="fit-good">양호</span> <span class="fit-ok">어색</span> <span class="fit-bad">부적합</span></p>
    <h4>벤치 (교체 선수 7명)</h4><div class="bench">${bench}</div>
    <h4>주장 · 전담 키커</h4>
    <div class="takers">
      <label>주장 <select data-k="captain">${opt(setup.captain)}</select></label>
      <label>페널티킥 <select data-k="pk">${opt(setup.pk)}</select></label>
      <label>프리킥 <select data-k="fk">${opt(setup.fk)}</select></label>
      <label>코너킥 <select data-k="corner">${opt(setup.corner)}</select></label>
    </div>
    <button id="b-auto" class="sm mt">🪄 자동 배치 (이 포메이션에 맞는 추천 선수)</button>`;
  $$('#tab-lineup .fbtn').forEach(b => b.onclick = () => {
    const f = b.dataset.f;
    if (f === '커스텀') { toCustom(); editMode = true; }
    else { setup.formation = f; editMode = false; }
    setup = sanitizeSetup(setup, roster);
    renderLineup(); changed();
  });
  $('#b-edit').onclick = () => { if (!editMode) toCustom(); editMode = !editMode; renderLineup(); };
  $$('#tab-lineup .chip').forEach(b => bindChip(b));
  $$('#tab-lineup .bchip').forEach(b => b.onclick = () => showPlayer(b.dataset.bench));
  $$('#tab-lineup .takers select').forEach(s => s.onchange = () => { setup[s.dataset.k] = s.value || null; changed(); renderLineup(); });
  $('#b-auto').onclick = () => {
    const { lineup, bench } = autoLineup(roster, curSlots());
    setup.lineup = lineup; setup.bench = bench; setup = sanitizeSetup(setup, roster);
    renderLineup(); changed(); toast('추천 선수로 배치했어요');
  };
}
function toCustom() {
  if (setup.formation === '커스텀' && validSlots(setup.slots)) return;
  setup.slots = curSlots().map(s => ({ pos: s.pos, du: s.du, v: s.v }));
  setup.formation = '커스텀';
}
function bindChip(b) {
  const i = +b.dataset.slot;
  const slot = curSlots()[i];
  if (!editMode || slot.pos === 'GK') { b.onclick = () => pickPlayer(i); return; }
  const pitch = $('#tab-lineup .lpitch');
  let sx = 0, sy = 0, moved = false, dragging = false;
  b.onpointerdown = e => { dragging = true; moved = false; sx = e.clientX; sy = e.clientY; b.setPointerCapture(e.pointerId); e.preventDefault(); };
  b.onpointermove = e => {
    if (!dragging) return;
    if (Math.abs(e.clientX - sx) + Math.abs(e.clientY - sy) > 6) moved = true;
    if (!moved) return;
    const r = pitch.getBoundingClientRect();
    const left = Math.max(4, Math.min(96, (e.clientX - r.left) / r.width * 100));
    const top = Math.max(14, Math.min(80, (e.clientY - r.top) / r.height * 100));
    b.style.left = left + '%'; b.style.top = top + '%';
    const sp = xyToSlot(left, top);
    const pos = posFromSpot(sp.du, sp.v);
    b.querySelector('.cpos').textContent = pos;
    const p = R(setup.lineup[i]);
    b.className = `chip drag dragging ${p ? fitLabel(positionFit(p, pos)).c : ''}`;
    b._sp = { ...sp, pos };
  };
  b.onpointerup = () => {
    if (!dragging) return; dragging = false;
    if (!moved) { pickPlayer(i); return; }
    if (b._sp) { setup.slots[i] = b._sp; changed(); }
    renderLineup();
  };
}

function pickPlayer(slot) {
  const slots = curSlots();
  const pos = slots[slot].pos;
  const cur = setup.lineup[slot];
  const list = roster.slice().sort((a, b) => positionFit(b, pos) * posRating(b, pos) - positionFit(a, pos) * posRating(a, pos));
  openSheet(`<h3>${pos} <small class="muted">${POS_LABEL[pos]}</small></h3>
    <div class="plist">${list.map(p => {
      const f = fitLabel(positionFit(p, pos));
      const where = setup.lineup.indexOf(p.id);
      return `<button class="pl ${p.id === cur ? 'on' : ''}" data-id="${p.id}">
        <span class="pnum">${esc(p.number)}</span><b>${esc(p.name)}</b><span class="pos">${(p.positions || []).join('·')}</span>
        <span class="${f.c} fitl">${f.t}</span><span class="rt">${posRating(p, pos).toFixed(1)}</span>
        <span class="small muted">${where >= 0 ? (p.id === cur ? '현재' : '선발 ' + slots[where].pos) : '벤치'}</span><span class="pinfo" data-info-id="${p.id}">ⓘ 정보</span></button>`;
    }).join('')}</div>`);
  $$('#sheet .pinfo').forEach(x => x.onclick = e => {
    e.stopPropagation();
    const p = R(x.dataset.infoId);
    openSheet(`<button id="back-list" class="sm">← ${pos} 선수 목록으로</button>${playerCardHTML(p)}
      <button id="pick-this" class="primary full mt">이 선수를 ${pos}에 배치</button>`);
    $('#back-list').onclick = () => pickPlayer(slot);
    $('#pick-this').onclick = () => { const other = setup.lineup.indexOf(p.id); if (other >= 0) setup.lineup[other] = cur; setup.lineup[slot] = p.id; setup = sanitizeSetup(setup, roster); closeSheet(); renderLineup(); changed(); };
  });
  $$('#sheet .pl').forEach(b => b.onclick = () => {
    const id = b.dataset.id;
    const other = setup.lineup.indexOf(id);
    if (other >= 0) { setup.lineup[other] = cur; }
    setup.lineup[slot] = id;
    setup = sanitizeSetup(setup, roster);
    closeSheet(); renderLineup(); changed();
  });
}

// ----- 전술 (경기 전·경기 중 공용 편집기) -----
// 선발 라인업과 각 전술 유형의 궁합 (별 1~5)
function fitStars(style, lineupIds, slots) {
  if (style === 'balance') return '';
  const L = (lineupIds || setup.lineup).map((id, i) => ({ pos: (slots || curSlots())[i].pos, player: R(id) }));
  const f = styleFit(style, L);
  const n = Math.max(1, Math.min(5, Math.round(f * 5 + 0.5)));
  return `<span class="stars" title="선수 궁합">${'★'.repeat(n)}${'☆'.repeat(5 - n)}</span>`;
}
function styleCardsHTML(t, lineupIds, slots) {
  return `<div class="styles">${STYLE_KEYS.map(k => `<button class="stc ${t.style === k ? 'on' : ''}" data-style="${k}"><b>${STYLES[k].name}</b>${fitStars(k, lineupIds, slots)}</button>`).join('')}</div>
    <div class="style-desc"><b>${esc(STYLES[t.style].name)}</b> <button class="info" data-info="style">ⓘ</button><p class="small">${esc(STYLES[t.style].desc)}</p>
    <p class="small muted">★ = 지금 선발 선수들과 이 전술의 궁합. 선수 강점에 맞는 전술일수록 실력이 잘 나와요.</p></div>`;
}
function tacticEditorHTML(t, compact, lineupIds, slots) {
  const groups = TACTIC_GROUPS.map(g => `<h4 class="tg">${g.label}</h4>` + Object.entries(TACTIC_OPTIONS).filter(([, o]) => o.group === g.key).map(([k, o]) => {
    const sel = o.opts.find(x => x[0] === t[k]) || o.opts[0];
    return `<div class="topt ${compact ? 'mini' : ''}"><div class="row between"><b>${o.label}</b><button class="info" data-info="${k}">ⓘ</button></div>
      <div class="seg ${o.opts.length > 4 ? 'many' : ''}">${o.opts.map(([v, l]) => `<button data-k="${k}" data-v="${v}" class="${t[k] === v ? 'on' : ''}">${l}</button>`).join('')}</div>
      ${compact ? '' : `<p class="muted small">${esc(sel[2])}</p>`}</div>`;
  }).join('')).join('');
  return `<h4 class="tg">📋 전술 유형</h4>${styleCardsHTML(t, lineupIds, slots)}${groups}`;
}
function infoSheet(k) {
  if (k === 'style') {
    openSheet(`<h3>전술 유형</h3><p class="small muted">유형을 고르면 아래 세부 전술이 그 유형의 추천값으로 바뀌어요. 그다음 자유롭게 고칠 수 있어요.<br>유형끼리는 서로 물고 물리는 상성이 있지만, 세부 전술과 선수 배치로 얼마든지 뒤집을 수 있어요. 어떤 상성인지는 직접 경기하며 알아내 보세요! (하프타임에 힌트가 나와요)</p>` +
      STYLE_KEYS.map(s => `<div class="card"><b>${STYLES[s].name}</b> ${fitStars(s)}<p class="small">${esc(STYLES[s].desc)}</p></div>`).join(''));
    return;
  }
  const o = TACTIC_OPTIONS[k];
  const tips = COUNTER_TIPS.filter(c => k in (c.if || {}) || k in (c.beat || {}) || k in (c.weak || {}));
  openSheet(`<h3>${o.label}</h3><p class="small">${esc(o.help)}</p>` +
    o.opts.map(([, l, d]) => `<div class="card"><b>${l}</b><p class="small">${esc(d)}</p></div>`).join('') +
    (tips.length ? `<h4>⚔️ 관련 상성</h4><ul class="small">${tips.map(c => `<li>${esc(c.text)}</li>`).join('')}</ul>` : ''));
}
function bindTacticEditor(root, getT, onChange) {
  $$('.stc', root).forEach(b => b.onclick = () => {
    const k = b.dataset.style;
    const t = applyStyle(k);
    onChange(t, true);
    toast(`'${styleName(k)}' 추천 세부 전술로 바뀌었어요. 자유롭게 고쳐도 돼요!`);
  });
  $$('.seg button', root).forEach(b => b.onclick = () => { const t = { ...getT(), [b.dataset.k]: b.dataset.v }; onChange(t, false, b.dataset.k); });
  $$('.info', root).forEach(b => b.onclick = () => infoSheet(b.dataset.info));
}
function renderTactic() {
  const root = $('#tab-tactic');
  root.innerHTML = `<h3>팀 전술</h3><p class="small muted">ⓘ를 누르면 설명과 상성을 볼 수 있어요. 하프타임에도 바꿀 수 있어요!</p>` + tacticEditorHTML(setup.tactic, false);
  bindTacticEditor(root, () => setup.tactic, (t) => { setup.tactic = t; renderTactic(); changed(); });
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
    ${my.scout ? `<div class="small">🔎 상대 지난 경기: ${esc(my.scout.summary)} (vs ${esc(my.scout.vs)} ${esc(my.scout.score)})</div>` : '<div class="small muted">상대 전술 정보 없음 (첫 경기)</div>'}
    <div class="motto-row"><input id="motto" maxlength="40" placeholder="📝 출사표 한 줄 (입장 화면에 나와요)" value="${esc(ME.motto || '')}"><button id="motto-go" class="sm">등록</button></div>`;
  $('#motto-go').onclick = () => { ME.motto = $('#motto').value.trim(); persist(); send({ t: 'motto', text: ME.motto }); };
}
function renderCup() {
  const el = $('#tab-cup');
  if (!state || !state.tournament) { el.innerHTML = `${modesHTML()}${myRecordHTML()}<h3>대회</h3><p class="muted">${offline ? '1인 모드에서는 AI 챌린지를 즐겨보세요!' : '선생님이 조 추첨을 하면 여기에 대진표가 나와요.'}</p>${liveHTML()}`; bindLive(); bindModes(); return; }
  const T = state.tournament, teams = state.teams;
  const tag = c => { const t = teams[c] || {}; return `<span class="swatch" style="background:${esc(t.color)}"></span>${esc(t.team || '?')}${c === ME.cid ? ' <b class="me">(나)</b>' : ''}`; };
  const groups = T.groups.map(g => `<div class="card"><h4>${g.name}조</h4><table class="tbl small"><thead><tr><th></th><th>팀</th><th>승</th><th>무</th><th>패</th><th>득실</th><th>점</th></tr></thead><tbody>
    ${g.table.map((r, i) => `<tr class="${r.id === ME.cid ? 'mine' : ''}"><td>${i + 1}</td><td>${tag(r.id)}</td><td>${r.w}</td><td>${r.d}</td><td>${r.l}</td><td>${r.gd}</td><td><b>${r.pts}</b></td></tr>`).join('')}</tbody></table></div>`).join('');
  const ko = T.knockout ? `<div class="card"><h4>토너먼트</h4>${T.knockout.rounds.map((r, i) => `<div class="kround"><b>${T.knockout.names[i]}</b>${r.map(m => `<div class="kmatch">${tag(m.home)} <b>${m.res ? m.res.hs + ':' + m.res.as : 'vs'}</b> ${tag(m.away)}${m.res && m.res.pens ? ` <small>(PK ${m.res.pens[0]}:${m.res.pens[1]})</small>` : ''}</div>`).join('')}</div>`).join('')}</div>` : '';
  const champ = T.champion ? `<div class="card champion"><div class="trophy">🏆</div><h3>우승 ${tag(T.champion)}</h3></div>` : '';
  const results = T.results.slice().reverse().slice(0, 12).map(m => `<div class="kmatch small">${esc(m.label)} · ${tag(m.home)} <b>${m.res.hs}:${m.res.as}</b> ${tag(m.away)}</div>`).join('');
  el.innerHTML = `${awardsHTML()}${champ}${predHTML()}${liveHTML()}${modesHTML()}${myRecordHTML()}${ko}${groups}<div class="card"><h4>최근 결과</h4>${results || '<p class="muted small">아직 없음</p>'}</div>`;
  bindPred(); bindModes();
  bindLive();
}
// ----- 가벼운 모드: AI 챌린지 / 친선전 -----
// ----- 칭호 & 경기 리포트 -----
function myRecordHTML() {
  const B = ME.ach.badges, n = Object.keys(B).length;
  const grid = BADGES.map(([k, ic, nm, d]) => `<div class="bdg ${B[k] ? 'on' : ''}" title="${esc(d)}"><span>${B[k] ? ic : '❔'}</span><b>${nm}</b><small>${esc(d)}</small></div>`).join('');
  const reps = ME.reports.slice(0, 10).map((r, i) => `<button class="lv" data-rep="${i}"><span class="small muted">${esc(r.date)} · ${esc(r.label)}</span><div>${esc(r.names[0])} <b>${r.score}</b> ${esc(r.names[1])} <small>${r.result}</small></div></button>`).join('');
  return `<div class="card"><h4>🏅 내 칭호 (${n}/${BADGES.length}) ${n ? `<small class="ok">대표 칭호: ${esc(titleOf(ME.ach))}</small>` : ''}</h4><div class="bdgs">${grid}</div>
    <h4 class="mt">📒 내 경기 리포트</h4>${reps || '<p class="small muted">경기를 하면 리포트가 쌓여요. 소감문 쓸 때 참고하세요!</p>'}</div>`;
}
function buildReport(m, side, newB) {
  const op = 1 - side, st = m.stats;
  const my = side === 0 ? m.res.hs : m.res.as, ot = side === 0 ? m.res.as : m.res.hs;
  const pensWin = m.res.pens && m.res.pens[side] > m.res.pens[op];
  const result = my > ot || pensWin ? '승리' : my === ot && !m.res.pens ? '무승부' : '패배';
  const acts = (m.events || []).filter(e => e.side === side && ['tactic', 'sub', 'hidden'].includes(e.type)).map(e => `${e.min} ${e.text.replace(/^[^\w가-힣]+/, '')}`);
  const goals = (m.events || []).filter(e => e.type === 'goal' && !e.cancelled).map(e => `${e.min} ${e.side === side ? '(우리)' : '(상대)'} ${e.text.replace(/^⚽ 골!!! /, '')}`);
  const selfR = ME.self ? m.ratings.filter(x => x.id === ME.self) : [];
  const W = WEATHER[m.weather] || WEATHER.clear;
  return {
    date: new Date().toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }), label: m.label || M.label, names: m.names, score: `${m.res.hs}:${m.res.as}${m.res.pens ? ` (PK ${m.res.pens[0]}:${m.res.pens[1]})` : ''}`, result,
    weather: `${W.icon} ${W.name}`, myStart: (m.startTactics || [])[side] || '', myEnd: (m.tactics || [])[side] || '', opp: (m.tactics || [])[op] || '',
    edge: m.edge ? edgeText(m.edge[side]) : '', ht: m.ht ? `${m.ht[side]} : ${m.ht[op]}` : '', acts, goals,
    stats: st ? `점유율 ${st[side].poss}% vs ${st[op].poss}% · 슈팅 ${st[side].shots}(유효 ${st[side].sot}) vs ${st[op].shots}(유효 ${st[op].sot}) · 파울 ${st[side].fouls} vs ${st[op].fouls}` : '',
    mom: m.mom ? `${m.mom.name} (${m.names[m.mom.side]}, 평점 ${m.mom.rt})` : '',
    self: ME.self ? (selfR.length ? selfR.map(x => `${R(ME.self).name}: ${m.names[x.side]}에서 평점 ${x.rt.toFixed(1)}${x.g ? `, ${x.g}골` : ''}${x.a ? `, ${x.a}도움` : ''}`).join(' / ') : `${R(ME.self).name}: 출전하지 않음`) : '',
    badges: newB.map(k => `${BADGE[k].icon} ${BADGE[k].name}`),
  };
}
function reportText(r) {
  return [`[Football Manager BK 경기 리포트] ${r.date}`, `${r.label} · 날씨 ${r.weather}`, `결과: ${r.names[0]} ${r.score} ${r.names[1]} → ${r.result}`,
    r.ht ? `전반 스코어(우리:상대): ${r.ht}` : '', `내 전술(시작): ${r.myStart}`, r.myEnd !== r.myStart ? `내 전술(최종): ${r.myEnd}` : '', `상대 전술: ${r.opp}`, r.edge ? `전술 상성: ${r.edge}` : '',
    r.acts.length ? `내가 경기 중 한 조치:\n - ${r.acts.join('\n - ')}` : '경기 중 조치: 없음', r.goals.length ? `득점:\n - ${r.goals.join('\n - ')}` : '득점: 없음',
    `기록: ${r.stats}`, r.mom ? `MVP: ${r.mom}` : '', r.self ? `나(선수): ${r.self}` : '', r.badges.length ? `획득 칭호: ${r.badges.join(', ')}` : '', r.interview ? `경기 후 인터뷰: "${r.interview}"` : ''].filter(Boolean).join('\n');
}
function showReport(r) {
  openSheet(`<h3>📄 경기 리포트</h3>
    <div class="report"><p class="small muted">${esc(r.date)} · ${esc(r.label)} · ${esc(r.weather)}</p>
    <h2 class="center">${esc(r.names[0])} ${esc(r.score)} ${esc(r.names[1])}<br><small>${esc(r.result)}${r.ht ? ` · 전반 ${esc(r.ht)}` : ''}</small></h2>
    <dl><dt>내 전술</dt><dd>${esc(r.myStart)}${r.myEnd !== r.myStart ? `<br>➜ ${esc(r.myEnd)}` : ''}</dd><dt>상대 전술</dt><dd>${esc(r.opp)}</dd>
    ${r.edge ? `<dt>전술 상성</dt><dd>${esc(r.edge)}</dd>` : ''}
    <dt>내 조치</dt><dd>${r.acts.length ? r.acts.map(esc).join('<br>') : '없음'}</dd><dt>득점</dt><dd>${r.goals.length ? r.goals.map(esc).join('<br>') : '없음'}</dd>
    <dt>기록</dt><dd>${esc(r.stats)}</dd>${r.mom ? `<dt>MVP</dt><dd>${esc(r.mom)}</dd>` : ''}${r.self ? `<dt>나(선수)</dt><dd>${esc(r.self)}</dd>` : ''}
    ${r.badges.length ? `<dt>칭호</dt><dd>${r.badges.map(esc).join(', ')}</dd>` : ''}${r.interview ? `<dt>경기 후 인터뷰</dt><dd>"${esc(r.interview)}"</dd>` : ''}</dl>
    <div class="advice small"><b>✍️ 소감문 도움 질문</b><br>1. 내가 고른 전술과 선수 배치는 어떤 생각에서 나왔나요?<br>2. 하프타임이나 경기 중에 무엇을 바꿨고, 효과가 있었나요?<br>3. 상대 전술을 보고 알게 된 점, 다음에 바꾸고 싶은 점은?</div></div>
    <button id="rep-copy" class="primary full mt">📋 텍스트로 복사</button>`);
  $('#rep-copy').onclick = () => { const t = reportText(r); (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast('복사했어요! 소감문에 붙여넣기 하세요'), () => { openSheet(`<textarea class="full mono" rows="16">${esc(t)}</textarea>`); }); };
}

function modesHTML() {
  const cleared = ME.ladder || 0;
  const lv = AI_LEVELS.map(l => {
    const lock = l.key > cleared + 1;
    return `<button class="lvl ${l.key <= cleared ? 'clear' : ''}" data-lv="${l.key}" ${lock ? 'disabled' : ''}><span class="lv-ic">${lock ? '🔒' : l.icon}</span><b>Lv.${l.key} ${l.name}</b><small>${l.key <= cleared ? '✅ 클리어' : esc(l.desc)}</small></button>`;
  }).join('');
  let fr = '';
  if (!offline && state && state.teams) {
    const others = Object.entries(state.teams).filter(([c, t]) => c !== ME.cid && t.online);
    fr = `<div class="card"><h4>🤝 친선전 신청 <small class="muted">대회 기록에 안 들어가요</small></h4>${others.length ? others.map(([c, t]) => `<button class="lv" data-ch="${c}" ${t.busy ? 'disabled' : ''}><span class="swatch" style="background:${esc(t.color)}"></span>${esc(t.team)} <small class="muted">${t.ai ? '🤖 AI' : esc(t.name) + ' 감독'}${t.busy ? ' · 경기 중' : ''}</small></button>`).join('') : '<p class="small muted">지금 신청할 수 있는 팀이 없어요.</p>'}</div>`;
  }
  return `<div class="card"><h4>🤖 AI 챌린지 <small class="muted">내 전술로 AI 감독과 1:1 (인터넷 없이도 OK)</small></h4>
    <div class="lvls">${lv}</div>
    <div class="row gap mt small"><label>경기 길이 <select id="solo-len"><option value="90">짧게 (약 4분)</option><option value="130" selected>보통 (약 5분)</option><option value="180">길게 (약 7분)</option></select></label></div></div>${fr}`;
}
function bindModes() {
  $$('[data-rep]').forEach(b => b.onclick = () => showReport(ME.reports[+b.dataset.rep]));
  $$('[data-lv]').forEach(b => b.onclick = () => startSolo(+b.dataset.lv));
  $$('[data-ch]').forEach(b => b.onclick = () => { if (confirm('친선전을 신청할까요?')) send({ t: 'challenge', to: b.dataset.ch }); });
}
function startSolo(level) {
  if (M && !solo) return toast('지금 진행 중인 경기가 있어요.');
  const len = +(($('#solo-len') || {}).value || 130);
  solo = new LocalGame({ roster, setup, me: ME, level, halfReal: len, htReal: 25, onMessage });
  solo.start();
}

function predHTML() {
  const P = state && state.pred; if (!P) return '';
  const T = state.teams || {};
  const nm = c => esc((T[c] || {}).team || '?');
  const rows = P.open.map(m => `<div class="pred-row"><div class="small">${esc(m.label)} · ${nm(m.home)} vs ${nm(m.away)} ${m.open ? '' : '<span class="muted">(마감)</span>'}</div>
    <div class="seg">${[['H', nm(m.home) + ' 승'], ['D', '무승부'], ['A', nm(m.away) + ' 승']].map(([k, l]) => `<button data-pm="${m.id}" data-pk="${k}" class="${m.pick === k ? 'on' : ''}" ${m.open ? '' : 'disabled'}>${l}</button>`).join('')}</div></div>`).join('');
  const board = P.board.length ? `<div class="small mt">🏅 예측 순위: ${P.board.map((b, i) => `${i + 1}. ${nm(b.cid)} ${b.n}`).join(' · ')}</div>` : '';
  if (!rows && !board) return '';
  return `<div class="card"><h4>🔮 승부 예측 <small class="muted">맞히면 +1점 (내 점수 ${P.mine}점) · 전반 30분까지 가능</small></h4>${rows || '<p class="small muted">지금 예측할 경기가 없어요.</p>'}${board}</div>`;
}
function bindPred() { $$('[data-pm]').forEach(b => b.onclick = () => send({ t: 'predict', mid: b.dataset.pm, pick: b.dataset.pk })); }
function awardsHTML() {
  const A = state && state.awards; if (!A || !A.length) return '';
  return `<div class="card champion"><h3>🏅 시상식</h3>${A.map(a => `<div class="aw"><div class="aw-icon">${a.icon}</div><div><div class="aw-title">${esc(a.title)}</div><div class="aw-who">${esc(a.who)}</div><div class="small muted">${esc(a.detail)}</div></div></div>`).join('')}</div>`;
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
  keepAwake(true);
  const fresh = !M || M.mid !== m.mid || (m.rid && M.rid !== m.rid);
  if (fresh) {
    if (renderer) { renderer.trail = []; }
    $('#x-end').classList.remove('show'); $('#x-ht').classList.remove('show');
    $('#x-stall') && $('#x-stall').classList.remove('show');
    M = { lastF: Date.now(), rid: m.rid, mid: m.mid, side: m.side, info: m.info, label: m.label, fb: new FrameBuffer(300), events: [], detail: m.detail, stats: null, ff: false, subOut: null, hidden: null, replays: [], replay: null, bannerUntil: 0 };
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
  $$('.x-tabs button').forEach(b => b.onclick = () => {
    const ctl = $('#x-controls');
    if (xTab === b.dataset.x && !ctl.classList.contains('collapsed')) { ctl.classList.add('collapsed'); setTimeout(() => renderer.resize(), 220); return; }
    if (ctl.classList.contains('collapsed')) { ctl.classList.remove('collapsed'); setTimeout(() => renderer.resize(), 220); }
    xTab = b.dataset.x; $$('.x-tabs button').forEach(x => x.classList.toggle('on', x === b)); renderXPanel(); tap();
  });
  renderer.selfId = ME.self || null;
  renderer.weather = m.info.weather || 'clear';
  $('#x-react').innerHTML = REACTS.map(e => `<button data-e="${e}">${e}</button>`).join('') + `<button id="x-snd" class="snd">${soundOn() ? '🔊' : '🔇'}</button>`;
  $('#x-snd').onclick = e => { e.stopPropagation(); setSound(!soundOn()); $('#x-snd').textContent = soundOn() ? '🔊' : '🔇'; ME.sound = soundOn(); persist(); };
  $$('#x-react button[data-e]').forEach(b => b.onclick = () => { send({ t: 'react', mid: M.mid, e: b.dataset.e, team: M.side >= 0 ? undefined : M.cheerSide }); renderer.float(b.dataset.e, M.side); });
  $('#x-canvas').onclick = () => { if (M && M.replay) M.replay = null; };
  if (m.intro && m.intro.until > Date.now()) showIntro(m.intro);
  renderScore(); renderTicker(); renderXPanel(); if (m.side < 0) renderSpec();
}
const REACTS = ['👏', '🔥', '😱', '😂', '💪', '😭', '⚽', '🙏'];
function showIntro(intro) {
  const el = $('#x-intro');
  const card = (t) => `<div class="intro-team" style="--c:${t.color};--c2:${contrast(t.color)}">
    <div class="it-head">${esc(t.name)}<small>${esc(t.manager)} 감독 · ${esc(t.formation)}</small>${t.motto ? `<div class="it-motto">“${esc(t.motto)}”</div>` : ''}</div>
    <div class="it-pitch">${t.lineup.map(p => `<span class="it-dot" style="left:${p.pos === 'GK' ? 50 : 6 + p.v / 68 * 88}%;top:${p.pos === 'GK' ? 92 : 82 - p.du / 40 * 70}%"><b>${esc(p.number)}</b><i>${esc(p.name)}</i></span>`).join('')}</div></div>`;
  const tick = () => {
    const sec = Math.ceil((intro.until - Date.now()) / 1000);
    if (sec <= 0 || !M) { el.classList.remove('show'); clearInterval(showIntro._t); return; }
    const W = WEATHER[intro.weather] || WEATHER.clear;
    el.innerHTML = `${intro.final ? '<div class="final-banner">🏆 FINAL · 결승전</div>' : ''}<div class="intro ${intro.final ? 'final' : ''}">${card(intro.teams[0])}<div class="it-vs">VS<div class="it-count">${sec}</div><div class="it-w">${W.icon}<small>${W.name}</small></div></div>${card(intro.teams[1])}</div>`;
  };
  el.classList.add('show'); tick();
  clearInterval(showIntro._t); showIntro._t = setInterval(tick, 500);
}
function showOverlay(ov) {
  const el = $('#x-ov');
  el.innerHTML = overlayHTML(ov, M.info.teams.map(t => ({ name: t.name, color: t.color })));
  el.classList.add('show');
  if (ov.focus) setFocus(renderer, ov.focus, ov.dur);
  clearTimeout(showOverlay._t); showOverlay._t = setTimeout(() => el.classList.remove('show'), ov.dur);
}
function showBanter(e) {
  const el = $('#x-cap'); el.textContent = e.text; el.classList.add('show');
  if (e.focus) setFocus(renderer, e.focus, 7000);
  clearTimeout(showBanter._t); showBanter._t = setTimeout(() => el.classList.remove('show'), 7000);
}
function selfBanner(e) {
  const mineTeam = M.side >= 0 ? e.side === M.side : true;
  const isGoal = e.scorer === ME.self, isAst = e.assist === ME.self;
  if (!ME.self || (!isGoal && !isAst)) return;
  const me = R(ME.self);
  const el = $('#x-self');
  el.innerHTML = `<div class="${mineTeam ? '' : 'opp'}">${mineTeam ? (isGoal ? `🌟 ${esc(me.name)} (나) 골!!!<br><small>내가 넣었다!</small>` : `🌟 ${esc(me.name)} (나) 어시스트!`) : `😅 상대 팀의 ${esc(me.name)}(나)가 ${isGoal ? '골을' : '도움을'}…<br><small>적이 된 나…</small>`}</div>`;
  el.classList.add('show');
  if (navigator.vibrate && mineTeam) navigator.vibrate([100, 50, 100, 50, 300]);
  clearTimeout(selfBanner._t); selfBanner._t = setTimeout(() => el.classList.remove('show'), 3200);
}
function onFrame(m) {
  M.fb.push(m.f); M.ff = m.ff; M.hl = m.hl || null; if (m.cg) M.cg = m.cg; M.lastF = Date.now(); $('#x-stall').classList.remove('show');
  if (m.ev && m.ev.length) {
    for (const e of m.ev) {
      if (M.events.some(x => x.i === e.i)) continue;
      M.events.push(e);
      if (e.big) { banner(e); M.bannerUntil = Date.now() + 2600; }
      if (e.type === 'goal') selfBanner(e);
      if (['banter', 'talk', 'cheer', 'interview', 'fanmvp'].includes(e.type)) showBanter(e);
      playEvent(e);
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
  if (e.type === 'hidden') return '🃏 명장병 발동!';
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
    <div class="xs-t ${M.side === 1 ? 'mine' : ''}"><span class="swatch" style="background:${t[1].color};border-color:${t[1].color2}"></span>${esc(t[1].name)}</div>
    ${M.cg ? `<div class="xs-cheer"><i><b style="width:${M.cg[0]}%"></b></i><i><b style="width:${M.cg[1]}%"></b></i></div>` : ''}
    <div class="xs-c">${esc(M.label)} · ${WEATHER[M.info.weather] && M.info.weather !== 'clear' ? WEATHER[M.info.weather].icon + ' · ' : ''}${periodLabel(f.pd, f.st)} ${f.st === 'play' ? fmtClock(f.c) : ''}${M.htUntil && M.htUntil > Date.now() ? ` · <b class="warn">재개까지 ${Math.ceil((M.htUntil - Date.now()) / 1000)}초</b>` : ''}</div>`;
  $('#x-ff').classList.toggle('show', !!M.ff && f.st === 'play');
  const hl = $('#x-hl');
  if (M.hl && f.st === 'play') { if (hl.textContent !== '🎬 ' + M.hl) hl.textContent = '🎬 ' + M.hl; hl.classList.add('show'); } else hl.classList.remove('show');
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
        ${p.y ? '<span class="ycard"></span>' : ''}${p.hp ? '🤕' : ''}${p.boost ? '🔥' : ''}${p.down ? '😓' : ''}${p.g ? '⚽'.repeat(p.g) : ''}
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
    const sc = el.scrollTop;
    const forms = [...(validSlots(setup.slots) ? ['커스텀'] : []), ...Object.keys(FORMATIONS)];
    const liveSlots = d.lineup.map((id, i) => ({ pos: (d.players.find(p => p.id === id) || { pos: 'CM' }).pos }));
    el.innerHTML = `<div class="row gap wrap"><label>포메이션 <select id="xf">${forms.map(f => `<option value="${f}" ${f === d.formation ? 'selected' : ''}>${f === '커스텀' ? '내 커스텀 ' + shapeLabel(setup.slots) : f}</option>`).join('')}</select></label></div>` + tacticEditorHTML(d.tactic, true, d.lineup, liveSlots);
    el.scrollTop = sc;
    $('#xf').onchange = e => { const f = e.target.value; send({ t: 'cmd', mid: M.mid, cmd: { type: 'formation', formation: f, slots: f === '커스텀' ? setup.slots : undefined } }); };
    bindTacticEditor(el, () => d.tactic, (nt) => { send({ t: 'cmd', mid: M.mid, cmd: { type: 'tactic', tactic: nt } }); d.tactic = nt; renderXPanel(); });
  } else if (xTab === 'talk') {
    const tk = d.talks || { play: 0, ht: 0 };
    const htNow = M.htUntil && M.htUntil > Date.now();
    const slot = htNow ? 'ht' : 'play';
    const left = TALK_LIMIT[slot] - (tk[slot] || 0);
    M.talkKind = M.talkKind || 'enc';
    const K = TEAM_TALKS[M.talkKind];
    el.innerHTML = `<p class="small">📣 <b>선수단에게 한마디</b> — ${htNow ? `하프타임 ${left}/${TALK_LIMIT.ht}회 남음` : `경기 중 ${left}/${TALK_LIMIT.play}회 남음`}
      <br><span class="muted">상황에 맞는 말은 선수들을 자극해 멘탈 회복 + 능력치 +1, 안 맞으면 오히려 자신감이 떨어져 -1 (10분간)</span></p>
      <div class="seg talk-kind">${Object.entries(TEAM_TALKS).map(([k, v]) => `<button data-tk="${k}" class="${M.talkKind === k ? 'on' : ''}">${v.icon} ${v.name}</button>`).join('')}</div>
      <div class="talk-opts">${K.opts.map(o => `<button class="talk-opt" data-opt="${o.k}" ${left <= 0 ? 'disabled' : ''}>"${esc(o.text)}"</button>`).join('')}</div>
      <div class="row gap mt"><input id="talk-txt" maxlength="40" placeholder="직접 입력 (${K.name})" class="grow" ${left <= 0 ? 'disabled' : ''}><button id="talk-send" class="primary sm" ${left <= 0 ? 'disabled' : ''}>말하기</button></div>
      ${M.talkRes ? `<div class="talk-res">${esc(M.talkRes)}</div>` : ''}`;
    $$('#x-panel [data-tk]').forEach(b => b.onclick = () => { M.talkKind = b.dataset.tk; renderXPanel(); });
    const say = (opt, text) => { send({ t: 'cmd', mid: M.mid, cmd: { type: 'talk', kind: M.talkKind, opt, text } }); };
    $$('#x-panel .talk-opt').forEach(b => b.onclick = () => say(b.dataset.opt, null));
    $('#talk-send').onclick = () => { const v = $('#talk-txt').value.trim(); if (!v) return toast('할 말을 입력하세요'); say('custom', v); };
  } else if (xTab === 'card') {
    const c = HIDDEN_CARDS[d.hidden];
    if (!c) { el.innerHTML = '<p class="muted">카드 정보를 불러오는 중…</p>'; return; }
    el.innerHTML = `<p class="small">🃏 <b>명장병 카드</b> — 이 카드는 나만 알아요! 경기당 한 번, 원하는 때에 쓰세요.</p>
      <div class="hcard big ${d.hiddenUsed ? 'used' : ''}"><div class="hc-icon">${c.icon}</div><b>${c.name}</b><p class="small">${c.desc}</p>
      ${d.hiddenUsed ? '<p class="center"><b>✅ 사용 완료</b></p>' : `${c.needPlayer ? `<select id="hp">${onP.sort((a, b) => a.slot - b.slot).map(p => `<option value="${p.id}">${p.pos} ${esc(pinfo(p.id).name)}</option>`).join('')}</select>` : ''}
      <button class="primary full" id="hc-use">명장병 사용하기</button>`}</div>
      ${d.buffs && d.buffs.length ? `<p class="small">현재 효과: ${d.buffs.map(b => `${b.amt > 0 ? '🔺' : '🔻'}${b.left}분 남음`).join(' · ')}</p>` : ''}`;
    const u = $('#hc-use');
    if (u) u.onclick = () => { if (!confirm(`'${c.name}' 카드를 사용할까요? (경기당 1회)`)) return; const sel = $('#hp'); send({ t: 'cmd', mid: M.mid, cmd: { type: 'hidden', player: sel ? sel.value : null } }); };
  }
}
function revealCard() {
  if (!M || M.side < 0 || M.revealed || !M.detail || !M.detail.hidden || M.detail.hiddenUsed) return;
  if ($('#x-intro').classList.contains('show')) { clearTimeout(revealCard._t); revealCard._t = setTimeout(revealCard, 800); return; }   // 입장 연출이 끝난 뒤 공개
  M.revealed = true;
  const c = HIDDEN_CARDS[M.detail.hidden];
  const el = $('#x-card');
  el.innerHTML = `<div class="flip"><div class="flip-inner"><div class="flip-back">🃏<div>명장병</div></div><div class="flip-front"><div class="hc-icon">${c.icon}</div><b>${c.name}</b><p class="small">${c.desc}</p></div></div></div>
    <p class="small">이번 경기의 명장병 카드! (상대는 몰라요)<br>[🃏 명장병] 탭에서 원하는 때에 한 번 쓸 수 있어요.</p><button class="primary" id="card-ok">확인</button>`;
  el.classList.add('show');
  setTimeout(() => el.querySelector('.flip').classList.add('on'), 400);
  $('#card-ok').onclick = () => el.classList.remove('show');
  setTimeout(() => el.classList.remove('show'), 9000);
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
  $('#x-spec').insertAdjacentHTML('afterbegin', M ? `<div class="cheer-pick">📣 응원할 팀: ${M.info.teams.map((t, i) => `<button class="sm ${M.cheerSide === i ? 'on' : ''}" data-cheer="${i}"><span class="swatch" style="background:${esc(t.color)}"></span>${esc(t.name)}</button>`).join('')}</div><p class="small muted">이모지를 보내면 응원 게이지가 차요. 가득 차면 그 팀 선수들이 힘을 얻어요!</p>` : '');
  $$('[data-cheer]').forEach(b => b.onclick = () => { M.cheerSide = +b.dataset.cheer; renderSpec(); });
  $('#x-spec').insertAdjacentHTML('beforeend', predHTML()); bindPred();
  $('#xs-back').onclick = () => { send({ t: 'watch', mid: null }); M = null; $('#match').classList.remove('on'); $('#main').classList.add('on'); showTab('cup'); };
  bindLive();
}
function showHT(until, et) {
  const el = $('#x-ht');
  el.classList.add('show');
  const draw = () => {
    const f = M.fb.latest();
    const A = M.ana;
    let ana = '';
    if (A && M.side >= 0) {
      const n = A.notes;
      ana = `<div class="ana">
        <div class="ana-edge ${n.edge > 0 ? 'good' : n.edge < 0 ? 'bad' : ''}">${edgeText(n.edge)}</div>
        <p class="small">🔎 상대 전술 공개: <b>${esc(A.oppSummary)}</b></p>
        ${n.good.length ? `<p class="small good">👍 ${n.good.map(esc).join('<br>👍 ')}</p>` : ''}
        ${n.bad.length ? `<p class="small bad">⚠️ ${n.bad.map(esc).join('<br>⚠️ ')}</p>` : ''}
        ${n.advice.length ? `<div class="advice small"><b>💡 코치의 조언</b><br>${n.advice.map(esc).join('<br>')}</div>` : ''}
        ${A.stats ? `<p class="small muted">전반 기록 — 점유율 ${A.stats[M.side].poss}% · 슈팅 ${A.stats[M.side].shots}(${A.stats[M.side].sot}) vs ${A.stats[1 - M.side].shots}(${A.stats[1 - M.side].sot})</p>` : ''}
      </div>`;
    }
    el.innerHTML = `<div class="ht-box"><h2>${et ? '연장전 준비' : '하프타임'}</h2><div class="ht-score">${f ? f.s[0] + ' : ' + f.s[1] : ''}</div><div class="ht-count" id="ht-count"></div>
      ${ana}
      <p class="small">${M.side >= 0 ? '지금 전술·교체를 바꿀 수 있어요! (하프타임 교체는 교체 기회를 쓰지 않아요)' : '잠시 후 경기가 재개됩니다.'}</p>
      ${M.side >= 0 ? '<div class="row gap center-row wrap"><button id="ht-tac" class="primary">🧠 전술 변경</button><button id="ht-sub">🔁 교체</button><button id="ht-talk">📣 한마디</button></div>' : ''}</div>`;
    const go = tab => { el.classList.remove('show'); xTab = tab; $$('.x-tabs button').forEach(x => x.classList.toggle('on', x.dataset.x === tab)); renderXPanel(); };
    const a = $('#ht-tac'); if (a) a.onclick = () => go('tactic');
    const b = $('#ht-sub'); if (b) b.onclick = () => go('subs');
    const c2 = $('#ht-talk'); if (c2) c2.onclick = () => go('talk');
  };
  draw();
  const tick = () => {
    const s = Math.max(0, Math.ceil((until - Date.now()) / 1000));
    if (!M || s <= 0) { el.classList.remove('show'); clearInterval(showHT._t); if (M) M.htUntil = 0; return; }
    const c = $('#ht-count'); if (c) c.textContent = s;
    renderScore();
  };
  clearInterval(showHT._t); showHT._t = setInterval(tick, 500); tick();
}
function showEnd(m) {
  keepAwake(false);
  const el = $('#x-end');
  const [a, b] = [m.res.hs, m.res.as];
  const me = M.side;
  const win = me >= 0 && ((me === 0 && (a > b || (m.res.pens && m.res.pens[0] > m.res.pens[1]))) || (me === 1 && (b > a || (m.res.pens && m.res.pens[1] > m.res.pens[0]))));
  const draw = a === b && !m.res.pens;
  const title = me < 0 ? '경기 종료' : win ? '🎉 승리!' : draw ? '🤝 무승부' : '😢 패배';
  let soloMsg = '';
  if (m.solo) {
    if (m.solo.win && m.solo.level > (ME.ladder || 0)) { ME.ladder = m.solo.level; persist(); soloMsg = m.solo.level < 5 ? `🔓 Lv.${m.solo.level} 클리어! Lv.${m.solo.level + 1} 해금!` : '👑 레전드를 꺾었어요! 당신이 진짜 명장!'; }
    else if (m.solo.win) soloMsg = '✅ 다시 한 번 승리!';
    else soloMsg = '💡 전술·선수 배치를 바꿔서 다시 도전해 보세요. 하프타임 분석을 참고!';
    solo = null;
  }
  const mine = m.ratings.filter(r => me < 0 || r.side === me).slice(0, 11);
  const newB = evalMatch(m, me, { events: M.events, self: ME.self, cardUsed: M.cardUsed, style: M.detail && M.detail.tactic && M.detail.tactic.style }, ME.ach);
  const rep = me >= 0 ? buildReport(m, me, newB) : null;
  if (rep) { ME.reports.unshift(rep); ME.reports = ME.reports.slice(0, 30); }
  persist(); if (newB.length) sendBadges();
  el.innerHTML = `<div class="end-box"><h2>${title}</h2>${soloMsg ? `<div class="mom">${soloMsg}</div>` : ''}
    ${newB.length ? `<div class="newbadges"><b>🏅 새 칭호 획득!</b>${newB.map(k => `<div class="nb">${BADGE[k].icon} <b>${BADGE[k].name}</b><small>${BADGE[k].desc}</small></div>`).join('')}</div>` : ''}
    <div class="end-score"><span>${esc(m.names[0])}</span><b>${a} : ${b}</b><span>${esc(m.names[1])}</span></div>
    ${m.res.pens ? `<div class="center">승부차기 ${m.res.pens[0]} : ${m.res.pens[1]}</div>` : ''}
    ${m.mom ? `<div class="mom">⭐ 경기 MVP: <b>${esc(m.mom.name)}</b> (${esc(m.names[m.mom.side])}) 평점 ${m.mom.rt}</div>` : ''}
    <div class="ev-list">${m.events.filter(e => ['goal', 'red', 'var', 'hidden', 'pens', 'wrongcall'].includes(e.type)).map(e => `<div class="ev ${e.cancelled ? 'cancelled' : ''}"><span class="min">${e.min}</span>${esc(e.text)}</div>`).join('')}</div>
    ${ME.self ? (() => { const mr = m.ratings.filter(x => x.id === ME.self); return mr.length ? `<div class="mom">🌟 오늘의 '나' (${esc(R(ME.self).name)}): ${mr.map(x => `${esc(m.names[x.side])}에서 평점 <b>${x.rt.toFixed(1)}</b>${x.g ? ' ⚽' + x.g : ''}${x.a ? ' 🅰' + x.a : ''}`).join(' / ')}</div>` : `<div class="mom">🌟 오늘 '나'는 출전하지 못했어요…</div>`; })() : ''}
    <h4>평점</h4><div class="ratings">${mine.map(r => `<div><span>${esc(r.name)}${r.g ? ' ⚽' + r.g : ''}${r.a ? ' 🅰' + r.a : ''}</span><b class="${r.rt >= 7.5 ? 'hi' : r.rt < 6 ? 'lo' : ''}">${r.rt.toFixed(1)}</b></div>`).join('')}</div>
    ${statsHTMLEnd(m)}
    ${me >= 0 ? `<div class="iv-box"><b>🎤 경기 후 인터뷰</b> <span class="small muted">${m.solo ? '리포트에 저장돼요' : '중계 화면에 나가요'}</span>
      <div class="motto-row"><input id="iv-txt" maxlength="60" placeholder="${win ? '예: 선수들이 전술을 완벽하게 이해해 줬어요!' : '예: 다음엔 꼭 이긴다! 하프타임 판단이 아쉬웠어요.'}"><button id="iv-go" class="sm">보내기</button></div></div>` : ''}
    ${m.vote ? `<div class="vote-box"><b>🗳 관중 MVP 투표</b> <span class="small muted">40초 안에 투표하세요</span>${m.vote.map(c => `<button data-vote="${c.key}">${esc(c.name)} <small class="muted">${esc(c.team)} · 평점 ${c.rt.toFixed(1)}</small></button>`).join('')}<div id="fan-mvp" class="small mt"></div></div>` : '<div id="fan-mvp" class="small"></div>'}
    ${rep ? '<button id="end-rep" class="full mt">📄 경기 리포트 보기 (소감문에 활용)</button>' : ''}
    <button id="end-ok" class="primary full mt">확인</button></div>`;
  const er = $('#end-rep'); if (er) er.onclick = () => showReport(rep);
  const ivg = $('#iv-go'); if (ivg) ivg.onclick = () => { const t = $('#iv-txt').value.trim(); if (!t) return toast('한마디를 입력하세요'); if (rep) { rep.interview = t; persist(); } if (!m.solo) send({ t: 'interview', mid: m.mid, text: t }); else toast('🎤 리포트에 저장했어요'); ivg.disabled = true; };
  $$('[data-vote]').forEach(b => b.onclick = () => { send({ t: 'mvpvote', mid: m.mid, key: b.dataset.vote }); $$('[data-vote]').forEach(x => x.classList.toggle('on', x === b)); });
  if (m.final) {
    const winner = m.res.winner;   // GM: cid
    const ov = $('#x-trophy');
    const wt = m.res.hs > m.res.as || (m.res.pens && m.res.pens[0] > m.res.pens[1]) ? 0 : 1;
    ov.innerHTML = `<div class="trophy-box"><div class="trophy-icon">🏆</div><div class="trophy-t">CHAMPION</div><div class="trophy-team">${esc(m.names[wt])}</div><div class="trophy-m">${me === wt ? '우리가 우승했어요!!!' : '우승을 축하합니다!'}</div><p class="small">화면을 누르면 닫혀요</p></div>`;
    ov.classList.add('show'); ov.onclick = () => ov.classList.remove('show');
    const colors = ['#ffd54f', '#e53935', '#43a047', '#1e88e5', '#ffffff', '#ab47bc'];
    for (let i = 0; i < 100; i++) { const d = document.createElement('i'); d.className = 'cf'; d.style.left = Math.random() * 100 + '%'; d.style.background = colors[i % 6]; d.style.animationDelay = Math.random() * 2 + 's'; d.style.animationDuration = 2.5 + Math.random() * 2 + 's'; ov.appendChild(d); }
    if (navigator.vibrate && me === wt) navigator.vibrate([200, 100, 200, 100, 400]);
  }
  el.classList.add('show');
  $('#end-ok').onclick = () => { el.classList.remove('show'); M = null; $('#match').classList.remove('on'); $('#main').classList.add('on'); showTab('cup'); };
}
const pct = s => Math.round(s.passOk / Math.max(1, s.passes) * 100);
function statsHTMLEnd(m) { const st = m.stats; return `<div class="stats mini">${[['점유율%', 'poss'], ['슈팅', 'shots'], ['유효슈팅', 'sot'], ['패스 성공률%', 'pp'], ['코너킥', 'corners'], ['파울', 'fouls'], ['경고', 'yc']].map(([l, k]) => `<div class="strow"><span>${k === 'pp' ? pct(st[0]) : st[0][k]}</span><label>${l}</label><span>${k === 'pp' ? pct(st[1]) : st[1][k]}</span></div>`).join('')}</div>`; }

// 경기 데이터가 한동안 안 오면 안내 (GM 새로고침 등)
setInterval(() => {
  if (!M || solo || !M.lastF || $('#x-end').classList.contains('show')) return;
  const f = M.fb.latest(); if (f && f.st === 'finished') return;
  const htWait = M.htUntil && M.htUntil > Date.now();
  if (!htWait && Date.now() - M.lastF > 20000) $('#x-stall').classList.add('show');
}, 3000);
function drawLoop() {
  requestAnimationFrame(drawLoop);
  if (!M || !renderer || !$('#match').classList.contains('on')) return;
  if (!M.replay && M.replays.length && Date.now() > M.bannerUntil) { const q = M.replays.shift(); M.replay = new Replay(q.frames); M.replay.side = q.side; }
  if (M.replay) {
    if (M.replay.done) { M.replay = null; $('#x-rtip').classList.remove('show'); }
    else {
      $('#x-rtip').classList.add('show');
      const sm = M.replay.sample();
      const trails = Object.fromEntries(Object.entries(sm.trails).filter(([k]) => +k.split(':')[0] === M.replay.side));
      renderer.draw(sm.pos, sm.dirs, { trails, label: '⏪ REPLAY' });
      return;
    }
  }
  const pos = M.fb.sample();
  const f = M.fb.latest();
  renderer.draw(pos, f ? f.d : [1, -1]);
}

// ---------------------------------------------------------------- 시트
function openSheet(html) {
  const sh = $('#sheet'), box = sh.querySelector('.sheet-box');
  $('#sheet-body').innerHTML = html;
  clearTimeout(closeSheet._t); sh.classList.remove('closing'); box.style.transition = '';
  box.style.transform = ''; box.scrollTop = 0;
  if (!sh.classList.contains('show')) { sh.classList.add('show'); try { history.pushState({ sheet: 1 }, ''); } catch (e) { } }
  tap();
}
function closeSheet(fromPop) {
  const sh = $('#sheet');
  if (!sh.classList.contains('show') || sh.classList.contains('closing')) return;
  const box = sh.querySelector('.sheet-box');
  box.style.transition = 'transform .2s ease-in'; box.style.transform = 'translateY(100%)';
  sh.classList.add('closing');
  closeSheet._t = setTimeout(() => { sh.classList.remove('show', 'closing'); box.style.transition = ''; box.style.transform = ''; }, 190);
  if (!fromPop) { try { if (history.state && history.state.sheet) history.back(); } catch (e) { } }
}
// 시트를 아래로 끌어내려 닫기 (내용이 맨 위로 스크롤된 상태에서)
function bindSheetDrag() {
  const box = $('#sheet .sheet-box');
  let y0 = null, dy = 0, startScroll = 0, dragging = false;
  box.addEventListener('touchstart', e => { y0 = e.touches[0].clientY; dy = 0; startScroll = box.scrollTop; dragging = false; }, { passive: true });
  box.addEventListener('touchmove', e => {
    if (y0 == null) return;
    dy = e.touches[0].clientY - y0;
    const onHandle = e.target.closest('.sheet-handle, .sheet-top');
    if (!dragging && dy > 6 && (startScroll <= 0 && box.scrollTop <= 0 || onHandle)) dragging = true;
    if (dragging) { e.preventDefault(); box.style.transition = 'none'; box.style.transform = `translateY(${Math.max(0, dy)}px)`; }
  }, { passive: false });
  const end = () => {
    if (dragging) {
      box.style.transition = 'transform .2s ease-out';
      if (dy > 90) closeSheet(); else box.style.transform = '';
    }
    y0 = null; dragging = false;
  };
  box.addEventListener('touchend', end); box.addEventListener('touchcancel', end);
}
function tap() { try { navigator.vibrate && navigator.vibrate(6); } catch (e) { } }
// 경기 중 화면 꺼짐 방지
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && !wakeLock && navigator.wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); }
    if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch (e) { }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && M) keepAwake(true); });

window.addEventListener('DOMContentLoaded', () => {
  renderJoin();
  $('#sheet').onclick = e => { if (e.target.id === 'sheet' || e.target.closest('.sheet-x')) closeSheet(); };
  bindSheetDrag();
  $('#stall-back').onclick = () => { $('#x-stall').classList.remove('show'); M = null; keepAwake(false); $('#match').classList.remove('on'); $('#main').classList.add('on'); showTab('cup'); };
  window.addEventListener('popstate', () => { if ($('#sheet').classList.contains('show')) closeSheet(true); });
  document.addEventListener('pointerdown', e => { const b = e.target.closest('button'); if (b && !b.disabled) b.classList.add('pressed'); }, { passive: true });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => document.addEventListener(t, () => $$('button.pressed').forEach(b => b.classList.remove('pressed')), { passive: true }));
  window.addEventListener('resize', () => renderer && renderer.resize());
  requestAnimationFrame(drawLoop);
  // 이전에 접속한 적 있으면 자동 재입장
  if (ME.room && ME.name && (qs.get('room') ? qs.get('room').toUpperCase() === ME.room : true) && qs.get('auto') !== '0') {
    enterMain(); connect();
  }
  window.__st = { ME, get setup() { return setup; }, get M() { return M; } };
});
