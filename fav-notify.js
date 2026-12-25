// Favori hisse bildirimleri: yalnızca bu tarayıcıda, site açıkken (veya tarayıcı izin verirse arka planda) kontrol eder. Sunucudan bildirim (push) yoktur.
(function () {
  const KEY = "sbtm_favn", MOVE = 2;
  const ls = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } };
  const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  let S = Object.assign({ on: false, base: {}, sent: {}, news: {}, sup: null, pm: null }, ls(KEY, {}));
  const favs = () => ls("sbtm_fav", []).filter(x => typeof x === "string");
  const supported = "Notification" in window;
  const today = () => new Date(Date.now() + 10800000).toISOString().slice(0, 10);
  const f2 = v => Number(v).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fp = v => (v > 0 ? "+" : v < 0 ? "−" : "") + "%" + Math.abs(v).toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) && !window.navigator.standalone && !matchMedia("(display-mode: standalone)").matches;

  // ---- arayüz: Favorilerim panosu başlığı + "★ Favorilerim" sekmesinin yanı ----
  const bar = document.createElement("div"); bar.className = "favnbar"; bar.id = "favnbar";
  bar.innerHTML = `<button type="button" class="favnbtn" id="favnBtn" aria-pressed="false"></button><span class="favnnote" id="favnNote"></span>`;
  const tabs = document.getElementById("tabs"); if (tabs) tabs.insertAdjacentElement("afterend", bar);
  const btn = bar.querySelector("#favnBtn"), note = bar.querySelector("#favnNote");
  function paint() {
    const on = S.on && supported && Notification.permission === "granted";
    btn.textContent = on ? "🔔 Favori bildirimleri: Açık" : "🔕 Favori bildirimleri: Kapalı";
    btn.setAttribute("aria-pressed", on ? "true" : "false"); btn.classList.toggle("on", on);
    let t = "Favori hisselerin için önemli hareketleri bildirir. Bildirimler tarayıcı üzerinden, site açıkken gelir; site kapalıyken bildirim gönderilmez.";
    if (ios) t += " iPhone/iPad'de bildirim için siteyi önce Ana Ekran'a eklemen gerekir.";
    if (!supported) t = ios ? "Bu tarayıcıda bildirim yok. iPhone/iPad'de siteyi Ana Ekran'a ekleyip oradan açınca bildirim açılabilir." : "Bu tarayıcı bildirimleri desteklemiyor.";
    else if (Notification.permission === "denied") t = "Bildirimler tarayıcı ayarlarından engellenmiş. Açmak için bu sitenin bildirim iznine izin vermen gerekir.";
    else if (!favs().length && on) t = "Henüz favori hissen yok. Bir hissenin yanındaki ☆ yıldıza dokunarak ekleyebilirsin. " + t;
    note.textContent = t;
  }
  btn.addEventListener("click", async () => {
    if (!supported) { paint(); return; }
    if (S.on && Notification.permission === "granted") { S.on = false; save(KEY, S); mirror(); paint(); return; }
    let p = Notification.permission; if (p === "default") { try { p = await Notification.requestPermission(); } catch (e) {} }
    if (p === "granted") { S.on = true; S.base = {}; S.sup = null; S.pm = null; save(KEY, S); mirror(); check(true); try { navigator.serviceWorker && navigator.serviceWorker.ready.then(r => r.periodicSync && r.periodicSync.register("fav-notify", { minInterval: 3600000 }).catch(() => {})); } catch (e) {} }
    paint();
  });
  document.addEventListener("click", e => { if (e.target.closest("[data-fav]")) setTimeout(() => { paint(); check(); }, 50); });

  // ---- arka plan (periodicSync) için ayarları IndexedDB'ye kopyala ----
  function mirror() {
    try { const r = indexedDB.open("sbtm_favn", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv");
      r.onsuccess = () => { try { const tx = r.result.transaction("kv", "readwrite"); tx.objectStore("kv").put({ on: S.on && supported && Notification.permission === "granted", favs: favs(), S }, "cfg"); } catch (e) {} }; } catch (e) {}
  }

  async function show(title, body, code, tag) {
    const opt = { body, tag, icon: "assets/icon-192.png", badge: "assets/favicon.png", data: { url: "./#/" + code } };
    try { const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration(); if (reg && reg.showNotification) { await reg.showNotification(title, opt); return; } } catch (e) {}
    try { const n = new Notification(title, opt); n.onclick = () => { window.focus(); location.hash = "#/" + code; n.close(); }; } catch (e) {}
  }
  const getJ = u => fetch(u + (u.includes("?") ? "&" : "?") + "t=" + Date.now(), { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null);

  let busy = false;
  async function check(first) {
    if (busy || !S.on || !supported || Notification.permission !== "granted") return;
    const F = favs(); if (!F.length) return; busy = true;
    try {
      const d = today(), out = [];
      const once = (k, title, body, c) => { const kk = k + "|" + d; if (S.sent[kk]) return; S.sent[kk] = 1; out.push([title, body, c, kk]); };
      const [Q, SUP, PM] = await Promise.all([getJ("data/quotes.json"), getJ("data/supports.json"), getJ("data/premarket.json")]);
      const q = (Q && Q.q) || {};
      for (const c of F) {
        const x = q[c]; if (!x || x.p == null) continue;
        const b = S.base[c];
        if (b && b.p > 0) { const ch = (x.p / b.p - 1) * 100;
          if (Math.abs(ch) >= MOVE) { once(`${c}|mv|${ch > 0 ? "u" : "d"}`, `${c} ${ch > 0 ? "yükseldi" : "düştü"}: ${fp(ch)}`, `Son gördüğünden beri ${f2(b.p)} → ${f2(x.p)} ₺ (bugün ${fp(x.cp || 0)}).`, c); S.base[c] = { p: x.p }; } }
        else S.base[c] = { p: x.p };
      }
      // Güçlü Destek planları
      if (SUP && SUP.items) {
        const inList = SUP.items.filter(it => F.includes(it.c));
        if (S.sup) for (const it of inList) if (!S.sup.includes(it.c)) once(`${it.c}|sup`, `${it.c} Güçlü Destek Önerileri'ne girdi`, `Alış ${f2(it.buy)} ₺ · satış ${f2(it.tg)} ₺ · zarar kes ${f2(it.st)} ₺.`, it.c);
        S.sup = SUP.items.map(it => it.c);
        for (const it of inList) { const x = q[it.c]; if (!x) continue;
          if (!it.fillD && x.p != null && (it.kind === "stop" ? x.p >= it.buy : x.p <= it.buy)) once(`${it.c}|supbuy|${it.opened}`, `${it.c} alış fiyatında`, `Güçlü Destek alış fiyatı ${f2(it.buy)} ₺, şu an ${f2(x.p)} ₺.`, it.c);
          if (it.fillD && x.h != null && x.h >= it.tg) once(`${it.c}|suptg|${it.opened}`, `${it.c} satış fiyatına geldi`, `Güçlü Destek satış fiyatı ${f2(it.tg)} ₺, günün en yükseği ${f2(x.h)} ₺.`, it.c);
          if (it.fillD && x.l != null && x.l <= it.st) once(`${it.c}|supst|${it.opened}`, `${it.c} zarar kes seviyesinde`, `Güçlü Destek zarar kes ${f2(it.st)} ₺, günün en düşüğü ${f2(x.l)} ₺.`, it.c); }
        for (const cl of SUP.closed || []) if (F.includes(cl.c)) once(`${cl.c}|supcl|${cl.opened}`, `${cl.c} Güçlü Destek planı kapandı`, `Sonuç: ${cl.res}${cl.ret != null ? " (" + fp(cl.ret) + ")" : ""}.`, cl.c);
      }
      // Açılış Öncesi Fırsat
      if (PM && PM.items && PM.for >= d) {
        const inList = PM.items.filter(it => F.includes(it.c)), ids = PM.items.map(it => PM.for + it.c);
        if (S.pm) for (const it of inList) if (!S.pm.includes(PM.for + it.c)) once(`${it.c}|pm|${PM.for}`, `${it.c} Açılış Öncesi Fırsat listesinde`, `Alış ${f2(it.L)} ₺ · gün içi hedef ${f2(it.T)} ₺ (${PM.for.slice(8, 10)}.${PM.for.slice(5, 7)}).`, it.c);
        S.pm = ids;
        for (const it of inList) if (it.st && it.st.k === "hedef") once(`${it.c}|pmtg|${PM.for}`, `${it.c} gün içi hedefi gördü`, `Açılış Öncesi hedef ${f2(it.T)} ₺.`, it.c);
          else if (it.st && it.st.k === "alindi") once(`${it.c}|pmbuy|${PM.for}`, `${it.c} açılış öncesi alış gerçekleşti`, `Alış fiyatı ${f2(it.L)} ₺.`, it.c);
      }
      // yeni haberler
      await Promise.all(F.map(async c => {
        const n = await getJ(`data/n/${c}.json`); if (!n || !n.n || !n.n.length) return;
        const latest = n.n.reduce((a, x) => x.d > a.d ? x : a, n.n[0]), prev = S.news[c];
        if (prev != null && latest.d > prev && Date.now() / 1000 - latest.d < 2 * 86400) once(`${c}|news|${latest.d}`, `${c} için yeni haber`, String(latest.t).slice(0, 140), c);
        S.news[c] = Math.max(prev || 0, latest.d);
      }));
      for (const k of Object.keys(S.sent)) { const dd = k.split("|").pop(); if ((Date.parse(d) - Date.parse(dd)) / 864e5 > 10) delete S.sent[k]; }
      save(KEY, S); mirror();
      for (const [t, b, c, tag] of out.slice(0, 5)) await show(t, b, c, tag);
      if (out.length > 5) await show(`Favorilerinde ${out.length - 5} bildirim daha`, out.slice(5).map(o => o[0]).join(" · ").slice(0, 180), out[5][2], "more|" + Date.now());
    } finally { busy = false; }
  }
    paint();
  try { const r = indexedDB.open("sbtm_favn", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => { try { const g = r.result.transaction("kv").objectStore("kv").get("cfg"); g.onsuccess = () => { const v = g.result; if (v && v.S) { S.sent = Object.assign({}, v.S.sent, S.sent);
      for (const c in v.S.base || {}) if (!S.base[c]) S.base[c] = v.S.base[c]; for (const c in v.S.news || {}) S.news[c] = Math.max(S.news[c] || 0, v.S.news[c]);
      if (v.S.sup && !S.sup) S.sup = v.S.sup; if (v.S.pm && !S.pm) S.pm = v.S.pm; save(KEY, S); } mirror(); setTimeout(check, 3000); }; } catch (e) { mirror(); } }; r.onerror = () => mirror();
  } catch (e) { mirror(); }
  setTimeout(check, 8000); setInterval(check, 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) check(); });
})();
