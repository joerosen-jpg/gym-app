// Verlauf: alte Trainings ansehen, korrigieren, nachtragen. Jede Änderung wird sofort gespeichert.
import { zeigeAuswahl } from './auswahl.js';
import { PLAN_NAMEN } from './daten.js';
import { alle, ladeTrainings, loescheSatz, loescheTraining, speichere, speichereAlles } from './db.js';
import { fragtForm } from './koerper.js';
import { tagesplan } from './plan.js';
import { arbeitssaetze, datumsSchluessel, gruppe, HALTEN } from './regeln.js';
import { datumLang, gewichtName, mehrzahl, monatText, RIR_TEXTE, satzText, zahl } from './texte.js';
import { blatt, h, melde, zaehler, zeige } from './ui.js';
import { zuhauseInhalt } from './zuhause.js';

const TAG_MS = 86400000;

// ---------- Liste (Reiter „Verlauf“) ----------

export function verlaufInhalt({ app, trainings, plaene }) {
  const monate = new Map();
  for (const t of trainings) {
    const name = monatText(t.startedAt);
    monate.set(name, [...(monate.get(name) ?? []), t]);
  }
  return h('div', { class: 'plaene' },
    h('button', { type: 'button', class: 'neben hell', 'data-key': 'nachtragen', onclick: () => fragtNachtragen(app, trainings, plaene) }, 'Training nachtragen'),
    !trainings.length && h('p', { class: 'leise' }, 'Hier erscheinen deine Trainings. Du kannst sie später ansehen und korrigieren.'),
    [...monate].map(([name, liste]) => h('section', { class: 'plan-abschnitt', 'aria-label': name },
      h('h2', {}, name),
      h('div', { class: 'auswahl-liste' }, liste.map((t) =>
        h('button', { type: 'button', class: `verlauf-zeile thema-${gruppe(t.planId)}`, 'data-key': 'training-' + t.id, onclick: () => zeigeTag(app, t) },
          h('span', { class: 'auswahl-text' },
            h('span', { class: 'auswahl-name' }, PLAN_NAMEN[t.planId]),
            h('span', { class: 'leise' }, datumLang(t.startedAt))),
          h('span', { class: 'verlauf-mehr leise' },
            h('span', {}, t.planId === 'home' ? `${t.checks.length} abgehakt` : mehrzahl(arbeitssaetze(t.sets).length, 'Satz', 'Sätze')),
            t.form !== null && h('span', {}, `Form ${t.form}`))))))));
}

// ---------- Datum ----------

/** Liest „2026-12-28“. Liefert den Tag mit der Uhrzeit von `uhrzeit`, aber nie in der Zukunft. Ungültig = null. */
export function zeitAusDatum(text, uhrzeit, jetzt = Date.now()) {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(text);
  if (!m || text > datumsSchluessel(jetzt) || Number(m[1]) < 2000) return null;
  const u = new Date(uhrzeit);
  const zeit = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), u.getHours(), u.getMinutes(), u.getSeconds(), u.getMilliseconds()).getTime();
  return datumsSchluessel(zeit) === text ? Math.min(zeit, jetzt) : null;
}

const datumsFeld = (id, zeit) => h('input', { id, class: 'feld', type: 'date', max: datumsSchluessel(Date.now()), value: datumsSchluessel(zeit) });
const FALSCHES_DATUM = 'Wähl ein Datum, das nicht in der Zukunft liegt.';

function fragtNachtragen(app, trainings, plaene) {
  blatt('Training nachtragen', (zu) => {
    const art = h('select', { id: 'nachtrag-art', class: 'feld' },
      Object.entries(PLAN_NAMEN).map(([id, name]) => h('option', { value: id }, name)));
    const datum = datumsFeld('nachtrag-datum', Date.now() - TAG_MS);
    return h('form', {
      novalidate: true,
      onsubmit: (e) => {
        e.preventDefault();
        const startedAt = zeitAusDatum(datum.value, new Date().setHours(12, 0, 0, 0));
        if (startedAt === null) return melde(FALSCHES_DATUM);
        const planId = art.value;
        zu();
        // Pro Tag gibt es nur ein Home Workout
        const da = planId === 'home' && trainings.find((t) => t.planId === 'home' && datumsSchluessel(t.startedAt) === datum.value);
        zeigeTag(app, da || {
          id: crypto.randomUUID(), planId, startedAt, finishedAt: startedAt, form: null, note: '', current: null,
          items: planId === 'home' ? [] : tagesplan(planId, plaene).map(({ exerciseId, sets }) => ({ exerciseId, sets, extra: 0, skipped: false, plan: exerciseId })),
        });
      },
    },
    h('label', { for: 'nachtrag-art' }, 'Training'), art,
    h('label', { for: 'nachtrag-datum' }, 'Datum'), datum,
    h('button', { type: 'submit', class: 'haupt dunkel' }, 'Weiter'),
    h('button', { type: 'button', class: 'neben', onclick: zu }, 'Abbrechen'));
  });
}

