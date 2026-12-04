// Arcanus — motore delle regole.
// Il flusso è asincrono: le scelte arrivano dagli "agenti" (umano via UI, bot), il tempo da un "clock"
// (reale nel browser, virtuale nelle simulazioni). Ogni modifica di stato chiama onChange; gli eventi
// passano da emit(), che la UI può far durare quanto un'animazione.

import { DEFS, buildDeck, def, isSpecial } from './cards.js';

export class EndSignal extends Error { constructor() { super('manche-over'); } }

const GLOBAL_START = new Set(['Feles', 'Pestis', 'ResPublica', 'Trepidatio', 'Barbari']);
export const TIMES = { oppose: 3000, peek: 5000, choice: 15000 };

export class Game {
  constructor({ players, options = {}, clock, rng = Math.random, onEvent, onChange }) {
    this.opts = { war: true, winsToWin: 3, ...options };
    this.clock = clock;
    this.rng = rng;
    this.onEvent = onEvent || (async () => {});
    this.onChange = onChange || (() => {});
    // personaggi scelti dove indicati, gli altri a caso tra quelli liberi
    const taken = new Set(players.map((p) => p.character).filter(Boolean));
    const pool = shuffle(Object.keys(CHAR_ORDER).filter((c) => !taken.has(c)), rng);
    this.players = players.map((p, i) => ({
      idx: i, name: p.name, nick: p.nick || null, kind: p.kind || 'bot', isHuman: p.kind === 'human', agent: p.agent, character: p.character || pool.shift(),
      hand: [], wins: 0, attacked: false, fouls: 0,
    }));
    this.players.forEach((p) => p.agent.attach?.(this, p.idx));
    this.dealer = Math.floor(rng() * players.length);
    this.deck = []; this.discard = [];
    this.turn = null; this.drawn = null; this.rp = null;
    this.warHolder = null; this.lastDefender = null;
    this.lock = 0; this.phase = 'idle'; this.manche = 0;
    this.result = null; this.history = [];
    this._over = null;
  }

  // ---------- utilità ----------
  get top() { return this.discard.at(-1) || null; }
  n() { return this.players.length; }
  next(i) { return (i + 1) % this.n(); }
  ownerOf(uid) { return this.players.find((p) => p.hand.some((c) => c.uid === uid)) || null; }
  cardByUid(uid) {
    for (const p of this.players) { const c = p.hand.find((x) => x.uid === uid); if (c) return c; }
    return this.discard.find((c) => c.uid === uid) || this.deck.find((c) => c.uid === uid) || (this.drawn?.card.uid === uid ? this.drawn.card : null);
  }
  publicHand(p) { return !!this.rp && p.character !== 'Annius'; }
  changed() { this.onChange(this); }
  async emit(ev) {
    this.history.push(ev.type);
    for (const p of this.players) p.agent.observe?.(ev);
    await this.g(this.onEvent(ev));
  }
  sleep(ms) { return this.g(this.clock.sleep(ms)); }

  // segnale di fine manche: interrompe qualsiasi attesa in corso
  arm() {
    this._over = null;
    this._overP = new Promise((_, rej) => { this._overRej = rej; });
    this._overP.catch(() => {});
  }
  g(p) { return Promise.race([Promise.resolve(p), this._overP]); }
  over(info) {
    if (this._over) return;
    this._over = info;
    this._overRej(new EndSignal());
  }
  check() { if (this._over) throw new EndSignal(); }

  reveal(toIdxs, cards) {
    for (const i of toIdxs) for (const c of cards) this.players[i].agent.learn?.(c.uid, c.name, 'seen');
  }
  revealAll(cards) { this.reveal(this.players.map((p) => p.idx), cards); }
  forgetHand(p) { for (const q of this.players) q.agent.forget?.(p.hand.map((c) => c.uid)); }

