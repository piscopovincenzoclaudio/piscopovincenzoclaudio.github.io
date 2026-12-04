// Arcanus — definizione delle carte (mazzo bianco, 61 carte)
// Elmi: confermati Unus 0, Oppositio 1, Coniuratio 2, Barbari 4; gli altri = floor(punti / 5) (ipotesi approvata).

export const DEFS = {
  Unus:       { label: 'Unus',        kind: 'num',  pts: 1,  copies: 4, roman: 'I' },
  Duo:        { label: 'Duo',         kind: 'num',  pts: 2,  copies: 4, roman: 'II' },
  Tres:       { label: 'Tres',        kind: 'num',  pts: 3,  copies: 4, roman: 'III' },
  Quattuor:   { label: 'Quattuor',    kind: 'num',  pts: 4,  copies: 4, roman: 'IV' },
  Quinque:    { label: 'Quinque',     kind: 'num',  pts: 5,  copies: 4, roman: 'V' },
  Sex:        { label: 'Sex',         kind: 'num',  pts: 6,  copies: 4, roman: 'VI' },
  Septem:     { label: 'Septem',      kind: 'num',  pts: 7,  copies: 4, roman: 'VII' },
  Mendicus:   { label: 'Mendicus',    kind: 'spec', pts: 5,  copies: 2, text: 'Scambia una carta degli scarti con una tua' },
  Oculus:     { label: 'Oculus',      kind: 'spec', pts: 5,  copies: 4, text: 'Guarda una carta qualsiasi sul tavolo' },
  Oppositio:  { label: 'Oppositio',   kind: 'spec', pts: 5,  copies: 4, text: 'Annulla l’effetto di una carta speciale avversaria' },
  Coniuratio: { label: 'Coniuratio',  kind: 'spec', pts: 10, copies: 2, text: 'Guarda le carte di un avversario e scambiane una con gli scarti' },
  Feles:      { label: 'Feles',       kind: 'spec', pts: 10, copies: 2, text: 'Tutti scartano una carta (escluso chi ne ha una)' },
  Manifestum: { label: 'Manifestum',  kind: 'spec', pts: 10, copies: 2, text: 'Guarda tutte le tue carte' },
  Negotium:   { label: 'Negotium',    kind: 'spec', pts: 10, copies: 2, text: 'Scambia una carta tra due giocatori' },
  Trepidatio: { label: 'Trepidatio',  kind: 'spec', pts: 10, copies: 2, text: 'Gli avversari mescolano le proprie carte' },
  Tributum:   { label: 'Tributum',    kind: 'spec', pts: 10, copies: 2, text: 'Un avversario pesca una carta senza guardarla' },
  Gladiator:  { label: 'Gladiator',   kind: 'spec', pts: 15, copies: 4, text: 'Scarta un’altra tua carta' },
  Pestis:     { label: 'Pestis',      kind: 'spec', pts: 15, copies: 2, text: 'Tutti pescano una carta dal mazzo' },
  ResPublica: { label: 'Res Publica', kind: 'spec', pts: 15, copies: 2, text: 'Tutti giocano a carte scoperte per un giro' },
  Barbari:    { label: 'Barbari',     kind: 'spec', pts: 20, copies: 2, text: 'Tutti scartano le carte e ne pescano quattro' },
  Pompeii:    { label: 'Pompeii',     kind: 'spec', pts: 20, copies: 1, text: 'Fine della manche' },
};

const CONFIRMED_ELMI = { Unus: 0, Oppositio: 1, Coniuratio: 2, Barbari: 4 };
for (const [name, d] of Object.entries(DEFS)) {
  d.name = name;
  d.elmi = name in CONFIRMED_ELMI ? CONFIRMED_ELMI[name] : Math.floor(d.pts / 5);
}

export const CHARACTERS = {
  Annius:    'Quando subisci Res Publica le tue carte restano nascoste agli altri; tu le vedi.',
  Claudius:  'Quando subisci Tributum guardi la carta che peschi.',
  Flavius:   'Quando subisci Negotium guardi la carta che ricevi.',
  Gaius:     'Quando subisci Coniuratio guardi la carta che ricevi.',
  Iulius:    'Quando subisci Barbari guardi due delle nuove carte.',
  Severus:   'Quando subisci Pestis guardi la carta che peschi.',
  Valerius:  'Quando subisci Feles con una sola carta, vinci la manche.',
  Vitellius: 'Quando subisci Trepidatio guardi una tua carta dopo la mescolata.',
};

export const PHASES = ['Materia prima', 'Costruzione in corso', 'Anfiteatro completo'];

export function buildDeck() {
  const deck = [];
  let uid = 1;
  for (const d of Object.values(DEFS)) for (let i = 0; i < d.copies; i++) deck.push({ uid: uid++, name: d.name });
  return deck;
}

export const def = (c) => DEFS[c.name];
export const isSpecial = (c) => DEFS[c.name].kind === 'spec';
export const AVG_PTS = Object.values(DEFS).reduce((s, d) => s + d.pts * d.copies, 0) / 61;
export const AVG_ELMI = Object.values(DEFS).reduce((s, d) => s + d.elmi * d.copies, 0) / 61;
