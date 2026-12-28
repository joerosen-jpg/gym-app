// Bildschirm „Fortschritt“ mit den Reitern Übung, Tagesform und Verlauf.
import { alle, ladeTrainings, speichere } from './db.js';
import { leistungGraph, verlaufGraph } from './graph.js';
import { tagesplan } from './plan.js';
import { arbeitssaetze, gruppe, SAETZE_ZIEL, vorschlag } from './regeln.js';
import { formVergleich, fortschritt, imZeitraum, runde1, tagesleistungen, wochenSaetze, ZEITRAEUME } from './statistik.js';
import { datumKurz, mehrzahl, mitVorzeichen, satzText, zahl, zuletztText } from './texte.js';
import { blatt, h, melde, navigation, zeige } from './ui.js';
import { verlaufInhalt } from './verlauf.js';

const REITER = [['uebung', 'Übung'], ['tagesform', 'Tagesform'], ['verlauf', 'Verlauf']];
const MAX_BALKEN = 12; // so viele Trainings passen lesbar nebeneinander
const auswahl = { reiter: 'uebung', uebung: null, zeitraum: 1 };

export async function zeigeFortschritt(app) {
  const [trainings, exercises, koerper, plaene, ziele] = await Promise.all([
    ladeTrainings(app.db), alle(app.db, 'exercises'), alle(app.db, 'bodyweight'), alle(app.db, 'plans'), alle(app.db, 'goals'),
  ]);
  const d = {
    app, trainings, koerper, plaene,
    uebungen: new Map(exercises.map((u) => [u.id, u])),
    ziele: new Map(ziele.map((z) => [z.muscle, z.sets])),
  };
  const inhalt = { uebung: uebungInhalt, tagesform: tagesformInhalt, verlauf: verlaufInhalt }[auswahl.reiter](d);

  zeige(h('main', { class: 'seite' },
    h('div', { class: 'umschalter drei', role: 'group', 'aria-label': 'Fortschritt' }, REITER.map(([id, name]) =>
      h('button', {
        type: 'button', 'data-key': 'reiter-' + id, 'aria-pressed': String(auswahl.reiter === id),
        onclick: () => { auswahl.reiter = id; window.scrollTo(0, 0); zeigeFortschritt(app); },
      }, name))),
    inhalt,
    navigation('fortschritt', app.gehe)));
}

const leer = (titel, text) => [h('h1', { class: 'frage' }, titel), h('p', { class: 'leer' }, text)];
const kachel = (name, wert, mehr, klasse = '') =>
  h('div', { class: 'kachel ' + klasse }, h('span', {}, name), h('span', { class: 'kachel-wert' }, wert), mehr && h('span', {}, mehr));

// ---------- Reiter Übung ----------

