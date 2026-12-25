/* Reads a student's Loop calendar link on the server.
   The link carries a token, so anyone who has it can read that student's calendar. It is never logged,
   never put in an error, and only stored encrypted. Runs in Node and in Deno (Supabase Edge Functions). */
import https from 'node:https';
import dns from 'node:dns/promises';
import { isIPv4, isIPv6 } from 'node:net';

const HOST = 'loop.dcu.ie';
const LIMITS = { timeoutMs: 10000, maxBytes: 2000000, maxRedirects: 3 };

/** What the student sees for each problem. None of them repeats the link. */
export const PROBLEMS = {
  'not-a-link': 'That doesn’t look like a web address. It should start with https://.',
  'not-loop': 'Only calendar links from Loop can be read.',
  'loop-page': 'That is a Loop page, not your calendar link. In Loop, open Calendar, then “Import or export calendars”, then “Export calendar”, and press “Get calendar URL”.',
  'incomplete': 'Part of that link is missing. Copy the whole address from Loop.',
  'blocked': 'Loop sent us to an address we don’t read from.',
  'unreachable': 'Loop didn’t answer.',
  'too-slow': 'Loop took too long to answer.',
  'too-big': 'That calendar is too large to read.',
  'not-calendar': 'Loop didn’t return a calendar. The link may have been reset. Copy a new one from Loop.',
  'unreadable': 'The saved link can’t be opened any more. Add it again.',
};
export class LinkError extends Error {
  constructor(code) { super(PROBLEMS[code]); this.name = 'LinkError'; this.code = code; }
}

