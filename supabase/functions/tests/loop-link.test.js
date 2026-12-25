/* Run with: node --test
   A real https server on this computer plays the part of Loop. No request leaves the machine. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import https from 'node:https';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseLoopLink, isPublicAddress, fetchCalendar, sealLink, openLink, addLink, refreshLinks, LinkError, PROBLEMS } from '../_shared/loop-link.js';

const TOKEN = 'abcdef0123456789abcdef0123456789abcdef01'; // made up
const LINK = 'https://loop.dcu.ie/calendar/export_execute.php?userid=123&authtoken=' + TOKEN + '&preset_what=all&preset_time=custom';
const CAL = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n';
const KEY = Buffer.alloc(32, 7).toString('base64');
const code = (c) => (e) => e instanceof LinkError && e.code === c && !e.message.includes(TOKEN) && !String(e.stack).includes(TOKEN);

let server, port, ca, dir, handler, hits, sockets;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'loop-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=loop.dcu.ie', '-addext', 'subjectAltName=DNS:loop.dcu.ie', '-keyout', join(dir, 'k'), '-out', join(dir, 'c')], { stdio: 'ignore' });
  ca = readFileSync(join(dir, 'c'), 'utf8');
  sockets = new Set();
  server = https.createServer({ key: readFileSync(join(dir, 'k'), 'utf8'), cert: ca }, (q, r) => { hits.push(q.url); handler(q, r); });
  server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
after(() => { for (const s of sockets) s.destroy(); server.close(); rmSync(dir, { recursive: true }); });

const PUBLIC = async () => [{ address: '136.206.1.1', family: 4 }];
/** Goes through the real code, then swaps in the test server's address and port at the last moment. */
const toTestServer = (url, options, cb) => https.request(url, { ...options, port, ca, lookup: (h, o, done) => options.lookup(h, o, (err) => (err ? done(err) : o && o.all ? done(null, [{ address: '127.0.0.1', family: 4 }]) : done(null, '127.0.0.1', 4))) }, (res) => {
  Object.defineProperty(res, 'socket', { value: { remoteAddress: '136.206.1.1' } });
  cb(res);
});
const read = (h, options = {}) => { handler = h; hits = []; return fetchCalendar(LINK, { resolve: PUBLIC, request: toTestServer, ...options }); };

test('a Loop calendar link is accepted and tidied', () => {
  assert.equal(parseLoopLink(' ' + LINK + ' '), LINK);
  assert.equal(parseLoopLink(LINK.replace('https:', 'webcal:')), LINK);
  assert.equal(parseLoopLink(LINK.replace('https:', 'http:')), LINK, 'never fetched without encryption');
  assert.equal(parseLoopLink(LINK + '&next=http://evil.example#x'), LINK, 'unknown parts are dropped');
});
test('everything else is refused', () => {
  const refuse = (link, c) => assert.throws(() => parseLoopLink(link), code(c), link);
  refuse('', 'not-a-link'); refuse('hello', 'not-a-link'); refuse('file:///etc/passwd', 'not-a-link'); refuse('javascript:alert(1)', 'not-a-link');
  refuse('https://loop.dcu.ie/course/view.php?id=1', 'loop-page'); refuse('https://loop.dcu.ie/calendar/view.php', 'loop-page');
  refuse('https://loop.dcu.ie/calendar/export_execute.php?userid=123', 'incomplete');
  refuse(LINK.replace('userid=123', 'userid=abc'), 'incomplete');
  for (const host of ['loop.dcu.ie.evil.example', 'evil.example', 'loop.dcu.ie:8443', 'user:pass@loop.dcu.ie', 'xloop.dcu.ie', '127.0.0.1', '[::1]', 'loop.dcu.ie@evil.example', 'loop.dcu.ie.']) refuse(LINK.replace('loop.dcu.ie', host), 'not-loop');
});
test('private and internal addresses are recognised, however they are written', () => {
  for (const ip of ['0.0.0.0', '10.1.2.3', '100.64.0.1', '127.0.0.1', '169.254.169.254', '172.16.0.1', '172.31.255.255', '192.168.1.1', '198.18.0.1', '224.0.0.1', '255.255.255.255',
    '::', '::1', '::ffff:127.0.0.1', '::ffff:8.8.8.8', '64:ff9b::a00:1', 'fc00::1', 'fd00:ec2::254', 'fe80::1', 'ff02::1', '2001::1', '2001:db8::1', '2002:7f00:1::', '3fff::1', 'localhost', '']) assert.equal(isPublicAddress(ip), false, ip);
  for (const ip of ['8.8.8.8', '136.206.1.1', '172.15.0.1', '172.32.0.1', '100.128.0.1', '2a00:1450:400b::1', '2001:770:10::1']) assert.equal(isPublicAddress(ip), true, ip);
});

