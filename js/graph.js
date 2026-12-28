// Zeichnet die Graphen als SVG (Vektorgrafik im Browser). Alle Werte kommen aus den gespeicherten Sätzen.
import { achse, monatsanfaenge } from './statistik.js';
import { datumKurz, mitVorzeichen, zahl } from './texte.js';
import { h } from './ui.js';

const BREITE = 342;
const RECHTS = 326;
const FORM_PRO_PUNKT = 3.4;

// SVG-Elemente brauchen eine eigene Kennung (Namensraum). Der Browser verrät sie an einem Beispiel.
const huelle = document.createElement('div');
huelle.innerHTML = '<svg></svg>';
const NAMENSRAUM = huelle.firstChild.namespaceURI;

function s(tag, attribute, ...kinder) {
  const el = document.createElementNS(NAMENSRAUM, tag);
  for (const [name, wert] of Object.entries(attribute)) if (wert !== null && wert !== false) el.setAttribute(name, wert);
  el.append(...kinder.flat().filter((k) => k || k === 0));
  return el;
}
const linie = (klasse, x1, y1, x2, y2) => s('line', { class: klasse, x1, y1, x2, y2 });
const schrift = (x, y, text, anker = 'start', klasse = 'g-text') => s('text', { x, y, class: klasse, 'text-anchor': anker }, text);
const zeichenBreite = (text) => text.length * 7.2;

/**
 * Rahmen für beide Graphen: zeichnet, und lässt mit Finger, Maus oder Pfeiltasten einen Tag wählen.
 * zeichne(gewaehlt) liefert die SVG-Teile, ansage(i) den Text für die Sprachausgabe.
 */
function waehlbar({ hoehe, name, xs, zeichne, ansage, beiWahl }) {
  let gewaehlt = xs.length - 1;
  const bild = s('svg', { viewBox: `0 0 ${BREITE} ${hoehe}`, 'aria-hidden': 'true' });
  const flaeche = h('div', {
    class: 'graph-flaeche', role: 'slider', tabindex: '0', 'aria-label': name, 'aria-valuemin': '1', 'aria-valuemax': String(xs.length),
  });
  const male = () => {
    bild.replaceChildren(...zeichne(gewaehlt).flat(Infinity).filter(Boolean));
    flaeche.setAttribute('aria-valuenow', String(gewaehlt + 1));
    flaeche.setAttribute('aria-valuetext', ansage(gewaehlt));
    beiWahl(gewaehlt);
  };
  const waehle = (i) => {
    const neu = Math.min(xs.length - 1, Math.max(0, i));
    if (neu !== gewaehlt) { gewaehlt = neu; male(); }
  };
  const naechster = (e) => {
    const r = flaeche.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * BREITE;
    waehle(xs.reduce((best, wert, i) => (Math.abs(wert - x) < Math.abs(xs[best] - x) ? i : best), 0));
  };
  flaeche.addEventListener('pointerdown', naechster);
  flaeche.addEventListener('pointermove', (e) => { if (e.buttons || e.pointerType === 'touch') naechster(e); });
  flaeche.addEventListener('keydown', (e) => {
    const schritt = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
    if (!schritt) return;
    e.preventDefault();
    waehle(gewaehlt + schritt);
  });
  male();
  return h('div', { class: 'graph' }, bild, flaeche);
}

/** Welche Form-Nummern passen, ohne sich zu überdecken? Der gewählte Tag bekommt seine Nummer immer. */
function platzFuerNummern(xs, tage, gewaehlt, abstand) {
  const zeigen = new Set();
  const reihenfolge = [gewaehlt, ...xs.map((_, i) => xs.length - 1 - i)];
  for (const i of reihenfolge) {
    if (tage[i].form !== null && [...zeigen].every((j) => Math.abs(xs[j] - xs[i]) >= abstand)) zeigen.add(i);
  }
  return zeigen;
}

/**
 * Verlauf einer Übung auf echter Zeitachse.
 * felder: [{ name, werte, kleinster }], eins oder zwei übereinander, jedes mit eigener Skala.
 * tage:   [{ zeit, form }]
 */