/** Check a pasted link and rebuild it from the parts we recognise, so nothing else in it is ever requested. */
export function parseLoopLink(raw) {
  let u;
  try { u = new URL(String(raw || '').trim().replace(/^(webcals?|http):\/\//i, 'https://')); } catch { throw new LinkError('not-a-link'); }
  if (u.protocol !== 'https:') throw new LinkError('not-a-link');
  if (u.hostname !== HOST || u.port || u.username || u.password) throw new LinkError('not-loop');
  if (!/^(\/[a-z0-9_-]+)?\/calendar\/export_execute\.php$/i.test(u.pathname)) throw new LinkError('loop-page');
  const get = (name, shape) => { const v = u.searchParams.get(name); return v && shape.test(v) ? v : null; };
  const userid = get('userid', /^\d{1,12}$/);
  const token = get('authtoken', /^[A-Za-z0-9]{20,128}$/);
  if (!userid || !token) throw new LinkError('incomplete');
  const out = new URL('https://' + HOST + u.pathname);
  out.searchParams.set('userid', userid);
  out.searchParams.set('authtoken', token);
  for (const name of ['preset_what', 'preset_time']) { const v = get(name, /^[a-z]{1,30}$/); if (v) out.searchParams.set(name, v); }
  return out.href;
}

/* ---- Addresses ---- */
const V4_BLOCKED = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 3],
];
const v4 = (ip) => ip.split('.').reduce((n, part) => n * 256 + +part, 0);
/** True only for an ordinary public internet address. Anything unusual counts as private. */
export function isPublicAddress(ip) {
  if (isIPv4(ip)) return !V4_BLOCKED.some(([base, bits]) => Math.floor(v4(ip) / 2 ** (32 - bits)) === Math.floor(v4(base) / 2 ** (32 - bits)));
  if (!isIPv6(ip)) return false;
  // Public IPv6 is 2000::/3. Within it, leave out 2001:0000-01ff, 2001:db8 (examples), 2002 (wraps an IPv4 address) and 3fff (examples).
  const [a, b] = ip.split(':').map((x) => parseInt(x || '0', 16));
  return a >= 0x2000 && a <= 0x3ffe && a !== 0x2002 && !(a === 0x2001 && (b < 0x200 || b === 0xdb8));
}

/** Look a name up and refuse it if any answer is private. */
async function safeAddresses(host, resolve) {
  let found;
  try { found = await resolve(host); } catch { throw new LinkError('unreachable'); }
  if (!found.length) throw new LinkError('unreachable');
  if (!found.every((x) => isPublicAddress(x.address))) throw new LinkError('blocked');
  return found;
}

/** One request, to an address that has already been checked. Returns { redirect } or { text }. */
function readOnce(url, addresses, { request, limits, left }) {
  return new Promise((done, fail) => {
    let req;
    const stop = (code) => { clearTimeout(timer); fail(new LinkError(code)); if (req) req.destroy(); };
    const timer = setTimeout(() => stop('too-slow'), left);
    // Connect to the checked address itself. Looking the name up a second time could give a different answer.
    let pinned = false;
    const lookup = (_host, options, cb) => { pinned = true; return (options && options.all ? cb(null, addresses) : cb(null, addresses[0].address, addresses[0].family)); };
    try {
      req = request(url, { lookup, agent: false, headers: { accept: 'text/calendar', 'accept-encoding': 'identity', 'user-agent': 'TimeStable calendar reader' } }, (res) => {
        const used = res.socket && res.socket.remoteAddress;
        if (!pinned || (used && !addresses.some((x) => x.address === used.replace(/^::ffff:/, '')))) return stop('blocked');
        if (res.statusCode >= 300 && res.statusCode < 400) { clearTimeout(timer); done({ redirect: res.headers.location || '' }); req.destroy(); return; }
        if (res.statusCode >= 500) return stop('unreachable');
        if (res.statusCode !== 200) return stop('not-calendar');
        const chunks = [];
        let size = 0;
        res.on('data', (chunk) => { size += chunk.length; if (size > limits.maxBytes) stop('too-big'); else chunks.push(chunk); });
        res.on('error', () => stop('unreachable'));
        res.on('aborted', () => stop('unreachable'));
        res.on('end', () => { clearTimeout(timer); done({ text: Buffer.concat(chunks).toString('utf8') }); });
      });
      req.on('error', () => stop('unreachable'));
      req.end();
    } catch { stop('unreachable'); }
  });
}

/** Fetch the calendar behind a link. https only, Loop only, with the address checked again on every redirect. */
export async function fetchCalendar(link, { resolve = (host) => dns.lookup(host, { all: true }), request = https.request, limits = {} } = {}) {
  const l = { ...LIMITS, ...limits };
  const deadline = Date.now() + l.timeoutMs;
  let url = parseLoopLink(link);
  for (let hop = 0; hop <= l.maxRedirects; hop++) {
    const left = deadline - Date.now();
    if (left <= 0) throw new LinkError('too-slow');
    let timer;
    const late = new Promise((_, fail) => { timer = setTimeout(() => fail(new LinkError('too-slow')), left); });
    const addresses = await Promise.race([safeAddresses(HOST, resolve), late]).finally(() => clearTimeout(timer));
    const got = await readOnce(url, addresses, { request, limits: l, left: Math.max(1, deadline - Date.now()) });
    if (got.redirect == null) {
      // A cut-off file would look as if deadlines had been removed, so the end has to be there too.
      if (!/^\uFEFF?\s*BEGIN:VCALENDAR/i.test(got.text) || !/END:VCALENDAR\s*$/i.test(got.text)) throw new LinkError('not-calendar');
      // The database refuses both of these, and one refused calendar must not stop everyone else's refresh.
      if (got.text.includes('\0')) throw new LinkError('not-calendar');
      if (Buffer.byteLength(got.text) > l.maxBytes) throw new LinkError('too-big'); // unreadable bytes grow when replaced
      return got.text;
    }
    let next;
    try { next = new URL(got.redirect, url); } catch { throw new LinkError('blocked'); }
    if (next.protocol !== 'https:' || next.hostname !== HOST || next.port || next.username || next.password) throw new LinkError('blocked');
    url = next.href;
  }
  throw new LinkError('blocked');
}

/* ---- Encryption: AES-256-GCM, tied to the student so a sealed link is useless in anyone else's row ---- */
const bytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
const base64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
/** `key` is 32 random bytes in base64, kept in the server's secrets: openssl rand -base64 32 */
async function keyFrom(key) {
  let raw = [];
  try { raw = bytes(key || ''); } catch { /* reported below */ }
  if (raw.length !== 32) throw new Error('The link encryption key must be 32 bytes in base64.');
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
const boundTo = (userId) => new TextEncoder().encode('loop-link:' + userId);

export async function sealLink(link, userId, key) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: boundTo(userId) }, await keyFrom(key), new TextEncoder().encode(link));
  return 'v1.' + base64(iv) + '.' + base64(sealed);
}
export async function openLink(sealed, userId, key) {
  const k = await keyFrom(key); // a missing key is our mistake, not a problem with the link
  try {
    const [version, iv, data] = String(sealed).split('.');
    if (version !== 'v1') throw new Error('unknown version');
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(iv), additionalData: boundTo(userId) }, k, bytes(data)));
  } catch { throw new LinkError('unreadable'); }
}

/* ---- What the server does with a link. `db` has save, claim and record: the three server functions in the database. ---- */
/** Add or replace a link. It is saved only if it works, and nothing about it is sent back. */
export async function addLink({ userId, link, db, key, fetch = fetchCalendar }) {
  const clean = parseLoopLink(link);
  const calendar = await fetch(clean);
  await db.save(userId, await sealLink(clean, userId, key), calendar);
}
/** Read the links that are due. A failure keeps the last good copy and is noted for the student. */
export async function refreshLinks({ db, key, max = 10, fetch = fetchCalendar }) {
  await keyFrom(key);
  const count = { read: 0, failed: 0 };
  for (const { user_id: userId, sealed } of await db.claim(max)) {
    let calendar = null, problem = null;
    try { calendar = await fetch(await openLink(sealed, userId, key)); }
    catch (e) { problem = e instanceof LinkError ? e.code : 'unreachable'; }
    await db.record(userId, sealed, calendar, problem);
    count[problem ? 'failed' : 'read']++;
  }
  return count;
}
