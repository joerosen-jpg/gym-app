// Bildschirm zum Aussuchen einer Übung: beim Tauschen und beim Hinzufügen zu einem Plan.
import { MUSKELN, STANDARD } from './daten.js';
import { speichere } from './db.js';
import { letzterBesterSatz, passende, suche, suchform } from './plan.js';
import { satzText } from './texte.js';
import { blatt, h, melde, zeige } from './ui.js';

/**
 * art          'push', 'pull' oder 'home' (Farbe und Ort für eigene Übungen)
 * kopf, titel  Texte oben
 * fuer         Übung, die ersetzt wird: zeigt zuerst Übungen für denselben Muskel. Sonst null
 * umfang       true: Umschalter „Nur heute“ / „Dauerhaft im Plan“
 * gesperrt     (dauerhaft) => Set von Übungen, die nicht zur Wahl stehen
 * hinweis      (dauerhaft) => Text über dem Knopf
 * uebernehmen  async (uebung, dauerhaft)
 */
export function zeigeAuswahl(app, { art, kopf, titel, uebungen, trainings, fuer = null, umfang = false, gesperrt, hinweis, uebernehmen, abbrechen }) {
  let alle = [...uebungen.values()];
  let dauerhaft = !umfang;
  let gewaehlt = null;
  let speichert = false;

  const erlaubt = () => {
    const nicht = gesperrt(dauerhaft);
    // Übungen nur zum Abhaken (Dehnen, Mobility) gibt es nur zuhause
    return alle.filter((u) => u.id !== fuer?.id && !nicht.has(u.id) && (art === 'home' || u.inputType !== 'check'));
  };
  const passend = () => (fuer ? passende(alle, fuer, gesperrt(dauerhaft)) : []);
  gewaehlt = passend()[0]?.id ?? null;

  const umfangEl = h('div', { class: 'umschalter schmal', role: 'group', 'aria-label': 'Wie lange tauschen' });
  const passendEl = h('div', { class: 'auswahl-block' });
  const trefferEl = h('div', { class: 'auswahl-block' });
  const fussEl = h('div', { class: 'auswahl-fuss' });
  const suchfeld = h('input', {
    id: 'suche', class: 'suchfeld', type: 'search', placeholder: 'Übung suchen', autocomplete: 'off', enterkeyhint: 'search',
    oninput: () => male(), onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); },
  });

  const liste = (eintraege) => h('div', { class: 'auswahl-liste' }, eintraege.map((u) => {
    const zuletzt = letzterBesterSatz(trainings, u.id);
    return h('button', {
      type: 'button', 'data-uebung': u.id, 'aria-pressed': String(u.id === gewaehlt),
      onclick: () => { gewaehlt = u.id; male(); },
    },
    h('span', { class: 'auswahl-text' },
      h('span', { class: 'auswahl-name' }, u.name),
      h('span', { class: 'leise' }, u.inputType === 'check' ? 'Nur zum Abhaken' : zuletzt ? `Zuletzt ${satzText(u, zuletzt)}` : 'Noch nie gemacht')),
    h('span', { class: 'ring', 'aria-hidden': 'true' }));
  }));

  function male() {
    const moeglich = erlaubt();
    if (!moeglich.some((u) => u.id === gewaehlt)) gewaehlt = passend()[0]?.id ?? null;
    const wahl = moeglich.find((u) => u.id === gewaehlt);

    if (umfang) {
      umfangEl.replaceChildren(...[[false, 'Nur heute'], [true, 'Dauerhaft im Plan']].map(([wert, name]) =>
        h('button', { type: 'button', 'aria-pressed': String(dauerhaft === wert), onclick: () => { dauerhaft = wert; male(); } }, name)));
    }

    const gleiche = passend();
    if (fuer) {
      passendEl.replaceChildren(h('h2', {}, 'Trainiert dieselben Muskeln'),
        gleiche.length ? liste(gleiche) : h('p', { class: 'leise' }, 'Keine weitere Übung dafür angelegt.'));
    }

    const text = suchfeld.value.trim();
    let treffer = [];
    if (suchform(text)) treffer = suche(moeglich, text);
    else if (!fuer) treffer = suche(moeglich, '');
    // Eine über die Suche gewählte Übung bleibt sichtbar, auch wenn das Suchfeld wieder leer ist
    else if (wahl && !gleiche.some((u) => u.id === wahl.id)) treffer = [wahl];
    trefferEl.replaceChildren(...[
      treffer.length > 0 && liste(treffer),
      !treffer.length && text && h('p', { class: 'leise' }, 'Nichts gefunden. Du kannst sie als eigene Übung anlegen.'),
      h('button', { type: 'button', class: 'textknopf link', onclick: anlegen }, 'Eigene Übung anlegen'),
    ].filter(Boolean));

    fussEl.replaceChildren(
      h('p', {}, hinweis(dauerhaft)),
      h('button', {
        type: 'button', class: 'haupt dunkel', 'data-key': 'uebernehmen',
        onclick: async () => {
          if (!wahl) return melde('Such dir zuerst eine Übung aus.');
          if (speichert) return;
          speichert = true;
          try {
            await uebernehmen(wahl, dauerhaft);
          } catch (fehler) {
            console.error(fehler);
            melde('Das konnte nicht gespeichert werden. Versuch es noch einmal.');
          } finally {
            speichert = false;
          }
        },
      }, wahl ? `${wahl.name} ${fuer ? 'übernehmen' : 'hinzufügen'}` : 'Übung auswählen'));
  }

  function anlegen() {
    zeigeEigeneUebung(app, {
      art, uebungen: alle, name: suchfeld.value.trim(), muskel: fuer?.muscles[0],
      fertig: (neu) => {
        alle = [...alle, neu];
        uebungen.set(neu.id, neu);
        suchfeld.value = '';
        gewaehlt = neu.id;
        male();
      },
    });
  }

  const suchblock = h('div', { class: 'auswahl-block' }, h('label', { for: 'suche' }, fuer ? 'Andere Übung' : 'Übung'), suchfeld);
  male();
  zeige(h('main', { class: `auswahl thema-${art}` },
    h('header', { class: 'auswahl-kopf' },
      h('div', { class: 'kopf-zeile' },
        h('span', { class: 'plan-name' }, kopf),
        h('div', { class: 'kopf-knoepfe' }, h('button', { type: 'button', class: 'beenden', onclick: abbrechen }, 'Abbrechen'))),
      h('h1', { lang: 'de' }, titel)),
    h('div', { class: 'auswahl-inhalt' }, umfang && umfangEl, fuer && passendEl, suchblock, trefferEl),
    fussEl));
  window.scrollTo(0, 0);
}

