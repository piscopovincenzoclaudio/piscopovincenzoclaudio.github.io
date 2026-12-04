// Arcanus — figure animate degli effetti (SVG, stile "pedine" come i legionari della Guerra).
// Ogni funzione restituisce un SVG che guarda verso destra; il motore lo specchia quando serve.

let n = 0;
const id = (p) => `${p}${++n}`;
const bronze = (g) => `<linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f3d68c"/><stop offset="1" stop-color="#8a5a2b"/></linearGradient>`;
const skin = '#d9a06b';

export function rat() {
  const g = id('rt');
  return `<svg viewBox="0 0 130 64"><defs><linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8b7a6c"/><stop offset="1" stop-color="#4a3d34"/></linearGradient></defs>
    <path d="M30 40 C10 44 4 56 -2 58" stroke="#c99a8a" stroke-width="4" fill="none" stroke-linecap="round"/>
    <ellipse cx="58" cy="38" rx="32" ry="18" fill="url(#${g})"/>
    <path d="M82 28 Q104 30 118 40 Q104 48 84 48z" fill="url(#${g})"/>
    <circle cx="86" cy="24" r="8" fill="#b88a80"/><circle cx="86" cy="24" r="4.5" fill="#e6b2a6"/>
    <circle cx="104" cy="36" r="3" fill="#e0201a"/><circle cx="118" cy="40" r="3" fill="#e6a2a0"/>
    <path d="M118 40l10 -4M118 41l10 2" stroke="#ddd" stroke-width="1"/>
    <rect x="40" y="50" width="6" height="12" rx="3" fill="#4a3d34"/><rect x="70" y="50" width="6" height="12" rx="3" fill="#4a3d34"/></svg>`;
}

export function cat() {
  return `<svg viewBox="0 0 150 110">
    <path d="M20 46 C2 30 8 6 22 4 C16 18 18 32 32 44z" fill="#151012"/>
    <ellipse cx="66" cy="62" rx="44" ry="22" fill="#1d1618"/>
    <rect x="34" y="72" width="10" height="34" rx="5" fill="#151012"/><rect x="50" y="74" width="10" height="32" rx="5" fill="#151012"/>
    <rect x="82" y="74" width="10" height="32" rx="5" fill="#151012"/><rect x="96" y="72" width="10" height="34" rx="5" fill="#151012"/>
    <circle cx="112" cy="40" r="22" fill="#1d1618"/>
    <path d="M96 26l4 -22 14 16zM118 20l14 -16 2 24z" fill="#151012"/>
    <ellipse cx="106" cy="38" rx="5" ry="6" fill="#f2c230"/><ellipse cx="122" cy="38" rx="5" ry="6" fill="#f2c230"/>
    <ellipse cx="106" cy="38" rx="1.6" ry="5" fill="#111"/><ellipse cx="122" cy="38" rx="1.6" ry="5" fill="#111"/>
    <path d="M114 46l-3 3h6z" fill="#c98a8a"/><path d="M98 50h-14M98 53l-13 4M130 50h14M130 53l13 4" stroke="#bbb" stroke-width="1"/></svg>`;
}

export function barbarian(color = '#7a3b1e') {
  const g = id('bb');
  return `<svg viewBox="0 0 110 160"><defs>${bronze(g)}</defs>
    <path d="M30 26 C18 18 14 6 18 0 C22 10 28 14 36 18z M80 26 C92 18 96 6 92 0 C88 10 82 14 74 18z" fill="#efe4cc"/>
    <path d="M55 6c-16 0-24 10-24 24v8h48v-8c0-14-8-24-24-24z" fill="#8c8f96"/><rect x="31" y="34" width="48" height="6" fill="#6c6f76"/>
    <rect x="40" y="40" width="30" height="16" fill="${skin}"/><circle cx="48" cy="47" r="2" fill="#222"/><circle cx="62" cy="47" r="2" fill="#222"/>
    <path d="M38 52q17 30 34 0v10q-6 18-17 20q-11 -2 -17 -20z" fill="#c4621e"/>
    <path d="M30 66h50l8 50H22z" fill="#6b4a2e"/><path d="M30 66h50l-4 14H34z" fill="#a8835a"/>
    <path d="M24 116h62l-6 14H30z" fill="${color}"/>
    <rect x="36" y="128" width="12" height="30" fill="#5a3a22"/><rect x="62" y="128" width="12" height="30" fill="#5a3a22"/>
    <circle cx="20" cy="88" r="20" fill="#7a5532" stroke="url(#${g})" stroke-width="4"/><circle cx="20" cy="88" r="6" fill="url(#${g})"/>
    <rect x="86" y="40" width="6" height="74" rx="2" fill="#5a3a22" transform="rotate(18 89 77)"/>
    <path d="M96 30 q20 8 12 30 q-10 -14 -22 -10z" fill="#c9ccd2" transform="rotate(18 89 77)"/></svg>`;
}

