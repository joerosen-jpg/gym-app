// Bildschirm „Satz eintragen“.
import { zeigeAuswahl } from './auswahl.js';
import { alle, ladeTrainings, loescheLeeresTraining, loescheSatz, speichere, speichereAlles } from './db.js';
import { PLAN_NAMEN } from './daten.js';
import { fragtKoerpergewicht } from './koerper.js';
import { belegt, ersetze, planMit, tauscheHeute } from './plan.js';
import {
  arbeitssaetze, gruppe, HALTEN, koerpergewichtAm, saetzeProWoche, stillstand, vorschlag,
} from './regeln.js';
import {
  kgText, leseZahl, mehrzahl, satzText, stillstandText, uhr, warumText, zahl, zeilenText,
} from './texte.js';
import { blatt, h, melde, zaehler, zeige } from './ui.js';

const PAUSE_SEKUNDEN = 120;
const SPERRE_MS = 500; // ein Doppeltipp auf „Speichern“ soll nicht gleich den nächsten Satz speichern

const RIR_TEXTE = ['Bis zum Muskelversagen', '1 Wiederholung wäre noch gegangen', '2 Wiederholungen wären noch gegangen'];

let t = null; // Zustand des laufenden Trainings
let app = null;
let uhrTakt = null;

export async function zeigeTraining(dieApp, session) {
  app = dieApp;
  const [uebungen, trainings, koerpergewicht] = await Promise.all([
    alle(app.db, 'exercises'), ladeTrainings(app.db), alle(app.db, 'bodyweight'),
  ]);
  t = {
    session,
    uebungen: new Map(uebungen.map((u) => [u.id, u])),
    heute: trainings.find((x) => x.id === session.id)?.sets ?? [],
    frueher: trainings.filter((x) => x.id !== session.id),
    koerpergewicht,
    entwuerfe: {}, // geänderte, noch nicht gespeicherte Werte
    aktiv: null, //   vom Nutzer angetippter Satz
    gesperrtBis: 0,
  };
  clearInterval(uhrTakt);
  uhrTakt = setInterval(zeigePause, 500);
  displayAnlassen();
  zeichne();
  window.scrollTo(0, 0);
}

// ---------- Display im Training anlassen ----------

let sperre = null;
async function displayAnlassen() {
  try {
    if (t && document.visibilityState === 'visible' && (!sperre || sperre.released)) {
      sperre = await navigator.wakeLock?.request('screen');
    }
  } catch { /* z. B. im Stromsparmodus nicht erlaubt: Die App funktioniert trotzdem */ }
}
document.addEventListener('visibilitychange', displayAnlassen);

function verlassen() {
  clearInterval(uhrTakt);
  sperre?.release?.().catch(() => {});
  sperre = null;
  t = null;
  app.gehe('start');
  window.scrollTo(0, 0);
}

// ---------- Ableitungen aus dem Zustand ----------

const item = (id = t.session.current) => t.session.items.find((i) => i.exerciseId === id);
const uebung = (id = t.session.current) => t.uebungen.get(id);
const saetzeVon = (id) => t.heute.filter((s) => s.exerciseId === id).sort((a, b) => a.order - b.order);
// extra: heute zusätzlich gemachte Sätze. Sie ändern den Vorschlag nicht.
const geplant = (i) => i.sets + (i.extra ?? 0);
const istFertig = (i) => arbeitssaetze(saetzeVon(i.exerciseId)).length >= geplant(i);
const istOffen = (i) => !i.skipped && !istFertig(i);

function naechste() {
  const { items, current } = t.session;
  const stelle = items.findIndex((i) => i.exerciseId === current);
  return [...items.slice(stelle + 1), ...items.slice(0, stelle)].find(istOffen) ?? null;
}

function verlaufVon(id) {
  return t.frueher
    .map((x) => ({ startedAt: x.startedAt, form: x.form, sets: x.sets.filter((s) => s.exerciseId === id).sort((a, b) => a.order - b.order) }))
    .filter((x) => x.sets.length);
}

