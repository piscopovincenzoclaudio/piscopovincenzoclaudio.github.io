// Arcanus — musica ed effetti sintetizzati con Web Audio (nessun file esterno).
// Musica: bordone in Re dorico, tamburo a cornice, lira pizzicata; tre stati (menu, partita, guerra).

const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };
const SCALE = [0, 2, 3, 5, 7, 9, 10]; // dorico
const ROOT = 50; // Re3 (MIDI)
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

class AudioEngine {
  constructor() {
    this.ctx = null;
    this.musicOn = store.get('arc-music') !== '0';
    this.sfxOn = store.get('arc-sfx') !== '0';
    this.mode = 'menu';
    this.step = 0;
    this.nextTime = 0;
    this.timer = null;
    this.melodyPos = 3;
    this.voiceOn = store.get('arc-voice') !== '0';
    this.chordIdx = 0;
  }
  setVoice(on) { this.voiceOn = on; store.set('arc-voice', on ? '1' : '0'); }
  // voce narrante (sintesi vocale del sistema, italiano)
  say(text, { pitch = 0.75, rate = 0.98 } = {}) {
    return; // voci disattivate
    if (!this.voiceOn || !this.sfxOn || !('speechSynthesis' in window)) return;
    try {
      const u = new SpeechSynthesisUtterance(text);
      const vs = speechSynthesis.getVoices();
      const it = vs.filter((v) => /^it/i.test(v.lang));
      const male = it.find((v) => /luca|cosimo|diego|male|uomo|giorgio|google italiano/i.test(v.name)) || it[0];
      if (male) u.voice = male;
      u.lang = 'it-IT'; u.pitch = pitch; u.rate = rate; u.volume = 1;
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    } catch {}
  }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const c = this.ctx;
    this.master = c.createGain(); this.master.gain.value = 0.9; this.master.connect(c.destination);
    this.musicBus = c.createGain(); this.musicBus.gain.value = this.musicOn ? 0.55 : 0; this.musicBus.connect(this.master);
    this.sfxBus = c.createGain(); this.sfxBus.gain.value = this.sfxOn ? 0.9 : 0; this.sfxBus.connect(this.master);
    // riverbero semplice
    this.verb = c.createConvolver();
    const len = c.sampleRate * 2.2, buf = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = buf.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
    this.verb.buffer = buf;
    this.verbGain = c.createGain(); this.verbGain.gain.value = 0.28;
    this.verb.connect(this.verbGain); this.verbGain.connect(this.master);
    this.noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const nd = this.noiseBuf.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    this.startMusic();
  }
  setMusic(on) { this.musicOn = on; store.set('arc-music', on ? '1' : '0'); if (this.musicBus) this.musicBus.gain.setTargetAtTime(on ? 0.55 : 0, this.ctx.currentTime, 0.2); }
  setSfx(on) { this.sfxOn = on; store.set('arc-sfx', on ? '1' : '0'); if (this.sfxBus) this.sfxBus.gain.setTargetAtTime(on ? 0.9 : 0, this.ctx.currentTime, 0.05); }
  setMode(m) { this.mode = m; }

  // ---------- strumenti ----------
  env(g, t, a, peak, d) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); }
  pluck(freq, t, vol = 0.18, dest = this.musicBus) {
    const c = this.ctx, o = c.createOscillator(), o2 = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain();
    o.type = 'triangle'; o.frequency.value = freq; o2.type = 'sawtooth'; o2.frequency.value = freq * 2.001;
    const g2 = c.createGain(); g2.gain.value = 0.15;
    f.type = 'lowpass'; f.frequency.setValueAtTime(freq * 8, t); f.frequency.exponentialRampToValueAtTime(freq * 1.5, t + 0.6);
    o.connect(f); o2.connect(g2); g2.connect(f); f.connect(g); g.connect(dest); g.connect(this.verb);
    this.env(g, t, 0.004, vol, 1.4);
    o.start(t); o2.start(t); o.stop(t + 1.6); o2.stop(t + 1.6);
  }
  drum(t, low = true, vol = 0.5) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(low ? 110 : 190, t); o.frequency.exponentialRampToValueAtTime(low ? 48 : 90, t + 0.18);
    o.connect(g); g.connect(this.musicBus); this.env(g, t, 0.003, vol, low ? 0.35 : 0.15);
    o.start(t); o.stop(t + 0.5);
    const n = c.createBufferSource(), nf = c.createBiquadFilter(), ng = c.createGain();
    n.buffer = this.noiseBuf; nf.type = 'bandpass'; nf.frequency.value = low ? 400 : 1800; nf.Q.value = 0.8;
    n.connect(nf); nf.connect(ng); ng.connect(this.musicBus); this.env(ng, t, 0.002, vol * 0.25, 0.08);
    n.start(t); n.stop(t + 0.15);
  }
  drone() {
    const c = this.ctx;
    this.droneGain = c.createGain(); this.droneGain.gain.value = 0;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 520; f.Q.value = 2;
    const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 0.07; lg.gain.value = 220; lfo.connect(lg); lg.connect(f.frequency); lfo.start();
    for (const [m, det] of [[ROOT - 12, -4], [ROOT - 12, 5], [ROOT - 5, 0]]) {
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = det; o.connect(f); o.start();
    }
    f.connect(this.droneGain); this.droneGain.connect(this.musicBus); this.droneGain.connect(this.verb);
    this.droneGain.gain.setTargetAtTime(0.06, c.currentTime, 2);
  }
  startMusic() {
    this.drone();
    this.nextTime = this.ctx.currentTime + 0.2;
    this.timer = setInterval(() => this.schedule(), 60);
  }
  schedule() {
    const c = this.ctx;
    const bpm = this.mode === 'war' ? 120 : this.mode === 'game' ? 86 : 64;
    const sp = 60 / bpm / 2; // crome
    while (this.nextTime < c.currentTime + 0.25) {
      const t = this.nextTime, s = this.step % 16;
      if (this.mode !== 'menu') {
        const pat = this.mode === 'war' ? [1, 0, 1, 0, 2, 0, 1, 1, 1, 0, 1, 0, 2, 0, 2, 2] : [1, 0, 0, 0, 2, 0, 0, 0, 1, 0, 1, 0, 2, 0, 0, 0];
        if (pat[s] === 1) this.drum(t, true, this.mode === 'war' ? 0.6 : 0.42);
        if (pat[s] === 2) this.drum(t, false, 0.25);
      }
      const density = this.mode === 'war' ? 0.7 : this.mode === 'game' ? 0.42 : 0.3;
      if ((s % 2 === 0 && Math.random() < density) || s === 0) {
        this.melodyPos = Math.max(0, Math.min(13, this.melodyPos + [-2, -1, -1, 0, 1, 1, 2][Math.floor(Math.random() * 7)]));
        const deg = this.melodyPos, oct = Math.floor(deg / 7);
        const note = ROOT + 12 + SCALE[deg % 7] + oct * 12;
        this.pluck(mtof(note), t, this.mode === 'menu' ? 0.12 : 0.15);
        if (s === 0 && Math.random() < 0.5) this.pluck(mtof(note - 12 + 7), t + 0.01, 0.08);
      }
      if (this.mode === 'war' && s % 8 === 0) this.brass(t, ROOT + (s === 0 ? 0 : 3));
      if (s === 0 && this.step % 32 === 0) this.choir(t, 60 / bpm * 8);
      this.nextTime += sp; this.step++;
    }
  }
  brass(t, m, dest = this.musicBus, dur = 0.5, vol = 0.12) {
    const c = this.ctx, f = c.createBiquadFilter(), g = c.createGain();
    f.type = 'lowpass'; f.frequency.setValueAtTime(300, t); f.frequency.linearRampToValueAtTime(2200, t + 0.12); f.frequency.exponentialRampToValueAtTime(600, t + dur);
    for (const d of [-6, 6]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = d; o.connect(f); o.start(t); o.stop(t + dur + 0.1); }
    f.connect(g); g.connect(dest); g.connect(this.verb);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.06); g.gain.setValueAtTime(vol, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }
  // coro: dente di sega filtrato su formanti "a"
  choir(t, dur, dest = this.musicBus, vol = 0.05, chord) {
    const c = this.ctx;
    const chords = [[0, 3, 7], [-2, 2, 5], [-4, 0, 3], [-5, -1, 2]];
    const ch = chord || chords[this.chordIdx++ % chords.length];
    for (const iv of ch) {
      const o = c.createOscillator(), o2 = c.createOscillator(), g = c.createGain();
      o.type = 'sawtooth'; o2.type = 'sawtooth';
      o.frequency.value = mtof(ROOT + iv); o2.frequency.value = mtof(ROOT + iv) * 1.004;
      const vib = c.createOscillator(), vg = c.createGain(); vib.frequency.value = 5; vg.gain.value = 3; vib.connect(vg); vg.connect(o.detune); vg.connect(o2.detune); vib.start(t); vib.stop(t + dur + 0.5);
      const mix = c.createGain(); mix.gain.value = 0.5; o.connect(mix); o2.connect(mix);
      for (const [f, q, a] of [[730, 8, 1], [1090, 10, 0.5], [2440, 12, 0.25]]) {
        const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q;
        const ga = c.createGain(); ga.gain.value = a; mix.connect(bp); bp.connect(ga); ga.connect(g);
      }
      g.connect(dest); g.connect(this.verb);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.3); g.gain.setValueAtTime(vol, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.start(t); o2.start(t); o.stop(t + dur + 0.1); o2.stop(t + dur + 0.1);
    }
  }
  // metallo: parziali inarmoniche che decadono (spade, scudi, gong)
  metal(t, f0 = 520, vol = 0.25, dec = 1.2) {
    const c = this.ctx;
    for (const [r, a] of [[1, 1], [2.76, 0.6], [5.4, 0.4], [8.93, 0.25], [13.3, 0.15]]) {
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'sine'; o.frequency.value = f0 * r * (0.99 + Math.random() * 0.02);
      o.connect(g); g.connect(this.sfxBus); g.connect(this.verb);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol * a, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + dec / r * 1.5);
      o.start(t); o.stop(t + dec * 1.6);
    }
    this.noise(t, 0.05, 'highpass', 4000, vol * 1.2);
  }
  crowdRoar(t, dur = 2.5, vol = 0.4) {
    const c = this.ctx;
    for (const [f, q] of [[500, 0.8], [900, 1.2], [1500, 1.5], [2600, 2]]) {
      const n = c.createBufferSource(), bp = c.createBiquadFilter(), g = c.createGain(), lfo = c.createOscillator(), lg = c.createGain();
      n.buffer = this.noiseBuf; n.loop = true; bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q;
      lfo.frequency.value = 3 + Math.random() * 5; lg.gain.value = vol * 0.12; lfo.connect(lg); lg.connect(g.gain);
      n.connect(bp); bp.connect(g); g.connect(this.sfxBus); g.connect(this.verb);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol * 0.3, t + 0.4); g.gain.setValueAtTime(vol * 0.3, t + dur * 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      n.start(t); n.stop(t + dur + 0.1); lfo.start(t); lfo.stop(t + dur + 0.1);
    }
    for (let i = 0; i < 8; i++) this.tone(t + 0.2 + Math.random() * dur * 0.5, 300 + Math.random() * 400, 0.3, 'sawtooth', 0.015, 500 + Math.random() * 300);
  }
  noise(t, dur, type, freq, vol, q = 1, sweepTo) {
    const c = this.ctx, n = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    n.buffer = this.noiseBuf; n.loop = true; f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    n.connect(f); f.connect(g); g.connect(this.sfxBus);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.02, dur / 4)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    n.start(t); n.stop(t + dur + 0.05);
  }
  tone(t, freq, dur, type = 'sine', vol = 0.2, glideTo) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + dur);
    o.connect(g); g.connect(this.sfxBus); this.env(g, t, 0.005, vol, dur);
    o.start(t); o.stop(t + dur + 0.05);
  }

  // ---------- effetti ----------
  sfx(name) {
    if (!this.ctx || !this.sfxOn) return;
    const t = this.ctx.currentTime + 0.01;
    switch (name) {
      case 'slide': this.noise(t, 0.16, 'bandpass', 2400, 0.25, 0.7, 900); break;
      case 'flip': this.noise(t, 0.08, 'highpass', 3000, 0.18); this.noise(t + 0.06, 0.06, 'bandpass', 1500, 0.12); break;
      case 'clack': this.noise(t, 0.09, 'bandpass', 1200, 0.5, 1.2); this.tone(t, 180, 0.08, 'triangle', 0.25, 90); break;
      case 'deal': for (let i = 0; i < 6; i++) this.noise(t + i * 0.07, 0.07, 'bandpass', 2600, 0.15, 0.7, 1200); break;
      case 'shuffle': for (let i = 0; i < 14; i++) this.noise(t + i * 0.045, 0.05, 'bandpass', 2000 + Math.random() * 1500, 0.12, 0.9); break;
      case 'turn': this.tone(t, 587, 0.5, 'sine', 0.12); this.tone(t + 0.12, 880, 0.7, 'sine', 0.1); break;
      case 'foul': this.tone(t, 150, 0.35, 'sawtooth', 0.12, 110); this.noise(t, 0.2, 'lowpass', 500, 0.3); break;
      case 'coin': this.tone(t, 2093, 0.25, 'sine', 0.12); this.tone(t + 0.09, 2637, 0.4, 'sine', 0.1); break;
      case 'horn': { const c = this.ctx; this.brass(t, ROOT - 12, this.sfxBus, 1.5, 0.25); this.brass(t + 0.02, ROOT - 5, this.sfxBus, 1.5, 0.12); break; }
      case 'slash': this.noise(t, 0.35, 'highpass', 1200, 0.4, 0.8, 7000); this.tone(t + 0.05, 3200, 0.4, 'sine', 0.05, 2400); break;
      case 'rumble': this.noise(t, 3.2, 'lowpass', 120, 0.9, 1, 60); this.noise(t + 0.3, 2.4, 'lowpass', 400, 0.3, 1, 90); this.tone(t, 45, 2.5, 'sine', 0.4, 30); break;
      case 'squeak': for (let i = 0; i < 5; i++) this.tone(t + i * 0.13 + Math.random() * 0.05, 2800 + Math.random() * 900, 0.07, 'sine', 0.06, 3600); break;
      case 'meow': { const c = this.ctx; const o = c.createOscillator(), f = c.createBiquadFilter(), g = c.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(520, t); o.frequency.linearRampToValueAtTime(820, t + 0.18); o.frequency.exponentialRampToValueAtTime(430, t + 0.7); f.type = 'bandpass'; f.Q.value = 3; f.frequency.setValueAtTime(900, t); f.frequency.linearRampToValueAtTime(1800, t + 0.2); f.frequency.linearRampToValueAtTime(700, t + 0.7); o.connect(f); f.connect(g); g.connect(this.sfxBus); this.env(g, t, 0.05, 0.25, 0.7); o.start(t); o.stop(t + 0.8); break; }
      case 'eye': this.tone(t, 1318, 0.8, 'sine', 0.07); this.tone(t + 0.05, 1975, 0.9, 'sine', 0.05); break;
      case 'gong': this.tone(t, 98, 2.6, 'sine', 0.3); this.tone(t, 207, 2, 'sine', 0.1); this.tone(t, 331, 1.4, 'triangle', 0.05); break;
      case 'crowd': this.noise(t, 2.2, 'bandpass', 900, 0.35, 0.6); this.noise(t + 0.2, 1.8, 'bandpass', 1700, 0.18, 0.6); break;
      case 'win': [0, 4, 7, 12].forEach((d, i) => this.brass(t + i * 0.14, ROOT + 12 + d, this.sfxBus, 0.9, 0.12)); break;
      case 'oppose': this.tone(t, 330, 0.25, 'square', 0.06); this.noise(t, 0.3, 'bandpass', 700, 0.3, 2, 300); this.tone(t + 0.02, 220, 0.6, 'triangle', 0.15); break;
      case 'tick': this.tone(t, 1600, 0.04, 'square', 0.03); break;
      case 'clang': this.metal(t, 480 + Math.random() * 120, 0.28, 1.1); break;
      case 'clash': this.metal(t, 520, 0.3, 1); this.metal(t + 0.02, 760, 0.18, 0.8); this.noise(t, 0.15, 'bandpass', 3000, 0.35, 0.8); break;
      case 'shield': this.metal(t, 180, 0.35, 1.6); this.tone(t, 90, 0.6, 'sine', 0.3, 60); break;
      case 'roar': this.crowdRoar(t, 2.6, 0.5); break;
      case 'whoosh': this.noise(t, 0.4, 'bandpass', 600, 0.35, 1.5, 3500); break;
      case 'stab': this.noise(t, 0.12, 'bandpass', 900, 0.5, 2); this.tone(t, 140, 0.2, 'triangle', 0.3, 60); break;
      case 'coins': for (let i = 0; i < 6; i++) this.metal(t + i * 0.06 + Math.random() * 0.03, 1800 + Math.random() * 900, 0.06, 0.4); break;
      case 'whisper': for (let i = 0; i < 6; i++) this.noise(t + i * 0.18, 0.35, 'bandpass', 2500 + Math.random() * 2000, 0.12, 4); break;
      case 'rise': this.noise(t, 0.8, 'bandpass', 300, 0.25, 1, 2200); this.tone(t, 110, 0.9, 'sine', 0.2, 220); break;
      case 'slam': this.tone(t, 90, 0.5, 'sine', 0.55, 40); this.noise(t, 0.3, 'lowpass', 600, 0.5, 1, 120); this.metal(t, 220, 0.08, 0.6); break;
      case 'boom': this.tone(t, 60, 1.6, 'sine', 0.6, 28); this.noise(t, 1.8, 'lowpass', 300, 0.8, 1, 50); break;
      case 'chime': [0, 7, 12, 19].forEach((d, i) => this.tone(t + i * 0.07, mtof(ROOT + 24 + d), 1.2, 'sine', 0.06)); break;
      case 'choir': this.choir(t, 2.4, this.sfxBus, 0.09, [0, 3, 7]); break;
      case 'drums': for (let i = 0; i < 6; i++) { this.tone(t + i * 0.18, 70, 0.3, 'sine', 0.5, 40); this.noise(t + i * 0.18, 0.08, 'bandpass', 300, 0.3); } break;
      case 'hiss': this.noise(t, 0.6, 'highpass', 3000, 0.2, 1, 6000); break;
    }
  }
}

export const audio = new AudioEngine();
