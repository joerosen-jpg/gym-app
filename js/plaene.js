// Bildschirm „Pläne“: Übungen, Reihenfolge, Satzzahl und Wiederholungsbereich ändern.
import { zeigeAuswahl } from './auswahl.js';
import { alle, ladeTrainings, speichereAlles } from './db.js';
import { belegt, entferne, ersetze, fuegeHinzu, suchform, tagesplan, verschiebe } from './plan.js';
import { mehrzahl } from './texte.js';
import { blatt, h, melde, navigation, zaehler, zeige } from './ui.js';

const REITER = [['push', 'Push'], ['pull', 'Pull'], ['home', 'Zuhause']];
let reiter = 'push';

export async function zeigePlaene(app) {
  const [plaene, exercises] = await Promise.all([alle(app.db, 'plans'), alle(app.db, 'exercises')]);
  const uebungen = new Map(exercises.map((u) => [u.id, u]));
  const zustand = { app, plaene, uebungen };

  zeige(h('main', { class: `seite thema-${reiter}` },
    h('h1', { class: 'frage' }, 'Pläne'),
    h('div', { class: 'umschalter drei', role: 'group', 'aria-label': 'Plan' }, REITER.map(([id, name]) =>
      h('button', { type: 'button', 'data-key': 'reiter-' + id, 'aria-pressed': String(reiter === id), onclick: () => { reiter = id; zeigePlaene(app); } }, name))),
    h('div', { class: 'plaene' },
      abschnitt(zustand, reiter, reiter === 'home' ? 'Liste zum Abhaken' : `Gilt für ${name(reiter)} und ${name(reiter)} Fullbody`),
      reiter !== 'home' && abschnitt(zustand, reiter + '_full', `Zusätzlich bei ${name(reiter)} Fullbody`)),
    navigation('plaene', app.gehe)));
}

const name = (id) => REITER.find(([r]) => r === id)[1];

function abschnitt(z, planId, titel) {
  const plan = z.plaene.find((p) => p.id === planId);
  const items = [...plan.items].sort((a, b) => a.order - b.order);
  const schieben = (id, richtung) => sichere(z, [['plans', verschiebe(plan, id, richtung)]]);
  return h('section', { class: 'plan-abschnitt', 'aria-label': titel },
    h('h2', {}, titel),
    items.length > 0 && h('div', { class: 'plan-liste' }, items.map((i, nr) => {
      const u = z.uebungen.get(i.exerciseId);
      return h('div', { class: 'plan-zeile' },
        h('button', { type: 'button', class: 'plan-uebung', 'data-key': 'plan-' + u.id, onclick: () => bearbeite(z, plan, i, u) },
          h('span', { class: 'auswahl-name' }, u.name),
          h('span', { class: 'leise' }, beschreibung(planId, i, u))),
        h('button', { type: 'button', class: 'pfeil', 'data-key': 'hoch-' + u.id, 'aria-label': `${u.name} nach oben`, disabled: nr === 0, onclick: () => schieben(u.id, -1) }, '↑'),
        h('button', { type: 'button', class: 'pfeil', 'data-key': 'runter-' + u.id, 'aria-label': `${u.name} nach unten`, disabled: nr === items.length - 1, onclick: () => schieben(u.id, 1) }, '↓'));
    })),
    h('button', { type: 'button', class: 'textknopf link', 'data-key': 'neu-' + planId, onclick: () => hinzufuegen(z, plan) }, 'Übung hinzufügen'));
}

function beschreibung(planId, i, u) {
  if (planId === 'home') return u.inputType === 'check' ? 'Nur zum Abhaken' : 'Abhaken, Werte freiwillig';
  const saetze = mehrzahl(i.sets, 'Satz', 'Sätze');
  return u.inputType === 'weight_seconds' ? `${saetze} halten` : `${saetze} mit ${u.repMin} bis ${u.repMax} Wdh.`;
}

/** Speichert und zeichnet neu. Liefert false, wenn es nicht geklappt hat. */
async function sichere(z, eintraege) {
  try {
    await speichereAlles(z.app.db, eintraege);
  } catch (fehler) {
    console.error(fehler);
    melde('Das konnte nicht gespeichert werden. Versuch es noch einmal.');
    return false;
  }
  await zeigePlaene(z.app);
  return true;
}

async function hinzufuegen(z, plan) {
  const art = reiter;
  zeigeAuswahl(z.app, {
    art, kopf: 'Pläne', titel: 'Übung hinzufügen', uebungen: z.uebungen, trainings: await ladeTrainings(z.app.db),
    gesperrt: () => belegt(plan.id, z.plaene),
    hinweis: () => (plan.id === 'home' ? 'Kommt ans Ende der Liste für zuhause.'
      : plan.id.endsWith('_full') ? `Gilt nur für ${name(art)} Fullbody.` : `Gilt für ${name(art)} und ${name(art)} Fullbody.`),
    uebernehmen: async (u) => {
      await speichereAlles(z.app.db, [['plans', fuegeHinzu(plan, u.id, plan.id === 'home' ? 0 : 2)]]);
      await zeigePlaene(z.app);
    },
    abbrechen: () => zeigePlaene(z.app),
  });
}

