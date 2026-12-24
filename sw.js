// The whole site is one locked file. After the right password this worker opens it in memory and serves the pages from it.
const V = '9a0816714e1d', NAME = 'wordground-' + V, ROOT = new URL(registration.scope).pathname;
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', woff2: 'font/woff2', pdf: 'application/pdf', mp4: 'video/mp4', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
const db = () => new Promise((ok, no) => { const r = indexedDB.open('wordground', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const kv = async (mode, f) => { const d = await db(); try { return await new Promise((ok, no) => { const r = f(d.transaction('kv', mode).objectStore('kv')); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); } finally { d.close(); } };
const get = k => kv('readonly', s => s.get(k)), put = (k, v) => kv('readwrite', s => s.put(v, k));

addEventListener('install', e => { skipWaiting(); e.waitUntil(locked('pack.bin').catch(() => {})); });
addEventListener('activate', e => e.waitUntil((async () => { for (const n of await caches.keys()) if (/^wordground-/.test(n) && n !== NAME) await caches.delete(n); await clients.claim(); })()));

async function locked(name, keep = true) {
  const c = await caches.open(NAME), u = ROOT + name + '?' + V; let r = await c.match(u);
  if (!r) { r = await fetch(u); if (!r.ok) throw Error(name + ' ' + r.status); if (keep) await c.put(u, r.clone()); }
  return r.arrayBuffer();
}
async function unlock(name, keep) {
  const key = await get('key'); if (!key) throw Error('locked');
  const b = await locked(name, keep); return crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12), additionalData: new TextEncoder().encode(name) }, key, b.slice(12));
}
let pack = null, opening = null;
const open = () => opening ??= (async () => { const z = new Response(await unlock('pack.bin')).body.pipeThrough(new DecompressionStream('gzip')); return pack = await new Response(z).json(); })().catch(e => { opening = null; throw e; });

const json = (code, x) => new Response(typeof x === 'string' ? x : JSON.stringify(x), { status: code, headers: { 'Content-Type': TYPES.json, 'Cache-Control': 'no-store' } });
const reply = (body, path, req, dl) => {
  const h = { 'Content-Type': TYPES[path.split('.').pop().toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store', ...(dl ? { 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(path.split('/').pop())}` } : {}) };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
  if (m && typeof body !== 'string') { const n = body.byteLength, a = m[1] ? +m[1] : Math.max(0, n - +m[2]), z = m[1] && m[2] ? Math.min(n - 1, +m[2]) : n - 1; if (a > z) return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + n } }); return new Response(body.slice(a, z + 1), { status: 206, headers: { ...h, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${a}-${z}/${n}`, 'Content-Length': String(z - a + 1) } }); }
  return new Response(body, { headers: h });
};
const raw = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer;

let writing = Promise.resolve();
async function api(req, p, url) {
  if (p === 'api/ping') return json(200, { app: 'wordground', v: V, at: (await get('at')) || 0 });
  if (p === 'api/state' && req.method === 'PUT') {
    const body = await req.text(), v = JSON.parse(body), base = req.headers.get('x-base');
    const turn = writing.catch(() => {}).then(async () => { const at = (await get('at')) || 0; if (base != null && at && +base !== at) return json(409, await get('state')); await put('state', body); await put('at', v.at || 0); return json(200, { ok: true }); });
    writing = turn; return turn; // two open tabs never erase each other
  }
  if (p === 'api/state') return json(200, (await get('state')) || (await open()).seed || '{}');
  if (p === 'api/transcripts') return json(200, Object.keys((await open()).said).map(Number));
  if (p === 'api/search') {
    const ws = (url.searchParams.get('q') || '').toLowerCase().split(/\s+/).filter(w => w.length > 1), out = []; if (!ws.length) return json(200, out);
    for (const [n, segs] of Object.entries((await open()).said)) { let hits = 0; for (const [s, , t] of segs) { const low = t.toLowerCase(); if (ws.every(w => low.includes(w))) { out.push({ n: +n, s, t }); if (++hits >= 3) break; } } if (out.length >= 40) break; }
    return json(200, out);
  }
  return json(503, { error: 'not here' });
}
async function answer(req, url) {
  const p = decodeURIComponent(url.pathname.slice(ROOT.length));
  if (req.mode === 'navigate' && (p === '' || p === 'index.html')) { try { return reply((await open()).text['index.html'], 'index.html', req); } catch { return fetch(req).catch(() => new Response('<!DOCTYPE html><meta charset="utf-8"><p dir="rtl">ما في اتصال بالنت.</p>', { headers: { 'Content-Type': TYPES.html } })); } }
  if (p.startsWith('gate/')) return fetch(req);
  try {
    if (p.startsWith('api/')) return await api(req, p, url);
    const k = await open(), t = /^transcripts\/(\d+)$/.exec(p); if (t) return k.said[t[1]] ? json(200, k.said[t[1]]) : json(404, { error: 'none' });
    if (p in k.text) return reply(k.text[p], p, req); if (p in k.bin) return reply(raw(k.bin[p]), p, req);
    if (p in k.files) return reply(await unlock(k.files[p], false), p, req, url.searchParams.has('dl'));
    return json(404, { error: 'not found' });
  } catch (e) { return json(e.message === 'locked' ? 401 : 503, { error: e.message }); }
}
addEventListener('fetch', e => { const u = new URL(e.request.url); if (u.origin === location.origin && u.pathname.startsWith(ROOT) && !u.pathname.endsWith('.bin')) e.respondWith(answer(e.request, u)); });