// ---------- Eigene Übung ----------

const EINGABEN = {
  weight_reps: 'Gewicht und Wiederholungen',
  bodyweight_reps: 'Körpergewicht und Wiederholungen',
  weight_seconds: 'Gewicht und Sekunden halten',
  check: 'Nur zum Abhaken',
};

export function zeigeEigeneUebung(app, { art, uebungen, name = '', muskel, fertig }) {
  blatt('Eigene Übung', (zu) => {
    const auswahl = (id, werte, aktiv) => h('select', { id, class: 'feld' },
      werte.map(([wert, text]) => h('option', { value: wert, selected: wert === aktiv }, text)));
    const haken = (id, text) => h('label', { class: 'haken-zeile', for: id }, h('input', { id, type: 'checkbox' }), h('span', {}, text));

    const nameEl = h('input', { id: 'eigene-name', class: 'feld', autocomplete: 'off', maxlength: '40', value: name });
    const muskelEl = auswahl('eigene-muskel', [['', 'Bitte wählen'], ...MUSKELN.map((m) => [m, m])], muskel ?? '');
    const artEl = auswahl('eigene-art', Object.entries(EINGABEN).filter(([w]) => art === 'home' || w !== 'check'), 'weight_reps');
    const seite = haken('eigene-seite', 'Gewicht pro Seite (Maschine mit Scheiben)');
    const bein = haken('eigene-bein', 'Wiederholungen pro Bein oder Arm');
    const passeAn = () => {
      seite.hidden = !['weight_reps', 'weight_seconds'].includes(artEl.value);
      bein.hidden = !['weight_reps', 'bodyweight_reps'].includes(artEl.value);
    };
    artEl.addEventListener('change', passeAn);
    passeAn();

    let speichert = false;
    return h('form', {
      novalidate: true,
      onsubmit: async (e) => {
        e.preventDefault();
        if (speichert) return;
        const neuerName = nameEl.value.trim().replace(/\s+/g, ' ');
        const inputType = artEl.value;
        if (!suchform(neuerName)) return melde('Gib der Übung einen Namen.');
        if (uebungen.some((u) => suchform(u.name) === suchform(neuerName))) return melde('Diese Übung gibt es schon. Du findest sie über die Suche.');
        if (!muskelEl.value && inputType !== 'check') return melde('Wähl den Hauptmuskel aus.');
        const angehakt = (el) => !el.hidden && el.querySelector('input').checked;
        const neu = {
          ...STANDARD,
          id: 'eigene_' + crypto.randomUUID(), name: neuerName, muscles: muskelEl.value ? [muskelEl.value] : [], inputType,
          weightPerSide: angehakt(seite), plates: angehakt(seite), repsPerSide: angehakt(bein),
          assistable: inputType === 'bodyweight_reps', place: art === 'home' ? 'home' : 'gym', custom: true,
        };
        speichert = true;
        try {
          await speichere(app.db, 'exercises', neu);
        } catch (fehler) {
          console.error(fehler);
          speichert = false;
          return melde('Die Übung konnte nicht gespeichert werden.');
        }
        zu();
        fertig(neu);
      },
    },
    h('label', { for: 'eigene-name' }, 'Name'), nameEl,
    h('label', { for: 'eigene-muskel' }, 'Hauptmuskel'), muskelEl,
    h('label', { for: 'eigene-art' }, 'Was trägst du ein?'), artEl,
    seite, bein,
    h('button', { type: 'submit', class: 'haupt dunkel' }, 'Übung anlegen'),
    h('button', { type: 'button', class: 'neben', onclick: zu }, 'Abbrechen'));
  });
}
