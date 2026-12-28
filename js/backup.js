// Backup: alle Daten als eine JSON-Datei (Text, den jedes Programm lesen kann) und wieder zurück.
import { PLAN_NAMEN } from './daten.js';
import { ersetzeDaten, hole, leseDaten, loescheDb, MIGRATIONEN, oeffneDb } from './db.js';
import { datumsSchluessel, tageZwischen } from './regeln.js';

export const ERINNERUNG_TAGE = 14;
const KENNUNG = 'gym-app-backup';

/** Fehler mit einem Text, der so angezeigt werden darf. */
export class BackupFehler extends Error {}
const FREMD = 'Diese Datei ist kein Backup dieser App.';
const KAPUTT = 'Dieses Backup ist beschädigt. Deine Daten sind unverändert.';
const ZU_NEU = 'Dieses Backup ist aus einer neueren App-Version. Schließ die App ganz, öffne sie noch einmal und versuch es dann wieder.';

export async function erstelleBackup(db, jetzt = Date.now()) {
  return { art: KENNUNG, dbVersion: db.version, erstellt: jetzt, daten: await leseDaten(db) };
}

/** „gym-backup-2026-12-28-1432.json“: mit Uhrzeit, damit kein älteres Backup überschrieben wird. */
export function dateiName(zeit) {
  const d = new Date(zeit);
  const zwei = (n) => String(n).padStart(2, '0');
  return `gym-backup-${datumsSchluessel(zeit)}-${zwei(d.getHours())}${zwei(d.getMinutes())}.json`;
}

/** Trainings mit Inhalt und Sätze zählen, zum Vergleichen vor dem Einlesen. */
export function zaehle({ sets, checks }) {
  return { trainings: new Set([...sets, ...checks].map((x) => x.sessionId)).size, saetze: sets.length };
}

// ---------- Prüfen ----------

const text = (x) => typeof x === 'string' && x !== '';
const nummer = (x) => typeof x === 'number' && Number.isFinite(x);
const nummerOderLeer = (x) => x === null || nummer(x);
const planId = (x) => text(x) && Object.hasOwn(PLAN_NAMEN, x);
const items = (x) => Array.isArray(x) && x.every((i) => i && text(i.exerciseId) && nummer(i.sets));

const FORM = {
  exercises: (u) => text(u.id) && text(u.name) && Array.isArray(u.muscles) && u.muscles.every(text) && Array.isArray(u.alternatives)
    && ['weight_reps', 'bodyweight_reps', 'weight_seconds', 'check'].includes(u.inputType)
    && nummer(u.step) && u.step > 0 && nummer(u.repMin) && nummer(u.repMax),
  plans: (p) => planId(p.id) && items(p.items),
  sessions: (s) => text(s.id) && planId(s.planId) && nummer(s.startedAt) && nummerOderLeer(s.finishedAt) && nummerOderLeer(s.form) && items(s.items),
  checks: (c) => text(c.sessionId) && text(c.exerciseId),
  sets: (s) => text(s.id) && text(s.sessionId) && text(s.exerciseId) && nummer(s.order) && nummer(s.weight) && nummer(s.createdAt)
    && nummerOderLeer(s.reps) && nummerOderLeer(s.seconds) && (s.reps !== null || s.seconds !== null) && nummerOderLeer(s.rir),
  bodyweight: (k) => /^\d{4}-\d\d-\d\d$/.test(k.date) && nummer(k.kg),
  goals: (z) => text(z.muscle) && nummer(z.sets) && z.sets > 0,
};
const SEIT_VERSION = { goals: 4 }; // Bereiche, die es in älteren Backups noch nicht gibt