test('a calendar is read', async () => {
  assert.equal(await read((q, r) => r.end(CAL)), CAL);
  assert.deepEqual(hits, [new URL(LINK).pathname + new URL(LINK).search]);
});
test('a name that leads to a private address is never contacted', async () => {
  for (const answers of [['10.0.0.1'], ['127.0.0.1'], ['136.206.1.1', '169.254.169.254'], ['::1']]) {
    let asked = false;
    await assert.rejects(read(() => {}, { resolve: async () => answers.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })), request: () => { asked = true; } }), code('blocked'));
    assert.equal(asked, false);
  }
});
test('the connection goes to the address that was checked, without a second lookup', async () => {
  // "loop.dcu.ie" resolves to 127.0.0.1 here only through the lookup the reader passes on. The real name is never used.
  let used;
  const request = (url, options, cb) => https.request(url, { ...options, port, ca, lookup: (h, o, done) => options.lookup(h, o, (...a) => { used = a[1]; o && o.all ? done(null, [{ address: '127.0.0.1', family: 4 }]) : done(null, '127.0.0.1', 4); }) }, cb);
  // The server that answers isn't at the checked address, so the answer is refused as well.
  await assert.rejects(read((q, r) => r.end(CAL), { request }), code('blocked'));
  assert.equal(Array.isArray(used) ? used[0].address : used, '136.206.1.1');
});
test('a server with the wrong certificate is refused', async () => {
  // The test server's certificate is trusted only when `ca` is passed, and here it isn't.
  const request = (url, options, cb) => https.request(url, { ...options, port, lookup: (h, o, done) => (o && o.all ? done(null, [{ address: '127.0.0.1', family: 4 }]) : done(null, '127.0.0.1', 4)) }, cb);
  await assert.rejects(read((q, r) => r.end(CAL), { request }), code('unreachable'));
  assert.equal(hits.length, 0);
});

const redirect = (to) => (q, r) => { r.writeHead(302, { location: to }); r.end(); };
test('redirects are followed only within Loop, over https', async () => {
  assert.equal(await read((q, r) => (q.url === '/moved' ? r.end(CAL) : redirect('/moved')(q, r))), CAL);
  for (const to of ['http://loop.dcu.ie/x', 'https://evil.example/x', 'https://127.0.0.1/x', 'https://loop.dcu.ie:8443/x', 'https://a:b@loop.dcu.ie/x', 'file:///etc/passwd', 'https://']) {
    await assert.rejects(read(redirect(to)), code('blocked'), to);
    assert.equal(hits.length, 1, to);
  }
  await assert.rejects(read(redirect('/again')), code('blocked'));
  assert.equal(hits.length, 4, 'gives up after three redirects');
});
test('the address is checked again after a redirect', async () => {
  let n = 0;
  await assert.rejects(read(redirect('/moved'), { resolve: async () => [{ address: n++ ? '10.0.0.1' : '136.206.1.1', family: 4 }] }), code('blocked'));
  assert.equal(hits.length, 1);
});
test('size and time limits hold', async () => {
  await assert.rejects(read((q, r) => r.end('BEGIN:VCALENDAR' + 'x'.repeat(5000)), { limits: { maxBytes: 1000 } }), code('too-big'));
  await assert.rejects(read(() => {}, { limits: { timeoutMs: 150 } }), code('too-slow'));
  await assert.rejects(read((q, r) => { const t = setInterval(() => r.write('x'), 20); r.on('close', () => clearInterval(t)); }, { limits: { timeoutMs: 200 } }), code('too-slow'), 'a slow drip counts too');
  await assert.rejects(read(() => {}, { limits: { timeoutMs: 100 }, resolve: () => new Promise(() => {}) }), code('too-slow'), 'and a slow name lookup');
});
test('anything that is not a whole calendar is refused', async () => {
  await assert.rejects(read((q, r) => r.end('Invalid authentication')), code('not-calendar'));
  await assert.rejects(read((q, r) => r.end('<html>BEGIN:VCALENDAR END:VCALENDAR</html>')), code('not-calendar'));
  await assert.rejects(read((q, r) => r.end('BEGIN:VCALENDAR\r\nBEGIN:VEVENT')), code('not-calendar'), 'cut short');
  await assert.rejects(read((q, r) => r.end(CAL.replace('2.0', '2.0\0'))), code('not-calendar'), 'a character the database refuses');
  await assert.rejects(read((q, r) => r.end(Buffer.concat([Buffer.from('BEGIN:VCALENDAR\r\n'), Buffer.alloc(500, 0xff), Buffer.from('\r\nEND:VCALENDAR')])), { limits: { maxBytes: 1000 } }), code('too-big'), 'unreadable bytes');
  await assert.rejects(read((q, r) => { r.writeHead(404); r.end(CAL); }), code('not-calendar'));
  await assert.rejects(read((q, r) => { r.writeHead(503); r.end(CAL); }), code('unreachable'));
  await assert.rejects(read((q, r) => r.socket.destroy()), code('unreachable'));
});

