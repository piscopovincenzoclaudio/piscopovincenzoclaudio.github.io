// Arcanus — interfaccia: tavolo, carte animate, interazioni, effetti.
import { Game, realClock, TIMES, PAUSE, psleep } from './engine.js';
import { Bot, LEVELS } from './bots.js';
import { DEFS, CHARACTERS, PHASES } from './cards.js';
import { audio } from './audio.js';
import { Particles } from './env.js';
import * as FIG from './figures.js';

const BASE_W = 120, BASE_H = 166, RATIO = BASE_H / BASE_W;
const $ = (s, r = document) => r.querySelector(s);
const SPEED = +(new URLSearchParams(location.search).get('speed') || 1);
const wait = (ms) => psleep(ms * (window.__speed1 ? 1 : SPEED));
const HELMET = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 2C7 2 4 6 4 11v5l3 2v-5h2v7h6v-7h2v5l3-2v-5c0-5-3-9-8-9zm-1 3h2v6h-2z"/></svg>';
const label = (name) => DEFS[name].label;
export const SCENES = new Set();
['Mendicus', 'Oculus', 'Oppositio', 'Coniuratio', 'Feles', 'Manifestum', 'Negotium', 'Trepidatio', 'Tributum', 'Gladiator', 'Pestis', 'ResPublica', 'Barbari', 'Pompeii', 'Bellum', 'Vittoria']
  .forEach((n) => { const i = new Image(); i.onload = () => SCENES.add(n); i.src = `assets/scenes/${n}.jpg`; });

const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

class Human {
  constructor(ui) { this.ui = ui; }
  attach(g, idx) { this.g = g; this.idx = idx; }
  learn() {} forget() {}
  observe(ev) { if (ev.type === 'windowEnd') this.ui.closeReact(); }
  decide(kind, ctx) { return this.ui.ask(kind, ctx); }
  react(ctx) { return this.ui.askReact(ctx); }
}

export class UI {
  constructor() {
    this.table = $('#table');
    this.plane = $('#plane');
    this.fxp = $('#fxp');
    this.probe = $('#probe');
    this.parts = new Particles($('#fxc'));
    this.cardsEl = $('#cards');
    this.fx = $('#fx');
    this.seatsEl = $('#seats');
    this.els = new Map();
    this.temp = new Map(); // uid -> carta scoperta temporaneamente per il giocatore
    this.eyes = new Map();
    this.mode = null;
    this.sel = null;
    this.revealAll = false;
    this.raf = 0;
    this.cardsEl.addEventListener('pointerdown', (e) => this.onDown(e));
    this.cardsEl.addEventListener('contextmenu', (e) => { e.preventDefault(); const el = e.target.closest('.card'); if (el) { if (this.down) { clearTimeout(this.down.lp); this.down = null; } this.zoom(+el.dataset.uid); } });
    window.addEventListener('pointermove', (e) => this.onMove(e));
    window.addEventListener('pointerup', (e) => this.onUp(e));
    window.addEventListener('resize', () => { this.P = null; this.parts.resize(); this.render(); });
    this.fx.addEventListener('pointerdown', () => this.skip());
    this.seatsEl.addEventListener('click', (e) => {
      const s = e.target.closest('.seat'); if (s) this.onSeat(+s.dataset.idx);
    });
  }

  // ---------- avvio ----------
  start({ opps, level, war, fast = false, myChar = null, oppChars = [] }) {
    const players = [{ name: 'Tu', kind: 'human', agent: 'human', character: myChar || undefined }];
    for (let i = 0; i < opps; i++) players.push({ name: 'Bot', kind: 'bot', agent: new Bot(level), character: oppChars[i] || undefined });
    return this.begin({ players, level, war, fast, me: 0 });
  }

  reset() {
    if (this.game) this.game.dead = true;
    this.cardsEl.innerHTML = ''; this.els.clear(); this.temp.clear(); this.fx.innerHTML = ''; this.eyes.clear();
    this.mode = null; this.sel = null; this.sel2 = null; this.revealAll = false; this.react = null; this._tipSnap = false;
    this.unzoom?.(); this.hidePrompt?.(); this.closePicker?.();
  }

  // partita sul mio PC (da solo o come host online): players già pronti con i loro agenti
  begin({ players, level, war, fast = false, me = 0, onEvent = null, onChange = null }) {
    this.reset();
    this.fastFx = fast;
    this.human = new Human(this);
    players.forEach((p) => { if (p.agent === 'human') p.agent = this.human; });
    this.level = level;
    const g = new Game({
      players, options: { war }, clock: { now: realClock.now, sleep: (ms) => realClock.sleep(ms * SPEED) },
      onEvent: (ev) => (g.dead ? new Promise(() => {}) : onEvent ? onEvent(ev) : this.onEvent(ev)),
      onChange: () => { this.schedule(); onChange?.(); },
    });
    this.game = g;
    this.me = me;
    this.buildSeats();
    audio.setMode('game');
    this.render();
    // avvio al giro successivo: chi ha chiamato begin riceve prima il riferimento alla partita
    queueMicrotask(() => g.play().catch((e) => { if (!g.dead) console.error(e); }));
    return g;
  }

  // partita ospitata da un altro: replica dello stato che arriva dalla rete
  startGuest(replica, me, { fast = false } = {}) {
    this.reset();
    this.fastFx = fast;
    this.game = replica;
    this.me = me;
    this.buildSeats();
    audio.setMode('game');
    this.render();
  }

  // annulla una richiesta in corso (decisa altrove, es. dall'host)
  cancelMode() {
    if (this.mode) { if (this.mode.keepTemp) this.mode.keepTemp.forEach((u) => this.temp.delete(u)); this.mode = null; this.sel = null; this.sel2 = null; this.hidePrompt(); this.closePicker(); this.render(); }
  }

  name(i) { const p = this.game.players[i]; return i === this.me ? 'Tu' : (p.nick || p.character); }
  label(i) { const p = this.game.players[i]; return i === this.me ? 'Tu · ' + p.character : p.nick ? `${p.nick} · ${p.character}` : p.character; }
  vb(i, third, second) { return i === this.me ? second : third; }

  // ---------- layout ----------
  // vista dall'alto: il piano è piatto; la telecamera si inclina solo durante gli effetti
  setupPlane() {
    // la barra in alto galleggia sopra il tavolo: il piano di gioco parte sotto di lei, il legno arriva fino al bordo
    const top = document.querySelector('#game .hud')?.offsetHeight || 0;
    const W = this.table.clientWidth, H = this.table.clientHeight - top;
    const pl = this.plane;
    this.table.style.setProperty('--hudh', top + 'px');
    pl.style.width = W + 'px'; pl.style.height = H + 'px'; pl.style.left = '0px'; pl.style.top = top + 'px';
    pl.style.transform = 'none';
    this.table.style.setProperty('--persp', Math.max(900, H * 1.4) + 'px');
    document.documentElement.style.setProperty('--tilt', '0deg');
    this.P = { W, H, Wp: W, Hp: H, th: 0, sTop: 1, cos: 1, x0: 0, portrait: W < H * 1.05 };
  }

  layout() {
    if (!this.P || !this.P.W || !this.P.H) this.setupPlane();
    const P = this.P, g = this.game;
    const W = P.W, H = P.H, portrait = P.portrait;
    const promptH = portrait ? 128 : 104;
    const opps = g.players.filter((p) => p.idx !== this.me);
    const k = opps.length;
    const L = { W, H, portrait, seats: {} };
    const medal = portrait ? 46 : 64;
    L.medal = medal;
    // box per ogni avversario, in senso orario partendo da sinistra
    let boxes;
    // ogni giocatore siede "dietro" le proprie carte: ritratto tra le carte e il bordo del tavolo
    const seatBand = medal + 18;                 // fascia del mio ritratto, in basso
    const myHh = Math.round(H * (portrait ? 0.25 : 0.25));
    const myTopP = portrait ? H - promptH - myHh : H - seatBand - 8 - myHh;
    if (portrait) {
      const oppH = Math.round(H * 0.3);
      boxes = opps.map((p, j) => ({ orient: 'top', head: { x: 8 + j * ((W - 16) / k) + 4, y: 12 }, grid: { x: 8 + j * ((W - 16) / k), y: 8 + medal + 14, w: (W - 16) / k, h: oppH - medal - 18 } }));
    } else {
      const stackW = medal + 56;                 // ritratto impilato (medaglione + nome) ai lati
      const sideW = Math.min(W * 0.15, 210);
      const sTop = 14, sideH = myTopP - sTop - 14;
      const gTop = 8 + medal + 10;
      const topGrid = { x: W * 0.3, y: gTop, w: W * 0.4, h: H * 0.17 };
      const top = { orient: 'top', head: { x: W / 2, y: 8, mode: 'cx' }, grid: topGrid };
      const left = { orient: 'left', head: { x: 12 + stackW / 2, y: sTop + sideH / 2, mode: 'stack' }, grid: { x: 12 + stackW + 4, y: sTop, w: sideW, h: sideH } };
      const right = { orient: 'right', head: { x: W - 12 - stackW / 2, y: sTop + sideH / 2, mode: 'stack' }, grid: { x: W - 12 - stackW - 4 - sideW, y: sTop, w: sideW, h: sideH } };
      boxes = k === 1 ? [top] : k === 2 ? [left, right] : [left, top, right];
      L.topBottom = k !== 2 ? gTop + topGrid.h : 0;
    }
    opps.forEach((p, j) => {
      const b = boxes[j];
      L.seats[p.idx] = { orient: b.orient, head: b.head, grid: b.grid, max: portrait ? 64 : 96 };
    });
    const myH = myHh;
    const myTop = myTopP;
    const mx = portrait ? 10 : W * 0.24, mw = portrait ? W - 20 : W * 0.52;
    L.seats[this.me] = { orient: 'bottom', box: { x: mx, y: myTop, w: mw, h: myH }, head: portrait ? { x: mx + 4, y: myTop - medal - 6 } : { x: W / 2, y: H - seatBand + 4, mode: 'cx' }, grid: { x: mx, y: myTop, w: mw, h: myH }, max: portrait ? 100 : 130 };
    // in orizzontale le richieste compaiono appena sopra la mia fila
    L.promptBottom = portrait ? null : H - myTop + 10;
    const cTop = portrait ? H * 0.3 + 14 : (L.topBottom || 14) + 16, cBot = portrait ? myTop - medal - 14 : myTop - promptH - 16, cH = cBot - cTop;
    const cw = Math.max(48, Math.min(portrait ? 92 : 112, (cH - 30) / RATIO, (W - 40) / 3.8));
    const gap = cw * 0.3;
    const cy = cTop + (cH - 20 - cw * RATIO) / 2;
    L.center = { cw, deck: { x: W / 2 - cw * 1.5 - gap, y: cy }, pile: { x: W / 2 - cw / 2, y: cy }, drawn: { x: W / 2 + cw / 2 + gap, y: cy - 6 }, cy, cH, mid: { x: W / 2, y: cy + cw * RATIO / 2 } };
    L.myTop = myTop;
    return L;
  }

  fitCol(n, box, max) {
    const gap = 6;
    if (!n) return { cw: max, cols: 1 };
    for (let cols = 1; cols <= 3; cols++) {
      const rows = Math.ceil(n / cols);
      const cw = Math.min(max, (box.h - (rows - 1) * gap) / rows, ((box.w - (cols - 1) * gap) / cols) / RATIO);
      if (cw >= 52 || cols === 3) return { cw, cols };
    }
  }
  fitRow(n, box, max) {
    const gap = 6;
    if (!n) return { cw: max, cols: 1 };
    const minW = this.P.portrait ? 34 : 52;
    for (let rows = 1; rows <= 3; rows++) {
      const cols = Math.ceil(n / rows);
      const cw = Math.min(max, (box.w - (cols - 1) * gap) / cols, ((box.h - (rows - 1) * gap) / rows) / RATIO);
      if (cw >= minW || rows === 3) return { cw, cols };
    }
  }
  fit(n, box, max) {
    if (!n) return { cw: max, cols: 1 };
    let best = { cw: 0, cols: 1 };
    const gap = 6;
    for (let cols = 1; cols <= n; cols++) {
      const rows = Math.ceil(n / cols);
      const cw = Math.min((box.w - (cols - 1) * gap) / cols, ((box.h - (rows - 1) * gap) / rows) / RATIO, max);
      if (cw > best.cw) best = { cw, cols };
    }
    return best;
  }

  // ---------- render ----------
  schedule() { if (!this.raf) this.raf = requestAnimationFrame(() => { this.raf = 0; this.render(); }); }

  isUp(c, zone, owner) {
    const g = this.game;
    if (this.revealAll || this.temp.has(c.uid)) return true;
    if (zone === 'pile') return true;
    if (zone === 'deck') return false;
    if (zone === 'drawn') return g.drawn?.p === this.me || !!g.rp;
    if (zone === 'hand') {
      const p = g.players[owner];
      if (g.rp && p.character === 'Annius') return owner === this.me;
      return g.publicHand(p);
    }
    return false;
  }