// ---------- Ein Training ----------

/** Zeigt ein Training. Ein neues wird erst mit dem ersten Eintrag gespeichert. */
async function zeigeTag(app, training) {
  const { sets: _s, checks: _c, ...session } = training;
  window.scrollTo(0, 0);
  await zeichneTag({ app, session });
}

async function versuche(arbeit) {
  try {
    await arbeit();
    return true;
  } catch (fehler) {
    console.error(fehler);
    melde('Das konnte nicht gespeichert werden. Versuch es noch einmal.');
    return false;
  }
}

async function zeichneTag(z) {
  const { app, session } = z;
  const [trainings, exercises] = await Promise.all([ladeTrainings(app.db), alle(app.db, 'exercises')]);
  z.uebungen = new Map(exercises.map((u) => [u.id, u]));
  z.trainings = trainings;
  const da = trainings.find((t) => t.id === session.id);
  z.saetze = [...(da?.sets ?? [])].sort((a, b) => a.order - b.order);
  z.haken = da?.checks.length ?? 0;
  z.gespeichert = !!da;
  const zuhause = session.planId === 'home';
  const neu = () => zeichneTag(z);

  const inhalt = zuhause
    ? await zuhauseInhalt(app, neu, {
      finde: (liste) => liste.find((t) => t.id === session.id) ?? null,
      neu: () => session,
      zeit: () => naechsteZeit(z),
      vergangen: true,
    })
    : uebungenInhalt(z);

  zeige(h('main', { class: `auswahl thema-${gruppe(session.planId)}` },
    h('header', { class: 'auswahl-kopf' },
      h('div', { class: 'kopf-zeile' },
        h('span', { class: 'plan-name' }, PLAN_NAMEN[session.planId]),
        h('div', { class: 'kopf-knoepfe' }, h('button', { type: 'button', class: 'beenden', 'data-key': 'zurueck', onclick: () => app.gehe('fortschritt') }, 'Zurück'))),
      h('h1', {}, datumLang(session.startedAt))),
    h('div', { class: 'plaene' },
      h('div', { class: 'plan-liste angaben' },
        h('button', { type: 'button', class: 'zeile', 'data-key': 'datum', onclick: () => fragtDatum(z) }, h('span', {}, 'Datum'), h('span', { class: 'link' }, 'Ändern')),
        !zuhause && h('button', { type: 'button', class: 'zeile', 'data-key': 'form', onclick: () => aendereForm(z) },
          h('span', {}, session.form === null ? 'Keine Tagesform' : `Tagesform ${session.form}`), h('span', { class: 'link' }, session.form === null ? 'Eintragen' : 'Ändern'))),
      inhalt,
      z.gespeichert && h('button', { type: 'button', class: 'textknopf link', 'data-key': 'loeschen', onclick: () => fragtLoeschen(z) }, 'Training löschen'))));
}

/** Zeitstempel für einen neuen Satz: am Tag des Trainings, nach dem letzten Satz. */
const naechsteZeit = (z) => Math.max(z.session.startedAt, ...z.saetze.map((s) => s.createdAt)) + 1000;

function uebungenInhalt(z) {
  const ids = [...new Set([...z.session.items.map((i) => i.exerciseId), ...z.saetze.map((s) => s.exerciseId)])].filter((id) => z.uebungen.has(id));
  return [
    ids.map((id) => {
      const u = z.uebungen.get(id);
      const saetze = z.saetze.filter((s) => s.exerciseId === id);
      let nr = 0;
      return h('section', { class: 'plan-liste tag-uebung', 'aria-label': u.name },
        h('div', { class: 'tag-kopf' },
          h('h2', {}, u.name),
          h('button', { type: 'button', class: 'link', 'data-key': 'satz-neu-' + id, 'aria-label': `Satz bei ${u.name} hinzufügen`, onclick: () => bearbeiteSatz(z, u, null) }, 'Satz hinzufügen')),
        saetze.map((s) => {
          const name = s.isWarmup ? 'Aufwärmen' : `Satz ${++nr}`;
          return h('button', { type: 'button', class: 'zeile', 'data-key': 'satz-' + s.id, 'aria-label': `${u.name}, ${name}: ${satzText(u, s)} ändern`, onclick: () => bearbeiteSatz(z, u, s, name) },
            h('span', { class: 'leise' }, name), h('span', { class: 'satz-wert' }, satzText(u, s)), h('span', { class: 'link' }, 'Ändern'));
        }));
    }),
    h('button', { type: 'button', class: 'textknopf link', 'data-key': 'uebung-neu', onclick: () => uebungHinzufuegen(z, ids) }, 'Übung hinzufügen'),
  ];
}

