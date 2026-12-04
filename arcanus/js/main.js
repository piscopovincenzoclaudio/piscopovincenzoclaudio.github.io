const $ = (s) => document.querySelector(s);
import { UI } from './ui.js';
import { PAUSE } from './engine.js';
import { audio } from './audio.js';
import { DEFS, CHARACTERS } from './cards.js';
import { buildEnv, envPoint, marble, Particles } from './env.js';
import { HostSession, GuestSession, savedNick, saveNick, lastRoom, cleanNick, MAX_PLAYERS } from './online.js';
import { cleanCode } from './net.js';

// ambiente romano
const envEl = $('#env') || document.querySelector('#env');
buildEnv(envEl);
const envParts = new Particles(document.querySelector('#envfx'));
const placeFires = () => {
  envParts.resize(); envParts.clearFires();
  for (const [x, y] of [[260, 778], [760, 778]]) { const p = envPoint(envEl, x, y); envParts.fire(p.x, p.y, Math.max(0.6, p.s * 1.4)); }
};
requestAnimationFrame(placeFires);
window.addEventListener('resize', placeFires);
// marmi: verde antico al centro, porfido nella fascia
setTimeout(() => {
  const field = marble({ base: [36, 70, 58], vein: [196, 222, 196], light: [90, 140, 110], seed: 11, freq: 2.5, veinK: 7 });
  const band = marble({ base: [112, 30, 44], vein: [214, 170, 160], light: [160, 60, 70], seed: 5, freq: 4, veinK: 4 });
  document.querySelector('.tt-field').style.backgroundImage = `url(${field})`;
  document.querySelector('.tt-inlay').style.backgroundImage = `url(${band})`;
}, 0);

let back = 'menu';
const inGame = () => $('#game').classList.contains('active');
function pauseOn() { if (!inGame()) return; PAUSE.set(true); $('#game').classList.add('paused'); }
function pauseOff() { PAUSE.set(false); $('#game').classList.remove('paused'); }
function openRules() { if (net?.role !== 'guest') pauseOn(); $('#rules').classList.add('active', 'over'); }
function show(id) {
  const cur = document.querySelector('.screen.active:not(.over)');
  if (id === 'rules' && inGame()) return openRules();
  if (id === 'menu' || id === 'setup') pauseOff();
  if (cur && id !== cur.id && (id === 'rules' || id === 'credits')) back = cur.id;
  document.querySelectorAll('.screen').forEach((s) => { s.classList.toggle('active', s.id === id); s.classList.remove('over'); });
  if (id === 'menu') audio.setMode('menu');
}
function goBack() {
  const r = $('#rules');
  if (r.classList.contains('over')) { r.classList.remove('active', 'over'); if ($('#modal').classList.contains('hidden')) pauseOff(); return; }
  show(back);
}
document.addEventListener('click', (e) => {
  const go = e.target.closest('[data-go]'); if (go) { audio.init(); show(go.dataset.go); }
  if (e.target.closest('[data-back]')) goBack();
});
for (const seg of document.querySelectorAll('.seg')) {
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    seg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
  });
}
const val = (id) => document.querySelector(`#${id} .on`).dataset.v;

