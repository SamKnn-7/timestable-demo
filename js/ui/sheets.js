/* Sheets and dialogs used across views. Opened through TS.openOverlay(kind, props). */
(() => {
  const TS = window.TS;
  const { html, Icon, useState, useMemo, cx } = TS;
  const T = TS.time;
  const A = TS.actions;

  const dateInputValue = (t) => T.dateKey(t);
  const parseDateInput = (v) => { const [y, m, d] = v.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };

  /* ---------------- Session ---------------- */
  function CheckInForm({ s, onDone, initial = 'done', elapsedMin }) {
    const planned = (s.end - s.start) / T.MIN;
    const [status, setStatus] = useState(initial);
    const [actual, setActual] = useState(Math.max(5, Math.round((elapsedMin || planned) / 5) * 5));
    const [fraction, setFraction] = useState(0.5);
    const save = () => { A.checkIn(s.id, status, { actualMin: status === 'missed' ? 0 : actual, fraction }); onDone && onDone(); };
    return html`<div className="stack">
      <${TS.Seg} block label="How did it go?" value=${status} onChange=${setStatus} options=${[{ value: 'done', label: 'Done' }, { value: 'partial', label: 'Partly done' }, { value: 'missed', label: 'Didn’t happen' }]} />
      ${status === 'partial' && html`<div className="field"><span className="field-label">How much of the planned work got done?</span>
        <${TS.Seg} label="Share done" value=${fraction} onChange=${setFraction} options=${[{ value: 0.25, label: 'A quarter' }, { value: 0.5, label: 'About half' }, { value: 0.75, label: 'Most of it' }]} /></div>`}
      ${status !== 'missed' && html`<div className="field"><span className="field-label">Time actually spent</span>
        <div className="form-end"><${TS.Stepper} label="Minutes spent" value=${actual} min=${5} max=${300} step=${5} format=${(v) => T.fmtDur(v)} onChange=${setActual} />
        <span className="small muted">Planned ${T.fmtDur(planned)}. This trains your estimates.</span></div></div>`}
      ${status === 'missed' && html`<p className="small muted">No problem. TimeStable will suggest a new slot for this work; you approve it before anything moves.</p>`}
      <div><button className="btn btn-primary" onClick=${save}>${status === 'missed' ? 'Find a new slot' : 'Save check-in'}</button></div>
    </div>`;
  }

  function MoveForm({ s, onDone }) {
    const st = TS.useStore();
    const now = Date.now();
    const [day, setDay] = useState(dateInputValue(s.start));
    const [time, setTime] = useState(T.hm(s.start));
    const dur = s.end - s.start;
    const start = T.at(parseDateInput(day), time);
    const check = TS.engine.checkMove(st, s, start, start + dur, now);
    return html`<div className="stack">
      <div className="when">
        <input className="input" type="date" aria-label="Day" value=${day} min=${dateInputValue(now)} onChange=${(e) => e.target.value && setDay(e.target.value)} />
        <${TS.TimeInput} label="Start time" value=${time} onChange=${setTime} />
        <span className="when-end">to ${T.hm(start + dur)}</span>
      </div>
      ${!check.ok && html`<div className="field-error">${check.error}</div>`}
      ${check.ok && check.warnings.map((w) => html`<div key=${w} className="notice notice-warn"><${Icon} name="TriangleAlert" /><div>${w}</div></div>`)}
      <div className="form-end"><button className="btn btn-primary" disabled=${!check.ok} onClick=${() => { if (A.moveSession(s.id, start, start + dur)) onDone(); }}>Move and pin</button>
        <span className="small muted">Pinned sessions stay put when the plan changes.</span></div>
    </div>`;
  }

  function SessionSheet({ id, mode: initialMode }) {
    const st = TS.useStore();
    const now = TS.useNow(15000);
    const [mode, setMode] = useState(initialMode || null);
    const s = TS.sel.session(st, id);
    if (!s) return html`<${TS.Sheet} title="Session not found" onClose=${TS.closeOverlay}><p className="muted">It may have been replanned. Close this and pick it again.</p><//>`;
    const t = TS.sel.task(st, s.taskId);
    const m = TS.sel.module(st, s.moduleId);
    const warnings = t ? TS.engine.sessionWarnings(st, s) : ['Its task no longer exists, so this session isn’t needed.'];
    const active = st.active && st.active.sessionId === id;
    const past = s.end <= now;
    const prog = t ? TS.sel.taskProgress(st, t) : null;
    const elapsed = active ? Math.round((now - st.active.startedAt) / T.MIN) : null;
    const statusBadge = { done: ['badge-ok', 'Done'], partial: ['badge-warn', 'Partly done'], missed: ['badge-danger', 'Missed'] }[s.status];
    const close = TS.closeOverlay;
    // One filled button at a time: an open form has its own, otherwise it's the likeliest next step.
    const main = mode || active || (!past && s.start - now < 2 * T.HOUR) ? null : past ? 'checkin' : 'move';
    return html`<${TS.Sheet} onClose=${close} hue=${m ? m.hue : null}
      eyebrow=${html`<${TS.ModTag} module=${m} short /><span>${TS.typeLabel(s.type)}${s.parts > 1 ? ' · part ' + s.part + ' of ' + s.parts : ''}</span>`}
      title=${s.title}
      headExtra=${html`<div className="row wrap" style=${{ gap: '8px' }}>
        <span className="mono small muted">${T.fmtDate(s.start)} · ${T.fmtRange(s.start, s.end)} · ${T.fmtDur((s.end - s.start) / T.MIN)}</span>
        ${statusBadge && html`<span className=${'badge ' + statusBadge[0]}>${statusBadge[1]}${s.actualMin ? ' · ' + T.fmtDur(s.actualMin) : ''}</span>`}
        ${s.pinned && html`<span className="badge">Pinned by you</span>`}
        ${s.usedFlex && html`<span className="badge">Uses flex time</span>`}
      </div>`}
      footer=${s.status === 'planned' ? html`
        ${!past && !active && s.start - now < 2 * T.HOUR && html`<button className=${mode ? 'btn btn-secondary' : 'btn btn-primary'} onClick=${() => A.startSession(id)}>Start now</button>`}
        ${active && html`<button className=${mode ? 'btn btn-secondary' : 'btn btn-primary'} onClick=${() => setMode('checkin')}>Finish (${T.fmtDur(Math.max(1, elapsed))})</button>`}
        <button className=${main === 'checkin' ? 'btn btn-primary' : 'btn btn-secondary'} aria-expanded=${mode === 'checkin'} onClick=${() => setMode(mode === 'checkin' ? null : 'checkin')}>${past ? 'Check in' : 'Log it'}</button>
        ${!past && html`<button className=${main === 'move' ? 'btn btn-primary' : 'btn btn-secondary'} aria-expanded=${mode === 'move'} onClick=${() => setMode(mode === 'move' ? null : 'move')}>Move</button>`}
        <${TS.Menu} label="More actions" items=${[
          { label: s.pinned ? 'Unpin (let replans move it)' : 'Pin to this time', icon: s.pinned ? 'PinOff' : 'Pin', run: () => A.togglePin(id) },
          ...(t ? [{ label: 'Needs 30 more minutes', icon: 'Hourglass', run: () => { close(); A.needsMoreTime(t.id, 30); } }, { label: 'Needs 1 more hour', icon: 'Hourglass', run: () => { close(); A.needsMoreTime(t.id, 60); } }] : []),
          ...(!past ? [{ label: 'Skip this session', icon: 'CircleX', run: () => { close(); A.checkIn(id, 'missed'); } }] : []),
        ]} />` : html`<button className="btn btn-secondary" onClick=${() => A.undoCheckIn(id)}>Undo check-in</button>`}>
      ${warnings.length > 0 && html`<div className="notice notice-warn"><${Icon} name="TriangleAlert" /><div>${warnings.join('. ')}.</div></div>`}
      ${mode === 'checkin' && html`<section className="sheet-form"><${CheckInForm} s=${s} elapsedMin=${elapsed} onDone=${close} /></section>`}
      ${mode === 'move' && html`<section className="sheet-form"><${MoveForm} s=${s} onDone=${() => setMode(null)} /></section>`}
      ${s.why && html`<section className="why"><h3 className="panel-title">Why it’s here</h3><p>${s.why}</p></section>`}
      ${t && html`<section className="stack-sm">
        <h3 className="panel-title">Task</h3>
        <dl className="kv">
          ${t.title !== s.title && html`<dt>Name</dt><dd>${t.title}</dd>`}
          ${t.weight != null && html`<dt>Weight</dt><dd>${t.weight}%${m ? ' of ' + m.code : ''}</dd>`}
          <dt>${t.type === 'examprep' ? 'Exam period' : 'Deadline'}</dt><dd>${t.type === 'examprep' ? 'Starts ' + T.fmtDate(t.due) : t.due ? T.fmtWhen(t.due, now) + ' (' + T.fmtRel(t.due, now) + ')' : 'No deadline'}</dd>
          <dt>Progress</dt><dd><div className="stack-sm"><${TS.Meter} value=${prog.pct} hue=${m && m.hue} label="Task progress" /><span>${T.fmtDur(prog.done)} of ${T.fmtDur(prog.est)} estimated</span></div></dd>
          ${t.description && html`<dt>Notes</dt><dd>${t.description}</dd>`}
        </dl>
        ${t.subtasks && t.subtasks.length > 0 && html`<div className="subtasks">${t.subtasks.map((x) => html`<label key=${x.id} className=${cx('subtask', x.done && 'done')}><input type="checkbox" checked=${x.done} onChange=${() => A.toggleSubtask(t.id, x.id)} /><span>${x.title}</span></label>`)}</div>`}
        ${t.type === 'prelab' && m && m.labChecklist && html`<div className="prelab"><h3 className="panel-title">Pre-lab checklist <span className="faint">from the lab sheet</span></h3><ol>${m.labChecklist.map((c) => html`<li key=${c}>${c}</li>`)}</ol></div>`}
        <div><button className="link-btn small" onClick=${() => { close(); TS.go('tasks'); setTimeout(() => TS.openOverlay('task', { id: t.id }), 50); }}>Open task details</button></div>
      </section>`}
    <//>`;
  }

  /* ---------------- Fixed occurrence ---------------- */
  function OccurrenceSheet({ occKey, from }) {
    const st = TS.useStore();
    const now = Date.now();
    const [mode, setMode] = useState(null);
    const occ = useMemo(() => TS.model.expandFixed(st, T.addDays(from, -1), T.addDays(from, 3)).find((o) => o.key === occKey), [st, occKey, from]);
    const [day, setDay] = useState(occ ? dateInputValue(occ.start) : '');
    const [start, setStart] = useState(occ ? T.hm(occ.start) : '09:00');
    const [end, setEnd] = useState(occ ? T.hm(occ.end) : '10:00');
    const [note, setNote] = useState('');
    if (!occ) return html`<${TS.Sheet} title="Not found" onClose=${TS.closeOverlay}><p className="muted">This event no longer exists.</p><//>`;
    const close = TS.closeOverlay;
    const m = occ.moduleId ? TS.sel.module(st, occ.moduleId) : null;
    const related = st.tasks.filter((t) => t.anchorKey === occ.key);
    const hasEx = st.exceptions.some((e) => e.key === occ.key);
    const newStart = day ? T.at(parseDateInput(day), start) : 0;
    const newEnd = day ? T.at(parseDateInput(day), end) : 0;
    const isClass = occ.source === 'class';
    return html`<${TS.Sheet} onClose=${close} hue=${m ? m.hue : null}
      eyebrow=${html`${m && html`<${TS.ModTag} module=${m} short />`}<span>${isClass ? 'Fixed class' : occ.source === 'block' ? 'Unavailable' : 'Fixed commitment'}</span>`}
      title=${isClass ? m.name + ' · ' + TS.model.KIND_LABEL[occ.kind] : occ.title}
      headExtra=${html`<div className="row wrap" style=${{ gap: '8px' }}>
        <span className="mono small muted">${T.fmtDate(occ.start)} · ${T.fmtRange(occ.start, occ.end)}${occ.room ? ' · ' + occ.room : ''}</span>
        ${occ.cancelled && html`<span className="badge badge-danger">Cancelled</span>`}${occ.moved && html`<span className="badge">Moved</span>`}
      </div>`}
      footer=${isClass ? html`
        ${hasEx ? html`<button className="btn btn-secondary" onClick=${() => { close(); A.restoreOccurrence(occ.key); }}>Restore usual time</button>` : html`
          <button className="btn btn-secondary" aria-expanded=${mode === 'cancel'} onClick=${() => setMode(mode === 'cancel' ? null : 'cancel')}>It’s cancelled</button>
          <button className="btn btn-secondary" aria-expanded=${mode === 'move'} onClick=${() => setMode(mode === 'move' ? null : 'move')}>It moved</button>`}`
        : occ.source === 'block' ? html`<button className="btn btn-danger" onClick=${() => { close(); A.removeBlock(occ.blockId); }}>Remove</button>`
        : html`<button className="btn btn-secondary" onClick=${() => { close(); TS.go('preferences'); }}>Edit commitments</button>`}>
      <p className="small muted">${isClass ? 'Classes are fixed. TimeStable never moves them; tell it when the university does.' : 'Fixed commitments are never moved by the planner.'}</p>
      ${occ.note && html`<p>${occ.note}</p>`}
      ${mode === 'cancel' && html`<section className="sheet-form stack">
        <div className="field"><label className="field-label" htmlFor="oc-note">Note (optional)</label><input id="oc-note" className="input" value=${note} placeholder="e.g. Lecturer ill, recording on Loop" onChange=${(e) => setNote(e.target.value)} /></div>
        <div><button className="btn btn-primary" onClick=${() => { close(); A.cancelOccurrence(occ, note); }}>Mark this one cancelled</button></div>
        <p className="small muted">Only ${T.fmtDate(occ.start)} is affected. Work that depended on it gets re-checked.</p>
      </section>`}
      ${mode === 'move' && html`<section className="sheet-form stack">
        <div className="when"><input className="input" type="date" aria-label="New day" value=${day} onChange=${(e) => e.target.value && setDay(e.target.value)} />
          <${TS.TimeInput} label="New start" value=${start} onChange=${setStart} /><span className="when-to">to</span><${TS.TimeInput} label="New end" value=${end} onChange=${setEnd} invalid=${newEnd <= newStart} /></div>
        ${newEnd <= newStart && html`<div className="field-error" role="alert">The end must be after the start.</div>`}
        <div className="field"><label className="field-label" htmlFor="om-note">Note (optional)</label><input id="om-note" className="input" value=${note} placeholder="e.g. Lab swapped with Group B" onChange=${(e) => setNote(e.target.value)} /></div>
        <div><button className="btn btn-primary" disabled=${newEnd <= newStart} onClick=${() => { close(); A.moveOccurrence(occ, newStart, newEnd, note); }}>Save the new time</button></div>
      </section>`}
      ${isClass && html`<dl className="kv">
        <dt>Module</dt><dd>${m.code} ${m.name}</dd>
        ${m.lecturer && html`<dt>Lecturer</dt><dd>${m.lecturer}</dd>`}
        <dt>Room</dt><dd>${occ.room || html`<span className="badge badge-warn">TBC</span>`}</dd>
        <dt>Teaching week</dt><dd>Week ${occ.teachingWeek}</dd>
      </dl>`}
      ${related.length > 0 && html`<section className="stack-sm"><h3 className="panel-title">Work tied to this ${occ.kind}</h3>
        ${related.map((t) => { const ss = st.sessions.filter((x) => x.taskId === t.id && x.status === 'planned'); return html`<div key=${t.id} className="tied">
          <span>${t.title}</span>
          <span className="mono">${ss.length ? ss.map((x) => T.fmtDate(x.start) + ' ' + T.hm(x.start)).join(', ') : t.status === 'done' ? 'Done' : 'Not placed'}</span></div>`; })}
      </section>`}
    <//>`;
  }

  /* ---------------- Replan proposal ---------------- */
  function ReplanSheet() {
    const st = TS.useStore();
    const p = st.proposal;
    if (!p) return null;
    const mod = (id) => TS.sel.module(st, id);
    const label = { moved: 'Moved', added: 'Added', removed: 'Removed' };
    const groups = Object.keys(label).map((type) => ({ type, changes: p.diff.changes.filter((c) => c.type === type) })).filter((g) => g.changes.length);
    return html`<${TS.Sheet} onClose=${() => A.hideProposal()} eyebrow="Proposed change to your plan" title=${p.reason}
      headExtra=${p.detail && html`<p className="small muted">${p.detail}</p>`}
      footer=${html`<button className="btn btn-primary" onClick=${() => { TS.closeOverlay(); A.acceptProposal(); }}>Apply ${TS.plural(p.diff.changes.length, 'change')}</button>
        <button className="btn btn-secondary" onClick=${() => { TS.closeOverlay(); A.rejectProposal(); }}>Keep my current plan</button>`}>
      <p className="diff-sum">${[...groups.map((g) => g.changes.length + ' ' + label[g.type].toLowerCase()), p.diff.unchanged + ' unchanged'].join(', ')}.</p>
      ${p.warning && html`<div className="notice notice-warn"><${Icon} name="TriangleAlert" /><div>${p.warning}</div></div>`}
      <p className="small muted">Classes, shifts and anything you pinned stay where they are${p.plan.report.released.length ? ', except where a pinned session now clashes with a class (marked below)' : ''}. Nothing changes until you apply it.</p>
      ${groups.map((g) => html`<section key=${g.type}>
        <h3 className="panel-title">${label[g.type]} <span className="faint">${g.changes.length}</span></h3>
        <div className="diff-list">${g.changes.map((c, i) => { const m = mod(c.moduleId); return html`<div key=${i} className="diff">
          <div className="diff-title">${m && html`<${TS.Pip} hue=${m.hue} />`}<span>${c.title}${m && html` <span className="faint">${m.code}</span>`}</span></div>
          <div className="times">${c.type === 'moved' ? html`<s>${T.fmtDate(c.from.start)} ${T.hm(c.from.start)}</s><span className="to"><${Icon} name="ArrowRight" size=${14} /><span className="sr-only">to</span><b>${T.fmtDate(c.to.start)} ${T.fmtRange(c.to.start, c.to.end)}</b></span>`
            : c.type === 'added' ? html`<b>${T.fmtDate(c.to.start)} ${T.fmtRange(c.to.start, c.to.end)}</b>`
            : html`<s>${T.fmtDate(c.from.start)} ${T.fmtRange(c.from.start, c.from.end)}</s>${c.wasPinned ? '' : html`<span>${p.plan.tasks.some((t) => t.id === c.taskId && t.status !== 'done') ? 'Can’t stay at this time' : 'No longer needed'}</span>`}`}</div>
          ${c.wasPinned && html`<span style=${{ color: 'var(--warn)' }}>You had pinned this. It clashes with a fixed class now.</span>`}
        </div>`; })}</div></section>`)}
      ${(p.unfit || []).length > 0 && html`<section>
        <h3 className="panel-title">Won’t fit <span className="faint">${p.unfit.length}</span></h3>
        <div className="diff-list">${p.unfit.map((u) => html`<div key=${u.taskId} className="diff"><span className="diff-title">${u.title}</span><span>${T.fmtDur(u.minutes)} short before ${T.fmtWhen(u.due)}. ${u.reason.text}</span></div>`)}</div></section>`}
    <//>`;
  }

  /* ---------------- Add task ---------------- */
  function AddTaskDialog({ moduleId }) {
    const st = TS.useStore();
    const mods = st.modules.filter((m) => m.include !== false);
    const now = Date.now();
    const [f, setF] = useState({ title: '', moduleId: moduleId || (mods[0] && mods[0].id), type: 'assignment', hasDue: true, dueDay: dateInputValue(T.addDays(now, 5)), dueTime: '17:00', estimate: 120, weight: '', dependsOn: '', description: '' });
    const [err, setErr] = useState(null);
    const set = (patch) => setF({ ...f, ...patch });
    const deps = st.tasks.filter((t) => t.status !== 'done' && t.moduleId === f.moduleId);
    const submit = (e) => {
      e && e.preventDefault();
      if (!f.title.trim()) { setErr('Give the task a name.'); return; }
      const due = f.hasDue ? T.at(parseDateInput(f.dueDay), f.dueTime) : null;
      if (due && due <= now) { setErr('The deadline is in the past.'); return; }
      if (f.weight !== '' && (isNaN(+f.weight) || +f.weight < 0 || +f.weight > 100)) { setErr('Weight must be between 0 and 100.'); return; }
      TS.closeOverlay();
      A.addTask({ ...f, due, dependsOn: f.dependsOn ? [f.dependsOn] : [] });
    };
    return html`<${TS.Dialog} title="Add a task or deadline" sub="It gets split into sessions and placed around your week. You’ll see the changes before they’re applied." onClose=${TS.closeOverlay}
      footer=${html`<button className="btn btn-ghost" onClick=${TS.closeOverlay}>Cancel</button><button className="btn btn-primary" onClick=${submit}>Add and plan it</button>`}>
      <form className="form-grid" onSubmit=${submit}>
        <div className="field span-2"><label className="field-label" htmlFor="at-title">What is it?</label><input id="at-title" className="input" data-autofocus value=${f.title} placeholder="e.g. Problem set 4" onChange=${(e) => set({ title: e.target.value })} /></div>
        <div className="field"><label className="field-label" htmlFor="at-mod">Module</label><select id="at-mod" className="select" value=${f.moduleId} onChange=${(e) => set({ moduleId: e.target.value, dependsOn: '' })}>${mods.map((m) => html`<option key=${m.id} value=${m.id}>${m.code} ${m.name}</option>`)}</select></div>
        <div className="field"><label className="field-label" htmlFor="at-type">Type</label><select id="at-type" className="select" value=${f.type} onChange=${(e) => set({ type: e.target.value })}>${['assignment', 'programming', 'problems', 'labreport', 'reading', 'revision'].map((k) => html`<option key=${k} value=${k}>${TS.typeLabel(k)}</option>`)}</select></div>
        <div className="field span-2"><${TS.Switch} id="at-hasdue" checked=${f.hasDue} onChange=${(v) => set({ hasDue: v })} label="It has a deadline" /></div>
        ${f.hasDue && html`<div className="field"><span className="field-label">Deadline</span><div className="row wrap"><input className="input" type="date" aria-label="Due date" value=${f.dueDay} min=${dateInputValue(now)} onChange=${(e) => e.target.value && set({ dueDay: e.target.value })} /><${TS.TimeInput} label="Due time" value=${f.dueTime} onChange=${(v) => set({ dueTime: v })} /></div></div>`}
        ${f.hasDue && html`<div className="field"><label className="field-label" htmlFor="at-w">Weight <span className="faint" style=${{ fontWeight: 400 }}>(% of module, optional)</span></label><input id="at-w" className="input mono" inputMode="numeric" value=${f.weight} onChange=${(e) => set({ weight: e.target.value.replace(/[^\d.]/g, '') })} /></div>`}
        <div className="field"><span className="field-label">Estimated effort</span><${TS.Stepper} label="Estimate" value=${f.estimate} min=${15} max=${1800} step=${f.estimate >= 240 ? 60 : 15} format=${(v) => T.fmtDur(v)} onChange=${(v) => set({ estimate: v })} /><span className="field-hint">Your ratings for this module adjust future suggestions, not this number.</span></div>
        <div className="field"><label className="field-label" htmlFor="at-dep">Must come after <span className="faint" style=${{ fontWeight: 400 }}>(optional)</span></label><select id="at-dep" className="select" value=${f.dependsOn} onChange=${(e) => set({ dependsOn: e.target.value })}><option value="">Nothing</option>${deps.map((t) => html`<option key=${t.id} value=${t.id}>${t.title}</option>`)}</select></div>
        <div className="field span-2"><label className="field-label" htmlFor="at-desc">Notes <span className="faint" style=${{ fontWeight: 400 }}>(optional)</span></label><textarea id="at-desc" className="textarea" style=${{ minHeight: '64px' }} value=${f.description} onChange=${(e) => set({ description: e.target.value })}></textarea></div>
        ${err && html`<div className="field-error span-2" role="alert">${err}</div>`}
        <button type="submit" hidden>Add</button>
      </form>
    <//>`;
  }

  /* ---------------- Unavailable ---------------- */
  function UnavailableDialog({ day }) {
    const now = Date.now();
    const [d, setD] = useState(dateInputValue(day || now));
    const [start, setStart] = useState('14:00');
    const [end, setEnd] = useState('18:00');
    const [note, setNote] = useState('');
    const s = T.at(parseDateInput(d), start), e = T.at(parseDateInput(d), end);
    const bad = e <= s;
    return html`<${TS.Dialog} title="Mark yourself unavailable" sub="Sessions in this time move elsewhere. Classes aren’t changed; cancel those separately if needed." onClose=${TS.closeOverlay}
      footer=${html`<button className="btn btn-ghost" onClick=${TS.closeOverlay}>Cancel</button><button className="btn btn-primary" disabled=${bad} onClick=${() => { TS.closeOverlay(); A.addBlock(s, e, note.trim() || 'Unavailable'); }}>Block this time</button>`}>
      <div className="when"><input className="input" type="date" aria-label="Day" value=${d} min=${dateInputValue(now)} onChange=${(ev) => ev.target.value && setD(ev.target.value)} />
        <${TS.TimeInput} label="From" value=${start} onChange=${setStart} /><span className="when-to">to</span><${TS.TimeInput} label="Until" value=${end} onChange=${setEnd} invalid=${bad} /></div>
      ${bad && html`<div className="field-error">The end must be after the start.</div>`}
      <div className="field"><label className="field-label" htmlFor="ua-note">Reason (only you see this)</label><input id="ua-note" className="input" value=${note} placeholder="e.g. Dentist, travelling home" onChange=${(ev) => setNote(ev.target.value)} /></div>
    <//>`;
  }

  function OverlayHost() {
    const ov = TS.useOverlay();
    const proposal = TS.useStore((s) => s.proposal);
    if (ov) {
      const P = ov.props;
      switch (ov.kind) {
        case 'session': return html`<${SessionSheet} key=${ov.key} ...${P} />`;
        case 'occurrence': return html`<${OccurrenceSheet} key=${ov.key} ...${P} />`;
        case 'addTask': return html`<${AddTaskDialog} key=${ov.key} ...${P} />`;
        case 'unavailable': return html`<${UnavailableDialog} key=${ov.key} ...${P} />`;
        case 'task': return TS.TaskSheet ? html`<${TS.TaskSheet} key=${ov.key} ...${P} />` : null;
        case 'importAgain': return TS.ImportAgainSheet ? html`<${TS.ImportAgainSheet} key=${ov.key} ...${P} />` : null;
        case 'upgrade': return TS.UpgradeDialog ? html`<${TS.UpgradeDialog} key=${ov.key} ...${P} />` : null;
        case 'shareResults': return html`<${TS.ShareResultsDialog} key=${ov.key} />`;
        default: return null;
      }
    }
    if (proposal && proposal.open) return html`<${ReplanSheet} />`;
    return null;
  }

  Object.assign(TS, { OverlayHost, CheckInForm, parseDateInput, dateInputValue });
})();
