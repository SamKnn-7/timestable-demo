/* App shell, navigation and routing. */
(() => {
  const TS = window.TS;
  const { html, useEffect } = TS;

  const NAV = [['today', 'Today'], ['week', 'Week'], ['tasks', 'Tasks'], ['modules', 'Modules'], ['insights', 'Insights'], ['explore', 'Explore'], ['preferences', 'Preferences']];

  function Shell({ route, children }) {
    const active = route.name === 'module' ? 'modules' : route.name || 'today';
    const link = ([id, label], className) => html`<a key=${id} className=${className} href=${'#' + id} aria-current=${active === id ? 'page' : null}>${label}</a>`;
    return html`<div className="app">
      <header className="bar">
        <${TS.Brand} />
        <nav className="nav" aria-label="Main">${NAV.map((n) => link(n, 'nav-item'))}</nav>
        <div className="bar-end">
          <${TS.DemoFlag}>Simulated Loop connection<//>
          <${TS.UpgradeButton} />
          <${TS.Menu} label="More" items=${[{ label: 'Explore modules', run: () => TS.go('explore') }, { label: 'Preferences', run: () => TS.go('preferences') }]} />
        </div>
      </header>
      <div className="main"><main id="main">${children}</main></div>
      <nav className="tabbar" aria-label="Main">${NAV.slice(0, 5).map((n) => link(n))}</nav>
    </div>`;
  }

  function App() {
    const onboarded = TS.useStore((s) => s.onboarded);
    const route = TS.useRoute();
    useEffect(() => {
      const names = { today: 'Today', week: 'Week', tasks: 'Tasks', modules: 'Modules', module: route.param, insights: 'Insights', explore: 'Explore', preferences: 'Preferences' };
      document.title = onboarded ? (names[route.name] || 'Today') + ', ' + TS.brand.name : 'Set up ' + TS.brand.name;
    }, [route, onboarded]);
    let view;
    if (!onboarded) view = html`<${TS.SetupView} />`;
    else {
      let page;
      switch (route.name) {
        case 'week': page = html`<${TS.WeekView} />`; break;
        case 'tasks': page = html`<${TS.TasksView} />`; break;
        case 'modules': page = html`<${TS.ModulesView} />`; break;
        case 'module': page = html`<${TS.ModuleDetail} id=${route.param} key=${route.param} />`; break;
        case 'insights': page = html`<${TS.InsightsView} />`; break;
        case 'explore': page = html`<${TS.ExploreView} />`; break;
        case 'preferences': page = html`<${TS.PrefsView} />`; break;
        default: page = html`<${TS.TodayView} />`;
      }
      view = html`<${Shell} route=${route}>${page}<//>`;
    }
    return html`<${TS.Fragment}><button className="skip-link" onClick=${() => { const m = document.querySelector('main'); if (m) { m.setAttribute('tabindex', '-1'); m.focus(); } }}>Skip to content</button>${view}<${TS.OverlayHost} /><${TS.Toasts} /><//>`;
  }

  /* Error boundary so one broken view never blanks the app. */
  class Boundary extends React.Component {
    constructor(p) { super(p); this.state = { error: null }; }
    static getDerivedStateFromError(error) { return { error }; }
    componentDidCatch(error, info) { console.error(error, info); }
    render() {
      if (this.state.error) {
        return html`<div className="page" style=${{ maxWidth: '640px' }}><div className="stack">
          <h1 className="h1">Something went wrong on this screen</h1>
          <p className="muted">${String(this.state.error && this.state.error.message)}</p>
          <div className="row"><button className="btn btn-primary" onClick=${() => { this.setState({ error: null }); TS.go('today'); }}>Back to Today</button>
          <button className="btn btn-ghost" onClick=${() => { TS.actions.resetAll(); this.setState({ error: null }); }}>Reset the demo</button></div>
        </div></div>`;
      }
      return this.props.children;
    }
  }

  const root = ReactDOM.createRoot(document.getElementById('root'));
  root.render(html`<${Boundary}><${App} /><//>`);
})();