  render() {
    const g = this.game; if (!g) return;
    const L = this.L = this.layout();
    const pos = new Map();
    const C = L.center, s0 = C.cw / BASE_W;
    // mazzo
    const deckTop = g.deck.slice(-3);
    deckTop.forEach((c, i) => pos.set(c.uid, { x: C.deck.x - i * 1.5, y: C.deck.y - i * 1.5, s: s0, z: 10 + i, zone: 'deck' }));
    // scarti
    const pile = g.discard.slice(-3);
    pile.forEach((c, i) => {
      const r = ((c.uid * 37) % 13) - 6;
      pos.set(c.uid, { x: C.pile.x + (i - pile.length + 1) * 0, y: C.pile.y, s: s0, z: 20 + i, rot: i === pile.length - 1 ? r * 0.5 : r, zone: 'pile' });
    });
    // carta pescata
    if (g.drawn) {
      const hum = g.drawn.p === this.me;
      pos.set(g.drawn.card.uid, { x: C.drawn.x, y: C.drawn.y, s: s0 * (hum ? 1.12 : 1), z: 300, rot: 4, zone: 'drawn' });
    }
    // mani
    for (const p of g.players) {
      const seat = L.seats[p.idx];
      const side = seat.orient === 'left' || seat.orient === 'right';
      const f = side ? this.fitCol(p.hand.length, seat.grid, seat.max) : this.fitRow(p.hand.length, seat.grid, seat.max);
      const gap = 6, cw = f.cw, ch = cw * RATIO;
      if (side) {
        // colonna verticale: carte ruotate verso il proprietario
        const cols = f.cols, rows = Math.ceil(p.hand.length / cols) || 1;
        const totW = cols * ch + (cols - 1) * gap, totH = rows * cw + (rows - 1) * gap;
        const x0 = seat.orient === 'left' ? seat.grid.x : seat.grid.x + seat.grid.w - totW;
        const y0 = seat.grid.y + Math.max(0, (seat.grid.h - totH) / 2);
        p.hand.forEach((c, i) => {
          const col = Math.floor(i / rows), row = i % rows;
          const bx = x0 + col * (ch + gap), by = y0 + row * (cw + gap);
          const rot = seat.orient === 'left' ? 90 : -90;
          const x = rot === 90 ? bx + ch : bx, y = rot === 90 ? by : by + cw;
          pos.set(c.uid, { x, y, s: cw / BASE_W, z: 100 + i, rot, zone: 'hand', owner: p.idx });
        });
      } else {
        const cols = f.cols;
        const rows = Math.ceil(p.hand.length / cols) || 1;
        const totW = cols * cw + (cols - 1) * gap;
        const x0 = seat.grid.x + (seat.grid.w - totW) / 2;
        const totH = rows * ch + (rows - 1) * gap;
        const y0 = seat.grid.y + Math.max(0, (seat.grid.h - totH) / 2) * (p.idx === this.me ? 1 : 0.2);
        p.hand.forEach((c, i) => {
          const col = i % cols, row = Math.floor(i / cols);
          const lift = (this.sel === c.uid || this.sel2 === c.uid) ? -14 : 0;
          pos.set(c.uid, { x: x0 + col * (cw + gap), y: y0 + row * (ch + gap) + lift, s: cw / BASE_W, z: 100 + i, zone: 'hand', owner: p.idx });
        });
      }
    }
    // applica
    if (this.zoomUid != null && !this.zoomForce && (!pos.has(this.zoomUid) || !this.isUp(g.cardByUid(this.zoomUid), pos.get(this.zoomUid).zone, pos.get(this.zoomUid).owner))) this.unzoom();
    const pick = this.pickable();
    for (const [uid, P] of pos) {
      const c = g.cardByUid(uid);
      let el = this.els.get(uid);
      if (!el) {
        el = this.makeCard(c);
        const sp = C.deck;
        el.style.transform = `translate(${sp.x}px,${sp.y}px) scale(${s0})`;
        this.cardsEl.appendChild(el);
        this.els.set(uid, el);
        el.getBoundingClientRect();
      }
      if (el.dataset.zone && el.dataset.zone !== P.zone + (P.owner ?? '')) {
        el.classList.add('flying');
        el.style.zIndex = 600;
        clearTimeout(el._ft);
        el._ft = setTimeout(() => { el.classList.remove('flying'); el.style.zIndex = el.dataset.z; }, 480);
      }
      el.dataset.zone = P.zone + (P.owner ?? '');
      el.dataset.z = P.z;
      if (!el.classList.contains('flying') && !el._drag) el.style.zIndex = P.z;
      if (!el._drag) el.style.transform = `translate(${P.x}px,${P.y}px) scale(${P.s}) rotate(${P.rot || 0}deg)`;
      // online: il nome di una carta può arrivare dopo (quando diventa visibile)
      const nm = c.name || '';
      if (el.dataset.nm !== nm) { el.dataset.nm = nm; el.querySelector('.face-front').innerHTML = this.frontHTML(c); }
      el.classList.toggle('up', !!c.name && this.isUp(c, P.zone, P.owner));
      el.classList.toggle('mine', P.zone === 'hand' && P.owner === this.me);
      el.classList.toggle('sel', this.sel === uid || this.sel2 === uid);
      el.classList.toggle('pickable', pick.has(uid));
      el.dataset.owner = P.owner ?? '';
      el.style.opacity = 1;
      const eye = this.eyes.has(uid);
      if (eye && !el.querySelector('.eye')) { const e = document.createElement('div'); e.className = 'eye'; el.appendChild(e); }
      if (!eye) el.querySelector('.eye')?.remove();
      const t = this.temp.get(uid);
      let ring = el.querySelector('.ring');
      if (t && t.ring) {
        if (!ring) { ring = document.createElement('div'); ring.className = 'ring'; el.appendChild(ring); }
      } else ring?.remove();
    }
    for (const [uid, el] of this.els) {
      if (!pos.has(uid)) {
        el.style.opacity = 0;
        if (!el._rm) el._rm = setTimeout(() => { if (!pos.has(uid)) { el.remove(); this.els.delete(uid); } el._rm = null; }, 350);
      } else if (el._rm) { clearTimeout(el._rm); el._rm = null; }
    }
    this.lastPos = pos;
    this.renderSeats();
    this.renderTurnGlow(pos);
    this.renderSnapBar();
    const pl = $('#pile-label');
    pl.style.left = (C.deck.x) + 'px'; pl.style.top = (C.deck.y + C.cw * RATIO + 8) + 'px'; pl.style.width = C.cw + 'px';
    pl.textContent = `Mazzo ${g.deck.length}`;
    $('#rp-frame').classList.toggle('on', !!g.rp);
    $('#hud-title').textContent = `Manche ${g.manche}`;
  }

  frontHTML(c) {
    const d = DEFS[c.name];
    if (!d) return '';
    const front = d.kind === 'num'
      ? `<div class="num"><span class="nm">${d.label}</span><span class="pt">${d.pts} ${d.pts === 1 ? 'punto' : 'punti'}</span><span class="rn">${d.roman}</span></div>`
      : `<img src="assets/cards/${c.name}.jpg" alt="${d.label}" draggable="false">`;
    const elmi = this.game.opts.war ? `<div class="elmi">${HELMET}<span>${d.elmi}</span></div>` : '';
    return front + elmi;
  }
  makeCard(c) {
    const el = document.createElement('div');
    el.className = 'card';
    el.dataset.uid = c.uid;
    el.dataset.nm = c.name || '';
    el.innerHTML = `<div class="inner"><div class="face-back"></div><div class="face-front">${this.frontHTML(c)}</div></div>`;
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', 'Carta');
    return el;
  }

  buildSeats() {
    this.seatsEl.innerHTML = '';
    for (const p of this.game.players) {
      const d = document.createElement('button');
      d.className = 'seat'; d.dataset.idx = p.idx; d.type = 'button';
      d.setAttribute('aria-label', `Scheda di ${p.idx === this.me ? 'te' : (p.nick || p.character)}`);
      d.innerHTML = `<span class="medal"><img src="assets/chars/${p.character}_face.jpg" alt=""><i class="count"></i><i class="dealer-chip" title="Mazziere">M</i></span><span class="turn-tag"></span>
        <span class="who"><b>${esc(this.label(p.idx))}</b><span class="sub"></span>
        <span class="phases"><i style="background-image:url(assets/phase1.png)"></i><i style="background-image:url(assets/phase2.png)"></i><i style="background-image:url(assets/phase3.png)"></i></span></span>`;
      this.seatsEl.appendChild(d);
    }
  }
  renderSeats() {
    const g = this.game, L = this.L;
    const pickSeats = this.pickableSeats();
    this.seatsEl.style.setProperty('--medal', L.medal + 'px');
    $('#prompt').style.bottom = L.promptBottom != null ? L.promptBottom + 'px' : '';
    for (const d of this.seatsEl.children) {
      const i = +d.dataset.idx, p = g.players[i], h = L.seats[i].head;
      d.style.left = h.x + 'px'; d.style.top = h.y + 'px';
      d.classList.toggle('stack', h.mode === 'stack'); d.classList.toggle('cx', h.mode === 'cx');
      const active = g.turn === i && (g.phase === 'play' || g.phase === 'war');
      d.classList.toggle('turn', active);
      d.classList.toggle('dealer', g.dealer === i);
      const tt = d.querySelector('.turn-tag'); const tx = active ? (i === this.me ? 'Tocca a te' : 'Sta giocando') : '';
      if (tt.textContent !== tx) tt.textContent = tx;
      d.classList.toggle('pick', pickSeats.has(i));
      const sub = p.offline ? '⚠ disconnesso' : `${p.fouls ? `${p.fouls} ${p.fouls === 1 ? 'fallo' : 'falli'}` : ''}${p.attacked ? (p.fouls ? ' · ' : '') + '⚔ ha attaccato' : ''}`;
      d.classList.toggle('offline', !!p.offline);
      const s = d.querySelector('.sub'); if (s.textContent !== sub) s.textContent = sub;
      d.querySelector('.count').textContent = p.hand.length;
      [...d.querySelectorAll('.phases i')].forEach((el, k) => el.classList.toggle('done', p.wins > k));
    }
  }
  // scheda del giocatore: ritratto, potere, stato
  async showSheet(i) {
    const g = this.game, p = g.players[i];
    const pts = p.hand.length;
    audio.sfx('flip');
    await this.modal(`<div class="sheet">
      <img class="sheet-art" src="assets/chars/${p.character}.jpg" alt="${p.character}">
      <div class="sheet-body">
        <h2 class="inscription">${p.character}</h2>
        <p class="muted">${i === this.me ? 'Il tuo personaggio' : p.kind === 'remote' ? `Giocatore online${p.nick ? ' · ' + esc(p.nick) : ''}` : 'Avversario · ' + (LEVELS[this.level]?.label.toLowerCase() || 'bot')}</p>
        <p><b>Potere:</b> ${CHARACTERS[p.character]}</p>
        <table class="score-table">
          <tr><td>Carte in mano</td><td class="r">${pts}</td></tr>
          <tr><td>Manche vinte</td><td class="r">${p.wins} di ${g.opts.winsToWin}</td></tr>
          <tr><td>Anfiteatro</td><td class="r">${p.wins ? PHASES[p.wins - 1] : 'da iniziare'}</td></tr>
          <tr><td>Falli in questa manche</td><td class="r">${p.fouls}</td></tr>
          <tr><td>Guerra</td><td class="r">${p.attacked ? 'già dichiarata' : g.opts.war ? 'disponibile' : 'disattivata'}</td></tr>
        </table>
        <div class="amph">${[0, 1, 2].map((k) => `<i class="${p.wins > k ? 'done' : ''}" style="background-image:url(assets/phase${k + 1}.png)"></i>`).join('')}</div>
      </div></div>`, 'Chiudi');
  }

  // ---------- selezioni ----------
  pickable() {
    const g = this.game, m = this.mode, set = new Set();
    const mine = () => g.players[this.me].hand.forEach((c) => set.add(c.uid));
    if (this.react) { mine(); return set; }
    if (!m) return set;
    switch (m.kind) {
      case 'entry': case 'drawn': case 'feles': case 'gladiator': case 'iulius': case 'vitellius': mine(); break;
      case 'mendicus': if (m.step === 'give') mine(); break;
      case 'turnStart': if (!m.warPick) g.deck.slice(-1).forEach((c) => set.add(c.uid)); else m.ctx.warTargets.forEach((i) => g.players[i].hand.forEach((c) => set.add(c.uid))); break;
      case 'oculus': g.players.forEach((p) => p.hand.forEach((c) => set.add(c.uid))); break;
      case 'coniuratioTarget': case 'tributum': m.ctx.players.forEach((i) => g.players[i].hand.forEach((c) => set.add(c.uid))); break;
      case 'coniuratioSwap': g.players[m.ctx.target].hand.forEach((c) => set.add(c.uid)); break;
      case 'negotium': g.players.forEach((p) => { if (!m.first || g.ownerOf(m.first)?.idx !== p.idx) p.hand.forEach((c) => set.add(c.uid)); }); break;
    }
    if (m.picked) m.picked.forEach((u) => set.delete(u));
    return set;
  }
  pickableSeats() {
    const m = this.mode, s = new Set();
    if (!m) return s;
    if (m.kind === 'coniuratioTarget' || m.kind === 'tributum') m.ctx.players.forEach((i) => s.add(i));
    if (m.kind === 'turnStart' && m.warPick) m.ctx.warTargets.forEach((i) => s.add(i));
    return s;
  }

  onSeat(i) {
    const m = this.mode;
    const picking = m && ((m.kind === 'coniuratioTarget' || m.kind === 'tributum') || (m.kind === 'turnStart' && m.warPick));
    if (!picking) { this.showSheet(i); return; }
    if (m.confirming) this.unconfirm();
    if (m.kind === 'turnStart' && m.warPick && !m.ctx.warTargets.includes(i)) { if (!this.warNope(i)) this.nope('Scegli un avversario evidenziato.'); return; }
    if ((m.kind === 'coniuratioTarget' || m.kind === 'tributum') && !m.ctx.players.includes(i)) { this.nope(i === this.me ? 'Devi scegliere un avversario, non te stesso.' : `${this.name(i)} non può essere scelto ora.`, i === this.me ? ['Autolesionismo? No.', 'Bel tentativo.'] : ['Bersaglio non valido.']); return; }
    if (m.kind === 'coniuratioTarget' && m.ctx.players.includes(i)) this.confirm(`Guardi le carte di <b>${this.name(i)}</b>?`, () => this.resolveMode(i), null);
    if (m.kind === 'tributum' && m.ctx.players.includes(i)) this.confirm(`Fai pescare una carta a <b>${this.name(i)}</b>?`, () => this.resolveMode(i), null);
    if (m.kind === 'turnStart' && m.warPick && m.ctx.warTargets.includes(i)) this.confirm(`Dichiari <b>Guerra</b> a ${this.name(i)}?`, () => this.resolveMode({ war: i }), null);
  }

  // pointer: tocco / trascinamento
  onDown(e) {
    const el = e.target.closest('.card'); if (!el) return;
    audio.init();
    const d = this.down = { el, uid: +el.dataset.uid, x: e.clientX, y: e.clientY, moved: false };
    // pressione lunga: carta a tutto schermo
    if (e.button === 0) d.lp = setTimeout(() => { if (this.down === d && !d.moved && el.classList.contains('up')) { d.zoomed = true; this.zoom(d.uid); } }, 480);
  }

