// „Zuhause“: Übungen abhaken, Werte sind freiwillig. Jedes Häkchen wird sofort gespeichert.
import { alle, entferneHaken, ladeTrainings, loescheLeeresTraining, loescheSatz, speichere, speichereAlles } from './db.js';
import { tagesplan } from './plan.js';
import { tageZwischen } from './regeln.js';
import { leistungText, mehrzahl, satzText, zahl } from './texte.js';
import { blatt, h, melde, zaehler } from './ui.js';

const OFFEN_MAX = 12 * 3600 * 1000;

/** Das Home Workout, an dem gerade eingetragen wird: das von heute oder eins, das über Mitternacht läuft. */
function aktuelles(trainings) {
  const jetzt = Date.now();
  return trainings.find((t) => t.planId === 'home' &&
    (tageZwischen(t.startedAt, jetzt) === 0 || (!t.finishedAt && jetzt - t.startedAt < OFFEN_MAX))) ?? null;
}

// Schnelles Tippen auf mehrere Häkchen: eins nach dem anderen speichern, sonst entstünden zwei Trainings
let kette = Promise.resolve();
function nacheinander(arbeit) {
  kette = kette.then(arbeit).catch((fehler) => {
    console.error(fehler);
    melde('Das konnte nicht gespeichert werden. Versuch es noch einmal.');
  });
  return kette;
}

/** Woran wird eingetragen? Normal am Home Workout von heute. Der Verlauf übergibt stattdessen ein altes. */
const HEUTE = {
  finde: aktuelles,
  neu: () => ({ id: crypto.randomUUID(), planId: 'home', startedAt: Date.now(), finishedAt: null, form: null, note: '', items: [], current: null }),
  zeit: () => Date.now(),
  vergangen: false,
};

/** Häkchen setzen, bei Bedarf mit neuem Training. Liefert die Id des Trainings. */
async function hakeAb(db, ziel, exerciseId, saetze = []) {
  const da = ziel.finde(await ladeTrainings(db));
  const session = da ? null : ziel.neu();
  const sessionId = da?.id ?? session.id;
  await speichereAlles(db, [
    ...(session ? [['sessions', session]] : []),
    ['checks', { sessionId, exerciseId }],
    ...saetze.map((s) => ['sets', { ...s, sessionId, exerciseId }]),
  ]);
  return sessionId;
}

export async function zuhauseInhalt(app, neuZeichnen, ziel = HEUTE) {
  const [trainings, plaene, exercises] = await Promise.all([ladeTrainings(app.db), alle(app.db, 'plans'), alle(app.db, 'exercises')]);
  const uebungen = new Map(exercises.map((u) => [u.id, u]));
  const heute = ziel.finde(trainings);
  const erledigt = new Set(heute?.checks.map((c) => c.exerciseId));
  const imPlan = tagesplan('home', plaene).map((i) => i.exerciseId);
  // Heute abgehakt, aber inzwischen aus dem Plan genommen: trotzdem zeigen
  const ids = [...imPlan, ...[...erledigt].filter((id) => !imPlan.includes(id))];

  const zeile = (id) => {
    const u = uebungen.get(id);
    const an = erledigt.has(id);
    const saetze = heute?.sets.filter((s) => s.exerciseId === id) ?? [];
    return h('div', { class: 'heim-zeile' + (an ? ' an' : '') },
      h('button', {
        type: 'button', class: 'heim-haken', 'data-key': 'haken-' + id, 'aria-pressed': String(an),
        onclick: () => (an ? nimmZurueck(app, heute.id, u, saetze.length, neuZeichnen) : nacheinander(async () => { await hakeAb(app.db, ziel, id); await neuZeichnen(); })),
      }, h('span', { class: 'kaestchen', 'aria-hidden': 'true' }), h('span', { class: 'heim-name' }, u.name)),
      u.inputType !== 'check' && h('button', {
        type: 'button', class: 'heim-werte', 'data-key': 'werte-' + id, 'aria-label': `Werte für ${u.name} eintragen`,
        onclick: () => zeigeWerte(app, ziel, u, neuZeichnen),
      }, saetze.length ? mehrzahl(saetze.length, 'Satz', 'Sätze') : 'Werte'));
  };

  return [
    h('div', { class: 'heim-liste' }, ids.map(zeile)),
    !ziel.vergangen && h('div', { class: 'heim-fuss thema-home' },
      h('button', {
        type: 'button', class: 'haupt', 'data-key': 'heim-speichern',
        onclick: () => nacheinander(async () => {
          const jetzt = aktuelles(await ladeTrainings(app.db));
          if (!jetzt) return melde('Hak zuerst etwas ab.');
          const { sets, checks, ...session } = jetzt;
          await speichere(app.db, 'sessions', { ...session, finishedAt: Date.now() });
          app.ort = 'gym';
          await neuZeichnen();
          window.scrollTo(0, 0);
          melde('Home Workout gespeichert.');
        }),
      }, 'Home Workout speichern')),
  ];
}

function nimmZurueck(app, sessionId, u, anzahl, neuZeichnen) {
  const weg = () => nacheinander(async () => {
    await entferneHaken(app.db, sessionId, u.id);
    await loescheLeeresTraining(app.db, sessionId);
    await neuZeichnen();
  });
  if (!anzahl) return weg();
  blatt('Häkchen entfernen?', (zu) => [
    h('p', {}, `${u.name}: ${mehrzahl(anzahl, 'eingetragener Satz wird', 'eingetragene Sätze werden')} dabei gelöscht.`),
    h('button', { type: 'button', class: 'haupt dunkel', onclick: () => { zu(); weg(); } }, 'Entfernen und löschen'),
    h('button', { type: 'button', class: 'neben', onclick: zu }, 'Behalten'),
  ]);
}

