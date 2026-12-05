/**
 * Beside: a direct call between two FloatGPT orbs on the same local network.
 * Discovery is a UDP broadcast. The ring and the WebRTC handshake travel over
 * one WebSocket between the two laptops. No public calling service is contacted.
 */
const dgram = require('dgram');
const http = require('http');
const os = require('os');
const crypto = require('crypto');
const { WebSocketServer, WebSocket } = require('ws');

const DISCOVERY_PORT = 47221;
const SIGNAL_PORT = 47222;
const MAGIC = 'beside1';
const STALE_MS = 8000;

function ipv4ToInt(ip) {
  const parts = String(ip || '').split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = ((value << 8) + octet) >>> 0;
  }
  return value;
}

function intToIpv4(value) {
  return [
    (value >>> 24) & 255,
    (value >>> 16) & 255,
    (value >>> 8) & 255,
    value & 255,
  ].join('.');
}

function broadcastAddress(ip, mask) {
  const host = ipv4ToInt(ip);
  const net = ipv4ToInt(mask);
  if (host == null || net == null) return null;
  return intToIpv4((host & net) | (~net >>> 0));
}

function isLocalCallAddress(ip, options = {}) {
  const value = ipv4ToInt(ip);
  if (value == null) return false;
  if (options.allowLoopback && value === 0x7f000001) return true;
  const a = value >>> 24;
  const b = (value >>> 16) & 255;
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 169 && b === 254) return true;
  return false;
}

function cleanName(value) {
  return String(value || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 32);
}

function makeCode() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

function normalizeCode(value) {
  const digits = String(value ?? '').replace(/\D/g, '');
  return digits.length === 6 ? digits : '';
}

function cleanId(value) {
  const id = String(value || '');
  if (!/^[a-zA-Z0-9-]{8,64}$/.test(id)) return '';
  return id;
}