function berechneVorschlag(u, anzahl) {
  return vorschlag({
    uebung: u, anzahl, verlauf: verlaufVon(u.id), form: t.session.form, jetzt: t.session.startedAt,
    trainings: t.frueher.filter((x) => gruppe(x.planId) !== 'home').map((x) => x.startedAt),
    koerpergewicht: t.koerpergewicht,
  });
}

/** Alle Zeilen einer Übung: gespeicherte Aufwärmsätze, dann Arbeitssätze (gespeichert oder offen). */
function plaetze() {
  const eigene = saetzeVon(t.session.current);
  const arbeit = arbeitssaetze(eigene);
  const anzahl = Math.max(geplant(item()), arbeit.length);
  return [
    ...eigene.filter((s) => s.isWarmup).map((satz) => ({ key: satz.id, name: 'Aufwärmen', satz })),
    ...Array.from({ length: anzahl }, (_, nr) => {
      const satz = arbeit[nr] ?? null;
      return { key: satz ? satz.id : 'offen-' + nr, name: 'Satz ' + (nr + 1), nr, satz };
    }),
  ];
}

const entwurfKey = (platz) => t.session.current + '|' + platz.key;

/** Werte, die in der Eingabe stehen: eigene Änderung, gespeicherter Satz oder Vorschlag. */
function werteFuer(platz, v) {
  const entwurf = t.entwuerfe[entwurfKey(platz)];
  if (entwurf) return entwurf;
  if (platz.satz) return { ...platz.satz };
  const u = uebung();
  const leer = { weight: u.inputType === 'bodyweight_reps' ? 0 : null, reps: null, seconds: null, rir: null, isWarmup: false };
  const vorher = arbeitssaetze(saetzeVon(u.id))[platz.nr - 1];
  if (!v) return vorher ? { ...leer, weight: vorher.weight, reps: vorher.reps, seconds: vorher.seconds } : leer;
  const werte = { ...leer, ...v.saetze[Math.min(platz.nr, v.saetze.length - 1)] };
  // Wurde im Satz davor ein anderes Gewicht genommen als vorgeschlagen, bleibt es dabei
  if (vorher && vorher.weight !== v.saetze[platz.nr - 1]?.weight) werte.weight = vorher.weight;
  return werte;
}

// ---------- Aktionen ----------

/** Speichert Änderungen am Ablauf (Reihenfolge, Form, aktuelle Übung). */
async function speichereAblauf(aenderung) {
  const neu = { ...t.session, ...aenderung };
  try {
    await speichere(app.db, 'sessions', neu);
    t.session = neu;
    return true;
  } catch (fehler) {
    console.error(fehler);
    melde('Das konnte nicht gespeichert werden. Versuch es noch einmal.');
    return false;
  }
}

async function wechsleZu(id) {
  const items = t.session.items.map((i) => (i.exerciseId === id ? { ...i, skipped: false } : i));
  if (!(await speichereAblauf({ items, current: id }))) return;
  t.aktiv = null;
  zeichne();
  window.scrollTo(0, 0);
}

async function aufSpaeter() {
  const { items, current } = t.session;
  const danach = naechste();
  if (!danach) return;
  const neu = [...items.filter((i) => i.exerciseId !== current), item()];
  if (await speichereAblauf({ items: neu })) await wechsleZu(danach.exerciseId);
}

async function ueberspringen() {
  const { items, current } = t.session;
  const danach = naechste();
  const neu = items.map((i) => (i.exerciseId === current ? { ...i, skipped: true } : i));
  if (!(await speichereAblauf({ items: neu }))) return;
  if (danach) await wechsleZu(danach.exerciseId);
  else { zeichne(); fragtBeenden(); }
}

