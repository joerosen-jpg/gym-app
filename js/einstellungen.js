// Bildschirm „Einstellungen“: Backup speichern und einlesen, Körpergewicht.
import { BackupFehler, dateiName, erstelleBackup, letztesBackupAm, pruefeBackup, spieleEin, zaehle } from './backup.js';
import { alle, hole, speichere } from './db.js';
import { fragtKoerpergewicht } from './koerper.js';
import { koerpergewichtAm, tageZwischen } from './regeln.js';
import { datumText, mehrzahl, vorTagen, zahl } from './texte.js';
import { blatt, h, melde, navigation, zeige } from './ui.js';

const MAX_BYTES = 100 * 1024 * 1024; // so groß wird ein Backup nie, schützt vor falsch gewählten Videos

export async function zeigeEinstellungen(app) {
  // Die Datei liegt schon bereit, bevor der Knopf gedrückt wird:
  // Das iPhone öffnet das Teilen-Menü nur direkt nach dem Tippen, nicht nach einer Wartezeit.
  const [backup, letztes, vorher, koerper, version] = await Promise.all([
    erstelleBackup(app.db), letztesBackupAm(app.db), hole(app.db, 'settings', 'vorEinlesen'), alle(app.db, 'bodyweight'), appVersion(),
  ]);
  const datei = new File([JSON.stringify(backup)], dateiName(backup.erstellt), { type: 'application/json' });
  const kg = koerpergewichtAm(koerper, Date.now());

  const dateiFeld = h('input', {
    id: 'backup-datei', type: 'file', accept: '.json,application/json', hidden: true,
    onchange: async (e) => {
      const [gewaehlt] = e.target.files;
      if (gewaehlt) await pruefeUndFrage(app, gewaehlt, backup);
      dateiFeld.value = ''; // dieselbe Datei lässt sich noch einmal wählen
    },
  });

  zeige(h('main', { class: 'seite' },
    h('h1', { class: 'frage' }, 'Einstellungen'),
    h('section', { class: 'karte einstellung', 'aria-label': 'Backup' },
      h('h2', {}, 'Backup'),
      h('p', {}, 'Deine Trainings liegen nur auf diesem Gerät. Ein Backup ist eine Datei mit allen Trainings, Plänen und Übungen.'),
      h('p', { class: 'stand' }, letztes ? `Letztes Backup: ${vorTagen(tageZwischen(letztes, Date.now()))}` : 'Noch kein Backup gespeichert'),
      h('button', { type: 'button', class: 'haupt dunkel', 'data-key': 'backup-speichern', onclick: () => sichere(app, datei, backup) }, 'Backup speichern'),
      h('button', { type: 'button', class: 'neben', 'data-key': 'backup-einlesen', onclick: () => dateiFeld.click() }, 'Backup einlesen'),
      dateiFeld,
      vorher && h('button', { type: 'button', class: 'textknopf link', 'data-key': 'zurueckholen', onclick: () => fragtZurueck(app, vorher) },
        'Stand vor dem Einlesen zurückholen')),
    h('section', { class: 'karte einstellung', 'aria-label': 'Körpergewicht' },
      h('h2', {}, 'Körpergewicht'),
      h('p', {}, 'Zählt bei Klimmzügen, Dips und Hyperextensions mit.'),
      h('button', { type: 'button', class: 'zeile', 'data-key': 'kg', onclick: () => fragtKoerpergewicht(app, koerper, () => zeigeEinstellungen(app)) },
        h('span', {}, kg === null ? 'Noch nicht eingetragen' : `${zahl(kg)} kg`),
        h('span', { class: 'link' }, kg === null ? 'Eintragen' : 'Ändern'))),
    version && h('p', { class: 'leise version' }, `App-Version ${version}`),
    navigation(null, app.gehe)));
}

/** Zum Nachschauen, ob ein Update schon angekommen ist. */
async function appVersion() {
  try {
    const namen = (await caches.keys()).filter((n) => n.startsWith('gym-app-'));
    return namen.length === 1 ? namen[0].slice('gym-app-'.length) : null;
  } catch {
    return null;
  }
}

