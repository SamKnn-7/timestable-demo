/* Engine tests. Run by opening tests.html. Pure functions only; never touches saved app data. */
(() => {
  const TS = window.TS;
  const T = TS.time;
  const E = TS.engine;
  const M = TS.model;
  const results = [];
  const test = (name, fn) => { try { fn(); results.push({ name, ok: true }); } catch (e) { results.push({ name, ok: false, msg: e.message }); } };
  const ok = (cond, msg) => { if (!cond) throw new Error(msg || 'assertion failed'); };
  const eq = (a, b, msg) => { if (a !== b) throw new Error((msg || 'expected equal') + ': ' + JSON.stringify(a) + ' !== ' + JSON.stringify(b)); };

  /* A fixed "now": Tuesday 17 Nov 2026, 10:00 local (independent of when tests run). */
  const NOW = new Date(2026, 10, 17, 10, 0).getTime();
  const WS = T.weekStart(NOW);

  function baseState(extra = {}) {
    return {
      semester: { label: 'Semester 1', week1Start: T.addDays(WS, -8 * 7), teachingWeeks: 12 },
      prefs: { ...E.DEFAULT_PREFS },
      modules: [
        { id: 'EEN1022', code: 'EEN1022', name: 'Digital & Analogue Electronics I', ects: 5, hue: 28, difficulty: 2, confidence: 2, topics: ['A', 'B'], lab: { prelab: 60, report: 120, reportDueDays: 7, reportDueTime: '17:00', title: 'Lab 5: Counters' }, tutorialPrep: 30 },
        { id: 'EEN1091', code: 'EEN1091', name: 'C/C++ Programming for Engineers', ects: 5, hue: 300, difficulty: 2, confidence: 2, topics: ['X'], tutorialPrep: 0 },
      ],
      classes: [
        { id: 'c1', moduleId: 'EEN1022', kind: 'lecture', day: 0, start: '10:00', end: '11:00', weeks: 'all' },
        { id: 'c2', moduleId: 'EEN1022', kind: 'lab', day: 3, start: '14:00', end: '17:00', weeks: 'odd' },
        { id: 'c3', moduleId: 'EEN1091', kind: 'lecture', day: 1, start: '14:00', end: '16:00', weeks: 'all' },
        { id: 'c4', moduleId: 'EEN1022', kind: 'tutorial', day: 2, start: '11:00', end: '12:00', weeks: 'all' },
      ],
      assessments: [
        { id: 'A2', moduleId: 'EEN1091', title: 'Assignment 2', kind: 'assignment', taskType: 'programming', weight: 20, due: T.at(T.addDays(WS, 7), '17:00'), effortHours: 6, status: 'open' },
      ],
      commitments: [{ id: 'job', title: 'Job', kind: 'work', days: [5], start: '10:00', end: '16:00' }],
      exceptions: [], blocks: [], tasks: [], sessions: [],
      ...extra,
    };
  }
  const commit = (st, plan) => ({ ...st, tasks: plan.tasks, sessions: plan.sessions });

  /* ---------- time ---------- */
  const d27 = (m, d, hhmm = '00:00') => T.at(new Date(2027, m - 1, d).getTime(), hhmm);
  test('weekStart returns the Monday at 00:00', () => { const d = new Date(WS); eq(d.getDay(), 1); eq(d.getHours(), 0); });
  test('addDays keeps wall-clock time across the October DST change', () => {
    const before = T.at(new Date(2026, 9, 24).getTime(), '10:00');
    const after = T.addDays(before, 2);
    eq(new Date(after).getHours(), 10); eq(new Date(after).getDate(), 26);
  });
  test('teaching week of NOW is 9', () => eq(M.teachingWeek(baseState().semester, NOW), 9));
  test('roundUp lands on the 15-minute grid', () => { const t = T.roundUp(new Date(2026, 10, 17, 10, 7, 30).getTime(), 15); eq(T.hm(t), '10:15'); });
  test('roundUp near midnight rolls to the next day', () => { const t = T.roundUp(new Date(2026, 10, 17, 23, 55).getTime(), 15); eq(T.dateKey(t), '2026-11-18'); eq(T.hm(t), '00:00'); });
  test('a store holding Undo functions (toasts) can be updated again', () => {
    const s = TS.createStore([], { clone: false });
    s.set((l) => [...l, { id: 1, action: { run: () => 1 } }]);
    s.set((l) => [...l, { id: 2 }]);
    eq(s.get().length, 2); eq(s.get()[0].action.run(), 1);
  });

  /* ---------- chunking ---------- */
  test('chunkSizes sums to the total and stays near the session length', () => {
    for (const [total, len] of [[480, 50], [130, 50], [60, 50], [45, 25], [600, 90]]) {
      const c = E.chunkSizes(total, len);
      eq(TS.sum(c), total, 'sum for ' + total);
      ok(c.every((x) => x <= len * 1.3 + 5 && x >= 15), 'sizes ' + c.join(','));
    }
  });

  /* ---------- occurrences ---------- */
  test('alternate-week labs only appear in matching teaching weeks', () => {
    const st = baseState();
    const occ = M.expandFixed(st, WS, T.addDays(WS, 14)).filter((o) => o.kind === 'lab');
    eq(occ.length, 1, 'one lab in two weeks');
    eq(M.teachingWeek(st.semester, occ[0].start) % 2, 1);
  });
  test('a cancelled occurrence is flagged, not removed', () => {
    const st = baseState();
    const lab = M.expandFixed(st, WS, T.addDays(WS, 7)).find((o) => o.kind === 'lab');
    const st2 = { ...st, exceptions: [{ key: lab.key, type: 'cancel' }] };
    const again = M.expandFixed(st2, WS, T.addDays(WS, 7)).find((o) => o.key === lab.key);
    ok(again && again.cancelled);
  });

  /* ---------- scheduling constraints ---------- */
  const st0 = baseState();
  const plan0 = E.buildPlan(st0, NOW);
  const fixed0 = M.expandFixed(st0, WS, plan0.horizonEnd).filter((o) => !o.cancelled);
  const fut = plan0.sessions.filter((s) => s.status === 'planned');

  test('produces sessions', () => ok(fut.length > 5, 'only ' + fut.length));
  test('no two study sessions overlap', () => {
    const s = fut.slice().sort((a, b) => a.start - b.start);
    for (let i = 1; i < s.length; i++) ok(s[i].start >= s[i - 1].end, 'overlap at ' + T.fmtDate(s[i].start) + ' ' + T.hm(s[i].start));
  });
  test('no session overlaps a class, shift or commitment', () => {
    for (const s of fut) { const c = fixed0.find((o) => T.overlap(s.start, s.end, o.start, o.end)); ok(!c, s.title + ' clashes with ' + (c && c.title)); }
  });
  test('sessions stay inside the study window', () => {
    for (const s of fut) { ok(T.minOfDay(s.start) >= T.toMin(st0.prefs.dayStart), 'starts early'); ok((T.minOfDay(s.end) || 1440) <= T.toMin(st0.prefs.dayEnd), 'ends late ' + T.hm(s.end)); }
  });
  test('nothing is planned in the past', () => { for (const s of fut) ok(s.start >= NOW, 'past session'); });
  test('every session finishes before its deadline', () => {
    for (const s of fut) { const t = plan0.tasks.find((x) => x.id === s.taskId); if (t.due && !t.partial) ok(s.end <= t.due, s.title + ' after due'); }
  });
  test('pre-lab work is finished before the lab starts', () => {
    const pre = fut.filter((s) => s.type === 'prelab');
    ok(pre.length > 0, 'no pre-lab sessions');
    for (const s of pre) { const t = plan0.tasks.find((x) => x.id === s.taskId); ok(s.end <= t.anchorStart, 'pre-lab after lab'); }
  });
  test('lab reports start only after the lab ends', () => {
    for (const s of fut.filter((x) => x.type === 'labreport')) { const t = plan0.tasks.find((x) => x.id === s.taskId); ok(s.start >= t.earliest, 'report before lab'); }
  });
  test('a big assignment is split across several days', () => {
    const a = fut.filter((s) => s.taskId === 'assess:A2');
    ok(a.length >= 4, 'sessions ' + a.length);
    ok(new Set(a.map((s) => T.dateKey(s.start))).size >= 3, 'days ' + new Set(a.map((s) => T.dateKey(s.start))).size);
  });
  test('daily study never exceeds the daily limit', () => {
    const byDay = new Map();
    for (const s of fut) byDay.set(T.dateKey(s.start), (byDay.get(T.dateKey(s.start)) || 0) + (s.end - s.start) / T.MIN);
    for (const [d, m] of byDay) { const we = T.weekday(new Date(d + 'T12:00').getTime()) >= 5; ok(m <= st0.prefs.maxStudyMin * (we ? 0.5 : 1) + 1, d + ': ' + m); }
  });
  test('planning is deterministic', () => {
    const again = E.buildPlan(baseState(), NOW);
    eq(JSON.stringify(again.sessions.map((s) => [s.taskId, s.start, s.end])), JSON.stringify(plan0.sessions.map((s) => [s.taskId, s.start, s.end])));
  });
  test('fixed commitments are never changed by planning', () => {
    const st = commit(st0, plan0);
    const after = M.expandFixed(st, WS, plan0.horizonEnd).filter((o) => !o.cancelled);
    eq(JSON.stringify(after.map((o) => [o.key, o.start, o.end])), JSON.stringify(fixed0.map((o) => [o.key, o.start, o.end])));
  });

  /* ---------- impossible workloads ---------- */
  test('an impossible deadline is reported, not silently dropped', () => {
    const st = baseState({ assessments: [{ id: 'X', moduleId: 'EEN1091', title: 'Huge', kind: 'assignment', taskType: 'assignment', weight: 50, due: T.at(T.addDays(NOW, 1), '12:00'), effortHours: 20, status: 'open' }] });
    const p = E.buildPlan(st, NOW);
    const u = p.report.unscheduled.find((x) => x.taskId === 'assess:X');
    ok(u && u.minutes > 0, 'not reported');
    const placed = TS.sum(p.sessions.filter((s) => s.taskId === 'assess:X'), (s) => (s.end - s.start) / T.MIN);
    eq(placed + u.minutes, 1200, 'placed + missing = needed');
    ok(!u.flexible, 'graded deadline must be hard');
    ok(u.reason && u.reason.text.length > 10, 'needs a reason');
  });

  /* ---------- dependencies ---------- */
  test('a dependent task starts after its prerequisite', () => {
    const due = T.at(T.addDays(WS, 6), '17:00');
    const st = baseState({ assessments: [], tasks: [
      { id: 'user:a', source: 'user', moduleId: 'EEN1091', type: 'assignment', title: 'Design', estimate: 120, done: 0, status: 'open', due, earliest: NOW, dependsOn: [] },
      { id: 'user:b', source: 'user', moduleId: 'EEN1091', type: 'assignment', title: 'Build', estimate: 120, done: 0, status: 'open', due, earliest: NOW, dependsOn: ['user:a'] },
    ] });
    const p = E.buildPlan(st, NOW);
    const aEnd = Math.max(...p.sessions.filter((s) => s.taskId === 'user:a').map((s) => s.end));
    const bStart = Math.min(...p.sessions.filter((s) => s.taskId === 'user:b').map((s) => s.start));
    ok(isFinite(aEnd) && isFinite(bStart), 'both placed');
    ok(bStart >= aEnd, 'Build before Design');
  });

  /* ---------- adaptive replanning ---------- */
  test('cancelling a lecture only touches work tied to that module’s lectures (minimal replan)', () => {
    const st = commit(st0, plan0);
    const lec = M.expandFixed(st, NOW, T.addDays(NOW, 7)).find((o) => o.kind === 'lecture' && o.start > NOW);
    const st2 = { ...st, exceptions: [{ key: lec.key, type: 'cancel' }] };
    const p = E.buildPlan(st2, NOW, { mode: 'minimal' });
    const changes = E.diffPlans(st.sessions, p.sessions, NOW).changes;
    ok(changes.every((c) => c.taskId.startsWith('review:' + lec.moduleId)), 'unrelated sessions moved: ' + changes.map((c) => c.title).join(', '));
  });
  test('cancelling a tutorial with nothing tied to it moves nothing', () => {
    const st = commit(st0, plan0);
    const tut = M.expandFixed(st, T.addDays(WS, 7), T.addDays(WS, 14)).find((o) => o.kind === 'tutorial');
    const st2 = { ...st, exceptions: [{ key: tut.key, type: 'cancel' }] };
    const p = E.buildPlan(st2, NOW, { mode: 'minimal' });
    const changes = E.diffPlans(st.sessions, p.sessions, NOW).changes;
    ok(changes.every((c) => c.taskId === 'tut:' + tut.key), 'unrelated sessions moved: ' + changes.map((c) => c.title).join(', '));
  });
  test('moving a lab earlier moves its pre-lab before the new time', () => {
    const st = commit(st0, plan0);
    const lab = M.expandFixed(st, NOW, T.addDays(NOW, 10)).find((o) => o.kind === 'lab' && o.start > NOW);
    const newStart = T.at(T.addDays(T.dayStart(lab.start), -1), '16:00');
    const st2 = { ...st, exceptions: [{ key: lab.key, type: 'move', start: newStart, end: newStart + 3 * T.HOUR }] };
    const p = E.buildPlan(st2, NOW, { mode: 'minimal' });
    const pre = p.sessions.filter((s) => s.taskId === 'prelab:' + lab.key && s.status === 'planned');
    ok(pre.length > 0, 'pre-lab dropped');
    for (const s of pre) ok(s.end <= newStart, 'pre-lab ' + T.fmtDate(s.start) + ' ' + T.hm(s.end) + ' after moved lab');
    for (const s of p.sessions.filter((x) => x.status === 'planned' && x.start >= NOW)) ok(!T.overlap(s.start, s.end, newStart, newStart + 3 * T.HOUR), 'session on top of moved lab');
  });
  test('pinned sessions stay where the student put them', () => {
    const st = commit(st0, plan0);
    const target = st.sessions.find((s) => s.status === 'planned' && s.start > NOW + T.DAY);
    const sessions = st.sessions.map((s) => (s.id === target.id ? { ...s, pinned: true } : s));
    const p = E.buildPlan({ ...st, sessions }, NOW, { mode: 'full' });
    const kept = p.sessions.find((s) => s.id === target.id);
    ok(kept && kept.start === target.start && kept.end === target.end, 'pinned session moved');
  });
  test('a missed session’s work is planned again', () => {
    const st = commit(st0, plan0);
    const target = st.sessions.find((s) => s.taskId === 'assess:A2' && s.status === 'planned');
    const sessions = st.sessions.map((s) => (s.id === target.id ? { ...s, status: 'missed' } : s));
    const p = E.buildPlan({ ...st, sessions }, NOW, { mode: 'minimal' });
    const plannedA2 = TS.sum(p.sessions.filter((s) => s.taskId === 'assess:A2' && s.status === 'planned'), (s) => (s.end - s.start) / T.MIN);
    const before = TS.sum(st.sessions.filter((s) => s.taskId === 'assess:A2' && s.status === 'planned'), (s) => (s.end - s.start) / T.MIN);
    eq(plannedA2, before, 'same amount of work still planned');
    ok(!p.sessions.some((s) => s.id === target.id && s.status === 'planned'), 'missed session resurrected');
  });
  test('completing a session does not complete the task', () => {
    const st = commit(st0, plan0);
    const target = st.sessions.find((s) => s.taskId === 'assess:A2');
    const tasks = st.tasks.map((t) => (t.id === 'assess:A2' ? { ...t, done: (target.end - target.start) / T.MIN } : t));
    const p = E.buildPlan({ ...st, tasks, sessions: st.sessions.map((s) => (s.id === target.id ? { ...s, status: 'done' } : s)) }, NOW, { mode: 'minimal' });
    eq(p.tasks.find((t) => t.id === 'assess:A2').status, 'open');
  });
  test('manual moves onto a class are refused', () => {
    const st = commit(st0, plan0);
    const s = st.sessions.find((x) => x.status === 'planned');
    const lec = M.expandFixed(st, NOW, T.addDays(NOW, 7)).find((o) => o.kind === 'lecture' && o.start > NOW);
    const r = E.checkMove(st, s, lec.start, lec.start + (s.end - s.start), NOW);
    ok(!r.ok && /overlaps/.test(r.error));
  });

  /* ---------- import ---------- */
  test('ICS parsing: weekly classes, alternate weeks and missing codes', () => {
    const ics = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'DTSTART:20260921T090000', 'DTEND:20260921T100000', 'RRULE:FREQ=WEEKLY', 'SUMMARY:CA116 Lecture - Programming', 'LOCATION:L128', 'END:VEVENT',
      'BEGIN:VEVENT', 'DTSTART:20260924T100000', 'DTEND:20260924T130000', 'RRULE:FREQ=WEEKLY;INTERVAL=2', 'SUMMARY:EE101 Practical', 'END:VEVENT',
      'BEGIN:VEVENT', 'DTSTART:20260925T140000', 'DTEND:20260925T150000', 'SUMMARY:Peer mentoring', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    const ev = TS.ics.parseICS(ics);
    eq(ev.length, 3);
    const imp = TS.ics.toImport(ev, NOW);
    const lec = imp.classes.find((c) => c.module === 'CA116');
    eq(lec.day, 0); eq(lec.start, '09:00'); eq(lec.kind, 'lecture');
    const lab = imp.classes.find((c) => c.module === 'EE101');
    eq(lab.kind, 'lab'); eq(lab.weeks, 'odd');
    ok(imp.classes.some((c) => c.module === 'MISC' && c.unsure), 'uncoded event is asked about');
  });
  /* Moodle writes a deadline as an event with the same start and end, in UTC, with the course in CATEGORIES. */
  const moodleEvent = (o) => ['BEGIN:VEVENT', 'UID:' + (o.uid || '1@loop.dcu.ie'), 'SUMMARY:' + (o.title || 'Assignment 1 is due'), 'DESCRIPTION:' + (o.description || ''), 'CLASS:PUBLIC',
    'DTSTART:' + o.at, 'DTEND:' + (o.end || o.at), ...(o.category === undefined ? ['CATEGORIES:EEN1017'] : o.category ? ['CATEGORIES:' + o.category] : []), 'END:VEVENT'].join('\r\n');
  const moodle = (...events) => ['BEGIN:VCALENDAR', 'METHOD:PUBLISH', 'VERSION:2.0', ...events.map(moodleEvent), 'END:VCALENDAR', ''].join('\r\n');
  const JAN13 = new Date(2027, 0, 13, 10).getTime();
  const readFile = (text) => TS.ics.toImport(TS.ics.parseICS(text), JAN13, { semester: TS.dcuCalendar.datesFor(JAN13) });
  test('A Moodle deadline imports with its date, module and teaching week', () => {
    const imp = readFile(moodle({ at: '20270212T235900Z' }));
    eq(imp.assessments.length, 1); eq(imp.classes.length, 0, 'not a class');
    const a = imp.assessments[0];
    eq(T.fmtDate(a.due) + ' ' + T.hm(a.due), 'Fri 12 Feb 23:59'); eq(a.moduleId, 'EEN1017');
    eq(M.teachingWeek(imp.semester, a.due), 5); eq(imp.modules[0].code, 'EEN1017');
  });
  test('UTC deadlines show Irish time after the clocks change', () => {
    const due = readFile(moodle({ at: '20270402T225900Z' })).assessments[0].due;
    eq(T.fmtDate(due) + ' ' + T.hm(due), 'Fri 2 Apr 23:59');
  });
  test('Times in another time zone are converted to Irish time', () => {
    const at = (line) => T.hm(TS.ics.parseICS(['BEGIN:VCALENDAR', 'BEGIN:VEVENT', line, 'SUMMARY:x', 'END:VEVENT', 'END:VCALENDAR'].join('\n'))[0].start);
    eq(at('DTSTART;TZID=America/New_York:20270212T100000'), '15:00');
    eq(at('DTSTART;TZID="Europe/Dublin":20270402T090000'), '09:00');
    eq(at('DTSTART;TZID=Made Up Time:20270402T090000'), '09:00', 'unknown zone is read as written');
  });
  test('The module code is found in the category or the description', () => {
    const code = (o) => readFile(moodle({ at: '20270212T235900Z', ...o })).assessments[0].moduleId;
    eq(code({ category: '2027_EEN1017[2]' }), 'EEN1017', 'category');
    eq(code({ category: '', description: 'Submit the EEN1019 report' }), 'EEN1019', 'description');
    eq(code({ category: 'EEN1017', title: 'Report for MAR 2027 is due' }), 'EEN1017', 'a month is not a module');
    eq(code({ category: '', description: 'EEN1017 and EEN1019 students' }), 'MISC', 'two codes are not a match');
  });
  test('Due, opening, closing, quiz and class events are told apart', () => {
    const type = (title, hours = 0, extra = {}) => TS.ics.eventType({ summary: title, start: JAN13, end: JAN13 + hours * T.HOUR, ...extra });
    eq(type('Assignment 1 is due'), 'due'); eq(type('Quiz 1 opens'), 'opens'); eq(type('Quiz 1 closes'), 'closes');
    eq(type('Class test 2'), 'quiz'); eq(type('Class test 2', 1), 'quiz'); eq(type('Quiz 1', 48), 'closes', 'a quiz open for two days');
    eq(type('EEN1017 Lecture', 2), 'class'); eq(type('EEN1017 Lab', 2), 'class'); eq(type('EEN1017', 2, { rrule: { FREQ: 'WEEKLY' } }), 'class', 'repeats');
    eq(type('Chapter 3'), 'unsure'); eq(type('Guest speaker', 1), 'unsure'); eq(type('Opening the black box is due'), 'due');
  });
  test('An opening date is not a deadline, but sets when work can start', () => {
    const imp = readFile(moodle({ uid: 'a', title: 'Quiz 1 opens', at: '20270118T090000Z' }, { uid: 'b', title: 'Quiz 1 closes', at: '20270122T170000Z' }, { uid: 'c', title: 'Forum opens', at: '20270119T090000Z' }));
    eq(imp.assessments.length, 1); const a = imp.assessments[0];
    eq(a.title, 'Quiz 1'); eq(a.kind, 'quiz'); eq(T.dateKey(a.opens), '2027-01-18'); eq(T.dateKey(a.due), '2027-01-22');
    ok(imp.flags.some((f) => f.id === 'openings' && /Forum/.test(f.message)), 'the unmatched opening is mentioned');
  });
  test('Unclear events are marked so the review step can ask', () => {
    const imp = readFile(moodle({ uid: 'a', title: 'Chapter 3', at: '20270118T090000Z' }, { uid: 'b', title: 'Report is due', at: '20270122T170000Z' }, { uid: 'c', title: 'Guest speaker', at: '20270119T090000Z', end: '20270119T100000Z' }));
    eq(imp.assessments.filter((a) => a.unsure).map((a) => a.title).join(), 'Chapter 3');
    eq(imp.classes.filter((c) => c.unsure).length, 1);
  });
  test('Unticked deadlines are not saved, and ticked ones become tasks', () => {
    const imp = readFile(moodle({ uid: 'a', title: 'Essay is due', at: '20270122T170000Z' }, { uid: 'b', title: 'Report is due', at: '20270121T170000Z' }));
    const kept = TS.ics.settle(imp, { excludedDeadlines: ['ics-a'] });
    eq(kept.assessments.map((a) => a.title).join(), 'Report');
    const st = baseState({ semester: kept.semester, modules: kept.modules.map((m) => ({ ...m, id: m.code })), classes: [], assessments: kept.assessments });
    const p = E.buildPlan(st, JAN13);
    ok(p.tasks.some((t) => t.id === 'assess:ics-b')); ok(!p.tasks.some((t) => t.id === 'assess:ics-a'));
    ok(p.sessions.some((s) => s.taskId === 'assess:ics-b'), 'study planned');
  });
  test('Answers about unclear events are applied', () => {
    const imp = readFile(moodle({ uid: 'a', title: 'Chapter 3', at: '20270118T090000Z' }, { uid: 'b', title: 'Presentation', at: '20270119T090000Z', end: '20270119T100000Z', category: '' }));
    const qs = TS.ics.questions(imp, JAN13); eq(qs.length, 2);
    const answer = (x, y) => TS.ics.settle(imp, { resolutions: { [qs[0].id]: x, [qs[1].id]: y } });
    eq(answer('deadline', 'class').assessments.length, 1); eq(answer('skip', 'class').classes.length, 1);
    const both = answer('skip', 'deadline'); eq(both.classes.length, 0); eq(both.assessments[0].id, 'ics-b'); ok(!('unsure' in both.assessments[0]));
    eq(answer('deadline', 'skip').modules.map((m) => m.code).join(), 'EEN1017', 'no empty “Other classes”');
  });
  test('A deadlines file joins the timetable instead of replacing it', () => {
    const table = { origin: 'loop', classes: [{ id: 'c1', module: 'EEN1017' }], modules: [{ code: 'EEN1017' }], assessments: [{ id: 'X' }], flags: [], originDetail: 'T' };
    const file = { origin: 'ics', originDetail: 'F', ...readFile(moodle({ uid: 'a', at: '20270122T170000Z' })) };
    for (const both of [TS.ics.combine(table, file), TS.ics.combine(file, table)]) {
      eq(both.origin, 'loop'); eq(both.classes.length, 1); eq(both.modules.length, 1); eq(both.assessments.map((a) => a.id).join(), 'X,ics-a');
    }
    eq(TS.ics.combine(TS.ics.combine(table, file), file).assessments.length, 2, 'the same file twice gives one deadline');
    const oneOff = { ...file, ...readFile(moodle({ uid: 'a', at: '20270122T170000Z' }, { uid: 'g', title: 'Guest speaker', at: '20270119T120000Z', end: '20270119T130000Z' })) };
    const withOneOff = TS.ics.combine(oneOff, table);
    eq(withOneOff.classes.length, 2, 'an unclear event is not a timetable'); eq(withOneOff.assessments.length, 2);
    eq(TS.ics.combine({ ...table, assessments: file.assessments }, table).assessments.length, 2, 'fetching the timetable again keeps the file\u2019s deadlines');
    eq(TS.ics.combine(table, { ...table, originDetail: 'new' }).originDetail, 'new', 'a second timetable replaces the first');
  });
  /* A class event for each listed week, counting calendar weeks from 11 January. */
  const inWeeks = (title, weeks, day = 0) => weeks.map((w) => { const d = T.dateKey(T.addDays(d27(1, 11), (w - 1) * 7 + day)).replace(/-/g, ''); return { uid: title + w, title, at: d + 'T100000', end: d + 'T110000' }; });
  const weeksOf = (imp, title) => { const c = imp.classes.find((x) => x.kind === title); return Array.isArray(c.weeks) ? c.weeks.join() : c.weeks; };
  test('A class keeps the weeks it actually runs', () => {
    const imp = readFile(moodle(...inWeeks('Lecture', [1, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12, 13]), ...inWeeks('Lab', [2, 3, 4], 1), ...inWeeks('Tutorial', [1, 3, 5, 8, 10, 12], 2)));
    eq(weeksOf(imp, 'lecture'), 'all'); eq(weeksOf(imp, 'lab'), '2,3,4'); eq(weeksOf(imp, 'tutorial'), 'odd', 'alternate weeks across reading week');
    ok(!imp.flags.some((f) => ['one-week', 'short-file', 'outside'].includes(f.id)));
  });
  test('Repeating classes follow their end date, skipped dates and days', () => {
    const rule = (r, more = []) => readFile(['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:r', 'SUMMARY:EEN1017 Lecture', 'DTSTART:20270111T100000', 'DTEND:20270111T110000', 'RRULE:' + r, ...more, 'END:VEVENT', 'END:VCALENDAR'].join('\n'));
    eq(weeksOf(rule('FREQ=WEEKLY'), 'lecture'), 'all'); eq(weeksOf(rule('FREQ=WEEKLY;UNTIL=20270125T235959'), 'lecture'), '1,2,3');
    eq(weeksOf(rule('FREQ=WEEKLY;COUNT=3', ['EXDATE:20270118T100000']), 'lecture'), '1,3');
    eq(rule('FREQ=WEEKLY;BYDAY=MO,WE').classes.map((c) => c.day).join(), '0,2');
  });
  /* Importing again. `saved` is what setup would have stored from the first file. */
  const lp = (uid, title, at) => ({ uid: uid + '@loop.dcu.ie', title: title + ' is due', at });
  const first = [lp(1, 'Report', '20270212T235900Z'), lp(2, 'Essay', '20270305T170000Z'), lp(3, 'Poster', '20270319T170000Z')];
  const saved = (extra = {}) => ({ semester: TS.dcuCalendar.datesFor(JAN13), classes: [], assessments: TS.ics.settle(readFile(moodle(...first))).assessments, ...extra });
  const again = (state, ...events) => TS.ics.compare(state, TS.ics.parseICS(moodle(...events)), JAN13);
  const titles = (list) => list.map((x) => (x.saved || x).title).join();
  test('The same file twice adds and changes nothing', () => {
    const c = again(saved(), ...first);
    eq(c.same, 3); eq([c.added, c.changed, c.missing, c.unchecked].map((x) => x.length).join(), '0,0,0,0');
  });
  test('A moved due date is a proposed change, not a second deadline', () => {
    const st = saved(), before = JSON.stringify(st);
    const c = again(st, lp(1, 'Report', '20270219T235900Z'), first[1], first[2]);
    eq(c.added.length, 0); eq(c.changed.length, 1);
    eq(T.fmtWhen(c.changed[0].saved.due, JAN13), 'Fri 12 Feb, 23:59'); eq(T.fmtWhen(c.changed[0].next.due, JAN13), 'Fri 19 Feb, 23:59');
    eq(JSON.stringify(st), before, 'comparing changes nothing');
    st.assessments[0].declined = { due: c.changed[0].next.due, title: 'Report' };
    eq(again(st, lp(1, 'Report', '20270219T235900Z'), first[1], first[2]).changed.length, 0, 'a kept date is not asked about twice');
    eq(again(st, lp(1, 'Report', '20270220T235900Z'), first[1], first[2]).changed.length, 1, 'a newer date is');
  });
  test('Missing deadlines are only reported when the file covers their date', () => {
    const gone = again(saved(), first[0], first[2]);
    eq(titles(gone.missing), 'Essay'); eq(gone.unchecked.length, 0);
    const short = again(saved(), first[0]);
    eq(short.missing.length, 0); eq(titles(short.unchecked), 'Essay,Poster');
    const other = again(saved(), { uid: 'x@elsewhere.ie', title: 'EEN1017 Lecture', at: '20270118T100000', end: '20270118T110000' }, { uid: 'y@elsewhere.ie', title: 'EEN1017 Lecture', at: '20270405T100000', end: '20270405T110000' });
    eq(other.missing.length, 0, 'another calendar says nothing about Loop'); eq(other.unchecked.length, 3);
    const st = saved(); st.assessments[1].notInLoop = true;
    eq(again(st, first[0], first[2]).missing.length, 0, 'not asked twice');
  });
  test('New deadlines are listed, and ones left out before are marked', () => {
    const extra = lp(4, 'Quiz sheet', '20270226T170000Z');
    eq(titles(again(saved(), ...first, extra).added), 'Quiz sheet');
    ok(again(saved({ ignoredDeadlines: ['ics-4@loop.dcu.ie'] }), ...first, extra).added[0].ignored);
    eq(again(saved(), ...first, lp(5, 'Old', '20270112T170000Z')).past, 1);
  });
  test('Choices after importing again are saved without deleting anything', () => {
    const st = saved();
    const c = again(st, lp(1, 'Report', '20270219T235900Z'), lp(3, 'Poster', '20270326T170000Z'), lp(4, 'Quiz sheet', '20270226T170000Z'), lp(6, 'Talk', '20270227T170000Z'));
    const [report, poster] = c.changed, [quiz, talk] = c.added;
    const next = { ...st, ...TS.ics.applyAgain(st, { add: [quiz], leave: [talk.id], accept: [report], decline: [poster], drop: c.missing.map((a) => a.id) }) };
    const get = (t) => next.assessments.find((a) => a.title === t);
    eq(next.assessments.length, 4); eq(get('Report').due, report.next.due); eq(get('Poster').due, poster.saved.due);
    ok(get('Essay').dropped && get('Essay').notInLoop); eq(next.ignoredDeadlines.join(), 'ics-6@loop.dcu.ie');
    const tasks = M.deriveTasks({ ...next, modules: [{ id: 'EEN1017', code: 'EEN1017', difficulty: 2, confidence: 2, topics: [] }], commitments: [], exceptions: [] }, JAN13, T.addDays(JAN13, 14)).filter((t) => t.assessmentId);
    ok(tasks.length === 3 && !tasks.some((t) => t.title === 'Essay'), 'a dropped deadline is not planned');
    const c2 = again(next, ...first);
    eq(c2.back.join(), 'ics-2@loop.dcu.ie'); eq(titles(c2.added), 'Essay', 'offered again when Loop lists it again');
  });
  test('The data export holds everything that is saved', () => {
    const st = { version: 1, ...saved(), profile: { name: 'Test' }, tasks: [{ id: 't', notes: 'mine' }] };
    const file = TS.exportData(st, JAN13);
    eq(file.filename, 'timestable-data-2027-01-13.json'); eq(JSON.stringify(JSON.parse(file.text).data), JSON.stringify(st));
  });
  /* A file laid out like Loop's own export, with made-up events. */
  const loopFile = () => readFile(TS.testLoopExport);
  const found = (re) => loopFile().assessments.find((a) => re.test(a.title));
  test('Loop export: attendance checks are neither classes nor deadlines', () => {
    const imp = loopFile();
    eq(imp.classes.length, 0); ok(imp.flags.some((f) => f.id === 'attendance' && /^9 /.test(f.message)));
    eq(TS.ics.questions(imp, JAN13).length, 0); ok(!imp.assessments.some((a) => /attendance/i.test(a.title)));
  });
  test('Loop export: every deadline this semester is found with its module', () => {
    const imp = loopFile();
    eq(imp.assessments.filter((a) => a.moduleId === 'ABC1001').length, 2); eq(imp.assessments.filter((a) => a.moduleId === 'ABC1002').length, 5);
    ok(!imp.modules.some((m) => m.code === 'ABC1003'), 'a finished Semester 1 deadline is left out');
    eq(T.fmtWhen(found(/^Sample Lab 2/).due, JAN13), 'Thu 1 Apr, 23:00', 'summer time');
    const test1 = found(/^Class Test 1/);
    eq(T.fmtWhen(test1.due, JAN13), 'Sat 13 Feb, 10:00', 'study is due before the test opens'); eq(test1.kind, 'quiz');
    const forms = imp.assessments.filter((a) => /(Registration|Form)$/.test(a.title));
    ok(forms.length === 2 && forms.every((a) => a.kind === 'assignment' && a.effortHours === 0.25), 'forms take minutes');
  });
  test('Loop export: dates left over from last year are pointed out', () => {
    const note = (re) => found(re).note || '';
    ok(/title gives a different date/.test(note(/^Class Test 2/))); ok(/mentions 2026/.test(note(/^Sample Report 1/))); ok(/mentions 2026/.test(note(/Entry Form/)));
    eq(note(/^Class Test 1/), ''); eq(note(/^Sample Lab 1/), '');
  });
  test('DCU timetable activity names are understood', () => {
    const one = (title, d) => ({ uid: title, title, at: d + 'T100000', end: d + 'T120000' });
    const imp = readFile(moodle(one('EEN1017[2]OC/P1/01<20>', '20270118'), one('EEN1017[2]OC/T1/01<20>', '20270119'), one('EEN1017[2]OC/L1/01<20>', '20270120'), one('EEN1017[2]OC/E1/01<20>', '20270121')));
    eq(imp.classes.map((c) => c.kind).join(), 'lab,tutorial,lecture'); ok(!imp.classes.some((c) => c.unsure));
    eq(imp.assessments.map((a) => a.title + '/' + a.kind).join(), 'Class test/quiz'); eq(imp.modules[0].name, 'EEN1017');
  });
  test('Dates that share one UID are all kept', () => {
    const imp = readFile(moodle({ uid: 's', title: 'EEG1010[2]OC/E2/01', at: '20270218T100000', end: '20270218T110000' }, { uid: 's', title: 'EEG1010[2]OC/E2/01', at: '20270311T100000', end: '20270311T110000' }));
    eq(imp.assessments.length, 2); eq(new Set(imp.assessments.map((a) => a.id)).size, 2);
  });
  test('Short and out-of-date files say so', () => {
    const one = readFile(moodle(...inWeeks('Lecture', [2]), ...inWeeks('Lab', [2], 1)));
    eq(weeksOf(one, 'lab'), 'all'); ok(one.flags.some((f) => f.id === 'one-week'));
    ok(readFile(moodle(...inWeeks('Lecture', [1, 2, 3, 4]))).flags.some((f) => f.id === 'short-file' && /week 4/.test(f.message)));
    const old = readFile(moodle(...inWeeks('Lecture', [-14, -13])));
    eq(old.classes.length, 0); ok(old.flags.some((f) => f.id === 'outside'));
  });
  test('An alarm inside an event does not change the event', () => {
    const ev = TS.ics.parseICS(moodle({ at: '20270212T235900Z' }).replace('END:VEVENT', 'BEGIN:VALARM\r\nDESCRIPTION:Reminder\r\nDURATION:PT15M\r\nEND:VALARM\r\nEND:VEVENT'));
    eq(ev.length, 1); eq(ev[0].description, ''); eq(ev[0].end, ev[0].start);
  });
  test('Empty, broken and very large files are handled', () => {
    const fails = (text) => { try { TS.ics.readCalendar(text); return null; } catch (e) { return e.message; } };
    ok(/empty/.test(fails('')), 'empty'); ok(/isn\u2019t a calendar/.test(fails('<html>Log in</html>')), 'web page');
    ok(/no dated events/.test(fails('BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART:soon\nEND:VEVENT\nBEGIN:VEVENT\nDTSTART:2027')), 'broken');
    const t0 = performance.now();
    const imp = readFile(moodle(...Array.from({ length: 2000 }, (_, i) => ({ uid: i + '@loop.dcu.ie', title: 'Task ' + i, at: '20270212T235900Z' }))));
    eq(imp.assessments.length, 2000); ok(performance.now() - t0 < 2000, 'took ' + Math.round(performance.now() - t0) + ' ms');
  });
  test('Feed links: webcal accepted, Loop pages and PDFs explained', () => {
    ok(TS.ics.checkFeedUrl('webcal://example.com/cal.ics').ok);
    const l = TS.ics.checkFeedUrl('https://loop.dcu.ie/course/view.php?id=1');
    ok(!l.ok && l.kind === 'loop-page');
    const x = TS.ics.checkFeedUrl('https://loop.dcu.ie/calendar/export_execute.php?userid=1&authtoken=abc&preset_what=all');
    ok(!x.ok && x.kind === 'loop-export' && !/abc/.test(x.error), 'export links get their own message, without the token');
    ok(!TS.ics.checkFeedUrl('https://example.com/timetable.pdf').ok);
    ok(!TS.ics.checkFeedUrl('not a url').ok);
  });

  /* ---------- analytics ---------- */
  test('Week Dial totals equal the underlying records', () => {
    if (!TS.analytics) throw new Error('analytics not loaded');
    const st = { ...commit(st0, plan0), log: [] };
    const a = TS.analytics.allocate(st, WS, 'planned', NOW);
    const occ = M.expandFixed(st, WS, T.addDays(WS, 7)).filter((o) => !o.cancelled && o.source !== 'block');
    const ses = st.sessions.filter((s) => s.start >= WS && s.start < T.addDays(WS, 7));
    const expected = TS.sum(occ, (o) => (o.end - o.start) / T.MIN) + TS.sum(ses, (s) => (s.end - s.start) / T.MIN);
    eq(Math.round(a.total), Math.round(expected));
  });
  test('Logged mode counts only checked-in study', () => {
    const st = { ...commit(st0, plan0), log: [] };
    const a = TS.analytics.allocate(st, WS, 'logged', NOW);
    eq(TS.sum(a.list, (c) => c.studyMin || 0), 0);
  });

  /* ---------- the demo data itself ---------- */
  test('Loop demo only claims data for the two sample courses', () => {
    ok(TS.loopDemo.hasDemoData('ece', 2) && TS.loopDemo.hasDemoData('csc', 2) && !TS.loopDemo.hasDemoData('bus', 1));
  });

  /* ---------- published ECE2 timetable ---------- */
  const O = TS.dcuEce2;
  const ece = { semester: { label: 'Semester 1', week1Start: O.week1, teachingWeeks: 12 }, modules: O.modules.map((m) => ({ ...m, id: m.code })), classes: O.classes.map((c, i) => ({ ...c, id: 'c' + i, moduleId: c.module })), commitments: [], exceptions: [], blocks: [] };
  const eceOn = (y, m, d) => { const a = new Date(y, m - 1, d).getTime(); return M.expandFixed(ece, a, T.addDays(a, 1)).map((o) => ece.classes.find((c) => c.id === o.classId).activity); };
  const eceCount = (a, b) => M.expandFixed(ece, a, b).length;
  test('ECE2 has 6 modules, 30 credits and 21 published activities', () => { eq(O.modules.length, 6); eq(TS.sum(O.modules, (m) => m.ects), 30); eq(O.classes.length, 21); });
  test('ECE2 class counts match MyTimetable month by month', () => {
    eq(eceCount(new Date(2026, 8, 1).getTime(), new Date(2026, 9, 2).getTime()), 62, '1 Sep to 1 Oct');
    eq(eceCount(new Date(2026, 9, 1).getTime(), new Date(2026, 10, 1).getTime()), 63, 'October');
    eq(eceCount(new Date(2026, 10, 1).getTime(), new Date(2026, 11, 1).getTime()), 66, 'November');
    eq(eceCount(new Date(2026, 11, 1).getTime(), new Date(2027, 0, 1).getTime()), 0, 'December');
  });
  test('No ECE2 classes on the 26 October public holiday', () => eq(eceOn(2026, 10, 26).length, 0));
  test('23 Nov is teaching week 12 with the published Monday classes', () => {
    eq(M.teachingWeek(ece.semester, new Date(2026, 10, 23).getTime()), 12);
    eq(eceOn(2026, 11, 23).join(' '), 'EEN1018[1]OC/L1/01 EEG1009[1]OC/L1/01 EEN1022[1]OC/P1/01 EEG1009[1]OC/P1/01');
  });
  test('Room changes follow the published weeks', () => {
    ok(eceOn(2026, 9, 23).includes('EEN1022[1]OC/L2/01') && eceOn(2026, 9, 30).includes('EEN1022[1]OC/L2/02'));
    ok(eceOn(2026, 10, 7).includes('EEN1018[1]OC/L2/01') && eceOn(2026, 10, 14).includes('EEN1018[1]OC/L2/02'));
  });
  test('Week labels read like the official timetable', () => { eq(M.weeksLabel([2, 3, 4, 5, 6, 7, 9, 10, 11, 12]), 'Weeks 2\u20137, 9\u201312'); eq(M.weeksLabel([12]), 'Week 12'); });

  /* ---------- Semester 2 calendar: reading week and closed days ---------- */
  const SEM2 = TS.dcuCalendar.datesFor(d27(1, 13));
  const daily = (weeks) => [0, 1, 2, 3, 4].map((day) => ({ id: 'd' + day, moduleId: 'EEN1022', kind: 'lecture', day, start: '10:00', end: '11:00', weeks }));
  const sem2State = (extra = {}) => baseState({ semester: SEM2, classes: daily('all'), assessments: [], ...extra });
  const classesOn = (st, a, b) => M.expandFixed(st, a, b).filter((o) => o.source === 'class').length;
  test('Semester 2 teaching weeks skip reading week', () => {
    for (const [m, d, cal, teach] of [[1, 11, 1, 1], [2, 8, 5, 5], [2, 22, 7, null], [3, 1, 8, 7], [4, 5, 13, 12]]) {
      eq(M.calendarWeek(SEM2, d27(m, d)), cal, 'calendar week of ' + d + '/' + m);
      eq(M.teachingWeek(SEM2, d27(m, d)), teach, 'teaching week of ' + d + '/' + m);
    }
    eq(M.teachingWeek(SEM2, d27(2, 28, '23:00')), null, 'Sunday of reading week');
    eq(M.teachingWeek(SEM2, d27(4, 12)), 13, 'study period is after teaching');
  });
  test('Reading week has no classes, and the last teaching week does', () => {
    eq(classesOn(sem2State(), d27(2, 22), d27(3, 1)), 0, 'reading week');
    eq(classesOn(sem2State(), d27(3, 1), d27(3, 8)), 5, 'week after');
    eq(classesOn(sem2State(), d27(4, 5), d27(4, 12)), 5, 'last week');
    eq(classesOn(sem2State(), d27(4, 12), d27(4, 19)), 0, 'study period');
  });
  test('Closed days have no classes, and the days beside them do', () => {
    for (const [m, d] of [[2, 1], [3, 17], [3, 26], [3, 29]]) eq(classesOn(sem2State(), d27(m, d), d27(m, d + 1)), 0, d + '/' + m);
    eq(classesOn(sem2State(), d27(2, 2), d27(2, 3)), 1, '2/2');
    eq(classesOn(sem2State(), d27(3, 30), d27(3, 31)), 1, '30/3');
  });
  test('Odd and even weeks follow the teaching week across reading week', () => {
    eq(classesOn(sem2State({ classes: daily('odd') }), d27(3, 1), d27(3, 8)), 5, 'teaching week 7 is odd');
    eq(classesOn(sem2State({ classes: daily('even') }), d27(3, 1), d27(3, 8)), 0, 'and not even');
  });
  test('Study is still planned in reading week', () => {
    const now = d27(2, 22, '08:00');
    const p = E.buildPlan(sem2State(), now);
    const inWeek = p.sessions.filter((s) => s.start >= now && s.start < d27(3, 1));
    ok(inWeek.length > 0, 'no sessions');
    ok(p.tasks.some((t) => t.id === 'recall:EEN1022:2027-02-22'), 'no weekly recall');
  });
  test('Reading week recall carries on from the week before', () => {
    const topics = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6'];
    const st = sem2State();
    st.modules = st.modules.map((m) => ({ ...m, topics }));
    const title = (now, key) => E.buildPlan(st, now).tasks.find((t) => t.id === 'recall:EEN1022:' + key).title;
    eq(title(d27(2, 22, '08:00'), '2027-02-22'), title(d27(2, 15, '08:00'), '2027-02-15'));
  });
  test('Week labels name reading week and count what is left', () => {
    const info = (m, d) => { const i = M.weekInfo(SEM2, d27(m, d)); return [i.label, i.taught, i.left].join('|'); };
    eq(info(2, 19), 'Week 6|6|6'); eq(info(2, 22), 'Reading week|6|6'); eq(info(3, 1), 'Week 7|7|5'); eq(info(4, 12), 'Week 13|13|0');
  });
  test('Semester 1 week numbers are unchanged', () => {
    for (let w = 0; w < 14; w++) eq(M.teachingWeek({ week1Start: O.week1, teachingWeeks: 12 }, T.addDays(O.week1, w * 7 + 2)), w + 1);
  });

  /* ---------- picking the semester ---------- */
  test('The semester comes from the date', () => {
    const on = (y, m, d) => { const s = TS.dcuCalendar.semesterOn(T.at(new Date(y, m - 1, d).getTime(), '12:00')); return s && s.label; };
    eq(on(2026, 11, 17), 'Semester 1'); eq(on(2026, 12, 19), 'Semester 1', 'last exam day');
    eq(on(2026, 12, 25), 'Semester 2', 'the break looks ahead'); eq(on(2027, 1, 13), 'Semester 2'); eq(on(2027, 5, 1), 'Semester 2');
    eq(on(2027, 5, 2), null, 'after the last exams');
    eq(M.teachingWeek(TS.dcuCalendar.datesFor(d27(1, 13)), d27(1, 13)), 1, 'not a week 9 replay');
  });
  test('An uploaded file uses the known semester instead of guessing week 1', () => {
    const ics = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'DTSTART:20270201T090000', 'DTEND:20270201T100000', 'SUMMARY:EEN1017 Lecture', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    const now = d27(1, 13);
    const imp = TS.ics.toImport(TS.ics.parseICS(ics), now, { semester: TS.dcuCalendar.datesFor(now) });
    eq(imp.semester.label, 'Semester 2'); eq(M.teachingWeek(imp.semester, now), 1);
  });
  test('Before teaching starts there is no recall to plan', () => {
    const p = E.buildPlan(sem2State(), d27(1, 4, '08:00'));
    ok(!p.tasks.some((t) => t.id.endsWith(':2027-01-04')), 'week before teaching');
    ok(p.tasks.some((t) => t.id === 'recall:EEN1022:2027-01-11'), 'week 1');
    const i = M.weekInfo(SEM2, d27(1, 4)); eq(i.label, 'Starts 11 Jan'); eq(i.left, 12);
  });

  /* ---------- published ECE2 timetable, Semester 2 ---------- */
  const O2 = TS.dcuEce2Sem2;
  const ece2 = { semester: O2.calendar, modules: O2.modules.map((m) => ({ ...m, id: m.code })), classes: O2.classes.map((c, i) => ({ ...c, id: 'c' + i, moduleId: c.module })), commitments: [], exceptions: [], blocks: [] };
  test('ECE2 Semester 2 has 6 modules and 33 published entries', () => { eq(O2.modules.length, 6); eq(O2.classes.length, 33); });
  test('ECE2 Semester 2 class counts match MyTimetable week by week, less closed days', () => {
    // MyTimetable shows 219 classes. 8 of them fall on days DCU is closed.
    const expected = [20, 19, 19, 17 - 1, 19, 18, 0, 18, 18, 19 - 3, 17 - 3, 17 - 1, 18];
    expected.forEach((n, i) => eq(classesOn(ece2, T.addDays(d27(1, 11), i * 7), T.addDays(d27(1, 11), (i + 1) * 7)), n, 'calendar week ' + (i + 1)));
  });
  test('EEN1017 labs fall in odd teaching weeks', () => eq(O2.classes.find((c) => c.activity === 'EEN1017[2]OC/P1/01').weeks.join(), '3,5,7,9,11'));
  test('Missing Semester 2 details are flagged, not filled in', () => {
    for (const m of O2.modules) {
      if (m.code !== 'EEN1017') ok(m.page === 'partial' && m.pageNote && !m.topics.length, m.code + ' must say what is missing');
      ok(m.assessments.every((a) => a.weight != null || a.flag), m.code + ' has an unflagged weight');
    }
  });
  test('A teaching week number turns back into the right Monday', () => {
    for (const [w, m, d] of [[1, 1, 11], [6, 2, 15], [7, 3, 1], [12, 4, 5]]) eq(T.dateKey(M.teachingWeekStart(SEM2, w)), T.dateKey(d27(m, d)));
    eq(T.dateKey(M.teachingWeekStart(O.calendar, 12)), '2026-11-23');
  });
  test('Recall continues after teaching for a module with no known exam', () => {
    const st = sem2State({ semester: O2.calendar, assessments: [{ id: 'X', moduleId: 'EEN1022', title: 'Exam', kind: 'exam', weight: 75 }] });
    const ids = E.buildPlan(st, d27(4, 12, '08:00')).tasks.map((t) => t.id);
    ok(!ids.includes('recall:EEN1022:2027-04-12'), 'exam revision replaces recall');
    ok(ids.includes('recall:EEN1091:2027-04-12'), 'module without exam details keeps recall');
  });

  /* ---------- price test ---------- */
  // Uses the tests' own storage key (see tests.html), and puts the store and price back afterwards.
  const withPrice = (price, fn) => {
    const before = TS.store.get(), was = TS.pricing.price;
    TS.pricing.price = price;
    try { fn(TS.actions, () => TS.store.get().priceTest); } finally { TS.pricing.price = was; TS.store.replace(before); }
  };
  test('Price test saves the price that was clicked, then the answer', () => withPrice('€1', (A, saved) => {
    eq(saved(), undefined, 'nothing before a click');
    A.clickUpgrade();
    eq(JSON.stringify(saved()), JSON.stringify({ price: '€1 a month', hearLater: null }));
    A.answerHearLater(true); eq(saved().hearLater, true);
    A.answerHearLater(false); eq(saved().hearLater, false, 'the answer can change');
  }));
  test('A second click keeps the first price and the answer', () => withPrice('€1', (A, saved) => {
    A.clickUpgrade(); A.answerHearLater(true);
    TS.pricing.price = '€2'; A.clickUpgrade();
    eq(JSON.stringify(saved()), JSON.stringify({ price: '€1 a month', hearLater: true }));
  }));
  test('Nothing is saved while the price is a placeholder', () => withPrice(null, (A, saved) => {
    ok(TS.priceLabel().includes('?'), 'the label is clearly not a price');
    A.clickUpgrade(); A.answerHearLater(true);
    eq(saved(), undefined);
  }));
  test('The price test answer is in the export and goes with Delete everything', () => withPrice('€1', (A, saved) => {
    A.clickUpgrade(); A.answerHearLater(true);
    eq(JSON.parse(TS.exportData(TS.store.get()).text).data.priceTest.hearLater, true);
    A.resetAll(); eq(saved(), undefined);
  }));

  /* ---------- student test results ---------- */
  const PLAN_AT = d27(1, 13, '10:20');
  const tester = (extra = {}) => ({ onboarded: true, setup: { visited: ['welcome', 'uni', 'source'] }, log: [], measures: { startedAt: d27(1, 13, '10:14'), firstPlanAt: PLAN_AT }, ...extra });
  const result = (st, label, now = d27(1, 14)) => TS.results.rows(st, now).find((r) => r[0] === label)[1];
  test('Test results hold five measures and nothing personal', () => {
    const st = tester({ profile: { name: 'Aoife Test' }, modules: [{ code: 'EEN1017', name: 'Circuits' }], log: [{ sessionId: 's1', status: 'done', moduleId: 'EEN1017' }] });
    eq(TS.results.rows(st, d27(1, 14)).length, 5);
    const f = TS.results.file(st, d27(1, 14));
    eq(f.filename, TS.brand.name.toLowerCase() + '-test-results-2027-01-14.txt');
    ok(!/Aoife|EEN1017|Circuits|10:/.test(f.text), f.text);
  });
  test('Time to first plan runs from the start of setup', () => {
    eq(result(tester(), 'Time to first plan'), '6 minutes');
    eq(result(tester({ measures: undefined }), 'Time to first plan'), 'not recorded', 'set up before measuring existed');
    eq(result(tester({ onboarded: false, measures: { startedAt: 1 } }), 'Time to first plan'), 'no plan yet');
  });
  test('Unfinished setup says how far the student got', () => {
    eq(result(tester(), 'Setup finished'), 'yes');
    eq(result(tester({ onboarded: false }), 'Setup finished'), 'no, got as far as "Timetable"');
  });
  test('Only sessions marked done are counted, once each', () => {
    const log = [['a', 'done'], ['a', 'done'], ['b', 'partial'], ['c', 'missed'], ['d', 'done']].map(([sessionId, status]) => ({ sessionId, status }));
    eq(result(tester({ log }), 'Study sessions marked done'), '2');
  });
  test('Week 2 is days 7 to 13 after the first plan', () => {
    const m = tester().measures;
    [[19, false], [20, true], [26, true], [27, false]].forEach(([d, want]) => eq(TS.results.inWeek2(m, d27(1, d, '09:00')), want, d + ' Jan'));
    const label = 'Came back in week 2';
    eq(result(tester(), label, d27(1, 19)), 'too early to say');
    eq(result(tester(), label, d27(1, 27)), 'no');
    eq(result(tester({ measures: { ...m, week2: true } }), label, d27(2, 20)), 'yes');
  });
  test('The price answer is a separate section, only when there is one', () => {
    ok(!TS.results.file(tester(), NOW).text.includes('Price'));
    ok(TS.results.file(tester({ priceTest: { price: '€3', at: 1, hearLater: null } }), NOW).text.endsWith('\nPrice test\nPressed upgrade at: €3\nWants to hear about paid plans: not answered\n'));
  });
  test('Accepting and rejecting a plan change are both counted', () => {
    const before = TS.store.get();
    const proposal = { plan: { tasks: [], sessions: [], buffers: [], report: null }, diff: { changes: [] } };
    try {
      for (const act of ['acceptProposal', 'rejectProposal', 'rejectProposal']) { TS.store.set((d) => { d.proposal = proposal; }); TS.actions[act](); }
      TS.actions.rejectProposal(); // nothing waiting, so nothing to count
      eq(result(TS.store.get(), 'Plan changes'), '1 accepted, 2 rejected');
    } finally { TS.store.replace(before); }
  });

  /* ---------- render ---------- */
  const passed = results.filter((r) => r.ok).length;
  const el = document.getElementById('results');
  el.innerHTML = `<h1 class="h1">Engine tests</h1><p class="lead" id="summary">${passed} of ${results.length} passed</p>` +
    results.map((r) => `<div class="row" style="padding:8px 0;border-top:1px solid var(--line);align-items:flex-start"><span class="badge ${r.ok ? 'badge-ok' : 'badge-danger'}">${r.ok ? 'PASS' : 'FAIL'}</span><span>${r.name}${r.ok ? '' : `<br><span class="small" style="color:var(--danger)">${r.msg}</span>`}</span></div>`).join('');
  window.__testResults = { passed, total: results.length, failed: results.filter((r) => !r.ok) };
  console.log('[tests] ' + passed + '/' + results.length + ' passed');
})();
