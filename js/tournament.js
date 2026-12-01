// ===== Football Manager BK : 대회 (조별리그 + 토너먼트) =====

function shuffle(a, rng = Math.random) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0;[a[i], a[j]] = [a[j], a[i]]; } return a; }

export const GROUP_NAMES = 'ABCDEFGHIJKL'.split('');

// 라운드로빈 일정 (circle method). 홀수면 BYE 포함.
function roundRobin(ids) {
  const list = ids.slice();
  if (list.length % 2) list.push(null);
  const n = list.length, rounds = [];
  for (let r = 0; r < n - 1; r++) {
    const pairs = [];
    for (let i = 0; i < n / 2; i++) {
      const a = list[i], b = list[n - 1 - i];
      if (a && b) pairs.push(r % 2 ? [b, a] : [a, b]);
    }
    rounds.push(pairs);
    list.splice(1, 0, list.pop());
  }
  return rounds;
}

export function createTournament(ids, { groups = 6, advance = 8, thirdPlace = false, seededGroups = null } = {}) {
  const g = Math.max(1, Math.min(groups, Math.floor(ids.length / 2)));
  let members;
  if (seededGroups) members = seededGroups;
  else {
    const sh = shuffle(ids);
    members = Array.from({ length: g }, () => []);
    sh.forEach((id, i) => members[i % g].push(id));
  }
  const T = {
    phase: 'group', round: 0, advance, thirdPlace,
    groups: members.map((m, i) => ({ name: GROUP_NAMES[i], members: m })),
    rounds: [], results: {}, knockout: null, champion: null,
  };
  const per = T.groups.map(gr => roundRobin(gr.members));
  const nR = Math.max(...per.map(r => r.length));
  for (let r = 0; r < nR; r++) {
    const ms = [];
    T.groups.forEach((gr, gi) => (per[gi][r] || []).forEach(([h, a], k) => ms.push({ id: `G${r + 1}-${gr.name}${k + 1}`, home: h, away: a, group: gr.name, stage: 'group', label: `${gr.name}조 ${r + 1}라운드` })));
    T.rounds.push(ms);
  }
  return T;
}

export function standings(T, groupName) {
  const g = T.groups.find(x => x.name === groupName);
  const row = id => ({ id, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, gd: 0, pts: 0 });
  const rows = Object.fromEntries(g.members.map(id => [id, row(id)]));
  for (const ms of T.rounds) for (const m of ms) {
    if (m.group !== groupName) continue;
    const r = T.results[m.id]; if (!r) continue;
    const h = rows[m.home], a = rows[m.away]; if (!h || !a) continue;
    h.p++; a.p++; h.gf += r.hs; h.ga += r.as; a.gf += r.as; a.ga += r.hs;
    if (r.hs > r.as) { h.w++; a.l++; h.pts += 3; } else if (r.hs < r.as) { a.w++; h.l++; a.pts += 3; } else { h.d++; a.d++; h.pts++; a.pts++; }
  }
  const list = Object.values(rows);
  list.forEach(r => r.gd = r.gf - r.ga);
  const h2h = (x, y) => {
    for (const ms of T.rounds) for (const m of ms) {
      const r = T.results[m.id]; if (!r || m.group !== groupName) continue;
      if (m.home === x.id && m.away === y.id) return r.as - r.hs;
      if (m.home === y.id && m.away === x.id) return r.hs - r.as;
    }
    return 0;
  };
  list.sort((x, y) => y.pts - x.pts || y.gd - x.gd || y.gf - x.gf || h2h(x, y) || (x.id < y.id ? -1 : 1));
  return list;
}

export function currentMatches(T) {
  if (T.phase === 'group') return T.rounds[T.round] || [];
  if (T.phase === 'knockout') return T.knockout.rounds[T.knockout.round] || [];
  return [];
}
export function roundDone(T) { return currentMatches(T).every(m => T.results[m.id]); }
export function allMatches(T) {
  const g = T.rounds.flat();
  const k = T.knockout ? T.knockout.rounds.flat() : [];
  return [...g, ...k];
}

