/* Keeps a signed-in student's plan in step with their account.
   The browser copy stays the working copy, so the app works the same signed out, offline or signed in.
   Screens and the scheduler don't know this exists: it only watches the store and replaces it.
   Started by js/account.js once a student is signed in.

   `api` is the server:
     load()               -> { data, revision } or null when the account has no plan
     save(data, revision) -> { revision }, or { stale: true } when the account has moved past `revision` (null = no plan yet)
   Status: 'off' | 'synced' | 'saving' | 'waiting' (offline, will retry) | 'ask' (see `question`)
   Questions, because nothing is replaced without the student's answer:
     'move'   this browser has a plan and the account has none
     'choose' both have one, and they differ
     'reload' the account's plan was saved by a newer version of the app, so this page has to be reloaded */
(() => {
  const TS = (window.TS = window.TS || {});
  const KEY = 'timestable.sync.v1'; // which account this browser's copy belongs to, never the plan itself
  const VERSION = 1; // the saved-data version js/state.js reads

  const started = (s) => !!s && (s.onboarded || (s.setup && s.setup.step !== 'welcome'));

  /** Same content, whatever order the keys come back in. */
  const same = (a, b) => {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
    const keys = (x) => Object.keys(x).filter((k) => x[k] !== undefined);
    return keys(a).length === keys(b).length && keys(a).every((k) => same(a[k], b[k]));
  };

  TS.createSync = function createSync({ store, api, storage = TS.storage, delay = 2000, retryDelay = 30000, onChange = () => {} }) {
    let userId = null, run = 0; // `run` changes on every start and stop, so late answers from the last one are ignored
    let view = { status: 'off', question: null, account: null };
    let timer = null, busy = null, applying = false, unsubscribe = null;
    let note = null; // { userId, revision, dirty }

    const show = (status, question = null, account = null) => { view = { status, question, account }; onChange(view); };
    const remember = (patch) => { note = { ...note, ...patch }; storage.write(KEY, note); };
    const later = (ms) => { clearTimeout(timer); timer = setTimeout(push, ms); };
    const ask = (question, account = null) => { clearTimeout(timer); show('ask', question, account); };

    function take(account) {
      applying = true;
      try { store.replace(account.data); } finally { applying = false; }
      remember({ revision: account.revision, dirty: false });
      show('synced');
    }

    /** One save at a time. Changes made while it is on its way go in the next one. */
    function push() {
      clearTimeout(timer);
      if (busy) return busy;
      if (!userId || !note.dirty || view.status === 'ask') return Promise.resolve();
      const mine = run;
      busy = (async () => {
        const sent = store.get();
        show('saving');
        try {
          const res = await api.save(sent, note.revision);
          if (mine !== run) return;
          if (res.stale) { await compare(mine); return; }
          const more = store.get() !== sent;
          remember({ revision: res.revision, dirty: more });
          show(more ? 'saving' : 'synced');
          if (more) later(delay);
        } catch (e) {
          if (mine !== run) return;
          show('waiting');
          later(retryDelay);
        }
      })().finally(() => { busy = null; if (userId && mine !== run && note.dirty) later(delay); });
      return busy;
    }

    /** Look at the account's copy and work out what to do. Never overwrites unsaved work on either side. */
    async function compare(mine) {
      const account = await api.load();
      if (mine !== run) return;
      const local = store.get();
      if (!account) {
        remember({ revision: null });
        if (started(local)) { remember({ dirty: true }); ask('move'); } else show('synced');
      } else if (note.revision === account.revision) {
        if (note.dirty) { show('saving'); later(delay); } else show('synced');
      } else if (!account.data || account.data.version !== VERSION) ask('reload');
      // The last save arrived but its answer didn't, or both sides already match.
      else if (same(account.data, local)) { remember({ revision: account.revision, dirty: false }); show('synced'); }
      // Safe to take when this browser has nothing the account hasn't seen. Deleting everything here counts as something.
      else if (note.revision == null ? !started(local) : !note.dirty) take(account);
      else ask('choose', account);
    }

    function changed() {
      if (applying || !userId) return;
      if (!note.dirty) remember({ dirty: true });
      if (view.status !== 'ask' && !busy) later(delay);
    }

    async function check() {
      const mine = run;
      try { await compare(mine); }
      catch (e) {
        if (mine !== run) return;
        show('waiting');
        later(retryDelay);
      }
    }

    const sync = {
      get: () => view,
      /** Call once the student is signed in, and again each time the page opens while they are. */
      async start(id) {
        if (userId) throw new Error('Already syncing.');
        run++; userId = id;
        const saved = storage.read(KEY);
        // A copy left by someone else, or by nobody, is treated as new here and never joined on silently.
        // An empty browser takes the account's plan. It must never empty the account, even if a note says it has changes.
        note = saved && saved.userId === id && started(store.get()) ? saved : { userId: id, revision: null, dirty: started(store.get()) };
        remember({});
        unsubscribe = store.subscribe(changed);
        show('saving');
        await check();
        return view;
      },
      /** Look for changes made on another device. Call when the page comes back into view. */
      async refresh() {
        if (!userId || busy || view.status === 'ask') return;
        if (note.dirty) await push(); else await check();
      },
      /** The student's answer to 'move' or 'choose': keep the 'browser' plan or the 'account' one. To turn down 'move', call stop(). */
      async answer(keep) {
        if (view.status !== 'ask') return;
        const { question, account } = view;
        if (question === 'reload') return;
        if (keep === 'account') { if (question === 'choose') take(account); return; }
        remember({ revision: account ? account.revision : null, dirty: true });
        show('saving');
        await push();
      },
      /** Save anything outstanding. Resolves true when the account has everything, so it's safe to clear this browser. */
      async settle() {
        if (busy) await busy;
        if (userId && note.dirty && view.status !== 'ask') await push();
        return !!userId && !note.dirty && view.status !== 'ask';
      },
      /** Stop, but remember which account this browser's copy belongs to and whether it has unsaved changes. */
      pause() {
        run++; userId = null; clearTimeout(timer);
        if (unsubscribe) unsubscribe();
        unsubscribe = null;
        show('off');
      },
      /** Save, then stop. With save: false it stops at once and forgets the account: it was deleted, or signed out in another tab. */
      async stop({ save = true } = {}) {
        const safe = save ? await sync.settle() : false;
        sync.pause();
        if (safe || !save) storage.remove(KEY);
        return safe;
      },
    };
    return sync;
  };
})();
