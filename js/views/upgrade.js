/* Price test: would students pay, and at what price? Nothing is for sale. */
(() => {
  const TS = window.TS;
  const { html, Icon, useState, useEffect, useRef } = TS;
  const A = TS.actions;

  TS.UpgradeButton = () => html`<button className="btn btn-secondary btn-sm" onClick=${() => TS.openOverlay('upgrade')}>Upgrade</button>`;

  const Placeholder = () => (TS.pricing.price ? null : html`<div className="notice notice-warn"><${Icon} name="TriangleAlert" /><div><strong>Placeholder price.</strong> The team hasn’t set one yet, so answers aren’t saved.</div></div>`);

  TS.UpgradeDialog = function UpgradeDialog() {
    const saved = TS.useStore((s) => s.priceTest);
    const [clicked, setClicked] = useState(!!saved);
    const [answer, setAnswer] = useState(saved ? saved.hearLater : null);
    const messageRef = useRef(null);
    // The button that was clicked is gone, so move focus to the message that replaced it.
    useEffect(() => { if (clicked && messageRef.current) messageRef.current.focus(); }, [clicked, answer]);
    const reply = (yes) => { A.answerHearLater(yes); setAnswer(yes); };

    if (!clicked) {
      return html`<${TS.Dialog} title=${'Upgrade ' + TS.brand.name} onClose=${TS.closeOverlay}
        footer=${html`<button className="btn btn-ghost" onClick=${TS.closeOverlay}>Not now</button><button className="btn btn-primary" onClick=${() => { A.clickUpgrade(); setClicked(true); }}>Upgrade for ${TS.priceLabel()}</button>`}>
        <${Placeholder} />
        <p className="price"><b>${TS.pricing.price || '€?'}</b> a ${TS.pricing.per}</p>
        <div><h3 className="panel-title">Ideas we’re considering for a paid plan</h3>
          <ul className="rows">${TS.pricing.ideas.map((x) => html`<li key=${x}>${x}</li>`)}</ul></div>
      <//>`;
    }

    return html`<${TS.Dialog} title="Paid plans aren’t available yet" onClose=${TS.closeOverlay}
      footer=${answer === null
        ? html`<button className="btn btn-secondary" onClick=${() => reply(false)}>No thanks</button><button className="btn btn-primary" onClick=${() => reply(true)}>Yes, I’d like to hear</button>`
        : html`<button className="btn btn-ghost" onClick=${() => setAnswer(null)}>Change my answer</button><button className="btn btn-primary" onClick=${TS.closeOverlay}>Done</button>`}>
      <div className="stack" ref=${messageRef} tabIndex="-1" style=${{ outline: 'none' }}>
        <${Placeholder} />
        ${answer === null ? html`
          <p>You haven’t been charged, and there is nothing to buy. We’re a student project finding out whether a paid plan is worth building.</p>
          <p style=${{ fontWeight: 600 }}>Would you like to hear when paid plans are available?</p>`
        : html`<p>${answer ? 'Thanks. You’d like to hear when paid plans are available.' : 'Thanks. You’d rather not hear about paid plans.'}</p>`}
        <p className="small muted">${TS.pricing.price ? 'Your answer is saved in this browser only. The team sees it only if you share your test results with them. ' : ''}This app doesn’t ask for your email, so it can’t contact you itself.</p>
      </div>
    <//>`;
  };
})();