  zoom(uid, force = false) {
    const el = this.els.get(uid); const c = this.game?.cardByUid(uid);
    if (!c || !DEFS[c.name] || (!force && (!el || !el.classList.contains('up')))) return;
    this.unzoom();
    const d = DEFS[c.name];
    const W = innerWidth, H = innerHeight;
    const k = Math.min((H * 0.78) / BASE_H, (W * (W > 900 ? 0.42 : 0.86)) / BASE_W);
    const ov = document.createElement('div'); ov.id = 'zoom';
    const front = this.frontHTML(c);
    const desc = d.kind === 'num' ? '' : `<div class="zoom-text"><h3>${d.label}</h3><p class="pts">${d.pts} punti${this.game.opts.war ? ` · ${d.elmi} ⛑` : ''}</p><p>${d.text || ''}</p><p class="hint">${this.game.top && this.game.top.uid === uid ? 'Pensi di avere una carta uguale? Toccala e premi Scarta. · ' : ''}Tocca per chiudere</p></div>`;
    ov.innerHTML = `<div class="zoom-box"><div class="zoom-card" style="width:${BASE_W * k}px;height:${BASE_H * k}px"><div class="card up" style="transform:scale(${k});transition:none"><div class="inner" style="transition:none"><div class="face-front">${front}</div></div></div></div>${desc}</div>`;
    ov.addEventListener('pointerdown', (e) => { e.stopPropagation(); this.unzoom(); });
    document.body.appendChild(ov);
    this.zoomUid = uid; this.zoomForce = force;
    audio.sfx('flip');
  }
  unzoom() { document.getElementById('zoom')?.remove(); this.zoomUid = null; }
  onMove(e) {
    const d = this.down; if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (Math.hypot(dx, dy) > (d.el.classList.contains('mine') ? 10 : 24)) clearTimeout(d.lp);
    const mine = d.el.classList.contains('mine');
    if (!d.moved && Math.hypot(dx, dy) > 10 && mine && !this.game._over && this.game.phase !== 'war' && !this.cine) {
      d.moved = true; d.el._drag = true; d.el.style.transition = 'none'; d.el.style.zIndex = 900;
      d.el.classList.add('dragging');
      const tEl = this.game.top && this.els.get(this.game.top.uid); tEl?.classList.add('snap-target');
      d.base = d.el.style.transform;
      // centri degli slot della mia mano, a riposo, in coordinate schermo
      d.slots = this.game.players[this.me].hand.map((c) => {
        const r = this.els.get(c.uid)?.getBoundingClientRect();
        return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
      });
      d.cx0 = d.slots[this.game.players[this.me].hand.findIndex((c) => c.uid === d.uid)];
    }
    if (!d.moved) return;
    d.el.style.transform = `translate(${dx}px,${dy}px) ` + d.base;
    // riordino live: slot più vicino al centro della carta trascinata
    const hand = this.game.players[this.me].hand;
    if (!d.cx0 || d.slots.length !== hand.length) return;
    const px = d.cx0.x + dx, py = d.cx0.y + dy;
    let best = -1, bd = Infinity;
    d.slots.forEach((s, k) => { if (!s) return; const q = Math.hypot(s.x - px, (s.y - py) * 1.6); if (q < bd) { bd = q; best = k; } });
    const r0 = this.els.get(d.uid).getBoundingClientRect();
    if (best >= 0 && bd < r0.width * 1.2) {
      const cur = hand.findIndex((c) => c.uid === d.uid);
      if (best !== cur) { this.game.reorder(this.me, d.uid, best); audio.sfx('flip'); }
    }
  }
  onUp(e) {
    const d = this.down; this.down = null; if (!d) return;
    clearTimeout(d.lp);
    if (d.zoomed) return;
    if (d.moved) {
      d.el._drag = false; d.el.style.transition = ''; d.el.classList.remove('dragging');
      this.els.forEach((x) => x.classList.remove('snap-target'));
      const topEl = this.game.top && this.els.get(this.game.top.uid);
      const r = topEl ? topEl.getBoundingClientRect() : null;
      const over = r && e.clientX > r.left - 24 && e.clientX < r.right + 24 && e.clientY > r.top - 24 && e.clientY < r.bottom + 24;
      if (over && this.game.canSnap()) this.snap(d.uid); else this.render();
      return;
    }
    this.onTap(d.uid);
  }

  onTap(uid) {
    const g = this.game; if (!g) return;
    const owner = g.ownerOf(uid);
    const pile = g.top && g.top.uid === uid;
    if (this.react) {
      if (owner && owner.idx === this.me) { const r = this.react; this.react = null; this.hidePrompt(); r.resolve(uid); }
      return;
    }
    const m = this.mode;
    if (m && this.pickable().has(uid)) { this.pickCard(uid); return; }
    if (m && m.confirming) return;
    if (pile && this.sel != null) { this.snap(this.sel); return; }
    if (this.explainTap(uid, owner, pile)) return;
    if (owner && owner.idx === this.me) {
      this.sel = this.sel === uid ? null : uid;
      if (this.sel != null) audio.sfx('flip');
      this.render();
    }
  }

