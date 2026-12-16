// Google Calendar access requests, with a push to the owner.
//
// Flight Card's Google sign-in is in Google's "testing" mode: only people on
// the project's test-user list can sign in, and Google never tells anyone
// when a stranger is turned away. So the app asks first: someone not on the
// list sends their name and Gmail address here; the owner's devices get a
// Web Push; the owner adds them in Google Cloud and taps Approve; the asker's
// app sees "approved" and signs in.
//
// What's kept (KV, LOGBOOK namespace): each request's name + address (60
// days), the owner's push subscriptions, the owner's device keys and this
// worker's own VAPID key pair (made here on first use, never leaves KV). No
// calendar data and no Google token is ever stored: the token is used once,
// to ask Google whose it is.
//
// Who the owner is: the SHA-256 of their Google address, so the address
// itself isn't in this public repository.
const OWNER_SHA256 = '1d244060bf9ad9441d3568de26bd68e23b7d9f1c07bef0eae236a1371f94c070';
const VAPID_SUB = 'https://brook46.github.io/b737-asu-pwa/';
const REQ_TTL_S = 60 * 24 * 3600;
const MAX_PENDING = 100;
const RATE_PER_DAY = 5;
const EMAIL_RE = /^[^\s@<>"']{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,}$/;

const enc = new TextEncoder();
export const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64u = (s) => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((String(s).length + 3) % 4)), c => c.charCodeAt(0));
const cat = (...a) => { const n = a.reduce((s, x) => s + x.length, 0), o = new Uint8Array(n); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const sha256hex = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
async function hmac(key, data) {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}

// ---------- Web Push (RFC 8291 aes128gcm + RFC 8292 VAPID) ----------
export async function encryptPayload(sub, payload, { salt = crypto.getRandomValues(new Uint8Array(16)), local = null } = {}) {
  const uaPub = unb64u(sub.keys.p256dh), auth = unb64u(sub.keys.auth);
  const kp = local || await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const asPub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, kp.privateKey, 256));
  const prkKey = await hmac(auth, shared);
  const ikm = await hmac(prkKey, cat(enc.encode('WebPush: info\0'), uaPub, asPub, new Uint8Array([1])));
  const prk = await hmac(salt, ikm);
  const cek = (await hmac(prk, cat(enc.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
  const nonce = (await hmac(prk, cat(enc.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, cat(enc.encode(payload), new Uint8Array([2]))));
  const rs = new Uint8Array([0, 0, 16, 0]);                                  // 4096
  return cat(salt, rs, new Uint8Array([asPub.length]), asPub, ct);
}

async function vapidKeys(kv) {
  let v = await kv.get('access:vapid', { type: 'json' });
  if (!v) {
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    v = { priv: await crypto.subtle.exportKey('jwk', kp.privateKey), pub: b64u(await crypto.subtle.exportKey('raw', kp.publicKey)) };
    await kv.put('access:vapid', JSON.stringify(v));
  }
  return v;
}
export async function vapidAuth(endpoint, v, now = Date.now()) {
  const aud = new URL(endpoint).origin;
  const head = b64u(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64u(enc.encode(JSON.stringify({ aud, exp: Math.floor(now / 1000) + 12 * 3600, sub: VAPID_SUB })));
  const key = await crypto.subtle.importKey('jwk', v.priv, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${head}.${body}`));
  return `vapid t=${head}.${body}.${b64u(sig)}, k=${v.pub}`;
}
async function sendPush(sub, payload, v) {
  const body = await encryptPayload(sub, JSON.stringify(payload));
  return fetch(sub.endpoint, {
    method: 'POST',
    headers: { authorization: await vapidAuth(sub.endpoint, v), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '86400', urgency: 'high' },
    body,
  });
}
async function pushOwner(kv, payload) {
  const v = await vapidKeys(kv);
  const subs = await kv.list({ prefix: 'access:sub:' });
  let sent = 0;
  for (const k of subs.keys) {
    const sub = await kv.get(k.name, { type: 'json' });
    if (!sub) continue;
    try {
      const r = await sendPush(sub, payload, v);
      if (r.status === 404 || r.status === 410) await kv.delete(k.name);      // that device unsubscribed
      else if (r.ok) sent++;
    } catch {}
  }
  return sent;
}

// ---------- The routes ----------
async function isOwnerKey(kv, key) { return typeof key === 'string' && /^[0-9a-f-]{36}$/.test(key) && !!(await kv.get('access:owner:' + key)); }
async function googleEmail(token) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 4096) return null;
  const r = await fetch('https://www.googleapis.com/calendar/v3/users/me/calendarList/primary', { headers: { authorization: 'Bearer ' + token } });
  if (!r.ok) return null;
  const j = await r.json().catch(() => null);
  return j && typeof j.id === 'string' ? j.id.toLowerCase() : null;
}
async function listReqs(kv) {
  const out = [];
  let cursor;
  do {
    const res = await kv.list({ prefix: 'access:req:', cursor });
    for (const k of res.keys) { const r = await kv.get(k.name, { type: 'json' }); if (r) out.push(r); }
    cursor = res.list_complete ? null : res.cursor;
  } while (cursor);
  return out.sort((a, b) => b.at - a.at);
}

export async function handleAccess(request, env, url, { json }) {
  const kv = env && env.LOGBOOK;
  if (!kv) return json({ error: 'storage not configured' }, 503);
  const path = url.pathname.replace(/^\/access\/?/, '');
  const body = request.method === 'POST' ? await request.json().catch(() => ({})) : {};

  if (path === 'vapid' && request.method === 'GET') return json({ publicKey: (await vapidKeys(kv)).pub });

  // Someone not on the list asks.
  if (path === 'request' && request.method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase(), name = String(body.name || '').trim().slice(0, 60);
    if (!EMAIL_RE.test(email) || !name) return json({ error: 'Enter your name and Gmail address.' }, 400);
    const ip = request.headers.get('cf-connecting-ip') || 'x';
    const rlKey = 'access:rl:' + (await sha256hex(ip)).slice(0, 16);
    const n = Number(await kv.get(rlKey) || 0);
    if (n >= RATE_PER_DAY) return json({ error: 'Too many requests today. Try again tomorrow.' }, 429);
    await kv.put(rlKey, String(n + 1), { expirationTtl: 24 * 3600 });
    const all = await listReqs(kv);
    const same = all.find(r => r.email === email && r.status === 'pending');
    if (same) return json({ id: same.id, status: same.status });
    if (all.filter(r => r.status === 'pending').length >= MAX_PENDING) return json({ error: 'The list is full right now.' }, 429);
    const id = crypto.randomUUID();
    const rec = { id, name, email, at: Date.now(), status: 'pending' };
    await kv.put('access:req:' + id, JSON.stringify(rec), { expirationTtl: REQ_TTL_S });
    await pushOwner(kv, { title: 'Google Calendar access', body: `${name} (${email}) asked to sign in to Flight Card`, tag: 'access-' + id, url: '?access=1' });
    return json({ id, status: 'pending' });
  }

  // The asker's app checks: approved yet?
  if (path === 'status' && request.method === 'GET') {
    const id = url.searchParams.get('id') || '';
    if (!/^[0-9a-f-]{36}$/.test(id)) return json({ error: 'bad id' }, 400);
    const r = await kv.get('access:req:' + id, { type: 'json' });
    return json({ status: r ? r.status : 'unknown' });
  }

  // The owner's device: proved by a Google token for the owner's account,
  // once; it gets a device key for the rest, and its push subscription.
  if (path === 'owner' && request.method === 'POST') {
    let key = body.ownerKey;
    if (!(await isOwnerKey(kv, key))) {
      const email = await googleEmail(body.token);
      if (!email || (await sha256hex(email)) !== OWNER_SHA256) return json({ owner: false }, 403);
      key = crypto.randomUUID();
      await kv.put('access:owner:' + key, String(Date.now()));
    }
    const sub = body.subscription;
    if (sub && typeof sub.endpoint === 'string' && /^https:\/\//.test(sub.endpoint) && sub.keys && sub.keys.p256dh && sub.keys.auth) {
      await kv.put('access:sub:' + (await sha256hex(sub.endpoint)).slice(0, 24), JSON.stringify({ endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } }));
    }
    return json({ owner: true, ownerKey: key });
  }

  if (!(await isOwnerKey(kv, body.ownerKey))) return json({ owner: false }, 403);
  if (path === 'list' && request.method === 'POST') return json({ requests: await listReqs(kv) });
  if (path === 'decide' && request.method === 'POST') {
    const id = String(body.id || ''), status = body.status === 'approved' ? 'approved' : 'dismissed';
    const r = await kv.get('access:req:' + id, { type: 'json' });
    if (!r) return json({ error: 'not found' }, 404);
    r.status = status; r.decidedAt = Date.now();
    await kv.put('access:req:' + id, JSON.stringify(r), { expirationTtl: REQ_TTL_S });
    return json({ ok: true, request: r });
  }
  if (path === 'test' && request.method === 'POST') {
    const sent = await pushOwner(kv, { title: 'Flight Card', body: 'Notifications for access requests are on.', tag: 'access-test', url: '?access=1' });
    return json({ sent });
  }
  return json({ error: 'not found' }, 404);
}