  // ---------- mazzo ----------
  drawRaw() {
    if (!this.deck.length) {
      if (this.discard.length <= 1) return null;
      const keep = this.discard.pop();
      this.deck = shuffle(this.discard, this.rng);
      this.discard = [keep];
      this.emit({ type: 'reshuffle' }).catch(() => {});
    }
    return this.deck.pop() || null;
  }
  // una carta finisce coperta nella mano di p; seen = p la vede
  giveCard(p, card, seen = false) {
    p.hand.push(card);
    if (this.publicHand(p)) this.revealAll([card]);
    else if (seen || (this.rp && p.character === 'Annius')) this.reveal([p.idx], [card]);
  }
  async drawBlind(p, count = 1, reason = 'draw') {
    const got = [];
    for (let k = 0; k < count; k++) {
      const c = this.drawRaw();
      if (!c) break;
      this.giveCard(p, c, false);
      got.push(c);
    }
    this.changed();
    if (got.length) await this.emit({ type: 'blindDraw', p: p.idx, uids: got.map((c) => c.uid), reason });
    return got;
  }

  // ---------- partita ----------
  async play() {
    while (!this.players.some((p) => p.wins >= this.opts.winsToWin)) {
      await this.playManche();
      this.dealer = this.next(this.dealer);
    }
    const winner = this.players.find((p) => p.wins >= this.opts.winsToWin);
    this.phase = 'gameover';
    this.changed();
    await this.onEvent({ type: 'gameOver', winner: winner.idx });
    return winner.idx;
  }

  async playManche() {
    this.manche++;
    this.arm();
    this.deck = shuffle(buildDeck(), this.rng);
    // numeri di carta rimescolati: dal numero non si risale al tipo (conta per il gioco online)
    const ids = shuffle(this.deck.map((c) => c.uid), this.rng);
    this.deck.forEach((c, k) => { c.uid = ids[k]; });
    this.discard = []; this.drawn = null; this.rp = null;
    this.warHolder = null; this.lastDefender = null; this.result = null;
    for (const p of this.players) { p.hand = []; p.attacked = false; p.fouls = 0; p.agent.resetManche?.(); }
    this.phase = 'deal';
    this.changed();
    try {
      await this.emit({ type: 'mancheStart', manche: this.manche, dealer: this.dealer });
      for (let r = 0; r < 4; r++) for (let k = 1; k <= this.n(); k++) {
        const p = this.players[(this.dealer + k) % this.n()];
        p.hand.push(this.deck.pop());
      }
      this.changed();
      await this.emit({ type: 'dealt' });
      // prima carta degli scarti (Pompeii torna nel mazzo)
      let first = this.deck.pop();
      while (first.name === 'Pompeii') {
        this.deck.push(first); this.deck = shuffle(this.deck, this.rng);
        await this.emit({ type: 'pompeiiReturned' });
        first = this.deck.pop();
      }
      this.discard.push(first);
      this.revealAll([first]);
      this.phase = 'play';
      this.changed();
      await this.emit({ type: 'firstDiscard', uid: first.uid });
      if (GLOBAL_START.has(first.name)) {
        this.lock++;
        try { await this.resolve(first, null); } finally { this.lock--; }
      }
      if (first.name !== 'Barbari') {
        await this.g(Promise.all(this.players.map((p) => this.entryPeek(p))));
      }
      this.turn = this.next(this.dealer);
      for (;;) {
        await this.playTurn(this.players[this.turn]);
        this.check();
        this.turn = this.next(this.turn);
      }
    } catch (e) {
      if (!(e instanceof EndSignal)) throw e;
    }
    await this.finishManche();
  }

  async entryPeek(p) {
    if (!p.hand.length) return;
    // con la Res Publica in corso le carte sono già tutte scoperte: niente carta d'ingresso da memorizzare
    if (this.rp) return;
    // si guarda sempre la prima carta alla propria destra della fila
    await this.peek(p, [p.hand.at(-1)], 'entry');
  }

  async peek(p, cards, reason) {
    cards = cards.filter(Boolean);
    if (!cards.length) return;
    this.reveal([p.idx], cards);
    // mentre qualcuno memorizza, il tavolo è fermo (niente scarti al volo)
    this.lock++;
    try { await this.emit({ type: 'peek', p: p.idx, uids: cards.map((c) => c.uid), reason, ms: TIMES.peek }); }
    finally { this.lock--; }
  }