export function recordResult(T, matchId, res) { T.results[matchId] = res; }

const KO_NAMES = { 2: '결승', 4: '4강', 8: '8강', 16: '16강', 32: '32강' };

export function qualifiers(T) {
  const tables = T.groups.map(g => standings(T, g.name));
  const n = Math.min(T.advance, T.groups.reduce((s, g) => s + g.members.length, 0));
  const out = [];
  let rank = 0;
  while (out.length < n) {
    const tier = tables.map((t, gi) => t[rank] && { ...t[rank], group: T.groups[gi].name, rank }).filter(Boolean);
    if (!tier.length) break;
    tier.sort((x, y) => (y.pts / Math.max(1, y.p)) - (x.pts / Math.max(1, x.p)) || y.gd - x.gd || y.gf - x.gf);
    for (const t of tier) if (out.length < n) out.push(t);
    rank++;
  }
  return out;
}

export function advanceRound(T) {
  if (!roundDone(T)) return false;
  if (T.phase === 'group') {
    if (T.round < T.rounds.length - 1) { T.round++; return true; }
    // 토너먼트 진출
    const q = qualifiers(T);
    let size = 1; while (size * 2 <= q.length) size *= 2;
    const seeds = q.slice(0, size);
    // 1 vs N, 2 vs N-1 ... 같은 조끼리는 가능하면 피함
    const pairs = [];
    const pool = seeds.slice();
    while (pool.length) {
      const top = pool.shift();
      let idx = pool.length - 1;
      for (let j = pool.length - 1; j >= 0; j--) { if (pool[j].group !== top.group) { idx = j; break; } }
      const bot = pool.splice(idx, 1)[0];
      pairs.push([top, bot]);
    }
    // 대진표 순서 (1번 시드와 2번 시드는 반대편)
    const order = bracketOrder(pairs.length);
    const ms = order.map((pi, k) => ({ id: `K1-${k + 1}`, home: pairs[pi][0].id, away: pairs[pi][1].id, stage: 'ko', label: `${KO_NAMES[size] || size + '강'} ${k + 1}경기` }));
    T.phase = 'knockout';
    T.knockout = { size, round: 0, rounds: [ms], names: [KO_NAMES[size] || size + '강'] };
    if (size === 1) { T.phase = 'done'; T.champion = seeds[0] && seeds[0].id; }
    return true;
  }
  if (T.phase === 'knockout') {
    const K = T.knockout;
    const cur = K.rounds[K.round].filter(m => m.stage !== 'third');
    const winners = cur.map(m => T.results[m.id].winner);
    const losers = cur.map(m => T.results[m.id].winner === m.home ? m.away : m.home);
    if (winners.length === 1) { T.phase = 'done'; T.champion = winners[0]; return true; }
    const r = K.round + 2;
    const ms = [];
    for (let i = 0; i < winners.length; i += 2) ms.push({ id: `K${r}-${i / 2 + 1}`, home: winners[i], away: winners[i + 1], stage: 'ko', label: `${KO_NAMES[winners.length] || winners.length + '강'} ${i / 2 + 1}경기` });
    if (winners.length === 2) {
      ms[0].label = '🏆 결승전';
      if (T.thirdPlace) ms.unshift({ id: `K${r}-3rd`, home: losers[0], away: losers[1], stage: 'third', label: '3·4위전' });
    }
    K.rounds.push(ms); K.names.push(KO_NAMES[winners.length] || winners.length + '강'); K.round++;
    return true;
  }
  return false;
}

function bracketOrder(n) {
  // n쌍을 1-n, 2-(n-1)... 시드 대진에서 상위시드가 결승에서 만나도록 배열
  let order = [0];
  while (order.length < n) {
    const m = order.length * 2;
    const next = [];
    for (const x of order) { next.push(x); next.push(m - 1 - x); }
    order = next;
  }
  return order.filter(x => x < n);
}
