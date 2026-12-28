// Startbildschirm: Training wählen und Wochenübersicht.
import { erinnerung, letztesBackupAm } from './backup.js';
import { alle, ladeTrainings } from './db.js';
import { tagesplan } from './plan.js';
import { gruppe, heuteDran, tageZwischen } from './regeln.js';
import { mehrzahl, zuletztText } from './texte.js';
import { h, navigation, zeige } from './ui.js';
import { zuhauseInhalt } from './zuhause.js';

export async function zeigeStart(app) {
  const [trainings, plaene, letztes] = await Promise.all([ladeTrainings(app.db), alle(app.db, 'plans'), letztesBackupAm(app.db)]);
  const jetzt = Date.now();
  const gym = app.ort === 'gym';
  const zuhause = gym ? null : await zuhauseInhalt(app, () => zeigeStart(app));

  zeige(h('main', { class: 'seite' },
    h('div', { class: 'umschalter', role: 'group', 'aria-label': 'Trainingsort' },
      ortKnopf(app, 'gym', 'Gym'), ortKnopf(app, 'home', 'Zuhause')),
    h('h1', { class: 'frage' }, gym ? 'Was trainierst du heute?' : 'Was hast du gemacht?'),
    safariHinweis(),
    backupHinweis(app, erinnerung(trainings, letztes, jetzt), letztes),
    gym
      ? h('div', { class: 'trainings' },
          block(app, 'push', 'Push', trainings, plaene, jetzt),
          block(app, 'pull', 'Pull', trainings, plaene, jetzt))
      : zuhause,
    gym && woche(trainings, jetzt),
    h('div', { class: 'start-fuss' },
      h('button', { type: 'button', class: 'textknopf link', 'data-key': 'einstellungen', onclick: () => app.gehe('einstellungen') }, 'Einstellungen und Backup')),
    navigation('start', app.gehe)));
}

function backupHinweis(app, tage, letztes) {
  return tage !== null && h('button', { type: 'button', class: 'hinweis zeile', 'data-key': 'erinnerung', onclick: () => app.gehe('einstellungen') },
    h('span', {}, letztes ? `Letztes Backup vor ${tage} Tagen` : 'Du hast noch kein Backup'),
    h('span', { class: 'link' }, 'Sichern'));
}

/** Safari und die App am Home-Bildschirm speichern getrennt. navigator.standalone gibt es nur auf iPhone und iPad. */
function safariHinweis() {
  return navigator.standalone === false && h('p', { class: 'hinweis' },
    'Trag hier noch nichts ein: Tipp zuerst auf Teilen, dann auf „Zum Home-Bildschirm“, und öffne die App dort. Safari speichert getrennt.');
}

function ortKnopf(app, ort, name) {
  return h('button', {
    type: 'button', 'data-key': 'ort-' + ort, 'aria-pressed': String(app.ort === ort),
    onclick: () => { app.ort = ort; zeigeStart(app); },
  }, name);
}

function block(app, id, name, trainings, plaene, jetzt) {
  const anzahl = (planId) => tagesplan(planId, plaene).length;
  const zuletzt = trainings.find((t) => gruppe(t.planId) === id);
  const beine = anzahl(id + '_full') - anzahl(id);
  return h('div', { class: `block thema-${id}` },
    h('button', { type: 'button', class: 'block-haupt', 'data-key': id, onclick: () => app.starte(id) },
      h('span', { class: 'block-kopf' },
        h('span', { class: 'block-name' }, name),
        heuteDran(trainings) === id && h('span', { class: 'marke' }, 'Heute dran')),
      h('span', { class: 'block-info' }, `${mehrzahl(anzahl(id), 'Übung', 'Übungen')}, ${zuletztText(zuletzt?.startedAt, jetzt)}`)),
    h('button', { type: 'button', class: 'block-voll', 'data-key': id + '_full', onclick: () => app.starte(id + '_full') },
      h('span', { class: 'block-voll-name' }, name + ' Fullbody'),
      beine > 0 && h('span', {}, `plus ${mehrzahl(beine, 'Beinübung', 'Beinübungen')}`)));
}

function woche(trainings, jetzt) {
  const heute = (new Date(jetzt).getDay() + 6) % 7; // Montag = 0
  const tage = Array.from({ length: 7 }, () => []);
  for (const t of trainings) {
    const tag = heute - tageZwischen(t.startedAt, jetzt);
    if (tag >= 0 && tag < 7) tage[tag].unshift(t);
  }
  const NAMEN = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  const ART = { push: 'Push', pull: 'Pull', home: 'Zuhause' };
  return h('section', { class: 'woche' },
    h('div', { class: 'woche-kopf' },
      h('h2', {}, 'Diese Woche'),
      h('span', {}, mehrzahl(tage.flat().length, 'Training', 'Trainings'))),
    h('div', { class: 'woche-tage' }, tage.map((liste, i) =>
      h('div', { class: 'tag' },
        h('div', {
          class: 'tag-feld' + (i === heute ? ' heute' : ''), role: 'img',
          'aria-label': `${NAMEN[i]}: ${liste.map((t) => ART[gruppe(t.planId)]).join(', ') || 'kein Training'}`,
        }, liste.map((t) => h('span', { class: `thema-${gruppe(t.planId)}` }))),
        h('span', { 'aria-hidden': 'true' }, NAMEN[i])))));
}
