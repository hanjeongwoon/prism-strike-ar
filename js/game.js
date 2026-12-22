{
// ---------- 기본 도구 ----------
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const now = () => performance.now();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rnd = (a, b) => a + Math.random() * (b - a);
const V3w = () => window.View3D;
const V3 = () => window.View3D?.ready && Game.on ? window.View3D : null;
const wrap = a => ((a + 540) % 360) - 180;
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('przm.' + k)) ?? d } catch { return d } }, set(k, v) { try { localStorage.setItem('przm.' + k, JSON.stringify(v)) } catch { } } };

const MODES = {
  ffa: { name: '개인전', desc: '최대 8명. 모두가 적, 마지막까지 살아남은 사람이 승리해요.', device: true, teams: false },
  team: { name: '팀전', desc: '코랄 팀과 스카이 팀으로 나눠 싸워요. 상대 팀을 전멸시키면 승리.', device: true, teams: true },
  pure: { name: '무기전', desc: '쿨다운 장치 없이 오직 무기만으로 싸우는 개인전.', device: false, teams: false },
  solo: { name: '솔로 연습', desc: '혼자서 자유롭게 무기를 써 보는 모드. 적 추가 버튼으로 드론을 불러요.', device: true, teams: false },
};
const RESPAWN_MS = 20000, DEVICE_USES = 2, DEVICE_MS = 5000, MATCH_MS = 5 * 60000, LOADOUT_MS = 25000, MAX_HP = 100;

function rgb2hsv(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: mx ? d / mx : 0, v: mx };
}
const hex2hsv = hx => rgb2hsv(parseInt(hx.slice(1, 3), 16), parseInt(hx.slice(3, 5), 16), parseInt(hx.slice(5, 7), 16));
const COLORS = [
  ['빨강', '#d8262c'], ['주황', '#ef7a1e'], ['노랑', '#f2cf1d'], ['초록', '#2f9e44'], ['하늘', '#3bb3e8'], ['파랑', '#2349c4'],
  ['보라', '#7b3fc4'], ['분홍', '#ec6fa8'], ['갈색', '#7a4a2a'], ['검정', '#1b1b1b'], ['회색', '#8a8f92'], ['흰색', '#f2f2f2'],
].map(([n, hex]) => ({ n, hex, ...hex2hsv(hex) }));

function colorDist(a, b) {
  const ca = a.s > .25 && a.v > .22, cb = b.s > .25 && b.v > .22;
  if (ca && cb) { let dh = Math.abs(a.h - b.h); dh = Math.min(dh, 360 - dh) / 180; return dh * 1.6 + Math.abs(a.v - b.v) * .25; }
  if (!ca && !cb) return Math.abs(a.v - b.v) * 1.3;
  return .9 + Math.abs(a.v - b.v) * .2;
}
const hsvCss = c => `hsl(${c.h | 0} ${Math.round(c.s * 70)}% ${Math.round(c.v * (1 - c.s / 2) * 100)}%)`;

function iou(a, b) { const x0 = Math.max(a[0], b[0]), y0 = Math.max(a[1], b[1]), x1 = Math.min(a[0] + a[2], b[0] + b[2]), y1 = Math.min(a[1] + a[3], b[1] + b[3]); const i = Math.max(0, x1 - x0) * Math.max(0, y1 - y0); return i / (a[2] * a[3] + b[2] * b[3] - i || 1); }
function toast(t, ms = 2600) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), ms); }
function show(id) { document.querySelectorAll('.scr').forEach(s => s.classList.toggle('on', s.id === id)); window.scrollTo(0, 0); }
function modal(html) {
  // AR 중에는 게임 화면만 보이므로 창을 게임 화면 안으로 옮겨요
  const box = $('#modal'), home = window.View3D?.xr ? $('#s-game') : document.body; if (box.parentNode !== home) home.appendChild(box);
  $('#mbox').innerHTML = html; $('#modal').classList.remove('hide'); }
function closeModal() { $('#modal').classList.add('hide'); $('#mbox').innerHTML = ''; }
function loadScript(src) { return new Promise((res, rej) => { if (document.querySelector(`script[src="${src}"]`)) return res(); const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('load ' + src)); document.head.append(s); }); }

// ---------- 소리 (WebAudio로 합성) ----------
let AC = null;
function audio() { if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch { } } if (AC?.state === 'suspended') AC.resume(); return AC; }
function sfx(kind) {
  const ac = AC; if (!ac) return;
  const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
  o.connect(g); g.connect(ac.destination);
  const P = {
    shot: ['square', 900, 180, .09, .12], heavy: ['sawtooth', 500, 90, .14, .16], melee: ['triangle', 220, 600, .16, .14],
    throw: ['sine', 1400, 500, .12, .1], beam: ['sawtooth', 300, 320, .1, .05], hit: ['square', 1400, 1800, .06, .1],
    hurt: ['sawtooth', 160, 60, .25, .2], empty: ['square', 120, 120, .05, .06], device: ['sine', 400, 1600, .4, .15], boom: ['sawtooth', 120, 30, .5, .25],
  }[kind] || ['square', 600, 200, .1, .1];
  o.type = P[0]; o.frequency.setValueAtTime(P[1], t); o.frequency.exponentialRampToValueAtTime(Math.max(20, P[2]), t + P[3]);
  g.gain.setValueAtTime(P[4], t); g.gain.exponentialRampToValueAtTime(.001, t + P[3]);
  o.start(t); o.stop(t + P[3] + .02);
}
const buzz = ms => { try { navigator.vibrate?.(ms) } catch { } };

// ---------- 상태 ----------
const S = {
  name: store.get('nick', ''), col: store.get('col', COLORS[0]), cols: store.get('cols', []), team: 'A',
  myId: null, room: null, players: [], phase: 'home', picks: [], solo: false, endInfo: null,
};

// ---------- 홈 ----------
const nick = $('#nick');
nick.value = S.name;
nick.addEventListener('input', () => { S.name = nick.value.trim(); store.set('nick', S.name); });
// QR: 방 주소(#room=코드)를 QR로. 휴대폰 기본 카메라로 찍으면 바로 이 방으로 들어와요
let qrCode = '';
function drawQR(code) {
  if (!code || code === qrCode || typeof qrcode !== 'function') return; qrCode = code;
  try { const q = qrcode(0, 'M'); q.addData(location.origin + location.pathname + '#room=' + code); q.make(); $('#qr').innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); } catch { $('#qrbox').classList.add('hide'); }
}
async function joinCode(code) {
  code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5); if (code.length !== 5) return toast('QR에서 방 코드를 찾지 못했어요');
  needName(); show('s-join'); $('#code-in').value = code; $('#b-enter').click();
}
// QR로 들어온 경우: 주소의 #room=코드 로 자동 참가
addEventListener('load', () => { const m = location.hash.match(/room=([A-Z0-9]{5})/i); if (m) { history.replaceState(null, '', location.pathname + location.search); setTimeout(() => joinCode(m[1]), 600); } });
// 앱 안에서 QR 찍기 (안드로이드 크롬의 BarcodeDetector)
$('#b-scan').onclick = async () => {
  const vEl = $('#scan-v');
  if (!('BarcodeDetector' in window)) return toast('이 브라우저는 QR 찍기를 지원하지 않아요. 휴대폰 기본 카메라로 QR을 찍어 주세요');
  if (vEl.srcObject) { vEl.srcObject.getTracks().forEach(t => t.stop()); vEl.srcObject = null; vEl.classList.add('hide'); return; }
  try {
    const st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }); vEl.srcObject = st; vEl.classList.remove('hide'); await vEl.play();
    const det = new BarcodeDetector({ formats: ['qr_code'] });
    const stop = () => { st.getTracks().forEach(t => t.stop()); vEl.srcObject = null; vEl.classList.add('hide'); };
    const loop = async () => {
      if (!vEl.srcObject) return;
      try { const r = await det.detect(vEl); const raw = r[0]?.rawValue; if (raw) { const m = raw.match(/room=([A-Z0-9]{5})/i) || raw.match(/^([A-Z0-9]{5})$/i); if (m) { stop(); buzz(30); return joinCode(m[1]); } } } catch { }
      setTimeout(loop, 250);
    };
    loop();
  } catch { toast('카메라를 켜지 못했어요'); }
};
function needName() { if (!S.name) { S.name = '플레이어' + Math.floor(rnd(10, 99)); nick.value = S.name; store.set('nick', S.name); } }
document.addEventListener('click', e => { const g = e.target.closest('[data-go]'); if (g) show(g.dataset.go); });
$('#b-create').onclick = () => { audio(); needName(); show('s-create'); };
$('#b-join').onclick = () => { audio(); needName(); show('s-join'); setTimeout(() => $('#code-in').focus(), 50); };
$('#b-solo').onclick = () => { audio(); needName(); S.solo = true; S.room = { mode: 'solo' }; openLoadout(0); };
$('#b-armory').onclick = () => { renderGrid('#ar-grid', '#chips2', false); show('s-armory'); };

// ---------- 방 만들기 ----------
let pickMode = 'ffa';
function renderModes() {
  $('#modes').innerHTML = ['ffa', 'team', 'pure'].map(m => `<button class="mode ${m === pickMode ? 'on' : ''}" data-m="${m}"><b>${MODES[m].name}</b><span>${MODES[m].desc}</span></button>`).join('');
}
renderModes();
$('#modes').onclick = e => { const b = e.target.closest('[data-m]'); if (b) { pickMode = b.dataset.m; renderModes(); } };
$('#b-make').onclick = async () => {
  const b = $('#b-make'); b.disabled = true; b.textContent = '방 만드는 중…';
  try { await Net.host(pickMode, 8, { time: +$('#time').value * 60000, hp: +$('#hpmax').value, respawn: $('#respawn').value === '1' }); }
  catch (e) { toast(netErr(e)); }
  b.disabled = false; b.textContent = '방 만들기';
};
$('#code-in').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
$('#b-enter').onclick = async () => {
  const code = $('#code-in').value; if (code.length !== 5) return toast('5자리 방 코드를 입력해 주세요');
  const b = $('#b-enter'); b.disabled = true; b.textContent = '접속 중…';
  try { await Net.join(code); } catch (e) { toast(netErr(e)); }
  b.disabled = false; b.textContent = '참가하기';
};
function netErr(e) {
  const t = e?.type || e?.message || '';
  if (/peer-unavailable/.test(t)) return '그 코드의 방을 찾을 수 없어요';
  if (/network|server-error|socket|browser-incompatible/.test(t) || !window.Peer) return '서버에 연결하지 못했어요. 인터넷 연결을 확인해 주세요';
  if (/full/.test(t)) return '방이 가득 찼어요';
  if (/started/.test(t)) return '이미 경기가 시작된 방이에요';
  return '연결 오류: ' + t;
}

// ---------- 네트워크 (PeerJS: 방장 = 서버 역할) ----------
const PREFIX = 'przmstrike-v1-';
const CODE_CH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const Net = {
  peer: null, isHost: false, conn: null, conns: new Map(),
  host(mode, max, opts) {
    return new Promise((res, rej) => {
      if (!window.Peer) return rej(new Error('network'));
      this.reset();
      const tryOpen = (n) => {
        const code = Array.from({ length: 5 }, () => CODE_CH[Math.floor(Math.random() * CODE_CH.length)]).join('');
        const p = new Peer(PREFIX + code, { debug: 0 });
        let opened = false;
        p.on('open', id => {
          opened = true; this.peer = p; this.isHost = true; S.myId = id;
          Host.init(code, mode, max, opts);
          Host.handle(id, { t: 'hello', name: S.name, col: S.col, cols: S.cols });
          res(code);
        });
        p.on('connection', c => Host.accept(c));
        p.on('error', e => {
          if (!opened && e.type === 'unavailable-id' && n < 4) { p.destroy(); tryOpen(n + 1); }
          else if (!opened) { p.destroy(); rej(e); }
          else if (e.type !== 'peer-unavailable') toast('네트워크 오류: ' + e.type);
        });
        p.on('disconnected', () => { try { p.reconnect(); } catch { } });
      };
      tryOpen(0);
    });
  },
  join(code) {
    return new Promise((res, rej) => {
      if (!window.Peer) return rej(new Error('network'));
      this.reset();
      const p = new Peer({ debug: 0 });
      let done = false;
      const fail = e => { if (!done) { done = true; p.destroy(); rej(e); } };
      const to = setTimeout(() => fail({ type: 'peer-unavailable' }), 12000);
      p.on('open', id => {
        this.peer = p; S.myId = id;
        const c = p.connect(PREFIX + code, { reliable: true });
        this.conn = c;
        c.on('open', () => { c.send({ t: 'hello', name: S.name, col: S.col, cols: S.cols }); });
        c.on('data', d => { if (!done && d.t === 'welcome') { done = true; clearTimeout(to); res(); } if (d.t === 'reject') { clearTimeout(to); fail({ type: d.why }); return; } Client.handle(d); });
        c.on('close', () => { if (done && this.conn === c) { toast('방과의 연결이 끊어졌어요'); leaveAll(); } });
      });
      p.on('error', e => { clearTimeout(to); if (!done) fail(e); else if (e.type !== 'peer-unavailable') toast('네트워크 오류: ' + e.type); });
    });
  },
  send(msg) { if (this.isHost) Host.handle(S.myId, msg); else if (this.conn?.open) this.conn.send(msg); },
  reset() { try { this.peer?.destroy(); } catch { } this.peer = null; this.isHost = false; this.conn = null; this.conns.clear(); Host.stop(); },
};

// ---------- 휴대폰끼리 위치 연동 ----------
// 휴대폰마다 AR 좌표의 원점과 방향이 달라요. 모두 같은 자리에서 같은 방향을 보고 '기준점 맞추기'를 누르면
// 그 순간의 위치·방향을 공통 원점으로 삼아, 서로의 위치를 같은 좌표로 주고받아요.
const Link = {
  cal: null, poses: new Map(), sendT: 0, tagT: 0,
  reset() { this.cal = null; this.poses.clear(); },
  calibrate() {
    const v = V3w(); if (!v?.xr) { toast('AR 화면에서만 맞출 수 있어요'); return; }
    const p = v.camPose(); this.cal = { x: p.x, y: p.y, z: p.z, yaw: p.yaw }; buzz([20, 40, 20]);
    toast('기준점을 맞췄어요. 다른 사람도 같은 자리, 같은 방향에서 눌러 주세요', 3500);
    $('#b-cal').textContent = '기준점 다시 맞추기';
  },
  toShared(x, y, z) { const c = this.cal, dx = x - c.x, dz = z - c.z, a = -c.yaw, co = Math.cos(a), si = Math.sin(a); return [dx * co + dz * si, y - c.y, -dx * si + dz * co]; },
  toLocal(q) { const c = this.cal, a = c.yaw, co = Math.cos(a), si = Math.sin(a); return [q[0] * co + q[2] * si + c.x, q[1] + c.y, -q[0] * si + q[2] * co + c.z]; },
  fresh(id) { const q = this.poses.get(id); return q && now() - q.t < 800 ? q : null; },
  // 다른 사람들의 (내 AR 좌표 기준) 머리 위치
  others() {
    if (!this.cal) return [];
    return S.players.filter(p => p.id !== S.myId && p.alive).map(p => { const q = this.fresh(p.id); return q ? { who: p, head: this.toLocal(q.p) } : null; }).filter(Boolean);
  },
  tick(t) {
    const v = V3w(); if (!this.cal || !v?.xr || Game.kind !== 'multi' || !Game.on) return;
    if (t - this.sendT > 100) { this.sendT = t; const p = v.camPose(); Net.send({ t: 'pose', p: this.toShared(p.x, p.y, p.z).map(n => Math.round(n * 1000) / 1000), yaw: Math.round((p.yaw - this.cal.yaw) * 1000) / 1000 }); }
    if (t - this.tagT > 120) { // 상대 머리 위 무기도 위치 정보로 띄워요
      this.tagT = t; const v3 = V3(), snap = v3?.snapCam?.(), c = v.camPose(); if (!snap) return;
      for (const o of this.others()) { const w = WMAP[o.who.wid]; if (!w) continue; const sc = v.toScreen(o.head[0], o.head[1], o.head[2]); if (sc.behind) continue; v3.tagWeapon(o.who.id, w, sc.x, sc.y, { d: Math.hypot(o.head[0] - c.x, o.head[1] - c.y, o.head[2] - c.z) }, snap); }
    }
  },
};