async function tauschen() {
  const alt = item();
  const u = uebung();
  const { planId, items } = t.session;
  const plaene = await alle(app.db, 'plans');
  const planUebung = alt.plan ?? alt.exerciseId; // steht im Plan an dieser Stelle
  const plan = planMit(planId, plaene, planUebung);
  const heute = items.map((i) => i.exerciseId);
  const imPlan = [...belegt(planId, plaene)].filter((id) => id !== planUebung);
  const planName = PLAN_NAMEN[plan?.id ?? planId];

  zeigeAuswahl(app, {
    art: gruppe(planId), kopf: PLAN_NAMEN[planId], titel: `${u.name} tauschen`,
    uebungen: t.uebungen, trainings: t.frueher, fuer: u, umfang: !!plan,
    gesperrt: (dauerhaft) => new Set(dauerhaft ? [...heute, ...imPlan] : heute),
    hinweis: (dauerhaft) => (dauerhaft
      ? `Ersetzt ${uebung(planUebung).name} ab jetzt im ${planName}-Plan. Der alte Verlauf bleibt gespeichert.`
      : `Dein ${planName}-Plan bleibt, wie er ist.`),
    uebernehmen: async (neu, dauerhaft) => {
      const saetze = saetzeVon(alt.exerciseId);
      const neueItems = tauscheHeute(items, alt.exerciseId, neu.id, arbeitssaetze(saetze).length, saetze.length > 0)
        .map((i) => (dauerhaft && i.exerciseId === neu.id ? { ...i, plan: neu.id } : i));
      const session = { ...t.session, items: neueItems, current: neu.id };
      await speichereAlles(app.db, [
        ['sessions', session],
        ...(dauerhaft && plan ? [['plans', ersetze(plan, planUebung, neu.id)]] : []),
      ]);
      t.session = session;
      t.aktiv = null;
      zeichne();
      window.scrollTo(0, 0);
    },
    abbrechen: () => { zeichne(); window.scrollTo(0, 0); },
  });
}

async function nochEinSatz() {
  const items = t.session.items.map((i) => (i.exerciseId === t.session.current ? { ...i, extra: (i.extra ?? 0) + 1 } : i));
  if (await speichereAblauf({ items })) zeichne();
}

async function satzSpeichern(platz, werte) {
  if (Date.now() < t.gesperrtBis) return;
  const u = uebung();
  const zeit = u.inputType === 'weight_seconds';
  if (werte.weight === null) return melde('Trag zuerst das Gewicht ein.');
  if (!(zeit ? werte.seconds : werte.reps)) return melde(zeit ? 'Trag zuerst die Sekunden ein.' : 'Trag zuerst die Wiederholungen ein.');
  t.gesperrtBis = Infinity;
  const eintrag = {
    ...(platz.satz ?? {
      id: crypto.randomUUID(), sessionId: t.session.id, exerciseId: u.id,
      order: Math.max(-1, ...t.heute.map((s) => s.order)) + 1, createdAt: Date.now(),
    }),
    weight: werte.weight,
    reps: zeit ? null : werte.reps,
    seconds: zeit ? werte.seconds : null,
    rir: zeit || werte.isWarmup ? null : werte.rir,
    isWarmup: werte.isWarmup,
  };
  try {
    await speichere(app.db, 'sets', eintrag);
  } catch (fehler) {
    console.error(fehler);
    t.gesperrtBis = 0;
    return melde('Der Satz konnte nicht gespeichert werden. Versuch es noch einmal.');
  }
  t.gesperrtBis = Date.now() + SPERRE_MS;
  t.heute = [...t.heute.filter((s) => s.id !== eintrag.id), eintrag];
  delete t.entwuerfe[entwurfKey(platz)];
  t.aktiv = null;
  zeichne();
}

function fragtLoeschen(platz) {
  blatt('Satz löschen?', (zu) => [
    h('p', {}, `${platz.name}: ${satzText(uebung(), platz.satz)}. Das lässt sich nicht rückgängig machen.`),
    h('button', {
      type: 'button', class: 'haupt dunkel',
      onclick: async () => {
        try {
          await loescheSatz(app.db, platz.satz.id);
        } catch (fehler) {
          console.error(fehler);
          return melde('Der Satz konnte nicht gelöscht werden.');
        }
        t.heute = t.heute.filter((s) => s.id !== platz.satz.id);
        delete t.entwuerfe[entwurfKey(platz)];
        t.aktiv = null;
        zu();
        zeichne();
      },
    }, 'Satz löschen'),
    h('button', { type: 'button', class: 'neben', onclick: zu }, 'Behalten'),
  ]);
}