function uebungInhalt(d) {
  // Übungen mit Arbeitssätzen, zuletzt gemachte zuerst
  const gemacht = [...new Set(d.trainings.flatMap((t) =>
    arbeitssaetze(t.sets).sort((a, b) => a.order - b.order).map((s) => s.exerciseId)))].filter((id) => d.uebungen.has(id));
  if (!gemacht.length) return leer('Noch kein Fortschritt', 'Sobald du ein Training eingetragen hast, siehst du hier deine Kurve.');
  if (!gemacht.includes(auswahl.uebung)) auswahl.uebung = gemacht[0];

  const u = d.uebungen.get(auswahl.uebung);
  const { art, punkte } = fortschritt(u, d.trainings, d.koerper);
  const sichtbar = imZeitraum(punkte, ZEITRAEUME[auswahl.zeitraum][1]);
  const haupt = h('span', { class: 'wahl-haupt' });
  const neben = h('span', { class: 'wahl-neben' });
  const zeige1 = (p) => `${datumKurz(p.zeit)} ${satzText(u, p.satz)}`;
  const maxText = (p) => (art === 'max' ? `Maximum ${zahl(runde1(p.wert))} kg` : p.satz.rir ? `Möglich wären ${p.wert}` : '');

  return [
    h('div', { class: 'uebung-wahl' },
      h('button', { type: 'button', class: 'auswahlknopf', 'data-key': 'uebung-wahl', onclick: () => waehleUebung(d, gemacht) },
        h('span', {}, u.name), h('span', { class: 'pfeil-unten', 'aria-hidden': 'true' }))),
    h('div', { class: 'fortschritt-kopf' },
      h('h1', {}, ueberschrift(u, art, sichtbar)),
      h('p', { class: 'leise' }, unterzeile(u, art))),
    h('section', { class: 'karte graph-karte', 'aria-label': 'Verlauf der Übung' },
      h('div', { class: 'zeitraum', role: 'group', 'aria-label': 'Zeitraum' }, ZEITRAEUME.map(([name], i) =>
        h('button', {
          type: 'button', 'data-key': 'zeitraum-' + i, 'aria-pressed': String(auswahl.zeitraum === i),
          onclick: () => { auswahl.zeitraum = i; zeigeFortschritt(d.app); },
        }, name))),
      h('div', { class: 'wahl-zeile', 'aria-live': 'polite' }, haupt, neben),
      verlaufGraph({
        name: `Verlauf ${u.name}`, tage: sichtbar,
        felder: art === 'sek'
          ? [{ name: 'Gewicht in kg', werte: sichtbar.map((p) => p.satz.weight), kleinster: 1 }, { name: 'Sekunden', werte: sichtbar.map((p) => p.wert), kleinster: 1 }]
          : [{ werte: sichtbar.map((p) => p.wert), kleinster: art === 'wdh' ? 1 : 0.5 }],
        ansage: (i) => [zeige1(sichtbar[i]), maxText(sichtbar[i]), sichtbar[i].form !== null && `Tagesform ${sichtbar[i].form}`].filter(Boolean).join(', '),
        beiWahl: (i) => { haupt.textContent = zeige1(sichtbar[i]); neben.textContent = maxText(sichtbar[i]); },
      })),
    h('div', { class: 'kacheln' }, naechstesMal(d, u), muskelKachel(d, u)),
  ];
}

function ueberschrift(u, art, punkte) {
  const erster = punkte[0];
  const letzter = punkte[punkte.length - 1];
  const mitJahr = new Date(erster.zeit).getFullYear() !== new Date(letzter.zeit).getFullYear();
  const seit = 'seit ' + datumKurz(erster.zeit, mitJahr);
  if (punkte.length === 1) return `Stand vom ${datumKurz(erster.zeit)}`;
  const gewicht = runde1(letzter.satz.weight - erster.satz.weight);
  const wert = runde1(letzter.wert - erster.wert);
  // Beim Halten fallen die Sekunden, sobald das Gewicht steigt: Dann zählt das Gewicht
  if (art === 'max' || (art === 'sek' && gewicht)) {
    const kg = art === 'max' ? wert : gewicht;
    return kg ? `${mitVorzeichen(kg)} kg ${seit}` : `Gleich stark ${seit}`;
  }
  if (!wert) return `Gleich viel ${seit}`;
  return `${mitVorzeichen(wert)} ${art === 'sek' ? (Math.abs(wert) === 1 ? 'Sekunde' : 'Sekunden') : 'Wdh.'} ${seit}`;
}

function unterzeile(u, art) {
  if (art === 'sek') return 'Bester Satz pro Training';
  if (art === 'wdh') return 'Wiederholungen im besten Satz' + (u.repsPerSide ? ' (pro Bein)' : '');
  if (u.inputType === 'bodyweight_reps') return 'Geschätztes Maximum in kg (mit Körpergewicht)';
  return 'Geschätztes Maximum in kg' + (u.weightPerSide ? ' (pro Seite)' : '');
}

function waehleUebung(d, ids) {
  const zuletzt = (id) => d.trainings.find((t) => arbeitssaetze(t.sets).some((s) => s.exerciseId === id)).startedAt;
  blatt('Übung wählen', (zu) => h('div', { class: 'uebungsliste' }, ids.map((id) =>
    h('button', {
      type: 'button', 'aria-current': id === auswahl.uebung && 'true',
      onclick: () => { auswahl.uebung = id; zu(); zeigeFortschritt(d.app); },
    }, h('span', {}, d.uebungen.get(id).name), h('span', { class: 'leise' }, zuletztText(zuletzt(id), Date.now()))))));
}