function uebungHinzufuegen(z, ids) {
  zeigeAuswahl(z.app, {
    art: gruppe(z.session.planId), kopf: PLAN_NAMEN[z.session.planId], titel: 'Übung hinzufügen', uebungen: z.uebungen, trainings: z.trainings,
    gesperrt: () => new Set(ids),
    hinweis: () => 'Gilt nur für dieses Training. Dein Plan bleibt, wie er ist.',
    uebernehmen: async (u) => {
      const session = { ...z.session, items: [...z.session.items, { exerciseId: u.id, sets: 1, extra: 0, skipped: false, plan: u.id }] };
      if (z.gespeichert) await speichere(z.app.db, 'sessions', session);
      z.session = session;
      await zeichneTag(z);
    },
    abbrechen: () => zeichneTag(z),
  });
}

function bearbeiteSatz(z, u, satz, name = 'Neuer Satz') {
  const zeit = u.inputType === 'weight_seconds';
  const feld = zeit ? 'seconds' : 'reps';
  const minKg = u.assistable ? -200 : 0;
  // Vorgabe: der Satz davor in diesem Training, sonst der erste vom Training davor
  const vorher = z.saetze.filter((s) => s.exerciseId === u.id && !s.isWarmup).pop()
    ?? z.trainings.filter((t) => t.startedAt < z.session.startedAt).flatMap((t) => arbeitssaetze(t.sets).sort((a, b) => a.order - b.order)).find((s) => s.exerciseId === u.id);
  const werte = {
    weight: vorher?.weight ?? (u.inputType === 'bodyweight_reps' ? 0 : null), reps: vorher?.reps ?? null, seconds: vorher?.seconds ?? null,
    rir: null, isWarmup: false, ...satz,
  };
  const felder = h('div', { class: 'blatt-felder' });
  const runde = (n) => Math.round(n * 100) / 100;
  const halten = { ...HALTEN, ...u.hold };
  const schritt = zeit ? halten.schritt : 1;
  const start = zeit ? halten.start : u.repMin;

  const male = () => {
    const aendere = (teil) => { Object.assign(werte, teil); male(); };
    const merke = document.activeElement?.dataset?.key;
    felder.replaceChildren(...[
      zaehler({
        key: 'tag-kg', name: gewichtName(u), wert: werte.weight, dezimal: true, einheit: `${zahl(u.step)} kg`,
        weniger: () => aendere({ weight: Math.max(minKg, runde((werte.weight ?? 0) - u.step)) }),
        mehr: () => aendere({ weight: Math.min(999, runde((werte.weight ?? 0) + u.step)) }),
        tippen: (n) => { werte.weight = n === null ? null : Math.max(minKg, n); },
      }),
      zaehler({
        key: 'tag-wdh', name: zeit ? 'Sekunden' : 'Wiederholungen' + (u.repsPerSide ? ' pro Bein' : ''), wert: werte[feld],
        einheit: zeit ? `${schritt} Sekunden` : 'Eine Wiederholung',
        weniger: () => aendere({ [feld]: werte[feld] === null ? start : Math.max(1, werte[feld] - schritt) }),
        mehr: () => aendere({ [feld]: werte[feld] === null ? start : Math.min(999, werte[feld] + schritt) }),
        tippen: (n) => { werte[feld] = n === null || n < 1 ? null : Math.round(n); },
      }),
      !zeit && !werte.isWarmup && h('button', { type: 'button', class: 'zeile', 'data-key': 'tag-rir', onclick: () => aendere({ rir: [1, 2, null][werte.rir ?? 0] ?? null }) },
        h('span', {}, RIR_TEXTE[werte.rir ?? 0]), h('span', { class: 'link' }, 'Ändern')),
      h('button', { type: 'button', class: 'zeile', 'data-key': 'tag-warm', 'aria-pressed': String(werte.isWarmup), onclick: () => aendere({ isWarmup: !werte.isWarmup }) },
        h('span', {}, werte.isWarmup ? 'Aufwärmsatz, zählt nicht mit' : 'Zählt als Arbeitssatz'), h('span', { class: 'link' }, 'Ändern')),
    ].filter(Boolean));
    if (merke) felder.querySelector(`[data-key="${CSS.escape(merke)}"]`)?.focus({ preventScroll: true });
  };
  male();

  blatt(`${u.name}: ${name}`, (zu) => {
    let laeuft = false;
    const einmal = (arbeit) => async () => {
      if (laeuft) return;
      laeuft = true;
      if (await versuche(arbeit)) { zu(); await zeichneTag(z); }
      laeuft = false;
    };
    const speichern = einmal(() => speichereAlles(z.app.db, [
      ['sessions', z.session], // beim Nachtragen gibt es das Training vorher noch nicht
      ['sets', {
        ...(satz ?? { id: crypto.randomUUID(), sessionId: z.session.id, exerciseId: u.id, order: Math.max(-1, ...z.saetze.map((s) => s.order)) + 1, createdAt: naechsteZeit(z) }),
        weight: werte.weight, reps: zeit ? null : werte.reps, seconds: zeit ? werte.seconds : null,
        rir: zeit || werte.isWarmup ? null : werte.rir, isWarmup: werte.isWarmup,
      }],
    ]));
    return [
      felder,
      h('button', {
        type: 'button', class: 'haupt dunkel', 'data-key': 'tag-speichern',
        onclick: () => {
          if (werte.weight === null) return melde('Trag zuerst das Gewicht ein.');
          if (!werte[feld]) return melde(zeit ? 'Trag zuerst die Sekunden ein.' : 'Trag zuerst die Wiederholungen ein.');
          return speichern();
        },
      }, 'Speichern'),
      satz && h('button', { type: 'button', class: 'neben', onclick: einmal(() => loescheSatz(z.app.db, satz.id)) }, 'Satz löschen'),
      h('button', { type: 'button', class: 'neben', onclick: zu }, 'Abbrechen'),
    ];
  });
}

