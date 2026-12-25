/* Accounts: sign in with an emailed code, choose between two plans, sign out, delete. Shown only when TS.account exists. */
(() => {
  const TS = window.TS;
  const { html, Icon, useState } = TS;

  /** Runs an async action and keeps its busy and error state. */
  function useTask() {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const run = async (fn) => {
      setBusy(true); setError(null);
      try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(false); }
    };
    return { busy, error, run };
  }
  const Problem = ({ text }) => (text ? html`<div className="notice notice-danger" role="alert"><${Icon} name="CircleX" /><div>${text}</div></div>` : null);
  const TestNote = () => (TS.cloud.test ? html`<div className="notice notice-warn"><${Icon} name="TriangleAlert" /><div><strong>Test version.</strong> Use made-up plans only. Accounts here can be wiped at any time.</div></div>` : null);

  TS.SignInDialog = function SignInDialog() {
    const [email, setEmail] = useState('');
    const [sentTo, setSentTo] = useState(null);
    const [code, setCode] = useState('');
    const { busy, error, run } = useTask();
    const send = () => run(async () => { setSentTo(await TS.account.sendCode(email)); setCode(''); });
    const enter = () => run(async () => { await TS.account.signIn(sentTo, code); TS.closeOverlay(); });
    const onEnter = (fn) => (e) => { if (e.key === 'Enter' && !busy) fn(); };
    if (!sentTo) {
      return html`<${TS.Dialog} key="email" title="Sign in or create an account" sub="Your plan is saved to your account, so you can open it on any device." onClose=${TS.closeOverlay}
        footer=${html`<button className="btn btn-ghost" onClick=${TS.closeOverlay}>Cancel</button><button className="btn btn-primary" disabled=${busy || !email.trim()} onClick=${send}>${busy ? 'Sending…' : 'Email me a code'}</button>`}>
        <${TestNote} />
        <div className="field"><label className="field-label" htmlFor="ac-email">Email</label>
          <input id="ac-email" className="input" type="email" autoComplete="email" value=${email} onChange=${(e) => setEmail(e.target.value)} onKeyDown=${onEnter(send)} />
          <span className="field-hint">There’s no password. ${TS.brand.name} never asks for your DCU password.</span></div>
        <${Problem} text=${error} />
      <//>`;
    }
    return html`<${TS.Dialog} key="code" title="Enter the code" sub=${'We emailed a code to ' + sentTo + '. It can take a minute to arrive.'} onClose=${TS.closeOverlay}
      footer=${html`<button className="btn btn-ghost" disabled=${busy} onClick=${() => setSentTo(null)}>Use another email</button><button className="btn btn-primary" disabled=${busy || !code.trim()} onClick=${enter}>${busy ? 'Checking…' : 'Sign in'}</button>`}>
      <div className="field"><label className="field-label" htmlFor="ac-code">Code</label>
        <input id="ac-code" className="input mono" style=${{ maxWidth: '200px' }} inputMode="numeric" autoComplete="one-time-code" value=${code} onChange=${(e) => setCode(e.target.value)} onKeyDown=${onEnter(enter)} /></div>
      <${Problem} text=${error} />
    <//>`;
  };

  const facts = (s) => TS.plural(s.modules.length, 'module') + ', ' + TS.plural(s.tasks.filter((t) => t.status !== 'done').length, 'open task') + ', ' + TS.plural(s.log.length, 'check-in');

  /** Asks before one plan replaces another. Closing it changes nothing; Preferences brings it back. */
  TS.AccountQuestion = function AccountQuestion() {
    const ac = TS.useAccount();
    const local = TS.useStore();
    const [closed, setClosed] = useState(null);
    const { busy, error, run } = useTask();
    const q = ac && ac.sync.question;
    TS.askAgain = () => setClosed(null);
    if (!q || closed === q) return null;
    const close = () => setClosed(q);
    const answer = (keep) => run(() => TS.account.answer(keep));
    if (q === 'reload') {
      return html`<${TS.Dialog} title=${TS.brand.name + ' has been updated'} onClose=${close} footer=${html`<button className="btn btn-primary" onClick=${() => location.reload()}>Reload the page</button>`}>
        <p>Your account was last saved by a newer version. Reload this page to keep using it. Nothing has been changed.</p><//>`;
    }
    if (q === 'move') {
      return html`<${TS.Dialog} title="Save this plan to your account?" onClose=${close}
        footer=${html`<button className="btn btn-ghost" onClick=${close}>Not now</button><button className="btn btn-primary" disabled=${busy} onClick=${() => answer('browser')}>${busy ? 'Saving…' : 'Save to my account'}</button>`}>
        <p>This browser has a plan (${facts(local)}) and your account is empty. Until you save it, the plan stays only in this browser.</p>
        <${Problem} text=${error} /><//>`;
    }
    return html`<${TS.Dialog} title="Which plan do you want to keep?" sub="This browser and your account have different plans. The one you don’t pick is replaced, and that can’t be undone." onClose=${close}
      footer=${html`<button className="btn btn-ghost" onClick=${close}>Decide later</button>`}>
      <div className="stack">
        <div className="panel panel-pad stack-sm"><b>In this browser</b><span className="small muted">${facts(local)}</span><div><button className="btn btn-secondary btn-sm" data-skipfocus disabled=${busy} onClick=${() => answer('browser')}>Keep this browser’s plan</button></div></div>
        <div className="panel panel-pad stack-sm"><b>In your account</b><span className="small muted">${facts(ac.sync.account.data)}</span><div><button className="btn btn-secondary btn-sm" data-skipfocus disabled=${busy} onClick=${() => answer('account')}>Keep my account’s plan</button></div></div>
        <${Problem} text=${error} />
      </div><//>`;
  };

  const STATUS = { synced: ['CircleCheck', 'Saved to your account'], saving: ['RefreshCw', 'Saving…'], waiting: ['TriangleAlert', 'Not saved to your account yet. It will try again by itself.'], ask: ['TriangleAlert', 'Your account needs an answer from you'] };

  /** The body of the Account section in Preferences. */
  TS.AccountPanel = function AccountPanel() {
    const ac = TS.useAccount();
    const [unsaved, setUnsaved] = useState(false);
    const { busy, error, run } = useTask();
    if (!ac.user) {
      return html`<div className="stack-sm">
        ${ac.ended && html`<div className="notice notice-warn" role="status"><${Icon} name="TriangleAlert" /><div>You’ve been signed out. Your plan is still in this browser. Sign in again to keep your account up to date.</div></div>`}
        <div><button className="btn btn-secondary btn-sm" onClick=${() => TS.openOverlay('signIn')}>Sign in or create an account</button></div></div>`;
    }
    const [icon, text] = STATUS[ac.sync.status] || STATUS.saving;
    const out = (evenIfUnsaved) => run(async () => { if (await TS.account.signOut({ evenIfUnsaved })) TS.toast('Signed out. Your plan was cleared from this browser.', { tone: 'ok' }); else setUnsaved(true); });
    return html`<div className="panel panel-pad stack-sm">
      <b style=${{ overflowWrap: 'anywhere' }}>${ac.user.email}</b>
      <span className="row small muted" style=${{ gap: '8px' }} role="status"><${Icon} name=${icon} size=${14} />${text}</span>
      ${unsaved && html`<div className="notice notice-warn" role="alert"><${Icon} name="TriangleAlert" /><div>Some changes aren’t in your account yet. If you sign out now, they’re lost.</div></div>`}
      <${Problem} text=${error} />
      <div className="row wrap">
        ${ac.sync.question && html`<button className="btn btn-primary btn-sm" onClick=${() => TS.askAgain()}>Answer</button>`}
        <button className="btn btn-secondary btn-sm" disabled=${busy} onClick=${() => out(false)}>${busy ? 'Signing out…' : unsaved ? 'Try again' : 'Sign out'}</button>
        ${unsaved && html`<button className="btn btn-danger btn-sm" disabled=${busy} onClick=${() => out(true)}>Sign out and lose them</button>`}
      </div>
      <span className="xs faint">Signing out clears your plan from this browser. It stays in your account.</span>
    </div>`;
  };
})();
