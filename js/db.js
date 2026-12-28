// Datenbank im Browser (IndexedDB). Alle Daten bleiben auf dem Gerät.
import { UEBUNGEN, PLAENE } from './daten.js';

export const DB_NAME = 'gym-app';

/**
 * Jede Funktion hebt die Datenbank um eine Version an.
 *
 * WICHTIG: Bestehende Einträge nie ändern oder löschen, nur neue unten anhängen.
 * Auf dem iPhone läuft vielleicht noch eine alte Version, die von dort aus weiter aktualisiert.
 * Eine Migration darf nie Trainingsdaten löschen (sessions, sets, checks, bodyweight).
 */
export const MIGRATIONEN = [
  function version1(db, tx) {
    db.createObjectStore('exercises', { keyPath: 'id' });
    db.createObjectStore('plans', { keyPath: 'id' });
    db.createObjectStore('sessions', { keyPath: 'id' }).createIndex('startedAt', 'startedAt');
    db.createObjectStore('checks', { keyPath: ['sessionId', 'exerciseId'] });
    const sets = db.createObjectStore('sets', { keyPath: 'id' });
    sets.createIndex('sessionId', 'sessionId');
    sets.createIndex('exerciseId', 'exerciseId');
    db.createObjectStore('bodyweight', { keyPath: 'date' });
    for (const u of UEBUNGEN) tx.objectStore('exercises').add(u);
    for (const p of PLAENE) tx.objectStore('plans').add(p);
  },
  // Fullbody speichert nur noch die Beinübungen. Der Rest kommt immer aus Push oder Pull,
  // damit eine Änderung dort auch im Fullbody gilt.
  function version2(db, tx) {
    const plans = tx.objectStore('plans');
    for (const basisId of ['push', 'pull']) {
      plans.get(basisId).onsuccess = (b) => {
        plans.get(basisId + '_full').onsuccess = (f) => {
          const basis = new Set(b.target.result.items.map((i) => i.exerciseId));
          const voll = f.target.result;
          const items = voll.items.filter((i) => !basis.has(i.exerciseId)).map((i, order) => ({ ...i, order }));
          plans.put({ ...voll, items });
        };
      };
    }
  },
  // Merkzettel der App, zum Beispiel wann das letzte Backup war. Gehört nicht ins Backup.
  function version3(db) {
    db.createObjectStore('settings', { keyPath: 'id' });
  },
  // Hyperextensions zählen nur noch das Gewicht, ohne Körpergewicht. Die Sätze bleiben, wie sie sind:
  // Dort stand schon immer nur das Zusatzgewicht. Dazu ein Platz für Ziele pro Muskel.
  function version4(db, tx) {
    db.createObjectStore('goals', { keyPath: 'muscle' });
    const exercises = tx.objectStore('exercises');
    exercises.get('hyperextensions').onsuccess = (e) => {
      if (e.target.result) exercises.put({ ...e.target.result, inputType: 'weight_reps' });
    };
  },
];

/** Alle Bereiche, die ins Backup gehören. Neue Bereiche hier eintragen, ein Test passt darauf auf. */
export const DATEN = ['exercises', 'plans', 'sessions', 'checks', 'sets', 'bodyweight', 'goals'];
/** In einer älteren Datenbank gibt es neuere Bereiche noch nicht. */
const vorhanden = (db) => DATEN.filter((store) => db.objectStoreNames.contains(store));

export function oeffneDb(name = DB_NAME, migrationen = MIGRATIONEN) {
  return new Promise((fertig, fehler) => {
    const anfrage = indexedDB.open(name, migrationen.length);
    anfrage.onupgradeneeded = (e) => {
      for (let v = e.oldVersion; v < migrationen.length; v++) migrationen[v](anfrage.result, anfrage.transaction);
    };
    anfrage.onsuccess = () => {
      // Ein anderer Tab will aktualisieren: Platz machen, statt ihn zu blockieren
      anfrage.result.onversionchange = () => anfrage.result.close();
      fertig(anfrage.result);
    };
    anfrage.onerror = () => fehler(anfrage.error);
  });
}

/** Führt `arbeit` in einer Transaktion aus: Entweder klappt alles oder nichts wird geändert. */
function transaktion(db, stores, modus, arbeit) {
  return new Promise((fertig, fehler) => {
    // strict: erst melden, wenn die Daten wirklich auf dem Speicher liegen
    const tx = db.transaction(stores, modus, { durability: 'strict' });
    let anfrage;
    tx.oncomplete = () => fertig(anfrage && anfrage.result);
    tx.onerror = () => fehler(tx.error);
    tx.onabort = () => fehler(tx.error || new Error('Speichern abgebrochen'));
    try {
      anfrage = arbeit(tx);
    } catch (fehlerImCode) {
      // Ohne Abbruch würde gespeichert, was bis hierher schon geändert war
      tx.abort();
      fehler(fehlerImCode);
    }
  });
}

