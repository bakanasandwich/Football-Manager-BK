// ===== Football Manager BK : 통신 계층 =====
// 서버 없이 동작하도록 3가지 경로를 동시에 사용합니다.
//  1) local : 같은 브라우저의 다른 탭 (테스트용, BroadcastChannel)
//  2) peer  : WebRTC P2P (PeerJS 공개 시그널링 서버)
//  3) mqtt  : 공개 MQTT 브로커 (WebSocket) — 학교망에서 P2P가 막힐 때 대비
// GM(호스트)은 세 경로를 모두 열어두고, 학생(클라이언트)은 가장 먼저 연결되는 경로를 사용합니다.

// ?mqtt=wss://... 로 다른 릴레이 서버를 지정할 수 있음 (학교망에서 기본 서버가 막힐 때·테스트용)
const QS = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams('');
const MQTT_URLS = QS.get('mqtt') ? [QS.get('mqtt')] : ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
// ?peer=host:port 로 다른 PeerJS 신호 서버 지정 (테스트·자체 서버용)
const PEER_OPTS = (() => { const v = QS.get('peer'); if (!v) return { debug: 0 }; const [host, port] = v.split(':'); return { debug: 0, host, port: +port || 9000, path: '/', secure: false }; })();
// ?only=mqtt / ?only=peer 로 통신 경로 강제 (테스트용)
export function transportsFromQuery(def = ['local', 'peer', 'mqtt']) {
  if (QS.get('local')) return ['local'];
  const o = QS.get('only'); return o ? o.split(',') : def;
}
const PREFIX = 'fmbk-v1';

function hasPeer() { return typeof window !== 'undefined' && window.Peer; }
function hasMqtt() { return typeof window !== 'undefined' && window.mqtt; }

export function randomRoom() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = ''; for (let i = 0; i < 4; i++) s += A[(Math.random() * A.length) | 0];
  return s;
}
export function randomId(n = 10) {
  const A = 'abcdefghijkmnopqrstuvwxyz23456789';
  let s = ''; for (let i = 0; i < n; i++) s += A[(Math.random() * A.length) | 0];
  return s;
}

// ------------------------------------------------------------------
export class HostNet {
  constructor(room, { onMessage, onStatus, transports = ['local', 'peer', 'mqtt'] } = {}) {
    this.room = room.toUpperCase();
    this.onMessage = onMessage || (() => { });
    this.onStatus = onStatus || (() => { });
    this.routes = new Map();   // cid -> { via, conn }
    this.status = { local: 'off', peer: 'off', mqtt: 'off' };
    this.transports = transports;
  }
  _st(k, v) { this.status[k] = v; this.onStatus({ ...this.status }); }

  start() {
    if (this.transports.includes('local')) this._startLocal();
    if (this.transports.includes('peer')) this._startPeer();
    if (this.transports.includes('mqtt')) this._startMqtt();
  }

  _recv(cid, via, conn, msg) {
    if (!cid) return;
    const r = this.routes.get(cid), now = Date.now();
    const tagged = msg && msg._via;
    if (!r || tagged === via || (!tagged && now - r.ts > 6000)) this.routes.set(cid, { via, conn, ts: now });
    else if (r.via === via && r.conn === conn) r.ts = now;
    else if (tagged && tagged !== via) return;
    // 아직 경로가 확정되지 않은 hello에는 받은 경로로 바로 응답할 수 있게 임시 경로 제공
    this.onMessage(cid, msg, via, (m) => this._sendVia(cid, via, conn, m));
  }
  _sendVia(cid, via, conn, msg) {
    if (this.strict) { try { JSON.stringify(msg); } catch (e) { console.error('[strict] JSON 직렬화 불가 메시지: ' + (msg && msg.t) + ' — ' + e.message); } }
    try {
      if (via === 'local') this.bc.postMessage({ to: cid, from: 'host', d: msg });
      else if (via === 'peer') { if (conn && conn.open) conn.send(msg); }
      else if (via === 'mqtt') this.mq.publish(`${PREFIX}/${this.room}/dn/${cid}`, JSON.stringify(msg), { qos: 0 });
    } catch (e) { }
  }

