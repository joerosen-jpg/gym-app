// Kleine Helfer zum Bauen der Oberfläche.
import { leseZahl, zahl } from './texte.js';

/** Erzeugt ein HTML-Element: h('button', { class: 'x', onclick: fn }, 'Text') */
export function h(tag, eigenschaften = {}, ...kinder) {
  const el = document.createElement(tag);
  for (const [name, wert] of Object.entries(eigenschaften || {})) {
    if (wert === null || wert === undefined || wert === false) continue;
    if (name.startsWith('on')) el.addEventListener(name.slice(2), wert);
    else if (name === 'value') el.value = wert;
    else el.setAttribute(name, wert === true ? '' : wert);
  }
  el.append(...kinder.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));
  return el;
}

/** Tauscht den Bildschirm aus und behält den Tastatur-Fokus auf dem gleichen Knopf. */
export function zeige(...inhalt) {
  const wurzel = document.getElementById('app');
  const merke = document.activeElement?.dataset?.key;
  wurzel.replaceChildren(...inhalt.flat().filter(Boolean));
  if (merke) wurzel.querySelector(`[data-key="${CSS.escape(merke)}"]`)?.focus({ preventScroll: true });
}

/** Fenster von unten. `bauen(schliessen)` liefert den Inhalt. */
export function blatt(titel, bauen) {
  const dialog = h('dialog', { class: 'blatt', 'aria-label': titel });
  const schliessen = () => dialog.close();
  dialog.append(h('h2', {}, titel), ...[bauen(schliessen)].flat().filter(Boolean));
  dialog.addEventListener('close', () => dialog.remove());
  dialog.addEventListener('click', (e) => { if (e.target === dialog) schliessen(); });
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

/** Kurze Meldung am unteren Rand. */
export function melde(text) {
  document.querySelector('.meldung')?.remove();
  const el = h('div', { class: 'meldung', role: 'alert' }, text);
  // Ein offenes Fenster liegt über allem, darum muss die Meldung hinein
  (document.querySelector('dialog[open]') ?? document.body).append(el);
  setTimeout(() => el.remove(), 4000);
}

export function navigation(aktiv, gehe) {
  const punkt = (id, name) =>
    h('button', { type: 'button', 'data-key': 'nav-' + id, 'aria-current': aktiv === id && 'page', onclick: () => gehe(id) }, name);
  return h('nav', { class: 'navigation', 'aria-label': 'Hauptmenü' },
    punkt('start', 'Training'), punkt('fortschritt', 'Fortschritt'), punkt('plaene', 'Pläne'));
}

/** Zahl mit Minus- und Plusknopf, auch direkt antippbar zum Eintippen. */
export function zaehler({ key, name, wert, dezimal, einheit, weniger, mehr, tippen }) {
  const id = 'feld-' + key;
  return h('div', { class: 'zaehler' },
    name && h('label', { for: id }, name),
    h('div', {},
      h('button', { type: 'button', 'data-key': key + '-weniger', 'aria-label': einheit + ' weniger', onclick: weniger }, '−'),
      h('input', {
        id, 'data-key': id, type: 'text', inputmode: dezimal ? 'decimal' : 'numeric', autocomplete: 'off', enterkeyhint: 'done',
        placeholder: '–', value: wert === null || wert === undefined ? '' : zahl(wert),
        onfocus: (e) => e.target.select(),
        oninput: (e) => tippen(leseZahl(e.target.value)),
        onkeydown: (e) => { if (e.key === 'Enter') e.target.blur(); },
      }),
      h('button', { type: 'button', 'data-key': key + '-mehr', 'aria-label': einheit + ' mehr', onclick: mehr }, '+')));
}
