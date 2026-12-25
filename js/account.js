/* Signing in, and the link between js/sync.js and the server (Supabase: sign-in and database over plain https).
   Everything here is off while TS.cloud in js/core.js is null: TS.account is then null too, and no screen mentions accounts. */
(() => {
  const TS = (window.TS = window.TS || {});
  const KEY = 'timestable.session.v1';
  const fail = (code, message) => Object.assign(new Error(message), { code });
  const WORDS = {
    network: 'Couldn’t reach the server. Check your connection and try again.',
    code: 'That code is wrong or has expired. Check the newest email, or ask for a new code.',
    wait: 'Too many tries. Wait a minute, then try again.',
    email: 'That email address can’t be used. Check it for typos.',
    closed: 'This is a test version, and that address isn’t on its list.',
    out: 'You’ve been signed out. Sign in again to keep your account up to date.',
    server: 'Something went wrong on the server. Try again in a few minutes.',
  };

  TS.createAccount = function createAccount({ cloud, store, storage = TS.storage, fetch = (...a) => window.fetch(...a), reset = () => {}, syncOptions = {} }) {
    const listeners = new Set();
    let state = { user: null, sync: { status: 'off', question: null, account: null }, ended: false };
    const set = (patch) => { state = { ...state, ...patch }; listeners.forEach((l) => l()); };
    const session = () => storage.read(KEY);

    async function call(path, { method = 'GET', body, token, headers = {} } = {}) {
      let res;
      try {
        res = await fetch(cloud.url + path, {
          method, cache: 'no-store', credentials: 'omit',
          headers: { apikey: cloud.key, ...(token ? { authorization: 'Bearer ' + token } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
          body: body ? JSON.stringify(body) : undefined,
        });
      } catch (e) { throw fail('network', WORDS.network); }
      const data = await res.json().catch(() => null);
      if (!res.ok) throw Object.assign(fail('server', WORDS.server), { status: res.status, reason: (data && (data.error_code || data.code)) || null });
      return data;
    }
    /** Turn a sign-in error into words. */
    const explain = (e, other) => {
      if (e.code !== 'server') return e;
      if (e.status === 429) return fail('wait', WORDS.wait);
      if (e.reason === 'email_address_not_authorized') return fail('closed', WORDS.closed);
      return e.status >= 500 ? e : fail(other, WORDS[other]);
    };

    const keep = (r) => {
      const s = { access: r.access_token, refresh: r.refresh_token, until: Date.now() + (r.expires_in || 3600) * 1000, id: r.user.id, email: r.user.email };
      storage.write(KEY, s);
      return s;
    };
    let renewing = null;
    /** A working token for `id`. Always starts from what is stored, so another tab signing out counts here too. */
    async function token(id) {
      const s = session();
      if (!s || s.id !== id) { ended(); throw fail('out', WORDS.out); }
      if (s.until - Date.now() > 60000) return s.access;
      renewing = renewing || call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: s.refresh } })
        .then((r) => {
          const now = session();
          if (!now || now.id !== id) throw fail('out', WORDS.out); // signed out while this was on its way
          return keep(r).access;
        })
        .catch((e) => {
          const now = session();
          if (now && now.id === id && now.refresh !== s.refresh) return now.access; // another tab renewed it first
          if (e.status >= 400 && e.status < 500 && e.status !== 429) { storage.remove(KEY); ended(); throw fail('out', WORDS.out); }
          throw e;
        })
        .finally(() => { renewing = null; });
      return renewing;
    }

    /** The two calls js/sync.js needs. The database also checks that every row belongs to the signed-in student. */
    const plans = (id) => {
      const row = '/rest/v1/plans?user_id=eq.' + encodeURIComponent(id);
      const answer = { prefer: 'return=representation' };
      return {
        async load() { return (await call(row + '&select=data,revision', { token: await token(id) }))[0] || null; },
        async save(data, revision) {
          const t = await token(id);
          if (revision == null) {
            try { return (await call('/rest/v1/plans?select=revision', { method: 'POST', body: { user_id: id, data }, token: t, headers: answer }))[0]; }
            catch (e) { if (e.status === 409) return { stale: true }; throw e; }
          }
          const [saved] = await call(row + '&revision=eq.' + revision + '&select=revision', { method: 'PATCH', body: { data }, token: t, headers: answer });
          return saved || { stale: true };
        },
      };
    };

    let sync = null;
    async function begin(s) {
      const mine = TS.createSync({ store, storage, api: plans(s.id), onChange: (v) => { if (sync === mine) set({ sync: v }); }, ...syncOptions });
      sync = mine;
      set({ user: { id: s.id, email: s.email }, ended: false });
      await mine.start(s.id);
    }
    /** The session is over but the plan stays in this browser, with a note of what still has to be saved. */
    function ended() {
      if (!sync) return;
      const old = sync;
      sync = null;
      old.pause();
      set({ user: null, sync: { status: 'off', question: null, account: null }, ended: true });
    }
    function forget() {
      const old = sync;
      sync = null;
      if (old) old.stop({ save: false });
      storage.remove(KEY);
      set({ user: null, sync: { status: 'off', question: null, account: null }, ended: false });
    }

    return {
      get: () => state,
      subscribe(l) { listeners.add(l); return () => listeners.delete(l); },
      /** Pick up where the last visit left off. */
      async open() { const s = session(); if (s && !sync) await begin(s); },
      async sendCode(email) {
        const to = String(email || '').trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw fail('email', WORDS.email);
        try { await call('/auth/v1/otp', { method: 'POST', body: { email: to, create_user: true } }); }
        catch (e) { throw explain(e, 'email'); }
        return to;
      },
      async signIn(email, code) {
        let r;
        try { r = await call('/auth/v1/verify', { method: 'POST', body: { type: 'email', email, token: String(code).replace(/\s/g, '') } }); }
        catch (e) { throw explain(e, 'code'); }
        await begin(keep(r));
      },
      answer: (keepWhich) => (sync ? sync.answer(keepWhich) : Promise.resolve()),
      refresh: () => (sync ? sync.refresh() : Promise.resolve()),
      /** Returns false, and stays signed in, when some changes could not be saved. Otherwise clears this browser, which may be shared. */
      async signOut({ evenIfUnsaved = false } = {}) {
        if (!sync) return true;
        const s = session();
        if (!(await sync.settle()) && !evenIfUnsaved) return false;
        // Best effort: the server forgets this sign-in. Offline, it runs out by itself.
        if (s) call('/auth/v1/logout?scope=local', { method: 'POST', token: s.access }).catch(() => {});
        forget();
        reset();
        return true;
      },
      /** Deletes the sign-in, the saved plan and any Loop link on the server, then clears this browser. */
      async deleteAccount() {
        if (!state.user) return;
        await call('/rest/v1/rpc/delete_my_account', { method: 'POST', body: {}, token: await token(state.user.id) });
        forget();
        reset();
      },
      /** Another tab signed out: stop at once, before this tab can save an emptied plan. */
      storageChanged(e) { if ((e.key === KEY || e.key === null) && !session() && sync) forget(); },
    };
  };

  TS.account = TS.cloud && TS.store ? TS.createAccount({ cloud: TS.cloud, store: TS.store, reset: () => TS.actions.resetAll() }) : null;
  TS.useAccount = () => TS.useSyncExternalStore(TS.account ? TS.account.subscribe : () => () => {}, TS.account ? TS.account.get : () => null);
  if (TS.account) {
    window.addEventListener('storage', TS.account.storageChanged);
    const seen = () => { if (document.visibilityState === 'visible') TS.account.refresh(); };
    document.addEventListener('visibilitychange', seen);
    window.addEventListener('online', seen);
    TS.account.open();
  }
})();
