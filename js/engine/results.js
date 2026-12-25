/* Student test results: five measures, kept on the device until the student chooses to share them.
   Pure functions. State is saved by js/state.js; nothing here sends anything. */
(() => {
  const TS = window.TS;
  const T = TS.time;
  const STEPS = { welcome: 'Welcome', uni: 'University & course', source: 'Timetable', review: 'Check the import', routine: 'Your routine', commitments: 'Commitments', priorities: 'Priorities', build: 'Your first plan' };

  /** Days since the first plan. Week 2 is days 7 to 13. */
  const planDay = (m, now) => T.daysBetween(m.firstPlanAt, now);
  const inWeek2 = (m, now) => !!(m && m.firstPlanAt) && planDay(m, now) >= 7 && planDay(m, now) <= 13;

  function cameBack(m, onboarded, now) {
    if (!m || !m.firstPlanAt) return onboarded ? 'not recorded' : 'no plan yet';
    if (m.week2) return 'yes';
    return planDay(m, now) <= 13 ? 'too early to say' : 'no';
  }

  function firstPlanTime(m, onboarded) {
    if (!m || !m.firstPlanAt) return onboarded ? 'not recorded' : 'no plan yet';
    if (!m.startedAt) return 'not recorded';
    const min = Math.round((m.firstPlanAt - m.startedAt) / T.MIN);
    return min < 1 ? 'under 1 minute' : TS.plural(min, 'minute');
  }

  /** The results as [label, value] rows. Holds no names, modules, deadlines or times of day. */
  function rows(st, now) {
    const m = st.measures;
    const reached = Object.keys(STEPS).filter((id) => st.setup.visited.includes(id)).pop() || 'welcome';
    return [
      ['Setup finished', st.onboarded ? 'yes' : 'no, got as far as "' + STEPS[reached] + '"'],
      ['Time to first plan', firstPlanTime(m, st.onboarded)],
      ['Study sessions marked done', String(new Set(st.log.filter((l) => l.status === 'done').map((l) => l.sessionId)).size)],
      ['Plan changes', ((m && m.accepted) || 0) + ' accepted, ' + ((m && m.rejected) || 0) + ' rejected'],
      ['Came back in week 2', cameBack(m, st.onboarded, now)],
    ];
  }

  /** The exact file a student sends. What the screen shows is this same text. */
  function file(st, now) {
    const line = ([k, v]) => k + ': ' + v;
    const out = [TS.brand.name + ' test results', line(['Made on', T.dateKey(now)]), '', ...rows(st, now).map(line)];
    const p = st.priceTest; // only there once the student has pressed Upgrade
    if (p) out.push('', 'Price test', line(['Pressed upgrade at', p.price]), line(['Wants to hear about paid plans', p.hearLater == null ? 'not answered' : p.hearLater ? 'yes' : 'no']));
    return { filename: TS.brand.name.toLowerCase() + '-test-results-' + T.dateKey(now) + '.txt', text: out.join('\n') + '\n' };
  }

  TS.results = { rows, file, inWeek2 };
})();
