/* Run with: node --test
   Two browsers and one pretend account that behaves like the `plans` table. Uses the app's real store. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

globalThis.window = globalThis;
globalThis.React = { createElement() {} };
globalThis.htm = { bind() {} };
const require = createRequire(import.meta.url);
require('../core.js');
require('../sync.js');
const TS = globalThis.TS;

const blank = () => ({ version: 1, onboarded: false, setup: { step: 'welcome' }, n: 0 });
const plan = (n) => ({ ...blank(), onboarded: true, n });
const wait = (ms = 25) => new Promise((r) => setTimeout(r, ms));

function account(row = null) {
  const api = {
    row, online: true, saves: 0, during: null,
    async load() { if (!api.online) throw new Error('offline'); return structuredClone(api.row); },
    async save(data, revision) {
      api.saves++;
      if (api.during) { const f = api.during; api.during = null; await f(); }
      if (!api.online) throw new Error('offline');
      if ((api.row ? api.row.revision : null) !== revision) return { stale: true };
      api.row = { data: structuredClone(data), revision: (revision || 0) + 1 };
      return { revision: api.row.revision };
    },
  };
  return api;
}
function browser(api, state = blank(), kept = {}) {
  const store = TS.createStore(state);
  const storage = { read: (k) => structuredClone(kept[k]) || null, write: (k, v) => { kept[k] = structuredClone(v); }, remove: (k) => { delete kept[k]; } };
  const sync = TS.createSync({ store, api, storage, delay: 5, retryDelay: 15 });
  return { store, sync, kept, n: () => store.get().n, set: (n) => store.set((d) => { d.n = n; d.onboarded = true; }), is: (status, question = null) => assert.deepEqual([sync.get().status, sync.get().question], [status, question]) };
}
/** Every test ends signed out, so no timer is left running. */
const run = (name, fn) => test(name, async () => { const open = []; try { await fn((...a) => { const b = browser(...a); open.push(b); return b; }); } finally { for (const b of open) await b.sync.stop(); } });