test('a sealed link hides the token and opens only for its own student', async () => {
  const sealed = await sealLink(LINK, 'student-a', KEY);
  assert.match(sealed, /^v1\./);
  assert.ok(!sealed.includes(TOKEN) && !Buffer.from(sealed.split('.')[2], 'base64').toString().includes('loop'));
  assert.notEqual(sealed, await sealLink(LINK, 'student-a', KEY), 'the same link never looks the same twice');
  assert.equal(await openLink(sealed, 'student-a', KEY), LINK);
  await assert.rejects(openLink(sealed, 'student-b', KEY), code('unreadable'));
  await assert.rejects(openLink(sealed, 'student-a', Buffer.alloc(32, 8).toString('base64')), code('unreadable'));
  await assert.rejects(openLink('v1.x', 'student-a', KEY), code('unreadable'));
  await assert.rejects(sealLink(LINK, 'student-a', 'short'), /32 bytes/);
});

const fakeDb = (due = []) => { const calls = []; return { calls, save: async (...a) => { calls.push(['save', ...a]); }, claim: async () => due, record: async (...a) => { calls.push(['record', ...a]); } }; };
test('adding a link reads it first, and saves it only if that works', async () => {
  const db = fakeDb();
  assert.equal(await addLink({ userId: 'a', link: LINK, db, key: KEY, fetch: async () => CAL }), undefined, 'nothing is sent back');
  const [, user, sealed, calendar] = db.calls[0];
  assert.deepEqual([user, calendar, await openLink(sealed, 'a', KEY)], ['a', CAL, LINK]);
  const none = fakeDb();
  await assert.rejects(addLink({ userId: 'a', link: LINK, db: none, key: KEY, fetch: async () => { throw new LinkError('not-calendar'); } }), code('not-calendar'));
  await assert.rejects(addLink({ userId: 'a', link: 'https://loop.dcu.ie/my/', db: none, key: KEY, fetch: async () => CAL }), code('loop-page'));
  assert.equal(none.calls.length, 0);
});
test('one broken link does not stop the others, and is noted without a calendar', async () => {
  const good = await sealLink(LINK, 'a', KEY), stolen = await sealLink(LINK, 'a', KEY), down = await sealLink(LINK.replace('123', '999'), 'c', KEY);
  const db = fakeDb([{ user_id: 'b', sealed: stolen }, { user_id: 'c', sealed: down }, { user_id: 'a', sealed: good }]);
  const fetch = async (l) => { if (l.includes('999')) throw new Error('socket ' + l); return CAL; };
  assert.deepEqual(await refreshLinks({ db, key: KEY, fetch }), { read: 1, failed: 2 });
  assert.deepEqual(db.calls, [['record', 'b', stolen, null, 'unreadable'], ['record', 'c', down, null, 'unreachable'], ['record', 'a', good, CAL, null]]);
});
test('a missing key stops the refresh before any link is marked as tried', async () => {
  let claimed = false;
  await assert.rejects(refreshLinks({ db: { claim: async () => { claimed = true; return []; } }, key: '' }), /32 bytes/);
  assert.equal(claimed, false);
});
test('every problem has words for the student', () => { for (const c of Object.keys(PROBLEMS)) assert.ok(PROBLEMS[c].length > 10); });