const ui = new UI();
ui.onGameOver = (choice) => {
  if (net?.role === 'host') { if (choice === 'ok') { net.s.start(); } else { net.s.endGame(); show('lobby'); } return; }
  if (net?.role === 'guest') { if (choice === 'ok') { ui.stop(); show('lobby'); } else leaveOnline(); return; }
  if (choice === 'ok') startGame(); else { ui.stop(); show('menu'); }
};
// scelta dei personaggi: il tuo (o a caso) e, se vuoi, quelli degli avversari
const CHAR_NAMES = Object.keys(CHARACTERS);
const pick = { me: null, opps: [] };
function charTile(name, sel) {
  return `<button type="button" class="char-tile${sel ? ' on' : ''}" data-c="${name || ''}" title="${name ? name + ': ' + CHARACTERS[name] : 'Personaggio a caso'}">
    ${name ? `<img src="assets/chars/${name}_face.jpg" alt="">` : '<span class="rnd">?</span>'}<small>${name || 'A caso'}</small></button>`;
}
function renderPicks() {
  const n = +val('opt-opps');
  pick.opps = pick.opps.filter((c) => c !== pick.me).slice(0, n);
  $('#pick-me').innerHTML = charTile(null, !pick.me) + CHAR_NAMES.map((c) => charTile(c, pick.me === c)).join('');
  $('#pick-me-power').innerHTML = pick.me ? `<b>${pick.me}</b> · ${CHARACTERS[pick.me]}` : 'Ti verrà assegnato un personaggio a caso.';
  const choose = val('opt-opp-mode') === 'choose';
  $('#pick-opps').classList.toggle('hidden', !choose); $('#pick-opps-note').classList.toggle('hidden', !choose);
  $('#pick-opps').innerHTML = CHAR_NAMES.filter((c) => c !== pick.me).map((c) => charTile(c, pick.opps.includes(c))).join('');
  const left = n - pick.opps.length;
  $('#pick-opps-note').textContent = pick.opps.length
    ? `Scelti: ${pick.opps.join(', ')}.${left ? ` ${left === 1 ? 'Il restante sarà' : `I restanti ${left} saranno`} a caso.` : ''}`
    : `Scegli fino a ${n} ${n === 1 ? 'avversario' : 'avversari'}; quelli che non scegli saranno a caso.`;
}
$('#pick-me').addEventListener('click', (e) => { const t = e.target.closest('.char-tile'); if (!t) return; pick.me = t.dataset.c || null; audio.sfx('flip'); renderPicks(); });
$('#pick-opps').addEventListener('click', (e) => {
  const t = e.target.closest('.char-tile'); if (!t) return;
  const c = t.dataset.c, n = +val('opt-opps');
  if (pick.opps.includes(c)) pick.opps = pick.opps.filter((x) => x !== c);
  else { pick.opps.push(c); if (pick.opps.length > n) pick.opps.shift(); }
  audio.sfx('flip'); renderPicks();
});
document.querySelectorAll('#opt-opps, #opt-opp-mode').forEach((s) => s.addEventListener('click', () => setTimeout(renderPicks)));
renderPicks();

function startGame() {
  audio.init();
  show('game');
  const choose = val('opt-opp-mode') === 'choose';
  // avversari scelti in ordine casuale attorno al tavolo
  const opps = choose ? pick.opps.slice().sort(() => Math.random() - 0.5) : [];
  requestAnimationFrame(() => ui.start({ opps: +val('opt-opps'), level: val('opt-level'), war: val('opt-war') === '1', fast: val('opt-anim') === 'fast', myChar: pick.me, oppChars: opps }));
}
$('#start').onclick = startGame;