async function fragtBeenden() {
  if (!t.heute.length) {
    // Nichts eingetragen, nur versehentlich geöffnet
    await loescheLeeresTraining(app.db, t.session.id).catch((f) => console.error(f));
    return verlassen();
  }
  const fehlen = t.session.items.filter(istOffen).length;
  blatt('Training beenden?', (zu) => [
    h('p', {}, `${mehrzahl(t.heute.length, 'Satz ist', 'Sätze sind')} gespeichert.` +
      (fehlen ? ` ${mehrzahl(fehlen, 'Übung ist', 'Übungen sind')} noch offen.` : '')),
    h('button', {
      type: 'button', class: 'haupt dunkel', 'data-key': 'beenden-ja',
      onclick: async () => {
        if (!(await speichereAblauf({ finishedAt: Date.now() }))) return;
        zu();
        verlassen();
      },
    }, 'Training beenden'),
    h('button', { type: 'button', class: 'neben', onclick: zu }, 'Weiter trainieren'),
  ]);
}

function zeigeForm() {
  blatt('Wie fühlst du dich heute?', (zu) => [
    h('div', { class: `form-wahl thema-${gruppe(t.session.planId)}` }, Array.from({ length: 10 }, (_, i) => i + 1).map((n) =>
      h('button', {
        type: 'button', 'aria-pressed': String(t.session.form === n),
        onclick: async () => {
          // Noch einmal auf denselben Wert tippen nimmt ihn zurück
          if (await speichereAblauf({ form: t.session.form === n ? null : n })) { zu(); zeichne(); }
        },
      }, String(n)))),
    h('div', { class: 'form-skala' }, h('span', {}, '1 = völlig platt'), h('span', {}, '10 = topfit')),
  ]);
}

function zeigeUebungen() {
  blatt('Übungen heute', (zu) => {
    const mehrere = !!naechste();
    const status = (i) => {
      if (i.skipped) return 'übersprungen';
      const n = arbeitssaetze(saetzeVon(i.exerciseId)).length;
      return istFertig(i) ? 'erledigt' : `${n} von ${geplant(i)} Sätzen`;
    };
    return [
      h('div', { class: 'uebungsliste' }, t.session.items.map((i) =>
        h('button', {
          type: 'button', 'aria-current': i.exerciseId === t.session.current && 'true',
          onclick: () => { zu(); wechsleZu(i.exerciseId); },
        }, h('span', {}, uebung(i.exerciseId).name), h('span', { class: 'leise' }, status(i))))),
      istOffen(item()) && h('div', { class: 'blatt-knoepfe' },
        mehrere && h('button', { type: 'button', class: 'neben', onclick: () => { zu(); aufSpaeter(); } }, 'Aktuelle auf später'),
        h('button', { type: 'button', class: 'neben', onclick: () => { zu(); ueberspringen(); } }, 'Aktuelle überspringen')),
    ];
  });
}

function zeigeKoerpergewicht() {
  fragtKoerpergewicht(app, t.koerpergewicht, (neu) => { t.koerpergewicht = neu; zeichne(); });
}

const SCHRITTE = [1, 2, 2.5, 5];

function zeigeSchritt() {
  const u = uebung();
  blatt('Gewichtsschritt', (zu) => {
    const setze = async (step) => {
      if (step === null || step < 0.25 || step > 50) return melde('Gib einen Schritt zwischen 0,25 und 50 kg ein.');
      const neu = { ...u, step };
      try {
        await speichere(app.db, 'exercises', neu);
      } catch (fehler) {
        console.error(fehler);
        return melde('Der Schritt konnte nicht gespeichert werden.');
      }
      t.uebungen.set(neu.id, neu);
      zu();
      zeichne();
    };
    const feld = h('input', {
      id: 'schritt', class: 'feld', inputmode: 'decimal', autocomplete: 'off', placeholder: 'z. B. 1,25',
      value: SCHRITTE.includes(u.step) ? '' : zahl(u.step),
    });
    return [
      h('p', {}, `Gilt ab jetzt immer für ${u.name}${u.weightPerSide ? ', pro Seite' : ''}.`),
      h('div', { class: `schritt-wahl thema-${gruppe(t.session.planId)}` }, SCHRITTE.map((s) =>
        h('button', { type: 'button', 'aria-pressed': String(u.step === s), onclick: () => setze(s) }, `${zahl(s)} kg`))),
      h('form', { novalidate: true, onsubmit: (e) => { e.preventDefault(); setze(leseZahl(feld.value)); } },
        h('label', { for: 'schritt' }, 'Eigener Schritt in kg'), feld,
        h('button', { type: 'submit', class: 'neben' }, 'Eigenen Schritt speichern')),
    ];
  });
}

