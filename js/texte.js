// Zahlen, Daten und Sätze auf Deutsch. Sätze nie mit Komma aneinanderreihen, das liest sich wie eine Kommazahl.
import { tageZwischen } from './regeln.js';

const WOCHENTAGE = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

const MONATE_KURZ = ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sept.', 'Okt.', 'Nov.', 'Dez.'];

/** „28. Dez.“, auf Wunsch mit Jahr: „28. Dez. 26“ */
export function datumKurz(zeit, mitJahr = false) {
  const d = new Date(zeit);
  return `${d.getDate()}. ${MONATE_KURZ[d.getMonth()]}${mitJahr ? ' ' + String(d.getFullYear()).slice(2) : ''}`;
}

/** „Montag, 28. Dezember“, in anderen Jahren mit Jahreszahl */
export function datumLang(zeit, jetzt = Date.now()) {
  const d = new Date(zeit);
  const jahr = d.getFullYear() === new Date(jetzt).getFullYear() ? '' : ' ' + d.getFullYear();
  return `${WOCHENTAGE[d.getDay()]}, ${d.getDate()}. ${MONATE[d.getMonth()]}${jahr}`;
}

export const monatText = (zeit) => `${MONATE[new Date(zeit).getMonth()]} ${new Date(zeit).getFullYear()}`;

/** „+2,4“, „−1,1“ oder „0“ */
export const mitVorzeichen = (n) => (n > 0 ? '+' : '') + zahl(n);

export const RIR_TEXTE = ['Bis zum Muskelversagen', '1 Wiederholung wäre noch gegangen', '2 Wiederholungen wären noch gegangen'];

/** Beschriftung des Gewichtsfelds. */
export function gewichtName(uebung) {
  if (uebung.inputType === 'bodyweight_reps') return uebung.assistable ? 'Zusatz in kg (minus = Hilfe)' : 'Zusatz in kg';
  return 'Gewicht in kg' + (uebung.weightPerSide ? ' (pro Seite)' : '');
}

/** 37.5 wird „37,5“, negative Zahlen bekommen ein richtiges Minus. */
export function zahl(n) {
  const text = String(Math.round(Math.abs(n) * 100) / 100).replace('.', ',');
  return n < 0 ? '−' + text : text;
}

/** Eingabe wie „37,5“ lesen. Ungültiges ergibt null. */
export function leseZahl(text) {
  const sauber = String(text).trim().replace('−', '-').replace(',', '.');
  if (!/^-?\d{1,3}(\.\d{0,2})?$/.test(sauber)) return null;
  return Number(sauber);
}

export const mehrzahl = (n, eins, viele) => `${zahl(n)} ${n === 1 ? eins : viele}`;

export function zuletztText(zeit, jetzt) {
  if (!zeit) return 'noch nie gemacht';
  const tage = tageZwischen(zeit, jetzt);
  if (tage <= 0) return 'zuletzt heute';
  if (tage === 1) return 'zuletzt gestern';
  const d = new Date(zeit);
  if (tage < 7) return 'zuletzt am ' + WOCHENTAGE[d.getDay()];
  const jahr = d.getFullYear() === new Date(jetzt).getFullYear() ? '' : ' ' + d.getFullYear();
  return `zuletzt am ${d.getDate()}. ${MONATE[d.getMonth()]}${jahr}`;
}

/** „28. Dezember 2026, 14:32 Uhr“ */
export function datumText(zeit) {
  const d = new Date(zeit);
  return `${d.getDate()}. ${MONATE[d.getMonth()]} ${d.getFullYear()}, ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')} Uhr`;
}

export const vorTagen = (tage) => (tage <= 0 ? 'heute' : tage === 1 ? 'gestern' : `vor ${tage} Tagen`);

/** „35 kg“, bei Körpergewichtsübungen „+5 kg“ oder „−7,5 kg“. */
export function kgText(uebung, kg) {
  if (kg === null || kg === undefined) return '–';
  return (uebung.inputType === 'bodyweight_reps' && kg > 0 ? '+' : '') + zahl(kg) + ' kg';
}

/** „11 Wdh.“ oder „30 Sek.“ */
export function leistungText(uebung, s) {
  const zeit = uebung.inputType === 'weight_seconds';
  const wert = zeit ? s.seconds : s.reps;
  return wert === null || wert === undefined ? '–' : `${wert} ${zeit ? 'Sek.' : 'Wdh.'}`;
}

/** Ein ganzer Satz: „35 kg × 11“, „+5 kg × 8“, „40 kg × 30 s“. */
export function satzText(uebung, s) {
  const zeit = uebung.inputType === 'weight_seconds';
  return `${kgText(uebung, s.weight)} × ${(zeit ? s.seconds : s.reps) ?? '–'}${zeit ? ' s' : ''}`;
}

/** Eine Zeile in der Tabelle: Das Gewicht steht nur dabei, wenn es vom Gewicht oben abweicht. */
export function zeilenText(uebung, s, gewichtOben) {
  return s.weight === gewichtOben || s.weight === null ? leistungText(uebung, s) : satzText(uebung, s);
}

/** Begründung zum Vorschlag: höchstens ein kurzer Satz. */
export function warumText(uebung, v) {
  if (!v) return 'Erstes Mal: Trag ein, was du heute schaffst.';
  const einer = v.saetze.length === 1;
  const max = uebung.repMax;
  const kg = () => kgText(uebung, v.naechstesGewicht);
  switch (v.regel) {
    case 'pause': return `Nach ${v.pauseTage} Tagen Pause ${v.leichter ? 'etwas leichter' : 'erst mal gleich schwer'}.`;
    case 'form': return 'Heute nur das Niveau halten.';
    case 'mehr_gewicht': return einer ? `${max} geschafft, darum mehr Gewicht.` : `Alle Sätze bei ${max}, darum mehr Gewicht.`;
    case 'sprung_zu_gross': return einer ? `Noch einmal ${max}, dann ${kg()}.` : `Noch einmal alle Sätze mit ${max}, dann ${kg()}.`;
    case 'sprung': return einer ? `Zweimal ${max} geschafft, darum jetzt ${kg()}.` : `Zweimal alle Sätze bei ${max}, darum jetzt ${kg()}.`;
    case 'zu_schwer': return `Zweimal unter ${uebung.repMin}, darum etwas leichter.`;
    case 'halten_laenger': return `Länger halten, ab ${v.oben} Sekunden mehr Gewicht.`;
    case 'halten_gewicht': return 'Lange genug gehalten, darum mehr Gewicht.';
    default:
      if (v.unterGrenze) return `Ziel sind mindestens ${uebung.repMin} Wiederholungen.`;
      if (!v.vollstaendig) return 'Erst alle Sätze schaffen, dann mehr Gewicht.';
      if (v.luft) return 'Letztes Mal war noch Luft, darum mehr Wiederholungen.';
      return einer ? 'Eine Wiederholung mehr.' : 'Eine Wiederholung mehr pro Satz.';
  }
}

export function stillstandText(art) {
  if (art === 'mehr_saetze') return 'Drei Trainings ohne Verbesserung: Probier einen Satz mehr.';
  if (art === 'tauschen') return 'Drei Trainings ohne Verbesserung: Tausch die Übung oder nimm 10 % weniger.';
  return null;
}

export const uhr = (sekunden) => `${Math.floor(sekunden / 60)}:${String(sekunden % 60).padStart(2, '0')}`;