// 방장 쪽 로직: 체력, 승패를 모두 여기서 판정
const Host = {
  room: null, P: new Map(), timers: [], dot: null,
  init(code, mode, max, o = {}) { this.room = { code, mode, max, phase: 'lobby', time: clamp(o.time || MATCH_MS, 60000, 1800000), hp: clamp(o.hp || MAX_HP, 10, 500), respawn: !!o.respawn }; this.P.clear(); },
  stop() { this.timers.forEach(clearTimeout); this.timers = []; clearInterval(this.dot); this.dot = null; clearInterval(this.poseIv); this.poseIv = null; this.room = null; this.P.clear(); },
  sendPoses() { const l = [...this.P.values()].filter(p => p.pose && now() - p.pose.t < 800).map(p => [p.id, p.pose.p, p.pose.yaw]); if (l.length) this.bc({ t: 'poses', l }); },
  accept(c) {
    c.on('data', d => this.handle(c.peer, d, c));
    c.on('close', () => { Net.conns.delete(c.peer); const p = this.P.get(c.peer); if (p) { this.P.delete(c.peer); this.feed(`${p.name} 님이 나갔어요`); this.state(); this.checkWin(); this.checkReady(); } });
  },
  bc(msg) { for (const c of Net.conns.values()) { if (c.open) try { c.send(msg) } catch { } } Client.handle(msg); },
  list() { return [...this.P.values()].map(({ id, name, col, cols, team, hp, alive, ready, kills, deaths, wid }) => ({ id, name, col, cols, team, hp, alive, ready, kills, deaths, wid })); },
  state() { if (this.room) this.bc({ t: 'state', room: this.room, players: this.list() }); },
  feed(text) { this.bc({ t: 'feed', text }); },
  phase(phase, ms, extra = {}) { this.room.phase = phase; this.state(); this.bc({ t: 'phase', phase, ms, ...extra }); },
  later(fn, ms) { this.timers.push(setTimeout(fn, ms)); },
  cleanName(n) { return String(n || '플레이어').replace(/[\u0000-\u001f]/g, '').slice(0, 10) || '플레이어'; },
  cleanCols(a) { return Array.isArray(a) ? a.slice(0, 4).map(c => this.cleanCol(c)) : []; },
  cleanCol(c) { return c && isFinite(c.h) && isFinite(c.s) && isFinite(c.v) ? { h: +c.h, s: clamp(+c.s, 0, 1), v: clamp(+c.v, 0, 1), n: String(c.n || '').slice(0, 6) } : COLORS[0]; },
  handle(from, d, c) {
    const R = this.room; if (!R || !d || typeof d !== 'object') return;
    const p = this.P.get(from);
    if (d.t === 'hello') {
      if (p) return;
      if (R.phase !== 'lobby') { c?.send({ t: 'reject', why: 'started' }); setTimeout(() => c?.close(), 300); return; }
      if (this.P.size >= R.max) { c?.send({ t: 'reject', why: 'full' }); setTimeout(() => c?.close(), 300); return; }
      if (c) Net.conns.set(from, c);
      const ta = [...this.P.values()].filter(x => x.team === 'A').length;
      this.P.set(from, { id: from, name: this.cleanName(d.name), col: this.cleanCol(d.col), cols: this.cleanCols(d.cols), team: ta <= this.P.size - ta ? 'A' : 'B', hp: this.room.hp, alive: true, ready: false, kills: 0, deaths: 0, loadout: null });
      if (c) c.send({ t: 'welcome', id: from });
      else Client.handle({ t: 'welcome', id: from });
      this.feed(`${this.cleanName(d.name)} 님이 들어왔어요`);
      this.state(); return;
    }
    if (!p) return;
    if (d.t === 'profile') { p.name = this.cleanName(d.name); p.col = this.cleanCol(d.col); p.cols = this.cleanCols(d.cols); this.state(); }
    else if (d.t === 'team' && R.phase === 'lobby' && (d.team === 'A' || d.team === 'B')) { p.team = d.team; this.state(); }
    else if (d.t === 'loadout' && R.phase === 'loadout') { p.loadout = (d.w || []).filter(id => WMAP[id]).slice(0, 2); p.wid = p.loadout[0]; p.ready = true; this.state(); this.checkReady(); }
    else if (d.t === 'wpn' && p.loadout?.includes(d.id) && p.wid !== d.id) { p.wid = d.id; this.state(); }
    else if (d.t === 'hit') this.hit(p, d);
    else if (d.t === 'pose' && Array.isArray(d.p) && d.p.length === 3 && d.p.every(n => isFinite(n) && Math.abs(n) < 500)) p.pose = { p: d.p.map(Number), yaw: +d.yaw || 0, t: now() };
    else if (d.t === 'start' && from === S.myId) this.start();
    else if (d.t === 'again' && from === S.myId) this.toLobby();
  },
  start() {
    const R = this.room, ps = [...this.P.values()];
    if (ps.length < 2) return toast('2명 이상 모여야 시작할 수 있어요');
    if (MODES[R.mode].teams && new Set(ps.map(p => p.team)).size < 2) return toast('두 팀 모두 한 명 이상 있어야 해요');
    ps.forEach(p => { p.ready = false; p.loadout = null; });
    this.phase('loadout', LOADOUT_MS);
    this.later(() => this.countdown(), LOADOUT_MS + 500);
  },
  checkReady() { if (this.room?.phase === 'loadout' && this.P.size && [...this.P.values()].every(p => p.ready)) { this.timers.forEach(clearTimeout); this.timers = []; this.countdown(); } },
  countdown() {
    if (this.room.phase !== 'loadout') return;
    this.P.forEach(p => { p.hp = this.room.hp; p.alive = true; p.kills = 0; p.deaths = 0; p.burnUntil = 0; });
    this.phase('countdown', 3500);
    this.later(() => {
      this.phase('play', this.room.time);
      this.later(() => this.timeUp(), this.room.time);
      clearInterval(this.dot);
      this.dot = setInterval(() => this.burnTick(), 500);
      clearInterval(this.poseIv); this.poseIv = setInterval(() => this.sendPoses(), 100);
    }, 3500);
  },
  hit(a, d) {
    const R = this.room; if (R.phase !== 'play') return;
    const b = this.P.get(d.target);
    if (!b || !a.alive || !b.alive || a === b) return;
    if (MODES[R.mode].teams && a.team === b.team) return;
    const w = WMAP[d.w];
    const dmg = clamp(+d.dmg || 0, 0, 80);
    if (w?.status === 'burn') { b.burnUntil = Date.now() + 3000; b.burnBy = a.id; }
    if (w?.status === 'freeze') this.bc({ t: 'status', id: b.id, kind: 'freeze', ms: 3000 });
    this.damage(b, dmg, a, w?.name || '');
  },
  damage(b, dmg, a, wname) {
    if (!b.alive) return;
    b.hp = Math.max(0, Math.round((b.hp - dmg) * 10) / 10);
    this.bc({ t: 'hurt', id: b.id, by: a?.name || '', dmg });
    if (b.hp <= 0) {
      b.alive = false; b.deaths++; b.burnUntil = 0; if (a) a.kills++;
      this.feed(`${a?.name || '?'} ▸ ${b.name}${wname ? ' · ' + wname : ''}`);
      const ms = this.room.respawn ? RESPAWN_MS : 0;
      this.bc({ t: 'down', id: b.id, by: a?.id || '', ms });
      if (ms) this.later(() => { if (this.room?.phase === 'play' && this.P.get(b.id) === b) { b.hp = this.room.hp; b.alive = true; this.state(); } }, ms);
    }
    this.state(); this.checkWin();
  },
  burnTick() {
    const t = Date.now();
    this.P.forEach(b => { if (b.alive && b.burnUntil > t) this.damage(b, 3, this.P.get(b.burnBy), '화상'); });
  },
  checkWin() {
    const R = this.room; if (!R || R.phase !== 'play' || R.respawn) return;
    const alive = [...this.P.values()].filter(p => p.alive);
    if (MODES[R.mode].teams) {
      const ts = new Set(alive.map(p => p.team));
      if (ts.size <= 1) this.end(ts.size ? (alive[0].team === 'A' ? '코랄 팀 승리!' : '스카이 팀 승리!') : '무승부');
    } else if (alive.length <= 1) this.end(alive.length ? `${alive[0].name} 승리!` : '무승부');
  },
  timeUp() {
    const R = this.room; if (!R || R.phase !== 'play') return;
    if (R.respawn) {
      const ps = [...this.P.values()];
      if (MODES[R.mode].teams) {
        const k = t => ps.filter(p => p.team === t).reduce((s, p) => s + p.kills, 0), a = k('A'), b = k('B');
        return this.end(a === b ? `시간 종료 · 무승부 (${a}:${b})` : `${a > b ? '코랄' : '스카이'} 팀 승리! (${a}:${b})`);
      }
      ps.sort((x, y) => (y.kills - x.kills) || (x.deaths - y.deaths));
      return this.end(ps.length > 1 && ps[0].kills === ps[1].kills && ps[0].deaths === ps[1].deaths ? '시간 종료 · 무승부' : `${ps[0]?.name || ''} 승리! (처치 ${ps[0]?.kills | 0})`);
    }
    const alive = [...this.P.values()].filter(p => p.alive);
    if (MODES[R.mode].teams) {
      const sum = t => alive.filter(p => p.team === t).reduce((s, p) => s + p.hp, 0);
      const a = sum('A'), b = sum('B');
      this.end(a === b ? '시간 종료 · 무승부' : `시간 종료 · ${a > b ? '코랄' : '스카이'} 팀 승리!`);
    } else {
      alive.sort((x, y) => y.hp - x.hp);
      this.end(alive.length > 1 && alive[0].hp === alive[1].hp ? '시간 종료 · 무승부' : `시간 종료 · ${alive[0]?.name || ''} 승리!`);
    }
  },
  end(title) {
    this.timers.forEach(clearTimeout); this.timers = []; clearInterval(this.dot);
    const rank = this.list().sort(this.room.respawn ? (a, b) => (b.kills - a.kills) || (a.deaths - b.deaths) : (a, b) => (b.alive - a.alive) || (b.hp - a.hp) || (b.kills - a.kills));
    this.phase('end', 0, { title, rank });
  },
  toLobby() { this.timers.forEach(clearTimeout); this.timers = []; this.P.forEach(p => { p.ready = false; p.hp = this.room.hp; p.alive = true; }); this.phase('lobby', 0); },
};

// 모든 참가자(방장 포함) 쪽 메시지 처리
const Client = {
  handle(d) {
    if (d.t === 'welcome') { S.myId = d.id; S.solo = false; S.phase = 'lobby'; renderLobby(); show('s-lobby'); }
    else if (d.t === 'state') {
      S.room = d.room; S.players = Array.isArray(d.players) ? d.players : [];
      if (S.phase === 'lobby') renderLobby();
      if (S.phase === 'loadout') renderLoadoutTimer();
    }
    else if (d.t === 'phase') onPhase(d);
    else if (d.t === 'feed') Game.feed(String(d.text || ''));
    else if (d.t === 'hurt' && d.id === S.myId) Game.hurt(+d.dmg || 0, String(d.by || ''));
    else if (d.t === 'status' && d.id === S.myId && d.kind === 'freeze') Game.freeze(+d.ms || 3000);
    else if (d.t === 'down') Game.down(d);
    else if (d.t === 'poses' && Array.isArray(d.l)) { const t = now(); for (const [id, p, yaw] of d.l) if (id !== S.myId && Array.isArray(p)) Link.poses.set(id, { p, yaw, t }); }
  },
};
const me = () => S.players.find(p => p.id === S.myId);

function onPhase(d) {
  S.phase = d.phase;
  if (d.phase === 'lobby') { Game.stop(); renderLobby(); show('s-lobby'); }
  else if (d.phase === 'loadout') openLoadout(d.ms);
  else if (d.phase === 'countdown') { if (!S.sentLoadout) sendLoadout(); Game.start('multi', d.ms); }
  else if (d.phase === 'play') Game.go(d.ms);
  else if (d.phase === 'end') { Game.stop(); showEnd(String(d.title || '경기 종료'), Array.isArray(d.rank) ? d.rank : []); }
}

function leaveAll() { Game.stop(); Net.reset(); S.phase = 'home'; S.room = null; S.players = []; S.solo = false; show('s-home'); }

// ---------- 대기실 ----------
function renderLobby() {
  const R = S.room; if (!R) return;
  $('#room-code').textContent = R.code || '-----'; drawQR(R.code);
  $('#lobby-mode').textContent = MODES[R.mode]?.name + ' 대기실';
  $('#pcount').textContent = `${S.players.length} / ${R.max}`;
  $('#rules').textContent = `경기 ${Math.round((R.time || MATCH_MS) / 60000)}분 · 체력 ${R.hp || MAX_HP} · ${R.respawn ? '20초 뒤 부활, 처치 수로 승부' : '부활 없음, 마지막 생존자 승리'}`;
  const teams = MODES[R.mode]?.teams;
  $('#team-pick').classList.toggle('hide', !teams);
  const m = me();
  if (m) document.querySelectorAll('#team-pick button').forEach(b => b.classList.toggle('on', b.dataset.team === m.team));
  $('#plist').innerHTML = S.players.map((p, i) => `<li><span class="dot" style="background:${hsvCss(p.col)}"></span><span class="nm">${esc(p.name)}${p.id === S.myId ? ' (나)' : ''}</span>${teams ? `<span class="tag ${p.team}">${p.team === 'A' ? '코랄' : '스카이'}</span>` : ''}${i === 0 ? '<span class="tag">방장</span>' : ''}</li>`).join('');
  $('#b-start').classList.toggle('hide', !Net.isHost);
  const n = S.players.length, teamsOk = !teams || new Set(S.players.map(p => p.team)).size > 1;
  $('#b-start').disabled = n < 2 || !teamsOk;
  $('#b-start').textContent = n < 2 ? `2명 이상 모이면 시작할 수 있어요 (지금 ${n}명)` : !teamsOk ? '두 팀 모두 한 명 이상 있어야 해요' : `경기 시작 (${n}명)`;
  $('#wait').classList.toggle('hide', Net.isHost);
  renderSwatches();
}
function renderSwatches() {
  $('#swatches').innerHTML = COLORS.map((c, i) => `<button data-i="${i}" style="background:${c.hex}" class="${S.col.n === c.n ? 'on' : ''}" aria-label="${c.n}" title="${c.n}"></button>`).join('');
}
$('#swatches').onclick = e => { const b = e.target.closest('[data-i]'); if (!b) return; setCol(COLORS[+b.dataset.i]); };
function setCol(c, cols = []) { S.col = { h: c.h, s: c.s, v: c.v, n: c.n }; S.cols = cols; store.set('col', S.col); store.set('cols', S.cols); renderSwatches(); Net.send({ t: 'profile', name: S.name, col: S.col, cols: S.cols }); }
$('#team-pick').onclick = e => { const b = e.target.closest('[data-team]'); if (b) Net.send({ t: 'team', team: b.dataset.team }); };
$('#b-start').onclick = () => Net.send({ t: 'start' });
$('#b-leave').onclick = () => leaveAll();
$('#b-copy').onclick = async () => { try { await navigator.clipboard.writeText(S.room.code); toast('방 코드를 복사했어요'); } catch { toast('복사하지 못했어요. 코드를 직접 알려 주세요'); } };