  async playTurn(p) {
    this.turn = p.idx;
    if (this.rp && this.rp.owner === p.idx) {
      this.rp = null;
      this.changed();
      await this.emit({ type: 'rpEnd' });
    }
    if (this.warHolder === p.idx) this.warHolder = null;
    this.phase = 'play';
    this.changed();
    await this.emit({ type: 'turn', p: p.idx });
    const targets = this.warTargets(p);
    const start = await this.g(p.agent.decide('turnStart', { warTargets: targets.map((t) => t.idx) }));
    this.check();
    if (start && start.war != null && targets.some((t) => t.idx === start.war)) {
      await this.war(p, this.players[start.war]);
      return;
    }
    const card = this.drawRaw();
    if (!card) { await this.emit({ type: 'deckEmpty' }); return; }
    this.drawn = { card, p: p.idx };
    this.reveal([p.idx], [card]);
    if (this.rp) this.revealAll([card]);
    this.changed();
    await this.emit({ type: 'draw', p: p.idx, uid: card.uid });
    let choice = await this.g(p.agent.decide('drawn', { uid: card.uid, hand: p.hand.map((c) => c.uid) }));
    this.check();
    this.lock++;
    try {
      const slot = choice && choice.keep != null ? p.hand.findIndex((c) => c.uid === choice.keep) : -1;
      this.drawn = null;
      if (slot >= 0) {
        const old = p.hand[slot];
        p.hand[slot] = card;
        if (this.publicHand(p)) this.revealAll([card]);
        await this.toDiscard(old, p, { from: 'hand' });
      } else {
        await this.toDiscard(card, p, { from: 'drawn' });
      }
    } finally { this.lock--; }
  }

  // una carta entra negli scarti; si attiva se speciale e non identica alla cima
  async toDiscard(card, by, { from, noEffect = false } = {}) {
    const identical = this.top && this.top.name === card.name;
    this.discard.push(card);
    this.revealAll([card]);
    this.changed();
    await this.emit({ type: 'discard', p: by ? by.idx : null, uid: card.uid, from, identical });
    this.checkEmpty();
    if (!identical && !noEffect && isSpecial(card)) await this.resolve(card, by);
  }

  checkEmpty() {
    if (this.phase !== 'play') return;
    const empty = this.players.find((p) => p.hand.length === 0);
    if (empty) { this.over({ kind: 'empty', winners: [empty.idx] }); this.check(); }
  }

  // ---------- scarto per identità (fuori turno) ----------
  reorder(pIdx, uid, to) {
    if (this._over) return false;
    const h = this.players[pIdx].hand;
    const i = h.findIndex((c) => c.uid === uid);
    if (i < 0 || i === to) return false;
    const [c] = h.splice(i, 1);
    h.splice(Math.max(0, Math.min(to, h.length)), 0, c);
    this.changed();
    return true;
  }
  canSnap() { return this.phase === 'play' && this.lock === 0 && !this._over; }
  async trySnap(pIdx, uid) {
    if (!this.canSnap() || !this.top) return { ok: false, reason: 'locked' };
    const p = this.players[pIdx];
    const i = p.hand.findIndex((c) => c.uid === uid);
    if (i < 0) return { ok: false, reason: 'gone' };
    const card = p.hand[i];
    this.lock++;
    try {
      if (card.name === this.top.name) {
        p.hand.splice(i, 1);
        this.discard.push(card);
        this.revealAll([card]);
        this.changed();
        this.emit({ type: 'snap', p: pIdx, uid, ok: true }).catch(() => {});
        if (p.hand.length === 0) this.over({ kind: 'empty', winners: [pIdx] });
        return { ok: true };
      }
      await this.foul(p, card);
      return { ok: false, reason: 'foul' };
    } catch (e) {
      if (!(e instanceof EndSignal)) throw e;
      return { ok: false, reason: 'over' };
    } finally { this.lock--; }
  }

  async foul(p, card) {
    p.fouls++;
    this.revealAll([card]);
    await this.emit({ type: 'foul', p: p.idx, uid: card.uid, penalty: p.fouls });
    await this.drawBlind(p, p.fouls, 'foul');
  }