export function gladiator() {
  const g = id('gl');
  return `<svg viewBox="0 0 110 160"><defs>${bronze(g)}</defs>
    <path d="M40 2q16 -6 32 4q-14 -2 -30 2z" fill="#b3261e"/><path d="M36 10q20 -18 42 0l-2 8q-18 -14 -38 0z" fill="#b3261e"/>
    <path d="M55 8c-15 0-23 10-23 24v14h46V32c0-14-8-24-23-24z" fill="url(#${g})"/>
    <path d="M40 30h30v6H40zM44 38h22v4H44z" fill="#3a2a1a"/>
    <path d="M34 50h42l4 40H30z" fill="${skin}"/><path d="M40 60q15 8 30 0M44 74q11 6 22 0" stroke="#b07a48" stroke-width="2" fill="none"/>
    <rect x="30" y="88" width="50" height="8" fill="url(#${g})"/>
    <path d="M30 96h50l-4 24H34z" fill="#8a2a1a"/>
    <rect x="38" y="120" width="12" height="36" fill="${skin}"/><rect x="60" y="120" width="12" height="36" fill="${skin}"/>
    <rect x="36" y="134" width="16" height="22" fill="url(#${g})"/>
    <rect x="4" y="56" width="26" height="56" rx="5" fill="#8a2a1a" stroke="url(#${g})" stroke-width="3"/><path d="M17 64l4 10-8 8 8 10-4 10" stroke="#e6c97a" stroke-width="3" fill="none"/>
    <path d="M80 62l26 -30 4 3-26 30z" fill="#e8e2d0"/><rect x="76" y="62" width="12" height="7" transform="rotate(-48 82 65)" fill="#5a3a1c"/></svg>`;
}

export function senator(arm = true) {
  return `<svg viewBox="0 0 100 160">
    <circle cx="50" cy="22" r="14" fill="${skin}"/><path d="M36 16q14 -14 28 0" stroke="#2f6b2a" stroke-width="5" fill="none"/>
    <path d="M28 40h44l10 112H18z" fill="#f2ecdc"/>
    <path d="M28 40q22 30 54 112h-10q-28 -70 -44 -98z" fill="#e2d8c2"/>
    <path d="M70 40l14 112h-6l-12 -104z" fill="#6a2a7a"/>
    ${arm ? '<path d="M70 46l20 -30 6 4 -18 32z" fill="#f2ecdc"/><circle cx="93" cy="16" r="6" fill="' + skin + '"/>' : '<path d="M30 50l-10 40 6 2 12 -36z" fill="#f2ecdc"/>'}
    <rect x="34" y="150" width="12" height="8" rx="3" fill="#6b4a2e"/><rect x="54" y="150" width="12" height="8" rx="3" fill="#6b4a2e"/></svg>`;
}

