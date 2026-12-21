// Google Calendar access requests (worker: cloudflare-worker/access.js).
//
// Someone Google turns away (the app is in "testing": only listed people may
// sign in) sends their name and Gmail address; the owner gets a push, adds
// them in Google Cloud, taps "Added"; the asker's app sees it's approved.
// The owner's device proves itself once with a Google token for the owner's
// account and keeps a device key — not under fc.*, so it's never in a backup.

import { WORKER_BASE } from './proxy.js?v=410';

const REQ = 'fc.access.req';            // the asker's own request (id, name, email, status)
const OWNER = 'access.ownerKey';        // this device is the owner's
const NOT_OWNER = 'access.notOwner';    // a token already turned down (don't ask each paint)
export const CONSOLE_URL = 'https://console.cloud.google.com/auth/audience?project=flight-card-517514';

const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} };
async function call(path, body) {
  const r = await fetch(`${WORKER_BASE}/access/${path}`, body ? {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  } : {});
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || `HTTP ${r.status}`); e.status = r.status; throw e; }
  return j;
}

// ---- The asker ----
export function myRequest() { try { return JSON.parse(get(REQ) || 'null'); } catch { return null; } }
export async function request(name, email) {
  const j = await call('request', { name, email });
  const rec = { id: j.id, name, email, status: j.status || 'pending', at: Date.now() };
  set(REQ, JSON.stringify(rec));
  return rec;
}
export async function refreshMine() {
  const r = myRequest();
  if (!r || r.status === 'approved') return r;
  try {
    const j = await call('status?id=' + encodeURIComponent(r.id));
    if (j.status && j.status !== r.status) { r.status = j.status; set(REQ, JSON.stringify(r)); }
  } catch {}
  return r;
}
export function forgetMine() { set(REQ, null); }

// ---- The owner ----
export const isOwner = () => !!get(OWNER);
// Once per Google token: is this the owner's account? Yes → a device key.
export async function claimOwner(token) {
  if (isOwner() || !token) return isOwner();
  const tag = String(token).slice(-12);
  if (get(NOT_OWNER) === tag) return false;
  try {
    const j = await call('owner', { token });
    if (j.ownerKey) set(OWNER, j.ownerKey);
  } catch (e) { if (e.status === 403) set(NOT_OWNER, tag); }
  return isOwner();
}
export const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const pushOn = () => pushSupported() && Notification.permission === 'granted' && get('access.pushOn') === '1';
const unb64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
// Ask for notifications (must be from a tap), subscribe, hand the worker the
// subscription, and send a test push.
export async function enablePush() {
  if (!pushSupported()) throw new Error('Notifications need the Home Screen app (Share → Add to Home Screen), iOS 16.4 or later.');
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notifications are off for Flight Card — turn them on in iOS Settings → Notifications.');
  const { publicKey } = await call('vapid');
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64u(publicKey) });
  await call('owner', { ownerKey: get(OWNER), subscription: sub.toJSON() });
  set('access.pushOn', '1');
  await call('test', { ownerKey: get(OWNER) }).catch(() => {});
}
export async function list() { return (await call('list', { ownerKey: get(OWNER) })).requests || []; }
export async function decide(id, status) { return call('decide', { ownerKey: get(OWNER), id, status }); }
export function leaveOwner() { set(OWNER, null); set('access.pushOn', null); }