  // ---------- finestre di Oppositio ----------
  // eligible: indici; mode 'any' = un Oppositio annulla per tutti; 'each' = ognuno per sé
  async oppose(card, eligible, mode, activator) {
    eligible = eligible.filter((i) => this.players[i].hand.length > 0);
    const opposed = new Set();
    if (!eligible.length) return opposed;
    let done = false;
    let resolveEarly;
    const early = new Promise((r) => { resolveEarly = r; });
    await this.emit({ type: 'window', name: card.name, eligible, mode, ms: TIMES.oppose, activator: activator?.idx ?? null });
    let pending = eligible.length;
    const handle = async (i, uid) => {
      if (done || uid == null) return;
      const p = this.players[i];
      const c = p.hand.find((x) => x.uid === uid);
      if (!c) return;
      if (c.name !== 'Oppositio') { await this.foul(p, c); return; }
      p.hand.splice(p.hand.indexOf(c), 1);
      this.discard.push(c);
      this.revealAll([c]);
      opposed.add(i);
      this.changed();
      await this.emit({ type: 'opposed', p: i, uid: c.uid, against: card.name });
      if (mode === 'any') { done = true; resolveEarly(); }
    };
    const asks = eligible.map((i) =>
      Promise.resolve(this.players[i].agent.react({ effect: card.name, mode, activator: activator?.idx ?? null, ms: TIMES.oppose }))
        .then((uid) => handle(i, uid))
        .catch((e) => { if (!(e instanceof EndSignal)) throw e; })
        .finally(() => { if (--pending === 0) resolveEarly(); }));
    await this.g(Promise.race([this.clock.sleep(TIMES.oppose), early]));
    done = true;
    await this.g(Promise.race([Promise.all(asks), this.clock.sleep(50)]));
    await this.emit({ type: 'windowEnd' });
    // chi è rimasto senza carte grazie all'Oppositio vince
    this.checkEmpty();
    return opposed;
  }

  others(a) { return this.players.filter((p) => !a || p.idx !== a.idx); }

  // ---------- effetti ----------
  async resolve(card, a) {
    this.check();
    const name = card.name;
    if (this.rp && (name === 'Oculus' || name === 'Manifestum')) {
      await this.emit({ type: 'noEffect', name, why: 'Res Publica' });
      return;
    }
    await this.emit({ type: 'effect', name, p: a ? a.idx : null, uid: card.uid });
    const fx = this['fx' + name];
    if (fx) await fx.call(this, card, a);
    this.changed();
  }

  async choose(p, kind, ctx) {
    return this.g(p.agent.decide(kind, ctx));
  }

  async fxMendicus(card, a) {
    if (!a || !a.hand.length) return;
    const pile = this.discard.filter((c) => c.uid !== card.uid);
    if (!pile.length) return;
    this.reveal([a.idx], pile);
    const ch = await this.choose(a, 'mendicus', { pile: pile.map((c) => c.uid), hand: a.hand.map((c) => c.uid) });
    if (!ch || ch.take == null || ch.give == null) { await this.emit({ type: 'mendicusPass', p: a.idx }); return; }
    const pi = this.discard.findIndex((c) => c.uid === ch.take && c.uid !== card.uid);
    const hi = a.hand.findIndex((c) => c.uid === ch.give);
    if (pi < 0 || hi < 0) return;
    const taken = this.discard[pi], given = a.hand[hi];
    this.discard[pi] = given; a.hand[hi] = taken;
    // Mendicus torna in cima
    this.discard.splice(this.discard.indexOf(card), 1); this.discard.push(card);
    this.reveal([a.idx], [taken]);
    for (const q of this.players) if (q.idx !== a.idx) q.agent.forget?.([taken.uid, given.uid]);
    if (this.publicHand(a)) this.revealAll([taken]);
    this.changed();
    await this.emit({ type: 'swapPile', p: a.idx, took: taken.uid, gave: given.uid });
  }

  async fxOculus(card, a) {
    if (!a) return;
    const all = this.players.flatMap((p) => p.hand.map((c) => c.uid));
    if (!all.length) return;
    const uid = await this.choose(a, 'oculus', { uids: all });
    const owner = this.ownerOf(uid);
    if (!owner) return;
    if (owner.idx !== a.idx) {
      const opp = await this.oppose(card, [owner.idx], 'each', a);
      if (opp.size) return;
    }
    const c = owner.hand.find((x) => x.uid === uid);
    if (c) await this.peek(a, [c], 'oculus');
  }

  async fxOppositio() { /* giocato di turno non ha bersaglio */ }