function normalizeAddress(input) {
  const text = String(input || '').trim().replace(/^ws:\/\//i, '');
  const match = text.match(/^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?$/);
  if (!match) return null;
  if (match[2] && Number(match[2]) !== SIGNAL_PORT) return null;
  const ip = match[1];
  return ipv4ToInt(ip) == null ? null : ip;
}

function parseSignal(raw) {
  const text = typeof raw === 'string' ? raw : '';
  if (!text || text.length > 48000) return null;
  let msg;
  try {
    msg = JSON.parse(text);
  } catch {
    return null;
  }
  if (!msg || typeof msg.t !== 'string') return null;
  if (msg.t === 'ring') {
    const id = cleanId(msg.id);
    if (!id) return null;
    return { t: 'ring', id, name: cleanName(msg.name) || 'Float' };
  }
  if (msg.t === 'ready') return { t: 'ready', name: cleanName(msg.name) };
  if (msg.t === 'offer' || msg.t === 'answer') {
    if (typeof msg.sdp !== 'string' || msg.sdp.length > 32000 || !msg.sdp.startsWith('v=0')) return null;
    return { t: msg.t, sdp: msg.sdp };
  }
  if (msg.t === 'ice') {
    const candidate = msg.c;
    if (!candidate || typeof candidate.candidate !== 'string') return null;
    if (candidate.candidate.length < 10 || candidate.candidate.length > 2000) return null;
    if (!candidate.candidate.startsWith('candidate:')) return null;
    const line = Number(candidate.sdpMLineIndex);
    return {
      t: 'ice',
      c: {
        candidate: candidate.candidate,
        sdpMid: typeof candidate.sdpMid === 'string' ? candidate.sdpMid.slice(0, 32) : null,
        sdpMLineIndex: Number.isInteger(line) && line >= 0 && line < 16 ? line : 0,
      },
    };
  }
  if (msg.t === 'hangup' || msg.t === 'decline' || msg.t === 'busy') return { t: msg.t };
  return null;
}

function parseDiscovery(buf, rinfo, selfId) {
  if (!Buffer.isBuffer(buf) || buf.length > 512) return null;
  let msg;
  try {
    msg = JSON.parse(buf.toString('utf8'));
  } catch {
    return null;
  }
  if (!msg || msg.m !== MAGIC || Number(msg.port) !== SIGNAL_PORT) return null;
  const id = cleanId(msg.id);
  const name = cleanName(msg.name);
  const code = normalizeCode(msg.code);
  if (!id || !name || !code || id === selfId) return null;
  const ip = String(rinfo?.address || '');
  if (!isLocalCallAddress(ip)) return null;
  return { id, name, ip, port: SIGNAL_PORT, code };
}

function broadcastTargets() {
  const targets = new Set(['255.255.255.255']);
  try {
    const ifaces = os.networkInterfaces();
    for (const list of Object.values(ifaces)) {
      for (const entry of list || []) {
        const family = entry.family;
        if (family !== 'IPv4' && family !== 4) continue;
        if (entry.internal) continue;
        const target = broadcastAddress(entry.address, entry.netmask);
        if (target) targets.add(target);
      }
    }
  } catch {
    /* one global broadcast is still attempted */
  }
  return [...targets];
}

function remoteIp(req) {
  const raw = String(req?.socket?.remoteAddress || '');
  return raw.startsWith('::ffff:') ? raw.slice(7) : raw;
}

function portMessage(err) {
  if (err && err.code === 'EADDRINUSE') {
    return 'Beside is already running in another FloatGPT window. Close that copy and open this page again.';
  }
  return 'Beside could not listen on this network.';
}

function createBeside(emit, options = {}) {
  const signalPort = options.signalPort || SIGNAL_PORT;
  const allowLoopback = options.allowLoopback === true;
  const allowDialPort = options.allowDialPort === true;
  const discovery = options.discovery !== false;
  const state = {
    id: crypto.randomUUID(),
    name: 'Float',
    code: makeCode(),
    inCall: false,
    started: false,
    discoveryOk: false,
    peers: new Map(),
    socket: null,
    server: null,
    wss: null,
    link: null,
    pending: null,
    announceTimer: null,
    sweepTimer: null,
    generation: 0,
  };

  function sendEvent(event) {
    try {
      emit(event);
    } catch {
      /* the window may already be gone */
    }
  }

  function emitPeers() {
    const peers = [...state.peers.values()]
      .sort((a, b) => b.seen - a.seen)
      .slice(0, 12)
      .map(({ id, name, ip }) => ({ id, name, ip }))
      .sort((a, b) => a.name.localeCompare(b.name));
    sendEvent({ kind: 'peers', peers });
  }

  function upsert(peer) {
    const prev = state.peers.get(peer.id);
    state.peers.set(peer.id, { ...peer, seen: Date.now() });
    if (!prev || prev.name !== peer.name || prev.ip !== peer.ip || prev.code !== peer.code) emitPeers();
  }

  function findCode(code) {
    let best = null;
    for (const peer of state.peers.values()) {
      if (peer.code !== code) continue;
      if (!best || peer.seen > best.seen) best = peer;
    }
    return best;
  }

  function rotateCode() {
    state.code = makeCode();
    sendEvent({ kind: 'code', code: state.code });
    announce();
  }

  function dropStale() {
    const now = Date.now();
    let changed = false;
    for (const [id, peer] of state.peers) {
      if (now - peer.seen > STALE_MS) {
        state.peers.delete(id);
        changed = true;
      }
    }
    if (changed) emitPeers();
  }

  function closeLink() {
    const ws = state.link;
    state.link = null;
    const used = state.inCall;
    state.inCall = false;
    if (!ws) return;
    try { ws.terminate(); } catch { /* already closing */ }
    sendEvent({ kind: 'closed' });
    if (used) rotateCode();
  }

  function attach(ws, role) {
    state.link = ws;
    ws.on('message', (data, isBinary) => {
      if (isBinary || state.link !== ws) return;
      const msg = parseSignal(data.toString('utf8'));
      if (!msg) return;
      if (msg.t === 'ring') {
        if (role !== 'callee') return;
        if (msg.id === state.id) {
          hangup();
          sendEvent({ kind: 'phase', phase: 'idle', error: 'That code is yours. The other person enters it on their laptop.' });
          return;
        }
        state.inCall = true;
        sendEvent({ kind: 'phase', phase: 'incoming', peerName: msg.name, peerId: msg.id });
        return;
      }
      if (msg.t === 'busy') {
        sendEvent({ kind: 'phase', phase: 'idle', error: 'They are already in a call.' });
        closeLink();
        return;
      }
      sendEvent({ kind: 'signal', message: msg });
      if (msg.t === 'hangup' || msg.t === 'decline') closeLink();
    });
    ws.on('close', () => {
      if (state.link !== ws) return;
      closeLink();
    });
    ws.on('error', () => {});
  }

  function onConnection(ws, req) {
    const ip = remoteIp(req);
    if (!isLocalCallAddress(ip, { allowLoopback })) {
      try { ws.close(); } catch { /* ignore */ }
      return;
    }
    if (state.link && state.link.readyState === WebSocket.OPEN) {
      try { ws.send(JSON.stringify({ t: 'busy' })); } catch { /* ignore */ }
      try { ws.close(); } catch { /* ignore */ }
      return;
    }
    attach(ws, 'callee');
  }

  function openSignal() {
    return new Promise((resolve, reject) => {
      const server = http.createServer((_req, res) => {
        res.writeHead(404);
        res.end();
      });
      const wss = new WebSocketServer({ server, maxPayload: 48000, perMessageDeflate: false });
      wss.on('connection', onConnection);
      const fail = (err) => reject(err);
      server.once('error', fail);
      server.listen(signalPort, '0.0.0.0', () => {
        server.removeListener('error', fail);
        server.on('error', () => {});
        state.server = server;
        state.wss = wss;
        resolve();
      });
    });
  }

  function openDiscovery() {
    return new Promise((resolve, reject) => {
      const socket = dgram.createSocket({ type: 'udp4', reuseAddr: false });
      const fail = (err) => reject(err);
      socket.once('error', fail);
      socket.on('message', (buf, rinfo) => {
        const peer = parseDiscovery(buf, rinfo, state.id);
        if (peer) upsert(peer);
      });
      socket.bind(DISCOVERY_PORT, () => {
        try { socket.setBroadcast(true); } catch { /* broadcast may still work */ }
        socket.removeListener('error', fail);
        socket.on('error', () => {});
        state.socket = socket;
        resolve();
      });
    });
  }

  function announce() {
    if (!state.socket) return;
    const payload = Buffer.from(JSON.stringify({
      m: MAGIC,
      id: state.id,
      name: state.name,
      code: state.code,
      port: SIGNAL_PORT,
    }));
    for (const target of broadcastTargets()) {
      try {
        state.socket.send(payload, DISCOVERY_PORT, target);
      } catch {
        /* a quiet network is still a valid Beside session */
      }
    }
  }

  async function start(name) {
    state.name = cleanName(name) || 'Float';
    if (state.started) return { ok: true, discovery: state.discoveryOk, name: state.name, code: state.code };
    const generation = ++state.generation;
    try {
      await openSignal();
    } catch (err) {
      return { ok: false, error: portMessage(err) };
    }
    if (state.generation !== generation) {
      stop();
      return { ok: false, error: 'Beside closed.' };
    }
    state.started = true;
    if (discovery) {
      try {
        await openDiscovery();
        if (state.generation !== generation) {
          stop();
          return { ok: false, error: 'Beside closed.' };
        }
        state.discoveryOk = true;
        announce();
        state.announceTimer = setInterval(announce, 2000);
        state.sweepTimer = setInterval(dropStale, 3000);
      } catch {
        state.discoveryOk = false;
      }
    }
    return { ok: true, discovery: state.discoveryOk, name: state.name, code: state.code };
  }

  function setName(name) {
    state.name = cleanName(name) || 'Float';
    return { ok: true, name: state.name };
  }

  function call(target) {
    const address = normalizeAddress(target?.address || target);
    if (!address || !isLocalCallAddress(address, { allowLoopback })) {
      return Promise.resolve({ ok: false, error: 'That address is not on a local network.' });
    }
    if (!state.started) return Promise.resolve({ ok: false, error: 'Beside is not listening yet.' });
    if (state.link || state.pending) return Promise.resolve({ ok: false, error: 'A call is already open.' });
    const port = allowDialPort && Number(target?.port) > 0 ? Number(target.port) : signalPort;
    const peerName = cleanName(target?.name) || address;

    return new Promise((resolve) => {
      let opened = false;
      let reported = false;
      const ws = new WebSocket(`ws://${address}:${port}`, { handshakeTimeout: 4000, perMessageDeflate: false });
      state.pending = ws;
      const finish = (result) => {
        if (reported) return;
        reported = true;
        clearTimeout(timer);
        if (state.pending === ws) state.pending = null;
        resolve(result);
      };
      const timer = setTimeout(() => {
        try { ws.terminate(); } catch { /* ignore */ }
        finish({ ok: false, error: 'That code did not answer. Ask them to keep Beside open on this same network.' });
      }, 5000);
      ws.on('open', () => {
        opened = true;
        state.inCall = true;
        attach(ws, 'caller');
        try {
          ws.send(JSON.stringify({ t: 'ring', id: state.id, name: state.name }));
        } catch {
          finish({ ok: false, error: 'That code did not answer. Ask them to keep Beside open on this same network.' });
          return;
        }
        sendEvent({ kind: 'phase', phase: 'ringing', peerName });
        finish({ ok: true });
      });
      ws.on('error', () => {});
      ws.on('close', () => {
        if (!opened) {
          finish({ ok: false, error: 'That code did not answer. Ask them to keep Beside open on this same network.' });
        }
      });
    });
  }

  function join(raw) {
    const code = normalizeCode(raw);
    if (!code) return Promise.resolve({ ok: false, error: 'Enter the 6-digit code.' });
    if (code === state.code) {
      return Promise.resolve({ ok: false, error: 'That code is yours. The other person enters it on their laptop.' });
    }
    if (!state.started) return Promise.resolve({ ok: false, error: 'Beside is not listening yet.' });
    if (state.link || state.pending) return Promise.resolve({ ok: false, error: 'A call is already open.' });
    const seek = () => findCode(code);
    const peer = seek();
    if (peer || !state.discoveryOk) {
      if (!peer) {
        return Promise.resolve({
          ok: false,
          error: 'This network is not sharing codes yet. If Windows asks, allow FloatGPT on private networks.',
        });
      }
      return call({ address: peer.ip, name: peer.name, port: peer.port });
    }
    return new Promise((resolve) => {
      setTimeout(() => {
        const found = seek();
        if (!found) {
          resolve({ ok: false, error: 'That code is not open. Ask them to keep Beside open on this same network.' });
          return;
        }
        resolve(call({ address: found.ip, name: found.name, port: found.port }));
      }, 2400);
    });
  }

  function newCode() {
    if (state.link || state.pending || state.inCall) {
      return { ok: false, error: 'End the call before starting a new code.', code: state.code };
    }
    state.code = makeCode();
    announce();
    sendEvent({ kind: 'code', code: state.code });
    return { ok: true, code: state.code };
  }

  function remember(peer) {
    if (!allowLoopback) return { ok: false };
    const code = normalizeCode(peer?.code);
    const id = cleanId(peer?.id);
    if (!code || !id) return { ok: false };
    upsert({
      id,
      name: cleanName(peer?.name) || 'Float',
      ip: String(peer?.ip || ''),
      port: Number(peer?.port) || signalPort,
      code,
    });
    return { ok: true };
  }

  function send(message) {
    const msg = parseSignal(JSON.stringify(message || {}));
    if (!msg || msg.t === 'ring' || msg.t === 'busy') {
      return { ok: false, error: 'That signal was refused.' };
    }
    if (!state.link || state.link.readyState !== WebSocket.OPEN) {
      return { ok: false, error: 'The call is not connected.' };
    }
    try {
      state.link.send(JSON.stringify(msg));
      return { ok: true };
    } catch {
      return { ok: false, error: 'The call is not connected.' };
    }
  }

  function hangup() {
    if (state.pending) {
      try { state.pending.terminate(); } catch { /* ignore */ }
      state.pending = null;
    }
    const ws = state.link;
    if (ws && ws.readyState === WebSocket.OPEN) {
      try { ws.send(JSON.stringify({ t: 'hangup' })); } catch { /* ignore */ }
    }
    closeLink();
    return { ok: true };
  }

  function stop() {
    state.generation += 1;
    hangup();
    clearInterval(state.announceTimer);
    clearInterval(state.sweepTimer);
    state.announceTimer = null;
    state.sweepTimer = null;
    if (state.socket) {
      try { state.socket.close(); } catch { /* ignore */ }
      state.socket = null;
    }
    if (state.wss) {
      try { state.wss.close(); } catch { /* ignore */ }
      state.wss = null;
    }
    if (state.server) {
      try { state.server.closeAllConnections(); } catch { /* ignore */ }
      try { state.server.close(); } catch { /* ignore */ }
      state.server = null;
    }
    state.peers.clear();
    state.started = false;
    state.discoveryOk = false;
    return { ok: true };
  }

  return {
    start,
    stop,
    setName,
    call,
    join,
    newCode,
    remember,
    send,
    hangup,
    id: () => state.id,
    code: () => state.code,
  };
}

module.exports = {
  createBeside,
  isLocalCallAddress,
  parseDiscovery,
  parseSignal,
  cleanName,
  normalizeAddress,
  normalizeCode,
  broadcastAddress,
  SIGNAL_PORT,
  DISCOVERY_PORT,
};
