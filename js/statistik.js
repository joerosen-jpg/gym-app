// Rechenregeln für Fortschritt und Tagesform. Kennt weder Bildschirm noch Datenbank, darum automatisch testbar.
import {
  arbeitssaetze, geschaetztesMaximum, gruppe, koerpergewichtAm, lastVon, moeglicheWdh, tageZwischen,
} from './regeln.js';

export const ZEITRAEUME = [['4 Wochen', 28], ['3 Monate', 92], ['Alles', Infinity]];
export const GUTE_FORM = 7;
export const MIN_PRO_GRUPPE = 5; // Trainings je Gruppe, bevor die Tagesform verglichen wird
const VERGLEICH_MIN = 2; // so oft muss eine Übung vorher dran gewesen sein
const VERGLEICH_MAX = 4;

const schnitt = (zahlen) => zahlen.reduce((a, b) => a + b, 0) / zahlen.length;
export const runde1 = (n) => Math.round(n * 10) / 10 || 0; // || 0 macht aus −0 eine 0

// ---------- Fortschritt einer Übung ----------

/** Geschätztes Maximum eines Satzes, null bei Sekunden oder unbekanntem Körpergewicht. */
function maximum(uebung, satz, koerpergewicht) {
  if (satz.reps == null) return null;
  const last = lastVon(uebung, satz.weight, koerpergewicht);
  return last === null ? null : geschaetztesMaximum(last, moeglicheWdh(satz));
}

/**
 * Ein Punkt pro Training: der beste Arbeitssatz. Älteste zuerst.
 *
 * art 'max': geschätztes Maximum
 *     'wdh': Wiederholungen, wenn nie Zusatzgewicht dabei war oder das Körpergewicht fehlt
 *     'sek': Halteübung, Gewicht und Sekunden getrennt
 */
export function fortschritt(uebung, trainings, koerpergewicht) {
  const tage = trainings
    .map((t) => ({ t, saetze: arbeitssaetze(t.sets).filter((s) => s.exerciseId === uebung.id), kg: koerpergewichtAm(koerpergewicht, t.startedAt) }))
    .filter((x) => x.saetze.length)
    .sort((a, b) => a.t.startedAt - b.t.startedAt);
  const alle = tage.flatMap((x) => x.saetze.map((s) => ({ s, max: maximum(uebung, s, x.kg) })));
  const art = uebung.inputType === 'weight_seconds' ? 'sek'
    : alle.some((x) => x.max === null) || alle.every((x) => x.s.weight === 0) ? 'wdh' : 'max';

  const leistung = (s) => (art === 'sek' ? s.seconds : moeglicheWdh(s));
  const punkte = tage.map(({ t, saetze, kg }) => {
    const wert = (s) => (art === 'max' ? maximum(uebung, s, kg) : s.weight);
    const satz = [...saetze].sort((a, b) => wert(b) - wert(a) || leistung(b) - leistung(a))[0];
    return { id: t.id, zeit: t.startedAt, form: t.form ?? null, satz, wert: art === 'max' ? wert(satz) : leistung(satz) };
  });
  return { art, punkte };
}

/** Punkte im Zeitraum, gerechnet ab dem letzten Training mit dieser Übung. */
export function imZeitraum(punkte, tage) {
  if (!punkte.length) return [];
  const letzter = punkte[punkte.length - 1].zeit;
  return punkte.filter((p) => tageZwischen(p.zeit, letzter) <= tage);
}

/** Arbeitssätze pro Woche für alle Muskeln: letzte 14 Tage mit heute. Wer gerade erst anfängt, wird nicht halbiert. */
export function wochenSaetze(trainings, uebungen, jetzt) {
  const ergebnis = new Map();
  if (!trainings.length) return ergebnis;
  const seitTagen = tageZwischen(Math.min(...trainings.map((t) => t.startedAt)), jetzt) + 1;
  const wochen = Math.min(2, Math.max(1, seitTagen / 7));
  for (const t of trainings) {
    const tage = tageZwischen(t.startedAt, jetzt);
    if (tage < 0 || tage > 13) continue;
    for (const s of arbeitssaetze(t.sets)) {
      const muskel = uebungen.get(s.exerciseId)?.muscles[0];
      if (muskel) ergebnis.set(muskel, (ergebnis.get(muskel) ?? 0) + 1);
    }
  }
  for (const [muskel, zahl] of ergebnis) ergebnis.set(muskel, runde1(zahl / wochen));
  return ergebnis;
}

