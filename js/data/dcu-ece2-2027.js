/* DCU ECE2 (Electronic & Computer Engineering, Year 2), Semester 2, 2026/27.
   ------------------------------------------------------------------
   Published data, copied on 25 December 2026 from:
     Classes, rooms, weeks, staff   https://mytimetable.dcu.ie (Programmes of study > ECE2, guest view)
     EEN1017 contents and marks     https://modspec.dcu.ie (2026/27 module specification)
     EEG1010 and EEN1019 credits    https://www.dcu.ie/sites/default/files/inline-files/ecsax_2.pdf (no year stated)
     Term dates                     js/data/dcu-calendar.js
   NOT copied yet: specifications for the other five modules, because the site could not be reached.
   Their credits (three modules), topics and marks are left empty and flagged. Do not fill them in by guessing.
   DCU says this timetable can change until three weeks into the semester, so re-check it before each release.
   `effort` values and pre-lab / tutorial prep times are TimeStable's planning estimates, not DCU data. */
(() => {
  const TS = window.TS;
  const calendar = TS.dcuCalendar.semesters.find((s) => s.label === 'Semester 2');

  /* MyTimetable numbers weeks through the whole year: 19 is the first week of Semester 2 and 25 is reading week.
     Weeks below are written as DCU shows them, then converted to teaching weeks 1 to 12. */
  const weeks = (spec) => spec.split(',').flatMap((part) => {
    const [a, b] = part.trim().split('-').map(Number);
    return Array.from({ length: (b || a) - a + 1 }, (_, i) => a + i);
  }).map((w) => {
    if (w < 19 || w > 31 || w === 25) throw new Error('Week ' + w + ' is not a Semester 2 teaching week');
    return w < 25 ? w - 18 : w - 19;
  });
  const MISSING = 'The module specification hasn\u2019t been copied yet, so topics, coursework and exam marks are missing. Add deadlines in Tasks as you get them.';
  const NO_CREDITS = MISSING + ' Credits aren\u2019t confirmed either, so planning assumes 5.';
  const TEST_FLAG = 'DCU\u2019s timetable lists this class test, but its marks aren\u2019t confirmed.';

  const modules = [
    {
      code: 'EEG1010', name: 'Engineering Mathematics IV', ects: 5, lecturer: 'P. Anandarajah', hue: 85, page: 'partial', pageNote: MISSING,
      topics: [], tutorialPrep: 30,
      assessments: [
        { id: 'EEG1010-T1', title: 'Class test 1', kind: 'quiz', taskType: 'problems', week: 6, day: 3, time: '10:00', weight: null, effort: 3, flag: TEST_FLAG },
        { id: 'EEG1010-T2', title: 'Class test 2', kind: 'quiz', taskType: 'problems', week: 8, day: 3, time: '10:00', weight: null, effort: 3, flag: TEST_FLAG },
        { id: 'EEG1010-T3', title: 'Class test 3', kind: 'quiz', taskType: 'problems', week: 12, day: 3, time: '10:00', weight: null, effort: 3, flag: TEST_FLAG },
      ],
    },
    {
      code: 'EEN1016', name: 'Digital & Analogue Electronics II', ects: null, lecturer: 'L. Meany', hue: 28, page: 'partial', pageNote: NO_CREDITS,
      topics: [], lab: { prelab: 45, report: 0 }, tutorialPrep: 30, assessments: [],
    },
    {
      code: 'EEN1017', name: 'Embedded Systems', ects: 5, lecturer: 'Robert Sadleir', hue: 205, page: 'read',
      topics: ['Introduction to embedded systems', 'Introduction to microcontrollers', 'The PIC16F84A microcontroller', 'Addressing modes and the instruction set', 'Programming examples', 'Subroutines', 'Interrupts', 'High-level language'],
      lab: { prelab: 30, report: 0 },
      assessments: [
        ['Introduction to the MPLAB Integrated Development Environment', 2], ['Instructions and Addressing Modes', 4], ['Programming Exercises', 6],
        ['Subroutines', 8], ['Interrupts and High-level Programming', 10],
      ].map(([title, week], i) => ({ id: 'EEN1017-L' + (i + 1), title: 'Lab portfolio: ' + title, kind: 'lab-report', taskType: 'labreport', week, weight: 5, effort: 2 }))
        .concat({ id: 'EEN1017-EX', title: 'End-of-semester exam', kind: 'exam', weight: 75 }),
    },
    {
      code: 'EEN1019', name: 'Operating Systems', ects: 5, lecturer: 'R. Sadleir', hue: 250, page: 'partial', pageNote: MISSING,
      topics: [], assessments: [],
    },
    {
      code: 'EEN1092', name: 'Algorithms & AI Bot Project', ects: null, lecturer: 'C. McArdle', hue: 345, page: 'partial', pageNote: NO_CREDITS,
      topics: [], assessments: [],
    },
    {
      code: 'PHY1034', name: 'Electromagnetism', ects: null, lecturer: 'T. Gans, S. Kelly', hue: 150, page: 'partial', pageNote: NO_CREDITS,
      topics: [], assessments: [],
    },
  ].map((m) => ({
    ...m, official: true,
    resources: [{ title: m.code + ' module specification', kind: 'page', status: m.page, url: 'https://modspec.dcu.ie/registry/module_contents_akari.php?function=2&subcode=' + m.code }],
  }));

  const c = (activity, kind, day, start, end, room, w) => ({ module: activity.slice(0, 7), activity, kind, day, start, end, room, weeks: weeks(w) });
  const ALL = '19-24,26-31';

  const classes = [
    // Monday
    c('EEN1016[2]OC/P1/01', 'lab', 0, '10:00', '13:00', 'SG16', '21,23,28-29,31'),
    c('EEN1016[2]OC/P2/01', 'lab', 0, '10:00', '13:00', 'S143', '26'),
    c('EEN1016[2]OC/L1/01', 'lecture', 0, '11:00', '12:00', 'Q218', '19-20'),
    c('EEN1016[2]OC/T1/01', 'tutorial', 0, '12:00', '13:00', 'Q218', '19-20'),
    c('EEG1010[2]OC/L1/01', 'lecture', 0, '14:00', '15:00', 'HG20', ALL),
    c('EEN1016[2]OC/L2/01', 'lecture', 0, '15:00', '16:00', 'CG12', '19-21,23-24,26-29,31'),
    // Tuesday
    c('PHY1034[2]OC/L2/01', 'lecture', 1, '09:00', '10:00', 'HG20', '19-24'),
    c('PHY1034[2]OC/L1/02', 'lecture', 1, '09:00', '10:00', 'FTG09', '26-31'),
    c('PHY1034[2]OC/L1/01', 'lecture', 1, '10:00', '11:00', 'Q121', '19-24'),
    c('PHY1034[2]OC/L2/02', 'lecture', 1, '10:00', '11:00', 'FTG09', '26-31'),
    c('EEN1017[2]OC/L1/01', 'lecture', 1, '11:00', '13:00', 'XG22', ALL),
    c('EEG1010[2]OC/L2/01', 'lecture', 1, '13:00', '14:00', 'HG20', ALL),
    c('EEN1019[2]OC/L1/01', 'lecture', 1, '15:00', '17:00', 'CG86', ALL),
    c('EEN1017[2]OC/T1/01', 'tutorial', 1, '17:00', '18:00', 'S144, S143', ALL),
    // Wednesday
    c('EEN1016[2]OC/L3/01', 'lecture', 2, '10:00', '11:00', 'C115', '19'),
    c('PHY1034[2]OC/T1/02', 'tutorial', 2, '10:00', '11:00', 'QG15', '26-31'),
    c('EEN1092[2]OC/L1/01', 'lecture', 2, '11:00', '12:00', 'X201', ALL),
    c('EEN1092[2]OC/P1/02', 'lab', 2, '12:00', '16:00', 'SG16', '26-31'),
    c('PHY1034[2]OC/T1/01', 'tutorial', 2, '15:00', '16:00', 'QG21', '19-24'),
    // Thursday
    c('EEN1092[2]OC/P1/01', 'lab', 3, '10:00', '11:00', 'SG16', '21-23'),
    c('EEG1010[2]OC/E2/01', 'test', 3, '10:00', '11:00', 'SG15, S210, S144, S143', '24,27,31'),
    c('EEN1017[2]OC/P1/01', 'lab', 3, '11:00', '13:00', 'S143, S144', '21,23,26,28,30'),
    c('EEN1016[2]OC/L1/01', 'lecture', 3, '15:00', '16:00', 'CG04', '19-23,26-31'),
    c('EEN1016[2]OC/L1/01', 'lecture', 3, '15:00', '16:00', 'HG17', '24'),
    c('EEN1016[2]OC/T1/02', 'tutorial', 3, '16:00', '17:00', 'CG04', '19-23,26-31'),
    c('EEN1016[2]OC/T1/02', 'tutorial', 3, '16:00', '17:00', 'HG17', '24'),
    // Friday
    c('EEG1010[2]OC/L3/01', 'lecture', 4, '09:00', '10:00', 'SA101', ALL),
    c('EEG1010[2]OC/T2/01', 'tutorial', 4, '10:00', '11:00', 'HG20', ALL),
    c('EEN1092[2]OC/P1/03', 'lab', 4, '12:00', '13:00', 'S143', '19-20'),
    c('EEN1092[2]OC/P1/04', 'lab', 4, '12:00', '14:00', 'S143', '22,24'),
    c('EEN1019[2]OC/L1/02', 'lecture', 4, '12:00', '13:00', 'SG15', '27-28,30'),
    c('EEN1092[2]OC/L1/02', 'lecture', 4, '14:00', '16:00', 'X130', '19-24'),
    c('EEN1019[2]OC/T1/01', 'tutorial', 4, '16:00', '17:00', 'S210', ALL),
  ];

  TS.dcuEce2Sem2 = {
    label: calendar.label,
    retrieved: '25 Dec 2026',
    sourceLabel: 'DCU MyTimetable, ECE2, copied 25 Dec 2026',
    calendar,
    modules,
    classes,
    flags: [
      { type: 'info', id: 'closed-days', message: 'MyTimetable lists classes on 1 February, 17 March, 26 March and 29 March, but DCU is closed on those days. They\u2019re left out of your week.' },
      { type: 'info', id: 'een1017-weeks', message: 'EEN1017 portfolio parts are due in weeks 2, 4, 6, 8 and 10 in the module specification, but the labs are timetabled in teaching weeks 3, 5, 7, 9 and 11. Check the dates with your lecturer.' },
    ],
  };
})();