export function verlaufGraph({ felder, tage, name, ansage, beiWahl }) {
  const einzeln = felder.length === 1;
  const achsen = felder.map((f) => achse(f.werte, f.kleinster));
  const links = Math.max(24, ...achsen.flatMap((a) => a.linien.map((n) => zeichenBreite(zahl(n))))) + 6;
  const von = tage[0].zeit;
  const bis = tage[tage.length - 1].zeit;
  const x0 = links + 14;
  const X = (zeit) => (bis === von ? (x0 + RECHTS) / 2 : x0 + ((zeit - von) / (bis - von)) * (RECHTS - x0));
  const xs = tage.map((t) => X(t.zeit));

  const bereiche = einzeln ? [{ oben: 14, unten: 168 }] : [{ oben: 30, unten: 94 }, { oben: 134, unten: 198 }];
  const ende = bereiche[bereiche.length - 1].unten;
  const mitForm = tage.some((t) => t.form !== null);
  const boden = mitForm ? ende + 76 : ende;
  const hoehe = boden + 32;

  const abstaende = xs.slice(1).map((x, i) => x - xs[i]);
  const eng = abstaende.length ? Math.min(...abstaende) : BREITE;
  const balken = Math.min(14, Math.max(2, eng - 2));
  const radius = tage.length > 60 ? 0 : tage.length > 25 ? 3 : 4;

  const mitJahr = new Date(von).getFullYear() !== new Date(bis).getFullYear();
  const datum = (zeit) => datumKurz(zeit, mitJahr);
  const marken = bis === von ? [{ x: xs[0], anker: 'middle', text: datum(von) }] : [{ x: links, anker: 'start', text: datum(von) }];
  if (bis !== von) {
    const platz = mitJahr ? 84 : 66;
    for (const m of monatsanfaenge(von, bis)) {
      if (X(m) - marken[marken.length - 1].x > platz && RECHTS - X(m) > platz) marken.push({ x: X(m), anker: 'middle', text: datum(m) });
    }
    marken.push({ x: BREITE, anker: 'end', text: datum(bis) });
  }

  return waehlbar({
    hoehe, name, xs, ansage, beiWahl,
    zeichne: (g) => {
      const nummern = platzFuerNummern(xs, tage, g, 17);
      const formHoehe = (i) => (tage[i].form ?? 0) * FORM_PRO_PUNKT;
      return [
        felder.map((f, n) => {
          const { oben, unten } = bereiche[n];
          const a = achsen[n];
          const Y = (wert) => unten - ((wert - a.von) / (a.bis - a.von)) * (unten - oben);
          return [
            !einzeln && schrift(0, oben - 14, f.name, 'start', 'g-titel'),
            a.linien.map((wert) => [linie('g-linie', links, Y(wert), BREITE, Y(wert)), schrift(0, Y(wert) + 4, zahl(wert))]),
            linie('g-wahl', xs[g], Y(f.werte[g]), xs[g], n < felder.length - 1 || !mitForm ? unten : boden - formHoehe(g) - (tage[g].form === null ? 0 : 20)),
            s('path', { class: 'g-kurve', d: 'M' + f.werte.map((wert, i) => `${xs[i].toFixed(1)} ${Y(wert).toFixed(1)}`).join('L') }),
            radius > 0 && f.werte.map((wert, i) => i !== g && s('circle', { class: 'g-punkt', cx: xs[i], cy: Y(wert), r: radius })),
            s('circle', { class: 'g-punkt gewaehlt', cx: xs[g], cy: Y(f.werte[g]), r: 7 }),
          ];
        }),
        mitForm && [
          schrift(0, ende + 28, 'Form'),
          linie('g-boden', links, boden, BREITE, boden),
          tage.map((t, i) => t.form !== null && [
            s('rect', { class: 'g-form' + (i === g ? ' gewaehlt' : ''), x: xs[i] - balken / 2, y: boden - formHoehe(i), width: balken, height: formHoehe(i), rx: Math.min(2, balken / 3) }),
            nummern.has(i) && schrift(xs[i], boden - formHoehe(i) - 5, String(t.form), 'middle', 'g-nummer'),
          ]),
        ],
        marken.map((m) => schrift(m.x, boden + 22, m.text, m.anker)),
      ];
    },
  });
}

/** Tagesleistung in Prozent und darunter die Form. Jedes Training ist gleich breit. tage: [{ zeit, art, leistung, form }] */
export function leistungGraph({ tage, name, ansage, beiWahl }) {
  const a = achse([0, ...tage.map((t) => t.leistung)], 1);
  const text = (wert) => mitVorzeichen(wert) + ' %';
  const links = Math.max(...a.linien.map((n) => zeichenBreite(text(n)))) + 2;
  const platz = Math.min(60, (BREITE - links) / tage.length);
  const xs = tage.map((_, i) => links + platz * (i + 0.5));
  const oben = 28;
  const unten = 166;
  const boden = 268;
  const Y = (wert) => unten - ((wert - a.von) / (a.bis - a.von)) * (unten - oben);
  const mitJahr = new Date(tage[0].zeit).getFullYear() !== new Date(tage[tage.length - 1].zeit).getFullYear();
  const ende = links + platz * tage.length;

  return waehlbar({
    hoehe: 298, name, xs, ansage, beiWahl,
    zeichne: (g) => [
      schrift(0, 14, 'Leistung', 'start', 'g-titel'),
      a.linien.map((wert) => [linie(wert === 0 ? 'g-boden' : 'g-linie', links, Y(wert), BREITE, Y(wert)), schrift(0, Y(wert) + 4, text(wert))]),
      tage.map((t, i) => s('rect', {
        class: `g-balken thema-${t.art}${i === g ? ' gewaehlt' : ''}`, x: xs[i] - 8, y: Math.min(Y(0), Y(t.leistung)),
        width: 16, height: Math.max(2, Math.abs(Y(t.leistung) - Y(0))), rx: 2,
      })),
      schrift(0, 200, 'Form', 'start', 'g-titel'),
      linie('g-boden', links, boden, BREITE, boden),
      tage.map((t, i) => t.form !== null && [
        s('rect', { class: 'g-form' + (i === g ? ' gewaehlt' : ''), x: xs[i] - 8, y: boden - t.form * 5, width: 16, height: t.form * 5, rx: 2 }),
        schrift(xs[i], boden - t.form * 5 - 5, String(t.form), 'middle', 'g-nummer'),
      ]),
      schrift(links, 290, datumKurz(tage[0].zeit, mitJahr)),
      tage.length > 1 && ende - links > 110 && schrift(ende, 290, datumKurz(tage[tage.length - 1].zeit, mitJahr), 'end'),
    ],
  });
}
