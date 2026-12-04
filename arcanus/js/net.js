// Arcanus — trasporto di rete per il gioco online.
// Il PC di chi ospita tiene la partita; gli altri si collegano direttamente al suo browser (WebRTC via PeerJS).
// Il server pubblico di PeerJS serve solo a "presentare" i browser all'inizio: le mosse viaggiano da browser a browser.
// Per i test in locale (?net=bc) lo stesso protocollo passa su BroadcastChannel tra schede dello stesso browser.

const PREFIX = 'arcanus-v1-';
const ICE = {
  iceServers: [
    { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
    { urls: 'stun:global.stun.twilio.com:3478' },
  ],
};

export const useBC = () => new URLSearchParams(location.search).get('net') === 'bc';

// codice partita: 5 caratteri facili da dettare (niente 0/O, 1/I)
export function makeCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 5; i++) s += A[Math.floor(Math.random() * A.length)];
  return s;
}
export const cleanCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);

// connessione astratta: send / onMessage / onClose / close
function wrapConn(sendFn, closeFn) {
  const c = { _msg: [], _close: [], open: true };
  c.send = (obj) => { if (c.open) try { sendFn(obj); } catch { /* canale chiuso */ } };
  c.onMessage = (fn) => c._msg.push(fn);
  c.onClose = (fn) => c._close.push(fn);
  c._emit = (obj) => c._msg.forEach((f) => f(obj));
  c._closed = () => { if (!c.open) return; c.open = false; c._close.forEach((f) => f()); };
  c.close = () => { try { closeFn(); } catch {} c._closed(); };
  return c;
}

// ---------- PeerJS ----------
let peerLib = null;
function loadPeer() {
  if (window.Peer) return Promise.resolve(window.Peer);
  if (peerLib) return peerLib;
  peerLib = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = new URL('./vendor/peerjs.min.js', import.meta.url).href;
    s.onload = () => (window.Peer ? res(window.Peer) : rej(new Error('PeerJS non caricato')));
    s.onerror = () => rej(new Error('Impossibile caricare il modulo di rete'));
    document.head.appendChild(s);
  });
  return peerLib;
}

function peerError(e) {
  const t = e?.type || '';
  if (t === 'unavailable-id') return 'Codice già in uso: riprova.';
  if (t === 'peer-unavailable') return 'Partita non trovata: controlla il codice o chiedi a chi ospita se è ancora aperta.';
  if (t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'socket-closed') return 'Connessione al servizio di rete non riuscita. Controlla internet e riprova.';
  if (t === 'browser-incompatible') return 'Questo browser non supporta il gioco online.';
  return 'Errore di rete' + (t ? ` (${t})` : '') + '.';
}

async function peerHost(code, onConnect) {
  const Peer = await loadPeer();
  return new Promise((resolve, reject) => {
    const peer = new Peer(PREFIX + code, { config: ICE, debug: 0 });
    let opened = false;
    peer.on('open', () => { opened = true; resolve({ close: () => peer.destroy() }); });
    peer.on('error', (e) => { if (!opened) reject(new Error(peerError(e))); else console.warn('peer', e.type); });
    // se cade solo il collegamento al server di presentazione, le partite in corso continuano: ci si ricollega
    peer.on('disconnected', () => { if (!peer.destroyed) setTimeout(() => { try { peer.reconnect(); } catch {} }, 1500); });
    peer.on('connection', (dc) => {
      dc.on('open', () => {
        const c = wrapConn((o) => dc.send(o), () => dc.close());
        dc.on('data', (d) => c._emit(d));
        dc.on('close', () => c._closed());
        dc.on('error', () => c._closed());
        onConnect(c);
      });
    });
  });
}

async function peerJoin(code) {
  const Peer = await loadPeer();
  return new Promise((resolve, reject) => {
    const peer = new Peer({ config: ICE, debug: 0 });
    let done = false;
    const fail = (msg) => { if (done) return; done = true; try { peer.destroy(); } catch {} reject(new Error(msg)); };
    const to = setTimeout(() => fail('La partita non risponde. Controlla il codice e la connessione.'), 20000);
    peer.on('error', (e) => fail(peerError(e)));
    peer.on('open', () => {
      const dc = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
      dc.on('open', () => {
        if (done) return; done = true; clearTimeout(to);
        const c = wrapConn((o) => dc.send(o), () => { dc.close(); peer.destroy(); });
        dc.on('data', (d) => c._emit(d));
        dc.on('close', () => { c._closed(); try { peer.destroy(); } catch {} });
        dc.on('error', () => c._closed());
        resolve(c);
      });
    });
  });
}

// ---------- BroadcastChannel (test in locale) ----------
function bcHost(code, onConnect) {
  const ch = new BroadcastChannel('arcanus-' + code);
  const conns = new Map();
  ch.onmessage = ({ data: m }) => {
    if (!m || m.to !== 'host') return;
    if (m.k === 'open') {
      const cid = m.cid;
      const c = wrapConn((o) => ch.postMessage({ to: cid, k: 'data', d: o }), () => ch.postMessage({ to: cid, k: 'bye' }));
      conns.set(cid, c);
      ch.postMessage({ to: cid, k: 'opened' });
      onConnect(c);
    } else if (m.k === 'data') conns.get(m.cid)?._emit(m.d);
    else if (m.k === 'bye') { conns.get(m.cid)?._closed(); conns.delete(m.cid); }
  };
  return Promise.resolve({ close: () => { conns.forEach((c) => c.close()); ch.close(); } });
}
function bcJoin(code) {
  return new Promise((resolve, reject) => {
    const ch = new BroadcastChannel('arcanus-' + code);
    const cid = Math.random().toString(36).slice(2);
    let c = null;
    const to = setTimeout(() => { ch.close(); reject(new Error('Partita non trovata: controlla il codice.')); }, 3000);
    ch.onmessage = ({ data: m }) => {
      if (!m || m.to !== cid) return;
      if (m.k === 'opened') {
        clearTimeout(to);
        c = wrapConn((o) => ch.postMessage({ to: 'host', cid, k: 'data', d: o }), () => { ch.postMessage({ to: 'host', cid, k: 'bye' }); ch.close(); });
        addEventListener('pagehide', () => c.close());
        resolve(c);
      } else if (m.k === 'data') c?._emit(m.d);
      else if (m.k === 'bye') c?._closed();
    };
    ch.postMessage({ to: 'host', cid, k: 'open' });
  });
}

export const hostRoom = (code, onConnect) => (useBC() ? bcHost(code, onConnect) : peerHost(code, onConnect));
export const joinRoom = (code) => (useBC() ? bcJoin(code) : peerJoin(code));