/** Derselbe Vorschlag, der beim nächsten Training im Gym erscheint. */
function naechstesMal(d, u) {
  const verlauf = d.trainings
    .map((t) => ({ startedAt: t.startedAt, form: t.form, sets: t.sets.filter((s) => s.exerciseId === u.id).sort((a, b) => a.order - b.order) }))
    .filter((t) => t.sets.length);
  const imPlan = ['push_full', 'pull_full'].flatMap((id) => tagesplan(id, d.plaene)).find((i) => i.exerciseId === u.id);
  const v = vorschlag({
    uebung: u, verlauf, jetzt: Date.now(), koerpergewicht: d.koerper,
    anzahl: imPlan?.sets || arbeitssaetze(verlauf.find((t) => arbeitssaetze(t.sets).length).sets).length,
    trainings: d.trainings.filter((t) => gruppe(t.planId) !== 'home').map((t) => t.startedAt),
  });
  const art = imPlan ? (tagesplan('push_full', d.plaene).includes(imPlan) ? 'push' : 'pull') : gruppe(d.trainings.find((t) => t.sets.some((s) => s.exerciseId === u.id)).planId);
  return kachel('Nächstes Mal', satzText(u, v.saetze[0]), v.saetze.length > 1 ? 'im ersten Satz' : null, `farbig thema-${art}`);
}

// ---------- Sätze pro Muskel ----------

function muskelKachel(d, u) {
  const muskel = u.muscles[0];
  if (!muskel) return null;
  const zahlen = wochenSaetze(d.trainings, d.uebungen, Date.now());
  return h('button', { type: 'button', class: 'kachel', 'data-key': 'muskeln', onclick: () => zeigeMuskeln(d, zahlen) },
    h('span', {}, `${muskel}-Sätze/Woche`),
    h('span', { class: 'kachel-wert' }, `${zahl(zahlen.get(muskel) ?? 0)} von ${d.ziele.get(muskel) ?? SAETZE_ZIEL}`),
    h('span', { class: 'link' }, 'Alle Muskeln'));
}

function zeigeMuskeln(d, zahlen) {
  // Alle Muskeln aus den Plänen und alle, die zuletzt trainiert wurden
  const imPlan = ['push_full', 'pull_full'].flatMap((id) => tagesplan(id, d.plaene)).map((i) => d.uebungen.get(i.exerciseId).muscles[0]);
  const muskeln = [...new Set([...imPlan, ...zahlen.keys()])].filter(Boolean).sort((a, b) => a.localeCompare(b, 'de'));
  const liste = h('div', { class: 'muskel-liste' });
  const setze = async (muskel, sets) => {
    if (sets < 1 || sets > 40) return;
    try {
      await speichere(d.app.db, 'goals', { muscle: muskel, sets });
    } catch (fehler) {
      console.error(fehler);
      return melde('Das Ziel konnte nicht gespeichert werden.');
    }
    d.ziele.set(muskel, sets);
    male();
  };
  const male = () => {
    const merke = document.activeElement?.dataset?.key;
    liste.replaceChildren(...muskeln.map((m) => {
      const ist = zahlen.get(m) ?? 0;
      const ziel = d.ziele.get(m) ?? SAETZE_ZIEL;
      return h('div', { class: 'muskel' },
        h('div', { class: 'muskel-text' },
          h('span', { class: 'auswahl-name' }, m),
          h('span', { class: 'leise' }, `${zahl(ist)} von ${mehrzahl(ziel, 'Satz', 'Sätzen')}`),
          h('span', { class: 'muskel-balken', 'aria-hidden': 'true' }, h('span', { style: `width: ${Math.min(100, (ist / ziel) * 100)}%` }))),
        h('button', { type: 'button', class: 'pfeil', 'data-key': 'ziel-weniger-' + m, 'aria-label': `Ziel ${m} weniger`, onclick: () => setze(m, ziel - 1) }, '−'),
        h('button', { type: 'button', class: 'pfeil', 'data-key': 'ziel-mehr-' + m, 'aria-label': `Ziel ${m} mehr`, onclick: () => setze(m, ziel + 1) }, '+'));
    }));
    if (merke) liste.querySelector(`[data-key="${CSS.escape(merke)}"]`)?.focus({ preventScroll: true });
  };
  male();
  const dialog = blatt('Sätze pro Muskel und Woche', (zu) => [
    h('p', {}, 'Schnitt der letzten 14 Tage. Es zählt der Hauptmuskel jeder Übung. Mit − und + änderst du dein Ziel.'),
    liste,
    h('button', { type: 'button', class: 'neben', onclick: zu }, 'Fertig'),
  ]);
  dialog.addEventListener('close', () => zeigeFortschritt(d.app));
}