// ---------- Zeichnen ----------

function zeichne() {
  if (!t) return;
  const u = uebung();
  const liste = plaetze();
  const anzahl = item().sets;
  const v = berechneVorschlag(u, anzahl);
  const platz = liste.find((p) => p.key === t.aktiv) ?? liste.find((p) => !p.satz) ?? null;

  zeige(h('main', { class: `training thema-${gruppe(t.session.planId)}` },
    kopf(u),
    h('section', { class: 'karte', 'aria-label': 'Sätze' },
      tabelle(u, liste, platz, v),
      hinweise(u, v),
      platz ? eingabe(u, liste, platz, v) : allesErledigt()),
    fuss()));
  passeTitelAn();
  zeigePause();
}

/** Lange Wörter wie „Schrägbankdrücken“: Schrift verkleinern, bis sie neben „Tauschen“ passen. */
function passeTitelAn() {
  const el = document.querySelector('.titel-zeile h1');
  if (!el) return;
  el.classList.remove('umbruch');
  let groesse = 31;
  el.style.fontSize = '';
  while (el.scrollWidth > el.clientWidth && groesse > 20) el.style.fontSize = --groesse + 'px';
  el.classList.toggle('umbruch', el.scrollWidth > el.clientWidth);
}
document.fonts?.ready.then(passeTitelAn);

function kopf(u) {
  const { items, planId, current, form } = t.session;
  const nr = items.findIndex((i) => i.exerciseId === current) + 1;
  return h('header', { class: 'training-kopf' },
    h('div', { class: 'kopf-zeile' },
      h('span', { class: 'plan-name' }, PLAN_NAMEN[planId]),
      h('div', { class: 'kopf-knoepfe' },
        h('button', { type: 'button', class: 'form-knopf', 'data-key': 'form', onclick: zeigeForm }, form === null ? 'Tagesform' : 'Form ' + form),
        h('button', { type: 'button', class: 'beenden', 'data-key': 'beenden', onclick: fragtBeenden }, 'Beenden'))),
    h('div', { class: 'balken', role: 'img', 'aria-label': `Übung ${nr} von ${items.length}` },
      items.map((i) => h('div', { class: i.exerciseId === current ? 'jetzt' : istFertig(i) ? 'fertig' : '' }))),
    h('div', { class: 'titel-zeile' },
      h('h1', { lang: 'de' }, u.name),
      h('button', { type: 'button', class: 'tauschen', 'data-key': 'tauschen', onclick: tauschen }, 'Tauschen')));
}

/** Letztes Mal und heute nebeneinander: Gewicht einmal groß, darunter eine Zeile pro Satz. */
function tabelle(u, liste, platz, v) {
  const arbeit = liste.filter((p) => !p.satz?.isWarmup);
  const letztes = v?.letztes ?? [];
  const kgHeute = v ? v.saetze[0].weight : werteFuer(arbeit[0], v).weight;
  const kgLetztes = letztes[0]?.weight ?? null;

  const feld = (p) => {
    const werte = p === platz || !p.satz ? werteFuer(p, v) : p.satz;
    const text = p.satz?.isWarmup ? satzText(u, werte) : zeilenText(u, werte, kgHeute);
    return h('button', {
      type: 'button', class: 'tab-heute' + (p.satz ? ' erledigt' : '') + (text.includes('×') ? ' lang' : ''),
      'data-key': 'platz-' + p.key, 'aria-pressed': String(p === platz),
      'aria-label': `${p.name}${p.satz ? ', erledigt' : ''}: ${satzText(u, werte)}`,
      onclick: () => { t.aktiv = p.key; zeichne(); },
    }, text);
  };
  // Letztes Mal mehr Sätze als heute geplant: trotzdem zeigen
  const zeilen = Math.max(arbeit.length, letztes.length);

  return h('div', { class: 'tabelle' },
    h('span', { class: 'tab-spalte tab-ab2' }, 'Letztes Mal'),
    h('span', { class: 'tab-spalte' }, v ? 'Vorschlag heute' : 'Heute'),
    h('span', { class: 'tab-kg tab-ab2 leiser' }, kgText(u, kgLetztes)),
    h('span', { class: 'tab-kg' }, kgText(u, kgHeute)),
    liste.filter((p) => p.satz?.isWarmup).map((p) => [h('span', { class: 'tab-name tab-breit' }, p.name), feld(p)]).flat(),
    Array.from({ length: zeilen }, (_, i) => [
      h('span', { class: 'tab-name' }, 'Satz ' + (i + 1)),
      h('span', { class: 'tab-letztes' }, letztes[i] ? zeilenText(u, letztes[i], kgLetztes) : '–'),
      arbeit[i] ? feld(arbeit[i]) : h('span', { class: 'tab-leer' }),
    ]).flat());
}

