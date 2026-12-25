/* "Share my test results": the student reads the whole file, then sends it themselves. */
(() => {
  const TS = window.TS;
  const { html, Icon, useState } = TS;

  function ShareResultsDialog() {
    // Made once, so the text on screen is the text that is sent.
    const [file] = useState(() => TS.results.file(TS.store.get(), Date.now()));
    const [asFile] = useState(() => { try { return new File([file.text], file.filename, { type: 'text/plain' }); } catch (e) { return null; } });
    const canShare = !!(asFile && navigator.canShare && navigator.canShare({ files: [asFile] }));
    const share = async () => {
      try { await navigator.share({ files: [asFile] }); }
      catch (e) { if (e.name !== 'AbortError') TS.toast('Sharing didn’t work here. Download the file and send it instead.', { tone: 'warn' }); }
    };
    const download = () => { TS.downloadText(file, 'text/plain'); TS.toast('Saved as ' + file.filename + '. Nothing has been sent yet.', { tone: 'ok' }); };
    return html`<${TS.Dialog} title="Share my test results" sub="Nothing is sent until you send it." onClose=${TS.closeOverlay} icon="FileText"
      footer=${html`<button className=${'btn ' + (canShare ? 'btn-secondary' : 'btn-primary')} onClick=${download}>Download file</button>
        ${canShare && html`<button className="btn btn-primary" onClick=${share}>Share file</button>`}`}>
      <div className="stack">
        <p className="small muted">This is everything in the file. It has no name, modules, deadlines or notes.</p>
        <pre className="codebox" style=${{ whiteSpace: 'pre-wrap', maxHeight: 'none' }} tabIndex="0" aria-label="What is in the file">${file.text}</pre>
        <div className="notice"><${Icon} name="Info" /><div>${canShare ? 'Share or download the file' : 'Download the file'}, then send it to the person who asked you to test ${TS.brand.name}.</div></div>
      </div>
    <//>`;
  }

  TS.ShareResultsDialog = ShareResultsDialog;
})();
