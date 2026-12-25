/* sammekBTM service worker: kabuk önbelleği + veriler için "önce ağ" (her zaman güncel), çevrimdışıysa son kayıtlı veri. */
const V = "sbtm-v15";
const SHELL = ["./", "index.html", "style.css", "engine.js", "app.js", "premarket-ui.js", "btm.js", "fav-notify.js", "forecast.js", "intro.js", "install.js", "manifest.json",
  "assets/shark.svg", "assets/icon-192.png", "assets/icon-512.png", "assets/favicon.png", "data/tickers.json"];
self.addEventListener("install", e => { e.waitUntil(caches.open(V).then(c => Promise.all(SHELL.map(u => c.add(new Request(u, {cache: "reload"})).catch(() => {})))).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
const keyOf = req => { const u = new URL(req.url); if (req.mode === "navigate") return new URL("index.html", self.registration.scope).href; u.search = ""; return u.href; };
self.addEventListener("fetch", e => {
  const req = e.request; if (req.method !== "GET") return;
  const u = new URL(req.url); if (u.origin !== location.origin) return; // TradingView, haber vb. dış istekler doğrudan ağa
  e.respondWith((async () => {
    const c = await caches.open(V), k = keyOf(req);
    try {
      const r = await fetch(req);
      if (r.ok && r.type === "basic") c.put(k, r.clone()).catch(() => {});
      return r;
    } catch (err) {
      const hit = await c.match(k) || await c.match(req, {ignoreSearch: true});
      if (hit) return hit;
      if (req.mode === "navigate") return new Response(`<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>sammekBTM</title><body style="background:#07090c;color:#d7dee7;font:16px Segoe UI,Arial;display:grid;place-items:center;height:100vh;margin:0;text-align:center"><div><h2>İnternet bağlantısı yok</h2><p>Bağlantı gelince sammekBTM otomatik olarak güncel verilerle açılır.</p><button onclick="location.reload()" style="padding:10px 20px;border-radius:8px;border:0;background:#f5b301;font-weight:700">Tekrar dene</button></div>`, {headers: {"Content-Type": "text/html; charset=utf-8"}});
      return new Response("", {status: 504});
    }
  })());
});

/* ---- Favori bildirimleri ---- */
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "./", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(cs => {
    for (const c of cs) if (c.url.startsWith(self.registration.scope)) { c.navigate && c.navigate(url).catch(() => {}); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
// Arka plan kontrolü (yalnızca tarayıcı periodicSync destekler ve izin verirse; aksi halde sadece site açıkken kontrol edilir)
function favDB() { return new Promise((res, rej) => { const r = indexedDB.open("sbtm_favn", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
async function favGet() { const db = await favDB(); return new Promise(res => { const g = db.transaction("kv").objectStore("kv").get("cfg"); g.onsuccess = () => res(g.result || null); g.onerror = () => res(null); }); }
async function favPut(v) { const db = await favDB(); return new Promise(res => { const tx = db.transaction("kv", "readwrite"); tx.objectStore("kv").put(v, "cfg"); tx.oncomplete = () => res(); tx.onerror = () => res(); }); }
async function favBackgroundCheck() {
  const cfg = await favGet(); if (!cfg || !cfg.on || !cfg.favs || !cfg.favs.length) return;
  if ((await self.clients.matchAll({ type: "window" })).some(c => c.visibilityState === "visible")) return; // site açıksa sayfa kendisi kontrol eder
  const S = Object.assign({ base: {}, sent: {}, news: {}, sup: null, pm: null }, cfg.S || {}), F = cfg.favs;
  const d = new Date(Date.now() + 10800000).toISOString().slice(0, 10), out = [];
  const f2 = v => Number(v).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fp = v => (v > 0 ? "+" : v < 0 ? "−" : "") + "%" + Math.abs(v).toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const once = (k, title, body, c) => { const kk = k + "|" + d; if (S.sent[kk]) return; S.sent[kk] = 1; out.push([title, body, c, kk]); };
  const getJ = u => fetch(u, { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null);
  const [Q, SUP, PM] = await Promise.all([getJ("data/quotes.json"), getJ("data/supports.json"), getJ("data/premarket.json")]);
  const q = (Q && Q.q) || {};
  for (const c of F) { const x = q[c]; if (!x || x.p == null) continue; const b = S.base[c];
    if (b && b.p > 0) { const ch = (x.p / b.p - 1) * 100; if (Math.abs(ch) >= 2) { once(`${c}|mv|${ch > 0 ? "u" : "d"}`, `${c} ${ch > 0 ? "yükseldi" : "düştü"}: ${fp(ch)}`, `Son gördüğünden beri ${f2(b.p)} → ${f2(x.p)} ₺ (bugün ${fp(x.cp || 0)}).`, c); S.base[c] = { p: x.p }; } }
    else S.base[c] = { p: x.p }; }
  if (SUP && SUP.items) { const inList = SUP.items.filter(it => F.includes(it.c));
    if (S.sup) for (const it of inList) if (!S.sup.includes(it.c)) once(`${it.c}|sup`, `${it.c} Güçlü Destek Önerileri'ne girdi`, `Alış ${f2(it.buy)} ₺ · satış ${f2(it.tg)} ₺ · zarar kes ${f2(it.st)} ₺.`, it.c);
    S.sup = SUP.items.map(it => it.c);
    for (const it of inList) { const x = q[it.c]; if (!x) continue;
      if (!it.fillD && x.p != null && (it.kind === "stop" ? x.p >= it.buy : x.p <= it.buy)) once(`${it.c}|supbuy|${it.opened}`, `${it.c} alış fiyatında`, `Güçlü Destek alış fiyatı ${f2(it.buy)} ₺, şu an ${f2(x.p)} ₺.`, it.c);
      if (it.fillD && x.h != null && x.h >= it.tg) once(`${it.c}|suptg|${it.opened}`, `${it.c} satış fiyatına geldi`, `Güçlü Destek satış fiyatı ${f2(it.tg)} ₺, günün en yükseği ${f2(x.h)} ₺.`, it.c);
      if (it.fillD && x.l != null && x.l <= it.st) once(`${it.c}|supst|${it.opened}`, `${it.c} zarar kes seviyesinde`, `Güçlü Destek zarar kes ${f2(it.st)} ₺, günün en düşüğü ${f2(x.l)} ₺.`, it.c); }
    for (const cl of SUP.closed || []) if (F.includes(cl.c)) once(`${cl.c}|supcl|${cl.opened}`, `${cl.c} Güçlü Destek planı kapandı`, `Sonuç: ${cl.res}${cl.ret != null ? " (" + fp(cl.ret) + ")" : ""}.`, cl.c); }
  if (PM && PM.items && PM.for >= d) { const inList = PM.items.filter(it => F.includes(it.c));
    if (S.pm) for (const it of inList) if (!S.pm.includes(PM.for + it.c)) once(`${it.c}|pm|${PM.for}`, `${it.c} Açılış Öncesi Fırsat listesinde`, `Alış ${f2(it.L)} ₺ · gün içi hedef ${f2(it.T)} ₺ (${PM.for.slice(8, 10)}.${PM.for.slice(5, 7)}).`, it.c);
    S.pm = PM.items.map(it => PM.for + it.c);
    for (const it of inList) if (it.st && it.st.k === "hedef") once(`${it.c}|pmtg|${PM.for}`, `${it.c} gün içi hedefi gördü`, `Açılış Öncesi hedef ${f2(it.T)} ₺.`, it.c);
      else if (it.st && it.st.k === "alindi") once(`${it.c}|pmbuy|${PM.for}`, `${it.c} açılış öncesi alış gerçekleşti`, `Alış fiyatı ${f2(it.L)} ₺.`, it.c); }
  await Promise.all(F.map(async c => { const n = await getJ(`data/n/${c}.json`); if (!n || !n.n || !n.n.length) return;
    const latest = n.n.reduce((a, x) => x.d > a.d ? x : a, n.n[0]), prev = S.news[c];
    if (prev != null && latest.d > prev && Date.now() / 1000 - latest.d < 2 * 86400) once(`${c}|news|${latest.d}`, `${c} için yeni haber`, String(latest.t).slice(0, 140), c);
    S.news[c] = Math.max(prev || 0, latest.d); }));
  await favPut({ ...cfg, S });
  for (const [t, b, c, tag] of out.slice(0, 5)) await self.registration.showNotification(t, { body: b, tag, icon: "assets/icon-192.png", badge: "assets/favicon.png", data: { url: "./#/" + c } });
}
self.addEventListener("periodicsync", e => { if (e.tag === "fav-notify") e.waitUntil(favBackgroundCheck().catch(() => {})); });
