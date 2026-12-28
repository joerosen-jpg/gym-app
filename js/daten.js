// Standardübungen und Standardpläne aus dem Bauplan.
// Sie werden nur beim allerersten Start in die Datenbank geschrieben. Danach gilt, was dort steht.

export const STANDARD = {
  inputType: 'weight_reps', // weight_reps, bodyweight_reps, weight_seconds oder check (nur Häkchen)
  weightPerSide: false, //     Gewicht pro Seite
  repsPerSide: false, //       Wiederholungen pro Bein
  plates: false, //            Scheiben-Grafik zeigen
  assistable: false, //        Körpergewicht minus kg möglich (Unterstützung)
  step: 2.5,
  repMin: 6,
  repMax: 12,
  alternatives: [],
  place: 'gym',
};

// Der erste Muskel ist der Hauptmuskel. Nur er zählt bei „Sätze pro Muskel“.
const uebung = (id, name, muscles, mehr = {}) => ({ ...STANDARD, id, name, muscles, ...mehr });

export const UEBUNGEN = [
  // Push
  uebung('bankdruecken_maschine', 'Bankdrücken Maschine', ['Brust', 'Trizeps', 'Schulter'], { weightPerSide: true, plates: true }),
  uebung('schraegbankdruecken', 'Schrägbankdrücken', ['Brust', 'Schulter', 'Trizeps'], { alternatives: ['dips'] }),
  uebung('dips', 'Dips', ['Brust', 'Trizeps'], { inputType: 'bodyweight_reps', assistable: true, alternatives: ['schraegbankdruecken'] }),
  uebung('flys_maschine', 'Flys Maschine', ['Brust']),
  uebung('seitheben_maschine', 'Seitheben Maschine', ['Schulter']),
  uebung('incline_curls', 'Incline Curls', ['Bizeps']),
  uebung('preacher_curls', 'Preacher Curls', ['Bizeps']),
  uebung('cable_pulldowns', 'Cable Pulldowns', ['Bauch']),
  // Pull
  uebung('lat_pulldown', 'Lat Pulldown', ['Rücken', 'Bizeps'], { alternatives: ['klimmzuege'] }),
  uebung('klimmzuege', 'Klimmzüge', ['Rücken', 'Bizeps'], { inputType: 'bodyweight_reps', assistable: true, alternatives: ['lat_pulldown'], place: 'both' }),
  uebung('breites_rudern', 'Breites Rudern', ['Rücken', 'Bizeps'], { alternatives: ['t_bar_row'] }),
  uebung('t_bar_row', 'T-Bar Row', ['Rücken', 'Bizeps'], { alternatives: ['breites_rudern'] }),
  uebung('triceps_pushdowns', 'Triceps Pushdowns', ['Trizeps']),
  uebung('hyperextensions', 'Hyperextensions', ['Unterer Rücken']), // nur das Gewicht zählt, nicht der Körper
  // Beine
  uebung('peterson_step_ups', 'Peterson Step-ups', ['Quadrizeps'], { repsPerSide: true }),
  uebung('beinstrecker_halten', 'Beinstrecker isometrisch halten', ['Quadrizeps'], { inputType: 'weight_seconds' }),
  uebung('pendulum_squat', 'Pendulum Squat', ['Quadrizeps', 'Gesäß']),
  uebung('hueftbeuger_rows', 'Hüftbeuger-Rows mit Kettlebell', ['Hüftbeuger'], { repsPerSide: true }),
  // Zuhause
  uebung('push_ups', 'Push-ups', ['Brust', 'Trizeps'], { inputType: 'bodyweight_reps', place: 'home' }),
  uebung('incline_push_ups', 'Incline Push-ups', ['Brust', 'Trizeps'], { inputType: 'bodyweight_reps', place: 'home' }),
  uebung('diamond_push_ups', 'Diamond Push-ups', ['Trizeps', 'Brust'], { inputType: 'bodyweight_reps', place: 'home' }),
  uebung('seitheben_hanteln', 'Seitheben Hanteln', ['Schulter'], { place: 'home' }),
  uebung('mobility', 'Mobility', [], { inputType: 'check', place: 'home' }),
  uebung('dehnen', 'Dehnen', [], { inputType: 'check', place: 'home' }),
];

const liste = (...eintraege) => eintraege.map(([exerciseId, sets], order) => ({ exerciseId, sets, order }));

const PUSH = [
  ['bankdruecken_maschine', 2],
  ['schraegbankdruecken', 1],
  ['flys_maschine', 2],
  ['seitheben_maschine', 2],
  ['incline_curls', 2],
  ['preacher_curls', 2],
  ['cable_pulldowns', 2],
];
const PULL = [
  ['lat_pulldown', 3],
  ['breites_rudern', 3],
  ['triceps_pushdowns', 4],
  ['hyperextensions', 3],
];

export const PLAENE = [
  { id: 'push', items: liste(...PUSH) },
  { id: 'pull', items: liste(...PULL) },
  { id: 'push_full', items: liste(...PUSH, ['peterson_step_ups', 2], ['beinstrecker_halten', 2]) },
  { id: 'pull_full', items: liste(...PULL, ['pendulum_squat', 2], ['hueftbeuger_rows', 2]) },
  {
    id: 'home',
    items: liste(
      ['push_ups', 0], ['incline_push_ups', 0], ['diamond_push_ups', 0], ['seitheben_hanteln', 0],
      ['klimmzuege', 0], ['mobility', 0], ['dehnen', 0],
    ),
  },
];

export const MUSKELN = [
  'Brust', 'Rücken', 'Unterer Rücken', 'Schulter', 'Bizeps', 'Trizeps', 'Unterarme', 'Bauch',
  'Quadrizeps', 'Beinbeuger', 'Gesäß', 'Hüftbeuger', 'Waden',
];

export const PLAN_NAMEN = {
  push: 'Push',
  pull: 'Pull',
  push_full: 'Push Fullbody',
  pull_full: 'Pull Fullbody',
  home: 'Zuhause',
};
