// Arcanus — bot con memoria imperfetta, tre livelli.
import { DEFS, AVG_PTS, AVG_ELMI } from './cards.js';

export const LEVELS = {
  facile:     { label: 'Facile',     forget: 0.35, confuse: 0.10, react: [2500, 4000], think: [900, 1600], oppose: 0.4,  war: 0.10, warEdge: 99, track: false, pompMargin: 6, keepOpp: false },
  intermedio: { label: 'Intermedio', forget: 0.15, confuse: 0.04, react: [1200, 2500], think: [700, 1200], oppose: 0.75, war: 1,    warEdge: 2,  track: false, pompMargin: 1, keepOpp: true },
  difficile:  { label: 'Difficile',  forget: 0.03, confuse: 0.01, react: [600, 1200],  think: [450, 850],  oppose: 0.95, war: 1,    warEdge: 1,  track: true,  pompMargin: 0, keepOpp: true },
};

const NAMES = Object.keys(DEFS);

export class Bot {
  constructor(level, rng = Math.random) {
    this.L = LEVELS[level];
    this.level = level;
    this.rng = rng;
    this.mem = new Map(); // uid -> nome ricordato (può essere sbagliato)
    this.timers = 0;
  }
  attach(game, idx) { this.game = game; this.idx = idx; }
  get me() { return this.game.players[this.idx]; }
  resetManche() { this.mem.clear(); }
  r(a, b) { return a + this.rng() * (b - a); }
  think() { return this.game.clock.sleep(this.r(...this.L.think)); }

  learn(uid, name) {
    let n = name;
    if (this.rng() < this.L.confuse && this.game.ownerOf(uid)) n = NAMES[Math.floor(this.rng() * NAMES.length)];
    this.mem.set(uid, n);
  }
  forget(uids) { for (const u of uids) this.mem.delete(u); }

  // ---------- osservazione ----------
  observe(ev) {
    const g = this.game;
    if (ev.type === 'turn') {
      // oblio: ogni ricordo di carte in mano può svanire
      for (const p of g.players) for (const c of p.hand) {
        if (this.mem.has(c.uid) && !g.publicHand(p) && this.rng() < this.L.forget) this.mem.delete(c.uid);
      }
    }
    if (['discard', 'snap', 'firstDiscard', 'opposed', 'swapPile'].includes(ev.type)) this.scheduleSnaps();
  }

  known(p) { return p.hand.filter((c) => this.mem.has(c.uid)).map((c) => ({ uid: c.uid, name: this.mem.get(c.uid) })); }
  pts(name) { return DEFS[name]?.pts ?? AVG_PTS; }
  estScore(p) {
    if (p.idx !== this.idx && !this.L.track && !this.game.publicHand(p)) return p.hand.length * AVG_PTS;
    return p.hand.reduce((s, c) => s + (this.mem.has(c.uid) ? this.pts(this.mem.get(c.uid)) : AVG_PTS), 0);
  }
  estElmi(p) {
    if (p.idx !== this.idx && !this.L.track) return p.hand.length * AVG_ELMI;
    return p.hand.reduce((s, c) => s + (this.mem.has(c.uid) ? (DEFS[this.mem.get(c.uid)]?.elmi ?? AVG_ELMI) : AVG_ELMI), 0);
  }
  oppMin() { return Math.min(...this.game.players.filter((p) => p.idx !== this.idx).map((p) => this.estScore(p))); }
  leader() {
    const opps = this.game.players.filter((p) => p.idx !== this.idx && p.hand.length);
    if (!opps.length) return null;
    if (this.level === 'facile') return opps[Math.floor(this.rng() * opps.length)];
    return opps.slice().sort((a, b) => a.hand.length - b.hand.length || b.wins - a.wins)[0];
  }
  worstOwn(exclude = []) {
    const hand = this.me.hand.filter((c) => !exclude.includes(c.uid));
    if (!hand.length) return null;
    let best = null, bestV = -1;
    for (const c of hand) {
      const n = this.mem.get(c.uid);
      let v = n ? this.pts(n) : AVG_PTS;
      if (n === 'Oppositio' && this.L.keepOpp) v -= 4;
      if (v > bestV) { bestV = v; best = c; }
    }
    return { card: best, value: bestV };
  }
  pick(arr) { return arr[Math.floor(this.rng() * arr.length)]; }

  // ---------- scarto per identità ----------
  scheduleSnaps() {
    const g = this.game;
    const top = g.top;
    if (!top || g.phase !== 'play') return;
    const mine = this.me.hand.filter((c) => this.mem.get(c.uid) === top.name);
    if (!mine.length) return;
    const topUid = top.uid;
    let delay = this.r(...this.L.react);
    for (const c of mine) {
      g.clock.sleep(delay).then(async () => {
        const t = g.top;
        if (!t || (t.uid !== topUid && t.name !== top.name)) return;
        if (this.mem.get(c.uid) !== t.name) return;
        for (let k = 0; k < 6 && !g.canSnap() && g.phase === 'play'; k++) await g.clock.sleep(300);
        await g.trySnap(this.idx, c.uid);
      }).catch(() => {});
      delay += this.r(300, 700);
    }
  }

