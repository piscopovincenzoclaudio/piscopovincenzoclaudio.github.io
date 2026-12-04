// Arcanus — ambientazione: atrio romano disegnato in SVG, marmi generati, particelle (fuoco, braci, cenere, polvere).

const SVG_NS = 'http://www.w3.org/2000/svg';

// ---------- scena: atrio con arco su Roma al tramonto ----------
export function buildEnv(el) {
  const meander = Array.from({ length: 26 }, (_, i) => {
    const x = i * 40;
    return `<path d="M${x} 128h30v-26h-20v14h8" fill="none" stroke="#c8a04a" stroke-width="4"/>`;
  }).join('');
  const flutes = (x0, w) => Array.from({ length: 7 }, (_, i) => `<rect x="${x0 + 10 + i * (w - 20) / 7}" y="150" width="${(w - 20) / 14}" height="800" fill="rgba(90,70,50,.16)"/>`).join('');
  const column = (x0, w) => `
    <g>
      <rect x="${x0}" y="140" width="${w}" height="820" fill="url(#colShade)"/>
      ${flutes(x0, w)}
      <rect x="${x0 - 14}" y="112" width="${w + 28}" height="32" rx="6" fill="#e9dcc0"/>
      <ellipse cx="${x0 + 8}" cy="128" rx="18" ry="16" fill="none" stroke="#b9a37c" stroke-width="5"/>
      <ellipse cx="${x0 + w - 8}" cy="128" rx="18" ry="16" fill="none" stroke="#b9a37c" stroke-width="5"/>
      <rect x="${x0 - 22}" y="96" width="${w + 44}" height="18" fill="#d9c9a6"/>
      <rect x="${x0 - 16}" y="950" width="${w + 32}" height="22" fill="#d9c9a6"/>
      <rect x="${x0 - 24}" y="970" width="${w + 48}" height="30" fill="#c9b690"/>
    </g>`;
  const cypress = (x, h) => `<path d="M${x} 700 C${x - 16} ${700 - h * .4} ${x - 8} ${700 - h * .8} ${x} ${700 - h} C${x + 8} ${700 - h * .8} ${x + 16} ${700 - h * .4} ${x} 700z" fill="#1b1420"/>`;
  const arches = Array.from({ length: 9 }, (_, i) => `<path d="M${398 + i * 23} 668v-22a8 8 0 0 1 16 0v22z" fill="#f0a35e" opacity=".55"/>`).join('');
  const arches2 = Array.from({ length: 10 }, (_, i) => `<path d="M${392 + i * 22} 640v-16a7 7 0 0 1 14 0v16z" fill="#f0a35e" opacity=".4"/>`).join('');
  const panel = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#8e2a1f"/><rect x="${x + 10}" y="${y + 10}" width="${w - 20}" height="${h - 20}" fill="none" stroke="#d09a3e" stroke-width="3"/><rect x="${x + 18}" y="${y + 18}" width="${w - 36}" height="${h - 36}" fill="none" stroke="#1d0d0b" stroke-width="1.5"/>
    <path d="M${x + w / 2 - 30} ${y + h / 2} q30 -40 60 0 q-30 40 -60 0z" fill="none" stroke="#d09a3e" stroke-width="2" opacity=".7"/><circle cx="${x + w / 2}" cy="${y + h / 2}" r="6" fill="#d09a3e" opacity=".7"/>`;
  el.innerHTML = `
  <svg viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice" xmlns="${SVG_NS}">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#2a1a3c"/><stop offset=".45" stop-color="#7c3a4c"/><stop offset=".8" stop-color="#e98d4f"/><stop offset="1" stop-color="#f6c27a"/>
      </linearGradient>
      <linearGradient id="colShade" x1="0" x2="1">
        <stop offset="0" stop-color="#8f7d62"/><stop offset=".35" stop-color="#efe3c8"/><stop offset=".6" stop-color="#e2d3b2"/><stop offset="1" stop-color="#6e5e48"/>
      </linearGradient>
      <linearGradient id="beam" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a170f"/><stop offset="1" stop-color="#4a2a18"/></linearGradient>
      <radialGradient id="warm" cx=".5" cy=".55" r=".7"><stop offset="0" stop-color="rgba(255,190,110,.20)"/><stop offset="1" stop-color="rgba(0,0,0,.55)"/></radialGradient>
      <linearGradient id="drape" x1="0" x2="1"><stop offset="0" stop-color="#5e1218"/><stop offset=".5" stop-color="#9b2a2a"/><stop offset="1" stop-color="#4a0d12"/></linearGradient>
    </defs>
    <rect width="1000" height="1000" fill="#5a1d18"/>
    <!-- arco su Roma -->
    <path d="M360 720V330a140 140 0 0 1 280 0V720z" fill="url(#sky)"/>
    <circle cx="560" cy="560" r="34" fill="#ffd79a" opacity=".85"/>
    <path d="M360 720V676q60-26 140-18 70-34 140 6V720z" fill="#3a1f2a"/>
    <path d="M386 672v-58q114-26 228 0v58z" fill="#4b2630"/>
    ${arches}${arches2}
    ${cypress(388, 150)}${cypress(410, 110)}${cypress(612, 135)}
    <path d="M360 720V330a140 140 0 0 1 280 0V720" fill="none" stroke="#e6d6b4" stroke-width="22"/>
    <path d="M360 720V330a140 140 0 0 1 280 0V720" fill="none" stroke="#b9a37c" stroke-width="3" transform="translate(0 -12)"/>
    <!-- pareti affrescate -->
    ${panel(140, 200, 190, 420)}${panel(670, 200, 190, 420)}
    <rect x="0" y="720" width="1000" height="280" fill="#160b09"/>
    <rect x="0" y="720" width="1000" height="10" fill="#d09a3e"/>
    <rect x="0" y="760" width="1000" height="3" fill="#8e2a1f"/>
    <rect x="0" y="0" width="1000" height="150" fill="#170c09"/>
    ${meander}
    <rect x="0" y="146" width="1000" height="6" fill="#d09a3e"/>
    <rect x="0" y="0" width="1000" height="70" fill="url(#beam)"/>
    ${Array.from({ length: 6 }, (_, i) => `<rect x="${i * 180 - 20}" y="0" width="60" height="96" fill="#2a170f"/>`).join('')}
    <!-- tende -->
    <path d="M150 70 C200 160 250 180 330 190 C260 150 230 110 230 70z" fill="url(#drape)"/>
    <path d="M850 70 C800 160 750 180 670 190 C740 150 770 110 770 70z" fill="url(#drape)"/>
    <path d="M150 70h680" stroke="#c8a04a" stroke-width="6"/>
    <!-- bracieri -->
    <g id="braz-l"><path d="M215 900l20-120h30l20 120M235 860h50" stroke="#7a4e24" stroke-width="8" fill="none"/><path d="M200 780h120l-14 26h-92z" fill="#9a6a34"/></g>
    <g id="braz-r"><path d="M715 900l20-120h30l20 120M735 860h50" stroke="#7a4e24" stroke-width="8" fill="none"/><path d="M700 780h120l-14 26h-92z" fill="#9a6a34"/></g>
    ${column(28, 92)}${column(880, 92)}
    <rect width="1000" height="1000" fill="url(#warm)"/>
  </svg>
  <div class="env-flicker"></div>`;
}

// posizione (in px schermo) di un punto della scena 1000x1000 con slice
export function envPoint(el, x, y) {
  const r = el.getBoundingClientRect();
  const s = Math.max(r.width, r.height) / 1000;
  return { x: r.left + (r.width - 1000 * s) / 2 + x * s, y: r.top + (r.height - 1000 * s) / 2 + y * s, s };
}

// ---------- marmi generati ----------
function noise2(seed) {
  const perm = new Uint8Array(512);
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const p = Array.from({ length: 256 }, (_, i) => i).sort(() => rnd() - 0.5);
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255];
  const grad = (h, x, y) => ((h & 1) ? x : -x) + ((h & 2) ? y : -y);
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  return (x, y) => {
    const X = Math.floor(x) & 255, Y = Math.floor(y) & 255;
    x -= Math.floor(x); y -= Math.floor(y);
    const u = fade(x), v = fade(y);
    const a = perm[X] + Y, b = perm[X + 1] + Y;
    const l = (t, A, B) => A + t * (B - A);
    return l(v, l(u, grad(perm[a], x, y), grad(perm[b], x - 1, y)), l(u, grad(perm[a + 1], x, y - 1), grad(perm[b + 1], x - 1, y - 1)));
  };
}
export function marble({ size = 384, base, vein, light, seed = 7, freq = 3, veinK = 6 }) {
  const c = document.createElement('canvas'); c.width = c.height = size;
  const ctx = c.getContext('2d'), img = ctx.createImageData(size, size), n = noise2(seed);
  const fbm = (x, y) => { let v = 0, a = 0.5, f = 1; for (let o = 0; o < 5; o++) { v += a * n(x * f, y * f); a *= 0.5; f *= 2; } return v; };
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size * freq, v = y / size * freq;
    const t = fbm(u, v);
    const veins = Math.pow(1 - Math.abs(Math.sin((u + v * 0.6) * 2 + t * veinK)), 14) * (0.4 + 0.6 * Math.max(0, fbm(u * 3 + 5, v * 3)) * 2);
    const cloud = 0.5 + 0.5 * fbm(u * 2 + 9, v * 2 + 3);
    const i = (y * size + x) * 4;
    for (let k = 0; k < 3; k++) {
      let col = base[k] * (0.82 + 0.3 * cloud);
      const vk = Math.min(1, veins) * 0.5; col = col * (1 - vk) + vein[k] * vk;
      col += light[k] * Math.max(0, t) * 0.25;
      img.data[i + k] = Math.max(0, Math.min(255, col));
    }
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL('image/jpeg', 0.86);
}

// ---------- particelle ----------
export class Particles {
  constructor(canvas) {
    this.c = canvas; this.ctx = canvas.getContext('2d');
    this.list = []; this.emitters = [];
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.resize();
    window.addEventListener('resize', () => this.resize());
    this.last = performance.now();
    this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const loop = (t) => { this.step(Math.min(0.05, (t - this.last) / 1000)); this.last = t; requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }
  resize() {
    const r = this.c.getBoundingClientRect();
    this.w = r.width; this.h = r.height;
    this.c.width = Math.max(1, r.width * this.dpr); this.c.height = Math.max(1, r.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }
  add(p) { if (this.list.length < 900) this.list.push(Object.assign({ age: 0, vx: 0, vy: 0, ax: 0, ay: 0, size: 3, grow: 0, life: 1, add: true, drag: 0 }, p)); }
  burst(kind, x, y, n = 20, opt = {}) {
    if (this.reduced) n = Math.ceil(n / 4);
    const R = Math.random;
    for (let i = 0; i < n; i++) {
      const a = R() * Math.PI * 2, sp = (opt.speed || 120) * (0.3 + R());
      const base = { x: x + (R() - 0.5) * (opt.spread || 0), y: y + (R() - 0.5) * (opt.spreadY || opt.spread || 0) };
      switch (kind) {
        case 'ember': this.add({ ...base, vx: Math.cos(a) * sp * 0.6, vy: -Math.abs(Math.sin(a)) * sp - 40, ay: 60, size: 1.5 + R() * 2.5, life: 0.8 + R() * 1.4, color: [255, 150 + R() * 80 | 0, 60], drag: 0.6 }); break;
        case 'spark': this.add({ ...base, vx: Math.cos(a) * sp * 2, vy: Math.sin(a) * sp * 2, ay: 240, size: 1.2 + R() * 1.5, life: 0.35 + R() * 0.4, color: [255, 230, 170], drag: 1.5 }); break;
        case 'dust': this.add({ ...base, vx: Math.cos(a) * sp * 0.6, vy: Math.sin(a) * sp * 0.25 - 10, size: 4 + R() * 6, grow: 14, life: 0.6 + R() * 0.5, color: [225, 210, 180], add: false, alpha: 0.35, drag: 2.5 }); break;
        case 'smoke': this.add({ ...base, vx: (R() - 0.5) * 30, vy: -30 - R() * 40, size: 10 + R() * 14, grow: 30, life: 1.6 + R(), color: [60, 50, 48], add: false, alpha: 0.35, drag: 0.4 }); break;
        case 'ash': this.add({ x: R() * this.w, y: -10 - R() * this.h * 0.3, vx: (R() - 0.5) * 30, vy: 40 + R() * 60, size: 1.5 + R() * 3, life: 3 + R() * 2, color: [70, 64, 62], add: false, alpha: 0.9 }); break;
        case 'miasma': this.add({ ...base, vx: Math.cos(a) * sp * 0.3, vy: Math.sin(a) * sp * 0.2 - 8, size: 12 + R() * 16, grow: 22, life: 1.4 + R(), color: [120, 160, 70], add: false, alpha: 0.28, drag: 0.8 }); break;
        case 'gold': this.add({ ...base, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60, ay: 200, size: 2 + R() * 2.5, life: 0.9 + R() * 0.7, color: [255, 215, 120], drag: 0.8 }); break;
        case 'petal': this.add({ x: R() * this.w, y: -20 - R() * this.h * 0.4, vx: (R() - 0.5) * 40, vy: 50 + R() * 50, size: 3 + R() * 3, life: 4 + R() * 2, color: R() < 0.5 ? [190, 40, 50] : [230, 120, 120], add: false, alpha: 0.95, spin: true }); break;
        case 'magic': this.add({ ...base, vx: Math.cos(a) * sp * 0.5, vy: Math.sin(a) * sp * 0.5 - 20, size: 1.5 + R() * 2.5, life: 0.8 + R() * 0.8, color: [180, 230, 255], drag: 1 }); break;
      }
    }
  }
  fire(x, y, scale = 1) { this.emitters.push({ x, y, scale, acc: 0 }); }
  clearFires() { this.emitters = []; }
  step(dt) {
    const ctx = this.ctx;
    if (this.c.clientWidth !== Math.round(this.w) || this.c.clientHeight !== Math.round(this.h)) this.resize();
    if (!this.w || !this.h) { this.list = []; return; }
    ctx.clearRect(0, 0, this.w, this.h);
    for (const e of this.emitters) {
      e.acc += dt * 38 * e.scale;
      while (e.acc > 1) {
        e.acc--;
        const R = Math.random;
        this.add({ x: e.x + (R() - 0.5) * 22 * e.scale, y: e.y, vx: (R() - 0.5) * 14, vy: -(50 + R() * 60) * e.scale, size: (7 + R() * 7) * e.scale, grow: -6 * e.scale, life: 0.5 + R() * 0.5, color: [255, 120 + R() * 60 | 0, 30], fire: true });
        if (R() < 0.08) this.add({ x: e.x, y: e.y - 10, vx: (R() - 0.5) * 30, vy: -80 - R() * 60, ay: -10, size: 1.5, life: 1.2 + R(), color: [255, 200, 120] });
      }
    }
    const next = [];
    for (const p of this.list) {
      p.age += dt;
      if (p.age > p.life) continue;
      p.vx += p.ax * dt; p.vy += p.ay * dt;
      if (p.drag) { p.vx *= 1 - p.drag * dt; p.vy *= 1 - p.drag * dt; }
      if (p.spin) p.vx += Math.sin(p.age * 4 + p.y * 0.05) * 20 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.size = Math.max(0.3, p.size + p.grow * dt);
      next.push(p);
      const k = 1 - p.age / p.life;
      ctx.globalCompositeOperation = p.add ? 'lighter' : 'source-over';
      const [r, g, b] = p.color;
      if (p.fire) {
        const gr = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size);
        gr.addColorStop(0, `rgba(255,${Math.min(255, g + 80)},${120},${0.9 * k})`);
        gr.addColorStop(0.4, `rgba(${r},${g},${b},${0.55 * k})`);
        gr.addColorStop(1, 'rgba(120,20,0,0)');
        ctx.fillStyle = gr;
      } else ctx.fillStyle = `rgba(${r},${g},${b},${(p.alpha ?? 1) * k})`;
      ctx.beginPath();
      if (p.spin) ctx.ellipse(p.x, p.y, p.size, p.size * 0.55, p.age * 3, 0, Math.PI * 2);
      else ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
    this.list = next;
  }
}