  _startLocal() {
    try {
      this.bc = new BroadcastChannel(`${PREFIX}-${this.room}`);
      this.bc.onmessage = e => { const m = e.data; if (m && m.to === 'host') this._recv(m.from, 'local', null, m.d); };
      this._st('local', 'on');
    } catch (e) { this._st('local', 'fail'); }
  }

  _startPeer(attempt = 0) {
    if (!hasPeer()) { this._st('peer', 'fail'); return; }
    this._st('peer', 'connecting');
    const peer = new window.Peer(`${PREFIX}-${this.room}-host`.toLowerCase(), PEER_OPTS);
    this.peer = peer;
    peer.on('open', () => this._st('peer', 'on'));
    peer.on('connection', conn => {
      const cid = conn.metadata && conn.metadata.cid;
      conn.on('data', d => this._recv(cid || conn.peer, 'peer', conn, d));
      conn.on('close', () => { const r = this.routes.get(cid); if (r && r.conn === conn) this.routes.delete(cid); });
    });
    peer.on('error', err => {
      if (err && err.type === 'unavailable-id') { this._st('peer', 'id-taken'); return; }
      if (err && (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error')) {
        this._st('peer', 'retry');
        try { peer.destroy(); } catch (e) { }
        if (attempt < 5) setTimeout(() => this._startPeer(attempt + 1), 3000);
        else this._st('peer', 'fail');
      }
    });
    peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) { } });
  }

  _startMqtt(i = 0) {
    if (!hasMqtt()) { this._st('mqtt', 'fail'); return; }
    this._st('mqtt', 'connecting');
    const url = MQTT_URLS[i % MQTT_URLS.length];
    const c = window.mqtt.connect(url, { clientId: `${PREFIX}-h-${this.room}-${randomId(5)}`, clean: true, connectTimeout: 8000, reconnectPeriod: 4000 });
    this.mq = c;
    let opened = false;
    c.on('connect', () => {
      opened = true;
      c.subscribe(`${PREFIX}/${this.room}/up`, { qos: 0 });
      this._st('mqtt', 'on');
    });
    c.on('message', (topic, payload) => {
      try { const m = JSON.parse(payload.toString()); this._recv(m.from, 'mqtt', null, m.d); } catch (e) { }
    });
    c.on('error', () => { });
    c.on('offline', () => this._st('mqtt', 'retry'));
    setTimeout(() => { if (!opened && i < 3) { try { c.end(true); } catch (e) { } this._startMqtt(i + 1); } }, 9000);
  }

  send(cid, msg) {
    const r = this.routes.get(cid);
    if (!r) return false;
    if (r.via === 'peer' && !(r.conn && r.conn.open)) return false;
    this._sendVia(cid, r.via, r.conn, msg);
    return true;
  }
  connected(cid) { return this.routes.has(cid); }
  close() {
    try { this.bc && this.bc.close(); } catch (e) { }
    try { this.peer && this.peer.destroy(); } catch (e) { }
    try { this.mq && this.mq.end(true); } catch (e) { }
  }
}

// ------------------------------------------------------------------
export class ClientNet {
  constructor(room, cid, { onMessage, onStatus, transports = ['local', 'peer', 'mqtt'] } = {}) {
    this.room = room.toUpperCase();
    this.cid = cid;
    this.onMessage = onMessage || (() => { });
    this.onStatus = onStatus || (() => { });
    this.via = null;
    this.transports = transports;
    this.lastHello = null;
  }

  connect(hello) {
    this.lastHello = hello;
    if (this.transports.includes('local')) this._local();
    if (this.transports.includes('peer')) this._peer();
    if (this.transports.includes('mqtt')) this._mqtt();
    this.onStatus('connecting');
    // 응답이 올 때까지 주기적으로 인사
    clearInterval(this.helloTimer);
    this.helloTimer = setInterval(() => { if (!this.via) this._helloAll(); }, 2500);
    this._helloAll();
  }

  _helloAll() {
    const h = this.lastHello;
    if (!h) return;
    if (this.bc) this.bc.postMessage({ to: 'host', from: this.cid, d: h });
    if (this.conn && this.conn.open) this.conn.send(h);
    if (this.mq && this.mq.connected) this.mq.publish(`${PREFIX}/${this.room}/up`, JSON.stringify({ from: this.cid, d: h }));
  }

