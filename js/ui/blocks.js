/* Module inks, short names, and the faces of timetable blocks. */
(() => {
  const TS = window.TS;
  const { html, Icon, cx } = TS;

  /* The inks in css/app.css, by the hue saved with each module. */
  const INKS = [15, 28, 85, 115, 150, 180, 205, 250, 300, 345];

  /** Inline style giving an element its module's ink (--m) and the text colour that goes on it (--on). */
  TS.ink = (hue) => {
    if (hue == null) return { '--m': 'var(--own)', '--on': 'var(--on-own)' };
    if (INKS.includes(hue)) return { '--m': `var(--ink-${hue})`, '--on': `var(--on-${hue})` };
    return { '--m': `oklch(.78 .13 ${hue})`, '--on': '#083B34' };
  };

  /* Short names for blocks and tags, where the full module name doesn't fit. */
  const SHORT = {
    EEG1010: 'Mathematics', EEN1016: 'Electronics', EEN1017: 'Embedded Systems', EEN1019: 'Operating Systems', EEN1092: 'Algorithms', PHY1034: 'Electromagnetism',
    EEN1022: 'Electronics', EEN1018: 'Circuits', EEG1009: 'Mathematics', EEN1023: 'Networks', EEN1091: 'C and C++', ENI1001: 'Enterprise',
    CA218: 'Object-Oriented', CA208: 'Logic', CA216: 'Operating Systems', CA225: 'Databases', CA226: 'Web Development',
  };
  /** A module's name for tight places: the short name if there is one, or its own name if that is short, or its code. */
  TS.shortName = (m) => (!m ? '' : SHORT[m.code] || (m.name && m.name !== m.code && m.name.length <= 18 ? m.name : m.code));

  /** Inside of a printed block. Put it in an element with class "ev print" and TS.ink(hue). */
  TS.PrintFace = ({ title, kind, room }) => html`<${TS.Fragment}><span className="print-title">${title}</span>${' '}
    ${(kind || room) && html`<span className="print-row"><span>${kind}</span>${' '}${room && html`<span className="print-room">${room}</span>`}</span>`}<//>`;

  /** Inside of a study label. Put it in an element with class "ev study" and TS.ink(hue). two: name over task, for 40 minutes and up. */
  TS.StudyFace = ({ title, what, two, icon }) => html`<span className=${cx('study-cut', two && 'is-two')}>
    <span className="study-line">${icon && html`<${Icon} name=${icon} size=${13} />`}<span className="study-title">${title}</span>${' '}${!two && html`<span>${what}</span>`}</span>${two && ' '}${two && html`<span>${what}</span>`}</span>`;

  /** A module's name on a strip of its ink. */
  TS.Tag = ({ module }) => (module ? html`<span className="tag" style=${TS.ink(module.hue)}>${TS.shortName(module)}</span>` : null);

  /** The lifted label: when and what on white, and why it is there on the module's ink. */
  TS.Lift = ({ hue, when, length, time, title, mod, why, whyTitle = 'Why it’s here', children, extra, titleTag = 'h2', label }) => html`<section className="lift" style=${TS.ink(hue)} aria-label=${label}>
    <div className="lift-label on-label">
      <div className="lift-when"><span>${when}</span><span>${length}</span></div>
      <span className="lift-time fig">${time}</span>
      ${React.createElement(titleTag, { className: 'lift-title' }, title)}
      ${mod && html`<p className="lift-mod">${mod}</p>`}
      ${children && html`<div className="lift-acts">${children}</div>`}
    </div>
    ${why && html`<div className="lift-why on-m"><h3>${whyTitle}</h3><p>${why}</p>${extra}</div>`}
  </section>`;
})();