// ---------- Tagesform ----------

/**
 * Tagesleistung pro Gym-Training in Prozent, älteste zuerst: jede Übung verglichen mit dem Schnitt
 * ihrer letzten vier Male, davon der Schnitt. Trainings ohne vergleichbare Übung fehlen.
 */
export function tagesleistungen(trainings, uebungen, koerpergewicht) {
  const bisher = new Map();
  const ergebnis = [];
  for (const t of [...trainings].sort((a, b) => a.startedAt - b.startedAt)) {
    const kg = koerpergewichtAm(koerpergewicht, t.startedAt);
    const beste = new Map();
    for (const s of arbeitssaetze(t.sets)) {
      const uebung = uebungen.get(s.exerciseId);
      const max = uebung ? maximum(uebung, s, kg) : null;
      if (max > 0) beste.set(s.exerciseId, Math.max(max, beste.get(s.exerciseId) ?? 0));
    }
    const verhaeltnisse = [];
    for (const [id, max] of beste) {
      const davor = bisher.get(id) ?? [];
      if (davor.length >= VERGLEICH_MIN) verhaeltnisse.push(max / schnitt(davor.slice(-VERGLEICH_MAX)));
      bisher.set(id, [...davor, max]);
    }
    if (gruppe(t.planId) !== 'home' && verhaeltnisse.length) {
      ergebnis.push({ id: t.id, zeit: t.startedAt, planId: t.planId, form: t.form ?? null, leistung: (schnitt(verhaeltnisse) - 1) * 100 });
    }
  }
  return ergebnis;
}

/** Gute Form (7 bis 10) gegen niedrigere (1 bis 6). Aussage erst ab fünf Trainings in jeder Gruppe. */
export function formVergleich(tage) {
  const mitForm = tage.filter((t) => t.form !== null);
  const gut = mitForm.filter((t) => t.form >= GUTE_FORM).map((t) => t.leistung);
  const niedrig = mitForm.filter((t) => t.form < GUTE_FORM).map((t) => t.leistung);
  const genug = gut.length >= MIN_PRO_GRUPPE && niedrig.length >= MIN_PRO_GRUPPE;
  const a = genug ? runde1(schnitt(gut)) : null;
  const b = genug ? runde1(schnitt(niedrig)) : null;
  return {
    genug, gut: a, niedrig: b, unterschied: genug ? runde1(a - b) : null,
    anzahlGut: gut.length, anzahlNiedrig: niedrig.length,
    fehlenGut: Math.max(0, MIN_PRO_GRUPPE - gut.length), fehlenNiedrig: Math.max(0, MIN_PRO_GRUPPE - niedrig.length),
  };
}

// ---------- Achsen ----------

const SCHRITTE = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];

/** Runde Werte für die Achse, höchstens fünf Linien. */
export function achse(werte, kleinster = 0.5) {
  let von = Math.min(...werte);
  let bis = Math.max(...werte);
  if (bis - von < kleinster) { // gleiche Werte: Luft nach oben und unten, damit die Linie in der Mitte liegt
    const nichtNegativ = von >= 0;
    von -= kleinster;
    bis += kleinster;
    if (nichtNegativ) von = Math.max(0, von);
  }
  const genau = (n) => Math.round(n * 1000) / 1000;
  const fein = (n) => Math.round(n * 1e9) / 1e9; // nur Rechenfehler wie 2,9999999999 glätten
  const teile = (s) => Math.ceil(fein(bis / s)) - Math.floor(fein(von / s));
  const schritt = SCHRITTE.find((s) => s >= kleinster && teile(s) <= 4) ?? SCHRITTE[SCHRITTE.length - 1];
  const unten = Math.floor(fein(von / schritt));
  const linien = Array.from({ length: Math.max(1, teile(schritt)) + 1 }, (_, i) => genau((unten + i) * schritt));
  return { von: linien[0], bis: linien[linien.length - 1], linien };
}

/** Monatsanfänge zwischen zwei Zeitpunkten, für die Zeitachse. */
export function monatsanfaenge(von, bis) {
  const ergebnis = [];
  const d = new Date(von);
  for (let i = 1; ; i++) {
    const m = new Date(d.getFullYear(), d.getMonth() + i, 1, 12).getTime();
    if (m >= bis) return ergebnis;
    ergebnis.push(m);
  }
}
