// Einstieg: Datenbank öffnen, offenes Training fortsetzen, sonst Startbildschirm.
import { alle, ladeTrainings, loescheLeeresTraining, oeffneDb, speichere } from './db.js';
import { zeigeEinstellungen } from './einstellungen.js';
import { tagesplan } from './plan.js';
import { zeigePlaene } from './plaene.js';
import { zeigeStart } from './start.js';
import { zeigeTraining } from './training.js';
import { h, melde, navigation, zeige } from './ui.js';

const OFFEN_MAX = 12 * 3600 * 1000; // so lange gilt ein nicht beendetes Training als laufend

const app = {
  db: null,
  ort: 'gym',

  gehe(ziel) {
    window.scrollTo(0, 0);
    if (ziel === 'start') return zeigeStart(app);
    if (ziel === 'plaene') return zeigePlaene(app);
    if (ziel === 'einstellungen') return zeigeEinstellungen(app);
    zeige(h('main', { class: 'seite' },
      h('h1', { class: 'frage' }, 'Fortschritt'),
      h('p', { class: 'leer' }, 'Der Fortschritt kommt in Bauschritt 4.'),
      navigation(ziel, app.gehe)));
  },

  async starte(planId) {
    if (app.startet) return; // doppeltes Tippen soll nicht zwei Trainings anlegen
    app.startet = true;
    try {
      const items = tagesplan(planId, await alle(app.db, 'plans'));
      const session = {
        id: crypto.randomUUID(), planId, startedAt: Date.now(), finishedAt: null, form: null, note: '',
        // Eigene Kopie des Plans: „später“, „überspringen“ und „Nur heute“ tauschen gelten nur für heute.
        // plan merkt sich, welche Übung im Plan an dieser Stelle steht.
        items: items.map(({ exerciseId, sets }) => ({ exerciseId, sets, extra: 0, skipped: false, plan: exerciseId })),
        current: null,
      };
      session.current = session.items[0].exerciseId;
      await speichere(app.db, 'sessions', session);
      await zeigeTraining(app, session);
    } catch (fehler) {
      console.error(fehler);
      melde('Das Training konnte nicht gestartet werden.');
    } finally {
      app.startet = false;
    }
  },
};

/** Findet ein laufendes Training. Vergessene ältere werden beendet, ihre Sätze bleiben erhalten. */
async function offenesTraining() {
  const offen = (await alle(app.db, 'sessions')).filter((s) => !s.finishedAt).sort((a, b) => b.startedAt - a.startedAt);
  if (!offen.length) return null;
  const trainings = await ladeTrainings(app.db);
  let laufend = null;
  for (const session of offen) {
    const saetze = trainings.find((t) => t.id === session.id)?.sets ?? [];
    const zuletzt = Math.max(session.startedAt, ...saetze.map((s) => s.createdAt));
    const frisch = Date.now() - zuletzt < OFFEN_MAX;
    if (session.planId === 'home') {
      // Zuhause bleibt offen, öffnet sich beim Start aber nicht von selbst: Die App beginnt immer mit Gym
      if (!frisch) await speichere(app.db, 'sessions', { ...session, finishedAt: zuletzt });
    } else if (!laufend && frisch) laufend = session;
    else if (saetze.length) await speichere(app.db, 'sessions', { ...session, finishedAt: zuletzt });
    else await loescheLeeresTraining(app.db, session.id);
  }
  return laufend;
}

async function los() {
  try {
    app.db = await oeffneDb();
  } catch (fehler) {
    console.error(fehler);
    zeige(h('main', { class: 'seite' },
      h('h1', { class: 'frage' }, 'Die Daten lassen sich gerade nicht öffnen'),
      h('p', { class: 'leer' }, 'Schließ die App ganz und öffne sie noch einmal. Lösche sie nicht, sonst sind deine Trainings weg.')));
    return;
  }
  // Bittet den Browser, die Daten nicht von selbst aufzuräumen
  navigator.storage?.persist?.().catch(() => {});
  const session = await offenesTraining();
  if (session) await zeigeTraining(app, session);
  else await zeigeStart(app);
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((f) => console.error(f));
los();