function hinweise(u, v) {
  const steht = stillstand({
    verlauf: verlaufVon(u.id),
    saetzeProWoche: saetzeProWoche(t.frueher.flatMap((x) => x.sets), t.uebungen, u.muscles[0], t.session.startedAt),
  });
  const kg = koerpergewichtAm(t.koerpergewicht, Date.now());
  return h('div', { class: 'hinweise' },
    h('p', { class: 'warum' }, warumText(u, v)),
    steht && h('p', { class: 'stillstand' }, stillstandText(steht)),
    u.inputType === 'bodyweight_reps' && h('button', { type: 'button', class: 'zeile', 'data-key': 'kg', onclick: zeigeKoerpergewicht },
      h('span', {}, kg === null ? 'Dein Körpergewicht fehlt noch' : `Körpergewicht ${zahl(kg)} kg`),
      h('span', { class: 'link' }, kg === null ? 'Eintragen' : 'Ändern')));
}

function eingabe(u, liste, platz, v) {
  const werte = werteFuer(platz, v);
  const zeit = u.inputType === 'weight_seconds';
  const koerper = u.inputType === 'bodyweight_reps';
  const minKg = u.assistable ? -200 : 0;

  const aendere = (teil, neuZeichnen = true) => {
    Object.assign(werte, teil);
    t.entwuerfe[entwurfKey(platz)] = werte;
    if (neuZeichnen) return zeichne();
    // Beim Tippen auf der Tastatur nicht neu zeichnen, sonst verliert das Feld den Fokus
    document.querySelector('.tabelle').replaceWith(tabelle(u, liste, platz, v));
    document.querySelector('.scheiben')?.replaceWith(scheiben(werte.weight));
  };
  const runde = (n) => Math.round(n * 100) / 100;

  const kgName = koerper
    ? u.assistable ? 'Zusatz in kg (minus = Hilfe)' : 'Zusatz in kg'
    : 'Gewicht in kg' + (u.weightPerSide ? ' (pro Seite)' : '');
  const feld = zeit ? 'seconds' : 'reps';
  const schritt = zeit ? { ...HALTEN, ...u.hold }.schritt : 1;
  const start = zeit ? { ...HALTEN, ...u.hold }.start : u.repMin;

  return h('div', { class: 'eingabe' },
    h('div', { class: 'gewicht-kopf' },
      h('label', { for: 'feld-gewicht' }, kgName),
      h('button', { type: 'button', class: 'schritt-knopf link', 'data-key': 'schritt', onclick: zeigeSchritt }, `Schritt ${zahl(u.step)}`)),
    h('div', { class: 'eingabe-reihe' },
      h('div', { class: 'eingabe-felder' },
        zaehler({
          key: 'gewicht', wert: werte.weight, dezimal: true, einheit: `${zahl(u.step)} kg`,
          weniger: () => aendere({ weight: Math.max(minKg, runde((werte.weight ?? 0) - u.step)) }),
          mehr: () => aendere({ weight: Math.min(999, runde((werte.weight ?? 0) + u.step)) }),
          tippen: (n) => aendere({ weight: n === null ? null : Math.max(minKg, n) }, false),
        }),
        zaehler({
          key: 'wdh', name: zeit ? 'Sekunden' : 'Wiederholungen' + (u.repsPerSide ? ' pro Bein' : ''),
          wert: werte[feld], einheit: zeit ? `${schritt} Sekunden` : 'Eine Wiederholung',
          weniger: () => aendere({ [feld]: werte[feld] === null ? start : Math.max(1, werte[feld] - schritt) }),
          mehr: () => aendere({ [feld]: werte[feld] === null ? start : Math.min(999, werte[feld] + schritt) }),
          tippen: (n) => aendere({ [feld]: n === null || n < 1 ? null : Math.round(n) }, false),
        })),
      u.plates && scheiben(werte.weight)),
    h('div', { class: 'zeilen' },
      !zeit && !werte.isWarmup && h('button', {
        type: 'button', class: 'zeile', 'data-key': 'rir',
        onclick: () => aendere({ rir: [1, 2, null][werte.rir ?? 0] ?? null }),
      }, h('span', {}, RIR_TEXTE[werte.rir ?? 0]), h('span', { class: 'link' }, 'Ändern')),
      h('button', {
        type: 'button', class: 'zeile', 'data-key': 'warm', 'aria-pressed': String(werte.isWarmup),
        onclick: () => aendere({ isWarmup: !werte.isWarmup }),
      }, h('span', {}, werte.isWarmup ? 'Aufwärmsatz, zählt nicht mit' : 'Zählt als Arbeitssatz'), h('span', { class: 'link' }, 'Ändern'))),
    h('button', { type: 'button', class: 'haupt', 'data-key': 'speichern', onclick: () => satzSpeichern(platz, werte) },
      platz.satz ? `${platz.name} aktualisieren` : werte.isWarmup ? 'Aufwärmsatz speichern' : `${platz.name} speichern`),
    platz.satz && h('button', { type: 'button', class: 'zeile mitte', onclick: () => fragtLoeschen(platz) },
      h('span', { class: 'link' }, 'Satz löschen')));
}

