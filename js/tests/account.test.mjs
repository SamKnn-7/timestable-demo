/* Run with: node --test
   A pretend server answers the same web addresses as Supabase. Uses the app's real store and syncing. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

globalThis.window = globalThis;
globalThis.React = { createElement() {}, useSyncExternalStore() {} };
globalThis.htm = { bind() {} };
const require = createRequire(import.meta.url);
for (const f of ['../core.js', '../sync.js', '../account.js']) require(f);
const TS = globalThis.TS;

const blank = () => ({ version: 1, onboarded: false, setup: { step: 'welcome' }, n: 0 });
const plan = (n) => ({ ...blank(), onboarded: true, n });
const wait = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const CLOUD = { url: 'https://test.example', key: 'sb_publishable_test' };

function server() {
  const s = { online: true, users: {}, plans: {}, tokens: {}, refresh: {}, n: 0, life: 3600, log: [], gate: null, limit: false };
  const reply = (status, body) => ({ ok: status < 300, status, json: async () => { if (body === undefined) throw new Error('no body'); return structuredClone(body); } });
  const issue = (id) => { const n = ++s.n; s.tokens['a' + n] = id; s.refresh['r' + n] = id; return { access_token: 'a' + n, refresh_token: 'r' + n, expires_in: s.life, user: { id, email: id + '@example.com' } }; };
  s.fetch = async (url, { method, headers, body }) => {
    if (s.gate) await s.gate;
    if (!s.online) throw new TypeError('Failed to fetch');
    const u = new URL(url), b = body ? JSON.parse(body) : null, q = u.searchParams;
    s.log.push(method + ' ' + u.pathname);
    assert.equal(headers.apikey, CLOUD.key);
    if (u.pathname === '/auth/v1/otp') return s.limit ? reply(429, {}) : reply(200, {});
    if (u.pathname === '/auth/v1/verify') { if (b.token !== '123456') return reply(403, { error_code: 'otp_expired' }); const id = b.email.split('@')[0]; s.users[id] = true; return reply(200, issue(id)); }
    if (u.pathname === '/auth/v1/token') { const id = s.refresh[b.refresh_token]; if (!id) return reply(400, { error_code: 'refresh_token_not_found' }); delete s.refresh[b.refresh_token]; return reply(200, issue(id)); }
    const me = s.tokens[(headers.authorization || '').replace('Bearer ', '')];
    if (!me || !s.users[me]) return reply(401, {});
    if (u.pathname === '/auth/v1/logout') return reply(204);
    if (u.pathname === '/rest/v1/rpc/delete_my_account') { delete s.users[me]; delete s.plans[me]; return reply(204); }
    assert.equal(u.pathname, '/rest/v1/plans');
    if (method === 'POST') { assert.equal(b.user_id, me); if (s.plans[me]) return reply(409, {}); s.plans[me] = { data: b.data, revision: 1 }; return reply(201, [{ revision: 1 }]); }
    const row = q.get('user_id') === 'eq.' + me ? s.plans[me] : null;
    if (method === 'GET') return reply(200, row ? [row] : []);
    assert.deepEqual(Object.keys(b), ['data'], 'only the plan is ever changed');
    if (!row || q.get('revision') !== 'eq.' + row.revision) return reply(200, []);
    s.plans[me] = { data: b.data, revision: row.revision + 1 };
    return reply(200, [{ revision: row.revision + 1 }]);
  };
  return s;
}
/** One browser. Tabs share `kept`, as they share localStorage. */
function tab(srv, state = blank(), kept = {}) {
  const store = TS.createStore(state);
  const storage = { read: (k) => structuredClone(kept[k]) || null, write: (k, v) => { kept[k] = structuredClone(v); }, remove: (k) => { delete kept[k]; } };
  const account = TS.createAccount({ cloud: CLOUD, store, storage, fetch: srv.fetch, reset: () => store.replace(blank()), syncOptions: { delay: 5, retryDelay: 15 } });
  return { store, account, kept, status: () => account.get().sync.status, n: () => store.get().n, set: (n) => store.set((d) => { d.n = n; d.onboarded = true; }) };
}
const SESSION = 'timestable.session.v1';
const run = (name, fn) => test(name, async () => {
  const tabs = [];
  try { await fn((...a) => { const t = tab(...a); tabs.push(t); return t; }); }
  finally { for (const t of tabs) { delete t.kept[SESSION]; t.account.storageChanged({ key: SESSION }); } }
});

test('accounts are off until the team switches them on', () => { assert.equal(TS.cloud, null); assert.equal(TS.account, null); });

