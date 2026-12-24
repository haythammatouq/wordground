// Turns the password into the key, checks it on a small locked file, and lets the worker serve the site.
const f = document.querySelector('form'), no = document.querySelector('.no'), b = document.querySelector('button'), { salt, rounds } = document.body.dataset;
const db = () => new Promise((ok, bad) => { const r = indexedDB.open('wordground', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); });
const kv = async (mode, g) => { const d = await db(); try { return await new Promise((ok, bad) => { const r = g(d.transaction('kv', mode).objectStore('kv')); r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); }); } finally { d.close(); } };
const right = async key => { const x = await (await fetch('check.bin', { cache: 'no-store' })).arrayBuffer(); try { await crypto.subtle.decrypt({ name: 'AES-GCM', iv: x.slice(0, 12), additionalData: new TextEncoder().encode('check.bin') }, key, x.slice(12)); return true; } catch { return false; } };
async function enter() {
  await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }); await navigator.serviceWorker.ready;
  if (!navigator.serviceWorker.controller) await Promise.race([new Promise(r => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true })), new Promise(r => setTimeout(r, 4000))]);
  const n = +(sessionStorage.gate || 0); if (n > 2) { sessionStorage.removeItem('gate'); throw Error('loop'); } sessionStorage.gate = n + 1; location.reload();
}
const busy = on => { b.disabled = on; b.textContent = on ? 'لحظة…' : 'ادخل'; };
f.onsubmit = async e => {
  e.preventDefault(); busy(true); no.textContent = '';
  try {
    const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(f.elements.pass.value.trim()), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: Uint8Array.from(atob(salt), c => c.charCodeAt(0)), iterations: +rounds }, raw, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    if (!await right(key)) { busy(false); no.textContent = 'كلمة السر غلط. جرّب كمان مرة.'; f.elements.pass.select(); return; }
    await kv('readwrite', s => s.put(key, 'key')); sessionStorage.removeItem('gate'); await enter();
  } catch (x) { console.error(x); busy(false); no.textContent = navigator.serviceWorker ? 'ما قدرت أفتح الموقع. تأكد من النت وجرّب كمان مرة.' : 'افتح اللينك من نافذة عادية، مش خاصة.'; }
};
// This device already knows the password.
(async () => { try { const key = await kv('readonly', s => s.get('key')); if (!key) return; busy(true); if (await right(key)) await enter(); else { await kv('readwrite', s => s.delete('key')); busy(false); } } catch (x) { console.error(x); busy(false); } })();
