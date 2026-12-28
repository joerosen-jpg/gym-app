// Fenster zum Eintragen des Körpergewichts, für Training und Einstellungen.
import { speichere } from './db.js';
import { datumsSchluessel, koerpergewichtAm } from './regeln.js';
import { leseZahl, zahl } from './texte.js';
import { blatt, h, melde } from './ui.js';

/** eintraege: bisherige Werte. fertig(neueListe) läuft nach dem Speichern. */
export function fragtKoerpergewicht(app, eintraege, fertig) {
  blatt('Dein Körpergewicht', (zu) => {
    const jetzt = koerpergewichtAm(eintraege, Date.now());
    const feld = h('input', { id: 'koerpergewicht', class: 'feld', inputmode: 'decimal', autocomplete: 'off', value: jetzt === null ? '' : zahl(jetzt) });
    return h('form', {
      novalidate: true,
      onsubmit: async (e) => {
        e.preventDefault();
        const kg = leseZahl(feld.value);
        if (kg === null || kg < 30 || kg > 300) return melde('Gib dein Gewicht in kg ein, zum Beispiel 78,5.');
        const eintrag = { date: datumsSchluessel(Date.now()), kg };
        try {
          await speichere(app.db, 'bodyweight', eintrag);
        } catch (fehler) {
          console.error(fehler);
          return melde('Das Körpergewicht konnte nicht gespeichert werden.');
        }
        zu();
        fertig([...eintraege.filter((x) => x.date !== eintrag.date), eintrag]);
      },
    },
    h('label', { for: 'koerpergewicht' }, 'Gewicht in kg'), feld,
    h('button', { type: 'submit', class: 'haupt dunkel' }, 'Speichern'));
  });
}