  // ---------- decisioni ----------
  async decide(kind, ctx) {
    await this.think();
    const g = this.game, me = this.me;
    switch (kind) {
      case 'entry': return this.pick(ctx.uids);
      case 'turnStart': return this.turnStart(ctx);
      case 'drawn': return this.drawn(ctx);
      case 'mendicus': {
        const pile = ctx.pile.map((u) => g.cardByUid(u)).filter(Boolean).sort((a, b) => DEFS[a.name].pts - DEFS[b.name].pts);
        const w = this.worstOwn();
        if (pile.length && w && DEFS[pile[0].name].pts < w.value - 1) return { take: pile[0].uid, give: w.card.uid };
        return null;
      }
      case 'oculus': {
        const unknown = me.hand.filter((c) => !this.mem.has(c.uid));
        if (unknown.length) return this.pick(unknown).uid;
        return this.pick(ctx.uids);
      }
      case 'coniuratioTarget': { const l = this.leader(); return l && ctx.players.includes(l.idx) ? l.idx : this.pick(ctx.players); }
      case 'coniuratioSwap': {
        const t = g.players[ctx.target];
        const low = t.hand.slice().sort((a, b) => DEFS[a.name].pts - DEFS[b.name].pts)[0];
        const pile = ctx.pile.map((u) => g.cardByUid(u)).filter(Boolean).sort((a, b) => DEFS[b.name].pts - DEFS[a.name].pts);
        return { give: low.uid, take: pile[0].uid };
      }
      case 'feles': case 'gladiator': {
        const w = this.worstOwn();
        // non scartare Pompeii con Gladiator se non conviene finire
        if (kind === 'gladiator' && w && this.mem.get(w.card.uid) === 'Pompeii' && this.estScore(me) - 20 > this.oppMin()) {
          const alt = this.worstOwn([w.card.uid]);
          if (alt) return alt.card.uid;
        }
        return w ? w.card.uid : ctx.hand[0];
      }
      case 'negotium': {
        const w = this.worstOwn();
        const l = this.leader();
        if (w && l) return { u1: w.card.uid, u2: this.pick(l.hand).uid };
        const ps = ctx.players.slice(0, 2).map((i) => g.players[i]);
        return { u1: this.pick(ps[0].hand).uid, u2: this.pick(ps[1].hand).uid };
      }
      case 'tributum': { const l = this.leader(); return l && ctx.players.includes(l.idx) ? l.idx : this.pick(ctx.players); }
      case 'iulius': return ctx.uids.slice(0, 2);
      case 'vitellius': return this.pick(ctx.uids);
      default: return null;
    }
  }

  turnStart(ctx) {
    const g = this.game, me = this.me;
    if (!ctx.warTargets.length || this.rng() > this.L.war) return { draw: true };
    let best = null, edge = -99;
    for (const i of ctx.warTargets) {
      const t = g.players[i];
      const e = this.estElmi(me) - this.estElmi(t);
      if (e > edge) { edge = e; best = t; }
    }
    if (this.level === 'facile' && this.rng() < 0.5) return { war: this.pick(ctx.warTargets) };
    if (best && edge >= this.L.warEdge) {
      // il difficile attacca solo se conosce almeno metà delle proprie carte
      if (this.level === 'difficile' && this.known(me).length < me.hand.length / 2) return { draw: true };
      return { war: best.idx };
    }
    return { draw: true };
  }

  drawn(ctx) {
    const g = this.game, me = this.me;
    const c = g.cardByUid(ctx.uid);
    const d = DEFS[c.name];
    const ownEst = this.estScore(me);
    const knownPomp = me.hand.find((x) => this.mem.get(x.uid) === 'Pompeii');

    // tengo Pompeii in mano come innesco: lo libero quando sono avanti
    if (knownPomp && c.name !== 'Pompeii') {
      const after = ownEst - 20 + d.pts;
      if (after < this.oppMin() - this.L.pompMargin) return { keep: knownPomp.uid };
    }
    if (c.name === 'Pompeii') {
      if (this.level === 'facile') return this.rng() < 0.6 ? { discard: true } : this.keepWorst();
      if (ownEst < this.oppMin() - this.L.pompMargin) return { discard: true };
      return this.keepWorst();
    }
    if (c.name === 'Oppositio' && this.L.keepOpp) {
      const w = this.worstOwn();
      if (w && w.value >= 7) return { keep: w.card.uid };
      return { discard: true };
    }
    if (c.name === 'Barbari') {
      if (me.hand.length >= 4) return { discard: true };
      const w = this.worstOwn();
      return w && w.value > 20 ? { keep: w.card.uid } : { discard: true };
    }
    if (d.kind === 'spec') {
      if (this.level === 'facile' && this.rng() < 0.25) return this.keepWorst();
      return { discard: true };
    }
    // carta numero
    const w = this.worstOwn();
    if (!w) return { discard: true };
    const known = this.mem.has(w.card.uid);
    if (known && w.value > d.pts) return { keep: w.card.uid };
    if (!known && d.pts <= AVG_PTS - (this.level === 'facile' ? 1 : 3)) return { keep: w.card.uid };
    return { discard: true };
  }
  keepWorst() { const w = this.worstOwn(); return w ? { keep: w.card.uid } : { discard: true }; }

  async react(ctx) {
    const g = this.game, me = this.me;
    const opp = me.hand.find((c) => this.mem.get(c.uid) === 'Oppositio');
    if (!opp) return null;
    const harmful = { Tributum: 1, Pestis: 1, Coniuratio: 1, Negotium: 0.6, Trepidatio: this.known(me).length >= 2 ? 0.8 : 0.1,
      ResPublica: 0.3, Oculus: 0.15, Feles: 0.05 }[ctx.effect] ?? 0;
    if (this.rng() > harmful * this.L.oppose) return null;
    await g.clock.sleep(Math.min(ctx.ms - 300, this.r(this.L.react[0] * 0.4, this.L.react[0] * 0.9)));
    return opp.uid;
  }
}