export const alle = (db, store) => transaktion(db, store, 'readonly', (tx) => tx.objectStore(store).getAll());
export const hole = (db, store, id) => transaktion(db, store, 'readonly', (tx) => tx.objectStore(store).get(id));
export const speichere = (db, store, eintrag) => transaktion(db, store, 'readwrite', (tx) => tx.objectStore(store).put(eintrag));

/** Speichert mehrere Einträge auf einmal: [[store, eintrag], ...]. Entweder alle oder keinen. */
export const speichereAlles = (db, eintraege) =>
  transaktion(db, [...new Set(eintraege.map(([store]) => store))], 'readwrite', (tx) => {
    for (const [store, eintrag] of eintraege) tx.objectStore(store).put(eintrag);
  });

/** Liest alle Daten in einem Zug, damit alles zusammenpasst. */
export async function leseDaten(db) {
  const anfragen = {};
  const stores = vorhanden(db);
  await transaktion(db, stores, 'readonly', (tx) => {
    for (const store of stores) anfragen[store] = tx.objectStore(store).getAll();
  });
  return Object.fromEntries(stores.map((store) => [store, anfragen[store].result]));
}

/** Ersetzt alle Daten auf einmal und schreibt dazu Merkzettel. Geht etwas schief, bleibt alles beim Alten. */
export function ersetzeDaten(db, daten, merkzettel = []) {
  const stores = vorhanden(db);
  return transaktion(db, [...stores, ...(merkzettel.length ? ['settings'] : [])], 'readwrite', (tx) => {
    for (const store of stores) {
      tx.objectStore(store).clear();
      for (const eintrag of daten[store]) tx.objectStore(store).put(eintrag);
    }
    for (const m of merkzettel) tx.objectStore('settings').put(m);
  });
}

export const loescheDb = (name) => new Promise((fertig, fehler) => {
  const anfrage = indexedDB.deleteDatabase(name);
  anfrage.onsuccess = () => fertig();
  anfrage.onerror = () => fehler(anfrage.error);
});

/** Nimmt ein Häkchen im Home Workout zurück, mit den Sätzen dieser Übung an diesem Tag. */
export function entferneHaken(db, sessionId, exerciseId) {
  return transaktion(db, ['checks', 'sets'], 'readwrite', (tx) => {
    tx.objectStore('checks').delete([sessionId, exerciseId]);
    tx.objectStore('sets').index('sessionId').openCursor(sessionId).onsuccess = (e) => {
      const zeiger = e.target.result;
      if (!zeiger) return;
      if (zeiger.value.exerciseId === exerciseId) zeiger.delete();
      zeiger.continue();
    };
  });
}

export const loescheSatz = (db, id) => transaktion(db, 'sets', 'readwrite', (tx) => tx.objectStore('sets').delete(id));

/** Löscht ein ganzes Training mit Sätzen und Häkchen. Nur nach Rückfrage verwenden. */
export function loescheTraining(db, sessionId) {
  return transaktion(db, ['sessions', 'sets', 'checks'], 'readwrite', (tx) => {
    tx.objectStore('sessions').delete(sessionId);
    tx.objectStore('checks').delete(IDBKeyRange.bound([sessionId], [sessionId, []]));
    tx.objectStore('sets').index('sessionId').openCursor(sessionId).onsuccess = (e) => {
      const zeiger = e.target.result;
      if (!zeiger) return;
      zeiger.delete();
      zeiger.continue();
    };
  });
}

/** Entfernt ein Training nur, wenn wirklich nichts darin eingetragen ist. */
export function loescheLeeresTraining(db, sessionId) {
  return transaktion(db, ['sessions', 'sets', 'checks'], 'readwrite', (tx) => {
    const saetze = tx.objectStore('sets').index('sessionId').count(sessionId);
    saetze.onsuccess = () => {
      const bereich = IDBKeyRange.bound([sessionId], [sessionId, []]);
      const haken = tx.objectStore('checks').count(bereich);
      haken.onsuccess = () => {
        if (saetze.result === 0 && haken.result === 0) tx.objectStore('sessions').delete(sessionId);
      };
    };
  });
}

/** Alle Trainings mit mindestens einem Satz oder Häkchen, mit ihren Sätzen, neuestes zuerst. */
export async function ladeTrainings(db) {
  const [sessions, sets, checks] = await Promise.all([alle(db, 'sessions'), alle(db, 'sets'), alle(db, 'checks')]);
  const nachId = new Map(sessions.map((s) => [s.id, { ...s, sets: [], checks: [] }]));
  for (const s of sets) nachId.get(s.sessionId)?.sets.push(s);
  for (const c of checks) nachId.get(c.sessionId)?.checks.push(c);
  return [...nachId.values()]
    .filter((s) => s.sets.length || s.checks.length)
    .sort((a, b) => b.startedAt - a.startedAt);
}
