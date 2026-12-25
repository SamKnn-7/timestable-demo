/* Calendar import: URL validation, ICS parsing and conversion to weekly classes.
   Imported text is treated as untrusted data: it is parsed, never executed,
   and every detected class goes through the review step before it is saved. */
(() => {
  const TS = window.TS;
  const T = TS.time;

  function checkFeedUrl(raw) {
    let s = String(raw || '').trim();
    if (!s) return { ok: false, error: 'Paste a calendar link first.' };
    if (/^webcals?:\/\//i.test(s)) s = s.replace(/^webcals?:\/\//i, 'https://');
    if (!/^https?:\/\//i.test(s)) return { ok: false, error: 'That doesn’t look like a web address. It should start with https:// or webcal://.' };
    let u;
    try { u = new URL(s); } catch (e) { return { ok: false, error: 'That doesn’t look like a web address. It should start with https:// or webcal://.' }; }
    if (!/^https?:$/.test(u.protocol)) return { ok: false, error: 'Only https and webcal links can be read.' };
    const host = u.hostname.toLowerCase();
    const path = u.pathname.toLowerCase();
    if (host.includes('loop.dcu.ie') && path.endsWith('/calendar/export_execute.php')) return { ok: false, kind: 'loop-export', error: 'That is your Loop calendar link, but TimeStable can’t read Loop links yet. In Loop, export the calendar as a file and upload it here. Keep the link private, because anyone who has it can see your calendar.' };
    if (host.includes('loop.dcu.ie')) return { ok: false, kind: 'loop-page', error: 'That is a Loop page, not a calendar feed. Loop pages need you to be signed in, so TimeStable can’t read them from a link. Use the Loop connector, or export your calendar from Loop as an .ics file and upload it.' };
    if (path.endsWith('.pdf')) return { ok: false, kind: 'pdf', error: 'That link is a PDF. Upload the file instead; PDFs are read by the extraction service, not as a feed.' };
    if (host.includes('calendar.google.com') && !path.endsWith('.ics')) return { ok: false, kind: 'gcal', error: 'That is a Google Calendar page. In Google Calendar settings, copy the “Secret address in iCal format” instead.' };
    return { ok: true, url: u.href, sameOrigin: u.origin === location.origin };
  }

  async function fetchFeed(url) {
    let res;
    try { res = await fetch(url, { credentials: 'omit' }); }
    catch (e) {
      const err = new Error('Your browser wasn’t allowed to read that link. Most calendar sites block other websites from reading their feeds directly. In the full version TimeStable fetches feeds on its own server; for now, download the .ics file and upload it.');
      err.code = 'BLOCKED';
      throw err;
    }
    if (!res.ok) throw new Error('The link returned an error (' + res.status + '). Check it is a public calendar link.');
    const text = await res.text();
    if (!/BEGIN:VCALENDAR/.test(text)) throw new Error('The link worked, but it returned a web page rather than a calendar feed.');
    return text;
  }

  /* ---- Dates. The app works in Irish wall-clock time, so every zone is converted to that. ---- */
  const IRISH = 'Europe/Dublin';
  const formatters = new Map();
  /** Wall-clock parts of an instant in a zone, or null when the zone name isn't known. */
  function partsIn(zone, ms) {
    if (!formatters.has(zone)) {
      let f = null;
      try { f = new Intl.DateTimeFormat('en-GB', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }); } catch (e) { /* unknown zone */ }
      formatters.set(zone, f);
    }
    const f = formatters.get(zone);
    if (!f) return null;
    const p = {};
    for (const x of f.formatToParts(ms)) p[x.type] = +x.value;
    return [p.year, p.month - 1, p.day, p.hour, p.minute, p.second];
  }
  const toIrish = (utc) => new Date(...partsIn(IRISH, utc)).getTime();
  /** The instant at which a zone's clocks show these parts. */
  function instantIn(zone, parts) {
    const want = Date.UTC(...parts);
    let guess = want;
    for (let i = 0; i < 2; i++) {
      const got = partsIn(zone, guess);
      if (!got) return null;
      guess += want - Date.UTC(...got);
    }
    return guess;
  }

  function parseDate(value, params = {}) {
    const m = String(value).trim().match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
    if (!m) return null;
    const [, y, mo, d, h = '00', mi = '00', s = '00', z] = m;
    const parts = [+y, +mo - 1, +d, +h, +mi, +s];
    if (z) return toIrish(Date.UTC(...parts));
    const zone = params.TZID;
    if (zone && zone !== IRISH) {
      const t = instantIn(zone, parts);
      if (t != null) return toIrish(t);
    }
    return new Date(...parts).getTime(); // floating, Irish or unknown zone: read as written
  }
  function parseDuration(value) {
    const m = String(value).trim().match(/^\+?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
    if (!m) return null;
    const [w, d, h, mi, s] = m.slice(1).map((x) => +x || 0);
    return (w * 7 + d) * T.DAY + h * T.HOUR + mi * T.MIN + s * 1000;
  }

  const unescape = (v) => v.replace(/\\([\\;,nN])/g, (_, c) => (c === 'n' || c === 'N' ? ' ' : c)).trim();
  /** "NAME;PARAM=x:value" -> parts. Quoted parameters may contain colons. */
  function parseLine(line) {
    const m = line.match(/^([A-Za-z-]+)((?:;[^=;:]+=(?:"[^"]*"|[^";:]*))*):(.*)$/);
    if (!m) return null;
    const params = {};
    for (const p of m[2].match(/;[^=;:]+=(?:"[^"]*"|[^";:]*)/g) || []) { const i = p.indexOf('='); params[p.slice(1, i).toUpperCase()] = p.slice(i + 1).replace(/^"|"$/g, ''); }
    return { key: m[1].toUpperCase(), params, value: m[3] };
  }

  /** Read dated events. A deadline has `end === start`, which is how Moodle (Loop) exports due dates. */
  function parseICS(text) {
    const lines = String(text).replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
    const events = [];
    let cur = null;
    let nested = 0; // inside an alarm or another block within the event
    for (const line of lines) {
      const tag = line.trim().toUpperCase();
      if (tag === 'BEGIN:VEVENT') { cur = { uid: null, summary: '', description: '', categories: '' }; nested = 0; continue; }
      if (!cur) continue;
      if (tag === 'END:VEVENT') { events.push(cur); cur = null; continue; }
      if (tag.startsWith('BEGIN:')) { nested++; continue; }
      if (tag.startsWith('END:')) { nested--; continue; }
      const p = nested ? null : parseLine(line);
      if (!p) continue;
      const { key, params, value } = p;
      if (key === 'DTSTART') { cur.start = parseDate(value, params); cur.allDay = /^\d{8}$/.test(value.trim()); }
      else if (key === 'DTEND') cur.end = parseDate(value, params);
      else if (key === 'DURATION') cur.duration = parseDuration(value);
      else if (key === 'UID') cur.uid = value.trim().slice(0, 200) || null;
      else if (key === 'SUMMARY') cur.summary = unescape(value).slice(0, 140);
      else if (key === 'LOCATION') cur.location = unescape(value).slice(0, 80);
      else if (key === 'DESCRIPTION') cur.description = unescape(value).slice(0, 1000);
      else if (key === 'CATEGORIES') cur.categories = unescape(value).slice(0, 200);
      else if (key === 'STATUS') cur.cancelled = /^cancelled$/i.test(value.trim());
      else if (key === 'EXDATE') cur.exdates = [...(cur.exdates || []), ...value.split(',').map((x) => parseDate(x, params))].slice(0, 500);
      else if (key === 'RRULE') cur.rrule = Object.fromEntries(value.split(';').map((x) => x.split('=')));
    }
    for (const e of events) {
      if (e.start && e.end == null) e.end = e.start + (e.duration || (e.allDay ? T.DAY : 0));
      delete e.duration;
    }
    return events.filter((e) => e.start && e.end >= e.start && !e.cancelled);
  }

  /** Parse a whole file, with a plain-English error when there is nothing to use. */
  function readCalendar(text) {
    if (!String(text).trim()) throw new Error('That file is empty. Export your calendar again and upload the new file.');
    if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error('That file isn’t a calendar. Upload the .ics file you exported.');
    const events = parseICS(text);
    if (!events.length) throw new Error('That calendar has no dated events. In Loop, choose “All events” and “Custom range”, then export again.');
    return events;
  }

  const CODE_RE = /\b([A-Z]{2,4})\s?(\d{3,4}[A-Z]?)\b/;
  const STRICT_RE = /(?:^|[^A-Za-z0-9])([A-Z]{2,4}\d{3,4}[A-Z]?)(?![A-Za-z0-9])/g;
  /** The one module code in a text, or null when there are none or several. */
  const onlyCode = (text) => { const found = new Set([...String(text || '').matchAll(STRICT_RE)].map((m) => m[1])); return found.size === 1 ? [...found][0] : null; };
  /** Look in the title, then the category (where Loop puts the course), then the description. */
  function moduleCode(e) {
    const sure = onlyCode(e.summary) || onlyCode(e.categories);
    if (sure) return sure;
    const spaced = (e.summary || '').match(CODE_RE); // "CA 116"
    return spaced ? spaced[1] + spaced[2] : onlyCode(e.description);
  }
  /** DCU's timetable names activities like EEN1017[2]OC/P1/01<20, 22>: P is a lab, T a tutorial, E a test, L a lecture. */
  const ACTIVITY = /(?:\[\d\])?\s*\bOC\/([A-Z])\d*(?:\/\d+)*(?:\s*<[^>]*>)?/;
  const activity = (s) => (String(s || '').match(ACTIVITY) || [])[1];
  function kindFrom(text) {
    const known = { P: 'lab', T: 'tutorial', L: 'lecture' }[activity(text)];
    if (known) return known;
    const s = text.toLowerCase();
    if (/\b(lab|practical|prac)\b/.test(s)) return 'lab';
    if (/\b(tut|tutorial|seminar|workshop)\b/.test(s)) return 'tutorial';
    return 'lecture';
  }

  const LONG = 6 * T.HOUR;
  const QUIZ = /\b(quiz|test|exam|examination)\b/i;
  const CLASS = /\b(lecture|lab|practical|prac|tutorial|tut|seminar|workshop|class)\b/i;
  const ENDING = /\s*[-–:(]*\s*\b(is due|due|opens|closes)\)?$/i;
  /** due | opens | closes | quiz | class | unsure. Moodle ends its titles with "is due", "opens" or "closes". */
  function eventType(e) {
    const s = (e.summary || '').trim();
    const last = s.match(ENDING);
    const word = last ? last[1].toLowerCase() : '';
    if (word === 'opens' || word === 'closes') return word;
    if (!word && /\battendance\b/i.test(s)) return 'attendance';
    if (word || /\b(deadline|submission)\b/i.test(s)) return 'due';
    const length = e.end - e.start;
    if (activity(s)) return length <= 0 ? 'unsure' : activity(s) === 'E' ? 'quiz' : 'class';
    if (QUIZ.test(s) && !e.rrule) return length > LONG ? 'closes' : 'quiz';
    if (length > 0 && (e.rrule || CLASS.test(s))) return 'class';
    return 'unsure';
  }
  const baseTitle = (s) => (activity(s) === 'E' ? 'Class test' : String(s || '').replace(ENDING, '').trim());
  /** Signing up or filling in a form takes minutes, whatever it is about. */
  const FORM = /\b(registration|sign[- ]?up|form|survey|questionnaire)$/i;
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const DAY_MONTH = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b(?:,?\s+(20\d\d)\b)?/gi;
  /** Modules are often copied from last year with old dates in the text. Says so when the text and the date disagree. */
  function dateDoubt(title, description, dates) {
    const days = dates.filter(Boolean).map((t) => new Date(t));
    const inTitle = [...title.matchAll(DAY_MONTH)];
    if (inTitle.length && !inTitle.some((m) => days.some((d) => d.getDate() === +m[1] && d.getMonth() === MONTHS.indexOf(m[2].toLowerCase())))) return 'The title gives a different date. Check with your lecturer.';
    const years = [...(title + ' ' + (description || '')).matchAll(DAY_MONTH)].filter((m) => m[3]).map((m) => +m[3]);
    const latest = Math.max(...years);
    if (years.length && days.every((d) => latest < d.getFullYear())) return 'Loop’s text mentions ' + latest + '. Check this date with your lecturer.';
    return null;
  }
  const workKind = (s) => (FORM.test(s) ? 'assignment' : QUIZ.test(s) ? 'quiz' : /\bproject\b/i.test(s) ? 'project' : /\blab (report|portfolio)\b/i.test(s) ? 'lab-report' : 'assignment');

  const BYDAY = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
  /** Every start of a weekly repeating event up to `limit`. Other kinds of repeat are read as a single date. */
  function startsOf(e, limit) {
    const rule = e.rrule;
    if (!rule || rule.FREQ !== 'WEEKLY') return [e.start];
    const step = Math.max(1, Math.floor(+rule.INTERVAL) || 1);
    const count = +rule.COUNT || Infinity;
    const until = rule.UNTIL ? parseDate(rule.UNTIL) : null;
    const end = until == null ? limit : Math.min(limit, /T/.test(rule.UNTIL) ? until + 1 : T.addDays(until, 1));
    const listed = (rule.BYDAY || '').split(',').map((d) => BYDAY.indexOf(d)).filter((d) => d >= 0).sort();
    const days = listed.length ? listed : [T.weekday(e.start)];
    const skip = new Set(e.exdates || []);
    const out = [];
    let n = 0;
    for (let ws = T.weekStart(e.start), i = 0; ws < end && n < count && i < 60; ws = T.addDays(ws, 7 * step), i++) {
      for (const d of days) {
        const t = T.at(T.addDays(ws, d), T.hm(e.start));
        if (t < e.start || t >= end || n >= count) continue;
        n++; // skipped dates still use up the count
        if (!skip.has(t)) out.push(t);
      }
    }
    return out;
  }
  /** 'all', 'odd', 'even' or the exact list of teaching weeks. */
  function weeksFrom(list, total) {
    const every = Array.from({ length: total }, (_, i) => i + 1);
    const same = (x) => x.length === list.length && x.every((w, i) => w === list[i]);
    if (same(every)) return 'all';
    if (same(every.filter((w) => w % 2 === 1))) return 'odd';
    if (same(every.filter((w) => w % 2 === 0))) return 'even';
    return list;
  }

  const deadlineFrom = ({ code, ...d }) => ({ ...d, moduleId: code || 'MISC', taskType: null, weight: null, effortHours: FORM.test(d.title) ? 0.25 : null, status: 'open', source: 'file' });

  /** Convert parsed events to weekly classes and dated deadlines for the review step. Without a known semester, week 1 is guessed. */
  function toImport(events, now = Date.now(), { semester: known = null } = {}) {
    const groups = new Map();
    const flags = [];
    let skipped = 0;
    const deadlines = new Map();
    const openings = [];
    // An unclear event that comes back at the same time on another week is a class.
    const slot = (e) => [e.summary, T.weekday(e.start), T.hm(e.start), T.hm(e.end)].join('|');
    const seen = new Map();
    for (const e of events) seen.set(slot(e), (seen.get(slot(e)) || new Set()).add(T.dateKey(e.start)));
    // Some calendars give every date in a series the same UID. Those need the date as well, or all but one would be lost.
    const uidDates = new Map();
    for (const e of events) if (e.uid) uidDates.set(e.uid, (uidDates.get(e.uid) || new Set()).add(e.start));
    const uidOf = (e) => (e.uid && uidDates.get(e.uid).size > 1 ? e.uid + '#' + T.dateKey(e.start) : e.uid);
    const timed = [];
    let attendance = 0, over = 0;
    for (const e of events) {
      const type = eventType(e);
      const isTimed = e.end > e.start;
      if (type === 'attendance') { attendance++; continue; }
      if (isTimed && (type === 'class' || type === 'unsure')) { timed.push({ ...e, uid: uidOf(e), unsure: type === 'unsure' && seen.get(slot(e)).size === 1 }); continue; }
      const title = baseTitle(e.summary) || 'Untitled deadline';
      const code = moduleCode(e);
      if (type === 'opens') { openings.push({ title, code, at: e.start }); continue; }
      if (known && e.end <= now && e.end < known.week1Start) { over++; continue; }
      const uid = uidOf(e);
      const id = 'ics-' + (uid || e.summary + '@' + e.start);
      const due = isTimed && type !== 'quiz' ? e.end : e.start; // a test needs the study done before it starts
      deadlines.set(id, { id, uid, code, title, due, kind: workKind(title), description: e.description, ...(type === 'unsure' ? { unsure: true } : {}) });
    }
    const loose = [];
    for (const o of openings) {
      const match = [...deadlines.values()].find((d) => d.title === o.title && d.code === o.code && d.due >= o.at);
      if (!match) loose.push(o);
      // A test sat in one go needs the study done before it opens, not before it closes.
      else if (match.kind === 'quiz' && match.due - o.at <= LONG) match.due = o.at;
      else match.opens = o.at;
    }
    for (const d of deadlines.values()) {
      const note = dateDoubt(d.title, d.description, [d.due, d.opens]);
      delete d.description;
      if (note) d.note = note;
    }
    if (attendance) flags.push({ type: 'info', id: 'attendance', message: TS.plural(attendance, 'attendance check') + (attendance === 1 ? ' was' : ' were') + ' left out. They happen during your classes, so there is nothing extra to plan.' });
    if (over) flags.push({ type: 'info', id: 'over', message: TS.plural(over, 'deadline') + ' from before ' + known.label + (over === 1 ? ' was' : ' were') + ' left out.' });
    if (loose.length) flags.push({ type: 'info', id: 'openings', message: 'Opening dates aren’t deadlines, so ' + (loose.length === 1 ? 'this was' : 'these were') + ' left out: ' + loose.slice(0, 5).map((o) => o.title).join(', ') + (loose.length > 5 ? ' and ' + (loose.length - 5) + ' more' : '') + '.' });
    const first = (timed.length ? timed : events).reduce((min, e) => Math.min(min, e.start), Infinity);
    const week1Start = T.weekStart(first);
    const weeksSince = Math.floor(T.daysBetween(week1Start, T.weekStart(now)) / 7) + 1;
    const semester = known || { label: 'Semester', week1Start: weeksSince >= 1 && weeksSince <= 15 ? week1Start : T.addDays(T.weekStart(now), -8 * 7), teachingWeeks: 12 };
    // Weeks are counted in the known semester, or from the file's own first week when that is all there is.
    const counted = known || { week1Start, teachingWeeks: 12 };
    const limit = T.addDays(TS.model.teachingWeekStart(counted, counted.teachingWeeks), 7);
    for (const e of timed) {
      if (e.end - e.start > LONG) { skipped++; continue; }
      const code = moduleCode(e);
      const start = T.hm(e.start);
      const end = T.hm(e.end);
      for (const at of startsOf(e, limit)) {
        const day = T.weekday(at);
        const key = [code || e.summary, day, start, end].join('|');
        if (!groups.has(key)) groups.set(key, { code, summary: e.summary || 'Untitled', day, start, end, room: e.location || null, weeks: new Set(), unsure: e.unsure, uid: e.uid, at, kind: kindFrom((e.summary || '') + ' ' + (e.description || '')) });
        const tw = TS.model.teachingWeek(counted, at);
        if (tw >= 1 && tw <= counted.teachingWeeks) groups.get(key).weeks.add(tw);
      }
    }
    const sure = [...groups.values()].filter((g) => !g.unsure && g.weeks.size);
    const covered = new Set(sure.flatMap((g) => [...g.weeks]));
    // A one-week export shows the pattern, not the dates, so each class is taken to run every week.
    const oneWeek = covered.size === 1 && !timed.some((e) => e.rrule);
    const last = Math.max(0, ...covered);
    if (oneWeek) flags.push({ type: 'info', id: 'one-week', message: 'This file only covers one week, so every class was set to run every week. For the exact weeks, export the whole semester.' });
    else if (last && last < counted.teachingWeeks - 1) flags.push({ type: 'info', id: 'short-file', message: 'The classes in this file stop in teaching week ' + last + '. If yours carry on, export the whole semester and upload that.' });
    const outside = [...groups.values()].filter((g) => !g.weeks.size);
    if (outside.length) flags.push({ type: 'info', id: 'outside', message: TS.plural(outside.length, 'class', 'classes') + ' in this file ' + (outside.length === 1 ? 'has' : 'have') + ' no dates in the teaching weeks of ' + (known ? semester.label : 'this semester') + ', so ' + (outside.length === 1 ? 'it was' : 'they were') + ' left out.' });

    const modules = new Map();
    const addModule = (code, name) => { if (!modules.has(code)) modules.set(code, { code, name: name || code, ects: 5, lecturer: null, hue: null, pageStatus: 'none' }); };
    const classes = [];
    let i = 0;
    for (const g of groups.values()) {
      if (!g.weeks.size) continue;
      const code = g.code || 'MISC';
      if (!modules.has(code)) {
        const name = g.code ? g.summary.replace(CODE_RE, '').replace(ACTIVITY, '').replace(/\b(lecture|lab|practical|tutorial|tut|seminar)\b/gi, '').replace(/[-–:|()]+/g, ' ').replace(/\s+/g, ' ').trim() : 'Other classes';
        addModule(code, name);
      }
      const weeks = oneWeek && !g.unsure ? 'all' : weeksFrom([...g.weeks].sort((a, b) => a - b), counted.teachingWeeks);
      const alt = weeks === 'odd' || weeks === 'even';
      const id = g.unsure ? 'ics-one-' + (g.uid || g.summary + '@' + g.at) : 'ics' + ++i + '-' + code.toLowerCase();
      const c = { id, module: code, kind: g.kind, day: g.day, start: g.start, end: g.end, room: g.room, weeks, ...(g.unsure ? { unsure: true, title: g.summary, uid: g.uid, at: g.at } : {}) };
      if (g.unsure) { /* the review step asks about this one */ }
      else if (!g.code) c.flag = { type: 'info', id: 'nocode-' + id, message: '“' + g.summary + '” has no module code, so it was filed under “Other classes”. Remove it if it isn’t a class.' };
      else if (alt) c.flag = { type: 'info', id: 'alt-' + id, message: g.summary + ' repeats every second week. It was set to ' + (weeks === 'odd' ? 'odd' : 'even') + ' teaching weeks from the file’s dates.' };
      classes.push(c);
    }
    const assessments = [...deadlines.values()].sort((a, b) => a.due - b.due).map(({ code, ...d }) => {
      addModule(code || 'MISC', code ? null : 'Other classes');
      return deadlineFrom({ code, ...d });
    });
    if (skipped) flags.push({ type: 'info', id: 'skipped', message: TS.plural(skipped, 'event') + ' longer than 6 hours (like all-day events) were left out.' });
    return { semester, modules: [...modules.values()], classes, assessments, flags, eventCount: events.length };
  }

  /* ---- Review step ---- */
  /** One-off events the file left unclear don't make a timetable. */
  const hasTimetable = (x) => x.classes.some((c) => !c.unsure);
  const fromFile = (x) => x.assessments.filter((a) => a.source === 'file');
  /** Join a timetable and a deadlines file, whichever came first. A second timetable replaces the first,
      and a second deadlines file updates the first. */
  function combine(prev, next) {
    if (!prev) return next;
    const replaces = hasTimetable(prev) && hasTimetable(next);
    if (replaces && (fromFile(next).length || !fromFile(prev).length)) return next;
    const [base, extra] = hasTimetable(prev) && !replaces ? [prev, next] : [next, prev];
    const later = new Set([...next.assessments, ...next.classes].map((x) => x.id));
    const keep = (x) => (list) => list.filter((y) => x === next || !later.has(y.id));
    const codes = new Set(base.modules.map((m) => m.code));
    const classes = [...keep(base)(base.classes), ...keep(extra)(extra.classes.filter((c) => c.unsure))];
    const assessments = [...keep(base)(base.assessments), ...keep(extra)(fromFile(extra))];
    const used = new Set([...classes.map((c) => c.module), ...assessments.map((a) => a.moduleId)]);
    const flags = new Map([...base.flags, ...(replaces ? [] : extra.flags)].filter((f) => f.id !== 'no-deadlines').map((f) => [f.id, f]));
    return {
      ...base, classes, assessments, flags: [...flags.values()],
      modules: [...base.modules, ...extra.modules.filter((m) => !codes.has(m.code) && used.has(m.code))],
      originDetail: [...new Set([base.originDetail, extra.originDetail].filter(Boolean))].join(' + '),
    };
  }

  /** What the student still has to answer about events the file left unclear. */
  function questions(imp, now) {
    const ask = (x, id, what) => ({ type: 'choice', id, message: 'What is “' + x.title + '”' + what + '?' });
    return [
      ...imp.assessments.filter((a) => a.unsure && a.due > now).map((a) => ({ ...ask(a, 'kind-' + a.id, ' on ' + T.fmtDate(a.due) + ' at ' + T.hm(a.due)),
        options: [{ value: 'deadline', label: 'A deadline' }, { value: 'skip', label: 'Not a deadline' }] })),
      ...imp.classes.filter((c) => c.unsure).map((c) => ({ ...ask(c, 'kind-' + c.id, ', ' + T.DOW_LONG[c.day] + ' ' + c.start + '–' + c.end),
        options: [{ value: 'class', label: 'A class' }, { value: 'deadline', label: 'A deadline' }, { value: 'skip', label: 'Leave it out' }] })),
    ];
  }

  /** Apply the student's answers and ticks. Nothing unticked or rejected gets through. */
  function settle(imp, { resolutions = {}, excludedDeadlines = [] } = {}) {
    const answer = (x) => (x.unsure ? resolutions['kind-' + x.id] : null);
    const clean = ({ unsure, title, at, uid, ...c }) => c;
    const assessments = imp.assessments.filter((a) => !excludedDeadlines.includes(a.id) && answer(a) !== 'skip').map(({ unsure, moduleAnswered, ...a }) => a);
    const classes = [];
    for (const c of imp.classes) {
      const as = answer(c);
      if (as === 'skip') continue;
      if (as === 'deadline') { const id = 'ics-' + (c.uid || c.title + '@' + c.at); if (!excludedDeadlines.includes(id)) assessments.push(deadlineFrom({ id, uid: c.uid || null, code: c.module, title: c.title, due: c.at, kind: workKind(c.title) })); }
      else classes.push(clean(c));
    }
    const used = new Set([...classes.map((c) => c.module), ...assessments.map((a) => a.moduleId)]);
    return { ...imp, classes, assessments, modules: imp.modules.filter((m) => m.code !== 'MISC' || used.has('MISC')) };
  }

  /* ---- Importing again ---- */
  /** The calendar an event came from: "loop.dcu.ie" in "123@loop.dcu.ie". */
  const calendarOf = (uid) => { const id = String(uid).split('#')[0]; return id.includes('@') ? id.split('@').pop().toLowerCase() : ''; };
  /**
   * Compare a newer file with the saved deadlines. Matches by UID and changes nothing itself.
   *   added:     not saved yet. `ignored` marks one the student left out before, `unsure` one the file doesn't explain.
   *   changed:   saved, but the due date or title differs: { id, saved, next }
   *   missing:   saved and still to come, inside the dates the file covers, but not in the file
   *   unchecked: saved and still to come, but this file can't tell (outside its dates, or from another calendar)
   *   back:      ids once marked "no longer in Loop" that the file lists again
   */
  function compare(state, events, now = Date.now()) {
    const imp = toImport(events, now, { semester: state.semester || null });
    const saved = (state.assessments || []).filter((a) => a.source === 'file');
    const ids = new Set(saved.map((a) => a.id));
    const classIds = new Set((state.classes || []).map((c) => c.id));
    const ignored = new Set(state.ignoredDeadlines || []);
    const incoming = new Map(imp.assessments.map((a) => [a.id, a]));
    // A timed event the file leaves unclear may be a deadline the student already confirmed.
    for (const c of imp.classes) {
      if (!c.unsure || classIds.has(c.id)) continue;
      const id = 'ics-' + (c.uid || c.title + '@' + c.at);
      incoming.set(id, deadlineFrom({ id, uid: c.uid || null, code: c.module === 'MISC' ? null : c.module, title: c.title, due: c.at, kind: workKind(c.title), unsure: true }));
    }
    const result = { added: [], changed: [], missing: [], unchecked: [], back: [], same: 0, past: 0, classes: imp.classes.filter((c) => !c.unsure).length };
    const matched = new Set();
    for (const next of incoming.values()) {
      if (!ids.has(next.id)) {
        if (next.due <= now) result.past++;
        else result.added.push({ ...next, ...(ignored.has(next.id) ? { ignored: true } : {}) });
        continue;
      }
      const old = saved.find((a) => a.id === next.id);
      if (old.uid) matched.add(calendarOf(old.uid));
      if (old.notInLoop) {
        result.back.push(old.id);
        if (old.dropped && next.due > now) { result.added.push(next); continue; }
      }
      const declined = old.declined && old.declined.due === next.due && old.declined.title === next.title;
      const differs = old.due !== next.due || old.title !== next.title;
      if (!differs || declined || old.status === 'submitted' || old.dropped) result.same++;
      else result.changed.push({ id: old.id, saved: old, next });
    }
    // Loop exports cover a limited period, so absence only means something between the file's first and last dates.
    const times = events.map((e) => e.start);
    const from = Math.min(...times), to = Math.max(...times);
    for (const a of saved) {
      if (incoming.has(a.id) || a.status === 'submitted' || a.due <= now || a.notInLoop || a.dropped) continue;
      const covered = a.uid && matched.has(calendarOf(a.uid)) && a.due >= from && a.due <= to;
      (covered ? result.missing : result.unchecked).push(a);
    }
    const byDue = (a, b) => (a.due || a.next.due) - (b.due || b.next.due);
    for (const k of ['added', 'changed', 'missing', 'unchecked']) result[k].sort(byDue);
    return { ...result, modules: imp.modules, from, to };
  }

  /**
   * The saved deadlines after the student's choices. Nothing is deleted: a dropped deadline stays on its module page.
   * choices: { add: [deadline], leave: [id], accept: [changed], decline: [changed], keep: [id], drop: [id], back: [id] }
   */
  function applyAgain(state, { add = [], leave = [], accept = [], decline = [], keep = [], drop = [], back = [] }) {
    const byId = new Map((state.assessments || []).map((a) => [a.id, { ...a }]));
    const patch = (id, p) => { if (byId.has(id)) Object.assign(byId.get(id), p); };
    for (const id of back) patch(id, { notInLoop: false });
    for (const { unsure, ignored, ...a } of add) byId.set(a.id, { ...(byId.get(a.id) || {}), ...a, dropped: false, notInLoop: false });
    for (const c of accept) patch(c.id, { due: c.next.due, title: c.next.title, note: c.next.note || null, declined: null });
    for (const c of decline) patch(c.id, { declined: { due: c.next.due, title: c.next.title } });
    for (const id of keep) patch(id, { notInLoop: true });
    for (const id of drop) patch(id, { notInLoop: true, dropped: true });
    const added = new Set(add.map((a) => a.id));
    const ignoredDeadlines = [...new Set([...(state.ignoredDeadlines || []), ...leave])].filter((id) => !added.has(id));
    return { assessments: [...byId.values()], ignoredDeadlines };
  }

  /** The text of a chosen .ics file, or an error the student can act on. */
  function readFile(file) {
    if (file.size > 2e6) return Promise.reject(new Error('That file is larger than 2 MB, which is unusual for a timetable. Check it is the right export.'));
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(new Error('The file couldn’t be read. Try exporting it again.'));
      r.readAsText(file);
    });
  }

  TS.ics = { checkFeedUrl, fetchFeed, parseICS, readCalendar, eventType, toImport, hasTimetable, combine, questions, settle, compare, applyAgain, readFile };
})();