  async fxConiuratio(card, a) {
    if (!a) return;
    const targets = this.others(a).filter((p) => p.hand.length);
    if (!targets.length) return;
    const t = this.players[await this.choose(a, 'coniuratioTarget', { players: targets.map((p) => p.idx) })] || targets[0];
    const opp = await this.oppose(card, [t.idx], 'each', a);
    if (opp.size || !t.hand.length) return;
    await this.peek(a, [...t.hand], 'coniuratio');
    const pile = this.discard.filter((c) => c.uid !== card.uid);
    if (!pile.length) return;
    this.reveal([a.idx], pile);
    const ch = await this.choose(a, 'coniuratioSwap', { target: t.idx, hand: t.hand.map((c) => c.uid), pile: pile.map((c) => c.uid) });
    const hi = t.hand.findIndex((c) => c.uid === ch?.give);
    const pi = this.discard.findIndex((c) => c.uid === ch?.take && c.uid !== card.uid);
    if (hi < 0 || pi < 0) return;
    const fromPile = this.discard[pi], fromHand = t.hand[hi];
    t.hand[hi] = fromPile; this.discard[pi] = fromHand;
    this.discard.splice(this.discard.indexOf(card), 1); this.discard.push(card);
    for (const q of this.players) if (q.idx !== a.idx) q.agent.forget?.([fromPile.uid]);
    this.reveal([a.idx], [fromPile, fromHand]);
    if (this.rp) this.revealAll([fromPile, fromHand]);
    this.changed();
    await this.emit({ type: 'swapPile', p: t.idx, by: a.idx, took: fromPile.uid, gave: fromHand.uid });
    if (t.character === 'Gaius') await this.peek(t, [fromPile], 'Gaius');
  }

  async fxFeles(card, a) {
    const eligible = this.players.filter((p) => !a || p.idx !== a.idx).map((p) => p.idx);
    const opp = await this.oppose(card, eligible, 'any', a);
    if (opp.size) { await this.emit({ type: 'cancelled', name: 'Feles' }); return; }
    const val = this.players.find((p) => p.character === 'Valerius' && p.hand.length === 1);
    if (val) {
      await this.emit({ type: 'power', p: val.idx, character: 'Valerius' });
      this.over({ kind: 'valerius', winners: [val.idx] });
      this.check();
    }
    const victims = this.players.filter((p) => p.hand.length >= 2);
    const picks = await this.g(Promise.all(victims.map((p) => p.agent.decide('feles', { hand: p.hand.map((c) => c.uid) }))));
    for (let k = 0; k < victims.length; k++) {
      const p = victims[k];
      const c = p.hand.find((x) => x.uid === picks[k]) || p.hand[Math.floor(this.rng() * p.hand.length)];
      p.hand.splice(p.hand.indexOf(c), 1);
      await this.toDiscard(c, p, { from: 'hand', noEffect: true });
    }
  }

  async fxManifestum(card, a) {
    if (a && a.hand.length) await this.peek(a, [...a.hand], 'manifestum');
  }

  async fxNegotium(card, a) {
    if (!a) return;
    const withCards = this.players.filter((p) => p.hand.length);
    if (withCards.length < 2) return;
    const ch = await this.choose(a, 'negotium', { players: withCards.map((p) => p.idx) });
    let p1 = this.ownerOf(ch?.u1), p2 = this.ownerOf(ch?.u2);
    if (!p1 || !p2 || p1 === p2) return;
    const involved = [p1.idx, p2.idx].filter((i) => i !== a.idx);
    const opp = await this.oppose(card, involved, 'each', a);
    if (opp.size) return;
    p1 = this.ownerOf(ch.u1); p2 = this.ownerOf(ch.u2);
    if (!p1 || !p2 || p1 === p2) return;
    const i1 = p1.hand.findIndex((c) => c.uid === ch.u1), i2 = p2.hand.findIndex((c) => c.uid === ch.u2);
    const c1 = p1.hand[i1], c2 = p2.hand[i2];
    p1.hand[i1] = c2; p2.hand[i2] = c1;
    if (this.rp) this.revealAll([c1, c2]);
    this.changed();
    await this.emit({ type: 'negotium', a: p1.idx, b: p2.idx, u1: c1.uid, u2: c2.uid });
    for (const [p, got] of [[p1, c2], [p2, c1]]) {
      if (p.character === 'Flavius' && p.idx !== a.idx) await this.peek(p, [got], 'Flavius');
    }
  }