async function sichere(app, datei, backup) {
  let meldung = 'Backup gespeichert.';
  try {
    if (navigator.canShare?.({ files: [datei] })) {
      await navigator.share({ files: [datei] }); // iPhone: Teilen-Menü, dort „In Dateien sichern“
    } else {
      const adresse = URL.createObjectURL(datei);
      h('a', { href: adresse, download: datei.name }).click();
      setTimeout(() => URL.revokeObjectURL(adresse), 60000);
      meldung = 'Backup liegt bei deinen Downloads.';
    }
  } catch (fehler) {
    if (fehler.name === 'AbortError') return melde('Abgebrochen, kein Backup gespeichert.');
    console.error(fehler);
    return melde('Das Backup konnte nicht gespeichert werden. Versuch es noch einmal.');
  }
  await speichere(app.db, 'settings', { id: 'letztesBackup', am: backup.erstellt }).catch((f) => console.error(f));
  await zeigeEinstellungen(app);
  melde(meldung);
}

const inhaltText = (daten) => {
  const { trainings, saetze } = zaehle(daten);
  return `${mehrzahl(trainings, 'Training', 'Trainings')} mit ${mehrzahl(saetze, 'Satz', 'Sätzen')}`;
};

async function pruefeUndFrage(app, datei, jetzt) {
  let neu;
  try {
    if (datei.size > MAX_BYTES) throw new BackupFehler('Diese Datei ist kein Backup dieser App.');
    neu = pruefeBackup(await datei.text());
  } catch (fehler) {
    if (!(fehler instanceof BackupFehler)) console.error(fehler);
    return melde(fehler instanceof BackupFehler ? fehler.message : 'Die Datei konnte nicht gelesen werden.');
  }
  const leer = zaehle(jetzt.daten).trainings === 0;
  blatt('Backup einlesen?', (zu) => [
    h('p', {}, `Backup vom ${datumText(neu.erstellt)}: ${inhaltText(neu.daten)}.`),
    h('p', {}, leer
      ? 'Auf diesem Gerät sind noch keine Trainings.'
      : `Auf diesem Gerät: ${inhaltText(jetzt.daten)}. Das Backup ersetzt sie. Du kannst sie danach zurückholen.`),
    einmal('Backup einlesen', 'einlesen', async () => {
      if (await fuehreAus(() => spieleEin(app.db, neu))) { zu(); await zeigeEinstellungen(app); melde('Backup eingelesen.'); }
    }),
    h('button', { type: 'button', class: 'neben', onclick: zu }, 'Abbrechen'),
  ]);
}

function fragtZurueck(app, vorher) {
  blatt('Stand zurückholen?', (zu) => [
    h('p', {}, `Stand vom ${datumText(vorher.backup.erstellt)}: ${inhaltText(vorher.backup.daten)}.`),
    h('p', {}, 'Er ersetzt, was jetzt in der App ist. Auch das lässt sich danach wieder zurückholen.'),
    einmal('Zurückholen', 'zurueck', async () => {
      if (await fuehreAus(() => spieleEin(app.db, vorher.backup, vorher.letztesBackup))) { zu(); await zeigeEinstellungen(app); melde('Stand zurückgeholt.'); }
    }),
    h('button', { type: 'button', class: 'neben', onclick: zu }, 'Abbrechen'),
  ]);
}

async function fuehreAus(arbeit) {
  try {
    await arbeit();
    return true;
  } catch (fehler) {
    console.error(fehler);
    melde('Das hat nicht geklappt. Deine Daten sind unverändert.');
    return false;
  }
}

/** Knopf, der während der Arbeit gesperrt ist: Ein Doppeltipp würde den aufgehobenen Stand überschreiben. */
function einmal(name, key, arbeit) {
  const knopf = h('button', {
    type: 'button', class: 'haupt dunkel', 'data-key': key,
    onclick: async () => {
      if (knopf.disabled) return;
      knopf.disabled = true;
      await arbeit();
      knopf.disabled = false;
    },
  }, name);
  return knopf;
}