  // alone dorato attorno alle carte di chi sta giocando: scorre da un giocatore all'altro nel senso del giro
  renderTurnGlow(pos) {
    const g = this.game, L = this.L;
    let gl = document.getElementById('turn-glow');
    if (!gl) { gl = document.createElement('div'); gl.id = 'turn-glow'; this.plane.insertBefore(gl, document.getElementById('seats')); }
    let ring = document.getElementById('turn-ring');
    if (!ring) { ring = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); ring.id = 'turn-ring'; this.plane.insertBefore(ring, gl); }
    // anello del giro (senso orario) attorno al centro del tavolo
    const cx = L.W / 2, cy = (L.center.cy + L.myTop) / 2 + 10, rx = Math.min(L.W * 0.3, 430), ry = Math.max(90, (L.myTop - L.center.cy) / 2 + 30);
    const key = [L.W, L.H, cx, cy, rx, ry].map(Math.round).join(',');
    if (ring.dataset.k !== key) {
      ring.dataset.k = key;
      ring.setAttribute('viewBox', `0 0 ${L.W} ${L.H}`); ring.setAttribute('width', L.W); ring.setAttribute('height', L.H);
      // archi orari con punta: sotto→sinistra→sopra→destra (sullo schermo è il senso orario)
      const arc = (a0, a1) => { const p = (a) => [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; const [x0, y0] = p(a0), [x1, y1] = p(a1); return `M${x0},${y0} A${rx},${ry} 0 0 1 ${x1},${y1}`; };
      let h = '<defs><marker id="tr-arrow" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker></defs>';
      for (let k = 0; k < 4; k++) { const a = Math.PI / 2 + k * Math.PI / 2 + 0.25; h += `<path d="${arc(a, a + Math.PI / 2 - 0.5)}" marker-end="url(#tr-arrow)"/>`; }
      ring.innerHTML = h;
    }
    const active = g.turn != null && (g.phase === 'play' || g.phase === 'war');
    if (!active) { gl.style.opacity = 0; return; }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const c of g.players[g.turn].hand) {
      const P = pos.get(c.uid); if (!P) continue;
      const w = BASE_W * P.s, h = BASE_H * P.s, side = Math.abs(P.rot || 0) === 90;
      const bx = P.rot === 90 ? P.x - h : P.x, by = P.rot === -90 ? P.y - w : P.y;
      x0 = Math.min(x0, bx); y0 = Math.min(y0, by); x1 = Math.max(x1, bx + (side ? h : w)); y1 = Math.max(y1, by + (side ? w : h));
    }
    if (x0 === Infinity) { const hd = L.seats[g.turn].head; x0 = hd.x - 60; x1 = hd.x + 60; y0 = hd.y - 40; y1 = hd.y + 60; }
    const pad = 26;
    gl.style.opacity = 1;
    gl.style.transform = `translate(${x0 - pad}px, ${y0 - pad}px)`;
    gl.style.width = (x1 - x0 + pad * 2) + 'px'; gl.style.height = (y1 - y0 + pad * 2) + 'px';
    gl.classList.toggle('mine', g.turn === this.me);
  }
  // carta mia selezionata: fumetto sopra la carta per scartarla come identica + scarti evidenziati
  renderSnapBar() {
    const g = this.game;
    let bar = document.getElementById('snapbar');
    const hand = g.players[this.me].hand;
    const ok = this.sel != null && hand.some((c) => c.uid === this.sel) && g.top && !(this.mode && this.mode.confirming) && g.phase !== 'war' && !this._over;
    const topEl = g.top && this.els.get(g.top.uid);
    this.els.forEach((el) => el.classList.remove('snap-target'));
    if (!ok) { bar?.remove(); return; }
    topEl?.classList.add('snap-target');
    if (!bar) {
      bar = document.createElement('div'); bar.id = 'snapbar';
      bar.innerHTML = `<p></p><div><button class="btn primary" data-a="go">Scarta</button><button class="btn ghost" data-a="no" aria-label="Annulla">✕</button></div>`;
      bar.addEventListener('pointerdown', (e) => e.stopPropagation());
      bar.addEventListener('click', (e) => {
        const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
        audio.init();
        if (a === 'go') this.snap(this.sel); else { this.sel = null; this.render(); }
      });
      this.fx.appendChild(bar);
    }
    bar.querySelector('p').innerHTML = `Uguale a <b>${label(g.top.name)}</b>?`;
    const P = this.lastPos?.get(this.sel); if (!P) return;
    const q = this.proj(P.x + BASE_W * P.s / 2, P.y);
    let top = q.y - 10;
    // se c'è la barra delle richieste sopra la mia fila, il fumetto sale sopra di essa
    const pr = $('#prompt');
    if (!pr.classList.contains('hidden') && !pr.classList.contains('cine-hide')) {
      const r = pr.getBoundingClientRect(), t = this.table.getBoundingClientRect();
      top = Math.min(top, r.top - t.top - 10);
    }
    bar.style.left = q.x + 'px';
    bar.style.top = top + 'px';
  }
  // tocco su qualcosa che ora non si può usare: spiega perché
  explainTap(uid, owner, pile) {
    const g = this.game, m = this.mode;
    const mineCard = owner && owner.idx === this.me;
    if (pile && this.sel == null && !this.react && !(m && m.kind === 'oculus')) { this.zoom(g.top.uid, true); return true; }
    if (m) {
      const k = m.kind;
      if (k === 'turnStart' && m.warPick && owner && !mineCard) return this.warNope(owner.idx) || (this.nope('Tocca un avversario evidenziato.'), true);
      if (k === 'turnStart' && m.warPick && mineCard) { this.nope('Non puoi attaccare te stesso.', ['Guerra civile? Già vista, finisce male.']); return true; }
      if (['drawn', 'feles', 'gladiator', 'vitellius', 'entry'].includes(k) || (k === 'mendicus' && m.step === 'give')) {
        if (!mineCard) { this.nope('Qui devi scegliere una delle tue carte.', ['Giù le mani!', 'Come ti permetti?!', 'Quelle non sono tue, senatore.']); return true; }
      }
      if ((k === 'coniuratioTarget' || k === 'tributum') && mineCard) { this.nope('Devi scegliere un avversario.', ['Autolesionismo? No.', 'Bel tentativo.']); return true; }
      if (k === 'coniuratioSwap' && owner && !mineCard) { this.nope('Puoi sostituire solo una carta dell’avversario che hai scelto.', ['Un nemico alla volta.']); return true; }
      if (k === 'negotium' && m.first && owner && g.ownerOf(m.first)?.idx === owner.idx) { this.nope('La seconda carta deve essere di un altro giocatore.', ['Scambiarsi da soli? Creativo.']); return true; }
      return false;
    }
    if (owner && !mineCard) { this.nope(`Le carte di ${this.name(owner.idx)} non si toccano.`, ['Come ti permetti?!', 'Giù le mani!', 'Ladro di Suburra!']); return true; }
    // un tocco sugli scarti mostra la carta in grande
    if (pile && this.sel == null && !this.react) { this.zoom(uid, true); return true; }
    if (!owner && !pile && g.turn !== this.me) { this.nope(`Non è il tuo turno: tocca a ${this.name(g.turn)}.`, ['Pazienza, senatore.', 'In fila, come al foro!']); return true; }
    return false;
  }
  async snap(uid) {
    this.sel = null;
    const g = this.game;
    if (!g.canSnap()) { this.nope(g.phase === 'war' ? 'Durante la Guerra non si scarta.' : 'C’è un effetto in corso: aspetta che finisca.', ['Un attimo, impaziente!', 'Fermo lì!']); this.render(); return; }
    await g.trySnap(this.me, uid);
    this.render();
  }

  // ---------- richieste al giocatore ----------
  ask(kind, ctx) {
    return new Promise((resolve) => {
      this.mode = { kind, ctx, resolve, picked: [] };
      this.sel = null;
      this.showModePrompt();
      this.render();
    });
  }
  resolveMode(v) {
    const m = this.mode; if (!m) return;
    this.mode = null; this.sel2 = null; if (m.confirming) this.sel = null;
    this.modeTimer = null;
    this.hidePrompt();
    this.closePicker();
    if (m.keepTemp) m.keepTemp.forEach((u) => this.temp.delete(u));
    this.render();
    m.resolve(v);
  }
  timed(ms, fallback) {
    // nessun limite di tempo sulle scelte: decidi con calma
    this.modeTimer = null;
    if (!this.choiceTimers) return;
    this.timerBar(ms);
    { const tok = this.modeTimer = {}; psleep(ms).then(() => { if (this.modeTimer === tok && this.mode) this.resolveMode(fallback()); }); }
  }

  showModePrompt() {
    const m = this.mode, g = this.game, ctx = m.ctx;
    const rand = (a) => a[Math.floor(Math.random() * a.length)];
    switch (m.kind) {
      case 'entry':
        this.prompt('Scegli la tua <b>carta d’ingresso</b>: toccala per guardarla.', []);
        this.timed(TIMES.choice, () => rand(ctx.uids));
        break;
      case 'turnStart': {
        const acts = [{ t: 'Pesca', cls: 'primary', fn: () => this.resolveMode({ draw: true }) }];
        if (g.opts.war) acts.push({ t: 'Dichiara Guerra', cls: 'war' + (ctx.warTargets.length ? '' : ' war-off'), fn: () => {
          if (!ctx.warTargets.length) { this.warNope(null); return; }
          m.warPick = true;
          this.prompt('Chi attacchi? Tocca un avversario evidenziato.', [{ t: 'Annulla', fn: () => { m.warPick = false; this.showModePrompt(); this.render(); } }]);
          this.render();
        } });
        this.prompt('<b>Tocca a te.</b> Pesca dal mazzo' + (ctx.warTargets.length ? ' oppure dichiara Guerra.' : '.'), acts);
        audio.sfx('turn');
        break;
      }
      case 'drawn': {
        const c = g.cardByUid(ctx.uid);
        this.prompt(`Hai pescato <b>${label(c.name)}</b>. Tocca una tua carta per tenerla al suo posto, oppure scartala.`,
          [{ t: `Scarta ${label(c.name)}`, cls: 'primary', fn: () => this.confirm(`Sei sicuro di voler scartare <b>${label(c.name)}</b>?`, () => this.resolveMode({ discard: true }), null) }]);
        break;
      }
      case 'mendicus':
        m.step = 'take';
        this.openPicker(ctx.pile, 'Scegli la carta da prendere dagli scarti', (u) => {
          m.take = u; m.step = 'give'; this.closePicker();
          this.prompt(`Ora tocca la tua carta da scambiare con <b>${label(g.cardByUid(u).name)}</b>.`, [{ t: 'Rinuncia', fn: () => this.resolveMode(null) }]);
          this.render();
        }, [{ t: 'Rinuncia', fn: () => this.resolveMode(null) }]);
        this.timed(TIMES.choice * 2, () => null);
        break;
      case 'oculus':
        this.prompt('<b>Oculus</b>: tocca una carta qualsiasi da guardare.', []);
        this.timed(TIMES.choice, () => rand(ctx.uids));
        break;
      case 'coniuratioTarget':
        this.prompt('<b>Coniuratio</b>: scegli l’avversario di cui guardare le carte.', []);
        this.timed(TIMES.choice, () => rand(ctx.players));
        break;
      case 'coniuratioSwap':
        m.keepTemp = ctx.hand.slice(); ctx.hand.forEach((u) => this.temp.set(u, {}));
        this.prompt('Tocca la carta dell’avversario da sostituire.', []);
        this.timed(TIMES.choice * 2, () => ({ give: rand(ctx.hand), take: rand(ctx.pile) }));
        break;
      case 'feles':
        this.prompt('<b>Feles</b>: scegli una tua carta da scartare.', []);
        this.timed(TIMES.choice, () => rand(ctx.hand));
        break;
      case 'gladiator':
        this.prompt('<b>Gladiator</b>: scegli un’altra tua carta da scartare.', []);
        this.timed(TIMES.choice, () => rand(ctx.hand));
        break;
      case 'negotium':
        this.prompt('<b>Negotium</b>: tocca due carte di due giocatori diversi da scambiare.', []);
        this.timed(TIMES.choice, () => {
          const ps = ctx.players.map((i) => g.players[i]).filter((p) => p.hand.length);
          return { u1: rand(ps[0].hand).uid, u2: rand(ps[1].hand).uid };
        });
        break;
      case 'tributum':
        this.prompt('<b>Tributum</b>: scegli l’avversario che pesca una carta.', []);
        this.timed(TIMES.choice, () => rand(ctx.players));
        break;
      case 'iulius':
        this.prompt('<b>Iulius</b>: scegli due delle nuove carte da guardare.', []);
        this.timed(TIMES.choice, () => ctx.uids.slice(0, 2));
        break;
      case 'vitellius':
        this.prompt('<b>Vitellius</b>: scegli una tua carta da guardare.', []);
        this.timed(TIMES.choice, () => rand(ctx.uids));
        break;
      default:
        this.resolveMode(null);
    }
  }

  // conferma prima di un'azione irreversibile: prompt in basso con Conferma / Annulla
  confirm(html, onYes, sel, sel2 = null) {
    const m = this.mode; if (!m) return;
    const txt = $('#prompt-text'), acts = $('#prompt-actions');
    if (!m.saved) m.saved = { html: txt.innerHTML, nodes: [...acts.childNodes] };
    m.confirming = true;
    this.sel = sel; this.sel2 = sel2; this.render();
    txt.innerHTML = html;
    acts.innerHTML = '';
    const mk = (t, cls, fn) => { const b = document.createElement('button'); b.className = 'btn ' + cls; b.textContent = t; b.onclick = () => { audio.init(); fn(); }; acts.appendChild(b); };
    mk('Annulla', 'ghost', () => this.unconfirm());
    mk('Conferma', 'primary', () => { m.confirming = false; m.saved = null; this.sel = null; this.sel2 = null; onYes(); });
    $('#prompt').classList.remove('hidden');
    audio.sfx('flip');
  }
  unconfirm() {
    const m = this.mode; if (!m || !m.saved) return;
    $('#prompt-text').innerHTML = m.saved.html;
    const acts = $('#prompt-actions'); acts.innerHTML = ''; m.saved.nodes.forEach((n) => acts.appendChild(n));
    m.saved = null; m.confirming = false;
    if (m.kind === 'negotium' && m.first) { this.sel = m.first; this.sel2 = null; } else { this.sel = null; this.sel2 = null; }
    this.render();
  }

  pickCard(uid) {
    const m = this.mode, g = this.game;
    const nm = (u) => label(g.cardByUid(u).name);
    const own = (u) => g.ownerOf(u);
    const whose = (u) => { const o = own(u); return !o ? '' : o.idx === this.me ? 'tua' : `di ${this.name(o.idx)}`; };
    if (m.confirming) this.unconfirm();
    switch (m.kind) {
      case 'entry': case 'oculus': case 'vitellius': this.resolveMode(uid); break;
      case 'feles': case 'gladiator':
        this.confirm(`Sei sicuro di voler scartare <b>questa carta</b>?`, () => this.resolveMode(uid), uid); break;
      case 'drawn': {
        const d = nm(m.ctx.uid);
        this.confirm(`Tieni <b>${d}</b> al posto di questa carta? Quella coperta va negli scarti.`, () => this.resolveMode({ keep: uid }), uid); break;
      }
      case 'turnStart':
        if (m.warPick) { const t = own(uid).idx; this.confirm(`Dichiari <b>Guerra</b> a ${this.name(t)}?`, () => this.resolveMode({ war: t }), null); }
        else this.resolveMode({ draw: true });
        break;
      case 'coniuratioTarget': { const t = own(uid).idx; this.confirm(`Guardi le carte di <b>${this.name(t)}</b>?`, () => this.resolveMode(t), null); break; }
      case 'tributum': { const t = own(uid).idx; this.confirm(`Fai pescare una carta a <b>${this.name(t)}</b>?`, () => this.resolveMode(t), null); break; }
      case 'mendicus':
        this.confirm(`Scambi <b>questa carta</b> con <b>${nm(m.take)}</b> degli scarti?`, () => this.resolveMode({ take: m.take, give: uid }), uid); break;
      case 'coniuratioSwap':
        m.give = uid; m.picked = [uid];
        this.sel = uid;
        this.openPicker(m.ctx.pile, 'Scegli la carta degli scarti da mettere al suo posto', (u) => this.resolveMode({ give: m.give, take: u }), [], (u) => `Metti <b>${nm(u)}</b> al posto della carta ${whose(uid)}?`);
        this.render();
        break;
      case 'negotium':
        if (!m.first) { m.first = uid; m.picked.push(uid); this.sel = uid; this.prompt('Ora tocca la seconda carta, di un altro giocatore.', [{ t: 'Annulla', fn: () => { m.first = null; m.picked = []; this.sel = null; this.showModePrompt(); this.render(); } }]); this.render(); }
        else { const a = m.first; this.confirm(`Scambi la carta ${whose(a)} con la carta ${whose(uid)}?`, () => this.resolveMode({ u1: a, u2: uid }), a, uid); }
        break;
      case 'iulius':
        m.picked.push(uid);
        if (m.picked.length >= Math.min(2, m.ctx.uids.length)) this.resolveMode(m.picked.slice());
        else this.render();
        break;
    }
  }

  askReact(ctx) {
    return new Promise((resolve) => {
      this.react = { resolve, ctx };
      const who = ctx.activator != null ? this.name(ctx.activator) : 'Il tavolo';
      this.prompt(`<b>${label(ctx.effect)}</b> di ${who}. Ti opponi? Tocca il tuo <b>Oppositio</b>.`,
        [{ t: 'Lascia correre', fn: () => { const r = this.react; this.react = null; this.hidePrompt(); r?.resolve(null); this.render(); } }], true);
      this.timerBar(ctx.ms);
      this.render();
    });
  }
  closeReact() {
    if (!this.react) return;
    const r = this.react; this.react = null; this.hidePrompt(); this.render(); r.resolve(null);
  }

  // ---------- prompt e picker ----------
  prompt(html, actions, urgent = false) {
    const p = $('#prompt');
    p.classList.remove('hidden'); p.classList.toggle('urgent', urgent);
    $('#prompt-text').innerHTML = html;
    const a = $('#prompt-actions'); a.innerHTML = '';
    for (const act of actions) {
      const b = document.createElement('button');
      b.className = 'btn ' + (act.cls || ''); b.textContent = act.t; b.onclick = () => { audio.init(); act.fn(); };
      a.appendChild(b);
    }
    $('#prompt-timer').style.transition = 'none'; $('#prompt-timer').style.width = '0';
    if (this.game) this.renderSnapBar();
  }
  timerBar(ms) {
    const t = $('#prompt-timer');
    t.style.transition = 'none'; t.style.width = '100%'; t.getBoundingClientRect();
    t.style.transition = `width ${ms}ms linear`; t.style.width = '0%';
  }
  hidePrompt() { $('#prompt').classList.add('hidden'); if (this.game) this.renderSnapBar(); }

  openPicker(uids, title, onPick, actions, confirmText) {
    this.closePicker();
    const g = this.game;
    const d = document.createElement('div');
    d.className = 'picker';
    d.innerHTML = `<div class="picker-card"><p>${title}</p><div class="picker-grid"></div><small class="picker-hint">Tieni premuta una carta per vederla ingrandita</small></div>`;
    const grid = d.querySelector('.picker-grid');
    for (const u of uids) {
      const c = g.cardByUid(u); if (!c) continue;
      const def = DEFS[c.name];
      const b = document.createElement('button');
      b.className = 'pick-item';
      b.innerHTML = def.kind === 'num' ? `<span class="pn">${def.roman}</span>` : `<img src="assets/cards/${c.name}.jpg" alt="">`;
      b.innerHTML += `<small>${def.label} · ${def.pts}</small>`;
      // pressione lunga o tasto destro: carta a tutto schermo
      b.addEventListener('pointerdown', () => { clearTimeout(b._lpt); b._lp = false; b._lpt = setTimeout(() => { b._lp = true; this.zoom(u, true); }, 480); });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => b.addEventListener(ev, () => clearTimeout(b._lpt)));
      b.addEventListener('contextmenu', (e) => { e.preventDefault(); clearTimeout(b._lpt); b._lp = true; this.zoom(u, true); });
      b.onclick = () => {
        if (b._lp) { b._lp = false; return; }
        if (!confirmText) return onPick(u);
        grid.querySelectorAll('.pick-item').forEach((x) => x.classList.toggle('on', x === b));
        let bar = d.querySelector('.picker-confirm');
        if (!bar) { bar = document.createElement('div'); bar.className = 'picker-confirm'; d.querySelector('.picker-card').appendChild(bar); }
        bar.innerHTML = `<p>${confirmText(u)}</p><div class="prompt-actions"><button class="btn primary">Conferma</button></div>`;
        bar.querySelector('button').onclick = () => onPick(u);
      };
      grid.appendChild(b);
    }
    if (actions && actions.length) {
      const row = document.createElement('div'); row.className = 'prompt-actions';
      for (const act of actions) { const b = document.createElement('button'); b.className = 'btn'; b.textContent = act.t; b.onclick = act.fn; row.appendChild(b); }
      d.querySelector('.picker-card').appendChild(row);
    }
    this.table.appendChild(d);
    this.picker = d;
  }
  closePicker() { this.picker?.remove(); this.picker = null; }

  // ---------- effetti visivi ----------
  tick(text) { const t = $('#ticker'); t.textContent = text; }
  // avviso informativo (stesso riquadro, tono neutro)
  // riquadro di avviso che resta finché non premi OK; restituisce una promessa
  notice(cls, title, text, { pause = false } = {}) {
    this.fx.querySelector('.nope')?.dispatchEvent(new Event('close'));
    const b = document.createElement('div');
    b.className = 'nope ' + cls;
    b.innerHTML = `<b>${title}</b><span>${text}</span><button class="btn primary nope-ok">OK</button>`;
    const paused = pause && !PAUSE.on;
    if (paused) PAUSE.set(true);   // prima di mostrarlo, così la sua entrata non viene congelata
    this.fx.appendChild(b);
    return new Promise((res) => {
      const close = () => {
        if (b._done) return; b._done = true;
        if (paused) PAUSE.set(false);
        b.classList.add('out'); setTimeout(() => b.remove(), 250);
        res();
      };
      b.addEventListener('close', close);
      b.querySelector('.nope-ok').addEventListener('click', (e) => { e.stopPropagation(); audio.init(); close(); });
      b.querySelector('.nope-ok').focus({ preventScroll: true });
    });
  }
  // avviso informativo: la partita aspetta il tuo OK
  info(title, text) { return this.notice('info', title, text, { pause: true }); }
  // avviso "non si può": battuta ironica + motivo breve (resta finché non premi OK)
  nope(reason, quip) {
    const pool = Array.isArray(quip) ? quip : [quip || 'Alt, cittadino!'];
    const q = pool[Math.floor(Math.random() * pool.length)];
    audio.sfx('clack');
    return this.notice('', q, reason);
  }
  warNope(t) {
    const g = this.game, me = g.players[this.me];
    let r = g.warBlock(me, t != null ? g.players[t] : null); if (!r) return false;
    if (r.code === 'none') {
      // nessun bersaglio: spiega il motivo per ciascun avversario
      const opps = g.players.filter((p) => p.idx !== this.me).map((p) => g.warBlock(me, p)).filter(Boolean);
      if (opps.length === 1) r = opps[0];
      else if (opps.length) {
        const short = (b) => ({ weak: `${b.n} carte meno di te`, strong: `${b.n} carte più di te`, last: 'ha appena difeso', tEmpty: 'non ha carte' }[b.code] || 'non attaccabile');
        const quip = opps.some((b) => b.code === 'weak') ? ['Sei uno sciacallo!', 'Con i deboli è facile, eh?'] : opps.some((b) => b.code === 'strong') ? ['Coraggio o follia?', 'Ambizioso, ma no.'] : ['Il nemico non è a tiro.'];
        this.nope(`Nessuno attaccabile (massimo 2 carte di differenza): ${opps.map((b) => `${this.name(b.who)} ${short(b)}`).join(' · ')}.`, quip);
        return true;
      }
    }
    const n = (i) => (i != null ? this.name(i) : '');
    const M = {
      off: ['In questa partita la Guerra è disattivata.', ['Pace forzata, generale.', 'Riponi il gladio.']],
      rp: ['Durante la Res Publica la Guerra è vietata.', ['Pax romana!', 'Il Senato non approva.']],
      holder: [`C’è già una Guerra in corso: si sblocca quando torna il turno di ${r.who != null ? n(r.who) : 'chi l’ha dichiarata'}.`, ['Una guerra alla volta, Cesare.', 'Calma, legionario!']],
      done: ['Hai già dichiarato Guerra in questa manche: una sola a testa.', ['Insaziabile!', 'Roma non è stata costruita in un giorno.']],
      empty: ['Non hai carte con cui combattere.', ['Disarmato e pure arrogante.']],
      none: ['Nessun avversario attaccabile: servono al massimo 2 carte di differenza e non lo stesso difensore di fila.', ['Nessuno da sottomettere, per ora.', 'Il nemico non è a tiro.']],
      self: ['Non puoi attaccare te stesso.', ['Guerra civile? Già vista, finisce male.']],
      tEmpty: [`${n(r.who)} non ha carte.`, ['Infierire su chi non ha nulla?']],
      last: [`${n(r.who)} ha appena difeso: non si attacca lo stesso giocatore due volte di fila.`, ['Lascialo respirare!', 'Accanimento, eh?']],
      weak: [`${n(r.who)} ha ${r.n} carte meno di te: la differenza massima è 2.`, ['Sei uno sciacallo!', 'Con i deboli è facile, eh?', 'Vergogna, centurione!']],
      strong: [`${n(r.who)} ha ${r.n} carte più di te: la differenza massima è 2.`, ['Coraggio o follia?', 'Davide contro Golia? Non oggi.', 'Ambizioso, ma no.']],
    }[r.code];
    this.nope(M[0], M[1]);
    return true;
  }
  flash(text, bad = false) {
    const b = document.createElement('div');
    b.className = 'fx-banner' + (bad ? ' bad' : '');
    b.textContent = text;
    this.fx.appendChild(b);
    setTimeout(() => b.remove(), 3000);
  }
  cardRect(uid) {
    const el = this.els.get(uid); if (!el) return null;
    const r = el.getBoundingClientRect(), t = this.table.getBoundingClientRect();
    return { x: r.left - t.left, y: r.top - t.top, w: r.width, h: r.height };
  }
  // proiezione di un punto del piano del tavolo sullo schermo (coordinate di #table)
  proj(x, y) {
    this.probe.style.left = x + 'px'; this.probe.style.top = y + 'px';
    const r = this.probe.getBoundingClientRect(), t = this.table.getBoundingClientRect();
    return { x: r.left - t.left, y: r.top - t.top };
  }
  pileC() { const C = this.L.center; return { x: C.pile.x + C.cw / 2, y: C.pile.y + C.cw * RATIO / 2 }; }
  handC(i) { const s = this.L.seats[i].grid; return { x: s.x + s.w / 2, y: s.y + Math.min(s.h, 140) / 2 }; }
  figW() { return this.P.portrait ? 150 : 185; }
  dust(x, y) { this.parts.burst('dust', x, y, 14, { speed: 90, spread: 30 }); }
  pileDust() { const C = this.L.center; const q = this.proj(C.pile.x + C.cw / 2, C.pile.y + C.cw * RATIO); this.dust(q.x, q.y); }
  screenFlash(color, ms = 600) {
    const f = document.createElement('div'); f.className = 'fx-flash'; f.style.background = color; f.style.animationDuration = ms + 'ms';
    this.fx.appendChild(f); setTimeout(() => f.remove(), ms);
  }
  quake(big = false) {
    this.plane.classList.remove('quake'); void this.plane.offsetWidth; this.plane.classList.add('quake');
    if (big) this.plane.animate([{ translate: '0 0' }, { translate: '-7px 4px' }, { translate: '6px -3px' }, { translate: '-4px 3px' }, { translate: '0 0' }], { duration: 220, iterations: 7 });
  }
  shock(x, y, size = 260, color) {
    const s = document.createElement('div'); s.className = 'shock';
    s.style.left = x + 'px'; s.style.top = y + 'px'; s.style.width = s.style.height = size + 'px';
    if (color) s.style.borderColor = color;
    this.fxp.appendChild(s);
    s.animate([{ transform: 'translate(-50%,-50%) scale(.1)', opacity: 1 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 0 }], { duration: 700, easing: 'cubic-bezier(.2,.7,.3,1)' }).onfinish = () => s.remove();
  }

  // statua sul tavolo: si alza dal piano come un pezzo degli scacchi dei maghi
  // tiene ogni figura (piedi in x,y) interamente dentro il tavolo
  fitFig(x, y, w) {
    const L = this.L, h = w * 1.5, m = 14;
    return { x: Math.max(w / 2 + m, Math.min(L.W - w / 2 - m, x)), y: Math.max(h + m, Math.min(L.H - m, y)) };
  }
  // palco delle animazioni: centro del tavolo libero, sopra la mia fila
  stage() { const L = this.L; return { x: L.W / 2, y: L.myTop - 24 }; }
  figure(name, x, y, w, { svg, flip = false } = {}) {
    ({ x, y } = this.fitFig(x, y, w));
    const el = document.createElement('div');
    el.className = 'fig';
    el.style.setProperty('--w', w + 'px');
    el.style.transform = `translate3d(${x}px,${y}px,2px)`;
    el.innerHTML = `<div class="fig-shadow"></div><div class="fig-bb"><div class="fig-act">${svg || `<img src="assets/figs/${name}.png" alt="">`}</div></div>`;
    this.fxp.appendChild(el);
    const act = el.querySelector('.fig-act'), bb = el.querySelector('.fig-bb'), sh = el.querySelector('.fig-shadow');
    if (flip) bb.style.transform += ' scaleX(-1)';
    const F = {
      el, act, x, y,
      rise: (ms = 550) => {
        const pil = document.createElement('div'); pil.className = 'pillar'; el.appendChild(pil);
        pil.animate([{ opacity: 0, transform: getComputedStyle(pil).transform + ' scaleY(.2)' }, { opacity: 1 }, { opacity: 0 }], { duration: ms * 1.8 }).onfinish = () => pil.remove();
        sh.animate([{ opacity: 0, transform: 'translate(-50%,-50%) scale(.2)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1)' }], { duration: ms, fill: 'both' });
        const q = this.proj(x, y); this.parts.burst('dust', q.x, q.y, 16, { speed: 110, spread: w * 0.4 }); this.parts.burst('gold', q.x, q.y - 10, 10, { speed: 80, spread: w * 0.3 });
        return act.animate([{ transform: 'translateY(30%) scaleY(0)', opacity: 0, filter: 'brightness(3)' }, { transform: 'translateY(-6%) scaleY(1.08)', opacity: 1, offset: 0.7, filter: 'brightness(1.6)' }, { transform: 'none', opacity: 1, filter: 'none' }], { duration: ms, easing: 'cubic-bezier(.2,.8,.3,1.2)', fill: 'both' }).finished;
      },
      move: (nx, ny, ms = 700, easing = 'ease-in-out') => {
        ({ x: nx, y: ny } = this.fitFig(nx, ny, w));
        const a = el.animate([{ transform: `translate3d(${F.x}px,${F.y}px,2px)` }, { transform: `translate3d(${nx}px,${ny}px,2px)` }], { duration: ms, easing, fill: 'forwards' });
        F.x = nx; F.y = ny; return a.finished;
      },
      play: (frames, opts) => act.animate(frames, opts).finished,
      sink: (ms = 450) => {
        sh.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, fill: 'forwards' });
        return act.animate([{ transform: 'none', opacity: 1 }, { transform: 'translateY(20%) scaleY(0)', opacity: 0, filter: 'brightness(2)' }], { duration: ms, easing: 'ease-in', fill: 'forwards' }).finished.then(() => el.remove());
      },
      fall: (ms = 700) => act.animate([{ transform: 'none' }, { transform: 'rotate(78deg) translateY(10%)', opacity: 0.7 }], { duration: ms, easing: 'cubic-bezier(.5,0,.8,.4)', fill: 'forwards' }).finished,
      at: () => this.proj(F.x, F.y),
    };
    return F;
  }
  legionary(color) {
    return `<svg viewBox="0 0 100 150"><defs><linearGradient id="bz${color}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3d68c"/><stop offset="1" stop-color="#8a5a2b"/></linearGradient></defs>
      <path d="M50 8c-14 0-22 10-22 24v10h44V32c0-14-8-24-22-24z" fill="url(#bz${color})"/>
      <path d="M34 4c10-6 26-6 34 4-10-2-22-2-34 2z" fill="${color}"/><path d="M30 8q20-14 42 0l-4 6q-17-10-34 0z" fill="${color}"/>
      <rect x="36" y="40" width="28" height="8" fill="#5a3a1c"/>
      <path d="M32 50h36l6 46H26z" fill="url(#bz${color})"/><path d="M30 96h40l-4 18H34z" fill="${color}" opacity=".85"/>
      <path d="M36 114h8v30h-8zM56 114h8v30h-8z" fill="url(#bz${color})"/>
      <rect x="4" y="46" width="30" height="62" rx="6" fill="${color}" stroke="#e6c97a" stroke-width="3"/><circle cx="19" cy="77" r="6" fill="#e6c97a"/>
      <path d="M70 70l26-26 3 3-26 26z" fill="#e8e2d0"/><rect x="66" y="70" width="10" height="6" transform="rotate(-45 71 73)" fill="#5a3a1c"/></svg>`;
  }

  // ---------- telecamera cinematica ----------
  async camera(t, { tilt = 32, zoom = 1.3, ms = 700, cy = 0.55 } = {}) {
    // inquadratura fissa: niente più movimenti di camera (animazioni piatte sul tavolo)
    if (this.fastFx || !this.useCamera) return;
    const P = this.P, pl = this.plane;
    pl.style.transformOrigin = '0 0';
    const to = `translate(${P.W / 2}px, ${P.H * cy}px) rotateX(${tilt}deg) scale(${zoom}) translate(${-t.x}px, ${-t.y}px)`;
    const from = this.camT || `translate(${P.W / 2}px, ${P.H * cy}px) rotateX(0deg) scale(1) translate(${-P.W / 2}px, ${-P.H * cy}px)`;
    document.documentElement.style.setProperty('--tilt', tilt + 'deg');
    this.camCy = cy;
    this.camAnim?.cancel();
    this.camAnim = pl.animate([{ transform: from }, { transform: to }], { duration: ms, easing: 'cubic-bezier(.45,0,.2,1)', fill: 'forwards' });
    this.camT = to;
    await this.camAnim.finished.catch(() => {});
  }
  async cameraReset(ms = 650) {
    if (!this.camT) return;
    const P = this.P, pl = this.plane;
    const cy = this.camCy || 0.55;
    const home = `translate(${P.W / 2}px, ${P.H * cy}px) rotateX(0deg) scale(1) translate(${-P.W / 2}px, ${-P.H * cy}px)`;
    const a = pl.animate([{ transform: this.camT }, { transform: home }], { duration: ms, easing: 'cubic-bezier(.45,0,.2,1)', fill: 'forwards' });
    this.camAnim?.cancel(); this.camAnim = a;
    this.camT = null;
    await a.finished.catch(() => {});
    a.cancel(); pl.style.transform = 'none';
    document.documentElement.style.setProperty('--tilt', '0deg');
  }

  // sequenza saltabile: un tocco sullo schermo chiude l'effetto
  beginCine() {
    this.cine = {}; this.cine.p = new Promise((r) => { this.cine.skip = r; });
    this.fx.classList.add('cine');
    $('#prompt').classList.add('cine-hide');
    return this.cine.p;
  }
  async endCine(skipped) {
    this.fx.classList.remove('cine');
    $('#prompt').classList.remove('cine-hide');
    if (skipped) {
      try { speechSynthesis.cancel(); } catch {}
      this.fxp.querySelectorAll('.fig, .shock').forEach((e) => e.remove());
      this.fx.querySelectorAll('.scene, .pop, .pop-glow, .pop-rays, .pop-name, .dim').forEach((e) => e.remove());
      this.els.forEach((el) => { el.style.visibility = ''; });
    }
    await this.cameraReset(skipped ? 250 : 650);
    this.cine = null;
  }
  skip() { if (this.cine) this.cine.skip('skip'); }

  // scena a tutto schermo: pittura se disponibile, altrimenti statua di bronzo su sfondo drammatico
  async scene(name, title, sub, ms = 1900) {
    if (this.fastFx) return;
    const tints = { Pompeii: '#ff6a2a', Pestis: '#7fbf4a', Barbari: '#d8322a', ResPublica: '#e6c97a', Oculus: '#7fb2ff', Manifestum: '#b48cff',
      Coniuratio: '#8a3a9e', Feles: '#f0a030', Negotium: '#e6c97a', Tributum: '#f2c84b', Trepidatio: '#8aa6c8', Mendicus: '#d79a5a',
      Gladiator: '#e0a060', Oppositio: '#5fd0c8', Bellum: '#d8322a', Vittoria: '#ffd98a' };
    const tint = tints[name] || '#e6c97a';
    const has = SCENES.has(name);
    const el = document.createElement('div');
    el.className = 'scene';
    el.style.setProperty('--tint', tint);
    const art = has ? `<div class="scene-img" style="background-image:url(assets/scenes/${name}.jpg)"></div>`
      : `<div class="scene-fallback"><div class="pop-rays"></div><img src="assets/figs/${DEFS[name] ? name : 'Gladiator'}.png" alt=""></div>`;
    el.innerHTML = `${art}<div class="scene-grade"></div><div class="bar top"></div><div class="bar bot"></div>
      <div class="scene-title"><div class="inscription">${title}</div>${sub ? `<small>${sub}</small>` : ''}</div>`;
    this.fx.appendChild(el);
    el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, fill: 'forwards' });
    const img = el.querySelector('.scene-img, .scene-fallback img');
    img?.animate([{ transform: 'scale(1.18) translate(2%, 1%)' }, { transform: 'scale(1.02) translate(-1%, 0)' }], { duration: ms + 300, easing: 'ease-out', fill: 'forwards' });
    el.querySelectorAll('.bar').forEach((b, i) => b.animate([{ transform: `scaleY(0)` }, { transform: 'scaleY(1)' }], { duration: 400, fill: 'forwards', easing: 'ease-out' }));
    el.querySelector('.scene-title').animate([{ opacity: 0, transform: 'translate(-50%, 20px) scale(.92)' }, { opacity: 1, transform: 'translate(-50%, 0) scale(1)' }], { duration: 600, delay: 250, fill: 'both', easing: 'cubic-bezier(.2,.8,.3,1.2)' });
    this.sceneParticles(name);
    await wait(ms);
    await el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' }).finished.catch(() => {});
    el.remove();
  }
  sceneParticles(name) {
    const W = this.P.W, H = this.P.H, b = (k, n, o) => this.parts.burst(k, W / 2, H * 0.5, n, o);
    const rep = (fn, n, gap) => { for (let i = 0; i < n; i++) setTimeout(fn, i * gap); };
    switch (name) {
      case 'Pompeii': rep(() => { this.parts.burst('ember', W * (0.3 + Math.random() * 0.4), H * 0.55, 30, { speed: 260, spread: 60 }); this.parts.burst('ash', 0, 0, 20); }, 8, 200); break;
      case 'Barbari': case 'Bellum': rep(() => this.parts.burst('ember', W / 2, H, 30, { speed: 300, spread: W }), 6, 220); break;
      case 'Pestis': rep(() => b('miasma', 18, { speed: 160, spread: W * 0.8, spreadY: H * 0.5 }), 6, 250); break;
      case 'ResPublica': case 'Negotium': case 'Tributum': case 'Vittoria': rep(() => this.parts.burst('gold', W / 2, H * 0.3, 30, { speed: 260, spread: W * 0.6 }), 6, 220); if (name === 'Vittoria') rep(() => this.parts.burst('petal', 0, 0, 30), 6, 300); break;
      case 'Oculus': case 'Manifestum': case 'Oppositio': rep(() => b('magic', 30, { speed: 200, spread: W * 0.4 }), 6, 220); break;
      default: rep(() => b('dust', 14, { speed: 160, spread: W * 0.6, spreadY: H * 0.3 }), 4, 260);
    }
  }
  // pannello dipinto che si alza dal tavolo dietro l'azione, con cornice d'oro e targa incisa
  tableau(name, at, title) {
    if (!SCENES.has(name)) return null;
    const w = Math.min(this.P.W * 0.5, this.P.portrait ? 320 : 520);
    const label = title || (DEFS[name] ? DEFS[name].label.toUpperCase() : name.toUpperCase());
    const html = `<div class="tableau"><div class="tb-img" style="background-image:url(assets/scenes/${name}.jpg)"></div><div class="tb-glow"></div><div class="tb-plaque"><span class="inscription">${label}</span></div></div>`;
    const f = this.figure('', at.x, at.y - 70, w, { svg: html });
    f.el.classList.add('fig-tableau');
    audio.sfx('rise');
    const up = f.rise(800).then(() => {
      const q = this.proj(at.x, at.y - 70);
      this.parts.burst('dust', q.x, q.y, 30, { speed: 160, spread: w * 0.6 });
      this.sceneParticles(name);
    });
    return { up, down: () => f.sink(600) };
  }
  floatText(i, text, bad = true) {
    const seat = this.seatsEl.querySelector(`.seat[data-idx="${i}"]`); if (!seat) return;
    const r = seat.getBoundingClientRect(), t = this.table.getBoundingClientRect();
    const f = document.createElement('div'); f.className = 'float-txt' + (bad ? ' bad' : '');
    f.textContent = text; f.style.left = (r.left - t.left + this.L.medal / 2) + 'px'; f.style.top = (r.top - t.top) + 'px';
    this.fx.appendChild(f);
    f.animate([{ opacity: 0, transform: 'translate(-50%, 10px) scale(.6)' }, { opacity: 1, transform: 'translate(-50%, -20px) scale(1.25)', offset: 0.25 }, { opacity: 0, transform: 'translate(-50%, -60px) scale(1)' }], { duration: 1400, easing: 'ease-out' }).onfinish = () => f.remove();
  }

  // carta in primo piano stile Hearthstone, poi sbattuta sul tavolo
  async popCard(uid, name, sub) {
    const d = DEFS[name];
    const r = this.cardRect(uid) || { x: this.P.W / 2 - 40, y: this.P.H / 2 - 55, w: 80, h: 110 };
    const real = this.els.get(uid);
    if (real) real.style.visibility = 'hidden';
    const W = this.P.W, H = this.P.H;
    const S = Math.min(2.3, (W * 0.44) / BASE_W, (H * 0.36) / BASE_H);
    const cx = W / 2 - (BASE_W * S) / 2, cy = H * 0.4 - (BASE_H * S) / 2;
    const s0 = r.w / BASE_W;
    const dim = document.createElement('div'); dim.className = 'dim';
    const rays = document.createElement('div'); rays.className = 'pop-rays';
    rays.style.left = (W / 2 - 260) + 'px'; rays.style.top = (H * 0.4 - 260) + 'px';
    const glow = document.createElement('div'); glow.className = 'pop-glow';
    const card = document.createElement('div'); card.className = 'pop';
    card.innerHTML = d.kind === 'spec' ? `<img src="assets/cards/${name}.jpg" alt="">` : '';
    const nm = document.createElement('div'); nm.className = 'pop-name';
    nm.style.left = W / 2 + 'px'; nm.style.top = (H * 0.4 + (BASE_H * S) / 2 + 10) + 'px';
    nm.innerHTML = `<div class="inscription">${d.label.toUpperCase()}</div>${sub ? `<small>${sub}</small>` : ''}`;
    this.fx.append(dim, rays, glow, card, nm);
    const from = `translate(${r.x}px,${r.y}px) scale(${s0}) rotate(0deg)`;
    const mid = `translate(${cx}px,${cy}px) scale(${S}) rotate(-3deg)`;
    const opts = { duration: 380, easing: 'cubic-bezier(.2,.9,.3,1.15)', fill: 'forwards' };
    dim.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, fill: 'forwards' });
    rays.animate([{ opacity: 0, scale: 0.3 }, { opacity: 1, scale: 1 }], { duration: 500, fill: 'forwards' });
    glow.animate([{ transform: from, opacity: 0 }, { transform: `translate(${cx}px,${cy}px) scale(${S}) rotate(-3deg)`, opacity: 1 }], opts);
    nm.animate([{ opacity: 0, translate: '0 12px' }, { opacity: 0, offset: 0.5 }, { opacity: 1, translate: '0 0' }], { duration: 600, fill: 'forwards' });
    audio.sfx('rise');
    await card.animate([{ transform: from }, { transform: mid }], opts).finished;
    card.animate([{ transform: mid }, { transform: `translate(${cx}px,${cy - 6}px) scale(${S * 1.02}) rotate(-2deg)` }], { duration: 650, direction: 'alternate', iterations: 2, easing: 'ease-in-out' });
    await wait(620);
    const back = `translate(${r.x}px,${r.y}px) scale(${s0}) rotate(0deg)`;
    nm.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' });
    rays.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250, fill: 'forwards' });
    dim.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' });
    glow.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 250, fill: 'forwards' });
    await card.animate([{ transform: `translate(${cx}px,${cy - 6}px) scale(${S * 1.02}) rotate(-2deg)` }, { transform: `translate(${cx}px,${cy - 30}px) scale(${S * 1.08}) rotate(-4deg)`, offset: 0.25 }, { transform: back }], { duration: 300, easing: 'cubic-bezier(.6,0,.9,.6)', fill: 'forwards' }).finished;
    [dim, rays, glow, card, nm].forEach((e) => e.remove());
    if (real) real.style.visibility = '';
    const P = this.pileC();
    this.shock(P.x, P.y, this.figW() * 2.4);
    this.quake();
    audio.sfx('slam');
    const q = this.proj(P.x, P.y);
    this.parts.burst('dust', q.x, q.y, 22, { speed: 160, spread: 40 });
    this.parts.burst('spark', q.x, q.y, 14, { speed: 120 });
  }

  runner(name, from, to, w, ms, { hop = 8, delay = 0, svg } = {}) {
    const f = this.figure(name, from.x, from.y, w, { flip: to.x < from.x, svg });
    f.el.style.opacity = 0;
    return wait(delay).then(async () => {
      f.el.style.opacity = 1;
      f.play([{ transform: 'translateY(0)' }, { transform: `translateY(-${hop}%)` }], { duration: 160, iterations: Math.ceil(ms / 160), direction: 'alternate' });
      f.el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150 });
      await f.move(to.x, to.y, ms, 'linear');
      const q = f.at(); this.parts.burst('dust', q.x, q.y, 6, { speed: 60 });
      await f.sink(300);
    });
  }

  coin(toIdx) {
    const P = this.pileC(), T = this.handC(toIdx);
    const f = this.figure('', P.x, P.y, this.figW() * 0.35, { svg: FIG.coin() });
    f.play([{ transform: 'scaleX(1)' }, { transform: 'scaleX(-1)' }], { duration: 220, iterations: 6, direction: 'alternate' });
    audio.sfx('coin');
    f.move(T.x, T.y, 800, 'cubic-bezier(.3,.6,.3,1)').then(() => { audio.sfx('coins'); const q = f.at(); this.parts.burst('gold', q.x, q.y, 16); f.sink(250); });
  }

  // ---------- eventi del motore ----------
  async onEvent(ev) {
    const g = this.game;
    const n = (i) => this.name(i);
    switch (ev.type) {
      case 'mancheStart':
        this.revealAll = false; this.temp.clear(); this.closeModal();
        this.render();
        this.tick('Si distribuiscono le carte');
        audio.sfx('shuffle');
        {
          const first = (ev.dealer + 1) % g.players.length;
          const dl = ev.dealer === this.me ? 'Il mazziere sei <b>tu</b>' : `Il mazziere è <b>${n(ev.dealer)}</b>`;
          const st = first === this.me ? 'il primo turno è <b>tuo</b>' : `il primo turno è di <b>${n(first)}</b>`;
          await this.info(`Manche ${ev.manche}`, `${dl} (medaglia <b>M</b>). Si gioca in <b>senso orario</b>, come indicano le frecce sul tavolo: ${st}. Chi è di turno ha le carte illuminate.`);
        }
        await wait(300); return;
      case 'dealt':
        audio.sfx('deal'); this.render(); await wait(ev.reason ? 900 : 1000); return;
      case 'pompeiiReturned':
        this.flash('Pompeii torna nel mazzo'); await wait(700); return;
      case 'firstDiscard': {
        audio.sfx('flip'); this.render();
        this.tick(`Prima carta degli scarti: ${label(g.cardByUid(ev.uid).name)}`);
        await wait(700); return;
      }
      case 'turn':
        this.render();
        this.tick(ev.p === this.me ? 'Tocca a te' : `Turno di ${n(ev.p)}`);
        // suggerimento una volta per partita (prime partite): lo scarto dell'identica non è ovvio
        if (!this._tipSnap) {
          this._tipSnap = true;
          let seen = 0; try { seen = +localStorage.getItem('arcanus.tipSnap') || 0; localStorage.setItem('arcanus.tipSnap', seen + 1); } catch {}
          if (seen < 3) { await this.info('Suggerimento', 'Se pensi che una tua carta sia <b>uguale</b> a quella in cima agli scarti, toccala e premi <b>Scarta</b>, anche fuori turno. Se sbagli, peschi per penalità.'); }
        }
        await wait(ev.p === this.me ? 150 : 350); return;
      case 'draw':
        audio.sfx('slide'); this.render();
        this.tick(ev.p === this.me ? 'Hai pescato' : `${n(ev.p)} pesca`);
        await wait(ev.p === this.me ? 350 : 650); return;
      case 'blindDraw': {
        if (ev.reason === 'tributum') { this.coin(ev.p); await wait(700); }
        this.floatText(ev.p, `+${ev.uids.length}`);
        if (ev.reason === 'pestis' && ev.p === this.me) audio.sfx('squeak');
        audio.sfx('slide'); this.render();
        const why = { foul: 'per penalità', tributum: 'per Tributum', pestis: 'per Pestis', war: 'dopo la Guerra' }[ev.reason] || '';
        this.tick(`${n(ev.p)} ${this.vb(ev.p, 'pesca', 'peschi')} ${ev.uids.length} ${ev.uids.length === 1 ? 'carta' : 'carte'} ${why}`.trim());
        await wait(500);
        if (ev.p === this.me) {
          const by = this.lastFx && this.lastFx.p != null && this.lastFx.p !== this.me ? this.name(this.lastFx.p) : null;
          const mine = g.players[this.me].character;
          const T = {
            tributum: [`Tributum`, `${by ? `<b>${by}</b> ti ha imposto il tributo` : 'Hai subito Tributum'}: peschi una carta <b>senza guardarla</b>.${mine === 'Claudius' ? ' Ma con il potere di Claudius ora potrai vederla.' : ''}`],
            pestis: [`Pestis`, `La peste colpisce tutti: ognuno pesca una carta <b>senza guardarla</b>.${mine === 'Severus' ? ' Con il potere di Severus ora potrai vederla.' : ''}`],
            war: [`Guerra persa`, `Chi perde la Guerra pesca <b>2 carte</b> senza guardarle.`],
          }[ev.reason];
          if (T) await this.info(T[0], T[1]);
        }
        return;
      }
      case 'discard': {
        audio.sfx('clack'); this.render(); setTimeout(() => this.pileDust(), 380);
        const c = g.cardByUid(ev.uid);
        if (ev.p != null) this.tick(ev.from === 'hand' ? `${n(ev.p)} ${this.vb(ev.p, 'scarta', 'scarti')} ${label(c.name)}` : `${n(ev.p)} ${this.vb(ev.p, 'scarta', 'scarti')} la carta pescata: ${label(c.name)}`);
        await wait(520); return;
      }
      case 'snap': {
        audio.sfx('clack'); this.render(); setTimeout(() => this.pileDust(), 380);
        const c = g.cardByUid(ev.uid);
        this.tick(`${n(ev.p)} ${this.vb(ev.p, 'scarta', 'scarti')} ${label(c.name)} per identità`);
        if (ev.p !== this.me) this.flash(`${n(ev.p)}: ${label(c.name)} uguale!`);
        return;
      }
      case 'foul': {
        audio.sfx('foul');
        this.temp.set(ev.uid, {}); this.render();
        this.els.get(ev.uid)?.classList.add('shake');
        const c = g.cardByUid(ev.uid);
        this.floatText(ev.p, 'Fallo!');
        this.flash(ev.p === this.me ? `Fallo! ${label(c.name)} non è uguale: peschi ${ev.penalty} ${ev.penalty === 1 ? 'carta' : 'carte'}` : `Fallo di ${n(ev.p)}: ${label(c.name)} non è uguale. +${ev.penalty} ${ev.penalty === 1 ? 'carta' : 'carte'}`, true);
        await wait(1500);
        this.temp.delete(ev.uid); this.els.get(ev.uid)?.classList.remove('shake'); this.render();
        return;
      }
      case 'peek': {
        if (ev.p === this.me) {
          audio.sfx('eye');
          ev.uids.forEach((u) => this.temp.set(u, { ring: true }));
          this.render();
          const entry = ev.reason === 'entry';
          // nessun timer: decidi tu quando andare avanti
          const visible = !$('#prompt').classList.contains('hidden');
          let skip;
          const sp = new Promise((r) => { skip = r; });
          const many = ev.uids.length > 1;
          const why = {
            entry: 'La tua <b>carta d’ingresso</b>, la prima a destra. È l’unica che puoi guardare a inizio manche.',
            manifestum: '<b>Manifestum</b>: puoi guardare tutte le tue carte. Poi tornano coperte.',
            coniuratio: '<b>Coniuratio</b>: ecco tutte le carte dell’avversario. Dopo sceglierai quale sostituire.',
            oculus: '<b>Oculus</b>: ecco la carta che hai scelto. Poi torna coperta.',
            Gaius: '<b>Potere di Gaius</b>: hai subito Coniuratio, quindi puoi guardare la carta che ti è stata data. Senza questo potere resterebbe coperta.',
            Flavius: '<b>Potere di Flavius</b>: hai subito Negotium, quindi puoi guardare la carta che hai ricevuto. Senza questo potere resterebbe coperta.',
            Claudius: '<b>Potere di Claudius</b>: hai subito Tributum, quindi puoi guardare la carta che hai pescato. Normalmente si pesca senza guardare.',
            Severus: '<b>Potere di Severus</b>: con Pestis puoi guardare la carta che hai pescato. Normalmente si pesca senza guardare.',
            Vitellius: '<b>Potere di Vitellius</b>: dopo Trepidatio puoi guardare una tua carta, per ritrovare il filo.',
            Iulius: '<b>Potere di Iulius</b>: con Barbari puoi guardare due delle nuove carte.',
          }[ev.reason] || (many ? 'Ecco le carte.' : 'Ecco la carta.');
          const saved = visible ? { html: $('#prompt-text').innerHTML, nodes: [...$('#prompt-actions').childNodes] } : null;
          this.prompt(`${why} ${many ? 'Memorizzale' : 'Memorizzala'} con calma, poi premi Pronto.`, [{ t: 'Pronto', fn: () => skip(), cls: 'primary' }]);
          await sp;
          if (saved) { $('#prompt-text').innerHTML = saved.html; const a = $('#prompt-actions'); a.innerHTML = ''; saved.nodes.forEach((n) => a.appendChild(n)); }
          if (!saved && !this.mode && !this.react) this.hidePrompt();
          ev.uids.forEach((u) => this.temp.delete(u));
          this.render();
        } else {
          ev.uids.forEach((u) => this.eyes.set(u, true)); this.render();
          if (ev.reason !== 'entry') this.tick(`${n(ev.p)} guarda ${ev.uids.length > 1 ? ev.uids.length + ' carte' : 'una carta'}`);
          setTimeout(() => { ev.uids.forEach((u) => this.eyes.delete(u)); this.render(); }, 1300);
          await wait(ev.reason === 'entry' ? 0 : 700);
        }
        return;
      }
      case 'effect': this.lastFx = { name: ev.name, p: ev.p }; return this.effectFx(ev);
      case 'noEffect': this.flash(`${label(ev.name)} senza effetto: c’è Res Publica`); await wait(900); return;
      case 'cancelled': this.flash(`${label(ev.name)} annullata per tutti`); await wait(900); return;
      case 'window':
        if (!ev.eligible.includes(this.me)) this.tick(`${label(ev.name)}: gli avversari possono opporsi…`);
        return;
      case 'windowEnd': return;
      case 'opposed': {
        audio.say('Mi oppongo!');
        this.render(); setTimeout(() => this.pileDust(), 380);
        this.flash(`${n(ev.p)} ${this.vb(ev.p, 'si oppone', 'ti opponi')} a ${label(ev.against)}`);
        const T = this.handC(ev.p), P = this.pileC();
        await this.camera({ x: T.x + (P.x - T.x) * 0.3, y: T.y + (P.y - T.y) * 0.3 }, { tilt: 30, zoom: 1.3, ms: 500 });
        const f = this.figure('', T.x + (P.x - T.x) * 0.3, T.y + (P.y - T.y) * 0.3, this.figW() * 0.7, { svg: FIG.shield() });
        await f.rise(400);
        audio.sfx('shield'); this.shock(f.x, f.y, this.figW() * 2, 'rgba(150,220,255,.9)');
        const q = f.at(); this.parts.burst('magic', q.x, q.y - 40, 30, { speed: 160 });
        await wait(500); f.sink(); await wait(200); await this.cameraReset(450); return;
      }
      case 'swapPile':
        if (ev.by != null) {
          const P = this.pileC(), T = this.handC(ev.p);
          const f = this.figure('', P.x, P.y, this.figW() * 0.75, { svg: FIG.conspirator(), flip: T.x < P.x });
          await f.rise(250); audio.sfx('whoosh');
          await f.move(T.x, T.y - 20, 380, 'cubic-bezier(.5,0,.9,.5)');
          audio.sfx('stab'); const q = f.at(); this.parts.burst('spark', q.x, q.y, 18); f.sink(250);
        }
        audio.sfx('slide'); this.render();
        this.tick(ev.by != null ? `${n(ev.by)} sostituisce una carta di ${n(ev.p)}` : `${n(ev.p)} ${this.vb(ev.p, 'scambia', 'scambi')} una carta con gli scarti`);
        await wait(800);
        if (ev.by != null && ev.p === this.me) {
          const gaius = g.players[this.me].character === 'Gaius';
          await this.info('Coniuratio su di te', `<b>${n(ev.by)}</b> ha visto tutte le tue carte e ne ha sostituita una con una carta degli scarti. ${gaius ? 'Normalmente non sapresti cosa ti è arrivato, ma con il <b>potere di Gaius</b> ora puoi vederla.' : 'Non sai quale carta hai ricevuto: è rimasta coperta.'}`);
        }
        return;
      case 'mendicusPass': this.tick(`${n(ev.p)} ${this.vb(ev.p, 'rinuncia', 'rinunci')} allo scambio`); await wait(400); return;
      case 'negotium':
        audio.sfx('slide'); this.render();
        this.tick(`Scambio tra ${n(ev.a)} e ${n(ev.b)}`);
        await wait(800);
        if ((ev.a === this.me || ev.b === this.me) && this.lastFx?.p !== this.me) {
          const other = ev.a === this.me ? ev.b : ev.a;
          const by = this.lastFx?.p != null ? n(this.lastFx.p) : 'Qualcuno';
          const fl = g.players[this.me].character === 'Flavius';
          await this.info('Negotium', `<b>${by}</b> ha scambiato una tua carta con una di <b>${n(other)}</b>. ${fl ? 'Con il <b>potere di Flavius</b> ora puoi vedere quella che hai ricevuto.' : 'La carta ricevuta resta coperta: non sai cosa ti è arrivato.'}`);
        }
        return;
      case 'shuffleHand': return this.shuffleFx(ev);
      case 'rpStart': {
        audio.sfx('choir'); this.render();
        const who = ev.owner === this.me ? 'il tuo prossimo turno' : `il prossimo turno di ${this.name(ev.owner)}`;
        await this.info(ev.first ? 'Res Publica in apertura!' : 'Res Publica!', `Tutti giocano a carte scoperte fino a${who.slice(1)}. ${ev.first ? 'Niente carta d’ingresso: le vedi già tutte, memorizzale.' : 'Memorizza più che puoi.'}`);
        return;
      }
      case 'rpEnd': this.render(); this.flash('Fine della Res Publica'); await wait(600); return;
      case 'barbariSweep': audio.sfx('shuffle'); this.render(); await wait(900); return;
      case 'power':
        await this.info(ev.p === this.me ? `Potere di ${ev.character}!` : `${n(ev.p)} usa il suo potere`, `<b>${ev.character}</b>: ${CHARACTERS[ev.character]}`);
        return;
      case 'reshuffle': audio.sfx('shuffle'); this.flash('Il mazzo è finito: si rimescolano gli scarti'); await wait(700); return;
      case 'deckEmpty': this.flash('Nessuna carta da pescare'); await wait(600); return;
      case 'war': return this.warFx(ev);
      case 'mancheEnd': return this.mancheEnd(ev);
      case 'gameOver': return this.gameOver(ev);
    }
  }

  async effectFx(ev) {
    const g = this.game;
    const who = ev.p != null ? this.name(ev.p) : 'Il tavolo';
    const name = ev.name;
    this.tick(`${who}: ${label(name)}!`);
    this.render();
    const VOICE = {
      Mendicus: 'Un’elemosina, per pietà…', Oculus: 'Vedo tutto.', Oppositio: 'Mi oppongo!', Coniuratio: 'Tradimento!',
      Feles: 'Attenti al gatto!', Manifestum: 'Rivelati!', Negotium: 'Affare fatto.', Trepidatio: 'Il panico vi assale!',
      Tributum: 'Paga il tributo!', Gladiator: 'Ave, Cesare!', Pestis: 'La peste!', ResPublica: 'Per la Repubblica!',
      Barbari: 'I barbari! Alle armi!', Pompeii: 'Il Vesuvio! Fuggite!',
    };
    audio.say(VOICE[name] || label(name));
    const skipP = this.beginCine();
    let skipped = false;
    const run = (async () => {
      await this.popCard(ev.uid, name, `${who}: ${DEFS[name].text}`);
      const focus = { Gladiator: 'act', Pestis: 'mid', Feles: 'mid', Barbari: 'mid', Pompeii: 'mid', ResPublica: 'mid' }[name] || 'pile';
      const P0 = this.pileC(), M0 = this.L.center.mid;
      const tgt = focus === 'mid' ? M0 : focus === 'act' && ev.p != null ? { x: (P0.x + this.handC(ev.p).x) / 2, y: (P0.y + this.handC(ev.p).y) / 2 } : P0;
      await this.camera(tgt, { tilt: name === 'Pompeii' || name === 'Barbari' ? 38 : 34, zoom: ['Pestis', 'Feles'].includes(name) ? 0.92 : 1.02, cy: 0.74 });
      await this.choreo(ev, name, who);
    })();
    skipped = (await Promise.race([run.then(() => false), skipP.then(() => true)]));
    await this.endCine(skipped);
  }

  async choreo(ev, name, who) {
    const g = this.game;
    // tutte le scene si svolgono al centro del tavolo, ben visibili
    const P = this.stage(), M = this.stage(), w = this.figW();
    const all = g.players.map((p) => p.idx);
    const hop = (f, n = 4, amt = 5, d = 170) => f.play([{ transform: 'translateY(0)' }, { transform: `translateY(-${amt}%)` }], { duration: d, iterations: n, direction: 'alternate' });
    const face = (f, toX) => { f.el.querySelector('.fig-bb').style.transform = `translateX(-50%) rotateX(calc(-1 * var(--tilt))) ${toX < f.x ? 'scaleX(-1)' : ''}`; };
    switch (name) {
      case 'Pestis': {
        audio.sfx('squeak');
        const q = this.proj(P.x, P.y); this.parts.burst('miasma', q.x, q.y, 30, { speed: 90, spread: 70 });
        const runs = [];
        all.forEach((i, k) => { for (let r = 0; r < 2; r++) runs.push(this.runner('', P, { x: this.handC(i).x + (r ? 30 : -30), y: this.handC(i).y }, w * 0.5, 1100 + r * 200, { delay: k * 140 + r * 260, hop: 10, svg: FIG.rat() })); });
        setTimeout(() => audio.sfx('squeak'), 600); setTimeout(() => audio.sfx('squeak'), 1200);
        await Promise.race([Promise.all(runs), wait(2600)]); return;
      }
      case 'Feles': {
        audio.sfx('meow');
        const f = this.figure('', P.x, P.y, w * 0.9, { svg: FIG.cat() });
        await f.rise(450);
        for (const i of all) {
          const T = this.handC(i);
          face(f, T.x); hop(f, 4, 4, 160);
          await f.move(T.x, T.y - 10, 520);
          await f.play([{ transform: 'rotate(0)' }, { transform: 'rotate(-12deg) translateX(8%)' }, { transform: 'rotate(0)' }], { duration: 260 });
          audio.sfx('hiss'); const q = f.at(); this.parts.burst('dust', q.x, q.y, 10, { speed: 80 });
        }
        face(f, P.x); hop(f, 4, 4, 160); await f.move(P.x, P.y, 500);
        audio.sfx('meow'); f.sink(); await wait(250); return;
      }
      case 'Barbari': {
        audio.sfx('horn'); audio.sfx('drums');
        this.screenFlash('rgba(162,50,42,.35)', 700);
        const cols = ['#7a3b1e', '#4a5a2a', '#5a2a4a', '#2a4a5a'];
        const bs = all.map((i, k) => this.figure('', P.x + (k - (all.length - 1) / 2) * w * 0.5, P.y, w * 0.85, { svg: FIG.barbarian(cols[k % 4]) }));
        await Promise.all(bs.map((f) => f.rise(500)));
        audio.sfx('roar');
        await Promise.all(bs.map((f, k) => { const T = this.handC(all[k]); face(f, T.x); hop(f, 6, 6, 150); return f.move(T.x, T.y, 800); }));
        this.quake();
        await Promise.all(bs.map((f) => f.play([{ transform: 'rotate(0)' }, { transform: 'rotate(-14deg)' }, { transform: 'rotate(16deg) scale(1.06)' }, { transform: 'rotate(0)' }], { duration: 420, iterations: 2 })));
        bs.forEach((f) => { const q = f.at(); this.parts.burst('ember', q.x, q.y - w * 0.6, 14, { speed: 140 }); });
        audio.sfx('clash');
        bs.forEach((f) => f.sink(450)); await wait(350); return;
      }
      case 'Gladiator': {
        audio.sfx('roar');
        const f = this.figure('', P.x, P.y, w * 0.95, { svg: FIG.gladiator() });
        await f.rise(500);
        const T = ev.p != null ? this.handC(ev.p) : M;
        face(f, T.x); hop(f, 4, 5, 170);
        await f.move(P.x + (T.x - P.x) * 0.55, P.y + (T.y - P.y) * 0.55, 650);
        for (let k = 0; k < 3; k++) {
          await f.play([{ transform: 'rotate(0)' }, { transform: 'rotate(-12deg) translateX(-6%)' }, { transform: 'rotate(16deg) translateX(12%) scale(1.06)' }, { transform: 'rotate(0)' }], { duration: 360, easing: 'ease-out' });
          audio.sfx('clash'); const q = f.at(); this.parts.burst('spark', q.x + w * 0.3, q.y - w * 0.6, 24, { speed: 150 });
        }
        await f.play([{ transform: 'none' }, { transform: 'translateY(-8%) scale(1.08)' }, { transform: 'none' }], { duration: 500 });
        f.sink(); await wait(250); return;
      }
      case 'Pompeii': {
        audio.sfx('rumble');
        const f = this.figure('', M.x, M.y, w * 1.9, { svg: FIG.volcano() });
        await f.rise(900);
        audio.sfx('boom'); this.quake(true);
        const lava = document.createElement('div'); lava.className = 'fx-lava'; this.fx.appendChild(lava); setTimeout(() => lava.remove(), 3300);
        const q = f.at(), top = { x: q.x, y: q.y - w * 1.9 * 0.62 };
        for (let k = 0; k < 14; k++) setTimeout(() => { this.parts.burst('ember', top.x, top.y, 26, { speed: 260, spread: 24 }); this.parts.burst('smoke', top.x, top.y - 10, 5, { spread: 30 }); }, k * 170);
        for (let k = 0; k < 6; k++) setTimeout(() => this.parts.burst('ash', 0, 0, 25), 500 + k * 300);
        await f.play([{ transform: 'translateX(0)' }, { transform: 'translateX(-1.5%)' }, { transform: 'translateX(1.5%)' }, { transform: 'translateX(0)' }], { duration: 160, iterations: 14 });
        f.sink(700); await wait(600); return;
      }
      case 'ResPublica': {
        audio.sfx('gong'); audio.sfx('choir');
        const ss = [-1, 0, 1].map((d) => this.figure('', M.x + d * w * 0.6, M.y - Math.abs(d) * 20 + 10, w * 0.7, { svg: FIG.senator(d === 0) }));
        await Promise.all(ss.map((f, k) => wait(k * 150).then(() => f.rise(550))));
        ss.forEach((f, k) => { if (k !== 1) f.play([{ transform: 'rotate(0)' }, { transform: `rotate(${k ? 6 : -6}deg)` }, { transform: 'rotate(0)' }], { duration: 900 }); });
        await ss[1].play([{ transform: 'none' }, { transform: 'translateY(-6%)' }, { transform: 'none' }], { duration: 900 });
        const q = ss[1].at(); this.parts.burst('gold', q.x, q.y - w * 0.8, 40, { speed: 170, spread: w });
        await wait(400); ss.forEach((f) => f.sink()); await wait(300); return;
      }
      case 'Oculus': case 'Manifestum': {
        audio.sfx('chime');
        const f = this.figure('', P.x, P.y - 10, w * (name === 'Oculus' ? 0.75 : 1), { svg: FIG.eye() });
        await f.rise(500);
        f.play([{ transform: 'translateY(0)' }, { transform: 'translateY(-12%)' }], { duration: 700, iterations: 2, direction: 'alternate', easing: 'ease-in-out' });
        const q = f.at(); this.parts.burst('magic', q.x, q.y - w * 0.5, 50, { speed: 130, spread: w * 0.6 });
        await f.play([{ transform: 'scale(1)', filter: 'brightness(1)' }, { transform: 'scale(1.15)', filter: 'brightness(1.8)' }, { transform: 'scale(1)', filter: 'brightness(1)' }], { duration: 900 });
        f.sink(); await wait(200); return;
      }
      case 'Coniuratio': {
        audio.sfx('whisper');
        const f = this.figure('', P.x, P.y, w * 0.8, { svg: FIG.conspirator() });
        await f.rise(450);
        hop(f, 6, 3, 200);
        await f.move(P.x - w * 0.4, P.y, 600); face(f, P.x + 100); await f.move(P.x + w * 0.4, P.y, 700);
        audio.sfx('whoosh');
        await f.play([{ transform: 'rotate(0)' }, { transform: 'rotate(-20deg)' }, { transform: 'rotate(12deg)' }, { transform: 'rotate(0)' }], { duration: 500 });
        f.sink(); await wait(200); return;
      }
      case 'Negotium': {
        const a = this.figure('', P.x - w * 0.9, P.y, w * 0.7, { svg: FIG.merchant('#2f6b8a') });
        const b = this.figure('', P.x + w * 0.9, P.y, w * 0.7, { svg: FIG.merchant('#8a2a3a'), flip: true });
        await Promise.all([a.rise(450), b.rise(450)]);
        hop(a, 4, 4); hop(b, 4, 4);
        await Promise.all([a.move(P.x - w * 0.28, P.y, 700), b.move(P.x + w * 0.28, P.y, 700)]);
        audio.sfx('coins');
        await Promise.all([a.play([{ transform: 'none' }, { transform: 'translateY(-5%)' }, { transform: 'none' }], { duration: 250, iterations: 3 }), b.play([{ transform: 'none' }, { transform: 'translateY(-5%)' }, { transform: 'none' }], { duration: 250, iterations: 3 })]);
        const q = this.proj(P.x, P.y); this.parts.burst('gold', q.x, q.y - w * 0.6, 40, { speed: 150 });
        a.sink(); b.sink(); await wait(300); return;
      }
      case 'Tributum': {
        audio.sfx('coins');
        const f = this.figure('', P.x, P.y, w * 0.95, { svg: FIG.chest() });
        await f.rise(450);
        for (let k = 0; k < 3; k++) { const q = f.at(); this.parts.burst('gold', q.x, q.y - w * 0.4, 20, { speed: 170 }); audio.sfx('coin'); await wait(260); }
        f.sink(); await wait(200); return;
      }
      case 'Trepidatio': {
        audio.sfx('whisper');
        const cols = ['#b8862a', '#2f6b8a', '#8a2a3a', '#4a6a2a'];
        const R = w * 0.9;
        const cs = cols.map((c, k) => this.figure('', P.x + Math.cos(k * Math.PI / 2) * R, P.y + Math.sin(k * Math.PI / 2) * R * 0.5, w * 0.45, { svg: FIG.citizen(c) }));
        await Promise.all(cs.map((f) => f.rise(400)));
        cs.forEach((f) => hop(f, 14, 8, 140));
        for (let step = 1; step <= 6; step++) {
          await Promise.all(cs.map((f, k) => { const a = (k + step * 0.5) * Math.PI / 2; const nx = P.x + Math.cos(a) * R, ny = P.y + Math.sin(a) * R * 0.5; face(f, nx); return f.move(nx, ny, 260, 'linear'); }));
        }
        audio.sfx('whisper'); cs.forEach((f) => f.sink(350)); await wait(250); return;
      }
      case 'Mendicus': {
        audio.sfx('coins');
        const f = this.figure('', P.x, P.y, w * 0.8, { svg: FIG.beggar() });
        await f.rise(450);
        await f.play([{ transform: 'rotate(0)' }, { transform: 'rotate(10deg) translateY(4%)' }, { transform: 'rotate(0)' }], { duration: 700, iterations: 2 });
        audio.sfx('coin'); f.sink(); await wait(200); return;
      }
      default: await wait(400);
    }
  }

  async shuffleFx(ev) {
    const g = this.game, p = g.players[ev.p];
    audio.sfx('shuffle');
    const els = p.hand.map((c) => this.els.get(c.uid)).filter(Boolean);
    const C = this.L.center;
    for (const el of els) {
      el.style.transform = el.style.transform.replace(/rotate\([^)]*\)/, '') + ` translate(${Math.random() * 40 - 20}px,${Math.random() * 30 - 15}px) rotate(${Math.random() * 40 - 20}deg)`;
    }
    await wait(350);
    this.render();
    this.tick(ev.reason === 'war' ? `${this.name(ev.p)} rimescola le proprie carte` : `Le carte di ${this.name(ev.p)} vengono mescolate`);
    await wait(650);
    if (ev.p === this.me) {
      if (ev.reason === 'war') await this.info('Carte rimescolate', 'Dopo la Guerra chi ha attaccato <b>rimescola le proprie carte</b>: l’ordine che ricordavi non vale più.');
      else await this.info('Trepidatio', `Le tue carte sono state <b>mescolate</b>: l’ordine che ricordavi non vale più.${g.players[this.me].character === 'Vitellius' ? ' Con il <b>potere di Vitellius</b> ora puoi guardarne una.' : ''}`);
    }
  }

  async warFx(ev) {
    const g = this.game;
    audio.setMode('war'); audio.sfx('horn'); audio.sfx('drums');
    audio.say('Alla guerra!');
    const hud = document.createElement('div'); hud.className = 'war-hud';
    const line = (i, uids, id) => `<div class="war-line"><div><div class="who">${this.name(i)} · ${i === ev.d ? 'difensore' : 'attaccante'}</div>
      <div class="war-cards">${uids.map((u, k) => { const c = g.cardByUid(u), d = DEFS[c.name]; return `<div class="war-card" style="animation-delay:${k * 0.1}s;${d.kind === 'spec' ? `background-image:url(assets/cards/${c.name}.jpg)` : ''}">${d.kind === 'num' ? `<span class="n">${d.roman}</span>` : ''}<span class="h">⛑ ${d.elmi}</span></div>`; }).join('')}</div></div>
      <div class="war-score" id="${id}">0</div></div>`;
    hud.innerHTML = `<div class="inscription war-title" style="font-size:1.3rem">BELLVM</div>${line(ev.d, ev.dUids, 'ws-d')}${line(ev.a, ev.aUids, 'ws-a')}`;
    // lo scontro avviene sulle carte centrali; il tabellone sta sotto, sopra la mia fila: nulla si copre
    const C = this.L.center, cBottom = C.cy + C.cw * RATIO;
    hud.style.top = Math.round(this.proj(C.mid.x, cBottom).y + 12) + 'px';
    this.fx.appendChild(hud);
    const A = this.handC(ev.a), D = this.handC(ev.d), M = { x: C.mid.x, y: cBottom - 4 }, w = this.figW();
    await this.camera(M, { tilt: 34, zoom: 1.0, cy: 0.74 });

    const fa = this.figure('', A.x, A.y, w, { svg: this.legionary(ev.a === this.me ? '#3e7b6f' : '#a2322a') });
    const fd = this.figure('', D.x, D.y, w, { svg: this.legionary(ev.d === this.me ? '#3e7b6f' : '#6a2c8a'), flip: true });
    await Promise.all([fa.rise(), fd.rise()]);
    const march = (f) => f.play([{ transform: 'translateY(0)' }, { transform: 'translateY(-4%)' }], { duration: 200, iterations: 4, direction: 'alternate' });
    march(fa); march(fd);
    await Promise.all([fa.move(M.x - w * 0.45, M.y + 10, 800), fd.move(M.x + w * 0.45, M.y - 10, 800)]);
    const count = async (id, uids) => {
      let s = 0;
      for (const u of uids) { s += DEFS[g.cardByUid(u).name].elmi; const el = hud.querySelector('#' + id); if (el) el.textContent = s; audio.sfx('tick'); await wait(180); }
    };
    const counting = Promise.all([count('ws-d', ev.dUids), count('ws-a', ev.aUids)]);
    for (let k = 0; k < 3; k++) {
      await Promise.all([
        fa.play([{ transform: 'none' }, { transform: 'translateX(18%) rotate(8deg)' }, { transform: 'none' }], { duration: 380 }),
        fd.play([{ transform: 'none' }, { transform: 'translateX(18%) rotate(8deg)' }, { transform: 'none' }], { duration: 380 }),
        wait(190).then(() => { audio.sfx('clash'); const q = this.proj(M.x, M.y); this.parts.burst('spark', q.x, q.y - w * 0.7, 26, { speed: 160 }); }),
      ]);
      await wait(120);
    }
    await counting;
    const winF = ev.winner === ev.a ? fa : fd, loseF = winF === fa ? fd : fa;
    audio.sfx('roar');
    if (ev.winner === this.me) audio.say('Vittoria!');
    await Promise.all([loseF.fall(), winF.play([{ transform: 'none' }, { transform: 'translateY(-10%) scale(1.1)' }, { transform: 'none' }], { duration: 700 })]);
    const res = document.createElement('div'); res.className = 'inscription war-title'; res.style.fontSize = '1.1rem';
    res.textContent = `${ev.winner === this.me ? 'Hai vinto' : `Vince ${this.name(ev.winner)}`}${ev.ea === ev.ed ? ' (pari: vince chi difende)' : ''}`;
    hud.appendChild(res);
    await wait(1300);
    fa.sink(); fd.sink();
    this.floatText(ev.winner === ev.a ? ev.d : ev.a, '+2');
    await this.cameraReset();
    hud.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300 }).onfinish = () => hud.remove();
    audio.setMode('game');
    this.tick(`${this.name(ev.winner === ev.a ? ev.d : ev.a)} ${this.vb(ev.winner === ev.a ? ev.d : ev.a, 'perde', 'perdi')} la Guerra e ${this.vb(ev.winner === ev.a ? ev.d : ev.a, 'pesca', 'peschi')} 2 carte`);
  }

  async mancheEnd(ev) {
    const g = this.game;
    this.mode = null; this.react = null; this.hidePrompt(); this.closePicker();
    this.revealAll = true; this.render();
    await wait(ev.kind === 'pompeii' ? 600 : 900);
    const me = ev.winners.includes(this.me);
    audio.sfx(me ? 'win' : 'crowd');
    if (me) { audio.sfx('roar'); audio.say('Vittoria! Roma ti acclama!'); for (let k = 0; k < 5; k++) setTimeout(() => this.parts.burst('petal', 0, 0, 30), k * 350); }
    // frase del vincitore, con la grammatica giusta se sei tu
    const others = ev.winners.filter((i) => i !== this.me).map((i) => this.name(i));
    const meWin = ev.winners.includes(this.me);
    const subj = meWin ? (others.length ? `Tu e ${others.join(' e ')}` : 'Tu') : others.join(' e ');
    const plural = ev.winners.length > 1;
    const verb = {
      empty: meWin && !plural ? 'hai scartato tutte le carte' : plural ? 'hanno scartato tutte le carte' : 'ha scartato tutte le carte',
      valerius: meWin && !plural ? 'vinci con il potere di Valerius' : 'vince con il potere di Valerius',
      pompeii: meWin && !plural ? 'hai il punteggio più basso' : plural ? 'hanno il punteggio più basso a pari merito' : 'ha il punteggio più basso',
    }[ev.kind] || '';
    const sentence = meWin && !plural ? verb.charAt(0).toUpperCase() + verb.slice(1) : `${subj} ${meWin && plural ? verb.replace('hanno', 'avete') : verb}`;
    // ordine: chi perde in alto, chi vince in basso
    const pts = (p) => p.hand.reduce((s, c) => s + DEFS[c.name].pts, 0);
    const order = g.players.slice().sort((a, b) => {
      const wa = ev.winners.includes(a.idx), wb = ev.winners.includes(b.idx);
      if (wa !== wb) return wa ? 1 : -1;
      return (ev.scores ? ev.scores[b.idx] - ev.scores[a.idx] : pts(b) - pts(a));
    });
    let rows = '';
    for (const p of order) {
      const mini = p.hand.map((c) => { const d = DEFS[c.name]; return `<div class="war-card" style="${d.kind === 'spec' ? `background-image:url(assets/cards/${c.name}.jpg)` : ''}">${d.kind === 'num' ? `<span class="n">${d.roman}</span>` : ''}</div>`; }).join('');
      const score = ev.scores ? ev.scores[p.idx] : pts(p);
      rows += `<tr class="${ev.winners.includes(p.idx) ? 'win' : ''}"><td>${this.name(p.idx)}</td><td><div class="reveal-row">${mini || '—'}</div></td><td class="r">${score} pt</td></tr>`;
    }
    const meP = g.players[this.me];
    const amph = [0, 1, 2].map((k) => `<i class="${meP.wins > k ? 'done' : ''} ${me && meP.wins === k + 1 ? 'new' : ''}" style="background-image:url(assets/phase${k + 1}.png)"></i>`).join('');
    const last = g.players.some((p) => p.wins >= g.opts.winsToWin);
    await this.modal(`<h2 class="inscription">${me ? 'Manche vinta' : 'Manche persa'}</h2>
      <p>${sentence}.</p>
      <table class="score-table">${rows}</table>
      <div><div class="amph">${amph}</div><p class="muted" style="margin-top:6px">Il tuo anfiteatro: ${meP.wins ? PHASES[meP.wins - 1] : 'ancora da iniziare'}</p></div>`,
      last ? 'Continua' : 'Prossima manche');
    this.revealAll = false;
  }

  async gameOver(ev) {
    const me = ev.winner === this.me;
    audio.sfx(me ? 'roar' : 'gong');
    if (me) { audio.say('Ave, costruttore! L’anfiteatro è tuo!'); await this.scene('Vittoria', 'TRIVMPHVS', 'L’anfiteatro è completo', 2600); }
    const choice = await this.modal(`<h2 class="inscription">${me ? 'Anfiteatro completo' : 'Partita finita'}</h2>
      <p>${me ? 'Hai vinto tre manche e il tuo anfiteatro è finito. Roma ti acclama.' : `${this.name(ev.winner)} ha completato l’anfiteatro per primo.`}</p>
      <div class="amph">${[1, 2, 3].map((k) => `<i class="done" style="background-image:url(assets/phase${k}.png)"></i>`).join('')}</div>`,
      'Gioca ancora', 'Menu');
    this.onGameOver?.(choice);
  }

  modal(html, okText, altText) {
    return new Promise((resolve) => {
      const m = $('#modal'), c = $('#modal-card');
      c.innerHTML = html + `<div class="panel-actions" style="justify-content:center">${altText ? `<button class="btn ghost" id="m-alt">${altText}</button>` : ''}<button class="btn primary" id="m-ok">${okText}</button></div>`;
      m.classList.remove('hidden');
      c.querySelector('#m-ok').onclick = () => { this.closeModal(); resolve('ok'); };
      if (altText) c.querySelector('#m-alt').onclick = () => { this.closeModal(); resolve('alt'); };
    });
  }
  closeModal() { $('#modal').classList.add('hidden'); }

  stop() { this.unzoom(); if (this.game) this.game.dead = true; this.onStop?.(); this.game = null; this.hidePrompt(); this.closePicker(); this.fx.innerHTML = ''; }
}