// 셀카 카메라로 옷 색 찍기
$('#b-shirt').onclick = async () => {
  const STEPS = ['정면에서 밝은 쪽을 보고', '몸을 조금 옆으로 돌리고', '그늘진 쪽(조명 반대)을 보고'];
  modal(`<h3 style="margin-top:0">옷 색 찍기 <span id="snap-n">1/3</span></h3><p class="hint" id="snap-h">노란 네모 안에 상의가 꽉 차게 맞춘 뒤, ${STEPS[0]} 찍어 주세요. 여러 조명에서 찍어 둘수록 경기 중에 정확하게 알아봐요.</p><div class="vw"><video id="sv" playsinline muted autoplay></video><div class="tgt"></div></div><button id="b-snap" class="pri wide">찍기</button><button id="b-mx" class="wide">닫기</button>`);
  const shots = [];
  let st = null;
  const stop = () => { st?.getTracks().forEach(t => t.stop()); closeModal(); };
  $('#b-mx').onclick = stop;
  try {
    st = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false });
    $('#sv').srcObject = st;
  } catch { $('#b-snap').disabled = true; $('#b-snap').textContent = '카메라를 쓸 수 없어요'; return; }
  $('#b-snap').onclick = () => {
    const v = $('#sv'); if (!v.videoWidth) return;
    // 화면은 좌우 반전이지만 영역이 가운데라 같은 자리
    const c = sampleRegion(v, v.videoWidth * .35, v.videoHeight * .55, v.videoWidth * .3, v.videoHeight * .25, frameGain(v));
    shots.push(c); buzz(15);
    if (shots.length < STEPS.length) { $('#snap-n').textContent = `${shots.length + 1}/${STEPS.length}`; $('#snap-h').textContent = `좋아요! 이번에는 ${STEPS[shots.length]} 찍어 주세요.`; return; }
    const near = COLORS.reduce((b, x) => colorDist(shots[0], x) < colorDist(shots[0], b) ? x : b, COLORS[0]);
    setCol({ ...shots[0], n: '찍은 색' }, shots);
    toast(`3장 등록했어요 (${near.n} 계열)`);
    stop();
  };
};
const smp = document.createElement('canvas'); smp.width = smp.height = 12;
const sctx = smp.getContext('2d', { willReadFrequently: true });
// 조명 색 보정: 화면 전체 평균이 회색이 되도록 (노란 전등, 파란 그늘 보정)
function frameGain(v) {
  const vw = v.videoWidth || v.width, vh = v.videoHeight || v.height; if (!vw) return null;
  sctx.drawImage(v, 0, 0, vw, vh, 0, 0, 12, 12);
  const d = sctx.getImageData(0, 0, 12, 12).data, a = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) { a[0] += d[i]; a[1] += d[i + 1]; a[2] += d[i + 2]; }
  const m = (a[0] + a[1] + a[2]) / 3;
  return a.map(x => clamp(m / Math.max(1, x), .8, 1.25));
}
function sampleRegion(v, x, y, w, h, gain) {
  sctx.drawImage(v, x, y, w, h, 0, 0, 12, 12);
  const d = sctx.getImageData(0, 0, 12, 12).data;
  // 밝기 중간값 근처 픽셀만 평균 (그림자/반사 제외)
  const px = [];
  for (let i = 0; i < d.length; i += 4) px.push([d[i], d[i + 1], d[i + 2], d[i] + d[i + 1] + d[i + 2]]);
  px.sort((a, b) => a[3] - b[3]);
  const mid = px.slice(px.length * .2 | 0, px.length * .8 | 0);
  const avg = [0, 1, 2].map(k => Math.min(255, mid.reduce((s, p) => s + p[k], 0) / mid.length * (gain ? gain[k] : 1)));
  return rgb2hsv(...avg);
}

// ---------- 무기 선택 ----------
let loEnd = 0, loTimer = null, gridCat = '전체';
function statRow(lbl, v) { return `<div class="st">${lbl}<i><u style="width:${Math.round(clamp(v, .04, 1) * 100)}%"></u></i></div>`; }
function wDps(w) { return w.fire === 'beam' ? w.dps : w.dmg * (w.rate || 60) / 60 * (w.fire === 'burst' ? .7 : 1); }
function wIcon(w) {
  const c = w.color;
  const sh = {
    근접: `<rect x="8" y="17" width="58" height="5" rx="2.5" fill="${c}"/><rect x="66" y="15" width="16" height="9" rx="2" fill="#c8d0d4"/>`,
    투척: `<path d="M45 6 L50 16 L60 19 L50 23 L45 33 L40 23 L30 19 L40 16Z" fill="${c}"/>`,
    활: `<path d="M30 4 Q58 19 30 35" fill="none" stroke="${c}" stroke-width="3"/><path d="M30 4 L30 35 M22 19 H70" stroke="#c8d0d4" stroke-width="1.5"/>`,
    특수: `<rect x="10" y="12" width="40" height="15" rx="4" fill="#c8d0d4"/><path d="M50 19 L84 10 L84 28Z" fill="${c}" opacity=".8"/>`,
  }[w.cat] || `<rect x="8" y="13" width="56" height="11" rx="3" fill="#c8d0d4"/><rect x="64" y="16" width="20" height="4" fill="${c}"/><rect x="20" y="22" width="8" height="12" rx="2" fill="#c8d0d4"/><rect x="34" y="22" width="5" height="9" fill="#9fb0b2"/>`;
  return `<svg class="ic" viewBox="0 0 90 39" aria-hidden="true">${sh}</svg>`;
}
const THUMB = {};
const thumbImg = w => THUMB[w.id] ? `<img alt="" src="${THUMB[w.id]}">` : `<img alt="" data-th="${w.id}" hidden>${wIcon(w)}`;
function fillThumbs(root) {
  const need = [...root.querySelectorAll('img[data-th]')].map(i => i.dataset.th);
  if (!need.length) return;
  const go = () => window.View3D.thumbs([...new Set(need)]).then(map => {
    Object.assign(THUMB, map);
    root.querySelectorAll('img[data-th]').forEach(i => { if (THUMB[i.dataset.th]) { i.src = THUMB[i.dataset.th]; i.hidden = false; i.removeAttribute('data-th'); i.nextElementSibling?.tagName === 'svg' && i.nextElementSibling.remove(); } });
  }).catch(() => { });
  if (window.View3D?.thumbs) go(); else addEventListener('view3d-ready', go, { once: true });
}
function cardHtml(w, sel, idx) {
  const dps = wDps(w);
  return `<button class="card ${sel ? 'on' : ''}" data-w="${w.id}" style="--c:${w.color}">${idx ? `<span class="no">${idx}</span>` : ''}<div class="th">${thumbImg(w)}</div><div class="bd"><b>${esc(w.name)}</b><span class="ct">${w.cat} · ${({ auto: '연사', semi: '단발', burst: '점사', charge: '충전', melee: '근접 · 컨트롤러', throw: '투척', beam: '지속 광선' })[w.fire]}</span>${statRow('화력', dps / 110)}${statRow('사거리', Math.log(w.range + 1) / Math.log(81))}${statRow('정확도', 1 - w.spread * 6)}<span class="ds">${esc(w.desc)}</span></div></button>`;
}
function renderGrid(gridSel, chipSel, pickable) {
  $(chipSel).innerHTML = CATS.map(c => `<button data-c="${c}" class="${c === gridCat ? 'on' : ''}">${c}</button>`).join('');
  $(gridSel).innerHTML = WEAPONS.filter(w => gridCat === '전체' || w.cat === gridCat).map(w => { const i = S.picks.indexOf(w.id); return cardHtml(w, pickable && i >= 0, pickable && i >= 0 ? i + 1 : 0); }).join('');
  $(chipSel).onclick = e => { const b = e.target.closest('[data-c]'); if (b) { gridCat = b.dataset.c; renderGrid(gridSel, chipSel, pickable); } };
  fillThumbs($(gridSel));
}
$('#lo-grid').onclick = e => {
  const b = e.target.closest('[data-w]'); if (!b || S.sentLoadout) return;
  const id = b.dataset.w, i = S.picks.indexOf(id);
  if (i >= 0) S.picks.splice(i, 1); else { if (S.picks.length >= 2) S.picks.shift(); S.picks.push(id); }
  store.set('picks', S.picks); renderLoadout();
};
function renderLoadout() {
  renderGrid('#lo-grid', '#chips', true);
  [0, 1].forEach(i => { const w = WMAP[S.picks[i]]; const el = $('#slot' + i); el.innerHTML = w ? `${thumbImg(w)}<div><small>${i + 1}번 무기</small>${esc(w.name)}</div>` : `<div><small>${i + 1}번 무기</small>비어 있음</div>`; el.style.setProperty('--c', w?.color || ''); el.classList.toggle('full', !!w); });
  fillThumbs($('.slots'));
  const b = $('#b-ready');
  if (S.sentLoadout) { b.disabled = true; b.textContent = '다른 참가자를 기다리는 중…'; }
  else { b.disabled = S.picks.length < 1; b.textContent = S.picks.length ? (S.solo ? '솔로 연습 시작' : '준비 완료') : '무기를 골라 주세요 (최대 2개)'; }
}
function openLoadout(ms) {
  S.sentLoadout = false;
  S.picks = store.get('picks', ['pulse', 'saber']).filter(id => WMAP[id]).slice(0, 2);
  gridCat = '전체';
  $('#b-lo-back').classList.toggle('hide', !S.solo);
  $('#xr-opt').classList.toggle('hide', false); $('#xr-on').checked = store.get('xr', true);
  const xs = () => { const v = window.View3D; $('#xr-st').textContent = `AR 상태: ${v ? v.xrWhy : '불러오는 중'}${v?.xrErr ? ' · 시작 실패: ' + v.xrErr : ''}`; $('#xr-on').disabled = !v?.xrOk; }; xs(); setTimeout(xs, 800);
  clearInterval(loTimer);
  loEnd = ms ? now() + ms : 0;
  renderLoadoutTimer();
  if (ms) loTimer = setInterval(renderLoadoutTimer, 250);
  renderLoadout(); show('s-loadout');
  if (!S.solo) Game.prepModel(); // 사람 인식 모델을 미리 불러오기
}
function renderLoadoutTimer() {
  const t = $('#lo-timer');
  if (!loEnd) { t.textContent = ''; return; }
  const left = Math.max(0, Math.ceil((loEnd - now()) / 1000));
  const ready = S.players.filter(p => p.ready).length;
  t.textContent = `${left}초 · 준비 ${ready}/${S.players.length}`;
  if (left <= 0) clearInterval(loTimer);
}
function sendLoadout() {
  if (!S.picks.length) S.picks = ['pulse', 'saber'];
  S.sentLoadout = true; Net.send({ t: 'loadout', w: S.picks }); renderLoadout();
}
$('#xr-on').onchange = e => store.set('xr', e.target.checked);
$('#b-ready').onclick = async () => {
  audio();
  if (S.solo) {
    const v = window.View3D;
    if (v?.xrOk && store.get('xr', true)) {
      // 안드로이드: 실제 공간 추적 AR
      const ok = await v.startXR(t => Game.frame(t), () => { if (Game.on) leaveAll(); });
      if (ok) { Game.start('solo', 3500); setTimeout(() => Game.go(0), 3500); return; }
      toast('AR을 시작하지 못했어요: ' + (v.xrErr || '알 수 없음') + '. 일반 모드로 시작해요', 5000);
    }
    await Game.askMotion(); Game.start('solo', 3500); setTimeout(() => Game.go(0), 3500);
  }
  else {
    // 멀티도 AR로: 버튼을 누른 이 순간에만 AR을 켤 수 있어요 (브라우저 규칙)
    const v = window.View3D;
    if (v?.xrOk && store.get('xr', true) && !V3w()?.xr) {
      const ok = await v.startXR(t => Game.frame(t), () => xrEnded());
      if (ok) {
        show('s-game'); $('#loading').classList.remove('hide'); $('#load-t').textContent = 'AR 준비 완료! 다른 플레이어를 기다리는 중…'; $('#load-p').style.width = '100%';
      } else toast('AR을 시작하지 못했어요: ' + (v.xrErr || '알 수 없음') + '. 일반 모드로 해요', 5000);
    }
    sendLoadout();
  }
};
// AR이 끝났을 때: 일부러 일반 모드로 바꾼 경우가 아니면 경기에서 나가요
let xrFallback = false;
function xrEnded() {
  if (xrFallback) { xrFallback = false; return; }
  if (Game.on) leaveAll();
  else if (S.phase === 'loadout') { $('#loading').classList.add('hide'); show('s-loadout'); }
}

// ---------- 결과 ----------
function showEnd(title, rank) {
  S.phase = 'end';
  $('#end-title').textContent = title;
  $('#end-sub').textContent = S.solo ? '' : MODES[S.room?.mode]?.name || '';
  $('#end-list').innerHTML = rank.map((p, i) => `<li><span class="tag">${i + 1}</span>${p.col ? `<span class="dot" style="background:${hsvCss(p.col)}"></span>` : ''}<span class="nm">${esc(p.name)}${p.id === S.myId ? ' (나)' : ''}</span><span class="tag">${esc(p.stat ?? (S.room?.respawn ? `처치 ${p.kills | 0} · 쓰러짐 ${p.deaths | 0}` : `처치 ${p.kills | 0} · 체력 ${Math.ceil(p.hp)}`))}</span></li>`).join('');
  $('#b-again').classList.toggle('hide', !S.solo && !Net.isHost);
  $('#b-again').textContent = S.solo ? '다시 도전' : '대기실로 돌아가기';
  show('s-end');
}
$('#b-again').onclick = () => { if (S.solo) openLoadout(0); else Net.send({ t: 'again' }); };
$('#b-home').onclick = () => leaveAll();

// ---------- 게임 엔진 ----------
const cv = $('#fx'), ctx = cv.getContext('2d'), video = $('#cam');
let W = 0, H = 0, DPR = 1;
function resize() { DPR = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight; cv.width = W * DPR; cv.height = H * DPR; ctx.setTransform(DPR, 0, 0, DPR, 0, 0); }
addEventListener('resize', resize); resize();

// ---------- 조준 (무기마다 다른 조준기) ----------
// z: 확대 배율, name: 버튼에 보이는 조준기 이름. 조준 판정 크기는 연사 속도로 정해져요(adsK)
const SIGHTS = {
  pulse: { z: 1.45, name: '레드 도트' }, burst: { z: 1.35, name: '홀로그램' }, heavy: { z: 1.5, name: '튜브 도트' },
  carbine: { z: 1.3, name: '오픈 리플렉스' }, scout: { z: 2.2, name: '2배율' }, smg: { z: 1.2, name: '미니 도트' },
  pistol: { z: 1.15, name: '3도트 가늠쇠' }, revolver: { z: 1.15, name: '골드 비드' }, shotgun: { z: 1.1, name: '비드 조준' },
  rail: { z: 6, name: '6배율 스코프' }, sniper: { z: 4, name: '4배율 스코프' }, minigun: { z: 1.15, name: '링 조준' },
  launcher: { z: 1.25, name: '탄도 조준' }, shuriken: { z: 1.2, name: '삼각 조준' }, kunai: { z: 1.25, name: '다이아 조준' },
  disc: { z: 1.2, name: '회전 조준' }, bow: { z: 1.5, name: '핀 조준' }, xbow: { z: 1.8, name: '석궁 스코프' },
  flame: { z: 1.05, name: '화염 범위' }, freeze: { z: 1.2, name: '냉기 조준' }, tesla: { z: 1.15, name: '전기 조준' },
};
// view3d가 쓰는 종류: 스코프처럼 화면을 확대해 덮는 조준기
const SIGHT_KIND = { sniper: 'scope', rail: 'scope', scout: 'acog', xbow: 'xbow' }; // 레일건도 저격총과 똑같은 확대 경로를 써요
// 연사가 빠를수록 조준점이 작아져 맞추기 어렵고, 느릴수록 넉넉해요 (화면 짧은 변 대비 반지름)
function adsK(w) {
  if (w.fire === 'beam') return { flame: .06, freeze: .03, tesla: .045 }[w.id] || .04;
  const r = w.fire === 'charge' ? 40 : w.rate || 300, u = clamp(Math.log(r / 60) / Math.log(1000 / 60), 0, 1);
  return .045 - u * .034;
}
const sightOf = w => w && w.fire !== 'melee' && SIGHTS[w.id] ? w.id : null;

