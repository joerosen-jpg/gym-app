// Alle Rechenregeln der App (Bauplan: „Regeln“ und „Steigerung“).
// Diese Datei kennt weder Bildschirm noch Datenbank. Darum lässt sie sich automatisch testen.

const TAG_MS = 86400000;
const RUNDUNG = 1e-9; // fängt Rechenfehler wie 5,999999 statt 6 ab

export const PAUSE_TAGE = 14;
export const FORM_NIEDRIG = 3;
export const EINGEWOEHNUNG = 3; // Trainings nach einem großen Gewichtssprung, bevor es wieder leichter wird
export const SAETZE_ZIEL = 10;
// Halteübungen (Praxisregel, pro Übung änderbar)
export const HALTEN = { schritt: 5, oben: 45, start: 30 };

const runde = (n) => Math.round(n * 100) / 100;

// ---------- Grundrechnungen ----------

/** Geschätztes 1RM: das Gewicht, das man vermutlich genau einmal schafft. */
export function geschaetztesMaximum(last, wdh) {
  return last * (1 + wdh / 30);
}

/** Umkehrung: Wie viele Wiederholungen sind bei dieser Last zu erwarten? Abgerundet. */
export function wdhBeiLast(maximum, last) {
  return Math.floor(30 * (maximum / last - 1) + RUNDUNG);
}

/** Wdh. + RIR. Ohne RIR gilt Muskelversagen. */
export function moeglicheWdh(satz) {
  return satz.reps + (satz.rir || 0);
}

export function arbeitssaetze(saetze) {
  return saetze.filter((s) => !s.isWarmup);
}

/** Letztes bekanntes Körpergewicht zu einem Zeitpunkt, sonst das früheste danach, sonst null. */
export function koerpergewichtAm(eintraege, zeit) {
  if (!eintraege.length) return null;
  const sortiert = [...eintraege].sort((a, b) => (a.date < b.date ? -1 : 1));
  const tag = datumsSchluessel(zeit);
  const davor = sortiert.filter((e) => e.date <= tag);
  return (davor.length ? davor[davor.length - 1] : sortiert[0]).kg;
}

/** Bewegte Last. Bei Körpergewichtsübungen Körpergewicht + Zusatzgewicht, unbekannt = null. */
export function lastVon(uebung, gewicht, koerpergewicht) {
  if (uebung.inputType !== 'bodyweight_reps') return gewicht;
  return koerpergewicht === null ? null : koerpergewicht + gewicht;
}

// ---------- Datum ----------

