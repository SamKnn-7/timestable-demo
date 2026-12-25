/* Insights: where the week goes, derived only from recorded data. */
(() => {
  const TS = window.TS;
  const { html, useState, useMemo, cx } = TS;
  const T = TS.time;

  const CATS = {
    work: { label: 'Work', color: 'var(--cat-work)', kinds: ['work'] },
    move: { label: 'Exercise & sport', color: 'var(--cat-move)', kinds: ['gym', 'sport'] },
    soc: { label: 'Societies', color: 'var(--cat-soc)', kinds: ['society'] },
    other: { label: 'Other commitments', color: 'var(--cat-other)', kinds: ['personal'] },
  };
  const catOfKind = (k) => Object.keys(CATS).find((c) => CATS[c].kinds.includes(k)) || 'other';

  /** Allocation for one week. mode 'planned' uses the plan; 'logged' uses check-ins (classes counted as scheduled once they've happened). */
  function allocate(st, ws, mode, now) {
    const we = T.addDays(ws, 7);
    const occ = TS.model.expandFixed(st, ws, we).filter((o) => !o.cancelled && o.source !== 'block' && (mode === 'planned' || o.end <= now));
    const sessions = st.sessions.filter((s) => s.start >= ws && s.start < we && (mode === 'planned' ? true : (s.status === 'done' || s.status === 'partial')));
    const cats = new Map();
    const get = (id, base) => { if (!cats.has(id)) cats.set(id, { id, minutes: 0, classMin: 0, studyMin: 0, sessions: 0, items: new Map(), ...base }); return cats.get(id); };
    const slots = Array.from({ length: 168 }, () => new Map());
    const addSlots = (start, end, id) => {
      for (let t = start; t < end;) {
        const h = Math.floor((t - ws) / T.HOUR);
        const next = Math.min(end, ws + (h + 1) * T.HOUR);
        if (h >= 0 && h < 168) slots[h].set(id, (slots[h].get(id) || 0) + (next - t));
        t = next;
      }
    };
    for (const o of occ) {
      const min = (o.end - o.start) / T.MIN;
      if (o.source === 'class') {
        const m = TS.sel.module(st, o.moduleId);
        const c = get(o.moduleId, { label: m.code, name: m.name, hue: m.hue, module: true });
        c.minutes += min; c.classMin += min;
        c.items.set(TS.model.KIND_LABEL[o.kind] + 's', (c.items.get(TS.model.KIND_LABEL[o.kind] + 's') || 0) + min);
        addSlots(o.start, o.end, 'c:' + o.moduleId);
      } else {
        const id = catOfKind(o.kind);
        const c = get(id, { label: CATS[id].label, color: CATS[id].color });
        c.minutes += min; c.items.set(o.title, (c.items.get(o.title) || 0) + min);
        addSlots(o.start, o.end, 'k:' + id);
      }
    }
    for (const s of sessions) {
      const min = mode === 'planned' ? (s.end - s.start) / T.MIN : s.actualMin || 0;
      const m = TS.sel.module(st, s.moduleId);
      if (!m) continue;
      const c = get(s.moduleId, { label: m.code, name: m.name, hue: m.hue, module: true });
      c.minutes += min; c.studyMin += min; c.sessions++;
      const k = TS.typeLabel(s.type);
      c.items.set(k, (c.items.get(k) || 0) + min);
      addSlots(s.start, s.end, 's:' + s.moduleId);
    }
    const list = [...cats.values()].filter((c) => c.minutes > 0).sort((a, b) => (!!b.module - !!a.module) || b.minutes - a.minutes);
    const total = TS.sum(list, (c) => c.minutes);
    const hourly = slots.map((m) => { let best = null, v = 0; for (const [k, x] of m) if (x > v) { v = x; best = k; } return best; });
    return { list, total, hourly, occ, sessions };
  }

  /** The week as one bar. It repeats the list below it, so it is a picture for screen readers and a shortcut for the mouse. */
  function WeekBar({ list, total, selected, onSelect }) {
    const pct = (c) => Math.round((c.minutes / total) * 100) + '%';
    return html`<div className="weekbar" role="img" aria-label=${'The week in one bar: ' + list.map((c) => c.label + ' ' + pct(c)).join(', ')}>
      ${list.map((c) => html`<div key=${c.id} className=${cx('weekbar-seg', c.module && 'm', selected === c.id && 'is-on')} style=${{ flexGrow: c.minutes, ...(c.module ? { '--h': c.hue } : null) }}
        title=${(c.module ? c.label + ' ' + c.name : c.label) + ': ' + T.fmtHours(c.minutes) + ', ' + pct(c)} onClick=${() => onSelect(selected === c.id ? null : c.id)}>
        <span><b>${c.label}</b>${T.fmtHours(c.minutes)}</span></div>`)}
    </div>`;
  }

  function TimeRow({ c, total, max, on, onSelect }) {
    const width = (min) => ({ width: (min / max) * 100 + '%' });
    return html`<div className="time-item">
      <button type="button" className=${cx('time-row', c.module && 'm')} style=${c.module ? { '--h': c.hue } : null} aria-pressed=${on} onClick=${onSelect}>
        <span className="time-name">${c.module ? html`<span className="faint">${c.label}</span> ${c.name}` : c.label}</span>
        <span className="time-bar" aria-hidden="true">${c.module
          ? html`${c.classMin > 0 && html`<i style=${width(c.classMin)}></i>`}${c.studyMin > 0 && html`<i className="is-study" style=${width(c.studyMin)}></i>`}`
          : html`<i style=${{ ...width(c.minutes), background: c.color }}></i>`}</span>
        <span className="v">${T.fmtHours(c.minutes)}</span><span className="v faint">${Math.round((c.minutes / total) * 100)}%</span>
      </button>
      ${on && html`<div className="breakdown">
        ${c.module && html`<div className="row-between"><b>Classes ${T.fmtHours(c.classMin)}, study ${T.fmtHours(c.studyMin)}</b></div>`}
        ${[...c.items.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => html`<div key=${k} className="row-between"><span>${k}</span><span>${T.fmtHours(v)}</span></div>`)}
        ${c.module && html`<a className="small" href=${'#module-' + c.id.toLowerCase()}>Open ${c.label}</a>`}</div>`}
    </div>`;
  }

  function freeBefore(st, now, until) {
    const p = st.prefs;
    const fixed = TS.model.expandFixed(st, now, until).filter((o) => !o.cancelled);
    const busy = [...fixed, ...st.sessions.filter((s) => s.status === 'planned' && s.end > now)].map((o) => ({ start: o.start, end: o.end }));
    let total = 0;
    for (let d = T.dayStart(now); d < until; d = T.addDays(d, 1)) {
      const ws = Math.max(now, T.at(d, p.dayStart)), we = Math.min(until, T.at(d, p.dayEnd));
      if (we > ws) total += TS.iv.total(TS.iv.subtract([{ start: ws, end: we }], busy).filter((i) => i.end - i.start >= 30 * T.MIN));
    }
    return total / T.MIN;
  }

  function InsightsView() {
    const st = TS.useStore();
    const now = TS.useNow(60000);
    const [period, setPeriod] = useState('this');
    const [mode, setMode] = useState('planned');
    const [selected, setSelected] = useState(null);
    const ws = period === 'this' ? T.weekStart(now) : T.addDays(T.weekStart(now), 7);
    const data = useMemo(() => allocate(st, ws, mode, now), [st, ws, mode, Math.floor(now / 600000)]);
    const logs = st.log.filter((l) => l.status !== 'missed' && l.actualMin);

    /* Derived insights (only from records) */
    const insights = [];
    const mods = data.list.filter((c) => c.module);
    if (mods.length) {
      const top = mods.slice().sort((a, b) => b.minutes - a.minutes)[0];
      insights.push(html`<span><b>${top.label} ${top.name}</b> takes the most time ${mode === 'planned' ? 'in this plan' : 'so far'}: <b>${T.fmtHours(top.minutes)}</b> (${T.fmtHours(top.classMin)} classes, ${T.fmtHours(top.studyMin)} study).</span>`);
    }
    const dayTotals = Array.from({ length: 7 }, (_, i) => { const d = T.addDays(ws, i), e = T.addDays(d, 1); return TS.sum(data.occ.filter((o) => o.start >= d && o.start < e), (o) => (o.end - o.start) / T.MIN) + TS.sum(data.sessions.filter((s) => s.start >= d && s.start < e), (s) => (mode === 'planned' ? (s.end - s.start) / T.MIN : s.actualMin || 0)); });
    const wkAvg = TS.sum(dayTotals.slice(0, 5)) / 5;
    const maxI = dayTotals.indexOf(Math.max(...dayTotals));
    if (wkAvg > 0 && dayTotals[maxI] >= wkAvg * 1.25) insights.push(html`<span>Your week is heaviest on <b>${T.DOW_LONG[maxI]}</b>: <b>${T.fmtHours(dayTotals[maxI])}</b> of classes, commitments and study, against a weekday average of ${T.fmtHours(wkAvg)}.</span>`);
    const classMin = TS.sum(data.list, (c) => c.classMin || 0), studyMin = TS.sum(data.list, (c) => c.studyMin || 0);
    if (classMin + studyMin > 0) insights.push(html`<span>Independent study is <b>${Math.round((studyMin / (classMin + studyMin)) * 100)}%</b> of your academic time ${mode === 'planned' ? 'in this plan' : 'logged'} (${T.fmtHours(studyMin)} study, ${T.fmtHours(classMin)} classes).</span>`);
    const nextBig = st.tasks.filter((t) => t.status !== 'done' && t.due && t.due > now && t.assessmentId && (t.weight || 0) >= 10).sort((a, b) => a.due - b.due)[0];
    if (nextBig && period === 'this') {
      const free = freeBefore(st, now, nextBig.due);
      const left = Math.max(0, TS.model.taskEstimate(nextBig) - (nextBig.done || 0));
      insights.push(html`<span>You have <b>${T.fmtHours(free)}</b> of unplanned time in your study window before <b>${nextBig.title}</b> is due (${T.fmtWhen(nextBig.due, now)}). About ${T.fmtHours(left)} of it is still to do.</span>`);
    }
    const byType = new Map();
    for (const l of logs) { const k = TS.typeLabel(l.type); const v = byType.get(k) || { n: 0, planned: 0, actual: 0 }; v.n++; v.planned += l.plannedMin; v.actual += l.actualMin; byType.set(k, v); }
    const estRows = [...byType.entries()].sort((a, b) => b[1].n - a[1].n);
    const strong = estRows.find(([, v]) => v.n >= 3 && Math.abs(v.actual / v.planned - 1) >= 0.15);
    if (strong) { const r = strong[1].actual / strong[1].planned - 1; insights.push(html`<span><b>${strong[0]}</b> sessions take about <b>${Math.round(Math.abs(r) * 100)}% ${r > 0 ? 'longer' : 'less time'}</b> than planned (${strong[1].n} logged).</span>`); }

    const days14 = Array.from({ length: 14 }, (_, i) => { const d = T.addDays(T.dayStart(now), i - 13); return { d, min: TS.sum(logs.filter((l) => T.sameDay(l.sessionStart || l.at, d)), (l) => l.actualMin) }; });
    const maxDay = Math.max(30, ...days14.map((x) => x.min));
    const loadMax = Math.max(60, ...dayTotals);
    const ranked = data.list.slice().sort((a, b) => b.minutes - a.minutes);
    const otherMin = data.total - classMin - studyMin;
    const split = [[classMin, 'classes'], [studyMin, 'study'], [otherMin, 'other commitments']].filter(([v]) => v > 0).map(([v, l]) => T.fmtHours(v) + ' ' + l);
    const select = (id) => setSelected(selected === id ? null : id);

    return html`<div className="page">
      <header className="page-head">
        <div><h1 className="h1">Where your time goes</h1></div>
        <div className="page-actions">
          <${TS.Seg} label="Week" value=${period} onChange=${(v) => { setPeriod(v); setSelected(null); }} options=${[{ value: 'this', label: 'This week' }, { value: 'next', label: 'Next week' }]} />
          <${TS.Seg} label="Source" value=${mode} onChange=${(v) => { setMode(v); setSelected(null); }} options=${[{ value: 'planned', label: 'Planned' }, { value: 'logged', label: 'Logged' }]} />
        </div>
      </header>
      ${mode === 'logged' && !logs.length && html`<p className="ins-note"><strong>No study logged yet.</strong> Check in after sessions and this view fills in. Until then it only shows classes and commitments that have already happened (counted as scheduled; attendance isn’t tracked).</p>`}
      <section aria-label="Total">
        <p className="ins-total"><b>${T.fmtHours(data.total)}</b> ${mode === 'logged' ? 'logged so far' : period === 'this' ? 'planned this week' : 'planned next week'}</p>
        ${ranked.length === 0 ? html`<p className="muted">Nothing to show for this week yet.</p>` : html`<${TS.Fragment}>
          <p className="muted">${split.join(', ')}.</p>
          <${WeekBar} list=${ranked} total=${data.total} selected=${selected} onSelect=${setSelected} />
          <div role="group" aria-label="Categories">${ranked.map((c) => html`<${TimeRow} key=${c.id} c=${c} total=${data.total} max=${ranked[0].minutes} on=${selected === c.id} onSelect=${() => select(c.id)} />`)}</div>
          <p className="ins-key"><span><span className="key pat-class"></span>Classes and fixed time</span><span><span className="key pat-study"></span>Study</span><span>Select a row to see what’s in it.</span></p>
        <//>`}
      </section>

      <div className="ins-grid">
        <section><h2 className="h3">Patterns this week</h2>
          ${insights.length ? insights.map((x, i) => html`<p key=${i} className="insight">${x}</p>`) : html`<p className="small muted">Insights appear once there is something in this week to compare.</p>`}
        </section>
        <section><h2 className="h3">Load by day</h2>
          <div className="dayload">${dayTotals.map((tot, i) => { const d = T.addDays(ws, i), e = T.addDays(d, 1); const cls = TS.sum(data.occ.filter((o) => o.source === 'class' && o.start >= d && o.start < e), (o) => (o.end - o.start) / T.MIN); const oth = TS.sum(data.occ.filter((o) => o.source !== 'class' && o.start >= d && o.start < e), (o) => (o.end - o.start) / T.MIN); const stu = tot - cls - oth;
            return html`<div key=${i} className="dayload-row"><span>${T.DOW[i]}</span><div className="bars" role="img" aria-label=${T.DOW_LONG[i] + ': ' + T.fmtHours(cls) + ' classes, ' + T.fmtHours(stu) + ' study, ' + T.fmtHours(oth) + ' other'}>
              ${[[cls, 'pat-class'], [stu, 'pat-study'], [oth, 'pat-other']].map(([v, k]) => v > 0 && html`<i key=${k} className=${k} style=${{ width: (v / loadMax) * 100 + '%' }}></i>`)}</div><span className="v">${T.fmtHours(tot)}</span></div>`; })}</div>
          <p className="ins-key"><span><span className="key pat-class"></span>Classes</span><span><span className="key pat-study"></span>Study</span><span><span className="key pat-other"></span>Work and activities</span></p>
        </section>
        <section><h2 className="h3">Estimates and actual time</h2>
          ${estRows.length === 0 ? html`<p className="small muted">Log a few sessions with the time they really took, and this compares them with the plan by type of work. It needs at least three of a kind before it says anything.</p>`
          : html`<table className="tbl"><thead><tr><th>Type</th><th>Logged</th><th>Planned</th><th>Actual</th><th>Diff.</th></tr></thead><tbody>
            ${estRows.map(([k, v]) => { const r = v.actual / v.planned - 1; return html`<tr key=${k}><td>${k}</td><td className="mono">${v.n}</td><td className="mono">${T.fmtHours(v.planned)}</td><td className="mono">${T.fmtHours(v.actual)}</td><td className="mono">${r >= 0 ? '+' : '−'}${Math.round(Math.abs(r) * 100)}%${v.n < 3 ? '*' : ''}</td></tr>`; })}
          </tbody></table><p className="xs faint" style=${{ marginTop: '8px' }}>* Fewer than three sessions, so treat it as a hint.</p>`}
        </section>
        <section><h2 className="h3">Consistency, last 14 days</h2>
          <div className="streak" role="img" aria-label=${'Logged study for the last 14 days: ' + (days14.filter((x) => x.min).map((x) => T.fmtDate(x.d) + ' ' + T.fmtDur(x.min)).join(', ') || 'nothing yet')}>${days14.map((x) => html`<span key=${x.d} title=${T.fmtDate(x.d) + ': ' + (x.min ? T.fmtDur(x.min) : 'nothing logged')} style=${x.min ? { background: `color-mix(in oklab, var(--fill) ${Math.round(25 + (x.min / maxDay) * 75)}%, var(--track))` } : null}></span>`)}</div>
          <p className="small muted">${logs.length ? 'Studied on ' + TS.plural(days14.filter((x) => x.min).length, 'day') + ' of the last 14, ' + T.fmtHours(TS.sum(days14, (x) => x.min)) + ' in total.' : 'Nothing logged yet. Each square fills in on days you check in study.'}</p>
        </section>
      </div>
    </div>`;
  }

  TS.InsightsView = InsightsView;
  TS.analytics = { allocate };
})();
