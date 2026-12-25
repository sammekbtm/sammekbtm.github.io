// Bugün Tahmini İlerleme: hisse detayında ana grafiğin altında. Tahmindir; geçmiş 5 dk'lık verilerle kalibre edilmiş belirsizlik bandı gösterir.
// Kalibrasyon (60 işlem günü, 5 dk mumlar, ~600 hisse): gün içi (açılış→kapanış) oynaklık ≈ 0,531 × ATR%; gecelik açılış farkı ≈ 0,403 × ATR%;
// 15 dk'lık dilimlerin günlük varyanstaki payı aşağıda (açılış ve kapanış saatleri daha oynak). Test döneminde ±1σ bandı fiyatların ~%76'sını kapsadı.
// Haber tonu ve kısa vadeli momentum ile sonraki 2 saat / kapanış getirisi arasındaki ilişki geçmiş testte ~0 çıktı (korelasyon |r| < 0,03);
// bu yüzden haberler yön tahmini olarak şişirilmez, tahmini çizgi yatay kalır ve haberler bilgi olarak yazılır.
(function () {
  const CUM = [0, 0.069, 0.143, 0.207, 0.256, 0.298, 0.33, 0.361, 0.392, 0.418, 0.444, 0.467, 0.489, 0.512, 0.533, 0.556, 0.577, 0.599, 0.62, 0.642, 0.663, 0.688, 0.711, 0.735, 0.764, 0.792, 0.817, 0.845, 0.872, 0.899, 0.927, 0.958, 1.0];
  const SD_DAY = 0.531, SD_GAP = 0.403, LIM = 0.10;
  const f2 = v => Number(v).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pc = v => (v > 0.0005 ? "+" : v < -0.0005 ? "−" : "") + "%" + Math.abs(v * 100).toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const getJ = u => fetch(u + "?t=" + Math.floor(Date.now() / 60000), { cache: "no-store" }).then(r => r.ok ? r.json() : null).catch(() => null);
  const trParts = t => { const d = new Date((t + 10800) * 1000); return { d: d.toISOString().slice(0, 10), m: d.getUTCHours() * 60 + d.getUTCMinutes(), wd: d.getUTCDay() }; };
  const hm = m => String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
  const dmy = d => d.slice(8, 10) + "." + d.slice(5, 7);
  const DAYS = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];
  const nextWd = d => { let t = new Date(d + "T12:00:00Z"); do t = new Date(+t + 864e5); while ([0, 6].includes(t.getUTCDay())); return t.toISOString().slice(0, 10); };
  const cache = {};
  let cur = null, timer = null;

  function atrPct(H, beforeDate) {
    if (!H || !H.c || H.c.length < 16) return null;
    const idx = []; for (let i = 0; i < H.t.length; i++) { const d = trParts(H.t[i]).d; if (d < beforeDate && H.c[i] != null) idx.push(i); }
    if (idx.length < 15) return null;
    const last = idx.slice(-15); let s = 0;
    for (let j = 1; j < last.length; j++) { const i = last[j], p = H.c[last[j - 1]]; s += Math.max(H.h[i] ?? H.c[i], p) - Math.min(H.l[i] ?? H.c[i], p); }
    return s / (last.length - 1) / H.c[last[last.length - 1]];
  }
  function newsInfo(N, nowS) {
    const r = (N || []).filter(x => nowS - x.d < 7 * 86400 && nowS - x.d > -3600);
    let s = 0; for (const x of r) if (x.x) s += (x.x > 0 ? 1 : -1) * Math.pow(0.5, (nowS - x.d) / 86400 / 2);
    return { n: r.length, pos: r.filter(x => x.x > 0).length, neg: r.filter(x => x.x < 0).length, s };
  }

  async function render(code) {
    const chart = document.getElementById("dchart"); if (!chart || !code) return;
    let box = document.getElementById("dfc");
    if (!box) { box = document.createElement("div"); box.id = "dfc"; box.className = "chartbox fcbox"; chart.insertAdjacentElement("afterend", box); }
    if (box.dataset.c !== code) { box.dataset.c = code; box.innerHTML = `<div class="loading">Tahmini ilerleme hesaplanıyor…</div>`; }
    const [Q, I, N, H] = await Promise.all([getJ("data/quotes.json"), getJ(`data/i/${code}.json`), getJ(`data/n/${code}.json`), cache[code] ? Promise.resolve(cache[code]) : getJ(`data/h/${code}.json`).then(h => (cache[code] = h))]);
    if (box.dataset.c !== code || !document.getElementById("dfc")) return;
    const q = Q && Q.q && Q.q[code]; if (!q || !q.p) { box.innerHTML = `<div class="fchead"><b>BUGÜN TAHMİNİ İLERLEME</b></div><div class="loading">Bu hisse için fiyat verisi yok.</div>`; return; }
    const nowS = Date.now() / 1000, now = trParts(nowS), qt = q.t ? trParts(q.t) : now;
    const isWd = ![0, 6].includes(now.wd);
    // hedef gün ve durum
    let target, mode; // mode: pre (açılış öncesi), live (seans), post (kapanış sonrası / hafta sonu → sonraki iş günü)
    if (isWd && now.m < 600) { target = now.d; mode = "pre"; }
    else if (isWd && now.m < 1080) { target = now.d; mode = "live"; }
    else { target = nextWd(now.d); mode = "post"; }
    const atr = atrPct(H, target);
    if (!atr) { box.innerHTML = `<div class="fchead"><b>BUGÜN TAHMİNİ İLERLEME</b></div><div class="loading">Bu hisse için yeterli geçmiş veri yok; tahmin çizilemedi.</div>`; return; }
    // referans fiyat ve önceki kapanış
    let ref, pc0, kNow = 0; const actual = [];
    if (mode === "live") {
      ref = q.p; pc0 = q.pc || q.p;
      const qtoday = qt.d === target;
      kNow = Math.max(0, Math.min(32, Math.floor((Math.min(now.m, qtoday ? Math.max(qt.m, 600) : now.m) - 600) / 15)));
      if (I && I.b && I.b.length && trParts(I.b[0][0]).d === target) {
        const pts = I.b.filter(b => b[4] != null).map(b => { const m = trParts(b[0]).m; return [Math.max(0, Math.min(32, (m - 600) / 15)), b[4]]; });
        for (const [k, p] of pts) actual.push([k, p]);
        if (actual.length) { kNow = Math.max(kNow, Math.floor(actual[actual.length - 1][0])); }
      }
      if (!actual.length) actual.push([0, q.p]);
      actual.push([Math.max(kNow, actual[actual.length - 1][0]), ref]);
      kNow = Math.max(kNow, Math.floor(actual[actual.length - 1][0]));
    } else if (mode === "pre") { ref = qt.d < target ? q.p : (q.pc || q.p); pc0 = ref; }
    else { ref = q.p; pc0 = ref; }
    const gapVar = mode === "live" ? 0 : SD_GAP * SD_GAP;
    const sig = k => atr * Math.sqrt(gapVar + SD_DAY * SD_DAY * Math.max(0, CUM[k] - (mode === "live" ? CUM[kNow] : 0)));
    const clamp = p => Math.max(pc0 * (1 - LIM), Math.min(pc0 * (1 + LIM), p));
    // 2 saatlik tahmin
    const k2 = Math.min(32, (mode === "live" ? kNow : 0) + 8), s2 = sig(k2);
    const stale = mode === "live" && kNow < Math.min(32, Math.floor((now.m - 600) / 15)) - 1;
    const dir = "Yatay"; // kalibre edilmiş beklenen hareket ~0; yön için yeterli kanıt yok
    const lo2 = clamp(ref * Math.exp(-s2)), hi2 = clamp(ref * Math.exp(s2));
    const nw = newsInfo(N && N.n, nowS);
    const tLab = mode === "live" ? `${stale ? "Son veriden sonraki" : "Önümüzdeki"} 2 saat (${hm(600 + 15 * kNow)} → ${hm(600 + 15 * k2)})` : `${dmy(target)} ${DAYS[new Date(target + "T12:00:00Z").getUTCDay()]} ilk 2 saat (10:00 → 12:00)`;
    const dT = q.t ? trParts(q.t) : now, upd = (dT.d !== now.d ? dmy(dT.d) + " " : "") + hm(dT.m) + (q.t && nowS - q.t > 25 * 60 && mode === "live" ? " (veri gecikmeli)" : "");

    const newsTxt = nw.n ? `Son 7 günde ${nw.n} hisse haberi var (${nw.pos} olumlu, ${nw.neg} olumsuz).` : "Son 7 günde hisseye özel haber yok; tahmin fiyat oynaklığıyla çizildi.";
    // SVG
    const W = 1000, Hh = 300, L = 64, Rr = 16, T = 14, B = 30;
    const ks = []; for (let k = mode === "live" ? kNow : 0; k <= 32; k++) ks.push(k);
    const proj = ks.map(k => ({ k, m: ref, lo: clamp(ref * Math.exp(-sig(k))), hi: clamp(ref * Math.exp(sig(k))) }));
    let ymin = Math.min(...proj.map(p => p.lo), ...actual.map(a => a[1]), pc0), ymax = Math.max(...proj.map(p => p.hi), ...actual.map(a => a[1]), pc0);
    const pad = (ymax - ymin) * 0.08 || ref * 0.01; ymin -= pad; ymax += pad;
    const X = k => L + (W - L - Rr) * k / 32, Y = p => T + (Hh - T - B) * (1 - (p - ymin) / (ymax - ymin));
    const band = proj.map(p => `${X(p.k).toFixed(1)},${Y(p.hi).toFixed(1)}`).join(" ") + " " + proj.slice().reverse().map(p => `${X(p.k).toFixed(1)},${Y(p.lo).toFixed(1)}`).join(" ");
    const line = proj.map(p => `${X(p.k).toFixed(1)},${Y(p.m).toFixed(1)}`).join(" ");
    const act = actual.map(a => `${X(a[0]).toFixed(1)},${Y(a[1]).toFixed(1)}`).join(" ");
    let grid = ""; for (let i = 0; i <= 4; i++) { const p = ymin + (ymax - ymin) * i / 4, y = Y(p); grid += `<line x1="${L}" x2="${W - Rr}" y1="${y}" y2="${y}" stroke="#16202b"/><text x="${L - 6}" y="${y + 4}" text-anchor="end" fill="#7d8b99" font-size="13">${f2(p)}</text>`; }
    for (let k = 0; k <= 32; k += 4) grid += `<text x="${X(k)}" y="${Hh - 8}" text-anchor="middle" fill="#7d8b99" font-size="13">${hm(600 + 15 * k)}</text>`;
    const pcY = Y(pc0);
    const svg = `<svg viewBox="0 0 ${W} ${Hh}" class="fcsvg" role="img" aria-label="${esc(code)} tahmini gün içi ilerleme grafiği">${grid}
      <line x1="${L}" x2="${W - Rr}" y1="${pcY}" y2="${pcY}" stroke="#3a4a5a" stroke-dasharray="3 4"/><text x="${W - Rr}" y="${pcY - 4}" text-anchor="end" fill="#7d8b99" font-size="12">${mode === "live" ? "önceki kapanış" : "son fiyat"} ${f2(pc0)}</text>
      <polygon points="${band}" fill="rgba(240,195,106,.14)" stroke="rgba(240,195,106,.35)"/>
      ${actual.length > 1 ? `<polyline points="${act}" fill="none" stroke="#6fb7ff" stroke-width="2.5"/>` : ""}
      <polyline points="${line}" fill="none" stroke="#f0c36a" stroke-width="2.5" stroke-dasharray="7 5"/>
      ${mode === "live" ? `<line x1="${X(kNow)}" x2="${X(kNow)}" y1="${T}" y2="${Hh - B}" stroke="#7d8b99" stroke-dasharray="2 4"/><circle cx="${X(kNow)}" cy="${Y(ref)}" r="4" fill="#fff"/>` : ""}
    </svg>`;
    const eod = proj[proj.length - 1];
    box.innerHTML = `<div class="fc2h">
        <div class="fc2h-top"><span class="fcdir flat">Yatay</span><span class="fc2h-t">${esc(tLab)} tahmini</span><span class="fcupd">Güncelleme: ${upd} · Her 15 dk yenilenir</span></div>
        <div class="fc2h-r">Beklenen aralık: <b class="mono">${f2(lo2)} – ${f2(hi2)} ₺</b> <span class="flat fcnowrap">(${pc(lo2 / ref - 1)} … ${pc(hi2 / ref - 1)})</span> <span class="flat">· şu an ${f2(ref)} ₺</span></div>
        <div class="fc2h-n">Yön: belirgin bir yukarı/aşağı beklentisi yok. Geçmiş testte haberler ve kısa vadeli hareket, sonraki 2 saatin yönünü güvenilir biçimde göstermedi; bu yüzden "Yatay" yazıyor ve olası aralık veriliyor.${mode !== "live" ? " Piyasa kapalı; tahmin " + (mode === "pre" ? "bugünkü" : "sonraki") + " seansın ilk 2 saati için, gecelik açılış farkı dahil." : ""}</div>
      </div>
      <div class="fchead"><b>${mode === "post" ? "SONRAKİ İŞ GÜNÜ TAHMİNİ İLERLEME" : "BUGÜN TAHMİNİ İLERLEME"}</b> <small>${dmy(target)} · 15 dk adımlarla · tahmindir, kesin değildir</small></div>
      ${svg}
      <div class="fcleg"><span><i class="a"></i>gerçekleşen</span><span><i class="p"></i>tahmini orta çizgi</span><span><i class="b"></i>olası aralık (±1σ)</span></div>
      <div class="fcnote">${esc(newsTxt)} Olası aralık hissenin kendi günlük oynaklığına (ATR %${(atr * 100).toLocaleString("tr-TR", { maximumFractionDigits: 1 })}) ve gün içi saatlerin tipik oynaklığına göre hesaplandı; geçmiş testte fiyatların yaklaşık %76'sı bu aralıkta kaldı. Aralık Borsa İstanbul'un günlük ±%10 sınırını aşmaz. Gün sonunda tahmini aralık: <b class="mono">${f2(eod.lo)} – ${f2(eod.hi)} ₺</b>. Yatırım tavsiyesi değildir.</div>`;
  }

  function code() { const d = document.getElementById("detail"); if (!d || d.hidden) return null; const c = (document.getElementById("dbcode") || {}).textContent; return c && c.trim() || null; }
  function tick(force) { const c = code(); if (!c) { cur = null; return; } if (c !== cur || force) { cur = c; render(c); } else if (!document.getElementById("dfc") && document.getElementById("dchart")) render(c); }
  new MutationObserver(() => tick(false)).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
  window.addEventListener("hashchange", () => setTimeout(() => tick(true), 50));
  // 15 dk sınırlarında yenile
  (function sched() { const ms = 15 * 60000 - (Date.now() % (15 * 60000)) + 20000; timer = setTimeout(() => { tick(true); sched(); }, ms); })();
  tick(true);
})();