export function conspirator() {
  return `<svg viewBox="0 0 100 160">
    <path d="M50 4c-22 0-32 22-32 44v10h64V48c0-22-10-44-32-44z" fill="#1a1416"/>
    <ellipse cx="50" cy="42" rx="14" ry="16" fill="#0a0708"/><circle cx="44" cy="42" r="2" fill="#e8c060"/><circle cx="56" cy="42" r="2" fill="#e8c060"/>
    <path d="M18 56h64l12 100H6z" fill="#221a1c"/><path d="M50 56l-6 100h12z" fill="#151012"/>
    <path d="M78 74l18 -6 2 5 -18 6z" fill="#3a2a1a"/><path d="M96 66l4 -1 0 0 -2 4z" fill="#3a2a1a"/>
    <path d="M86 70l14 -28 3 2 -12 28z" fill="#dfe4ea"/><path d="M100 42l3 -6 1 7z" fill="#fff"/></svg>`;
}

export function volcano() {
  return `<svg viewBox="0 0 220 160"><defs><linearGradient id="vl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5a3a2a"/><stop offset="1" stop-color="#241410"/></linearGradient>
    <radialGradient id="vc" cx=".5" cy=".3" r=".6"><stop offset="0" stop-color="#fff2a0"/><stop offset=".4" stop-color="#ff8a1a"/><stop offset="1" stop-color="#c0300a" stop-opacity="0"/></radialGradient></defs>
    <ellipse cx="110" cy="30" rx="40" ry="26" fill="url(#vc)"/>
    <path d="M4 158 L86 34 Q110 26 134 34 L216 158z" fill="url(#vl)"/>
    <path d="M90 36 Q110 44 130 36 L126 44 Q110 50 94 44z" fill="#ff7a12"/>
    <path d="M100 42 Q96 80 70 120 Q84 90 92 60z M118 44 Q130 90 150 128 Q132 96 124 66z M108 46 Q110 90 104 140 Q114 96 112 60z" fill="#ff5a0a" opacity=".9"/>
    <path d="M30 158 Q60 140 90 150 Q130 136 190 158z" fill="#3b6a3a"/>
    <path d="M40 158h20v-14l10 -6 10 6v14h20" fill="#e8dcc0" stroke="#8a7a60"/></svg>`;
}

export function eye() {
  return `<svg viewBox="0 0 140 140"><g stroke="#f3d68c" stroke-width="3" stroke-linecap="round">${Array.from({ length: 16 }, (_, i) => { const a = i * Math.PI / 8; return `<line x1="${70 + Math.cos(a) * 46}" y1="${70 + Math.sin(a) * 46}" x2="${70 + Math.cos(a) * 66}" y2="${70 + Math.sin(a) * 66}"/>`; }).join('')}</g>
    <path d="M14 70 Q70 18 126 70 Q70 122 14 70z" fill="#fbf2d8" stroke="#c9a04a" stroke-width="4"/>
    <circle cx="70" cy="70" r="24" fill="#3e7b9a"/><circle cx="70" cy="70" r="11" fill="#0d0d12"/><circle cx="62" cy="62" r="5" fill="#fff"/></svg>`;
}

export function merchant(color = '#2f6b8a') {
  return `<svg viewBox="0 0 100 160">
    <circle cx="48" cy="22" r="14" fill="${skin}"/><path d="M34 18q14 -16 28 0q-4 -4 -14 -4t-14 4z" fill="#3a2414"/>
    <path d="M28 40h40l8 74H20z" fill="${color}"/><rect x="24" y="74" width="48" height="6" fill="#6b4a2e"/>
    <circle cx="30" cy="92" r="9" fill="#a8835a"/><path d="M26 84h8" stroke="#6b4a2e" stroke-width="3"/>
    <path d="M66 50l24 10 -2 6 -24 -8z" fill="${color}"/><circle cx="92" cy="63" r="6" fill="${skin}"/>
    <rect x="30" y="112" width="12" height="44" fill="${skin}"/><rect x="54" y="112" width="12" height="44" fill="${skin}"/>
    <rect x="28" y="150" width="16" height="8" rx="3" fill="#5a3a22"/><rect x="52" y="150" width="16" height="8" rx="3" fill="#5a3a22"/></svg>`;
}