run('signed out, nothing is sent anywhere', async (open) => {
  const api = account(), a = open(api, plan(1));
  a.set(2); await wait();
  assert.equal(api.saves, 0); a.is('off');
});
run('signing up offers to move the local plan, and waits for the answer', async (open) => {
  const api = account(), a = open(api, plan(1));
  await a.sync.start('ann'); a.is('ask', 'move');
  a.set(2); await wait();
  assert.equal(api.saves, 0);
  await a.sync.answer('browser'); a.is('synced');
  assert.equal(api.row.data.n, 2);
});
run('a new browser gets the account’s plan', async (open) => {
  const a = open(account({ data: plan(7), revision: 3 }));
  await a.sync.start('ann'); a.is('synced');
  assert.equal(a.n(), 7);
});
run('two different plans are never merged or replaced without asking', async (open) => {
  for (const [keep, want] of [['browser', 1], ['account', 7]]) {
    const api = account({ data: plan(7), revision: 3 }), a = open(api, plan(1));
    await a.sync.start('ann'); a.is('ask', 'choose');
    assert.deepEqual([a.n(), api.row.data.n, a.sync.get().account.data.n], [1, 7, 7]);
    await a.sync.answer(keep); a.is('synced');
    assert.deepEqual([a.n(), api.row.data.n], [want, want]);
  }
});
run('a change on one device reaches the other', async (open) => {
  const api = account(), a = open(api), b = open(api);
  await a.sync.start('ann'); await b.sync.start('ann');
  a.set(5); await wait(); a.is('synced');
  await b.sync.refresh();
  assert.equal(b.n(), 5);
});
run('changes on both devices: the later one is asked, and neither is lost', async (open) => {
  const api = account({ data: plan(1), revision: 1 }), a = open(api), b = open(api);
  await a.sync.start('ann'); await b.sync.start('ann');
  a.set(2); await wait();
  b.set(3); await wait(); b.is('ask', 'choose');
  assert.deepEqual([b.n(), api.row.data.n], [3, 2]);
  await b.sync.answer('browser');
  await a.sync.refresh();
  assert.equal(a.n(), 3);
});
run('several quick changes make one save', async (open) => {
  const api = account({ data: plan(1), revision: 1 }), a = open(api);
  await a.sync.start('ann');
  for (let i = 2; i < 10; i++) a.set(i);
  await wait();
  assert.equal(api.saves, 1); assert.equal(api.row.data.n, 9);
});
run('a change made during a save is saved next', async (open) => {
  const api = account({ data: plan(1), revision: 1 }), a = open(api);
  await a.sync.start('ann');
  api.during = async () => a.set(3);
  a.set(2); await wait(40); a.is('synced');
  assert.deepEqual([api.saves, api.row.data.n], [2, 3]);
});
run('offline changes wait and are sent later', async (open) => {
  const api = account({ data: plan(1), revision: 1 }), a = open(api);
  await a.sync.start('ann');
  api.online = false; a.set(2); await wait(12); a.is('waiting');
  assert.equal(a.n(), 2);
  api.online = true; await wait(40); a.is('synced');
  assert.equal(api.row.data.n, 2);
});
run('unsaved changes survive closing the page', async (open) => {
  const api = account({ data: plan(1), revision: 1 }), kept = {}, a = open(api, blank(), kept);
  await a.sync.start('ann');
  api.online = false; a.set(2);
  assert.equal(await a.sync.stop(), false, 'not safe to clear this browser');
  api.online = true;
  const again = open(api, a.store.get(), kept);
  await again.sync.start('ann'); await wait(); again.is('synced');
  assert.equal(api.row.data.n, 2);
});
run('signing out saves first and says it is safe to clear', async (open) => {
  const api = account({ data: plan(1), revision: 1 }), a = open(api);
  await a.sync.start('ann');
  a.set(2);
  assert.equal(await a.sync.stop(), true);
  assert.deepEqual([api.row.data.n, Object.keys(a.kept).length], [2, 0]);
  a.set(9); await wait();
  assert.equal(api.row.data.n, 2, 'nothing is sent after signing out');
});
run('signing out during a save doesn’t mix up accounts', async (open) => {
  const ann = account({ data: plan(1), revision: 1 }), a = open(ann);
  await a.sync.start('ann');
  let release; ann.during = () => new Promise((r) => { release = r; });
  a.set(2); await wait();
  const stopping = a.sync.stop(); release();
  assert.equal(await stopping, true);
  assert.equal(ann.row.data.n, 2);
});
run('another student on the same computer is asked, never handed the first one’s plan', async (open) => {
  const kept = {}, ann = account({ data: plan(1), revision: 1 }), a = open(ann, blank(), kept);
  await a.sync.start('ann'); ann.online = false; a.set(2); await a.sync.stop();
  const bob = account({ data: plan(50), revision: 1 }), b = open(bob, a.store.get(), kept);
  await b.sync.start('bob'); b.is('ask', 'choose');
  assert.equal(bob.row.data.n, 50);
});
run('deleting everything here empties the account, unless another device has newer work', async (open) => {
  const api = account({ data: plan(1), revision: 1 }), a = open(api), b = open(api);
  await a.sync.start('ann'); await b.sync.start('ann');
  a.store.replace(blank()); await wait();
  assert.equal(api.row.data.onboarded, false);
  b.set(4); await wait(); b.is('ask', 'choose');
});
run('a plan from a newer version of the app is left alone', async (open) => {
  const api = account({ data: { version: 2, better: true }, revision: 9 }), a = open(api, plan(1));
  await a.sync.start('ann'); a.is('ask', 'reload');
  await a.sync.answer('browser'); a.set(2); await wait();
  assert.deepEqual([a.n(), api.row.data.version, api.saves], [2, 2, 0]);
});
run('a save whose answer got lost is not mistaken for another device', async (open) => {
  const api = account({ data: plan(1), revision: 1 }), a = open(api);
  await a.sync.start('ann');
  const save = api.save;
  api.save = async (...x) => { api.save = save; await save(...x); throw new Error('connection lost'); };
  a.set(2); await wait(60); a.is('synced');
  assert.deepEqual([api.row.data.n, api.row.revision], [2, 2]);
});
run('an emptied browser never empties the account when signing in', async (open) => {
  const api = account({ data: plan(1), revision: 1 }), kept = {}, a = open(api, blank(), kept);
  await a.sync.start('ann'); api.online = false; a.set(2); await a.sync.stop(); api.online = true;
  const again = open(api, blank(), kept);
  await again.sync.start('ann'); await wait(); again.is('synced');
  assert.deepEqual([again.n(), api.row.data.n], [1, 1]);
});
run('stopping without saving sends nothing and forgets the account', async (open) => {
  const api = account({ data: plan(1), revision: 1 }), a = open(api);
  await a.sync.start('ann'); a.set(2);
  await a.sync.stop({ save: false }); a.store.replace(blank()); await wait();
  assert.deepEqual([api.saves, Object.keys(a.kept).length], [0, 0]);
});