// ---------- Reiter Tagesform ----------

const prozent = (n) => mitVorzeichen(runde1(n)) + ' %';
const ART = { push: 'Push', pull: 'Pull' };

function tagesformInhalt(d) {
  const alleTage = tagesleistungen(d.trainings, d.uebungen, d.koerper);
  if (!alleTage.length) {
    return leer('Noch kein Vergleich', 'Deine Tagesleistung erscheint, sobald du eine Übung zum dritten Mal gemacht hast. Trag am besten vor jedem Training deine Tagesform ein.');
  }
  const v = formVergleich(alleTage);
  const tage = alleTage.slice(-MAX_BALKEN).map((t) => ({ ...t, art: gruppe(t.planId) }));
  const haupt = h('span', { class: 'wahl-haupt' });
  const neben = h('span', { class: 'wahl-neben' });
  const formText = (t) => (t.form === null ? 'Ohne Form' : 'Form ' + t.form);
  const tagText = (t) => `${datumKurz(t.zeit)} ${ART[t.art]}: ${prozent(t.leistung)}`;

  return [
    h('div', { class: 'fortschritt-kopf weit' },
      h('h1', {}, vergleichText(v)),
      h('p', { class: 'leise' }, 'Jede Übung verglichen mit ihren letzten vier Malen, davon der Schnitt')),
    h('section', { class: 'karte graph-karte', 'aria-label': 'Tagesleistung und Tagesform' },
      h('div', { class: 'wahl-zeile', 'aria-live': 'polite' }, haupt, neben),
      leistungGraph({
        name: 'Tagesleistung', tage,
        ansage: (i) => `${tagText(tage[i])}, ${formText(tage[i])}`,
        beiWahl: (i) => { haupt.textContent = tagText(tage[i]); neben.textContent = formText(tage[i]); },
      }),
      h('div', { class: 'legende' }, Object.entries(ART).map(([art, name]) =>
        h('span', {}, h('span', { class: `farbfeld thema-${art}`, 'aria-hidden': 'true' }), name)))),
    h('div', { class: 'kacheln' },
      kachel('Form 7 bis 10', v.genug ? prozent(v.gut) : mehrzahl(v.anzahlGut, 'Training', 'Trainings')),
      kachel('Form 1 bis 6', v.genug ? prozent(v.niedrig) : mehrzahl(v.anzahlNiedrig, 'Training', 'Trainings'))),
  ];
}

function vergleichText(v) {
  if (v.genug) {
    if (!v.unterschied) return 'Bei guter Form gleich stark';
    const n = Math.abs(v.unterschied);
    return `Bei guter Form ${zahl(n)} ${n === 1 ? 'Prozentpunkt' : 'Prozentpunkte'} ${v.unterschied > 0 ? 'stärker' : 'schwächer'}`;
  }
  const fehlt = [
    v.fehlenGut && `${v.fehlenGut} mit Form 7 bis 10`,
    v.fehlenNiedrig && `${v.fehlenNiedrig} mit Form 1 bis 6`,
  ].filter(Boolean).join(' und ');
  return `Für den Vergleich fehlen noch: ${fehlt}`;
}