const Game = {
  on: false, live: false, kind: null, stream: null, noCam: false, model: null, modelP: null,
  slots: [], slot: 0, trig: false, dev: 0, buffUntil: 0, frozenUntil: 0, hp: MAX_HP, dead: false,
  persons: [], aimInfo: null, fx: [], pend: [], drones: [], wave: 0, waveAt: 0, kills: 0, t0: 0, endAt: 0,
  yaw: 0, pitch: 0, gyro: false, raf: 0, last: 0, detBusy: false, banner: '', bannerUntil: 0,

  async askMotion() {
    try { if (window.DeviceOrientationEvent?.requestPermission) await DeviceOrientationEvent.requestPermission(); } catch { }
  },
  prepModel() {
    if (this.modelP) return this.modelP;
    this.modelP = (async () => {
      await loadScript('https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js');
      await loadScript('https://cdn.jsdelivr.net/npm/@tensorflow-models/coco-ssd@2.2.3/dist/coco-ssd.min.js');
      this.model = await cocoSsd.load({ base: 'lite_mobilenet_v2' });
      return this.model;
    })().catch(e => { this.modelP = null; throw e; });
    return this.modelP;
  },
  async camOn() {
    if (this.stream) return true;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      video.srcObject = this.stream; await video.play().catch(() => { });
      this.noCam = false; return true;
    } catch { this.noCam = true; return false; }
  },
  async start(kind, ms) {
    this.kind = kind; this.on = true; this.live = false; this.dead = false;
    this.hp = MAX_HP; this.dev = MODES[kind === 'solo' ? 'solo' : S.room.mode].device ? DEVICE_USES : 0;
    this.buffUntil = this.frozenUntil = 0; this.fx = []; this.pend = []; this.drones = []; this.persons = []; this.tracks = []; this.learn = {}; this.kills = 0; this.wave = 0;
    const picks = S.picks.length ? S.picks : ['pulse'];
    this.slots = picks.map(id => ({ w: WMAP[id], ammo: WMAP[id].mag || 0, reloadEnd: 0, last: 0, burst: 0, nextB: 0, held: 0, spin: 0 }));
    this.slot = 0; this.ads = false; $('#b-aim')?.classList.remove('on'); $('#xh').classList.remove('ads');
    $('#feed').innerHTML = '';
    $('#b-device').classList.toggle('hide', !this.dev);
    $('#ws1').classList.toggle('hide', this.slots.length < 2);
    $('#solo-row').classList.toggle('hide', kind !== 'solo'); $('#link-row').classList.toggle('hide', !(kind === 'multi' && V3w()?.xr)); $('.hpwrap').classList.toggle('hide', kind === 'solo');
    this.controls();
    show('s-game'); resize();
    this.setBanner('3', ms);
    const cd = now() + ms; this.cdEnd = cd;
    const ld = $('#loading');
    const camOk = V3w()?.xr ? true : await this.camOn();
    if (window.View3D) View3D.grabOn = kind === 'multi' && !!V3w()?.xr;
    if (kind === 'multi' && V3w()?.xr) { this.later(() => this.checkXRGrab(), 3500); if (!Link.cal) toast('위치 연동: 모두 같은 자리에서 같은 벽을 보고 \'기준점 맞추기\'를 눌러 주세요', 5000); }
    if (kind === 'multi') {
      if (!camOk) { ld.classList.remove('hide'); $('#load-t').textContent = '카메라를 켤 수 없어요. 브라우저 설정에서 카메라를 허용해 주세요. (상대를 맞히려면 카메라가 필요해요)'; }
      else if (!this.model) {
        ld.classList.remove('hide'); $('#load-t').textContent = '사람 인식 모델 불러오는 중…'; $('#load-p').style.width = '40%';
        try { await this.prepModel(); ld.classList.add('hide'); }
        catch { $('#load-t').textContent = '사람 인식 모델을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.'; }
      }
    } else { ld.classList.add('hide'); this.initSoloView(); }
    if (window.View3D) { View3D.start(kind); View3D.setWeapon(this.cur().w); }
    if (!this.raf && !V3w()?.xr) { this.last = now(); this.raf = requestAnimationFrame(t => this.frame(t)); }
    if (V3w()?.xr) this.last = now();
    if (kind === 'multi') this.detect();
  },
  go(ms) {
    this.live = true; this.t0 = now(); this.endAt = ms ? now() + ms : 0;
    if (this.kind === 'solo') { this.setBanner('자유 연습', 1800, '적 추가 버튼으로 드론을 불러보세요'); this.spawn('d', true); }
    else this.setBanner('시작!', 900);
  },
  later(fn, ms) { setTimeout(() => { if (this.on) fn(); }, ms); },
  // AR 중 카메라 영상을 못 받는 휴대폰이면 사람 인식이 안 되니 일반 모드로 바꿔요
  async checkXRGrab() {
    const v = V3w(); if (!v?.xr || v.grabOk !== false) return;
    toast('이 휴대폰은 AR 중에 상대를 인식할 수 없어서 일반 모드로 바꿔요', 5000);
    xrFallback = true; v.grabOn = false; v.endXR();
    await new Promise(res => setTimeout(res, 300));
    if (!this.on) return;
    await this.camOn(); v.start('multi'); v.setWeapon(this.cur().w);
    if (!this.raf) { this.last = now(); this.raf = requestAnimationFrame(t => this.frame(t)); }
  },
  stop() {
    this.on = false; this.live = false; this.trig = false; Link.reset(); $('#b-cal').textContent = '기준점 맞추기';
    cancelAnimationFrame(this.raf); this.raf = 0;
    window.View3D?.stop();
    this.stream?.getTracks().forEach(t => t.stop()); this.stream = null; video.srcObject = null;
    $('#loading').classList.add('hide');
  },
  setBanner(t, ms, sub = '') { this.banner = t; this.bannerSub = sub; this.bannerUntil = now() + ms; },
  feed(t) { const li = document.createElement('li'); li.textContent = t; const f = $('#feed'); f.prepend(li); while (f.children.length > 5) f.lastChild.remove(); setTimeout(() => li.remove(), 6000); },
  hurt(dmg, by) {
    if (this.kind === 'solo') { this.hp = Math.max(0, this.hp - dmg); if (this.hp <= 0) this.soloOver(false); }
    const v = $('#vig'); v.classList.remove('hit'); void v.offsetWidth; v.classList.add('hit'); setTimeout(() => v.classList.remove('hit'), 120);
    sfx('hurt'); buzz(dmg >= 30 ? [90, 40, 90] : dmg >= 10 ? 70 : 25);
  },
  down(d) {
    if (d.id === S.myId) { this.respawnAt = d.ms ? now() + (+d.ms) : 0; buzz([120, 60, 200]); }
    else if (d.by === S.myId) { this.float('처치!', '#ffd23d'); buzz([40, 30, 40]); }
  },
  freeze(ms) { this.frozenUntil = now() + ms; $('#vig').classList.add('frz'); setTimeout(() => { if (now() >= this.frozenUntil) $('#vig').classList.remove('frz'); }, ms + 20); },

  // ----- 사람 인식 (멀티) -----
  async detect() {
    if (!this.on || this.kind !== 'multi') return;
    const src = this.src();
    if (this.model && !this.detBusy && src) {
      this.detBusy = true;
      try {
        const snap = V3()?.snapCam(); // 영상을 잡은 순간의 휴대폰 방향
        this.srcEl = src; this.srcW = src.videoWidth || src.width; this.srcH = src.videoHeight || src.height;
        const pr = await this.model.detect(src, 6, .4);
        this.persons = pr.filter(p => p.class === 'person').map(p => ({ b: p.bbox, t: now() }));
        for (const p of this.persons) p.dist = this.personDist(p.b);
        this.track();
        this.tagWeapons(snap);
        const w = this.cur()?.w;
        const a = w && this.aimPerson(w);
        this.aimInfo = a ? { ...a, who: a.who || a.p?.who || this.identify(a.b) } : null;
      } catch { }
      this.detBusy = false;
    }
    setTimeout(() => this.detect(), 110);
  },
  // 사람 인식에 쓸 영상: AR 중이면 AR 카메라 영상, 아니면 카메라 영상
  src() {
    const v = V3w();
    if (v?.xr) return v.grab;
    return video.readyState >= 2 && video.videoWidth ? video : null;
  },
  // 거리: AR 깊이 정보 → 없으면 사람 상자 크기로 (서 있으면 키, 잘리거나 앉으면 어깨 폭)
  personDist(b) {
    const [x, y, bw, bh] = b, vw = this.srcW || W, vh = this.srcH || H, v = V3w();
    const d = v?.xr ? v.depthIn((x + bw * .3) / vw, (y + bh * .15) / vh, (x + bw * .7) / vw, (y + bh * .5) / vh) : null;
    if (d) return d;
    const m = this.vmap(), th = Math.tan(((v?.xr ? 64 : 64) / (v?.zoom || 1)) * Math.PI / 360), f = H / (2 * th);
    const cutB = y + bh >= vh - 3, cutT = y <= 3, tall = bh / Math.max(1, bw) > 1.9;
    if (!cutB && !cutT && tall) return clamp(1.7 * f / (bh * m.s), .5, 30);
    return clamp(.48 * f / (bw * m.s), .5, 30); // 어깨 폭 약 48cm
  },
  tagWeapons(snap) {
    const v3 = V3(); if (!v3 || !snap || Link.cal) return; // 위치 연동 중이면 Link.tick이 위치로 띄워요
    const m = this.vmap();
    for (const p of this.persons) {
      const who = p.who && S.players.find(q => q.id === p.who.id);
      if (!who || !who.alive || !who.wid || !WMAP[who.wid] || who.id === S.myId) continue;
      const [x, y, bw, bh] = p.b;
      if (y <= 3) continue; // 머리가 화면 위로 잘리면 위치를 알 수 없어요
      const cut = y + bh >= m.vh - 3; // 발이 잘리면 키로 거리를 재지 않고 어깨 폭으로 재요
      // 머리 꼭대기는 상자 위쪽에서 상자 높이의 1.5%쯤 아래
      const sx = (x + bw / 2) * m.s + m.ox, sy = (y + bh * .015) * m.s + m.oy;
      v3.tagWeapon(who.id, WMAP[who.wid], sx, sy, p.dist ? { d: p.dist } : cut ? { w: bw * m.s, wm: .45 } : { h: bh * m.s, hm: 1.7 }, snap);
    }
  },
  vmap() { const vw = this.srcW || video.videoWidth || W, vh = this.srcH || video.videoHeight || H, z = V3()?.zoom || 1, s0 = Math.max(W / vw, H / vh), s = s0 * z; return { s, ox: W / 2 - vw * s / 2, oy: H / 2 - vh * s / 2, vh }; },
  aimPerson(w) {
    const tp = w.fire === 'melee' ? V3()?.tipScreen?.() : null;
    const m = this.vmap(), cx = tp ? tp.x : W / 2, cy = tp ? tp.y : H / 2, tol = this.aimTol(w, 6);
    let best = null;
    for (const p of this.persons) {
      if (now() - p.t > 600) continue;
      const [x, y, bw, bh] = p.b, X = x * m.s + m.ox, Y = y * m.s + m.oy, BW = bw * m.s, BH = bh * m.s;
      if (cx >= X - tol && cx <= X + BW + tol && cy >= Y - tol && cy <= Y + BH + tol) {
        const dist = p.dist || this.personDist(p.b);
        if (!best || dist < best.dist) best = { b: p.b, dist, box: [X, Y, BW, BH], p };
      }
    }
    if (best && Link.cal) { // 위치 연동 중이면 상자 안에 위치가 찍히는 사람이 누구인지로 알아봐요 (옷 색보다 정확해요)
      const [X, Y, BW, BH] = best.box, v = V3w(); let bd = 1e9;
      for (const o of Link.others()) { const sc = v.toScreen(o.head[0], o.head[1] - .45, o.head[2]); if (sc.behind) continue; const dx = Math.max(0, Math.abs(sc.x - (X + BW / 2)) - BW / 2), dy = Math.max(0, Math.abs(sc.y - (Y + BH / 2)) - BH / 2), d = Math.hypot(dx, dy); if (d < BW * .6 && d < bd) { bd = d; best.who = o.who; } }
    }
    return best;
  },
  // ----- 상대 알아보기 -----
  // 상의 색(등록한 3장 + 경기 중 배운 색) + 하의 색(경기 중 배움)으로 점수를 매기고,
  // 프레임마다 같은 사람을 따라가며 투표해서 이름이 휙휙 바뀌지 않게 해요
  feats(b) {
    const src = this.srcEl || video, [x, y, bw, bh] = b, vh = this.srcH || video.videoHeight;
    const g = this._gain, top = sampleRegion(src, x + bw * .3, y + bh * .28, bw * .4, bh * .25, g);
    const bot = y + bh < vh - 3 ? sampleRegion(src, x + bw * .32, y + bh * .64, bw * .36, bh * .18, g) : null;
    return { top, bot };
  },
  score(f, p) {
    const L = this.learn[p.id] || { top: [], bot: [] };
    const refs = [p.col, ...(p.cols || []), ...L.top];
    let d = Math.min(...refs.map(c => colorDist(f.top, c)));
    if (f.bot && L.bot.length) d = d * .7 + Math.min(...L.bot.map(c => colorDist(f.bot, c))) * .3;
    return d;
  },
  track() {
    const others = S.players.filter(p => p.id !== S.myId && p.alive);
    const prev = this.tracks || [], used = new Set(), t = now();
    try { this._gain = frameGain(this.srcEl); } catch { this._gain = null; }
    this.tracks = this.persons.map(p => {
      let best = null, bi = 0;
      prev.forEach((q, i) => { if (used.has(i) || t - q.t > 1500) return; const o = iou(p.b, q.b); if (o > .25 && o > bi) { bi = o; best = i; } });
      const votes = best != null ? (used.add(best), { ...prev[best].votes }) : {};
      for (const k in votes) votes[k] *= .6;
      let f = null; try { f = this.feats(p.b); } catch { }
      const sc = f ? others.map(o => [o, this.score(f, o)]).sort((a, b) => a[1] - b[1]) : [];
      for (const [o, d] of sc) votes[o.id] = (votes[o.id] || 0) + Math.exp(-d * 4);
      const ranked = Object.entries(votes).filter(([id]) => others.some(o => o.id === id)).sort((a, b) => b[1] - a[1]);
      let who = null;
      if (others.length === 1) who = others[0];
      else if (ranked.length && (ranked.length === 1 || ranked[0][1] > ranked[1][1] * 1.35)) who = others.find(o => o.id === ranked[0][0]);
      // 확실할 때만 지금 모습(조명·하의)을 배워 둬요
      const sure = who && (others.length === 1 || (sc.length > 1 && sc[0][0] === who && sc[0][1] < .45 && sc[1][1] - sc[0][1] > .35));
      if (sure && f) this.learnFrom(who.id, f);
      p.who = who;
      return { b: p.b, votes, t };
    });
  },
  learnFrom(id, f) {
    const L = this.learn[id] ||= { top: [], bot: [], t: 0 };
    if (now() - L.t < 900) return; L.t = now();
    L.top.push(f.top); if (L.top.length > 6) L.top.shift();
    if (f.bot) { L.bot.push(f.bot); if (L.bot.length > 6) L.bot.shift(); }
  },
  identify(b) {
    const others = S.players.filter(p => p.id !== S.myId && p.alive);
    if (!others.length) return null; if (others.length === 1) return others[0];
    let f; try { f = this.feats(b); } catch { return null; }
    const sc = others.map(o => [o, this.score(f, o)]).sort((a, b) => a[1] - b[1]);
    return sc[0][1] < .75 && sc[1][1] - sc[0][1] > .15 ? sc[0][0] : null;
  },
  // 같은 편이면 맞히지 않아요
  isMate(p) { const m = me(); return !!(MODES[S.room?.mode]?.teams && m && p && p.team === m.team); },

  // ----- 솔로: 가상 공간 시점 -----
  initSoloView() {
    if (this._oriBound) return;
    this._oriBound = true;
    addEventListener('deviceorientation', e => {
      if (e.alpha == null && e.webkitCompassHeading == null) return;
      this.gyro = true;
      const yaw = e.webkitCompassHeading != null ? e.webkitCompassHeading : 360 - e.alpha;
      const pitch = clamp((e.beta || 90) - 90, -80, 80);
      this.yaw += wrap(yaw - this.yaw) * .35; this.yaw = (this.yaw + 360) % 360;
      this.pitch += (pitch - this.pitch) * .35;
    });
    let drag = null;
    cv.addEventListener('pointerdown', e => { if (!this.gyro) drag = { x: e.clientX, y: e.clientY, yaw: this.yaw, pitch: this.pitch }; });
    addEventListener('pointermove', e => { if (drag) { this.yaw = (drag.yaw - (e.clientX - drag.x) * .25 + 360) % 360; this.pitch = clamp(drag.pitch + (e.clientY - drag.y) * .2, -60, 60); } });
    addEventListener('pointerup', () => drag = null);
  },
  fov() { const vf = this.noCam ? 60 : 62, hf = 2 * Math.atan(Math.tan(vf * Math.PI / 360) * W / H) * 180 / Math.PI; return { vf, hf }; },
  proj(yaw, pitch, dist, size) {
    const v3 = V3(); if (v3) return v3.project(yaw, pitch, dist, size);
    const { vf, hf } = this.fov(), dy = wrap(yaw - this.yaw), dp = pitch - this.pitch;
    if (Math.abs(dy) > 85) return { x: 0, y: 0, r: 0, vis: false, dy };
    const R = Math.PI / 180;
    const x = W / 2 + Math.tan(dy * R) / Math.tan(hf / 2 * R) * W / 2;
    const y = H / 2 - Math.tan(dp * R) / Math.tan(vf / 2 * R) * H / 2;
    const r = size / dist / Math.tan(vf / 2 * R) * H / 2;
    return { x, y, r, vis: x > -r && x < W + r && y > -r && y < H + r, dy };
  },
  nextWave() {
    this.wave++;
    const plan = [null, ['d', 'd', 'd'], ['d', 'd', 'd', 'f', 'f'], ['d', 'd', 'f', 'f', 't', 'd', 'f'], ['f', 'f', 'f', 't', 't', 'd', 'd', 'f', 'd'], ['B', 'd', 'f', 'f', 'd']][this.wave];
    if (!plan) return this.soloOver(true);
    this.setBanner(this.wave === 5 ? '보스 출현!' : `${this.wave} 웨이브`, 1800, this.wave === 5 ? '거대한 모선을 쓰러뜨리세요' : '주변을 둘러보며 드론을 찾으세요');
    this.pendSpawn = plan.length;
    plan.forEach((k, i) => setTimeout(() => { this.pendSpawn--; if (this.on && this.live) this.spawn(k); }, 1200 + i * 700));
  },
  spawn(k, front) {
    const T = { d: { hp: 30, size: .45, spd: 14, dmg: 5, fi: 4200, c: '#ff5a47' }, f: { hp: 20, size: .35, spd: 30, dmg: 4, fi: 3200, c: '#ffd23d' }, t: { hp: 90, size: .7, spd: 8, dmg: 9, fi: 5200, c: '#e47aff' }, B: { hp: 700, size: 2.2, spd: 6, dmg: 12, fi: 2600, c: '#ff3d5e' } }[k];
    this.drones.push({ k, ...T, max: T.hp, yaw: (this.yaw + (front ? rnd(-35, 35) : rnd(-150, 150)) + 360) % 360, pitch: rnd(-5, 22), dist: k === 'B' ? 16 : rnd(7, 14), tDist: rnd(5, 12), vy: rnd(-1, 1) * T.spd, nextFire: now() + rnd(1500, T.fi), charge: 0, mode: 'shoot', frz: 0, burn: 0, dead: false, spin: rnd(0, 6) });
  },
  updDrones(dt, t) {
    for (const d of this.drones) {
      if (d.dead) continue;
      const slow = t < d.frz ? .3 : 1;
      if (t < d.burn && (d._bt || 0) < t) { d._bt = t + 500; this.dmgDrone(d, 3); }
      const mel = this.kind === 'solo' && this.cur()?.w.fire === 'melee';
      if (Math.random() < dt / 2500) d.vy = rnd(-1, 1) * d.spd * (mel ? .35 : 1);
      if (mel && d.k !== 'B' && d.mode !== 'ram' && d.tDist > 3.2) d.tDist = rnd(2.2, 3.2);
      if (!mel && d.tDist < 4 && d.mode !== 'ram') d.tDist = rnd(5, 12);
      d.yaw = (d.yaw + d.vy * slow * dt / 1000 + 360) % 360;
      d.pitch = clamp(d.pitch + Math.sin(t / 900 + d.spin) * dt / 400, -10, 30);
      d.dist += (d.tDist - d.dist) * Math.min(1, dt / 1200) * slow;
      d.spin += dt / 80;
      if (!d.charge && t >= d.nextFire) {
        d.mode = this.kind === 'solo' ? (d.k !== 'B' && Math.random() < .5 ? 'ram' : 'idle') : d.k !== 'B' && Math.random() < .35 ? 'ram' : 'shoot';
        d.charge = d.mode === 'idle' ? 0 : t + (d.mode === 'ram' ? 2600 : 1100) / slow;
        if (d.mode === 'idle') d.nextFire = t + d.fi * rnd(.6, 1.2);
        if (d.mode === 'ram') { d.tDist = 1.4; d.vy *= .2; }
      }
      if (d.charge && t >= d.charge) {
        d.charge = 0; d.nextFire = t + d.fi * rnd(.8, 1.3);
        if (d.mode === 'shoot') { V3()?.droneShot(d); this.hurt(d.dmg); }
        else if (d.mode === 'ram' && this.kind !== 'solo') this.hurt(d.dmg * 2);
        if (d.mode === 'ram') { d.tDist = rnd(6, 12); d.mode = 'shoot'; }
        if (d.k === 'B' && this.kind !== 'solo' && Math.random() < .5 && this.drones.filter(x => !x.dead).length < 6) this.spawn('f');
      }
    }
    if (this.live && this.wave && !this.pendSpawn && this.drones.length && this.drones.every(d => d.dead) && !this._waveWait) {
      this._waveWait = true; setTimeout(() => { this._waveWait = false; this.drones = []; if (this.on && this.live) this.nextWave(); }, 2200);
    }
  },
  aimDrone(w) {
    // 근접무기는 조준점에 딱 맞추지 않아도 화면 가운데 넓은 범위 안이면 베어져요
    const melee = w.fire === 'melee', v3 = V3();
    let best = null; const tol = melee ? Math.min(W, H) * .2 : this.aimTol(w, 4);
    const tp = melee && v3?.tipScreen ? v3.tipScreen() : null, ax = tp ? tp.x : W / 2, ay = tp ? tp.y : H / 2; // 근접무기는 무기 끝 위치로 맞춰요
    for (const d of this.drones) {
      if (d.dead) continue;
      const p = this.proj(d.yaw, d.pitch, d.dist, d.size);
      if (!p.vis) continue;
      const dist = v3?.distTo ? v3.distTo(d.yaw, d.pitch, d.dist) : d.dist; // AR에서는 걸어서 다가간 실제 거리
      if (Math.hypot(p.x - ax, p.y - ay) <= p.r + tol && (!best || dist < best.dist)) best = { d, dist, p };
    }
    return best;
  },
  dmgDrone(d, dmg) {
    if (d.dead) return;
    d.hp -= dmg;
    if (d.hp <= 0) { d.dead = true; this.kills++; sfx('boom'); V3()?.explode(d); const p = this.proj(d.yaw, d.pitch, d.dist, d.size); if (!V3()) this.fx.push({ k: 'boom', x: p.x, y: p.y, r: p.r, t: now(), life: 500, c: d.c, yaw: d.yaw, pitch: d.pitch, dist: d.dist }); }
  },
  soloOver(win) {
    if (!this.on) return;
    const sec = Math.round((now() - this.t0) / 1000);
    this.stop();
    const best = store.get('soloBest', 0), score = this.kills * 100 + (win ? 1000 : 0) + (win ? Math.max(0, 600 - sec) * 5 : 0);
    if (score > best) store.set('soloBest', score);
    showEnd(win ? '솔로 클리어!' : '쓰러졌어요', [{ name: S.name, id: S.myId, stat: `${win ? '보스 격파' : this.wave + ' 웨이브'} · 처치 ${this.kills} · ${sec}초` }, { name: '최고 점수', stat: `${Math.max(best, score)}점 (이번 ${score}점)` }]);
  },

  // ----- 무기 -----
  cur() { return this.slots[this.slot]; },
  canAct() { return this.on && this.live && !this.dead; },
  interval(w, t) { let i = 60000 / (w.rate || 60); if (t < this.buffUntil) i *= .6; if (t < this.frozenUntil) i *= 1.8; return i; },
  press() {
    this.trig = true; if (!this.canAct()) return;
    const s = this.cur(), w = s.w, t = now();
    if (s.reloadEnd) return;
    if (w.fire === 'charge') { if (s.ammo > 0 || t < this.buffUntil) s.held = t; else this.reload(); return; }
    if (w.fire === 'burst') { if (!s.burst && t - s.last >= w.cd && (s.ammo > 0 || t < this.buffUntil)) { s.burst = w.burst; s.nextB = t; } else if (s.ammo <= 0) this.reload(); return; }
    if (w.fire === 'auto' && !w.spin && t - s.last >= this.interval(w, t)) { if (s.ammo > 0 || t < this.buffUntil) this.shoot(s, t); else { sfx('empty'); this.reload(); } return; }
    if (['semi', 'throw', 'melee'].includes(w.fire) && t - s.last >= this.interval(w, t)) {
      if (w.fire === 'melee' || s.ammo > 0 || t < this.buffUntil) this.shoot(s, t); else { sfx('empty'); this.reload(); }
    }
  },
  release() {
    this.trig = false;
    const s = this.cur(); if (!s) return;
    if (s.w.fire === 'charge' && s.held) { const t = now(), need = s.w.charge * (t < this.frozenUntil ? 1.5 : 1) * (t < this.buffUntil ? .5 : 1); if (t - s.held >= need && this.canAct()) this.shoot(s, t); s.held = 0; }
  },
  reload() {
    const s = this.cur(), w = s?.w; if (!w?.mag || s.reloadEnd || s.ammo >= w.mag) return;
    s.reloadEnd = now() + w.reload * (now() < this.frozenUntil ? 1.5 : 1); s.held = 0; s.burst = 0; V3()?.reload(s.reloadEnd - now()); if (this.ads) this.setAds(false);
  },
  swap(i) { if (i === this.slot || !this.slots[i]) return; const s = this.cur(); s.held = 0; s.burst = 0; this.slot = i; this.setAds(false); V3()?.setWeapon(this.cur().w); this.controls(); if (this.kind === 'multi') Net.send({ t: 'wpn', id: this.cur().w.id }); },
  controls() { const m = this.cur()?.w.fire === 'melee'; $('#b-fire').classList.toggle('hide', m); $('#b-aim').classList.toggle('hide', m); $('#b-aim').textContent = m ? '조준' : '조준 · ' + SIGHTS[sightOf(this.cur().w)].name; $('#pad').classList.toggle('hide', !m); $('#b-sens').classList.toggle('hide', !m); },
  swingDir: 0,
  padSwing(dx) {
    if (!this.canAct()) return;
    const s = this.cur(), t = now(); if (s.w.fire !== 'melee' || t - s.last < this.interval(s.w, t)) return;
    this.swingDir = dx; this.shoot(s, t);
  },
  useDevice() {
    if (!this.dev || !this.canAct()) return;
    this.dev--; const t = now();
    this.slots.forEach(s => { s.ammo = s.w.mag || 0; s.reloadEnd = 0; s.spin = s.w.spin || 0; });
    this.buffUntil = t + DEVICE_MS; this.frozenUntil = 0; $('#vig').classList.remove('frz');
    sfx('device'); buzz(30); this.setBanner('쿨다운 장치', 900, '5초간 재장전 없이 빠르게');
  },
  tickWeapon(dt, t) {
    for (const s of this.slots) if (s.reloadEnd && t >= s.reloadEnd) { s.reloadEnd = 0; s.ammo = s.w.mag; }
    const s = this.cur(); if (!s) return; const w = s.w;
    const buff = t < this.buffUntil;
    this.beamOn = false;
    if (!this.canAct()) return;
    if (w.fire === 'auto') {
      if (this.trig) {
        if (w.spin) s.spin = Math.min(w.spin, s.spin + dt);
        if (!s.reloadEnd && (!w.spin || s.spin >= w.spin) && t - s.last >= this.interval(w, t)) {
          if (s.ammo > 0 || buff) this.shoot(s, t); else this.reload();
        }
      } else if (w.spin) s.spin = Math.max(0, s.spin - dt * 1.5);
    }
    if (w.fire === 'burst' && s.burst > 0 && t >= s.nextB) {
      if (s.ammo > 0 || buff) { this.shoot(s, t); s.burst--; s.nextB = t + 60000 / w.rate; } else s.burst = 0;
    }
    if (w.fire === 'beam' && this.trig && !s.reloadEnd) {
      if (s.ammo > 0 || buff) {
        this.beamOn = true;
        if (!buff) s.ammo = Math.max(0, s.ammo - w.drain * dt / 1000);
        if (t - s.last >= (t < this.frozenUntil ? 180 : 100)) { s.last = t; this.beamTick(w); }
      } else this.reload();
    }
    if (w.mag && s.ammo <= 0 && !s.reloadEnd && !buff && w.fire !== 'beam') this.reload();
  },
  spr(w) { return w.spread; },
  aimTol(w, pad) { return this.ads && sightOf(w) ? adsK(w) * Math.min(W, H) + 3 : this.spr(w) * Math.min(W, H) * 1.5 + pad; },
  setAds(on) {
    const k = sightOf(this.cur()?.w); on = !!on && !!k && this.on;
    this.ads = on; this.adsT = now();
    $('#b-aim').classList.toggle('on', on); $('#xh').classList.toggle('ads', on);
    V3()?.aim(on ? SIGHT_KIND[k] || k : null, on ? SIGHTS[k].z : 1);
    if (on) buzz(8);
    if (on && V3w()?.xr && SIGHT_KIND[k]) setTimeout(() => { const e = V3w()?.scopeErr; if (this.ads && e) toast('스코프 확대를 못 했어요: ' + e, 4000); }, 600);
  },
  blocked(dist) {
    const v = V3w(); if (!v?.xr) return 0;
    const d = v.surfaceD ? v.surfaceD() : v.depthIn(.48, .48, .52, .52);
    return d && d < dist - .5 && d < dist * .85 ? d : 0;
  },
  reach(w) { return w.fire === 'melee' && this.kind === 'solo' ? w.range * 1.5 : w.range; },
  target(w) { return this.kind === 'solo' ? this.aimDrone(w) : this.aimPerson(w) || this.aimPose(w); },
  // 위치 연동으로 맞히기: 조준선이 상대 몸(머리~다리)을 지나가는지 공간에서 직접 계산해요 (카메라가 사람을 못 찾아도 돼요)
  aimPose(w) {
    const v = V3w(), os = Link.others(); if (!os.length) return null;
    const c = v.camPose(), f = c.f, th = Math.tan((v.fov || 60) * Math.PI / 360), ang = Math.atan(this.aimTol(w, 6) / (H / 2) * th);
    let best = null;
    for (const o of os) {
      let hit = null;
      for (const dy of [0, -.35, -.75, -1.15]) { // 머리, 가슴, 허리, 다리
        const vx = o.head[0] - c.x, vy = o.head[1] + dy - c.y, vz = o.head[2] - c.z, al = vx * f[0] + vy * f[1] + vz * f[2]; if (al < .3) continue;
        const px = vx - f[0] * al, py = vy - f[1] * al, pz = vz - f[2] * al, perp = Math.hypot(px, py, pz);
        if (perp < (dy ? .24 : .14) + al * Math.tan(ang) && (!hit || al < hit)) hit = al;
      }
      if (hit && (!best || hit < best.dist)) best = { dist: hit, who: o.who, b: null, pose: true };
    }
    return best;
  },
  shoot(s, t) {
    this.lastShotT = now();
    const w = s.w; s.last = t;
    if (w.mag && t >= this.buffUntil) s.ammo = Math.max(0, s.ammo - 1);
    buzz(w.fire === 'melee' ? 35 : w.fire === 'charge' || w.dmg >= 40 ? 45 : w.fire === 'throw' ? 20 : 12);
    sfx(w.fire === 'melee' ? 'melee' : w.fire === 'throw' ? 'throw' : w.dmg >= 40 ? 'heavy' : 'shot');
    const tg = this.target(w);
    const inRange = tg && tg.dist <= this.reach(w);
    let dmg = w.dmg;
    if (w.falloff && tg) dmg = Math.round(dmg * (1 - clamp(tg.dist / w.range, 0, 1) * .6));
    const v = V3();
    // 장애물: AR 깊이 측정으로 조준점 바로 앞에 벽·물건이 있으면 막혀요 (던진 무기는 거기서 부딪혀요)
    // 드론은 가상 물체라 실제 벽 뒤에 떠 있을 수 있어요: 드론을 맞힐 때는 장애물 판정을 하지 않아요 (실제 사람과의 대전에서만)
    const wall = inRange && this.kind === 'solo' ? 0 : this.blocked(inRange ? tg.dist : w.fire === 'throw' ? Math.min(w.range, 12) : 40);
    const si = w.fire === 'throw' && V3w()?.xr ? V3w().surfaceInfo?.() : null, surf = si?.d; // 아무도 안 맞으면 실제 벽·바닥까지만 날아가요
    if (si && w.id === 'disc') this.float(surf ? `거리 ${surf.toFixed(1)}m · ${si.src}` : `거리 모름 · ${si.src}`, '#3dffc5');
    const reachD = wall || (inRange ? tg.dist : w.fire === 'throw' ? (surf ? clamp(surf, .8, w.range) : Math.min(w.range, w.id === 'disc' ? 4 : 8)) : 40);
    if (v) { if (w.fire === 'melee') v.melee(w, this.swingDir); else if (w.fire === 'throw') v.throwIt(w, reachD, reachD / w.speed * 1000); else v.fire(w, reachD); }
    if (w.id === 'disc') { const outMs = Math.max(250, reachD / w.speed * 1000); s.reloadEnd = now() + outMs * 2.1 + 120; } // 원반이 돌아와야 다시 던져요
    else if (v) { } // 3D 화면에서는 3D 총알만 (2D 선이 화면 구석에서 따로 나가지 않게)
    else if (w.fire === 'throw') this.fx.push({ k: 'proj', t, life: inRange ? tg.dist / w.speed * 1000 : 450, c: w.color, w: w.id });
    else if (w.fire !== 'melee') this.fx.push({ k: 'tracer', t, life: 110, c: w.color });
    if (v?.mark && !(inRange && !wall)) v.mark(w); // 아무도 안 맞았으면 실제 벽·바닥에 자국
    if (wall && inRange) { if (w.fire !== 'melee' && w.fire !== 'throw') V3()?.impact(wall, '#cfd8dc'); this.float('장애물에 막혔어요', '#cfd8dc'); return; }
    if (!inRange) { if (tg && w.fire === 'melee') this.float('너무 멀어요', '#fff'); else if (tg) this.float('사거리 밖', '#fff'); return; }
    const delay = w.fire === 'throw' ? tg.dist / w.speed * 1000 : 0;
    this.land(w, tg, dmg, delay);
  },
  beamTick(w) {
    const tg = this.target(w), hit = tg && tg.dist <= this.reach(w) && !this.blocked(tg.dist);
    V3()?.beamHit(hit ? tg.dist : 0); if (!hit) V3()?.markBeam?.(w);
    if (hit) this.land(w, tg, w.dps / 10, 0, true);
  },
  land(w, tg, dmg, delay, quiet) {
    if (this.kind === 'solo') {
      const go = () => { if (tg.d.dead) return; if (w.fire !== 'beam' && (!quiet || Math.random() < .3)) V3()?.impact(tg.d.dist, w.color); this.dmgDrone(tg.d, dmg); if (w.status === 'freeze') tg.d.frz = now() + 3000; if (w.status === 'burn') tg.d.burn = now() + 3000; this.hitMark(dmg, quiet); };
      delay ? setTimeout(go, delay) : go();
      return;
    }
    const who = tg.who || tg.p?.who || (tg.b ? this.identify(tg.b) : null);
    if (who && this.isMate(who)) { if (!quiet) this.float('같은 편이에요', '#34d1ff'); return; }
    if (!who) { if (!quiet && S.players.filter(p => p.id !== S.myId && p.alive).length > 1) this.float('누군지 식별 못 함', '#ffd23d'); return; }
    const go = () => { Net.send({ t: 'hit', target: who.id, dmg, w: w.id }); this.hitMark(dmg, quiet, who.name); };
    delay ? setTimeout(go, delay) : go();
  },
  hitMark(dmg, quiet, name) {
    this.fx.push({ k: 'hm', t: now(), life: 180 });
    if (!quiet) { sfx('hit'); buzz(15); this.float(`-${Math.round(dmg)}${name ? ' ' + name : ''}`, '#ff5a47'); }
  },
  float(text, c) { this.fx.push({ k: 'txt', t: now(), life: 800, text, c, x: W / 2 + rnd(-30, 30), y: H / 2 - 50 }); },

  // ----- 화면 그리기 -----
  frame(t) {
    if (!this.on) { this.raf = 0; return; }
    const dt = Math.min(60, t - this.last); this.last = t;
    const v3 = V3();
    if (v3) { if (v3.gyro) { this.yaw = v3.yaw; this.pitch = v3.pitch; this.gyro = true; } else v3.setLook(this.yaw, this.pitch); }
    this.tickWeapon(dt, t);
    if (this.kind === 'solo' && this.live) this.updDrones(dt, t);
    if (this.kind === 'multi' && this.live) {
      const m = me();
      if (m && !m.alive && !this.dead) { this.dead = true; this.trig = false; if (!S.room?.respawn) this.setBanner('탈락', 3000, '남은 경기를 관전하세요'); }
      if (m && m.alive && this.dead) { this.dead = false; this.respawnAt = 0; this.slots.forEach(s => { s.ammo = s.w.mag || 0; s.reloadEnd = 0; s.held = 0; s.burst = 0; }); this.frozenUntil = 0; $('#vig').classList.remove('frz'); this.setBanner('부활!', 1000); buzz([30, 40, 30]); }
      if (this.dead && this.respawnAt) { const n = Math.max(0, Math.ceil((this.respawnAt - t) / 1000)); this.banner = '쓰러졌어요'; this.bannerSub = `${n}초 뒤 부활`; this.bannerUntil = t + 200; }
    }
    if (this.endAt && this.kind === 'solo' && t > this.endAt) this.soloOver(false);
    if (v3) { v3.beam(this.beamOn, this.cur()?.w); if (this.kind === 'solo') v3.syncDrones(this.drones, t); v3.render(t); }
    Link.tick(t); this.draw(t); this.hud(t);
    if (!V3w()?.xr) this.raf = requestAnimationFrame(tt => this.frame(tt));
  },
  draw(t) {
    ctx.clearRect(0, 0, W, H);
    const v3 = V3();
    if (this.kind === 'solo' && this.noCam && !v3) this.drawArena();
    if (this.kind === 'solo') this.drawDrones(t, !!v3);
    if (this.kind === 'multi') {
      const m = this.vmap();
      for (const p of this.persons) {
        if (t - p.t > 600) continue;
        const [x, y, bw, bh] = p.b, X = x * m.s + m.ox, Y = y * m.s + m.oy, BW = bw * m.s, BH = bh * m.s, L = Math.min(BW, BH) * .18;
        const lock = this.aimInfo && this.aimInfo.b === p.b;
        ctx.strokeStyle = lock ? '#ff5a47' : '#ffffff88'; ctx.lineWidth = lock ? 3 : 2;
        ctx.beginPath();
        [[X, Y, 1, 1], [X + BW, Y, -1, 1], [X, Y + BH, 1, -1], [X + BW, Y + BH, -1, -1]].forEach(([a, b, sx, sy]) => { ctx.moveTo(a + sx * L, b); ctx.lineTo(a, b); ctx.lineTo(a, b + sy * L); });
        ctx.stroke();
        const who = !Link.cal && p.who && S.players.find(q => q.id === p.who.id); // 위치 연동 중이면 이름표는 아래에서 위치로 그려요
        if (who) {
          const team = MODES[S.room?.mode]?.teams, mine = team && who.team === me()?.team;
          const c = team ? (who.team === 'A' ? '#ff5a47' : '#34d1ff') : hsvCss(who.col);
          const bw = 92, bx = X + BW / 2 - bw / 2, by = Math.max(130, Y - 14);
          ctx.font = '700 15px "Noto Sans KR",sans-serif'; ctx.textAlign = 'center';
          const label = who.name + (mine ? ' (우리 팀)' : '');
          const tw = ctx.measureText(label).width + 16;
          ctx.fillStyle = '#000a'; ctx.fillRect(X + BW / 2 - tw / 2, by - 40, tw, 22);
          ctx.fillStyle = '#fff'; ctx.fillText(label, X + BW / 2, by - 24);
          ctx.fillStyle = '#000a'; ctx.fillRect(bx, by - 14, bw, 8);
          ctx.fillStyle = c; ctx.fillRect(bx + 1, by - 13, (bw - 2) * clamp(who.hp / (S.room?.hp || MAX_HP), 0, 1), 6);
        }
      }
      if (Link.cal) this.drawLinkTags();
    }
    const gx = W * .78, gy = H + 10;
    if (this.beamOn && !v3) {
      const w = this.cur().w; ctx.strokeStyle = w.color; ctx.lineWidth = w.id === 'flame' ? 18 : 6; ctx.globalAlpha = .75; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(gx, gy);
      for (let i = 1; i <= 8; i++) { const f = i / 8; ctx.lineTo(gx + (W / 2 - gx) * f + (w.id === 'tesla' ? rnd(-14, 14) : rnd(-3, 3)) * (1 - f * .5), gy + (H / 2 - gy) * f + rnd(-3, 3)); }
      ctx.stroke(); ctx.globalAlpha = 1;
      if (Math.random() < .3) sfx('beam');
    }
    this.fx = this.fx.filter(f => t - f.t < f.life);
    for (const f of this.fx) {
      const k = (t - f.t) / f.life;
      ctx.globalAlpha = 1 - k;
      if (f.k === 'tracer') { ctx.strokeStyle = f.c; ctx.lineWidth = 5 * (1 - k) + 1; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(W / 2, H / 2); ctx.stroke(); ctx.fillStyle = f.c; ctx.beginPath(); ctx.arc(W / 2, H / 2, 10 * (1 - k), 0, 7); ctx.fill(); }
      else if (f.k === 'slash') { ctx.strokeStyle = f.c; ctx.lineWidth = 14; ctx.lineCap = 'round'; ctx.beginPath(); const r = Math.min(W, H) * .32, a0 = f.dir > 0 ? -2.4 : -.7, a1 = f.dir > 0 ? -.7 : -2.4; ctx.arc(W / 2, H / 2 + r * .9, r, a0, a0 + (a1 - a0) * Math.min(1, k * 2.5), f.dir < 0); ctx.stroke(); }
      else if (f.k === 'proj') { ctx.globalAlpha = 1; const x = gx + (W / 2 - gx) * k, y = gy + (H / 2 - gy) * k, s = 22 * (1 - k * .7); ctx.save(); ctx.translate(x, y); ctx.rotate(t / 40); ctx.fillStyle = f.c; ctx.beginPath(); if (f.w === 'launcher') ctx.arc(0, 0, s * .7, 0, 7); else if (f.w === 'disc') { ctx.arc(0, 0, s * .8, 0, 7); } else for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, rr = i % 2 ? s * .3 : s; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } ctx.fill(); ctx.restore(); }
      else if (f.k === 'hm') { ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.beginPath(); [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([a, b]) => { ctx.moveTo(W / 2 + a * 10, H / 2 + b * 10); ctx.lineTo(W / 2 + a * 20, H / 2 + b * 20); }); ctx.stroke(); }
      else if (f.k === 'txt') { ctx.fillStyle = f.c; ctx.font = '700 18px "Noto Sans KR",sans-serif'; ctx.textAlign = 'center'; ctx.fillText(f.text, f.x, f.y - k * 40); }
      else if (f.k === 'boom') { const p = this.proj(f.yaw, f.pitch, f.dist, 1); if (p.vis) { ctx.fillStyle = f.c; ctx.beginPath(); ctx.arc(p.x, p.y, (f.r || 30) * (1 + k * 2), 0, 7); ctx.fill(); } }
      ctx.globalAlpha = 1;
    }
    if (this.ads) this.drawSight(t);
  },
  // 위치 연동 이름표: 상대 머리 위에 이름과 체력, 화면 밖이면 가장자리에 방향 화살표
  drawLinkTags() {
    const v = V3w(), c = v.camPose(), team = MODES[S.room?.mode]?.teams;
    for (const o of Link.others()) {
      const who = o.who, mine = team && who.team === me()?.team, col = team ? (who.team === 'A' ? '#ff5a47' : '#34d1ff') : hsvCss(who.col);
      const d = Math.hypot(o.head[0] - c.x, o.head[1] - c.y, o.head[2] - c.z), sc = v.toScreen(o.head[0], o.head[1] + .28, o.head[2]);
      ctx.font = '700 14px "Noto Sans KR",sans-serif'; ctx.textAlign = 'center';
      const label = `${who.name}${mine ? ' (우리 팀)' : ''} · ${d.toFixed(1)}m`;
      if (sc.vis) {
        const tw = ctx.measureText(label).width + 14, bw = 80, x = sc.x, y = Math.max(120, sc.y);
        ctx.fillStyle = '#000a'; ctx.fillRect(x - tw / 2, y - 34, tw, 20); ctx.fillStyle = '#fff'; ctx.fillText(label, x, y - 19);
        ctx.fillStyle = '#000a'; ctx.fillRect(x - bw / 2, y - 10, bw, 7); ctx.fillStyle = col; ctx.fillRect(x - bw / 2 + 1, y - 9, (bw - 2) * clamp(who.hp / (S.room?.hp || MAX_HP), 0, 1), 5);
        ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(x - 6, y); ctx.lineTo(x + 6, y); ctx.lineTo(x, y + 8); ctx.fill();
      } else { // 화면 밖: 가장자리 화살표
        const ax = sc.x - W / 2, ay = sc.y - H / 2, k = Math.min((W / 2 - 26) / Math.max(1, Math.abs(ax)), (H / 2 - 120) / Math.max(1, Math.abs(ay))), x = W / 2 + ax * k, y = H / 2 + ay * k, an = Math.atan2(ay, ax);
        ctx.save(); ctx.translate(x, y); ctx.rotate(an); ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-8, -10); ctx.lineTo(-8, 10); ctx.fill(); ctx.restore();
        ctx.font = '700 12px "Noto Sans KR",sans-serif'; ctx.fillStyle = '#fff'; ctx.fillText(who.name, clamp(x - Math.cos(an) * 26, 30, W - 30), y - Math.sin(an) * 22 + 4);
      }
    }
  },
  drawSight(t) {
    const w = this.cur()?.w, id = sightOf(w); if (!id) return;
    const a = Math.min(1, (t - this.adsT) / 160), cx = W / 2, cy = H / 2, m = Math.min(W, H), red = '#ff3b30', grn = '#5bff8a';
    const T = adsK(w) * m; // 이 원 안에 들어와야 맞아요: 연사가 빠를수록 작아요
    const fire = performance.now() - (this.lastShotT || 0), kickY = fire < 120 ? (1 - fire / 120) * 5 : 0; // 쏠 때 살짝 튀어요
    ctx.save(); ctx.globalAlpha = a; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const glowDot = (x, y, r, c) => { ctx.shadowColor = c; ctx.shadowBlur = 8; ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.shadowBlur = 0; };
    const glowLine = (c, lw, fn) => { ctx.shadowColor = c; ctx.shadowBlur = 6; ctx.strokeStyle = c; ctx.lineWidth = lw; ctx.beginPath(); fn(); ctx.stroke(); ctx.shadowBlur = 0; };
    const mask = (R, alpha) => { ctx.fillStyle = `rgba(0,0,0,${alpha})`; ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.moveTo(cx + R, cy); ctx.arc(cx, cy, R, 0, Math.PI * 2, true); ctx.closePath(); ctx.fill('evenodd'); };
    const lens = (R) => { ctx.fillStyle = 'rgba(120,200,255,.06)'; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.fill(); const lg = ctx.createLinearGradient(cx - R, cy - R, cx + R, cy + R); lg.addColorStop(0, 'rgba(255,255,255,.12)'); lg.addColorStop(.4, 'rgba(255,255,255,0)'); ctx.fillStyle = lg; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.fill(); };
    const body = '#16191b', body2 = '#2b3135';
    ctx.translate(0, kickY);
    if (id === 'sniper' || id === 'rail') {
      const R = m * .46; mask(R, 1);
      const g = ctx.createRadialGradient(cx, cy, R * .75, cx, cy, R); g.addColorStop(0, '#0000'); g.addColorStop(1, '#000d'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.fill();
      if (id === 'sniper') { // 밀도트 저격 십자선: 굵은 바깥 기둥 + 가는 안쪽 선 + 눈금 점
        ctx.strokeStyle = '#000'; ctx.lineWidth = 6; ctx.beginPath();
        [[-1, 0], [1, 0], [0, 1], [0, -1]].forEach(([dx, dy]) => { ctx.moveTo(cx + dx * R, cy + dy * R); ctx.lineTo(cx + dx * R * .42, cy + dy * R * .42); }); ctx.stroke();
        ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy); ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R); ctx.stroke();
        ctx.fillStyle = '#000'; for (let i = 1; i <= 4; i++) [[i, 0], [-i, 0], [0, i], [0, -i]].forEach(([dx, dy]) => { ctx.beginPath(); ctx.arc(cx + dx * R * .09, cy + dy * R * .09, 2.2, 0, 7); ctx.fill(); });
        glowDot(cx, cy, 2, red);
      } else { // 레일건: 전자식 조준경, 하늘색 원형 눈금과 충전 게이지
        ctx.strokeStyle = '#34d1ff'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx - T * 1.6, cy); ctx.moveTo(cx + T * 1.6, cy); ctx.lineTo(cx + R, cy); ctx.moveTo(cx, cy + T * 1.6); ctx.lineTo(cx, cy + R); ctx.stroke();
        for (let i = 0; i < 36; i++) { const an = i / 36 * Math.PI * 2, r0 = R * (i % 3 ? .62 : .58); ctx.beginPath(); ctx.moveTo(cx + Math.cos(an) * r0, cy + Math.sin(an) * r0); ctx.lineTo(cx + Math.cos(an) * R * .65, cy + Math.sin(an) * R * .65); ctx.stroke(); }
        const ck = clamp(this.chargeK || 0, 0, 1); glowLine('#34d1ff', 3, () => ctx.arc(cx, cy, R * .5, -Math.PI / 2, -Math.PI / 2 + ck * Math.PI * 2));
        glowLine('#b4f0ff', 1.5, () => ctx.arc(cx, cy, T, 0, 7)); glowDot(cx, cy, 1.6, '#b4f0ff');
      }
      if (V3w()?.xr) { const md = V3w().scopeMode; ctx.font = '700 12px "Noto Sans KR",sans-serif'; ctx.textAlign = 'center'; ctx.fillStyle = '#fffc'; ctx.fillText(`확대 방식: ${({ test: '자동', copy: '복사', direct: '직접', off: '끔' })[md] || md} · 화면 두 번 탭하면 바꿔요`, cx, cy + R + 22); ctx.font = '600 10px sans-serif'; ctx.fillStyle = '#fff8'; ctx.fillText(V3w().scopeDbg || '', cx, cy + R + 38); }
    } else if (id === 'scout' || id === 'xbow') {
      const R = m * (id === 'xbow' ? .3 : .34); mask(R, .92);
      ctx.strokeStyle = '#111'; ctx.lineWidth = 10; ctx.beginPath(); ctx.arc(cx, cy, R + 4, 0, 7); ctx.stroke();
      if (id === 'scout') { // 2배율 프리즘: 빨간 갈매기 + 아래 탄도 눈금
        ctx.strokeStyle = '#000c'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx - 14, cy); ctx.moveTo(cx + 14, cy); ctx.lineTo(cx + R, cy); ctx.moveTo(cx, cy + 16); ctx.lineTo(cx, cy + R); ctx.stroke();
        for (let i = 1; i <= 4; i++) { const y = cy + 16 + i * R * .14, hw = 10 - i * 1.6; ctx.beginPath(); ctx.moveTo(cx - hw, y); ctx.lineTo(cx + hw, y); ctx.stroke(); }
        glowLine(red, 2.5, () => { ctx.moveTo(cx - T * .9, cy + T * .9); ctx.lineTo(cx, cy); ctx.lineTo(cx + T * .9, cy + T * .9); });
      } else { // 석궁 스코프: 거리별로 겹친 갈매기 표시
        ctx.strokeStyle = '#000c'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(cx - R, cy); ctx.lineTo(cx - T * 1.4, cy); ctx.moveTo(cx + T * 1.4, cy); ctx.lineTo(cx + R, cy); ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy - T * 1.4); ctx.stroke();
        ctx.font = '700 10px sans-serif'; ctx.fillStyle = '#000c'; ctx.textAlign = 'left';
        [0, 1, 2, 3].forEach(i => { const y = cy + i * T * 1.3, hw = T * (1 - i * .15); ctx.strokeStyle = i ? '#000c' : red; ctx.lineWidth = i ? 1.5 : 2.2; ctx.beginPath(); ctx.moveTo(cx - hw, y + hw * .6); ctx.lineTo(cx, y); ctx.lineTo(cx + hw, y + hw * .6); ctx.stroke(); if (i) ctx.fillText((i * 10 + 10) + '', cx + hw + 4, y + 6); });
      }
    } else if (id === 'pulse' || id === 'heavy' || id === 'smg') {
      if (id === 'pulse') { // 소형 레드 도트
        const R = m * .075, mb = R + 4;
        ctx.fillStyle = body; ctx.beginPath(); ctx.moveTo(cx - R * .9, cy + mb - 2); ctx.lineTo(cx + R * .9, cy + mb - 2); ctx.lineTo(cx + R * 1.15, cy + mb + 16); ctx.lineTo(cx - R * 1.15, cy + mb + 16); ctx.fill();
        ctx.fillStyle = body2; ctx.fillRect(cx - R * 1.15, cy + mb + 12, R * 2.3, 4); lens(R);
        ctx.strokeStyle = '#1b1f22'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(cx, cy, R + 2.5, 0, 7); ctx.stroke();
        ctx.strokeStyle = '#4a5358'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(cx, cy, R + 5, 0, 7); ctx.stroke();
        ctx.fillStyle = '#1b1f22'; ctx.fillRect(cx + R + 3, cy - 5, 5, 10);
        glowDot(cx, cy, Math.max(1.4, T * .3), red);
      } else if (id === 'heavy') { // 긴 튜브형 도트: 두꺼운 원통 테두리, 초록 점
        const R = m * .09;
        ctx.strokeStyle = '#121517'; ctx.lineWidth = 12; ctx.beginPath(); ctx.arc(cx, cy, R + 6, 0, 7); ctx.stroke();
        ctx.strokeStyle = '#262c30'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(cx, cy, R + 1, 0, 7); ctx.stroke(); lens(R);
        ctx.fillStyle = '#121517'; ctx.fillRect(cx - R * .5, cy + R + 10, R, 18); ctx.fillRect(cx + R + 10, cy - 7, 8, 14); ctx.fillRect(cx - 7, cy - R - 18, 14, 8); // 받침, 다이얼
        glowDot(cx, cy, Math.max(1.6, T * .3), grn);
      } else { // SMG 미니 도트(RMR): 작고 각진 판, 점이 아주 작아요
        const w2 = m * .11, h2 = m * .08;
        ctx.fillStyle = body; ctx.beginPath(); ctx.moveTo(cx - w2, cy + h2); ctx.lineTo(cx - w2 * .8, cy - h2); ctx.lineTo(cx + w2 * .8, cy - h2); ctx.lineTo(cx + w2, cy + h2); ctx.lineTo(cx + w2, cy + h2 + 10); ctx.lineTo(cx - w2, cy + h2 + 10); ctx.closePath();
        ctx.moveTo(cx + w2 * .72, cy - h2 + 5); ctx.lineTo(cx - w2 * .72, cy - h2 + 5); ctx.lineTo(cx - w2 * .86, cy + h2 - 4); ctx.lineTo(cx + w2 * .86, cy + h2 - 4); ctx.closePath(); ctx.fill('evenodd');
        ctx.fillStyle = 'rgba(255,160,90,.06)'; ctx.fillRect(cx - w2 * .8, cy - h2 + 5, w2 * 1.6, h2 * 2 - 9);
        glowDot(cx, cy, Math.max(1.1, T * .28), '#ff4dff');
      }
    } else if (id === 'burst' || id === 'carbine' || id === 'minigun') {
      if (id === 'burst') { // 홀로그램: 네모 창 + 원과 점
        const w2 = m * .2, h2 = m * .14;
        ctx.fillStyle = 'rgba(120,200,255,.06)'; ctx.fillRect(cx - w2 / 2, cy - h2 / 2, w2, h2);
        ctx.strokeStyle = '#1b1f22'; ctx.lineWidth = 5; ctx.strokeRect(cx - w2 / 2 - 2.5, cy - h2 / 2 - 2.5, w2 + 5, h2 + 5);
        ctx.fillStyle = '#1b1f22'; ctx.beginPath(); ctx.moveTo(cx - w2 / 2 - 5, cy - h2 / 2 - 5); ctx.lineTo(cx - w2 / 2 + 4, cy - h2 / 2 - 12); ctx.lineTo(cx + w2 / 2 - 4, cy - h2 / 2 - 12); ctx.lineTo(cx + w2 / 2 + 5, cy - h2 / 2 - 5); ctx.fill();
        ctx.fillRect(cx - w2 / 2 - 5, cy + h2 / 2 + 2, w2 + 10, 18); ctx.fillStyle = body2; ctx.fillRect(cx - w2 / 2 - 5, cy + h2 / 2 + 16, w2 + 10, 4);
        glowLine(red, 1.5, () => { ctx.arc(cx, cy, T * 2.2, 0, 7); });
        glowLine(red, 1.5, () => [[0, -1], [0, 1], [-1, 0], [1, 0]].forEach(([dx, dy]) => { ctx.moveTo(cx + dx * T * 2.2, cy + dy * T * 2.2); ctx.lineTo(cx + dx * T * 2.9, cy + dy * T * 2.9); }));
        glowDot(cx, cy, Math.max(1.3, T * .25), red);
      } else if (id === 'carbine') { // 오픈 리플렉스: 기울어진 창 하나 + 갈매기
        const w2 = m * .12, h2 = m * .1;
        ctx.fillStyle = 'rgba(255,220,120,.07)'; ctx.beginPath(); ctx.moveTo(cx - w2, cy + h2); ctx.quadraticCurveTo(cx - w2, cy - h2 * 1.1, cx, cy - h2 * 1.15); ctx.quadraticCurveTo(cx + w2, cy - h2 * 1.1, cx + w2, cy + h2); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = '#1b1f22'; ctx.lineWidth = 4; ctx.stroke();
        ctx.fillStyle = body; ctx.fillRect(cx - w2 - 4, cy + h2, w2 * 2 + 8, 12); ctx.fillStyle = body2; ctx.fillRect(cx - w2 - 4, cy + h2 + 9, w2 * 2 + 8, 3);
        glowLine('#ffb020', 2, () => { ctx.moveTo(cx - T, cy + T * .8); ctx.lineTo(cx, cy); ctx.lineTo(cx + T, cy + T * .8); });
      } else { // 미니건: 굵은 링 + 아주 작은 점, 쏠 때 흔들려요
        const sh = fire < 200 ? (Math.random() - .5) * 3 : 0; ctx.translate(sh, sh);
        glowLine('#ffd23d', 2.5, () => ctx.arc(cx, cy, T * 3, 0, 7));
        glowLine('#ffd23d', 2, () => [0, 1, 2, 3].forEach(i => { const an = i * Math.PI / 2 + Math.PI / 4; ctx.moveTo(cx + Math.cos(an) * T * 3, cy + Math.sin(an) * T * 3); ctx.lineTo(cx + Math.cos(an) * T * 4, cy + Math.sin(an) * T * 4); }));
        glowDot(cx, cy, Math.max(1, T * .3), '#ffd23d');
      }
    } else if (id === 'pistol' || id === 'revolver' || id === 'shotgun') {
      // 실제 권총처럼 작은 가늠자(뒤) + 가늠쇠(앞). 앞 기둥 위끝이 조준점이에요
      const by = cy + 30; // 총 몸통 윗면
      if (id === 'pistol') { // 3도트: 뒤 가늠자 홈 양쪽에 점 2개, 앞 가늠쇠에 점 1개
        const gap = Math.max(5, T * 1.1), pw = Math.max(3, T * .8), rw = 15, rh = 12;
        ctx.fillStyle = body; ctx.fillRect(cx - gap - rw, cy + 2, rw, by - cy + rh - 2); ctx.fillRect(cx + gap, cy + 2, rw, by - cy + rh - 2);
        ctx.fillRect(cx - gap - rw - 8, by, (gap + rw + 8) * 2, rh);
        ctx.fillStyle = '#20262a'; ctx.fillRect(cx - pw / 2, cy, pw, by - cy);
        glowDot(cx, cy + 3, Math.max(1.2, pw * .32), grn); glowDot(cx - gap - rw / 2, cy + 6, 1.8, grn); glowDot(cx + gap + rw / 2, cy + 6, 1.8, grn);
      } else if (id === 'revolver') { // U자 홈 가늠자 + 금색 구슬 가늠쇠
        const gap = Math.max(6, T * 1.2), rw = 18, rh = 12, br = Math.max(2.2, T * .35);
        ctx.fillStyle = body; ctx.beginPath(); ctx.moveTo(cx - gap - rw, cy + 4); ctx.lineTo(cx - gap, cy + 4); ctx.arc(cx, cy + 4, gap, Math.PI, 0, true); ctx.lineTo(cx + gap + rw, cy + 4); ctx.lineTo(cx + gap + rw, by + rh); ctx.lineTo(cx - gap - rw, by + rh); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#20262a'; ctx.fillRect(cx - br * .5, cy + br, br, by - cy);
        const g2 = ctx.createRadialGradient(cx - br * .3, cy - br * .3, 0, cx, cy, br); g2.addColorStop(0, '#fff6c8'); g2.addColorStop(.5, '#e8b84a'); g2.addColorStop(1, '#8a6418'); ctx.fillStyle = g2; ctx.beginPath(); ctx.arc(cx, cy + br * .4, br, 0, 7); ctx.fill();
      } else { // 샷건: 총열 위 환기 리브 + 앞 구슬, 탄이 퍼지는 넓은 원
        ctx.fillStyle = body; ctx.beginPath(); ctx.moveTo(cx - 3, cy + 3); ctx.lineTo(cx + 3, cy + 3); ctx.lineTo(cx + 26, H); ctx.lineTo(cx - 26, H); ctx.fill();
        ctx.strokeStyle = '#2b3135'; ctx.lineWidth = 1; ctx.beginPath(); for (let i = 1; i < 10; i++) { const y = cy + 3 + i * i * 4.5, hw = 3 + (y - cy) * .045; ctx.moveTo(cx - hw, y); ctx.lineTo(cx + hw, y); } ctx.stroke();
        glowDot(cx, cy + 2, 3, '#ff9a3d');
        ctx.setLineDash([3, 5]); ctx.strokeStyle = '#ffffff55'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(cx, cy, T, 0, 7); ctx.stroke(); ctx.setLineDash([]);
      }
    } else if (id === 'launcher') { // 탄도 사다리
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(cx - 26, cy); ctx.lineTo(cx - T, cy); ctx.moveTo(cx + T, cy); ctx.lineTo(cx + 26, cy); ctx.moveTo(cx, cy + T); ctx.lineTo(cx, cy + m * .22); ctx.stroke();
      ctx.font = '700 11px "Noto Sans KR",sans-serif'; ctx.textAlign = 'left'; ctx.fillStyle = '#fff';
      [5, 10, 20, 30].forEach((d, i) => { const y = cy + (i + 1) * m * .05; ctx.beginPath(); ctx.moveTo(cx - 9 + i, y); ctx.lineTo(cx + 9 - i, y); ctx.stroke(); ctx.fillText(d + 'm', cx + 14, y + 4); });
      ctx.strokeStyle = w.color; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(cx, cy, T, 0, 7); ctx.stroke(); glowDot(cx, cy, 2, w.color);
    } else if (id === 'shuriken') { // 회전하는 삼각형
      ctx.translate(cx, cy); ctx.rotate(t / 900);
      glowLine(w.color, 1.8, () => { for (let i = 0; i <= 3; i++) { const an = -Math.PI / 2 + i * Math.PI * 2 / 3; ctx.lineTo(Math.cos(an) * T * 1.8, Math.sin(an) * T * 1.8); } });
      ctx.rotate(-t / 900); glowDot(0, 0, Math.max(1.4, T * .25), w.color);
    } else if (id === 'kunai') { // 세로로 긴 다이아몬드
      glowLine(w.color, 1.8, () => { ctx.moveTo(cx, cy - T * 2); ctx.lineTo(cx + T * .9, cy); ctx.lineTo(cx, cy + T * 2); ctx.lineTo(cx - T * .9, cy); ctx.closePath(); });
      glowLine(w.color, 1.2, () => { ctx.moveTo(cx, cy + T * 2.4); ctx.lineTo(cx, cy + T * 3.4); });
      glowDot(cx, cy, Math.max(1.4, T * .22), w.color);
    } else if (id === 'disc') { // 원과 돌아오는 화살표
      glowLine(w.color, 1.8, () => ctx.arc(cx, cy, T, .3, Math.PI * 2 - .3));
      const an = Math.PI * 2 - .3; ctx.fillStyle = w.color; ctx.beginPath(); ctx.moveTo(cx + Math.cos(an) * T + 5, cy + Math.sin(an) * T + 1); ctx.lineTo(cx + Math.cos(an) * T - 3, cy + Math.sin(an) * T - 6); ctx.lineTo(cx + Math.cos(an) * T - 3, cy + Math.sin(an) * T + 6); ctx.fill();
      glowDot(cx, cy, 2, w.color);
    } else if (id === 'bow') { // 핀 조준: 원형 핀 가드 + 거리별 색 핀
      ctx.strokeStyle = '#ddd'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(cx, cy + 16, 34, 0, 7); ctx.stroke();
      [['#5bff8a', 0], ['#ffd23d', 14], ['#ff5a47', 28]].forEach(([c, dy]) => { ctx.fillStyle = '#ddd8'; ctx.fillRect(cx + 4, cy + dy - 1, 30, 2); glowDot(cx, cy + dy, dy ? 2.5 : Math.max(2.5, T * .35), c); });
    } else if (id === 'flame') { // 화염 범위: 넓은 괄호 네 모서리
      const r = T; glowLine('#ff7a1a', 2.5, () => [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([dx, dy]) => { ctx.moveTo(cx + dx * r, cy + dy * r * .45); ctx.lineTo(cx + dx * r, cy + dy * r); ctx.lineTo(cx + dx * r * .55, cy + dy * r); }));
      ctx.fillStyle = '#ff7a1a33'; ctx.beginPath(); ctx.arc(cx, cy, 3, 0, 7); ctx.fill();
    } else if (id === 'freeze') { // 눈꽃
      glowLine('#8fe8ff', 1.6, () => { for (let i = 0; i < 6; i++) { const an = i * Math.PI / 3, c = Math.cos(an), s2 = Math.sin(an); ctx.moveTo(cx + c * T * .35, cy + s2 * T * .35); ctx.lineTo(cx + c * T * 1.6, cy + s2 * T * 1.6); const bx = cx + c * T * 1.1, by2 = cy + s2 * T * 1.1; [-1, 1].forEach(sg => { const a2 = an + sg * .6; ctx.moveTo(bx, by2); ctx.lineTo(bx + Math.cos(a2) * T * .4, by2 + Math.sin(a2) * T * .4); }); } });
      glowDot(cx, cy, 1.8, '#dffaff');
    } else if (id === 'tesla') { // 육각형 + 지지직 번쩍임
      glowLine('#c9a6ff', 1.8, () => { for (let i = 0; i <= 6; i++) { const an = i * Math.PI / 3 + Math.PI / 6; ctx.lineTo(cx + Math.cos(an) * T, cy + Math.sin(an) * T); } });
      if (Math.random() < .3) glowLine('#e9dcff', 1, () => { const an = Math.random() * 6.28; ctx.moveTo(cx + Math.cos(an) * T, cy + Math.sin(an) * T); ctx.lineTo(cx + Math.cos(an + .3) * T * 1.4, cy + Math.sin(an + .3) * T * 1.4); });
      glowDot(cx, cy, 1.8, '#c9a6ff');
    }
    ctx.restore();
  },
  drawArena() {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    const hz = H / 2 + Math.tan(this.pitch * Math.PI / 180) / Math.tan(31 * Math.PI / 180) * H / 2;
    g.addColorStop(0, '#0b1d24'); g.addColorStop(clamp(hz / H, 0, 1), '#16363b'); g.addColorStop(clamp(hz / H, 0, 1), '#101a1c'); g.addColorStop(1, '#0a0f10');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = '#2a3a3e'; ctx.lineWidth = 1; ctx.beginPath();
    for (let i = 1; i < 12; i++) { const y = hz + (H - hz) * (i * i) / 121; ctx.moveTo(0, y); ctx.lineTo(W, y); }
    for (let a = 0; a < 360; a += 15) { const p = this.proj(a, 0, 1, 1); if (p.vis || Math.abs(p.dy) < 80) { ctx.moveTo(p.x, hz); ctx.lineTo(W / 2 + (p.x - W / 2) * 6, H * 3); } }
    ctx.stroke();
    ctx.fillStyle = '#9fb0b2'; ctx.font = '700 14px sans-serif'; ctx.textAlign = 'center';
    [['북', 0], ['동', 90], ['남', 180], ['서', 270]].forEach(([n, a]) => { const p = this.proj(a, 0, 1, 1); if (p.vis) ctx.fillText(n, p.x, hz - 8); });
  },
  drawDrones(t, arrowsOnly) {
    for (const d of this.drones) {
      if (d.dead) continue;
      const p = this.proj(d.yaw, d.pitch, d.dist, d.size);
      if (arrowsOnly && p.vis) { if (d.hp < d.max) { const r = Math.max(8, p.r); ctx.fillStyle = '#0009'; ctx.fillRect(p.x - r, p.y - r - 14, r * 2, 5); ctx.fillStyle = d.c; ctx.fillRect(p.x - r, p.y - r - 14, r * 2 * d.hp / d.max, 5); } continue; }
      if (!p.vis) {
        // 화면 밖 드론 방향 표시
        const left = wrap(d.yaw - this.yaw) < 0, y = clamp(H / 2 - (d.pitch - this.pitch) * 6, 80, H - 200);
        ctx.fillStyle = d.charge ? '#ff2a2a' : d.c; ctx.beginPath();
        const x = left ? 14 : W - 14, s = left ? 1 : -1;
        ctx.moveTo(x, y); ctx.lineTo(x + s * 20, y - 13); ctx.lineTo(x + s * 20, y + 13); ctx.fill();
        continue;
      }
      const r = Math.max(6, p.r);
      ctx.save(); ctx.translate(p.x, p.y);
      if (d.charge) { ctx.fillStyle = '#ff2a2a'; ctx.globalAlpha = .25 + .25 * Math.sin(t / 60); ctx.beginPath(); ctx.arc(0, 0, r * 1.8, 0, 7); ctx.fill(); ctx.globalAlpha = 1; }
      if (d.k === 'B') {
        ctx.fillStyle = '#2a1420'; ctx.strokeStyle = d.c; ctx.lineWidth = Math.max(2, r * .06);
        ctx.beginPath(); for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3 + d.spin * .02; ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r * .6); } ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.fillStyle = d.charge ? '#fff' : d.c; ctx.beginPath(); ctx.arc(0, 0, r * .22, 0, 7); ctx.fill();
      } else {
        ctx.strokeStyle = '#c8d0d4'; ctx.lineWidth = Math.max(1.5, r * .08);
        ctx.beginPath(); ctx.moveTo(-r, -r * .2); ctx.lineTo(r, -r * .2); ctx.stroke();
        ctx.fillStyle = '#c8d0d455';
        [-1, 1].forEach(sx => { ctx.beginPath(); ctx.ellipse(sx * r, -r * .3, r * .5 * Math.abs(Math.sin(d.spin)), r * .1, 0, 0, 7); ctx.fill(); });
        ctx.fillStyle = '#1d2a2e'; ctx.beginPath(); ctx.arc(0, 0, r * .55, 0, 7); ctx.fill();
        ctx.fillStyle = d.charge ? '#fff' : d.c; ctx.beginPath(); ctx.arc(0, r * .05, r * .25, 0, 7); ctx.fill();
        if (t < d.frz) { ctx.strokeStyle = '#8fe8ff'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, r * .7, 0, 7); ctx.stroke(); }
        if (t < d.burn) { ctx.fillStyle = '#ff7a1a99'; ctx.beginPath(); ctx.arc(rnd(-r, r) * .4, -r * .5, r * .2, 0, 7); ctx.fill(); }
      }
      if (d.hp < d.max) { ctx.fillStyle = '#0009'; ctx.fillRect(-r, -r - 12, r * 2, 5); ctx.fillStyle = d.c; ctx.fillRect(-r, -r - 12, r * 2 * d.hp / d.max, 5); }
      ctx.restore();
    }
  },
  hud(t) {
    const hp = this.kind === 'solo' ? this.hp : (me()?.hp ?? MAX_HP), hmax = this.kind === 'solo' ? MAX_HP : (S.room?.hp || MAX_HP);
    $('#hp i').style.width = clamp(hp / hmax * 100, 0, 100) + '%'; const ht = String(Math.ceil(hp)); if ($('#hp-t').textContent !== ht) $('#hp-t').textContent = ht;
    let info;
    if (this.kind === 'solo') info = `솔로 연습 · 적 ${this.drones.filter(d => !d.dead).length} · 처치 ${this.kills}${this.gyro ? '' : ' · 화면을 끌어 둘러보기'}`;
    else {
      const alive = S.players.filter(p => p.alive), left = this.endAt ? Math.max(0, Math.ceil((this.endAt - t) / 1000)) : 0;
      const tm = this.endAt ? ` · ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : '';
      const m = me();
      info = S.room?.respawn ? `${MODES[S.room?.mode]?.name || ''} · 내 처치 ${m?.kills | 0} · 쓰러짐 ${m?.deaths | 0}${tm}` : `${MODES[S.room?.mode]?.name || ''} · 생존 ${alive.length}/${S.players.length}${tm}`;
    }
    if ($('#info').textContent !== info) $('#info').textContent = info;
    this.slots.forEach((s, i) => {
      const el = $('#ws' + i); el.classList.toggle('on', i === this.slot);
      const a = s.reloadEnd ? `재장전 ${Math.max(0, (s.reloadEnd - t) / 1000).toFixed(1)}초` : s.w.fire === 'melee' ? '근접' : s.w.fire === 'beam' ? `연료 ${Math.ceil(s.ammo)}%` : `${s.ammo} / ${s.w.mag}`;
      const txt = (t < this.buffUntil && s.w.mag ? '∞ ' : '') + a;
      if (el.querySelector('b').textContent !== s.w.name) el.querySelector('b').textContent = s.w.name;
      if (el.querySelector('span').textContent !== txt) el.querySelector('span').textContent = txt;
    });
    const dv = $('#b-device'); dv.classList.toggle('act', t < this.buffUntil); dv.disabled = !this.dev && t >= this.buffUntil; $('#dev-n').textContent = t < this.buffUntil ? ((this.buffUntil - t) / 1000).toFixed(1) + '초' : `${this.dev}회 남음`;
    const xh = $('#xh'), w = this.cur()?.w;
    let lockName = '';
    if (this.kind === 'multi' && this.aimInfo) lockName = this.aimInfo.who ? `${this.aimInfo.who.name} · ${this.aimInfo.dist.toFixed(1)}m` : `? · ${this.aimInfo.dist.toFixed(1)}m`;
    if (this.kind === 'solo' && w) { const a = this.aimDrone(w); if (a) lockName = `${a.d.k === 'B' ? '모선' : '드론'} · ${a.dist.toFixed(1)}m${a.dist > this.reach(w) ? ' (사거리 밖)' : ''}`; }
    xh.classList.toggle('lock', !!lockName); if ($('#xh-name').textContent !== lockName) $('#xh-name').textContent = lockName;
    const sc = w?.zoom ? 1.6 : 1; xh.style.transform = `scale(${sc})`;
    const s = this.cur(), ch = $('#charge');
    if (s?.held && w.fire === 'charge') { ch.style.display = 'block'; ch.firstChild.style.width = Math.min(100, (t - s.held) / (w.charge * (t < this.buffUntil ? .5 : 1)) * 100) + '%'; }
    else if (s?.w.spin && this.trig) { ch.style.display = 'block'; ch.firstChild.style.width = s.spin / s.w.spin * 100 + '%'; }
    else ch.style.display = 'none';
    this.chargeK = s?.held && w.fire === 'charge' ? Math.min(1, (t - s.held) / w.charge) : 0; const v3 = V3(); if (v3) { v3.charge(this.chargeK); v3.spin(s?.w.spin ? s.spin / s.w.spin : 0); }
    const bn = $('#banner');
    if (!this.live && this.cdEnd) { const n = Math.ceil((this.cdEnd - t) / 1000); this.banner = n > 0 ? String(n) : ''; this.bannerUntil = t + 100; this.bannerSub = ''; }
    const btxt = t < this.bannerUntil ? this.banner + '|' + (this.bannerSub || '') : '';
    if (bn.dataset.v !== btxt) { bn.dataset.v = btxt; bn.innerHTML = btxt ? `${esc(this.banner)}${this.bannerSub ? `<small>${esc(this.bannerSub)}</small>` : ''}` : ''; }
  },
};

// 조작
const fireBtn = $('#b-fire');
fireBtn.addEventListener('pointerdown', e => { e.preventDefault(); audio(); fireBtn.setPointerCapture?.(e.pointerId); fireBtn.classList.add('down'); Game.press(); });
['pointerup', 'pointercancel'].forEach(ev => fireBtn.addEventListener(ev, () => { fireBtn.classList.remove('down'); Game.release(); }));
fireBtn.addEventListener('contextmenu', e => e.preventDefault());
$('#ws0').onclick = () => Game.swap(0);
$('#ws1').onclick = () => Game.swap(1);
$('#b-reload').onclick = () => Game.reload();
$('#b-add').onclick = () => { if (Game.live && Game.drones.filter(d => !d.dead).length < 12) Game.spawn(['d', 'd', 'f', 't'][Math.floor(Math.random() * 4)], true); else if (Game.live) toast('적은 한 번에 12마리까지 불러올 수 있어요'); };
$('#b-boss').onclick = () => { if (!Game.live) return; if (Game.drones.some(d => !d.dead && d.k === 'B')) return toast('보스는 한 번에 하나만 불러올 수 있어요'); Game.spawn('B', true); };
{
  const pad = $('#pad'), knob = $('#pad-k'); let hist = [], id = null;
  const SENS = [['낮음', .8], ['보통', 1.2], ['높음', 1.6]]; let si = store.get('sens', 1);
  const sensBtn = $('#b-sens'); const showSens = () => sensBtn.textContent = `검 감도: ${SENS[si][0]}`; showSens();
  sensBtn.onclick = () => { si = (si + 1) % 3; store.set('sens', si); showSens(); };
  const at = e => { const r = pad.getBoundingClientRect(), R = r.width / 2; let x = (e.clientX - r.left - R) / R, y = (e.clientY - r.top - R) / R; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } return [x, y]; };
  pad.addEventListener('pointerdown', e => { e.preventDefault(); audio(); id = e.pointerId; pad.setPointerCapture?.(id); hist = []; move(e); });
  const move = e => {
    if (e.pointerId !== id) return;
    let [x, y] = at(e); const t = now();
    const l = Math.hypot(x, y), dz = .1; if (l < dz) { x = 0; y = 0; } else { const k = (l - dz) / (1 - dz) / l; x *= k; y *= k; } // 가운데 작은 떨림은 무시하되 끊김 없이
    knob.style.transform = `translate(${x * 120}%, ${y * 120}%)`;
    V3()?.pad(x, y, true, SENS[si][1]);
    hist.push([t, x, y]); while (hist.length && t - hist[0][0] > 120) hist.shift();
    const h = hist[0]; const dt = (t - h[0]) / 1000;
    if (dt > .03) { const sp = Math.hypot(x - h[1], y - h[2]) / dt; if (sp > 4.2 / SENS[si][1]) { Game.padSwing(x - h[1] || 1); hist = [[t, x, y]]; } }
  };
  pad.addEventListener('pointermove', move);
  const up = e => { if (e.pointerId !== id) return; id = null; knob.style.transform = ''; V3()?.pad(0, 0, false); };
  pad.addEventListener('pointerup', up); pad.addEventListener('pointercancel', up);
}
$('#b-device').onclick = () => Game.useDevice();
$('#b-cal').onclick = () => Link.calibrate();
{ // 스코프로 볼 때 화면을 두 번 탭하면 확대 방식을 바꿔요 (휴대폰마다 되는 방식이 달라요)
  let lastTap = 0;
  $('#s-game').addEventListener('pointerdown', e => {
    if (e.target.closest('button,#pad,.card') || !Game.ads || !V3w()?.xr || !SIGHT_KIND[sightOf(Game.cur()?.w)]) return;
    const t = now(); if (t - lastTap < 350) { const md = V3w().cycleScope(); toast('확대 방식: ' + ({ copy: '복사', direct: '직접', off: '끔(확대 없이 보기)' })[md], 1800); lastTap = 0; } else lastTap = t;
  });
}
$('#b-aim').onclick = () => Game.setAds(!Game.ads);
$('#b-quit').onclick = () => {
  modal(`<h3 style="margin-top:0">경기에서 나갈까요?</h3><p class="hint">${S.solo ? '이번 기록은 저장되지 않아요.' : Net.isHost ? '방장이 나가면 방이 닫혀요.' : '다시 들어올 수 없어요.'}</p><button id="q-yes" class="pri wide">나가기</button><button id="q-no" class="wide">계속하기</button>`);
  $('#q-yes').onclick = () => { closeModal(); leaveAll(); };
  $('#q-no').onclick = closeModal;
};
addEventListener('keydown', e => {
  if (!$('#s-game').classList.contains('on') || e.repeat) return;
  if (e.code === 'Space') { e.preventDefault(); Game.press(); }
  else if (e.key === 'r' || e.key === 'R') Game.reload();
  else if (e.key === '1') Game.swap(0); else if (e.key === '2') Game.swap(1);
  else if (e.key === 'q' || e.key === 'Q') Game.swap(Game.slot ? 0 : 1);
  else if (e.key === 'e' || e.key === 'E') Game.useDevice();
  else if (e.key === 'f' || e.key === 'F') Game.setAds(!Game.ads);
  else if (e.key === 'ArrowLeft') Game.yaw = (Game.yaw - 10 + 360) % 360;
  else if (e.key === 'ArrowRight') Game.yaw = (Game.yaw + 10) % 360;
});
addEventListener('keyup', e => { if (e.code === 'Space') Game.release(); });
window.PRZM = { Game, S, Link, Net };
addEventListener('error', e => { if (V3w()?.xr) toast('오류: ' + e.message, 6000); });
document.addEventListener('visibilitychange', () => { if (document.hidden) { Game.trig = false; } });
}
