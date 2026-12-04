// Arcanus — partita online.
// Chi ospita (host) tiene la partita vera sul suo PC: motore, bot e mazzo. Ogni amico (guest) riceve
// solo ciò che può vedere (una "vista" filtrata) e manda indietro le sue scelte. Se un amico cade,
// il suo posto resta suo: per le decisioni urgenti gioca un bot finché non rientra.

import { Game, PAUSE } from './engine.js';
import { Bot } from './bots.js';
import { hostRoom, joinRoom, makeCode, cleanCode } from './net.js';

export const MAX_PLAYERS = 4;
const PING_MS = 2000, LOST_MS = 7000;
const ACK_MS = 120000;       // quanto l'host aspetta che un amico finisca di vedere un evento
const FALLBACK_MS = 25000;   // dopo quanto, se un amico è disconnesso, decide un bot al suo posto

export const cleanNick = (s) => String(s || '').replace(/[<>&"'`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);
const store = {
  get(k, d = null) { try { const v = localStorage.getItem('arcanus.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('arcanus.' + k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem('arcanus.' + k); } catch {} },
};
export const myToken = () => { let t = store.get('token'); if (!t) { t = Math.random().toString(36).slice(2) + Date.now().toString(36); store.set('token', t); } return t; };
export const savedNick = () => store.get('nick', '');
export const saveNick = (n) => store.set('nick', n);
export const lastRoom = () => store.get('room');
export const forgetRoom = () => store.del('room');

// ---------- vista filtrata per il giocatore v ----------
function eventReveals(g, ev, v) {
  switch (ev.type) {
    case 'peek': return ev.p === v ? ev.uids : [];
    case 'foul': return [ev.uid];
    case 'war': return [...(ev.aUids || []), ...(ev.dUids || [])];
    case 'mancheEnd': case 'gameOver': return g.players.flatMap((p) => p.hand.map((c) => c.uid));
    default: return [];
  }
}
export function snapshot(g, v, extra = []) {
  const names = {};
  const add = (c) => { if (c) names[c.uid] = c.name; };
  g.discard.forEach(add);
  if (g.drawn && (g.drawn.p === v || g.rp)) add(g.drawn.card);
  for (const p of g.players) if (g.publicHand(p) || (g.rp && p.character === 'Annius' && p.idx === v)) p.hand.forEach(add);
  for (const u of extra) add(g.cardByUid(u));
  return {
    players: g.players.map((p) => ({ character: p.character, nick: p.nick, kind: p.kind, wins: p.wins, attacked: p.attacked, fouls: p.fouls, offline: !!p.offline, hand: p.hand.map((c) => c.uid) })),
    deck: g.deck.map((c) => c.uid), discard: g.discard.map((c) => c.uid),
    drawn: g.drawn ? { p: g.drawn.p, uid: g.drawn.card.uid } : null,
    turn: g.turn, rp: g.rp ? { owner: g.rp.owner } : null, warHolder: g.warHolder, lastDefender: g.lastDefender,
    lock: g.lock, phase: g.phase, manche: g.manche, dealer: g.dealer, opts: g.opts, over: !!g._over, paused: PAUSE.on, names,
  };
}
const plain = (o) => JSON.parse(JSON.stringify(o ?? null));

// ---------- agente di un amico collegato ----------
class RemoteAgent {
  constructor(host, seat, level) { this.host = host; this.seat = seat; this.bot = new Bot(level); }
  attach(g, idx) { this.g = g; this.idx = idx; this.bot.attach(g, idx); }
  learn(uid, name) { this.bot.learn(uid, name); }
  forget(uids) { this.bot.forget(uids); }
  resetManche() { this.bot.resetManche(); }
  decide(kind, ctx) { return this.host.askSeat(this.seat, 'ask', { kind, ctx }, () => this.bot.decide(kind, ctx)); }
  react(ctx) { return this.host.askSeat(this.seat, 'react', { ctx }, () => null); }
}

// ================= HOST =================
export class HostSession {
  constructor(ui, { onLobby, onError }) {
    this.ui = ui; this.onLobby = onLobby; this.onError = onError;
    this.code = makeCode();
    this.settings = { total: 2, level: 'intermedio', war: true };
    this.seats = [{ kind: 'host', nick: savedNick() || 'Host', char: null, online: true }];
    this.game = null; this.seq = 1; this.waits = new Map(); this.asks = new Map();
    this.timer = null;
  }
  async open() {
    this.room = await hostRoom(this.code, (c) => this.accept(c));
    this.timer = setInterval(() => this.heartbeat(), PING_MS);
    PAUSE.listeners.push(this._pl = () => this.sendStateSoon());
    store.set('hosting', { code: this.code });
    this.lobbyChanged();
  }
  link() { return `${location.origin}${location.pathname}${location.search.includes('net=bc') ? '?net=bc' : ''}#join=${this.code}`; }
  close() {
    clearInterval(this.timer);
    PAUSE.listeners = PAUSE.listeners.filter((f) => f !== this._pl);
    for (const s of this.seats) if (s.conn) { s.conn.send({ t: 'end', why: 'host' }); s.conn.close(); }
    this.room?.close();
    store.del('hosting');
  }

  // ---- lobby ----
  guests() { return this.seats.filter((s) => s.kind === 'guest'); }
  lobbyInfo() {
    return { code: this.code, settings: this.settings, started: !!this.game,
      seats: this.seats.map((s) => ({ kind: s.kind, nick: s.nick, char: s.char, online: s.online })) };
  }
  lobbyChanged() {
    this.settings.total = Math.max(this.settings.total, this.seats.length, 2);
    const info = this.lobbyInfo();
    this.seats.forEach((s, i) => s.kind === 'guest' && s.online && s.conn.send({ t: 'lobby', lobby: info, you: i }));
    this.onLobby?.(info);
  }
  setSettings(patch) { Object.assign(this.settings, patch); this.settings.total = Math.min(MAX_PLAYERS, Math.max(this.settings.total, this.seats.length, 2)); this.lobbyChanged(); }
  pickChar(i, char) {
    if (char && this.seats.some((s, k) => k !== i && s.char === char)) return;
    this.seats[i].char = char || null; this.lobbyChanged();
  }
  setNick(n) { this.seats[0].nick = cleanNick(n) || 'Host'; this.lobbyChanged(); }
  kick(i) { const s = this.seats[i]; if (!s || s.kind !== 'guest' || this.game) return; s.conn?.send({ t: 'end', why: 'kick' }); s.conn?.close(); this.seats.splice(i, 1); this.lobbyChanged(); }

  accept(conn) {
    let seatIdx = -1;
    conn.onMessage((m) => {
      if (!m || typeof m !== 'object') return;
      if (m.t === 'hello') {
        const token = String(m.token || '').slice(0, 64);
        let i = this.seats.findIndex((s) => s.token === token);
        if (i < 0) {
          if (this.game) { conn.send({ t: 'end', why: 'started' }); setTimeout(() => conn.close(), 300); return; }
          if (this.seats.length >= MAX_PLAYERS) { conn.send({ t: 'end', why: 'full' }); setTimeout(() => conn.close(), 300); return; }
          this.seats.push({ kind: 'guest', token, nick: cleanNick(m.nick) || 'Amico', char: null, online: true });
          i = this.seats.length - 1;
          const want = m.char && !this.seats.some((s) => s.char === m.char) ? m.char : null;
          this.seats[i].char = want;
        }
        const s = this.seats[i];
        if (s.conn && s.conn !== conn) s.conn.close();
        s.conn = conn; s.online = true; s.seen = Date.now(); seatIdx = i;
        if (m.nick && !this.game) s.nick = cleanNick(m.nick) || s.nick;
        conn.send({ t: 'welcome', seat: i, code: this.code });
        if (this.game) this.resume(i); else this.lobbyChanged();
        return;
      }
      if (seatIdx < 0) return;
      const s = this.seats[seatIdx];
      s.seen = Date.now();
      switch (m.t) {
        case 'ping': conn.send({ t: 'pong' }); break;
        case 'pick': if (!this.game) this.pickChar(seatIdx, m.char); break;
        case 'nick': if (!this.game) { s.nick = cleanNick(m.nick) || s.nick; this.lobbyChanged(); } break;
        case 'ack': this.waits.get(m.id)?.(); break;
        case 'ans': { const a = this.asks.get(m.id); if (a && a.seat === seatIdx) a.done(m.value ?? null); break; }
        case 'snap': if (this.game && s.pIdx != null && Number.isFinite(m.uid)) this.game.trySnap(s.pIdx, m.uid).catch(() => {}); break;
        case 'reorder': if (this.game && s.pIdx != null && Number.isFinite(m.uid)) this.game.reorder(s.pIdx, m.uid, m.to | 0); break;
        case 'bye': this.lost(seatIdx, true); break;
      }
    });
    conn.onClose(() => { if (seatIdx >= 0 && this.seats[seatIdx]?.conn === conn) this.lost(seatIdx); });
  }
  heartbeat() {
    const now = Date.now();
    this.seats.forEach((s, i) => { if (s.kind === 'guest' && s.online && now - (s.seen || 0) > LOST_MS) { s.conn?.close(); this.lost(i); } });
  }
  lost(i, left = false) {
    const s = this.seats[i]; if (!s || !s.online) return;
    s.online = false; s.conn = null;
    if (!this.game) { if (left) this.seats.splice(i, 1); this.lobbyChanged(); return; }
    const p = this.game.players[s.pIdx]; if (p) p.offline = true;
    // le attese su di lui si sbloccano; le sue decisioni passano al bot dopo un po'
    for (const [id, a] of this.asks) if (a.seat === i) a.armFallback();
    this.sendStateSoon(); this.ui.schedule();
  }

  // ---- partita ----
  start() {
    const level = this.settings.level;
    const n = Math.max(2, Math.min(MAX_PLAYERS, this.settings.total));
    const players = [];
    this.seats.forEach((s, i) => {
      s.pIdx = i;
      if (s.kind === 'host') players.push({ name: 'Tu', kind: 'human', agent: 'human', character: s.char || undefined, nick: s.nick });
      else players.push({ name: s.nick, kind: 'remote', agent: new RemoteAgent(this, i, level), character: s.char || undefined, nick: s.nick });
    });
    for (let i = players.length; i < n; i++) players.push({ name: 'Bot', kind: 'bot', agent: new Bot(level) });
    this.asks.clear(); this.waits.clear();
    this.game = this.ui.begin({
      players, level, war: this.settings.war, me: 0,
      onEvent: (ev) => this.onEvent(ev), onChange: () => this.sendStateSoon(),
    });
    this.game.players.forEach((p, i) => { if (this.seats[i] && !this.seats[i].online && this.seats[i].kind === 'guest') p.offline = true; });
    this.seats.forEach((s, i) => s.kind === 'guest' && s.online && this.sendStart(i));
    store.set('hosting', { code: this.code, started: true });
    this.lobbyChanged();
  }
  meta(i) {
    const g = this.game;
    return { me: i, level: this.settings.level, players: g.players.map((p) => ({ character: p.character, nick: p.nick, kind: p.kind })) };
  }
  sendStart(i, resume = false) {
    const s = this.seats[i];
    s.conn?.send({ t: 'start', meta: this.meta(i), st: snapshot(this.game, i), resume });
  }
  resume(i) {
    const s = this.seats[i], g = this.game;
    const p = g.players[s.pIdx]; if (p) p.offline = false;
    this.sendStart(i, true);
    // le richieste ancora aperte gli vengono riproposte
    for (const [id, a] of this.asks) if (a.seat === i) { a.cancelFallback(); s.conn.send({ t: a.kind, id, ...a.payload, st: snapshot(g, i) }); }
    this.sendStateSoon(); this.ui.schedule();
  }
  sendStateSoon() {
    if (!this.game || this._stT) return;
    this._stT = setTimeout(() => {
      this._stT = null;
      if (!this.game) return;
      this.seats.forEach((s, i) => { if (s.kind === 'guest' && s.online) s.conn.send({ t: 'st', st: snapshot(this.game, i) }); });
    }, 30);
  }
  onEvent(ev) {
    const g = this.game;
    const waits = [this.ui.onEvent(ev)];
    const clean = plain(ev);
    this.seats.forEach((s, i) => {
      if (s.kind !== 'guest' || !s.online) return;
      const id = this.seq++;
      s.conn.send({ t: 'ev', id, ev: clean, st: snapshot(g, i, eventReveals(g, ev, i)) });
      waits.push(new Promise((res) => {
        const to = setTimeout(done, ACK_MS);
        const chk = setInterval(() => { if (!s.online) done(); }, 500);
        function done() { clearTimeout(to); clearInterval(chk); res(); }
        this.waits.set(id, () => { this.waits.delete(id); done(); });
      }));
    });
    const t0 = performance.now();
    return Promise.all(waits).then(() => { (window.__evlog ||= []).push([ev.type, Math.round(performance.now() - t0)]); });
  }
  // una richiesta a un amico: risposta dalla rete, oppure (se resta disconnesso) dal bot
  askSeat(seat, kind, payload, fallback) {
    const id = this.seq++;
    return new Promise((resolve) => {
      let ft = null, finished = false;
      const a = {
        seat, kind, payload,
        done: (v) => { if (finished) return; finished = true; clearTimeout(ft); this.asks.delete(id); resolve(v); },
        armFallback: () => {
          if (kind === 'react') return a.done(null);
          clearTimeout(ft);
          ft = setTimeout(async () => { if (finished) return; const v = await fallback(); a.done(v); }, FALLBACK_MS);
        },
        cancelFallback: () => clearTimeout(ft),
      };
      this.asks.set(id, a);
      const s = this.seats[seat];
      if (s.online) s.conn.send({ t: kind, id, ...plain(payload), st: snapshot(this.game, seat) });
      else a.armFallback();
    }).finally(() => {
      // se la richiesta si è chiusa senza la sua risposta, la tolgo anche dal suo schermo
      const s = this.seats[seat]; s?.online && s.conn.send({ t: 'cancel', id });
    });
  }
  endGame() {
    this.game = null;
    this.seats.forEach((s) => s.online && s.conn.send({ t: 'lobbyBack' }));
    store.set('hosting', { code: this.code });
    this.lobbyChanged();
  }
}

// ================= GUEST =================
// replica dello stato: un Game "vuoto" che la UI può leggere come quello vero
class Replica {
  constructor(session) {
    this.s = session; this.dead = false; this.names = new Map(); this.manche = 0;
    this.players = []; this.deck = []; this.discard = []; this.drawn = null; this.opts = { war: true, winsToWin: 3 };
  }
  apply(st, meta) {
    if (st.manche !== this.manche) this.names.clear();
    for (const [u, n] of Object.entries(st.names || {})) this.names.set(+u, n);
    const card = (u) => ({ uid: u, name: this.names.get(u) ?? null });
    this.players = st.players.map((p, i) => ({ idx: i, character: p.character, nick: p.nick, kind: i === meta.me ? 'human' : p.kind, wins: p.wins, attacked: p.attacked, fouls: p.fouls, offline: p.offline, hand: p.hand.map(card) }));
    this.deck = st.deck.map(card); this.discard = st.discard.map(card);
    this.drawn = st.drawn ? { p: st.drawn.p, card: card(st.drawn.uid) } : null;
    Object.assign(this, { turn: st.turn, rp: st.rp, warHolder: st.warHolder, lastDefender: st.lastDefender, lock: st.lock, phase: st.phase, manche: st.manche, dealer: st.dealer, opts: st.opts });
    this._over = st.over ? {} : null;
    this.paused = st.paused;
  }
  async trySnap(i, uid) { this.s.send({ t: 'snap', uid }); }
  reorder(i, uid, to) {
    const h = this.players[i]?.hand; if (!h) return false;
    const k = h.findIndex((c) => c.uid === uid); if (k < 0 || k === to) return false;
    const [c] = h.splice(k, 1); h.splice(Math.max(0, Math.min(to, h.length)), 0, c);
    this.s.send({ t: 'reorder', uid, to });
    this.s.ui.schedule();
    return true;
  }
  play() { return Promise.resolve(); }
}
for (const m of ['top', 'n', 'next', 'ownerOf', 'cardByUid', 'publicHand', 'canSnap', 'warBlock', 'warTargets', 'others']) {
  const d = Object.getOwnPropertyDescriptor(Game.prototype, m);
  if (d) Object.defineProperty(Replica.prototype, m, d);
}

export class GuestSession {
  constructor(ui, { onLobby, onStatus, onEnd, onStart }) {
    this.ui = ui; this.onLobby = onLobby; this.onStatus = onStatus; this.onEnd = onEnd; this.onStart = onStart;
    this.chain = Promise.resolve(); this.asks = new Map();
    this.closing = false;
  }
  send(o) { this.conn?.send(o); }
  async join(code, nick, char) {
    this.code = cleanCode(code); this.nick = cleanNick(nick) || 'Amico'; this.char = char || null;
    await this.connect();
    store.set('room', { code: this.code, at: Date.now() });
  }
  async connect() {
    this.conn = await joinRoom(this.code);
    this.lastPong = Date.now();
    this.conn.onMessage((m) => this.onMsg(m));
    this.conn.onClose(() => this.dropped());
    this.send({ t: 'hello', token: myToken(), nick: this.nick, char: this.char });
    clearInterval(this.pinger);
    this.pinger = setInterval(() => {
      this.send({ t: 'ping' });
      if (Date.now() - this.lastPong > LOST_MS) { this.conn?.close(); }
    }, PING_MS);
  }
  dropped() {
    clearInterval(this.pinger);
    if (this.closing || this.ended) return;
    this.onStatus?.('lost');
    if (this.retrying) return;
    this.retrying = true;
    const t0 = Date.now();
    const tryOnce = async () => {
      if (this.closing || this.ended) { this.retrying = false; return; }
      try { await this.connect(); this.retrying = false; this.onStatus?.('ok'); }
      catch {
        if (Date.now() - t0 > 180000) { this.retrying = false; this.end('lost'); return; }
        setTimeout(tryOnce, 3000);
      }
    };
    setTimeout(tryOnce, 1000);
  }
  leave() { this.closing = true; clearInterval(this.pinger); this.send({ t: 'bye' }); this.conn?.close(); forgetRoom(); }
  end(why) {
    if (this.ended) return; this.ended = true; clearInterval(this.pinger);
    if (why !== 'lost') forgetRoom();
    this.ui.cancelMode(); this.ui.closeReact?.();
    this.onEnd?.(why);
  }
  pick(char) { this.char = char; this.send({ t: 'pick', char }); }
  onMsg(m) {
    if (!m) return;
    const ui = this.ui;
    switch (m.t) {
      case 'pong': this.lastPong = Date.now(); return;
      case 'welcome': this.seat = m.seat; this.lastPong = Date.now(); return;
      case 'lobby': this.seat = m.you; this.onLobby?.(m.lobby, m.you); return;
      case 'end': this.end(m.why); return;
      case 'lobbyBack': this.inGame = false; ui.stop(); this.onLobby?.(null); return;
      case 'start': {
        this.meta = m.meta; this.seat = m.meta.me;
        if (!this.inGame || !this.replica || !m.resume) {
          this.replica = new Replica(this);
          this.replica.apply(m.st, this.meta);
          this.inGame = true; this.chain = Promise.resolve();
          ui.level = m.meta.level;
          this.onStart?.();   // prima mostro il tavolo, poi lo disegno (serve la sua misura)
          ui.startGuest(this.replica, this.meta.me);
        } else { this.replica.apply(m.st, this.meta); ui.buildSeats(); ui.render(); }
        return;
      }
      case 'st': if (this.replica) { this.replica.apply(m.st, this.meta); ui.schedule(); this.onStatus?.(m.st.paused ? 'paused' : 'ok'); } return;
      case 'ev': {
        if (!this.replica) return;
        // gli eventi si vedono uno alla volta, nell'ordine in cui arrivano
        this.chain = this.chain.then(async () => {
          this.replica.apply(m.st, this.meta); ui.schedule();
          if (m.ev.type === 'windowEnd') ui.closeReact();
          try { await ui.onEvent(m.ev); } catch (e) { console.error(e); }
          this.send({ t: 'ack', id: m.id });
        });
        return;
      }
      case 'ask': {
        if (!this.replica) return;
        this.replica.apply(m.st, this.meta); ui.render();
        this.asks.set(m.id, true);
        ui.ask(m.kind, m.ctx).then((v) => { if (this.asks.delete(m.id)) this.send({ t: 'ans', id: m.id, value: v ?? null }); });
        return;
      }
      case 'react': {
        if (!this.replica) return;
        this.asks.set(m.id, true);
        ui.askReact(m.ctx).then((v) => { if (this.asks.delete(m.id)) this.send({ t: 'ans', id: m.id, value: v ?? null }); });
        return;
      }
      case 'cancel': if (this.asks.delete(m.id)) { ui.cancelMode(); ui.closeReact(); } return;
    }
  }
}
