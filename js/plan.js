// Regeln für Pläne: zusammensetzen, tauschen, sortieren, suchen.
// Ohne Bildschirm und Datenbank, damit sich alles automatisch testen lässt.
import { arbeitssaetze, gruppe } from './regeln.js';

const sortiert = (plan) => [...(plan?.items ?? [])].sort((a, b) => a.order - b.order);
const nummeriert = (items) => items.map((i, order) => ({ ...i, order }));

/** Übungen eines Trainings. Fullbody = Push oder Pull plus die eigenen Beinübungen. */
export function tagesplan(planId, plaene) {
  const plan = (id) => sortiert(plaene.find((p) => p.id === id));
  if (!planId.endsWith('_full')) return plan(planId);
  const basis = plan(gruppe(planId));
  return [...basis, ...plan(planId).filter((i) => !basis.some((b) => b.exerciseId === i.exerciseId))];
}

/** Alles, was in Push (oder Pull) und dem passenden Fullbody vorkommt. */
export function belegt(planId, plaene) {
  const art = gruppe(planId);
  return new Set(tagesplan(art === 'home' ? 'home' : art + '_full', plaene).map((i) => i.exerciseId));
}

/** Der Plan, in dem eine Übung bei diesem Training steht: der Grundplan oder die Beinübungen. */
export function planMit(planId, plaene, exerciseId) {
  return [gruppe(planId), planId]
    .map((id) => plaene.find((p) => p.id === id))
    .find((p) => p?.items.some((i) => i.exerciseId === exerciseId)) ?? null;
}

/** Ersetzt eine Übung an derselben Stelle. Die Satzzahl bleibt. */
export function ersetze(plan, altId, neuId) {
  return { ...plan, items: nummeriert(sortiert(plan).map((i) => (i.exerciseId === altId ? { ...i, exerciseId: neuId } : i))) };
}

export function fuegeHinzu(plan, exerciseId, sets) {
  return { ...plan, items: nummeriert([...sortiert(plan), { exerciseId, sets }]) };
}

export function entferne(plan, exerciseId) {
  return { ...plan, items: nummeriert(sortiert(plan).filter((i) => i.exerciseId !== exerciseId)) };
}

/** Schiebt eine Übung um eine Stelle: richtung -1 nach oben, 1 nach unten. */
export function verschiebe(plan, exerciseId, richtung) {
  const items = sortiert(plan);
  const von = items.findIndex((i) => i.exerciseId === exerciseId);
  const nach = von + richtung;
  if (von < 0 || nach < 0 || nach >= items.length) return plan;
  [items[von], items[nach]] = [items[nach], items[von]];
  return { ...plan, items: nummeriert(items) };
}

/**
 * Tauscht eine Übung im laufenden Training. Sind schon Sätze gemacht, bleibt die alte Übung mit
 * genau diesen Sätzen stehen und die neue übernimmt den Rest.
 */
export function tauscheHeute(items, altId, neuId, gemacht, irgendwasGespeichert = gemacht > 0) {
  return items.flatMap((i) => {
    if (i.exerciseId !== altId) return [i];
    const neu = { ...i, exerciseId: neuId, skipped: false, extra: 0 };
    if (!irgendwasGespeichert) return [neu];
    const rest = i.sets + (i.extra ?? 0) - gemacht;
    return [
      { ...i, sets: Math.max(1, gemacht), extra: 0, skipped: gemacht === 0 },
      { ...neu, sets: Math.max(1, rest) },
    ];
  });
}

// ---------- Auswahl ----------

/** Vorschläge zum Tauschen: gleicher Hauptmuskel, feste Alternativen zuerst, Gym vor Zuhause. */
export function passende(uebungen, uebung, gesperrt) {
  const rang = (u) => (uebung.alternatives.includes(u.id) ? 0 : u.place === 'home' ? 2 : 1);
  return uebungen
    .filter((u) => u.id !== uebung.id && !gesperrt.has(u.id) && u.inputType !== 'check')
    .filter((u) => uebung.alternatives.includes(u.id) || (u.muscles[0] && u.muscles[0] === uebung.muscles[0]))
    .sort((a, b) => rang(a) - rang(b) || a.name.localeCompare(b.name, 'de'));
}

/** „Schragbank“ findet „Schrägbankdrücken“, „pushups“ findet „Push-ups“. */
export const suchform = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '');

export function suche(uebungen, text) {
  const gesucht = suchform(text);
  return uebungen
    .filter((u) => suchform(u.name).includes(gesucht) || suchform(u.muscles[0] ?? '').startsWith(gesucht))
    .sort((a, b) => a.name.localeCompare(b.name, 'de'));
}

/** Bester Satz beim letzten Mal, oder null. trainings: neuestes zuerst. */
export function letzterBesterSatz(trainings, exerciseId) {
  for (const t of trainings) {
    const saetze = arbeitssaetze(t.sets).filter((s) => s.exerciseId === exerciseId);
    if (saetze.length) {
      return [...saetze].sort((a, b) => b.weight - a.weight || (b.reps ?? b.seconds) - (a.reps ?? a.seconds))[0];
    }
  }
  return null;
}