export function chest() {
  const g = id('ch');
  return `<svg viewBox="0 0 140 110"><defs>${bronze(g)}</defs>
    ${Array.from({ length: 9 }, (_, i) => `<ellipse cx="${30 + i * 10}" cy="${36 - (i % 3) * 5}" rx="9" ry="5" fill="#f2c84b" stroke="#a87a1a"/>`).join('')}
    <path d="M14 40h112v62H14z" fill="#7a4a24"/><path d="M14 40h112v10H14zM14 74h112v8H14z" fill="url(#${g})"/>
    <rect x="62" y="56" width="16" height="20" rx="3" fill="url(#${g})"/><circle cx="70" cy="64" r="3" fill="#3a2414"/></svg>`;
}

export function coin() {
  const g = id('cn');
  return `<svg viewBox="0 0 60 60"><defs><radialGradient id="${g}" cx=".35" cy=".35"><stop offset="0" stop-color="#fff0b0"/><stop offset=".6" stop-color="#e6b830"/><stop offset="1" stop-color="#8a5a1a"/></radialGradient></defs>
    <circle cx="30" cy="30" r="27" fill="url(#${g})" stroke="#8a5a1a" stroke-width="2"/><circle cx="30" cy="30" r="20" fill="none" stroke="#a8781a" stroke-width="2"/>
    <path d="M22 40q-2 -14 8 -20q10 2 8 12q-4 8 -16 8z" fill="#b8862a"/></svg>`;
}

export function beggar() {
  return `<svg viewBox="0 0 110 150">
    <rect x="86" y="20" width="5" height="128" rx="2" fill="#6b4a2e"/>
    <path d="M30 50c0-26 20-38 38-30 14 6 18 22 16 36l-2 92H22z" fill="#8a6a46"/>
    <circle cx="62" cy="42" r="13" fill="${skin}"/><path d="M50 40q12 -20 26 -4q-8 -6 -26 4z" fill="#8a6a46"/>
    <path d="M56 52q6 10 14 4q-2 10 -8 10z" fill="#ddd"/>
    <path d="M70 72l14 -2 0 6 -14 2z" fill="#8a6a46"/>
    <path d="M12 118h34q-2 14 -17 14q-15 0 -17 -14z" fill="#9a7a52" stroke="#5a3a22"/></svg>`;
}

export function shield() {
  const g = id('sh');
  return `<svg viewBox="0 0 120 160"><defs>${bronze(g)}</defs>
    <rect x="10" y="6" width="100" height="148" rx="18" fill="url(#${g})" stroke="#5a3a1a" stroke-width="4"/>
    <rect x="22" y="18" width="76" height="124" rx="12" fill="none" stroke="#fff3c8" stroke-width="2" opacity=".6"/>
    <path d="M60 50c-10 0-16 8-16 18 0 10 6 14 8 22h16c2-8 8-12 8-22 0-10-6-18-16-18z" fill="#f4ead2"/>
    <circle cx="54" cy="68" r="4" fill="#3a2414"/><circle cx="66" cy="68" r="4" fill="#3a2414"/>
    <path d="M44 60c-16-10-26 4-18 14 6 6 12 2 10-4M76 60c16-10 26 4 18 14-6 6-12 2-10-4" stroke="#f4ead2" stroke-width="7" fill="none" stroke-linecap="round"/></svg>`;
}

export function citizen(color = '#b8862a') {
  return `<svg viewBox="0 0 80 130">
    <circle cx="40" cy="20" r="12" fill="${skin}"/><ellipse cx="36" cy="22" rx="2" ry="3" fill="#222"/><ellipse cx="44" cy="22" rx="2" ry="3" fill="#222"/><ellipse cx="40" cy="28" rx="3" ry="4" fill="#5a1a1a"/>
    <path d="M24 36h32l6 60H18z" fill="${color}"/>
    <path d="M24 40l-16 -26 5 -3 16 24zM56 40l16 -26 -5 -3 -16 24z" fill="${color}"/>
    <rect x="26" y="94" width="10" height="34" fill="${skin}"/><rect x="44" y="94" width="10" height="34" fill="${skin}"/></svg>`;
}