  async fxTrepidatio(card, a) {
    const victims = this.others(a).filter((p) => p.hand.length > 1).map((p) => p.idx);
    const opp = await this.oppose(card, victims, 'each', a);
    for (const i of victims) {
      if (opp.has(i)) continue;
      const p = this.players[i];
      if (p.hand.length < 2) continue;
      this.forgetHand(p);
      p.hand = shuffle(p.hand, this.rng);
      if (this.publicHand(p)) this.revealAll(p.hand);
      if (this.rp && p.character === 'Annius') this.reveal([p.idx], p.hand);
      this.changed();
      await this.emit({ type: 'shuffleHand', p: i });
      if (p.character === 'Vitellius') {
        const uid = await this.choose(p, 'vitellius', { uids: p.hand.map((c) => c.uid) });
        await this.peek(p, [p.hand.find((c) => c.uid === uid) || p.hand[0]], 'Vitellius');
      }
    }
  }

  async fxTributum(card, a) {
    if (!a) return;
    const targets = this.others(a);
    const t = this.players[await this.choose(a, 'tributum', { players: targets.map((p) => p.idx) })] || targets[0];
    const opp = await this.oppose(card, [t.idx], 'each', a);
    if (opp.size) return;
    const got = await this.drawBlind(t, 1, 'tributum');
    if (t.character === 'Claudius') await this.peek(t, got, 'Claudius');
  }

  async fxGladiator(card, a) {
    if (!a || !a.hand.length) return;
    const uid = await this.choose(a, 'gladiator', { hand: a.hand.map((c) => c.uid) });
    const c = a.hand.find((x) => x.uid === uid) || a.hand[0];
    a.hand.splice(a.hand.indexOf(c), 1);
    const triggers = c.name === 'Barbari' || c.name === 'Pompeii';
    await this.toDiscard(c, a, { from: 'hand', noEffect: !triggers });
  }

  async fxPestis(card, a) {
    const eligible = this.others(a).map((p) => p.idx);
    const opp = await this.oppose(card, eligible, 'each', a);
    const order = [];
    for (let k = 1; k <= this.n(); k++) order.push(this.players[((a ? a.idx : this.dealer) + k) % this.n()]);
    for (const p of order) {
      if (opp.has(p.idx)) continue;
      const got = await this.drawBlind(p, 1, 'pestis');
      if (p.character === 'Severus') await this.peek(p, got, 'Severus');
    }
  }

  async fxResPublica(card, a) {
    const eligible = this.others(a).map((p) => p.idx);
    const opp = await this.oppose(card, eligible, 'any', a);
    if (opp.size) { await this.emit({ type: 'cancelled', name: 'ResPublica' }); return; }
    this.rp = { owner: a ? a.idx : this.dealer };
    for (const p of this.players) {
      if (this.publicHand(p)) this.revealAll(p.hand);
      else this.reveal([p.idx], p.hand);
    }
    this.changed();
    await this.emit({ type: 'rpStart', owner: this.rp.owner, first: !a });
  }

  async fxBarbari() {
    for (const p of this.players) {
      const cards = p.hand.splice(0);
      for (const c of cards) { this.discard.push(c); }
      this.revealAll(cards);
    }
    this.changed();
    await this.emit({ type: 'barbariSweep' });
    for (let r = 0; r < 4; r++) for (const p of this.players) {
      const c = this.drawRaw();
      if (c) this.giveCard(p, c, false);
    }
    this.changed();
    await this.emit({ type: 'dealt', reason: 'barbari' });
    const iul = this.players.find((p) => p.character === 'Iulius');
    if (iul && iul.hand.length) {
      const uids = await this.choose(iul, 'iulius', { uids: iul.hand.map((c) => c.uid) });
      const cards = (Array.isArray(uids) ? uids : []).map((u) => iul.hand.find((c) => c.uid === u)).filter(Boolean).slice(0, 2);
      await this.peek(iul, cards.length ? cards : iul.hand.slice(0, 2), 'Iulius');
    }
  }

  async fxPompeii() {
    this.over({ kind: 'pompeii' });
    this.check();
  }