async function tausche(z, plan, u) {
  zeigeAuswahl(z.app, {
    art: reiter, kopf: 'Pläne', titel: `${u.name} tauschen`, uebungen: z.uebungen, trainings: await ladeTrainings(z.app.db), fuer: u,
    gesperrt: () => belegt(plan.id, z.plaene),
    hinweis: () => `Ersetzt ${u.name} ab jetzt im Plan. Der alte Verlauf bleibt gespeichert.`,
    uebernehmen: async (neu) => {
      await speichereAlles(z.app.db, [['plans', ersetze(plan, u.id, neu.id)]]);
      await zeigePlaene(z.app);
    },
    abbrechen: () => zeigePlaene(z.app),
  });
}

function bearbeite(z, plan, i, u) {
  const zuhause = plan.id === 'home';
  const zeit = u.inputType === 'weight_seconds';
  const werte = { sets: i.sets, repMin: u.repMin, repMax: u.repMax };
  const nameEl = u.custom && h('input', { id: 'uebung-name', class: 'feld', autocomplete: 'off', maxlength: '40', value: u.name });
  const seiteEl = !zuhause && u.inputType !== 'bodyweight_reps' &&
    h('input', { id: 'uebung-seite', type: 'checkbox', checked: u.weightPerSide });

  blatt(u.name, (zu) => {
    const felder = h('div', { class: 'blatt-felder' });
    const male = () => {
      const feld = (key, text, min, max, einheit) => zaehler({
        key, name: text, wert: werte[key], einheit,
        weniger: () => { werte[key] = Math.max(min, (werte[key] ?? min) - 1); male(); },
        mehr: () => { werte[key] = Math.min(max, (werte[key] ?? min) + 1); male(); },
        tippen: (n) => { werte[key] = n === null ? null : Math.round(n); },
      });
      const merke = document.activeElement?.dataset?.key;
      felder.replaceChildren(...[
        !zuhause && feld('sets', 'Sätze', 1, 10, 'Ein Satz'),
        !zuhause && !zeit && feld('repMin', 'Wiederholungen von', 1, 30, 'Eine Wiederholung'),
        !zuhause && !zeit && feld('repMax', 'Wiederholungen bis', 1, 30, 'Eine Wiederholung'),
      ].filter(Boolean));
      if (merke) felder.querySelector(`[data-key="${CSS.escape(merke)}"]`)?.focus({ preventScroll: true });
    };
    male();

    const speichern = async () => {
      const { sets, repMin, repMax } = werte;
      if (!zuhause && !(sets >= 1 && sets <= 10)) return melde('Wähl 1 bis 10 Sätze.');
      if (!(repMin >= 1 && repMax <= 30 && repMin < repMax)) return melde('„Von“ muss kleiner sein als „bis“, höchstens 30.');
      const neuerName = nameEl ? nameEl.value.trim().replace(/\s+/g, ' ') : u.name;
      if (!suchform(neuerName)) return melde('Gib der Übung einen Namen.');
      if ([...z.uebungen.values()].some((x) => x.id !== u.id && suchform(x.name) === suchform(neuerName))) return melde('Eine Übung mit diesem Namen gibt es schon.');
      const neu = { ...u, name: neuerName, repMin, repMax };
      if (seiteEl) neu.weightPerSide = seiteEl.checked;
      if (u.custom && seiteEl) neu.plates = seiteEl.checked;
      const neuerPlan = { ...plan, items: plan.items.map((x) => (x.exerciseId === u.id ? { ...x, sets } : x)) };
      if (await sichere(z, [['plans', neuerPlan], ['exercises', neu]])) zu();
    };

    return [
      nameEl && h('label', { for: 'uebung-name' }, 'Name'), nameEl,
      felder,
      !zuhause && !zeit && h('p', { class: 'leise' }, 'Der Bereich gilt überall, wo diese Übung vorkommt.'),
      seiteEl && h('label', { class: 'haken-zeile', for: 'uebung-seite' }, seiteEl, h('span', {}, 'Gewicht pro Seite. Alte Werte werden nicht umgerechnet.')),
      (!zuhause || nameEl) && h('button', { type: 'button', class: 'haupt dunkel', onclick: speichern }, 'Speichern'),
      !zuhause && h('button', { type: 'button', class: 'neben', onclick: () => { zu(); tausche(z, plan, u); } }, 'Tauschen'),
      h('button', {
        type: 'button', class: 'neben',
        onclick: async () => {
          if (!plan.id.endsWith('_full') && tagesplan(plan.id, z.plaene).length === 1) return melde('Der Plan braucht mindestens eine Übung.');
          if (await sichere(z, [['plans', entferne(plan, u.id)]])) {
            zu();
            melde(`${u.name} ist nicht mehr im Plan. Der Verlauf bleibt gespeichert.`);
          }
        },
      }, 'Aus dem Plan entfernen'),
    ];
  });
}