run('signing in with an emailed code, then moving the plan', async (open) => {
  const srv = server(), a = open(srv, plan(1));
  assert.equal(await a.account.sendCode(' ann@example.com '), 'ann@example.com');
  await a.account.signIn('ann@example.com', '123 456');
  assert.deepEqual([a.account.get().user.email, a.account.get().sync.question, srv.plans.ann], ['ann@example.com', 'move', undefined]);
  await a.account.answer('browser');
  assert.deepEqual([a.status(), srv.plans.ann.data.n], ['synced', 1]);
  a.set(2); await wait();
  assert.deepEqual([srv.plans.ann.data.n, srv.plans.ann.revision], [2, 2]);
});
run('problems are explained in plain words', async (open) => {
  const srv = server(), a = open(srv);
  await assert.rejects(a.account.sendCode('nope'), { code: 'email' });
  assert.equal(srv.log.length, 0);
  await assert.rejects(a.account.signIn('ann@example.com', '000000'), { code: 'code' });
  srv.limit = true; await assert.rejects(a.account.sendCode('ann@example.com'), { code: 'wait' });
  srv.online = false; await assert.rejects(a.account.sendCode('ann@example.com'), { code: 'network' });
  assert.equal(a.account.get().user, null);
});
run('coming back later carries on without signing in again', async (open) => {
  const srv = server(), a = open(srv);
  await a.account.signIn('ann@example.com', '123456'); a.set(3); await wait();
  const again = open(srv, a.store.get(), a.kept);
  await again.account.open();
  assert.deepEqual([again.account.get().user.id, again.status()], ['ann', 'synced']);
});
run('an old token is renewed once, even for several calls', async (open) => {
  const srv = server(), a = open(srv);
  srv.life = 1; await a.account.signIn('ann@example.com', '123456');
  srv.life = 3600; a.set(3); await wait();
  assert.equal(srv.log.filter((x) => x.includes('/token')).length, 2, 'once per use while short-lived, then not again');
  a.set(4); await wait();
  assert.deepEqual([srv.log.filter((x) => x.includes('/token')).length, srv.plans.ann.data.n], [2, 4]);
});
run('when the sign-in has run out, the plan stays and nothing unsaved is lost', async (open) => {
  const srv = server(), a = open(srv);
  await a.account.signIn('ann@example.com', '123456'); a.set(1); await wait();
  a.kept[SESSION].until = 0; srv.refresh = {};
  a.set(2); await wait();
  assert.deepEqual([a.account.get().user, a.account.get().ended, a.n()], [null, true, 2]);
  await a.account.signIn('ann@example.com', '123456'); await wait();
  assert.deepEqual([a.status(), srv.plans.ann.data.n], ['synced', 2]);
});
run('signing out saves, then clears a browser that may be shared', async (open) => {
  const srv = server(), a = open(srv);
  await a.account.signIn('ann@example.com', '123456'); a.set(5);
  assert.equal(await a.account.signOut(), true); await wait();
  assert.deepEqual([srv.plans.ann.data.n, a.n(), Object.keys(a.kept)], [5, 0, []]);
});
run('signing out offline warns first, and changes nothing until the student insists', async (open) => {
  const srv = server(), a = open(srv);
  await a.account.signIn('ann@example.com', '123456'); a.set(1); await wait();
  srv.online = false; a.set(2);
  assert.equal(await a.account.signOut(), false);
  assert.deepEqual([a.n(), a.account.get().user.id], [2, 'ann']);
  srv.online = true; await wait(50);
  assert.equal(srv.plans.ann.data.n, 2, 'still syncing');
  srv.online = false; a.set(3);
  assert.equal(await a.account.signOut({ evenIfUnsaved: true }), true);
  assert.deepEqual([a.n(), srv.plans.ann.data.n], [0, 2]);
});
run('signing out in one tab never lets another tab empty the account', async (open) => {
  for (const heard of [true, false]) {
    const srv = server(), kept = {}, a = open(srv, blank(), kept);
    await a.account.signIn('ann@example.com', '123456'); a.set(5); await wait();
    const b = open(srv, a.store.get(), kept);
    await b.account.open();
    await a.account.signOut();
    if (heard) b.account.storageChanged({ key: SESSION });
    b.store.replace(blank()); await wait(); // what state.js does when the saved plan disappears
    assert.equal(srv.plans.ann.data.n, 5);
    const back = open(srv, blank(), kept);
    await back.account.signIn('ann@example.com', '123456'); await wait();
    assert.deepEqual([back.n(), srv.plans.ann.data.n], [5, 5], heard ? 'told' : 'not told');
  }
});
run('a tab left open for one student never saves into another’s account', async (open) => {
  const srv = server(), kept = {}, a = open(srv, blank(), kept);
  await a.account.signIn('ann@example.com', '123456'); a.set(5); await wait();
  const b = open(srv, blank(), kept);
  await b.account.signIn('bob@example.com', '123456');
  a.set(6); await wait();
  assert.deepEqual([srv.plans.bob, srv.plans.ann.data.n, a.account.get().user], [undefined, 5, null]);
});
run('deleting the account removes it from the server and this browser', async (open) => {
  const srv = server(), a = open(srv);
  await a.account.signIn('ann@example.com', '123456'); a.set(5); await wait();
  srv.online = false;
  await assert.rejects(a.account.deleteAccount(), { code: 'network' });
  assert.deepEqual([a.n(), a.account.get().user.id], [5, 'ann'], 'nothing is cleared when it fails');
  srv.online = true; await a.account.deleteAccount(); await wait();
  assert.deepEqual([srv.users, srv.plans, a.n(), Object.keys(a.kept)], [{}, {}, 0, []]);
});