/** Fenster für freiwillige Werte: Wiederholungen, bei Hanteln auch Gewicht. */
function zeigeWerte(app, ziel, u, neuZeichnen) {
  const zeit = u.inputType === 'weight_seconds';
  const mitGewicht = u.inputType !== 'bodyweight_reps';
  const feld = zeit ? 'seconds' : 'reps';
  const inhalt = h('div', { class: 'blatt-felder' });
  let werte = null;
  let gesperrtBis = 0;

  const lade = async () => {
    const trainings = await ladeTrainings(app.db);
    const heute = ziel.finde(trainings);
    const davor = ziel.vergangen ? (heute ?? ziel.neu()).startedAt : Infinity;
    const von = (t) => (t?.sets ?? []).filter((s) => s.exerciseId === u.id && !s.isWarmup).sort((a, b) => a.order - b.order);
    const gemacht = von(heute);
    const letztes = von(trainings.find((t) => t.id !== heute?.id && t.startedAt < davor && von(t).length));
    return { gemacht, letztes };
  };

  const male = ({ gemacht, letztes }) => {
    const nr = gemacht.length;
    // Vorgabe: derselbe Satz vom letzten Mal, sonst der Satz davor
    const vorgabe = letztes[nr] ?? gemacht[nr - 1] ?? letztes[letztes.length - 1];
    werte ??= { weight: mitGewicht ? vorgabe?.weight ?? null : 0, [feld]: vorgabe?.[feld] ?? null };
    const aendere = (teil) => { Object.assign(werte, teil); male({ gemacht, letztes }); };
    const schritt = zeit ? 5 : 1;
    const merke = document.activeElement?.dataset?.key;

    inhalt.replaceChildren(...[
      gemacht.length > 0 && h('div', { class: 'satz-liste' }, gemacht.map((s, i) => h('div', {},
        h('span', { class: 'leise' }, `Satz ${i + 1}`),
        h('span', { class: 'satz-wert' }, mitGewicht ? satzText(u, s) : leistungText(u, s)),
        h('button', { type: 'button', class: 'link', 'aria-label': `Satz ${i + 1} löschen`, onclick: () => loesche(s) }, 'Löschen')))),
      letztes[nr] && h('p', {}, `Letztes Mal Satz ${nr + 1}: ${mitGewicht ? satzText(u, letztes[nr]) : leistungText(u, letztes[nr])}`),
      mitGewicht && zaehler({
        key: 'heim-kg', name: 'Gewicht in kg' + (u.weightPerSide ? ' (pro Seite)' : ''), wert: werte.weight, dezimal: true, einheit: `${zahl(u.step)} kg`,
        weniger: () => aendere({ weight: Math.max(0, Math.round(((werte.weight ?? 0) - u.step) * 100) / 100) }),
        mehr: () => aendere({ weight: Math.min(999, Math.round(((werte.weight ?? 0) + u.step) * 100) / 100) }),
        tippen: (n) => { werte.weight = n === null ? null : Math.max(0, n); },
      }),
      zaehler({
        key: 'heim-wdh', name: zeit ? 'Sekunden' : 'Wiederholungen' + (u.repsPerSide ? ' pro Seite' : ''), wert: werte[feld], einheit: zeit ? '5 Sekunden' : 'Eine Wiederholung',
        weniger: () => aendere({ [feld]: Math.max(1, (werte[feld] ?? u.repMin + schritt) - schritt) }),
        mehr: () => aendere({ [feld]: Math.min(999, werte[feld] === null ? u.repMin : werte[feld] + schritt) }),
        tippen: (n) => { werte[feld] = n === null || n < 1 ? null : Math.round(n); },
      }),
      h('button', { type: 'button', class: 'haupt', 'data-key': 'heim-satz', onclick: () => sichere(gemacht) }, `Satz ${nr + 1} speichern`),
    ].filter(Boolean));
    if (merke) inhalt.querySelector(`[data-key="${CSS.escape(merke)}"]`)?.focus({ preventScroll: true });
  };

  const sichere = (gemacht) => {
    if (Date.now() < gesperrtBis) return;
    if (werte.weight === null) return melde('Trag zuerst das Gewicht ein.');
    if (!werte[feld]) return melde(zeit ? 'Trag zuerst die Sekunden ein.' : 'Trag zuerst die Wiederholungen ein.');
    gesperrtBis = Infinity;
    nacheinander(async () => {
      try {
        await hakeAb(app.db, ziel, u.id, [{
          id: crypto.randomUUID(), order: Math.max(-1, ...gemacht.map((s) => s.order)) + 1, createdAt: ziel.zeit(),
          weight: werte.weight, reps: zeit ? null : werte.reps, seconds: zeit ? werte.seconds : null, rir: null, isWarmup: false,
        }]);
        werte = null;
        male(await lade());
        await neuZeichnen();
      } finally {
        gesperrtBis = Date.now() + 500; // ein Doppeltipp soll nicht gleich den nächsten Satz speichern
      }
    });
  };

  const loesche = (satz) => nacheinander(async () => {
    await loescheSatz(app.db, satz.id); // das Häkchen bleibt
    werte = null;
    male(await lade());
    await neuZeichnen();
  });

  nacheinander(async () => {
    male(await lade());
    blatt(u.name, (zu) => [
      h('div', { class: 'thema-home' }, inhalt),
      h('button', { type: 'button', class: 'neben', onclick: zu }, 'Fertig'),
    ]);
  });
}