/** Kleine Grafik: Scheiben auf einer Seite. */
function scheiben(kg) {
  const teile = [];
  let rest = kg ?? 0;
  for (const s of [20, 15, 10, 5, 2.5]) {
    while (rest >= s && teile.length < 5) {
      teile.push(h('div', { class: 'scheibe s' + String(s).replace('.', '-') }));
      rest -= s;
    }
  }
  return h('div', { class: 'scheiben', 'aria-hidden': 'true' }, h('div', { class: 'stange' }), h('div', { class: 'anschlag' }), teile);
}

function allesErledigt() {
  const danach = naechste();
  return h('div', { class: 'eingabe' },
    danach
      ? h('button', { type: 'button', class: 'haupt', 'data-key': 'speichern', onclick: () => wechsleZu(danach.exerciseId) }, `Weiter: ${uebung(danach.exerciseId).name}`)
      : h('button', { type: 'button', class: 'haupt', 'data-key': 'speichern', onclick: fragtBeenden }, 'Training beenden'),
    h('button', { type: 'button', class: 'zeile mitte', onclick: nochEinSatz }, h('span', { class: 'link' }, 'Noch ein Satz')));
}

function fuss() {
  const danach = naechste();
  return h('footer', { class: 'training-fuss' },
    h('div', { class: 'pause' }, h('span', { class: 'leise' }, 'Pause'), h('span', { class: 'pause-uhr', role: 'timer' })),
    h('button', { type: 'button', class: 'danach', 'data-key': 'danach', onclick: zeigeUebungen },
      h('span', { class: 'leise' }, 'Danach'),
      h('span', { class: 'danach-name' }, danach ? uebung(danach.exerciseId).name : 'Fertig')));
}

/** Pause ab dem letzten neuen Satz. Rechnet mit der Uhrzeit, läuft also auch nach dem Schließen richtig weiter. */
function zeigePause() {
  const el = document.querySelector('.pause-uhr');
  if (!t || !el) return;
  const zuletzt = Math.max(0, ...t.heute.map((s) => s.createdAt));
  const rest = zuletzt ? Math.ceil(PAUSE_SEKUNDEN - (Date.now() - zuletzt) / 1000) : PAUSE_SEKUNDEN;
  const text = uhr(Math.min(PAUSE_SEKUNDEN, Math.max(0, rest)));
  if (el.textContent !== text) el.textContent = text;
}
