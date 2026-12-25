/* Import a newer calendar file: compare it with the saved deadlines, then save what the student accepts. */
(() => {
  const TS = window.TS;
  const { html, Icon, useState } = TS;
  const T = TS.time;
  const A = TS.actions;

  function Row({ tag, tone, title, children }) {
    return html`<div className=${'diff ' + tone}><span className="tag">${tag}</span>
      <div className="stack-sm" style=${{ gap: '6px', minWidth: 0 }}><span style=${{ fontWeight: 600, overflowWrap: 'anywhere' }}>${title}</span>${children}</div></div>`;
  }

  function ImportAgainSheet() {
    const st = TS.useStore();
    const [res, setRes] = useState(null);
    const [name, setName] = useState('');
    const [err, setErr] = useState(null);
    const [pick, setPick] = useState({});
    const now = Date.now();
    const close = TS.closeOverlay;
    const set = (id, patch) => setPick({ ...pick, [id]: { ...pick[id], ...patch } });

    const onFile = (file) => {
      if (!file) return;
      setErr(null); setRes(null); setPick({}); setName(file.name);
      if (!/\.ics$/i.test(file.name)) { setErr('Choose the .ics file you exported from Loop.'); return; }
      TS.ics.readFile(file).then((text) => setRes(TS.ics.compare(TS.store.get(), TS.ics.readCalendar(text), Date.now()))).catch((e) => setErr(e.message));
    };

    const module = (id) => st.modules.find((m) => m.id === id);
    const include = (a) => { const p = pick[a.id]; return p && p.on != null ? p.on : !a.ignored && !a.unsure; };
    const moduleOf = (a) => (pick[a.id] && pick[a.id].module) || (a.moduleId === 'MISC' ? '' : a.moduleId);
    const useNew = (c) => !(pick[c.id] && pick[c.id].old);
    const dropped = (a) => !!(pick[a.id] && pick[a.id].drop);
    const added = res ? res.added.filter(include) : [];
    const unnamed = added.filter((a) => !moduleOf(a)).length;
    const total = res ? res.added.length + res.changed.length + res.missing.length : 0;
    const left = res ? res.added.filter((a) => a.ignored).length : 0;
    const fresh = res ? res.added.length - left : 0;
    const save = () => {
      close();
      A.importAgain({
        add: added.map((a) => ({ ...a, moduleId: moduleOf(a) })), leave: res.added.filter((a) => !include(a)).map((a) => a.id),
        accept: res.changed.filter(useNew), decline: res.changed.filter((c) => !useNew(c)),
        keep: res.missing.filter((a) => !dropped(a)).map((a) => a.id), drop: res.missing.filter(dropped).map((a) => a.id), back: res.back,
      }, res.modules);
    };

    return html`<${TS.Sheet} onClose=${close} title="Import deadlines" eyebrow=${html`<${Icon} name="CalendarDays" size=${14} /><span>From a newer calendar file</span>`}
      footer=${res && (total || res.back.length) ? html`<button className="btn btn-primary" disabled=${unnamed > 0} onClick=${save}><${Icon} name="Check" />Save these choices</button>
        <button className="btn btn-secondary" onClick=${close}>Cancel</button>${unnamed > 0 && html`<span className="small muted" role="status">Choose a module for ${TS.plural(unnamed, 'deadline')}.</span>`}` : null}>
      <div className="field">
        <label className="field-label" htmlFor="again-file">Calendar file</label>
        <input id="again-file" className="input" style=${{ height: 'auto', padding: '8px' }} type="file" accept=".ics,text/calendar" onChange=${(e) => onFile(e.target.files[0])} />
        <span className="field-hint">${TS.LOOP_EXPORT_STEPS} Then choose the new .ics file here. It’s read in your browser, and nothing changes until you save.</span>
      </div>
      ${err && html`<div className="notice notice-danger" role="alert"><${Icon} name="CircleX" /><div>${err}</div></div>`}
      ${res && html`
        <p className="small" role="status">${total ? html`<strong>${[res.changed.length && res.changed.length + ' changed', fresh && fresh + ' new', res.missing.length && res.missing.length + ' no longer in Loop', left && left + ' you left out before'].filter(Boolean).join(', ')}.</strong>` : html`<strong>Nothing new in ${name}.</strong>`} ${res.same ? TS.plural(res.same, 'saved deadline') + (res.same === 1 ? ' needs' : ' need') + ' no change.' : ''}</p>
        ${total > 0 && html`<div className="diff-list">
          ${res.changed.map((c) => html`<${Row} key=${c.id} tag="Changed" tone="moved" title=${c.next.title}>
            ${c.saved.title !== c.next.title && html`<span className="xs muted">Was called “${c.saved.title}”.</span>`}
            <span className="times">${c.saved.due !== c.next.due ? html`<s>${T.fmtWhen(c.saved.due)}</s><br /><b>${T.fmtWhen(c.next.due)}</b>` : T.fmtWhen(c.next.due)}</span>
            ${c.next.note && html`<span className="xs" style=${{ color: 'var(--warn)' }}>${c.next.note}</span>`}
            <${TS.Seg} label=${'Choice for ' + c.next.title} value=${useNew(c) ? 'new' : 'old'} onChange=${(v) => set(c.id, { old: v === 'old' })} options=${[{ value: 'new', label: 'Use new' }, { value: 'old', label: 'Keep old' }]} />
          <//>`)}
          ${res.added.map((a) => { const m = module(a.moduleId); const off = m && m.include === false; return html`<${Row} key=${a.id} tag="New" tone="added" title=${a.title}>
            <span className="times">${T.fmtWhen(a.due)}${a.moduleId !== 'MISC' ? ' · ' + a.moduleId : ''}</span>
            ${off ? html`<span className="xs muted">You chose not to plan for this module, so it’s only listed on the module page.</span>` : a.ignored ? html`<span className="xs muted">You left this out before.</span>` : a.unsure ? html`<span className="xs muted">The file doesn’t say whether this is a deadline. Add it only if it is.</span>` : null}
            ${a.note && html`<span className="xs" style=${{ color: 'var(--warn)' }}>${a.note}</span>`}
            <label className="row small" style=${{ gap: '8px' }}><input type="checkbox" checked=${include(a)} onChange=${(e) => set(a.id, { on: e.target.checked })} />Add this deadline<span className="sr-only">: ${a.title}</span></label>
            ${a.moduleId === 'MISC' && include(a) && html`<select className="select" style=${{ maxWidth: '260px', height: '34px' }} aria-label=${'Module for ' + a.title} value=${moduleOf(a)} onChange=${(e) => set(a.id, { module: e.target.value })}>
              <option value="">Choose a module</option>${st.modules.filter((x) => x.id !== 'MISC').map((x) => html`<option key=${x.id} value=${x.id}>${x.code} ${x.name}</option>`)}<option value="MISC">Not for a module</option></select>`}
          <//>`; })}
          ${res.missing.map((a) => html`<${Row} key=${a.id} tag="Not in Loop" tone="unfit" title=${a.title}>
            <span className="times">${T.fmtWhen(a.due)} · ${a.moduleId}</span>
            <span className="xs muted">This was in your last file but isn’t in the new one.</span>
            <${TS.Seg} label=${'Choice for ' + a.title} value=${dropped(a) ? 'drop' : 'keep'} onChange=${(v) => set(a.id, { drop: v === 'drop' })} options=${[{ value: 'keep', label: 'Keep' }, { value: 'drop', label: 'Stop planning' }]} />
          <//>`)}
        </div>`}
        ${res.unchecked.length > 0 && html`<div className="notice"><${Icon} name="Info" /><div>This file couldn’t confirm ${TS.plural(res.unchecked.length, 'saved deadline')}, because it covers other dates or comes from another calendar. ${res.unchecked.length === 1 ? 'It stays' : 'They stay'} as ${res.unchecked.length === 1 ? 'it is' : 'they are'}.</div></div>`}
        ${res.classes > 0 && html`<p className="xs muted">This file also has classes. They aren’t compared here, so your timetable stays the same.</p>`}
        ${res.past > 0 && html`<p className="xs muted">${TS.plural(res.past, 'deadline')} not in your list ${res.past === 1 ? 'has' : 'have'} already passed, so ${res.past === 1 ? 'it was' : 'they were'} left out.</p>`}`}
    <//>`;
  }

  TS.ImportAgainSheet = ImportAgainSheet;
})();