export function datumsSchluessel(zeit) {
  const d = new Date(zeit);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function tagesbeginn(zeit) {
  const d = new Date(zeit);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Kalendertage zwischen zwei Zeitpunkten. Runden gleicht die Zeitumstellung aus. */
export function tageZwischen(von, bis) {
  return Math.round((tagesbeginn(bis) - tagesbeginn(von)) / TAG_MS);
}

/**
 * Längste trainingsfreie Zeit in Tagen, seit die Übung zuletzt dran war.
 * Es zählt die Lücke zwischen Trainings und nicht der Abstand zur Übung selbst. Sonst würde
 * eine Beinübung, die nur alle drei Wochen dran ist, jedes Mal leichter vorgeschlagen.
 */
export function laengstePause(zuletzt, trainings, jetzt) {
  const punkte = [zuletzt, ...trainings.filter((t) => t > zuletzt && t < jetzt), jetzt].sort((a, b) => a - b);
  let laengste = 0;
  for (let i = 1; i < punkte.length; i++) laengste = Math.max(laengste, tageZwischen(punkte[i - 1], punkte[i]));
  return laengste;
}

// ---------- Vorschlag ----------

/** Etwa `anteil` weniger Last, in ganzen Gewichtsschritten. */
function leichter(uebung, gewicht, koerpergewicht, anteil, mindestSchritte) {
  const last = lastVon(uebung, gewicht, koerpergewicht);
  if (last === null) return gewicht;
  const schritte = Math.max(mindestSchritte, Math.round((last * anteil) / uebung.step));
  const neu = runde(gewicht - schritte * uebung.step);
  if (uebung.inputType === 'bodyweight_reps') return uebung.assistable ? neu : Math.max(0, neu);
  return neu > 0 ? neu : gewicht;
}

/**
 * Vorschlag für die nächsten Sätze einer Übung.
 *
 * verlauf:        frühere Trainings mit dieser Übung, neuestes zuerst: [{ startedAt, sets }]
 * anzahl:         geplante Arbeitssätze
 * trainings:      Startzeiten aller Gym-Trainings (für die Pausenregel)
 * koerpergewicht: [{ date: 'JJJJ-MM-TT', kg }]
 *
 * Ergebnis: null ohne Verlauf, sonst { regel, saetze, letztes, ... }.
 */
export function vorschlag({ uebung, anzahl, verlauf, form = null, jetzt, trainings = [], koerpergewicht = [] }) {
  const frueher = verlauf
    .map((t) => ({ ...t, sets: arbeitssaetze(t.sets) }))
    .filter((t) => t.sets.length);
  if (!frueher.length) return null;

  const letztes = frueher[0].sets;
  const basis = letztes.slice(0, anzahl);
  const vollstaendig = basis.length >= anzahl;
  const zeit = uebung.inputType === 'weight_seconds';
  const kgHeute = koerpergewichtAm(koerpergewicht, jetzt);
  const kgDamals = koerpergewichtAm(koerpergewicht, frueher[0].startedAt);

  // Baut die Vorschläge Satz für Satz. Fehlende Sätze orientieren sich am letzten gemachten.
  const baue = (fn) =>
    Array.from({ length: anzahl }, (_, i) => fn(basis[Math.min(i, basis.length - 1)], i < basis.length));
  // Jeder Vorschlag in Wiederholungen ist eine ganze Zahl zwischen unterer und oberer Grenze (6 bis 12)
  const { repMin, repMax, step } = uebung;
  const begrenze = (wdh) => Math.min(repMax, Math.max(repMin, Math.round(wdh)));
  const wieLetztesMal = (s) => (zeit ? { weight: s.weight, seconds: s.seconds } : { weight: s.weight, reps: begrenze(s.reps) });
  const ergebnis = (regel, saetze, mehr = {}) => ({ regel, saetze, letztes, ...mehr });

  // 1. Lange Pause
  const pauseTage = laengstePause(frueher[0].startedAt, trainings, jetzt);
  if (pauseTage > PAUSE_TAGE) {
    const saetze = baue((s) => ({ ...wieLetztesMal(s), weight: leichter(uebung, s.weight, kgHeute, 0.1, 0) }));
    return ergebnis('pause', saetze, { pauseTage, leichter: saetze[0].weight < basis[0].weight });
  }

  // 2. Sehr niedrige Tagesform
  if (form !== null && form <= FORM_NIEDRIG) return ergebnis('form', baue(wieLetztesMal));

  if (zeit) return vorschlagHalten({ uebung, basis, vollstaendig, baue, ergebnis });

  // 3. und 4. Alle Sätze an der oberen Grenze
  if (alleOben(frueher[0], anzahl, repMax)) {
    const mehr = { naechstesGewicht: runde(basis[0].weight + step) };
    const erwartet = basis.map((s) => erwarteteWdh(uebung, s, s.weight + step, kgDamals, kgHeute));
    if (erwartet.every((wdh) => wdh !== null && wdh >= repMin)) {
      return ergebnis('mehr_gewicht', basis.map((s, i) => ({ weight: runde(s.weight + step), reps: begrenze(erwartet[i]) })), mehr);
    }
    // Sprung zu groß: erst nach zwei Trainings hintereinander mit allen Sätzen an der Grenze
    const davor = frueher[1];
    if (davor && alleOben(davor, anzahl, repMax) && basis.every((s, i) => davor.sets[i].weight >= s.weight)) {
      return ergebnis('sprung', baue((s) => ({ weight: runde(s.weight + step), reps: repMin })), mehr);
    }
    return ergebnis('sprung_zu_gross', baue((s) => ({ weight: s.weight, reps: repMax })), mehr);
  }

  // 5. Zweimal hintereinander im ersten Satz unter der unteren Grenze
  if (frueher.length > 1 && frueher.slice(0, 2).every((t) => moeglicheWdh(t.sets[0]) < repMin) &&
      !nochInEingewoehnung(uebung, frueher, anzahl, koerpergewicht)) {
    const saetze = baue((s) => {
      const weight = leichter(uebung, s.weight, kgHeute, 0.075, 1);
      return { weight, reps: begrenze(erwarteteWdh(uebung, s, weight, kgDamals, kgHeute) ?? repMin) };
    });
    if (saetze[0].weight < basis[0].weight) return ergebnis('zu_schwer', saetze);
  }

  // 6. Sonst: eine Wiederholung mehr, innerhalb der Grenzen
  const saetze = baue((s, gemacht) => ({ weight: s.weight, reps: begrenze(gemacht ? moeglicheWdh(s) + 1 : s.reps) }));
  return ergebnis('mehr_wdh', saetze, {
    vollstaendig,
    luft: basis.some((s) => s.rir > 0),
    unterGrenze: basis.some((s) => moeglicheWdh(s) + 1 < repMin),
  });
}

/** Alle geplanten Sätze gemacht und jeder mindestens an der oberen Grenze? */
function alleOben(training, anzahl, repMax) {
  const saetze = training.sets.slice(0, anzahl);
  return saetze.length >= anzahl && saetze.every((s) => moeglicheWdh(s) >= repMax);
}

/** Geschätzte Wiederholungen mit einem anderen Gewicht. Null, wenn das Körpergewicht dafür fehlt. */
function erwarteteWdh(uebung, satz, gewicht, kgDamals, kgHeute) {
  const alt = lastVon(uebung, satz.weight, kgDamals);
  const neu = lastVon(uebung, gewicht, kgHeute);
  if (alt === null || neu === null || neu <= 0) return null;
  return wdhBeiLast(geschaetztesMaximum(alt, moeglicheWdh(satz)), neu);
}

/**
 * Nach einem großen Sprung (Regel 4) sind Werte unter der Grenze zu erwarten. Darum wird das
 * Gewicht erst wieder leichter, wenn drei Trainings mit dem neuen Gewicht gemacht sind.
 */
function nochInEingewoehnung(uebung, frueher, anzahl, koerpergewicht) {
  const gewicht = frueher[0].sets[0].weight;
  let trainings = 0;
  while (trainings < frueher.length && frueher[trainings].sets[0].weight === gewicht) trainings++;
  if (trainings >= EINGEWOEHNUNG) return false;
  const davor = frueher[trainings];
  if (!davor || davor.sets[0].weight >= gewicht || !alleOben(davor, anzahl, uebung.repMax)) return false;
  const wdh = erwarteteWdh(uebung, davor.sets[0], gewicht,
    koerpergewichtAm(koerpergewicht, davor.startedAt), koerpergewichtAm(koerpergewicht, frueher[trainings - 1].startedAt));
  return wdh === null || wdh < uebung.repMin;
}

function vorschlagHalten({ uebung, basis, vollstaendig, baue, ergebnis }) {
  const { schritt, oben, start } = { ...HALTEN, ...uebung.hold };
  if (vollstaendig && basis.every((s) => s.seconds >= oben)) {
    return ergebnis('halten_gewicht', baue((s) => ({ weight: runde(s.weight + uebung.step), seconds: start })));
  }
  return ergebnis('halten_laenger', baue((s, gemacht) => ({
    weight: s.weight,
    seconds: gemacht && s.seconds < oben ? Math.min(oben, s.seconds + schritt) : s.seconds,
  })), { oben });
}

// ---------- Stillstand und Sätze pro Muskel ----------

/** Besser = mehr Gewicht, oder beim gleichen Gewicht mehr Wiederholungen (bzw. Sekunden) in Summe. */
export function istVerbesserung(neu, alt) {
  const a = arbeitssaetze(neu.sets);
  const b = arbeitssaetze(alt.sets);
  const n = Math.min(a.length, b.length);
  const summe = (saetze, fn) => saetze.slice(0, n).reduce((x, s) => x + fn(s), 0);
  const gewicht = summe(a, (s) => s.weight) - summe(b, (s) => s.weight);
  if (Math.abs(gewicht) > RUNDUNG) return gewicht > 0;
  const leistung = (s) => (s.seconds != null ? s.seconds : moeglicheWdh(s));
  return summe(a, leistung) > summe(b, leistung);
}

/** Drei Trainings ohne Verbesserung: 'mehr_saetze', 'tauschen' oder null. Form 1 bis 3 zählt nicht. */
export function stillstand({ verlauf, saetzeProWoche, ziel = SAETZE_ZIEL }) {
  const zaehlt = verlauf
    .filter((t) => arbeitssaetze(t.sets).length)
    .filter((t) => !(t.form != null && t.form <= FORM_NIEDRIG));
  if (zaehlt.length < 4) return null;
  for (let i = 0; i < 3; i++) if (istVerbesserung(zaehlt[i], zaehlt[i + 1])) return null;
  return saetzeProWoche < ziel ? 'mehr_saetze' : 'tauschen';
}

/** Arbeitssätze pro Woche für einen Muskel, Schnitt der letzten 14 Tage. Es zählt der Hauptmuskel. */
export function saetzeProWoche(saetze, uebungen, muskel, jetzt) {
  const zahl = arbeitssaetze(saetze).filter((s) => {
    const uebung = uebungen.get(s.exerciseId);
    const tage = tageZwischen(s.createdAt, jetzt);
    return uebung && uebung.muscles[0] === muskel && tage >= 0 && tage <= 14;
  }).length;
  return zahl / 2;
}

// ---------- Start ----------

export function gruppe(planId) {
  return planId.startsWith('push') ? 'push' : planId.startsWith('pull') ? 'pull' : 'home';
}

/** Push oder Pull: das, was länger her ist. Ohne jedes Training null. Zuhause zählt nicht. */
export function heuteDran(trainings) {
  const zuletzt = (g) => Math.max(0, ...trainings.filter((t) => gruppe(t.planId) === g).map((t) => t.startedAt));
  const push = zuletzt('push');
  const pull = zuletzt('pull');
  if (!push && !pull) return null;
  return push <= pull ? 'push' : 'pull';
}