/** Liest den Inhalt einer Datei und prüft ihn gründlich, bevor irgendetwas geändert wird. */
export function pruefeBackup(inhalt, version = MIGRATIONEN.length) {
  let b;
  try {
    b = JSON.parse(inhalt);
  } catch {
    // Abgeschnittene eigene Datei oder etwas ganz anderes
    throw new BackupFehler(String(inhalt).includes(KENNUNG) ? KAPUTT : FREMD);
  }
  if (b?.art !== KENNUNG) throw new BackupFehler(FREMD);
  if (!Number.isInteger(b.dbVersion) || b.dbVersion < 1 || !nummer(b.erstellt)) throw new BackupFehler(KAPUTT);
  if (b.dbVersion > version) throw new BackupFehler(ZU_NEU);

  const d = b.daten;
  const pruefe = (stimmt) => { if (!stimmt) throw new BackupFehler(KAPUTT); };
  pruefe(d && typeof d === 'object');
  for (const [store, passt] of Object.entries(FORM)) {
    if (b.dbVersion < (SEIT_VERSION[store] ?? 1)) continue;
    pruefe(Array.isArray(d[store]) && d[store].every((x) => x && typeof x === 'object' && passt(x)));
  }
  // Alles muss zusammengehören: Pläne und Sätze kennen ihre Übung, Sätze ihr Training
  const uebungen = new Set(d.exercises.map((u) => u.id));
  const trainings = new Set(d.sessions.map((s) => s.id));
  pruefe(Object.keys(PLAN_NAMEN).every((id) => d.plans.some((p) => p.id === id)));
  pruefe([...d.plans, ...d.sessions].every((x) => x.items.every((i) => uebungen.has(i.exerciseId))));
  pruefe([...d.sets, ...d.checks].every((x) => trainings.has(x.sessionId) && uebungen.has(x.exerciseId)));
  return b;
}

// ---------- Einlesen ----------

/** Hebt ein älteres Backup auf den heutigen Stand, mit denselben Migrationen wie bei einem App-Update. */
async function aktuelleDaten(backup, migrationen) {
  if (backup.dbVersion === migrationen.length) return backup.daten;
  const NAME = 'gym-app-einlesen'; // Zwischenablage, danach wieder gelöscht
  await loescheDb(NAME);
  try {
    let db = await oeffneDb(NAME, migrationen.slice(0, backup.dbVersion));
    try { await ersetzeDaten(db, backup.daten); } finally { db.close(); }
    db = await oeffneDb(NAME, migrationen);
    try { return await leseDaten(db); } finally { db.close(); }
  } finally {
    await loescheDb(NAME).catch((f) => console.error(f));
  }
}

/**
 * Ersetzt alle Daten durch das Backup. Der bisherige Stand wird im selben Schritt aufgehoben.
 * letztesBackup: wann die neuen Daten zuletzt als Datei gesichert wurden.
 */
export async function spieleEin(db, backup, letztesBackup = backup.erstellt, migrationen = MIGRATIONEN) {
  const neu = await aktuelleDaten(backup, migrationen);
  const bisher = await erstelleBackup(db);
  const d = bisher.daten;
  const hatInhalt = d.sets.length || d.checks.length || d.bodyweight.length || d.exercises.some((u) => u.custom);
  await ersetzeDaten(db, neu, [
    { id: 'letztesBackup', am: letztesBackup },
    ...(hatInhalt ? [{ id: 'vorEinlesen', backup: bisher, letztesBackup: await letztesBackupAm(db) }] : []),
  ]);
}

export const letztesBackupAm = async (db) => (await hole(db, 'settings', 'letztesBackup'))?.am ?? null;

// ---------- Erinnerung ----------

/**
 * Tage seit dem letzten Backup (oder seit dem ersten Training, wenn es noch keines gibt).
 * null, solange keine Erinnerung nötig ist oder seither nichts dazugekommen ist.
 */
export function erinnerung(trainings, letztes, jetzt) {
  const neu = trainings.some((t) => Math.max(t.startedAt, ...t.sets.map((s) => s.createdAt)) > (letztes ?? 0));
  if (!neu) return null;
  const tage = tageZwischen(letztes ?? Math.min(...trainings.map((t) => t.startedAt)), jetzt);
  return tage > ERINNERUNG_TAGE ? tage : null;
}