  _got(via, msg) {
    if (!this.via && msg && msg.t === 'welcome') {
      this.via = via;
      this.onStatus('connected:' + via);
      this.send({ t: 'ping' });
    }
    if (this.via && via !== this.via) return; // 선택된 경로만 사용
    this.lastSeen = Date.now();
    this.onMessage(msg);
  }

  _local() {
    try {
      this.bc = new BroadcastChannel(`${PREFIX}-${this.room}`);
      this.bc.onmessage = e => { const m = e.data; if (m && m.to === this.cid) this._got('local', m.d); };
    } catch (e) { }
  }

  _peer(attempt = 0) {
    if (!hasPeer()) return;
    try {
      const peer = new window.Peer(undefined, PEER_OPTS);
      this.peer = peer;
      peer.on('open', () => {
        const conn = peer.connect(`${PREFIX}-${this.room}-host`.toLowerCase(), { reliable: true, metadata: { cid: this.cid } });
        this.conn = conn;
        conn.on('open', () => this._helloAll());
        conn.on('data', d => this._got('peer', d));
        conn.on('close', () => { if (this.via === 'peer') this._lost(); });
      });
      peer.on('error', err => {
        if (err && err.type === 'peer-unavailable' && attempt < 20 && !this.via) setTimeout(() => { try { peer.destroy(); } catch (e) { } this._peer(attempt + 1); }, 3000);
      });
    } catch (e) { }
  }

  _mqtt(i = 0) {
    if (!hasMqtt()) return;
    const url = MQTT_URLS[i % MQTT_URLS.length];
    try {
      const c = window.mqtt.connect(url, { clientId: `${PREFIX}-c-${this.cid}-${randomId(4)}`, clean: true, connectTimeout: 8000, reconnectPeriod: 4000 });
      this.mq = c;
      let opened = false;
      c.on('connect', () => {
        opened = true;
        c.subscribe(`${PREFIX}/${this.room}/dn/${this.cid}`, { qos: 0 });
        this._helloAll();
      });
      c.on('message', (t, p) => { try { this._got('mqtt', JSON.parse(p.toString())); } catch (e) { } });
      c.on('error', () => { });
      setTimeout(() => { if (!opened && i < 3 && !this.via) { try { c.end(true); } catch (e) { } this._mqtt(i + 1); } }, 9000);
    } catch (e) { }
  }

  _lost() {
    this.via = null;
    this.onStatus('reconnecting');
    clearInterval(this.helloTimer);
    this.helloTimer = setInterval(() => { if (!this.via) this._helloAll(); }, 2500);
  }

  send(msg) {
    msg = { ...msg, _via: this.via };
    try {
      if (this.via === 'local') this.bc.postMessage({ to: 'host', from: this.cid, d: msg });
      else if (this.via === 'peer') { if (this.conn && this.conn.open) this.conn.send(msg); else { this._lost(); return false; } }
      else if (this.via === 'mqtt') this.mq.publish(`${PREFIX}/${this.room}/up`, JSON.stringify({ from: this.cid, d: msg }));
      else return false;
      return true;
    } catch (e) { return false; }
  }

  // 오래 응답이 없으면 재연결 모드로
  watchdog() {
    if (this.via && this.lastSeen && Date.now() - this.lastSeen > 9000) { this._lost(); this._helloAll(); }
  }
}

// ----- 전술 코드 (네트워크가 안 될 때 카톡 등으로 전달) -----
export function encodeCode(obj) {
  const s = JSON.stringify(obj);
  const b = new TextEncoder().encode(s);
  let bin = ''; for (const x of b) bin += String.fromCharCode(x);
  return 'FMBK:' + btoa(bin).replace(/=+$/, '');
}
export function decodeCode(code) {
  const c = String(code || '').trim().replace(/^FMBK:/, '').replace(/\s+/g, '');
  const pad = c + '==='.slice((c.length + 3) % 4);
  const bin = atob(pad);
  const b = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  return JSON.parse(new TextDecoder().decode(b));
}
