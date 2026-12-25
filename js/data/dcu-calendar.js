/* DCU semester dates, 2026/27.
   ------------------------------------------------------------------
   Copied on 25 December 2026 from https://www.dcu.ie/registry/academic-calendar-202627
   DCU can change its calendar, so re-check it before each release. */
(() => {
  const TS = window.TS;
  const T = TS.time;
  const day = (y, m, d) => new Date(y, m - 1, d).getTime();

  const semesters = [
    {
      label: 'Semester 1', week1Start: day(2026, 9, 7), teachingWeeks: 12,
      examWindow: { start: day(2026, 12, 7), end: day(2026, 12, 19) },
    },
    {
      // Teaching runs Mon 11 Jan to Sat 10 Apr: 13 calendar weeks, one of them reading week.
      label: 'Semester 2', week1Start: day(2027, 1, 11), teachingWeeks: 12,
      breakWeeks: ['2027-02-22'],
      closedDays: ['2027-02-01', '2027-03-17', '2027-03-26', '2027-03-29'],
      examWindow: { start: day(2027, 4, 19), end: day(2027, 5, 1) },
    },
  ];

  TS.dcuCalendar = {
    sourceLabel: 'DCU academic calendar 2026/27, copied 25 Dec 2026',
    semesters,
    /** The semester a date belongs to: the current one, or the next one once exams are over. Null after the last. */
    semesterOn(now) { return semesters.find((s) => now < T.addDays(s.examWindow.end, 1)) || null; },
    /** Dates only, for files and manual entry. Exams are left out because those sources have no exam data to plan from. */
    datesFor(now) {
      const s = this.semesterOn(now);
      if (!s) return null;
      const { examWindow, ...dates } = s;
      return { ...dates, dated: true };
    },
  };
})();