function aendereForm(z) {
  fragtForm('Wie war deine Tagesform?', gruppe(z.session.planId), z.session.form, async (form) => {
    const session = { ...z.session, form };
    if (z.gespeichert && !(await versuche(() => speichere(z.app.db, 'sessions', session)))) return false;
    z.session = session;
    await zeichneTag(z);
    return true;
  });
}

function fragtDatum(z) {
  blatt('Datum ändern', (zu) => {
    const datum = datumsFeld('tag-datum', z.session.startedAt);
    return h('form', {
      novalidate: true,
      onsubmit: async (e) => {
        e.preventDefault();
        const startedAt = zeitAusDatum(datum.value, z.session.startedAt);
        if (startedAt === null) return melde(FALSCHES_DATUM);
        if (z.session.planId === 'home' && z.trainings.some((t) => t.planId === 'home' && t.id !== z.session.id && datumsSchluessel(t.startedAt) === datum.value)) {
          return melde('An diesem Tag gibt es schon ein Home Workout.');
        }
        // Sätze und Ende wandern mit, damit Pausen und Wochen richtig zählen
        const versatz = startedAt - z.session.startedAt;
        const session = { ...z.session, startedAt, finishedAt: z.session.finishedAt === null ? null : z.session.finishedAt + versatz };
        const saetze = z.saetze.map((s) => ['sets', { ...s, createdAt: s.createdAt + versatz }]);
        if (z.gespeichert && !(await versuche(() => speichereAlles(z.app.db, [['sessions', session], ...saetze])))) return;
        z.session = session;
        zu();
        await zeichneTag(z);
      },
    },
    h('label', { for: 'tag-datum' }, 'Datum'), datum,
    h('button', { type: 'submit', class: 'haupt dunkel' }, 'Speichern'),
    h('button', { type: 'button', class: 'neben', onclick: zu }, 'Abbrechen'));
  });
}

function fragtLoeschen(z) {
  blatt('Training löschen?', (zu) => [
    h('p', {}, `${PLAN_NAMEN[z.session.planId]} vom ${datumLang(z.session.startedAt)} mit ${
      z.session.planId === 'home' ? mehrzahl(z.haken, 'Häkchen', 'Häkchen') : mehrzahl(z.saetze.length, 'Satz', 'Sätzen')}. Das lässt sich nicht rückgängig machen.`),
    h('button', {
      type: 'button', class: 'haupt dunkel', 'data-key': 'loeschen-ja',
      onclick: async () => {
        if (!(await versuche(() => loescheTraining(z.app.db, z.session.id)))) return;
        zu();
        await z.app.gehe('fortschritt');
        melde('Training gelöscht.');
      },
    }, 'Endgültig löschen'),
    h('button', { type: 'button', class: 'neben', onclick: zu }, 'Behalten'),
  ]);
}