const onOff = (v, pl) => (pl ? (v ? 'attivi' : 'spenti') : (v ? 'attiva' : 'spenta'));
$('#btn-menu').onclick = async () => {
  audio.init();
  const guest = net?.role === 'guest', host = net?.role === 'host';
  if (!guest) pauseOn();
  const head = guest ? '<h2 class="inscription">Menu</h2><p>La partita <b>continua</b> per gli altri: torna presto.</p>'
    : host ? '<h2 class="inscription">Pausa</h2><p>La partita è ferma per tutti i giocatori finché non riprendi.</p>'
    : '<h2 class="inscription">Pausa</h2><p>La partita è ferma. Riprendi quando vuoi.</p>';
  const c = await ui.modal(`${head}
    <div class="pause-menu">
      <button class="btn ghost" id="m-rules">Regole</button>
      <button class="btn ghost" id="m-music">Musica: ${onOff(audio.musicOn)}</button>
      <button class="btn ghost" id="m-sfx">Effetti sonori: ${onOff(audio.sfxOn, true)}</button>
    </div>`, guest ? 'Torna al tavolo' : 'Riprendi', host ? 'Chiudi la partita per tutti' : guest ? 'Esci dalla partita' : 'Abbandona');
  if (c === 'alt') { pauseOff(); if (net) { leaveOnline(); return; } ui.stop(); show('menu'); return; }
  if (!$('#rules').classList.contains('over')) pauseOff();
};
$('#modal').addEventListener('click', (e) => {
  if (e.target.closest('#m-rules')) openRules();
  if (e.target.closest('#m-music')) { audio.setMusic(!audio.musicOn); e.target.textContent = `Musica: ${onOff(audio.musicOn)}`; }
  if (e.target.closest('#m-sfx')) { audio.setSfx(!audio.sfxOn); e.target.textContent = `Effetti sonori: ${onOff(audio.sfxOn, true)}`; }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#rules').classList.contains('over')) goBack(); });
document.addEventListener('pointerdown', () => audio.init(), { once: true });

// regole: libro a fogli
const EXT = {
  Mendicus: 'Sfogli da solo il mazzo degli scarti, prendi una carta e la scambi con una tua. Gli altri vedono lo scambio ma non le carte. Puoi anche rinunciare.',
  Oculus: 'Scegli una carta qualsiasi sul tavolo, anche tua, e la guardi per tutto il tempo che ti serve. Il proprietario della carta può opporsi.',
  Oppositio: 'Quando un avversario gioca una speciale che ti colpisce, hai 3 secondi per toccare il tuo Oppositio e annullarne l’effetto. Se tocchi una carta sbagliata è fallo.',
  Coniuratio: 'Guardi tutte le carte di un avversario e ne sostituisci una con una carta a scelta dagli scarti. Lui non sa cosa riceve.',
  Feles: 'Ogni giocatore con almeno due carte ne scarta una a scelta. Le speciali scartate così non si attivano. Basta un Oppositio per annullarla per tutti.',
  Manifestum: 'Guardi tutte le tue carte, con calma: vai avanti quando le hai memorizzate.',
  Negotium: 'Scambi una carta tra due giocatori, anche te stesso. Nessuno vede le carte scambiate.',
  Trepidatio: 'Le carte di tutti gli altri giocatori vengono mescolate: addio memoria. Chi ha una sola carta è salvo.',
  Tributum: 'Un avversario a tua scelta pesca una carta senza guardarla.',
  Gladiator: 'Scarti un’altra tua carta. Se è una speciale non si attiva, tranne Barbari e Pompeii.',
  Pestis: 'Tutti pescano una carta dal mazzo, tu per ultimo. Ognuno può opporsi per sé.',
  ResPublica: 'Tutti giocano a carte scoperte finché non torna il tuo turno. Intanto niente Oculus, Manifestum e Guerra.',
  Barbari: 'Tutti scartano le proprie carte e ne pescano quattro nuove. Non si può contrastare.',
  Pompeii: 'La manche finisce subito: si contano i punti e vince chi ne ha meno. Non si può contrastare.',
};
const BOOK = [
  { tab: 'Come si gioca', sheets: [
    { t: 'Lo scopo', h: `<p>Vince chi per primo vince <b>3 manche</b> e completa il proprio anfiteatro.</p>
      <div class="amph big">${[1, 2, 3].map((k) => `<figure><i class="done" style="background-image:url(assets/phase${k}.png)"></i><figcaption>${['Materia prima', 'Costruzione', 'Anfiteatro'][k - 1]}</figcaption></figure>`).join('')}</div>
      <p>Una manche si vince restando <b>senza carte</b>, oppure avendo <b>meno punti</b> quando esce Pompeii.</p>` },
    { t: 'L’inizio', h: `<p>Ricevi <b>4 carte coperte</b> in fila davanti a te.</p><p>All’inizio guardi <b>solo la prima carta alla tua destra</b>, la carta d’ingresso, per tutto il tempo che vuoi. Poi torna coperta: da qui in avanti conta la memoria.</p><p>Puoi <b>trascinare</b> le tue carte lungo la fila per cambiarne l’ordine, come ti aiuta a ricordarle.</p><p>Tieni premuta una carta scoperta (o tasto destro) per vederla a tutto schermo. Il menu ☰ in alto a sinistra mette in pausa e contiene regole, musica ed effetti sonori.</p><p>La prima carta del mazzo viene girata e forma gli <b>scarti</b>.</p>` },
    { t: 'Il tuo turno', h: `<p>Peschi una carta dal mazzo e la guardi. Poi scegli:</p><ul><li><b>La tieni</b>: tocchi una tua carta coperta, che va negli scarti al suo posto.</li><li><b>La scarti</b> direttamente.</li></ul><p>Se negli scarti entra una carta speciale, il suo effetto si attiva.</p>` },
    { t: 'Scarta l’identica', h: `<p>In <b>qualsiasi momento</b>, anche fuori turno, puoi scartare una tua carta <b>uguale</b> a quella in cima agli scarti.</p><p>Trascinala sugli scarti, oppure toccala e poi tocca gli scarti. Così ti liberi delle carte più in fretta.</p><p class="warn">Se sbagli è fallo: peschi 1 carta, 2 al secondo errore, 3 al terzo.</p>` },
    { t: 'I punti', h: `<p>Le carte numero valgono da <b>1</b> (Unus) a <b>7</b> (Septem). Le speciali valgono da 5 a 20.</p><p>I punti contano solo se esce <b>Pompeii</b>: chi ne ha meno vince la manche. Tenere carte pesanti è un rischio.</p>` },
  ] },
  { tab: 'Guerra', sheets: [
    { t: 'Dichiarare Guerra', h: `<p>All’inizio del tuo turno, invece di pescare, puoi attaccare un avversario.</p><ul><li>Tra voi ci sono al massimo <b>2 carte</b> di differenza.</li><li>Una sola Guerra a testa per manche.</li><li>Mai lo stesso difensore due volte di fila.</li><li>Mai durante la Res Publica.</li></ul>` },
    { t: 'Lo scontro', h: `<p>Tutte e due le mani si scoprono. Ogni carta ha degli <b>elmi</b> ⛑: si sommano.</p><p>Vince chi ne ha di più; in caso di <b>pari vince chi difende</b>.</p><p>Chi perde pesca <b>2 carte</b>. L’attaccante poi rimescola le proprie carte.</p>` },
  ] },
  { tab: 'Carte speciali', grid: 'cards' },
  { tab: 'Personaggi', grid: 'chars' },
];
let tab = 0, page = 0, detail = null;
function renderBook() {
  const B = BOOK[tab];
  $('#book-tabs').innerHTML = BOOK.map((b, i) => `<button class="${i === tab ? 'on' : ''}" data-tab="${i}">${b.tab}</button>`).join('');
  const sheet = $('#rule-sheet');
  let html, pages = B.sheets ? B.sheets.length : 1;
  if (detail) {
    const d = detail;
    html = d.kind === 'card'
      ? `<div class="detail"><img class="detail-art" src="assets/cards/${d.id}.jpg" alt=""><div><h3>${DEFS[d.id].label}</h3><p class="stats">${DEFS[d.id].pts} punti · ${DEFS[d.id].elmi} elmi · ${DEFS[d.id].copies} ${DEFS[d.id].copies === 1 ? 'copia' : 'copie'}</p><p>${EXT[d.id]}</p><button class="btn" id="detail-back">Torna alle carte</button></div></div>`
      : `<div class="detail"><img class="detail-art" src="assets/chars/${d.id}.jpg" alt=""><div><h3>${d.id}</h3><p>${CHARACTERS[d.id]}</p><p class="muted-ink">Il personaggio ti viene assegnato a caso a inizio partita. Il potere scatta da solo quando subisci la carta indicata.</p><button class="btn" id="detail-back">Torna ai personaggi</button></div></div>`;
    pages = 1;
  } else if (B.sheets) {
    const S = B.sheets[page];
    html = `<h3>${S.t}</h3>${S.h}`;
  } else if (B.grid === 'cards') {
    html = `<h3>Carte speciali</h3><p class="hint">Tocca una carta per leggerla per intero.</p><div class="card-grid">${Object.values(DEFS).filter((d) => d.kind === 'spec').map((d) => `<button class="gcard" data-card="${d.name}"><img src="assets/cards/${d.name}.jpg" alt="${d.label}"></button>`).join('')}</div>`;
  } else {
    html = `<h3>Personaggi</h3><p class="hint">Tocca un personaggio per conoscere il suo potere.</p><div class="char-grid">${Object.keys(CHARACTERS).map((n) => `<button class="gchar" data-char="${n}"><img src="assets/chars/${n}_face.jpg" alt=""><span>${n}</span></button>`).join('')}</div>`;
  }
  sheet.innerHTML = html;
  sheet.animate([{ opacity: 0, transform: 'translateY(8px) rotate(-.4deg)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: 'ease-out' });
  $('#sheet-dots').innerHTML = pages > 1 ? Array.from({ length: pages }, (_, i) => `<i class="${i === page ? 'on' : ''}"></i>`).join('') : '';
  $('#sheet-prev').style.visibility = pages > 1 && page > 0 ? 'visible' : 'hidden';
  $('#sheet-next').style.visibility = pages > 1 && page < pages - 1 ? 'visible' : 'hidden';
}
$('#book-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) { tab = +b.dataset.tab; page = 0; detail = null; audio.sfx('flip'); renderBook(); } });
$('#sheet-prev').onclick = () => { page--; audio.sfx('flip'); renderBook(); };
$('#sheet-next').onclick = () => { page++; audio.sfx('flip'); renderBook(); };
$('#rule-sheet').addEventListener('click', (e) => {
  const c = e.target.closest('[data-card]'), h = e.target.closest('[data-char]');
  if (c) { detail = { kind: 'card', id: c.dataset.card }; audio.sfx('flip'); renderBook(); }
  if (h) { detail = { kind: 'char', id: h.dataset.char }; audio.sfx('flip'); renderBook(); }
  if (e.target.closest('#detail-back')) { detail = null; renderBook(); }
});
document.addEventListener('keydown', (e) => {
  if (!$('#rules').classList.contains('active')) return;
  if (e.key === 'ArrowRight' && $('#sheet-next').style.visibility === 'visible') $('#sheet-next').click();
  if (e.key === 'ArrowLeft' && $('#sheet-prev').style.visibility === 'visible') $('#sheet-prev').click();
});
renderBook();

window.__ui = ui;


// ================= GIOCO ONLINE =================
let net = null; // { role: 'host' | 'guest', s }
const onlineOK = /(^|\.)github\.io$|^localhost$|^127\.0\.0\.1$/.test(location.hostname);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const netErr = (m) => { $('#net-err').textContent = m || ''; };

function openOnline(code) {
  show('online');
  $('#net-nick').value = $('#net-nick').value || savedNick();
  if (code) $('#net-code').value = cleanCode(code);
  const r = lastRoom();
  const recent = r && Date.now() - r.at < 6 * 3600e3;
  $('#net-rejoin').classList.toggle('hidden', !recent);
  if (recent) $('#net-rejoin-code').textContent = r.code;
  $('#net-offsite').classList.toggle('hidden', onlineOK);
  document.querySelectorAll('#net-host, #net-join').forEach((b) => { b.disabled = !onlineOK; });
}
$('#go-online').onclick = () => { audio.init(); netErr(''); openOnline(); };
function needNick() {
  const n = cleanNick($('#net-nick').value);
  if (!n) { netErr('Scrivi il tuo nome: lo vedranno gli altri giocatori.'); $('#net-nick').focus(); return null; }
  saveNick(n); return n;
}
function busy(b, on, txt) { if (on) { b.dataset.t = b.textContent; b.textContent = txt; b.disabled = true; } else { b.textContent = b.dataset.t || b.textContent; b.disabled = false; } }

$('#net-host').onclick = async () => {
  const nick = needNick(); if (!nick) return;
  netErr(''); const b = $('#net-host'); busy(b, true, 'Creo la sala…');
  const s = new HostSession(ui, { onLobby: (info) => renderLobby(info, 0) });
  s.seats[0].nick = nick;
  try { await s.open(); net = { role: 'host', s }; show('lobby'); renderLobby(s.lobbyInfo(), 0); }
  catch (e) { netErr(e.message || 'Impossibile creare la partita.'); s.close(); }
  finally { busy(b, false); }
};
async function joinWith(code) {
  const nick = needNick(); if (!nick) return;
  code = cleanCode(code);
  if (code.length < 4) { netErr('Scrivi il codice della partita (5 caratteri).'); return; }
  netErr(''); const b = $('#net-join'); busy(b, true, 'Mi collego…');
  const s = new GuestSession(ui, {
    onLobby: (lb, you) => { if (lb) renderLobby(lb, you); if (!inGame() || !lb) show('lobby'); },
    onStatus: (st) => netStatus(st),
    onEnd: (why) => {
      const msg = { host: 'Chi ospitava ha chiuso la partita.', full: 'La sala è piena: al tavolo stanno al massimo 4 giocatori.', started: 'La partita è già iniziata: puoi rientrare solo se ne facevi parte.', kick: 'Chi ospita ti ha tolto dalla sala.', lost: 'Connessione persa: la partita non risponde più.' }[why] || 'La partita è terminata.';
      net = null; netStatus('ok'); ui.stop(); openOnline(); netErr(msg);
    },
    onStart: () => { closeAllOverlays(); show('game'); },
  });
  try { await s.join(code, nick, null); net = { role: 'guest', s }; if (!inGame()) show('lobby'); }
  catch (e) { netErr(e.message || 'Impossibile entrare nella partita.'); }
  finally { busy(b, false); }
}
$('#net-join').onclick = () => joinWith($('#net-code').value);
$('#net-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') joinWith($('#net-code').value); });
$('#net-rejoin-btn').onclick = () => { const r = lastRoom(); if (r) joinWith(r.code); };
function closeAllOverlays() { ui.closeModal?.(); $('#rules').classList.remove('active', 'over'); }

function leaveOnline() {
  if (!net) return;
  if (net.role === 'host') net.s.close(); else net.s.leave();
  net = null; netStatus('ok'); pauseOff(); ui.stop(); show('menu');
}
$('#lb-leave').onclick = () => leaveOnline();

function netStatus(st) {
  const el = $('#net-status');
  const txt = { lost: 'Connessione persa: mi ricollego alla partita…', paused: 'Partita in pausa: chi ospita ha aperto il menu.' }[st];
  el.textContent = txt || ''; el.classList.toggle('hidden', !txt);
}

// ---- sala d'attesa ----
let lobbyYou = 0;
function renderLobby(info, you) {
  lobbyYou = you;
  const host = net?.role === 'host' || (!net && you === 0);
  $('#lobby').classList.toggle('is-host', host);
  $('#lb-code').textContent = info.code;
  const total = Math.max(info.settings.total, info.seats.length);
  const rows = [];
  for (let i = 0; i < Math.max(total, 2); i++) {
    const s = info.seats[i];
    if (s) {
      const tags = [s.kind === 'host' ? 'ospita' : '', i === you ? 'tu' : '', s.online ? '' : 'disconnesso'].filter(Boolean).join(' · ');
      rows.push(`<li class="${s.online ? '' : 'off'}"><span class="lb-face">${s.char ? `<img src="assets/chars/${s.char}_face.jpg" alt="">` : '<i>?</i>'}</span>
        <span class="lb-name"><b>${esc(s.nick)}</b><small>${esc(s.char || 'personaggio a caso')}${tags ? ' · ' + tags : ''}</small></span>
        ${host && s.kind === 'guest' && !info.started ? `<button class="btn ghost lb-kick" data-i="${i}" aria-label="Togli ${esc(s.nick)}">✕</button>` : ''}</li>`);
    } else rows.push(`<li class="bot"><span class="lb-face"><i>⚙</i></span><span class="lb-name"><b>Bot</b><small>posto libero: entra un amico o gioca un bot</small></span></li>`);
  }
  $('#lb-seats').innerHTML = rows.join('');
  const mine = info.seats[you]?.char || null;
  const taken = new Set(info.seats.filter((_, k) => k !== you).map((s) => s.char).filter(Boolean));
  $('#lb-chars').innerHTML = charTile(null, !mine) + CHAR_NAMES.map((c) => charTile(c, mine === c).replace('class="char-tile', taken.has(c) ? 'disabled class="char-tile taken' : 'class="char-tile')).join('');
  $('#lb-power').innerHTML = mine ? `<b>${mine}</b> · ${CHARACTERS[mine]}` : 'Ti verrà assegnato un personaggio a caso.';
  const setSeg = (id, v) => document.querySelectorAll(`#${id} button`).forEach((b) => { b.classList.toggle('on', b.dataset.v === String(v)); b.disabled = id === 'lb-total' && +b.dataset.v < info.seats.length; });
  setSeg('lb-total', total); setSeg('lb-level', info.settings.level); setSeg('lb-war', info.settings.war ? 1 : 0);
  const hostName = info.seats[0]?.nick || 'chi ospita';
  $('#lb-wait').textContent = info.started ? 'La partita è in corso…' : `In attesa che ${hostName} avvii la partita…`;
  $('#lb-start').disabled = info.started;
}
$('#lb-chars').addEventListener('click', (e) => {
  const t = e.target.closest('.char-tile'); if (!t || t.disabled) return;
  const c = t.dataset.c || null; audio.sfx('flip');
  if (net?.role === 'host') net.s.pickChar(0, c); else net?.s.pick(c);
});
$('#lb-seats').addEventListener('click', (e) => { const k = e.target.closest('.lb-kick'); if (k && net?.role === 'host') net.s.kick(+k.dataset.i); });
for (const [id, key, conv] of [['lb-total', 'total', Number], ['lb-level', 'level', String], ['lb-war', 'war', (v) => v === '1']]) {
  $('#' + id).addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b || net?.role !== 'host') return; net.s.setSettings({ [key]: conv(b.dataset.v) }); });
}
$('#lb-start').onclick = () => { if (net?.role !== 'host') return; audio.init(); show('game'); requestAnimationFrame(() => net.s.start()); };
const inviteLink = () => (net?.role === 'host' ? net.s.link() : `${location.origin}${location.pathname}#join=${$('#lb-code').textContent}`);
$('#lb-copy').onclick = async () => {
  const link = inviteLink();
  try { await navigator.clipboard.writeText(link); $('#lb-share-note').textContent = 'Link copiato: incollalo nella chat con gli amici.'; }
  catch { $('#lb-share-note').textContent = link; }
};
if (navigator.share) { $('#lb-sharebtn').classList.remove('hidden'); $('#lb-sharebtn').onclick = () => navigator.share({ title: 'Arcanus', text: `Giochiamo ad Arcanus! Codice ${$('#lb-code').textContent}`, url: inviteLink() }).catch(() => {}); }
addEventListener('beforeunload', (e) => { if (net?.role === 'host' && (net.s.game || net.s.guests().length)) { e.preventDefault(); e.returnValue = ''; } });

// link d'invito: #join=CODICE apre direttamente la schermata per entrare
{
  const m = location.hash.match(/join=([A-Za-z0-9]+)/);
  if (m) { openOnline(m[1]); history.replaceState(null, '', location.pathname + location.search); setTimeout(() => $('#net-nick').focus(), 100); }
}
window.__net = () => net;