  // ---------- Guerra ----------
  // perché p non può attaccare t (o nessuno, se t è null): codice + dati per il messaggio
  warBlock(p, t) {
    if (!this.opts.war) return { code: 'off' };
    if (this.rp) return { code: 'rp' };
    if (this.warHolder != null) return { code: 'holder', who: this.warHolder };
    if (p.attacked) return { code: 'done' };
    if (!p.hand.length) return { code: 'empty' };
    if (!t) return this.warTargets(p).length ? null : { code: 'none' };
    if (t.idx === p.idx) return { code: 'self' };
    if (!t.hand.length) return { code: 'tEmpty', who: t.idx };
    if (t.idx === this.lastDefender) return { code: 'last', who: t.idx };
    const diff = t.hand.length - p.hand.length;
    if (Math.abs(diff) > 2) return { code: diff < 0 ? 'weak' : 'strong', who: t.idx, n: Math.abs(diff) };
    return null;
  }
  warTargets(p) {
    if (!this.opts.war || this.rp || this.warHolder != null || p.attacked || !p.hand.length) return [];
    return this.players.filter((t) => t.idx !== p.idx && t.hand.length && t.idx !== this.lastDefender &&
      Math.abs(t.hand.length - p.hand.length) <= 2);
  }

  async war(a, d) {
    this.lock++;
    try {
      a.attacked = true; this.warHolder = a.idx; this.lastDefender = d.idx;
      this.phase = 'war';
      this.revealAll([...a.hand, ...d.hand]);
      this.changed();
      const sum = (p) => p.hand.reduce((s, c) => s + def(c).elmi, 0);
      const ea = sum(a), ed = sum(d);
      const winner = ea > ed ? a : d, loser = winner === a ? d : a;
      await this.emit({ type: 'war', a: a.idx, d: d.idx, ea, ed, winner: winner.idx,
        aUids: a.hand.map((c) => c.uid), dUids: d.hand.map((c) => c.uid) });
      this.phase = 'play';
      this.changed();
      await this.drawBlind(loser, 2, 'war');
      this.forgetHand(a);
      a.hand = shuffle(a.hand, this.rng);
      this.changed();
      await this.emit({ type: 'shuffleHand', p: a.idx, reason: 'war' });
    } finally { this.lock--; }
  }

  // ---------- fine manche ----------
  async finishManche() {
    const info = this._over || { kind: 'none' };
    this.phase = 'end';
    this.drawn = null;
    let winners = info.winners || [];
    let scores = null;
    if (info.kind === 'pompeii') {
      scores = this.players.map((p) => p.hand.reduce((s, c) => s + def(c).pts, 0));
      const min = Math.min(...scores);
      winners = this.players.filter((p, i) => scores[i] === min).map((p) => p.idx);
    }
    for (const i of winners) this.players[i].wins = Math.min(this.opts.winsToWin, this.players[i].wins + 1);
    this.result = { kind: info.kind, winners, scores };
    this.changed();
    await this.onEvent({ type: 'mancheEnd', ...this.result });
  }
}

const CHAR_ORDER = { Annius: 1, Claudius: 1, Flavius: 1, Gaius: 1, Iulius: 1, Severus: 1, Valerius: 1, Vitellius: 1 };

export function shuffle(arr, rng = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// pausa globale: il tempo di gioco si ferma (bot, finestre, timer)
export const PAUSE = {
  on: false,
  listeners: [],
  set(v) {
    if (this.on === v) return;
    this.on = v;
    this.listeners.forEach((f) => { try { f(v); } catch {} });
    if (typeof document !== 'undefined') {
      if (v) { this.held = (document.getAnimations?.() || []).filter((a) => a.playState === 'running'); this.held.forEach((a) => { try { a.pause(); } catch {} }); }
      else { (this.held || []).forEach((a) => { try { if (a.playState === 'paused') a.play(); } catch {} }); this.held = []; }
    }
  },
};
export function psleep(ms) {
  return new Promise((r) => {
    let left = ms, last = performance.now();
    const tick = () => {
      const now = performance.now();
      if (!PAUSE.on) left -= now - last;
      last = now;
      if (left <= 0) r(); else setTimeout(tick, Math.min(left, 100));
    };
    setTimeout(tick, Math.min(ms, 100));
  });
}
export const realClock = {
  now: () => performance.now(),
  sleep: psleep,
};

export { DEFS };
