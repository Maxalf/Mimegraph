/* Screens, board drawing and the online connection. */
(function () {
  'use strict';
  const E = window.Engine, $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const rid = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[b % 24]).join('');
  const PREFIX = 'mimeograph-v1-';
  // Rooms use the free public PeerJS server. To use your own, set window.MIMEO_PEER before this file.
  const PEER = window.MIMEO_PEER || {};
  const store = (s, k, v) => { try { if (v === undefined) return JSON.parse(s.getItem(k)); if (v === null) s.removeItem(k); else s.setItem(k, JSON.stringify(v)); } catch (e) { return null; } };
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

  let role = 'home', S = null, V = null, me = null;     // S: full state (host or one device). V: what I may see.
  let peer = null, code = null, link = null, conns = new Map(), tokens = {}, token = null, myName = '';
  let endAt = 0, studyEnd = 0, key = '', tries = 0, leaving = false;
  let localSetup = null, revealed = 0;

  // ---------- symbols
  const G = {
    draw: '<path d="M5 27l2-8L21 5l6 6-14 14z" fill="#fff" stroke="#1B1147" stroke-width="2.4" stroke-linejoin="round"/><path d="M17.5 8.5l6 6M5 27l4-1.200-2.800-2.800z" stroke="#1B1147" stroke-width="2.4" fill="#1B1147"/>',
    explain: '<path d="M4 6h24v15H16l-7 7v-7H4z" fill="#fff" stroke="#1B1147" stroke-width="2.4" stroke-linejoin="round"/><path d="M9 11.500h14M9 15.800h9" stroke="#1B1147" stroke-width="2.4" stroke-linecap="round"/>',
    act: '<path d="M10 28v-5L5 16.500c-1.500-2.200 1.200-4 2.800-2.200L10 17V6.500c0-2.600 3.600-2.600 3.600 0v-2c0-2.600 3.700-2.600 3.700 0v2c0-2.500 3.600-2.500 3.600 0V9c0-2.300 3.500-2.300 3.500 0v10c0 2-1.400 3-1.400 5v4z" fill="#fff" stroke="#1B1147" stroke-width="2.200" stroke-linejoin="round"/><path d="M13.600 6.500V14M17.300 6.500V14M20.900 8V14M10 24.500h13" stroke="#1B1147" stroke-width="2"/>'
  };
  const MODE = {
    draw: { verb: 'Draw', noun: 'Drawing', rule: 'Pencil only. No talking, gestures, letters or numbers. You may nod when part of a guess is right.' },
    explain: { verb: 'Explain', noun: 'Explaining', rule: 'Use words. Don’t say the term, any part of it, or a word made from it.' },
    act: { verb: 'Act', noun: 'Acting', rule: 'No talking or sounds, and no pointing at objects in the room. Your own body is fine.' }
  };
  const glyph = m => `<svg viewBox="0 0 32 32" aria-hidden="true">${G[m]}</svg>`;
  const sym = i => `<span class="sym" style="background:${E.COLORS[i].hex}">${glyph(E.COLORS[i].mode)}</span>`;
  const INKS = [['#1B1147', '#fff'], ['#C8242B', '#fff'], ['#12803C', '#fff'], ['#fff', '#1B1147']];
  const pawn = i => { const [f, l] = INKS[i];
    return `<svg viewBox="0 0 40 52"><ellipse cx="20" cy="47" rx="17" ry="4.500" fill="#1B1147" opacity=".28"/><path d="M14 4h12v8l-2 3c8 3 12 9 12 17v10c0 3-2 5-5 5H9c-3 0-5-2-5-5V32c0-8 4-14 12-17l-2-3z" fill="${f}" stroke="${i ? '#1B1147' : '#fff'}" stroke-width="2.200"/><rect x="12" y="2" width="16" height="7" rx="2" fill="${l}" stroke="#1B1147" stroke-width="2"/><text x="20" y="38" font-family="Bagel,sans-serif" font-size="17" text-anchor="middle" fill="${l}">${i + 1}</text></svg>`; };

  // ---------- board ring: any size, 48 spaces plus start and finish
  let geo = null, shown = [], hop = null;
  function geometry() {
    const b = $('#board'), W = b.clientWidth, T = Math.round(Math.max(34, Math.min(76, W * 0.072)));
    document.documentElement.style.setProperty('--T', T + 'px');
    const H = b.clientHeight, m = T / 2 + 5, r = T * 0.75, w = W - 2 * m - 2 * r, h = H - 2 * m - 2 * r, q = Math.PI * r / 2;
    const P = 2 * (w + h) + 4 * q;
    const at = d => {
      d = ((d % P) + P) % P;
      const x0 = m, y0 = m, x1 = W - m, y1 = H - m;
      const arc = (cx, cy, a) => ({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a), nx: Math.cos(a), ny: Math.sin(a) });
      if (d < w) return { x: x0 + r + d, y: y0, nx: 0, ny: -1 }; d -= w;
      if (d < q) return arc(x1 - r, y0 + r, -Math.PI / 2 + d / r); d -= q;
      if (d < h) return { x: x1, y: y0 + r + d, nx: 1, ny: 0 }; d -= h;
      if (d < q) return arc(x1 - r, y1 - r, d / r); d -= q;
      if (d < w) return { x: x1 - r - d, y: y1, nx: 0, ny: 1 }; d -= w;
      if (d < q) return arc(x0 + r, y1 - r, Math.PI / 2 + d / r); d -= q;
      if (d < h) return { x: x0, y: y1 - r - d, nx: -1, ny: 0 }; d -= h;
      return arc(x0 + r, y0 + r, Math.PI + d / r);
    };
    const END = 1.7, u = (P - 8) / (48 + 2 * END);
    const span = i => i === 0 ? [0, END * u] : i === 49 ? [(END + 48) * u, (2 * END + 48) * u] : [(END + i - 1) * u, (END + i) * u];
    return { W, H, T, at, span };
  }
  function tile(i, pad) {
    const { at, span, T } = geo, [a, b] = span(i), n = 7, o = [], k = [], hw = T / 2 - pad;
    for (let j = 0; j <= n; j++) {
      const p = at(a + pad + (b - a - 2 * pad) * j / n);
      o.push((p.x + p.nx * hw).toFixed(1) + ' ' + (p.y + p.ny * hw).toFixed(1));
      k.unshift((p.x - p.nx * hw).toFixed(1) + ' ' + (p.y - p.ny * hw).toFixed(1));
    }
    return 'M' + o.concat(k).join('L') + 'Z';
  }
  const mid = i => { const [a, b] = geo.span(i); return geo.at((a + b) / 2); };
  function drawRing() {
    geo = geometry();
    const { W, H, T, span } = geo, svg = $('#ring');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    let h = '';
    const s = Math.min(T, span(1)[1] - span(1)[0]) * 0.6;
    for (let i = 0; i <= 49; i++) {
      const c = E.colorAt(i), p = mid(i);
      h += `<path data-i="${i}" d="${tile(i, 1.2)}" fill="${c == null ? '#2E1F7A' : E.COLORS[c].hex}" stroke="#1B1147" stroke-width="${T > 45 ? 2 : 1.4}" stroke-linejoin="round"/>`;
      if (c == null) {
        const rot = i ? -90 : 0;
        h += `<text x="${p.x}" y="${p.y}" transform="rotate(${rot} ${p.x} ${p.y})" dy=".35em" text-anchor="middle" fill="#fff" font-family="Bagel,sans-serif" font-size="${T * 0.36}">${i ? 'FINISH' : 'START'}</text>`;
      } else h += `<svg x="${p.x - s / 2}" y="${p.y - s / 2}" width="${s}" height="${s}" viewBox="0 0 32 32">${G[E.COLORS[c].mode]}</svg>`;
    }
    svg.innerHTML = h + '<path id="now" fill="none" stroke="#1B1147" stroke-width="6" stroke-linejoin="round"/>';
    placePawns();
  }
  function placePawns() {
    if (!geo) return; // the board has not been measured yet; drawRing calls this again
    const box = $('#pawns'), ts = V && V.teams.length ? V.teams : null, n = ts ? ts.length : 4;
    if (shown.length !== n) shown = Array.from({ length: n }, (_, i) => (ts ? ts[i].pos : 0));
    while (box.children.length > n) box.lastChild.remove();
    while (box.children.length < n) box.insertAdjacentHTML('beforeend', `<div class="pawn">${pawn(box.children.length)}</div>`);
    const h = geo.T * 0.86, w = h * 40 / 52;
    shown.forEach((pos, i) => {
      const here = shown.map((p, j) => [p, j]).filter(x => x[0] === pos).map(x => x[1]);
      const p = mid(pos), k = here.indexOf(i) - (here.length - 1) / 2, sp = w * (here.length > 1 ? 0.62 : 0);
      const e = box.children[i];
      e.style.width = w + 'px'; e.style.height = h + 'px'; e.style.zIndex = i + 1;
      e.style.transform = `translate(${p.x - w / 2 + (pos === 49 ? 0 : k * sp)}px,${p.y - h * 0.6 + (pos === 49 ? k * sp : 0)}px)`;
    });
    const now = $('#now');
    if (now) now.setAttribute('d', ts && V.phase !== 'over' ? tile(shown[V.turn], 1) : '');
  }
  function walk() { // hop one space at a time towards the real position
    clearTimeout(hop);
    if (!V || !V.teams.length) return placePawns();
    const reset = V.round <= 1 && V.teams.every(t => t.pos === 0); // new game: put every piece back at once
    if (shown.length !== V.teams.length || calm || reset) { shown = V.teams.map(t => t.pos); return placePawns(); }
    const d = V.teams.map((t, i) => t.pos - shown[i]);
    let i = d.findIndex(x => x > 0); if (i < 0) i = d.findIndex(x => x < 0);
    if (i >= 0) { shown[i] += Math.sign(d[i]); placePawns(); hop = setTimeout(walk, 260); } else placePawns();
  }

  // ---------- small helpers
  let toastT;
  function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 3200); }
  let ac, sound = store(localStorage, 'mg-sound') !== false;
  function tone(notes) {
    if (!sound) return;
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)(); ac.resume();
      notes.forEach((f, i) => { const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + i * 0.13; o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(0.16, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3); o.connect(g).connect(ac.destination); o.start(t); o.stop(t + 0.32); });
    } catch (e) { /* no sound available */ }
  }
  const mine = () => V && V.players.find(p => p.id === me);
  const modeOf = () => (V.term == null ? null : E.COLORS[V.term].mode);
  const perfName = () => { const p = V.players.find(q => q.id === V.perf); return p ? p.name : V.teams[V.turn].name; };
  const teamLabel = i => (V.three || V.local ? V.teams[i].name : 'Team ' + V.teams[i].name);

  // ---------- drawing, stored as 0..1 coordinates so every screen shows the same picture
  let strokes = [];
  function applyInk(o) {
    if (!o) return false;
    if (o.op === 'c') strokes = [];
    else if (o.op === 'u') strokes.pop();
    else if ((o.op === 'b' || o.op === 'm') && Array.isArray(o.p) && o.p.length <= 400 && o.p.every(n => typeof n === 'number' && n >= -0.1 && n <= 1.1)) {
      if (o.op === 'b' || !strokes.length) { if (strokes.length > 1500) return false; strokes.push([]); }
      strokes[strokes.length - 1].push(...o.p);
    } else return false;
    paint(); return true;
  }
  function paint() {
    const c = $('#ink'); if (!c) return;
    const d = Math.min(2, devicePixelRatio || 1), w = Math.round(c.clientWidth * d), h = Math.round(c.clientHeight * d);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const x = c.getContext('2d'); x.clearRect(0, 0, w, h);
    x.strokeStyle = x.fillStyle = '#1B1147'; x.lineWidth = w * 0.0085; x.lineCap = x.lineJoin = 'round';
    for (const s of strokes) {
      x.beginPath(); x.moveTo(s[0] * w, s[1] * h);
      if (s.length === 2) x.lineTo(s[0] * w + 0.1, s[1] * h);
      for (let i = 2; i < s.length; i += 2) x.lineTo(s[i] * w, s[i + 1] * h);
      x.stroke();
    }
  }
  function sendInk(o) {
    applyInk(o);
    if (role === 'host') cast({ t: 'ink', o }); else if (role === 'guest') say({ t: 'ink', o });
  }
  function bindPen(c) {
    let on = false, buf = [], timer = null;
    const pt = e => { const r = c.getBoundingClientRect(); return [+((e.clientX - r.left) / r.width).toFixed(4), +((e.clientY - r.top) / r.height).toFixed(4)].map(n => Math.max(0, Math.min(1, n))); };
    const flush = () => { timer = null; while (buf.length) sendInk({ op: 'm', p: buf.splice(0, 300) }); };
    c.onpointerdown = e => { e.preventDefault(); flush(); on = true; try { c.setPointerCapture(e.pointerId); } catch (x) { /* fine */ } sendInk({ op: 'b', p: pt(e) }); };
    c.onpointermove = e => { if (!on) return; for (const q of (e.getCoalescedEvents && e.getCoalescedEvents().length ? e.getCoalescedEvents() : [e])) buf.push(...pt(q)); if (buf.length > 300) { clearTimeout(timer); flush(); } else if (!timer) timer = setTimeout(flush, 40); };
    c.onpointerup = c.onpointercancel = () => { on = false; clearTimeout(timer); flush(); };
  }

  // ---------- camera and microphone: the performer calls every other player directly
  let cam = null, calls = new Map(), remote = null;
  async function openCam(mode) {
    closeCam();
    if (!navigator.mediaDevices) return;
    const video = { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' };
    try { cam = await navigator.mediaDevices.getUserMedia({ video, audio: mode === 'explain' }); }
    catch (e) {
      if (mode === 'explain') try { cam = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch (x) { /* handled below */ }
    }
    if (!cam) toast(mode === 'act' ? 'No camera. Your team needs another way to see you.' : 'No microphone. You can type clues instead.');
  }
  function callAll() {
    if (!cam || !peer) return;
    for (const p of V.players) if (p.id !== me && p.on && p.peer && !calls.has(p.peer)) {
      const c = peer.call(p.peer, cam); if (c) calls.set(p.peer, c);
    }
  }
  function closeCam() {
    if (cam) cam.getTracks().forEach(t => t.stop());
    calls.forEach(c => c.close()); calls.clear(); cam = null;
  }
  function onCall(c) { // answering sends nothing back, and attach() only shows the current performer
    if (role !== 'host' && role !== 'guest') return c.close();
    c.on('stream', s => { remote = { peer: c.peer, s }; attach(); });
    c.answer();
  }
  function attach() {
    const v = $('#cam'); if (!v || !V) return;
    const p = V.players.find(q => q.id === V.perf);
    const s = V.perf === me ? cam : remote && p && remote.peer === p.peer ? remote.s : null;
    if (s && v.srcObject !== s) {
      v.srcObject = s; v.muted = V.perf === me;
      const play = v.play(); if (play) play.catch(() => { // the browser blocked sound: show the picture and offer a button
        if (v.srcObject !== s) return;
        v.muted = true; v.play().catch(() => {}); const b = $('#hear'); if (b) b.hidden = false;
      });
    }
    v.hidden = !(s && s.getVideoTracks().length);
    const ph = $('#ph'); if (ph) ph.hidden = !v.hidden;
    const m = $('#phm'); if (m && s && v.hidden) m.textContent = V.perf === me ? 'Your microphone is on.' : `${perfName()} is speaking.`;
  }

  // ---------- network
  const say = m => { if (link && link.open) link.send(m); else toast('Reconnecting. Try again in a moment.'); };
  const cast = (m, not) => conns.forEach((c, id) => { if (id !== not && c.open) c.send(m); });
  function send(a) {
    if (role === 'guest') return say({ t: 'act', a });
    if (E.act(S, me, a)) sync();
  }
  function sync() { // host and one-device play
    if (role === 'host') {
      conns.forEach((c, id) => { if (c.open) c.send({ t: 'view', me: id, v: E.view(S, id) }); });
      store(sessionStorage, 'mg-host', { code, S, tokens, me });
    } else store(localStorage, 'mg-local', S);
    store(localStorage, 'mg-seen', S.seen);
    take(E.view(S, me));
  }
  function take(v) {
    const old = V; V = v;
    endAt = performance.now() + v.left; studyEnd = performance.now() + v.study;
    if (!old || old.round !== v.round || v.phase === 'lobby') { strokes = role === 'guest' && !old ? strokes : []; revealed = 0; }
    if (v.phase !== 'perform') { remote = null; if (cam && !(v.phase === 'study' && v.perf === me)) closeCam(); }
    if (old && old.phase === 'perform' && (v.phase === 'result' || v.phase === 'over')) tone(v.outcome.type === 'correct' ? (v.phase === 'over' ? [523, 659, 784, 1047] : [523, 784]) : [220, 175]);
    if (old && v.phase === 'pick' && v.perf === me && old.round !== v.round && !v.local) tone([659]);
    render(); walk();
    if (v.phase === 'perform' && v.perf === me) callAll();
  }
  const net = m => { $('#net').textContent = m; };

  function host(c, saved) {
    role = 'host'; code = c; leaving = false; conns = new Map();
    if (saved) { S = saved.S; tokens = saved.tokens; me = saved.me; S.players.forEach(p => { p.on = p.id === me; }); }
    else {
      me = rid(8); tokens = {};
      S = E.newState({ host: me, seen: store(localStorage, 'mg-seen') || [] });
      E.join(S, me, myName, PREFIX + code);
    }
    net('Opening room…');
    let opened = false;
    const pr = peer = new Peer(PREFIX + code, PEER);
    pr.on('open', () => { opened = true; tries = 0; net('Room ' + code); history.replaceState(null, '', '#' + code); sync(); });
    pr.on('call', onCall);
    pr.on('connection', conn => {
      let id = null;
      conn.on('data', m => {
        if (role !== 'host' || peer !== pr || !m || typeof m !== 'object') return;
        conn.seen = Date.now();
        if (m.t === 'hello' && typeof m.token === 'string') {
          id = Object.hasOwn(tokens, m.token) && E.byId(S, tokens[m.token]) ? tokens[m.token] : rid(8);
          if (!E.join(S, id, m.name, conn.peer)) { conn.send({ t: 'full' }); id = null; return; }
          tokens[m.token] = id;
          const prev = conns.get(id); conns.set(id, conn); if (prev && prev !== conn) bye(prev, 'moved');
          if (strokes.length) conn.send({ t: 'strokes', s: strokes });
          return sync();
        }
        if (!id || conns.get(id) !== conn) return;
        if (m.t === 'act' && m.a && typeof m.a === 'object') { if (E.act(S, id, m.a)) sync(); }
        else if (m.t === 'ink' && S.phase === 'perform' && S.perf === id && modeOf() === 'draw') { if (applyInk(m.o)) cast(m, id); }
        else if (m.t === 'bye') { E.act(S, me, { k: 'kick', id }); conns.delete(id); sync(); }
      });
      const drop = () => { if (role === 'host' && peer === pr && id && conns.get(id) === conn) { conns.delete(id); const p = E.byId(S, id); if (p) { p.on = false; sync(); } } };
      conn.on('close', drop); conn.drop = drop;
    });
    pr.on('disconnected', () => again(pr));
    pr.on('error', e => {
      if (role !== 'host' || peer !== pr) return;
      if (opened) saved = { S, tokens, me }; // never lose a room that was already open
      if (e.type === 'unavailable-id') {
        pr.destroy();
        if (saved && tries >= 12) return net('Room ' + code + ' is already open in another tab.');
        if (saved && tries++ < 12) { net('Reopening room ' + code + '…'); return setTimeout(() => { if (role === 'host') host(code, saved); }, 3000); }
        if (!saved) return host(rid(5));
      }
      if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)) net('Can’t reach the room server. Retrying…');
      setTimeout(() => { if (role === 'host' && peer === pr && pr.destroyed) host(code, { S, tokens, me }); }, 3000);
    });
  }
  const again = pr => { if (!leaving) setTimeout(() => { if (peer === pr && !pr.destroyed && pr.disconnected) pr.reconnect(); }, 1500); };
  const bye = (c, t) => { if (c.open) c.send({ t }); setTimeout(() => c.close(), 500); };

  function guest(c) {
    role = 'guest'; code = c; leaving = false; V = null; tries = 0;
    token = (store(sessionStorage, 'mg-guest') || {}).token || rid(24);
    store(sessionStorage, 'mg-guest', { code, name: myName, token });
    history.replaceState(null, '', '#' + code);
    net('Joining ' + code + '…'); render(); dial();
  }
  function dial() {
    if (role !== 'guest') return;
    if (!peer || peer.destroyed) {
      const pr = peer = new Peer(PEER);
      pr.on('open', connect);
      pr.on('call', onCall);
      pr.on('disconnected', () => again(pr));
      pr.on('error', e => {
        if (role !== 'guest' || peer !== pr) return;
        if (e.type === 'peer-unavailable') {
          clearTimeout(slowT); noRoom();
        } else if (e.type !== 'webrtc') { net('Can’t reach the room server. Retrying…'); retry(); }
      });
    } else connect();
  }
  let retryT, slowT;
  function noRoom() {
    if (V || ++tries < 2) return retry();
    leave(true); toast('Couldn’t open that room. Check the code with your host.');
  }
  function retry() { clearTimeout(retryT); retryT = setTimeout(dial, 2500); }
  function connect() {
    if (link && link.open) return;
    const l = link = peer.connect(PREFIX + code, { reliable: true });
    if (!l) return retry();
    clearTimeout(slowT);
    const slow = slowT = setTimeout(() => { if (!l.open && link === l) { l.close(); net('Still connecting…'); noRoom(); } }, 12000);
    l.on('open', () => { clearTimeout(slow); if (link !== l) return l.close(); l.seen = Date.now(); l.send({ t: 'hello', token, name: myName }); });
    l.on('data', m => {
      if (link !== l || role !== 'guest') return; // late message after leaving
      l.seen = Date.now();
      if (m.t === 'view') { me = m.me; net('Room ' + code); tries = 0; take(m.v); }
      else if (m.t === 'ink') applyInk(m.o);
      else if (m.t === 'strokes') { strokes = m.s; paint(); }
      else if (m.t === 'full') { leave(true); toast('That room already has 16 players.'); }
      else if (m.t === 'out') { leave(true); toast('The host removed you from the room.'); }
      else if (m.t === 'moved') { leave(true); toast('You opened this room in another tab.'); }
      else if (m.t === 'closed') { leave(true); toast('The host closed the room.'); }
    });
    l.on('close', () => { clearTimeout(slow); if (link === l && !leaving && role === 'guest') { net('Connection lost. Reconnecting…'); retry(); } });
  }
  setInterval(() => { // heartbeat
    const now = Date.now();
    if (role === 'host') { cast({ t: 'ping' }); conns.forEach(c => { if (c.seen && now - c.seen > 20000) { c.close(); c.drop(); } }); }
    if (role === 'guest' && link && link.open) { link.send({ t: 'ping' }); if (now - link.seen > 20000) link.close(); }
  }, 5000);

  function leave(quiet) {
    leaving = true; closeCam(); clearTimeout(retryT); clearTimeout(slowT); clearTimeout(hop);
    if (role === 'guest' && link && link.open && !quiet) link.send({ t: 'bye' });
    if (role === 'host') { cast({ t: 'closed' }); conns = new Map(); }
    const p = peer; if (p) setTimeout(() => p.destroy(), 300);
    if (role !== 'local') { store(sessionStorage, 'mg-host', null); store(sessionStorage, 'mg-guest', null); }
    role = 'home'; S = V = peer = link = null; shown = []; key = ''; localSetup = null; strokes = []; remote = null;
    history.replaceState(null, '', location.pathname + location.search); net('');
    render(); placePawns();
  }

  // ---------- screens
  const opt = (list, cur) => list.map(([v, l]) => `<option value="${v}"${String(v) === String(cur) ? ' selected' : ''}>${l}</option>`).join('');
  const TIMES = [[30, '30 seconds'], [60, '1 minute'], [90, '90 seconds'], [120, '2 minutes']];
  const ADJ = [[2, 'Shortest (cards +2)'], [1, 'Shorter (cards +1)'], [0, 'Normal'], [-1, 'Longer (cards −1)'], [-2, 'Longest (cards −2)']];
  function settings(s, local, dis) {
    const d = dis ? ' disabled' : '';
    return `<div class="sets"><label class="f">Timer<select data-set="time"${d}>${opt(TIMES, s.time)}</select></label>
      <label class="f">Game length<select data-set="adj"${d}>${opt(ADJ, s.adj)}</select></label>` + (local ? '' :
      `<label class="f">Typed guesses<select data-set="exact"${d}>${opt([['relaxed', 'Relaxed'], ['strict', 'Exact']], s.exact)}</select></label>
      <label class="f">Camera and mic<select data-set="cam"${d}>${opt([[true, 'In the game'], [false, 'We’re on a call']], s.cam)}</select></label>`) + '</div>';
  }

  function home() {
    const hash = location.hash.slice(1).toUpperCase().replace(/[^A-Z]/g, ''), saved = store(localStorage, 'mg-local');
    return `<h1 class="title">Mimeograph</h1>
      <p class="sub">Draw it, say it or act it out. Get your team to guess before the sand runs out.</p>
      <div class="panel home">
        <div><h2>Play online</h2>
          <label class="f">Your name<input type="text" id="name" maxlength="18" autocomplete="nickname" value="${esc(store(localStorage, 'mg-name') || '')}"></label>
          <label class="f">Room code<input type="text" id="code" maxlength="5" autocomplete="off" placeholder="ABCDE" value="${esc(hash.slice(0, 5))}"></label>
          <div class="row"><button class="btn go" data-do="join">Join room</button><button class="btn alt" data-do="create">New room</button></div></div>
        <div><h2>Same room</h2><p>Share one phone, tablet or laptop and pass it to each performer.</p>
          <div class="row" style="margin-top:auto"><button class="btn" data-do="local">Set up teams</button>${saved && saved.phase !== 'over' ? '<button class="btn alt" data-do="resume">Resume game</button>' : ''}</div></div>
      </div>`;
  }
  function localForm() {
    const L = localSetup, n = L.mode === 'solo' ? 3 : +L.mode;
    return `<h2 class="who">Who’s playing?</h2><div class="panel">
      <label class="f">Teams<select id="lmode">${opt([[2, '2 teams'], [3, '3 teams'], [4, '4 teams'], ['solo', '3 players, no teams']], L.mode)}</select></label>
      <div class="sets">${Array.from({ length: n }, (_, i) => `<label class="f">${L.mode === 'solo' ? 'Player' : 'Team'} ${i + 1}<input type="text" class="tn" maxlength="18" value="${esc(L.names[i])}"></label>`).join('')}</div>
      ${settings(L.settings, true)}
      <div class="row"><button class="btn go" data-do="startLocal">Start game</button><button class="btn alt" data-do="back">Back</button></div></div>`;
  }
  function lobby() {
    const h = V.host === me, c = E.canStart(V), m = mine();
    let t = '';
    if (V.players.length !== 3) for (let i = 0; i < V.nTeams; i++) {
      const ps = E.members(V, i);
      t += `<div class="lteam${m && m.team === i ? ' me' : ''}"><div class="th">${pawn(i)}<span>${E.TEAM_NAMES[i]}</span></div><ul>${ps.map(pl).join('')}</ul>${m && m.team === i ? '' : `<button class="btn alt small" data-act='{"k":"team","team":${i}}'>Join team</button>`}</div>`;
    }
    function pl(p) { return `<li class="${p.on ? '' : 'off'}">${esc(p.name)}${p.id === me ? ' (you)' : ''}${h && p.id !== me ? ` <button class="x" data-act='{"k":"kick","id":"${p.id}"}'>remove</button>` : ''}</li>`; }
    return `<p class="note">Send this code or the link to your friends</p><div class="roomcode">${esc(code)}</div>
      <div class="row"><button class="btn small" data-do="copy">Copy link</button></div>
      <div class="panel">
        ${V.players.length === 3 ? `<div><b>Three players, no teams.</b> Everyone gets their own piece. A fourth player switches the room to teams.<ul>${V.players.map(pl).join('')}</ul></div>` : `<div class="lteams">${t}</div>`}
        ${h && V.players.length !== 3 ? `<label class="f">Number of teams<select id="nt">${opt([[2, '2'], [3, '3'], [4, '4']], V.nTeams)}</select></label>` : ''}
        ${settings(V.settings, false, !h)}
        ${h ? `<div class="row"><button class="btn go" data-act='{"k":"start"}'${c.ok ? '' : ' disabled'}>Start game</button><span>${c.ok ? '' : c.why}</span></div>` : '<p>Waiting for the host to start.</p>'}
      </div>`;
  }

  function cardHTML(pick) {
    return `<div class="card">${V.card.terms.map((t, i) => {
      const cls = `term${t.open && !V.three ? ' open' : ''}${V.term === i ? ' on' : V.term != null ? ' dim' : ''}`;
      return pick ? `<button class="${cls}" data-act='{"k":"choose","i":${i}}'>${sym(i)}<span>${esc(t.text)}</span></button>` : `<div class="${cls}">${sym(i)}<span>${esc(t.text)}</span></div>`;
    }).join('')}</div>`;
  }
  const isPerf = () => V.local || V.perf === me;
  const canGuess = () => { const m = mine(); return !V.local && m && m.team != null && m.id !== V.perf && (V.open || m.team === V.turn); };
  const isRival = () => { const m = mine(); return m && m.team != null && m.team !== V.turn; };

  function pickScreen() {
    const pos = V.teams[V.turn].pos, c = E.colorAt(pos), p = isPerf();
    const who = V.local ? esc(teamLabel(V.turn)) + ', you’re up' : p ? 'Your turn to perform' : `${esc(perfName())} is picking a card`;
    return `<h2 class="who">${who}</h2>
      <div class="top">${c == null ? '' : sym(c)}<p class="note">${c == null ? 'On the start space the performer can pick any term on the card.' : `The piece is on ${E.COLORS[c].name}: <b>${MODE[E.COLORS[c].mode].verb.toLowerCase()}</b> the ${E.COLORS[c].name} term.`}</p></div>
      <div class="decks">${[3, 4, 5].map((n, i) => { const v = Math.max(1, n + V.settings.adj); return `<button class="deck" data-act='{"k":"deck","n":${n}}'${p ? '' : ' disabled'} aria-label="Deck ${n}, ${['easy', 'medium', 'tricky'][i]}, move ${v}"><span class="back">${v}</span><span>${['Easy', 'Medium', 'Tricky'][i]}</span></button>`; }).join('')}</div>
      <p class="note">${p ? `Pick a deck. The number is how far ${V.three ? 'you' : 'your team'} will move.` : 'The number is how far a correct guess moves the piece.'}</p>`;
  }
  function studyScreen() {
    if (V.local && !revealed) return `<h2 class="who">For the performer only</h2><p class="note">${V.three ? 'Everyone else, look away.' : 'Teammates, look away.'}</p><button class="btn go" data-do="reveal">Show the card</button>`;
    if (!isPerf()) return `<h2 class="who">${esc(perfName())} is reading the card</h2><div class="top">${V.term == null ? '' : sym(V.term)}<p class="note">${V.term == null ? 'They can pick any of the six terms.' : V.open ? 'Open round: everyone can guess, so get ready.' : `${MODE[modeOf()].noun} comes next.`}</p></div>`;
    if (V.term == null) return `<h2 class="who">Pick any term</h2>${cardHTML(true)}<p class="note"><span class="red">Red</span> terms start an open round, where every team can guess.</p>`;
    const m = MODE[modeOf()];
    return `<div class="top"><h2 class="who">${m.verb} this</h2>${V.open ? '<span class="badge">Open round</span>' : ''}</div>${cardHTML(false)}
      <p class="note">${m.rule}</p>
      <p class="note">${V.open ? 'Keep the card to yourself. Everyone may guess.' : V.local ? 'Show the other teams the card, then start.' : 'The other teams see the term once you start.'}</p>
      <button class="btn go" data-do="begin">Start the timer <span id="study"></span></button>`;
  }
  const glass = `<svg class="glass" viewBox="0 0 42 62" aria-hidden="true"><defs><clipPath id="gt"><path d="M8 7h26v7c0 8-9 11-11 17h-4C17 25 8 22 8 14z"/></clipPath><clipPath id="gb"><path d="M19 31h4c2 6 11 9 11 17v7H8v-7c0-8 9-11 11-17z"/></clipPath></defs><path d="M8 7h26v7c0 8-9 11-11 17 2 6 11 9 11 17v7H8v-7c0-8 9-11 11-17C17 25 8 22 8 14z" fill="#fff"/><rect id="sandT" x="6" width="30" clip-path="url(#gt)" fill="#FF8A2B"/><rect id="sandB" x="6" width="30" clip-path="url(#gb)" fill="#FF8A2B"/><path id="drip" d="M21 30v24" stroke="#FF8A2B" stroke-width="2"/><path d="M8 7h26v7c0 8-9 11-11 17 2 6 11 9 11 17v7H8v-7c0-8 9-11 11-17C17 25 8 22 8 14z" fill="none" stroke="#1B1147" stroke-width="2.500"/><path d="M4 5h34M4 57h34" stroke="#1B1147" stroke-width="5" stroke-linecap="round"/></svg>`;
  function performScreen() {
    const md = modeOf(), p = isPerf(), m = MODE[md], g = canGuess();
    let main = '';
    if (md === 'draw') main = `<div class="screen"><canvas id="ink" class="${p ? 'pen' : ''}" aria-label="Drawing"></canvas></div>`;
    else if (V.local) main = `<div class="screen"><div class="ph">${sym(V.term)}<p>${m.rule}</p></div></div>`;
    else main = `<div class="screen"><video id="cam" playsinline autoplay hidden></video><div class="ph" id="ph">${sym(V.term)}<p id="phm">${V.settings.cam ? (p ? (cam ? 'Starting your camera…' : 'Your camera is off.') : `Waiting for ${esc(perfName())}’s camera or clues…`) : p ? 'Perform on your video call.' : `Watch ${esc(perfName())} on your video call.`}</p>${p && V.settings.cam ? `<button class="btn small" data-do="cam">Turn on ${md === 'act' ? 'camera' : 'camera and mic'}</button>` : ''}</div><button class="btn small" id="hear" data-do="hear" hidden>Turn on sound</button></div>`;
    const secret = V.local ? `<button class="btn alt small" data-do="peek" id="peek">Performer: show the term</button>`
      : V.card ? `<div class="secret">${p ? '' : '<small>Don’t give it away</small>'}${esc(V.card.terms[V.term].text)}</div>` : '';
    const ts = V.teams.map((t, i) => i).filter(i => !(V.three && i === V.turn));
    let act = '';
    if (md === 'draw' && p) act += `<button class="btn alt small" data-do="undo">Undo line</button><button class="btn alt small" data-do="wipe">Clear</button>`;
    if (p) {
      act += V.open ? ts.map(i => `<button class="btn go small" data-act='{"k":"correct","team":${i}}'>${esc(teamLabel(i))} got it</button>`).join('')
        : `<button class="btn go small" data-act='{"k":"correct","team":${V.turn}}'>They got it</button>`;
      act += `<button class="btn alt small" data-act='{"k":"pass"}'>Give up</button>`;
    }
    if (V.local || isRival()) act += `<button class="btn alt small" data-act='{"k":"foul"}'>Call a foul</button>`;
    const ask = g ? `<form class="ask" data-form="guess"><input type="text" maxlength="80" autocomplete="off" placeholder="Type your guess" aria-label="Your guess"><button class="btn">Guess</button></form>`
      : p && md === 'explain' && !V.local ? `<form class="ask" data-form="clue"><input type="text" maxlength="160" autocomplete="off" placeholder="Or type a clue" aria-label="Clue"><button class="btn">Send</button></form>` : '';
    return `<div class="top">${glass}<span class="secs" id="secs" role="timer"></span><h2 class="who">${V.local ? esc(teamLabel(V.turn)) : p ? 'You' : esc(perfName())}: ${m.noun.toLowerCase()}</h2>${V.open ? '<span class="badge">Open round</span>' : ''}</div>
      ${secret}${main}${V.local ? '' : '<ul class="feed" id="feed" aria-live="polite"></ul>'}${ask}${act ? `<div class="row">${act}</div>` : ''}`;
  }
  function resultScreen() {
    const o = V.outcome, t = V.card.terms[V.term], v = E.value(V), T = teamLabel(V.turn), over = V.phase === 'over';
    let h, mv = [];
    if (o.type === 'correct') {
      h = o.by ? `${esc(o.by)} got it!` : `${esc(teamLabel(o.team))} got it!`;
      if (V.three) mv = [`${teamLabel(o.team)} and ${T} each move ${v}`];
      else if (!V.open) mv = [`${T} moves ${v}`];
      else if (o.team === V.turn) mv = [`${T} moves 6`];
      else mv = [`${teamLabel(o.team)} moves 4`, `${T} moves 2`];
      V.bumped.forEach(i => mv.push(`${teamLabel(i)} is bumped back 1`));
    } else {
      h = { foul: `Foul${o.by ? ' called by ' + esc(o.by) : ''}`, timeout: 'Out of time', pass: 'No guess this time', none: 'Ruling changed: no point' }[o.type];
      mv = [`${T} stays put`];
    }
    if (over) h = V.winners.map(i => esc(teamLabel(i))).join(' and ') + (V.winners.length > 1 ? ' share the win!' : ' wins!');
    const boss = V.local || V.host === me, ts = V.teams.map((x, i) => i).filter(i => V.open ? !(V.three && i === V.turn) : i === V.turn);
    return `<h2 class="${over ? 'title' : 'who'}"${over ? ' style="font-size:clamp(32px,5.500vw,68px)"' : ''}>${h}</h2>
      <div class="secret"><small>The term was</small>${esc(t.text)}</div>
      ${strokes.length ? '<div class="screen" style="--used:560px"><canvas id="ink"></canvas></div>' : ''}
      <ul class="moves">${mv.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
      ${over ? (boss ? '<button class="btn go" data-act=\'{"k":"again"}\'>Play again</button>' : '<p class="note">The host can start another game.</p>')
        : boss || V.perf === me || isRival() ? '<button class="btn go" data-act=\'{"k":"next"}\'>Next turn</button>' : ''}
      ${boss ? `<details><summary>Change the ruling</summary><div class="row">${ts.map(i => `<button class="btn alt small" data-act='{"k":"rejudge","team":${i}}'>${esc(teamLabel(i))} guessed it</button>`).join('')}<button class="btn alt small" data-act='{"k":"rejudge","team":-1}'>Nobody did</button></div></details>` : ''}`;
  }

  function render() {
    const st = $('#stage');
    $('#bLeave').hidden = role === 'home';
    $('#table').className = V && V.teams.length ? '' : 'solo';
    let k, h;
    if (role === 'home') { k = 'home' + (localSetup ? localSetup.mode : ''); h = localSetup ? localForm : home; }
    else if (!V) { k = 'wait' + code; h = () => `<h2 class="who">${role === 'host' ? 'Opening your room…' : 'Joining room ' + esc(code) + '…'}</h2>`; }
    else if (V.phase === 'lobby') { k = 'lobby' + JSON.stringify([V.players, V.settings, V.nTeams]); h = lobby; }
    else {
      const m = mine();
      k = [V.phase, V.round, V.term, V.open, V.perf, revealed, m && m.team, V.phase === 'result' || V.phase === 'over' ? JSON.stringify(V.outcome) : ''].join('|');
      h = { pick: pickScreen, study: studyScreen, perform: performScreen, result: resultScreen, over: resultScreen }[V.phase];
    }
    if (k !== key) {
      key = k; st.innerHTML = h();
      const c = $('#ink'); if (c) { if (c.classList.contains('pen')) bindPen(c); requestAnimationFrame(paint); }
      const g = st.querySelector('[data-form] input'); if (g) g.focus({ preventScroll: true });
      if (role === 'home' && !localSetup) { const n = $('#name'); if (!n.value && innerWidth > 700) n.focus({ preventScroll: true }); }
    }
    attach(); feed(); side(); tick();
  }
  function feed() {
    const f = $('#feed'); if (!f) return;
    f.innerHTML = V.feed.slice(-7).map(x => `<li class="${x.clue ? 'clue' : x.ok ? 'ok' : ''}"><b>${esc(x.who)}:</b> ${esc(x.text)}</li>`).join('');
  }
  function side() {
    if (!V || !V.teams.length) { $('#side').innerHTML = ''; return; }
    const watch = V.players.filter(p => p.team == null);
    $('#side').innerHTML = V.teams.map((t, i) => {
      const ps = V.local ? [] : E.members(V, i);
      return `<div class="team${i === V.turn ? ' now' : ''}"><div class="th">${pawn(i)}<span>${esc(teamLabel(i))}</span></div>
        <div class="sp">${t.pos === 0 ? 'At the start' : t.pos >= 49 ? 'Finished' : `Space ${t.pos} of 48`}</div>
        ${ps.length && !V.three ? `<ul>${ps.map(p => `<li class="${p.id === V.perf && i === V.turn ? 'perf' : ''}${p.on ? '' : ' off'}">${esc(p.name)}${p.id === me ? ' (you)' : ''}${p.on ? '' : ' (away)'}</li>`).join('')}</ul>` : ps.some(p => !p.on) ? '<div class="sp">Away</div>' : ''}</div>`;
    }).join('') + (watch.length ? `<div class="sp">Watching: ${watch.map(p => esc(p.name)).join(', ')}</div>` : '') +
      ((V.local || V.host === me) && ['pick', 'study', 'perform'].includes(V.phase) ? '<div class="hostbox"><button class="x" data-act=\'{"k":"skip"}\'>Skip this turn</button></div>' : '');
  }

  // ---------- clock
  let lastBeep = -1;
  function tick() {
    if (!V) return;
    const now = performance.now();
    if (V.phase === 'perform') {
      const left = Math.max(0, endAt - now), s = Math.ceil(left / 1000), f = left / (V.settings.time * 1000), e = $('#secs');
      if (e) {
        if (e.textContent !== String(s)) e.textContent = s;
        e.classList.toggle('low', s <= 10);
        const a = $('#sandT'), b = $('#sandB');
        a.setAttribute('y', 31 - 22 * f); a.setAttribute('height', 22 * f); b.setAttribute('y', 55 - 20 * (1 - f)); b.setAttribute('height', 20 * (1 - f));
        $('#drip').style.display = left > 0 ? '' : 'none';
      }
      if (s <= 5 && s > 0 && s !== lastBeep) { lastBeep = s; tone([880]); }
      if (left <= 0 && S && Date.now() >= S.deadline) send({ k: 'timeout' });
    } else lastBeep = -1;
    if (V.phase === 'study') { const e = $('#study'); if (e) { const s = Math.ceil((studyEnd - now) / 1000); e.textContent = s > 0 ? `(${s})` : ''; } }
  }
  setInterval(tick, 200);

  // ---------- input
  const DO = {
    create() { if (name()) { tries = 0; host(rid(5)); render(); } },
    join() {
      const c = $('#code').value.toUpperCase().replace(/[^A-Z]/g, '');
      if (!name()) return;
      if (c.length !== 5) { toast('Room codes have 5 letters.'); $('#code').focus(); return; }
      guest(c);
    },
    local() { localSetup = { mode: '2', names: E.TEAM_NAMES.slice(), settings: { time: 60, adj: 0, exact: 'relaxed', cam: false } }; render(); },
    back() { localSetup = null; render(); },
    startLocal() {
      keepNames();
      const L = localSetup, solo = L.mode === 'solo', n = solo ? 3 : +L.mode;
      role = 'local'; me = null; key = '';
      S = E.newState({ local: true, three: solo, settings: L.settings, seen: store(localStorage, 'mg-seen') || [] });
      E.makeTeams(S, L.names.slice(0, n).map((x, i) => x.trim() || E.TEAM_NAMES[i]));
      E.beginTurn(S, 0); shown = []; sync();
    },
    resume() { S = store(localStorage, 'mg-local'); if (!S) return; role = 'local'; me = null; shown = []; sync(); },
    reveal() { revealed = 1; render(); },
    async begin(b) {
      b.disabled = true;
      if (!V.local && V.settings.cam && modeOf() !== 'draw') { b.textContent = 'Allow the camera to start'; const r = V.round; await openCam(modeOf()); if (!V || V.round !== r || V.phase !== 'study') return closeCam(); }
      send({ k: 'begin' }); setTimeout(() => { if (b.isConnected) { b.disabled = false; b.textContent = 'Start the timer'; } }, 3000);
    },
    peek(b) { const on = b.dataset.on; b.dataset.on = on ? '' : '1'; b.textContent = on ? 'Performer: show the term' : V.card.terms[V.term].text + ' (tap to hide)'; },
    undo() { sendInk({ op: 'u' }); }, wipe() { sendInk({ op: 'c' }); },
    hear() { const v = $('#cam'); if (v) { v.muted = false; v.play(); } $('#hear').hidden = true; },
    async cam(b) { b.disabled = true; const r = V.round; await openCam(modeOf()); b.disabled = false; if (!V || V.round !== r || V.phase !== 'perform') return closeCam(); callAll(); attach(); },
    async copy() {
      const u = location.origin + location.pathname + '#' + code;
      try { await navigator.clipboard.writeText(u); toast('Link copied.'); } catch (e) { prompt('Copy this link', u); }
    }
  };
  function name() {
    const n = $('#name').value.trim();
    if (!n) { toast('Add your name first.'); $('#name').focus(); return false; }
    myName = n; store(localStorage, 'mg-name', n); return true;
  }
  function keepNames() { document.querySelectorAll('.tn').forEach((e, i) => { localSetup.names[i] = e.value; }); }

  document.addEventListener('click', e => {
    const b = e.target.closest('[data-do],[data-act]'); if (!b || b.disabled) return;
    if (b.dataset.do) return DO[b.dataset.do](b);
    const a = JSON.parse(b.dataset.act);
    if (a.k === 'kick' && conns.get(a.id)) { bye(conns.get(a.id), 'out'); conns.delete(a.id); }
    send(a);
  });
  document.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.set) {
      const v = { time: Number, adj: Number, cam: x => x === 'true' }[t.dataset.set], val = v ? v(t.value) : t.value;
      if (localSetup && role === 'home') localSetup.settings[t.dataset.set] = val; else send({ k: 'set', key: t.dataset.set, v: val });
    } else if (t.id === 'nt') send({ k: 'nTeams', n: +t.value });
    else if (t.id === 'lmode') { keepNames(); localSetup.mode = t.value; render(); }
  });
  document.addEventListener('submit', e => {
    const f = e.target.dataset.form; if (!f) return;
    e.preventDefault();
    const i = e.target.querySelector('input'), text = i.value.trim(); if (!text) return;
    if (f === 'clue' && E.leaks(text, V.card.terms[V.term].text)) return toast('That clue gives away part of the term.');
    i.value = ''; send({ k: f, text });
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Enter' && (e.target.id === 'code' || e.target.id === 'name')) DO[$('#code').value ? 'join' : 'create']();
  });
  $('#bRules').onclick = () => $('#rules').showModal();
  $('#rules').onclick = e => { if (e.target === e.currentTarget) e.currentTarget.close(); };
  const lab = () => { $('#bSound').textContent = sound ? 'Sound on' : 'Sound off'; $('#bSound').setAttribute('aria-pressed', sound); };
  $('#bSound').onclick = () => { sound = !sound; store(localStorage, 'mg-sound', sound); lab(); }; lab();
  $('#bLeave').onclick = () => { if (role === 'local' || confirm(role === 'host' ? 'Close the room for everyone?' : 'Leave this room?')) leave(); };
  $('#modeKey').innerHTML = ['draw', 'explain', 'act'].map((m, i) => `<li><span class="pair">${sym(i * 2)}${sym(i * 2 + 1)}</span><span><b>${MODE[m].verb}.</b> ${MODE[m].rule}</span></li>`).join('');
  let lock = null;
  const awake = async () => { if (role === 'home' || !navigator.wakeLock || document.visibilityState !== 'visible' || (lock && !lock.released)) return; try { lock = await navigator.wakeLock.request('screen'); } catch (e) { /* not allowed */ } };
  document.addEventListener('visibilitychange', awake); document.addEventListener('click', awake);
  addEventListener('hashchange', () => { if (role === 'home' && !localSetup) { key = ''; render(); } });
  new ResizeObserver(() => { drawRing(); paint(); }).observe($('#board'));

  // ---------- start: go back into a running game after a reload
  const h = store(sessionStorage, 'mg-host'), g = store(sessionStorage, 'mg-guest'), hash = location.hash.slice(1).toUpperCase();
  if (h && h.S && (!hash || hash === h.code)) { host(h.code, h); render(); }
  else if (g && (!hash || hash === g.code)) { myName = g.name; guest(g.code); }
  else render();
})();
