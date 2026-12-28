// Bugün Tahmini İlerleme: hisse detayında ana grafiğin altında. Tahmindir; geçmiş 5 dk'lık verilerle kalibre edilmiş belirsizlik bandı gösterir.
// Kalibrasyon (60 işlem günü, 5 dk mumlar, ~600 hisse): gün içi (açılış→kapanış) oynaklık ≈ 0,531 × ATR%; gecelik açılış farkı ≈ 0,403 × ATR%;
// 15 dk'lık dilimlerin günlük varyanstaki payı aşağıda (açılış ve kapanış saatleri daha oynak). Test döneminde ±1σ bandı fiyatların ~%76'sını kapsadı.
// Yön: haber (7 gün, yarı ömür 2 gün), teknik puan, 5/20 gün değişim, gün içi hareket, son 1 saat eğimi, gün aralığındaki konum,
// önceki gün getirisi ve piyasa (XU100) yönü ile ridge regresyonu (5 dk mumlar, 26.10–02.12.2026 eğitim; 03.12–28.12.2026 test).
// Test: tahmin ile gerçekleşen korelasyonu açılışta 2 saat için +0,07, seans içinde +0,05 — yön eğilimi zayıf ama sıfır değil; büyüklükler kalibre, şişirilmedi.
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


  // kalibre katsayılar: [sabit, tech, c5, c20, news, day, mom, pos, prev, mkt]; hedef = katsayı · özellik × ATR
  const W = {
    open_f2: [0.01969, -0.00706, 0.03081, -0.02215, 0.03217, 0, 0, 0, 0.12417, 0],
    open_fc: [-0.04524, -0.00421, 0.02954, -0.03562, 0.02145, 0, 0, 0, 0.11054, 0],
    intra_f2: [-0.01346, -0.0022, 0.0011, -0.00424, 0.00022, -0.01645, -0.08575, 0.03263, -0.00522, 0.01724],
    intra_fc: [-0.04656, -0.00273, -0.00225, -0.00805, 0.00096, -0.01158, -0.08623, 0.04768, -0.01042, 0.00796]
  };
  const dot = (w, x) => w.reduce((s, v, i) => s + v * x[i], 0);
  const CAP = 0.8; // tahmini hareket en fazla 0,8 × ATR
  function dailyCtx(H, beforeDate) {
    if (!H || !H.c) return null;
    const idx = []; for (let i = 0; i < H.t.length; i++) if (trParts(H.t[i]).d < beforeDate && H.c[i] != null) idx.push(i);
    if (idx.length < 2) return null;
    const a = idx[idx.length - 1], b = idx[idx.length - 2];
    return { prevRet: H.c[a] / H.c[b] - 1 };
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
    let ref, pc0, kNow = 0, hasToday = false; const actual = [];
    if (mode === "live") {
      ref = q.p; pc0 = q.pc || q.p;
      const qtoday = qt.d === target;
      kNow = Math.max(0, Math.min(32, Math.floor((Math.min(now.m, qtoday ? Math.max(qt.m, 600) : now.m) - 600) / 15)));
      if (I && I.b && I.b.length && trParts(I.b[0][0]).d === target) {
        const pts = I.b.filter(b => b[4] != null).map(b => { const m = trParts(b[0]).m; return [Math.max(0, Math.min(32, (m - 600) / 15)), b[4]]; });
        for (const [k, p] of pts) actual.push([k, p]);
        if (actual.length) { kNow = Math.max(kNow, Math.floor(actual[actual.length - 1][0])); }
      }
      hasToday = actual.length > 0; // bugünün gün içi mumları yoksa gerçekleşen çizgi çizilmez
      if (hasToday) actual.push([Math.max(kNow, actual[actual.length - 1][0]), ref]);
      if (actual.length) kNow = Math.max(kNow, Math.floor(actual[actual.length - 1][0]));
    } else if (mode === "pre") { ref = qt.d < target ? q.p : (q.pc || q.p); pc0 = ref; }
    else { ref = q.p; pc0 = ref; }
    const gapVar = mode === "live" ? 0 : SD_GAP * SD_GAP;
    const sig = k => atr * Math.sqrt(gapVar + SD_DAY * SD_DAY * Math.max(0, CUM[k] - (mode === "live" ? CUM[kNow] : 0)));
    const clamp = p => Math.max(pc0 * (1 - LIM), Math.min(pc0 * (1 + LIM), p));
    const k2 = Math.min(32, (mode === "live" ? kNow : 0) + 8);
    const stale = mode === "live" && kNow < Math.min(32, Math.floor((now.m - 600) / 15)) - 1;
    const nw = newsInfo(N && N.n, nowS);
    // ---- yön modeli girdileri ----
    const sg = (Q && Q.sig && Q.sig[code]) || {};
    const tech = sg.sc != null ? sg.sc : 0, c5 = (sg.c5 || 0) / 100 / atr, c20 = (sg.c20 || 0) / 100 / atr;
    const dc = dailyCtx(H, target) || { prevRet: 0 };
    const xu = Q && Q.idx && Q.idx.XU100; const mktDay = xu && xu.cp != null ? xu.cp / 100 : 0;
    let x = [1, tech, c5, c20, nw.s, 0, 0, 0, dc.prevRet / atr, 0], basis;
    const f1 = v => Number(v).toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    if (mode === "live") {
      const day = (ref / pc0 - 1) / atr;
      let p1h = null; for (let i = actual.length - 1; i >= 0; i--) if (actual[i][0] <= kNow - 4) { p1h = actual[i][1]; break; }
      if (p1h == null && actual.length) p1h = actual[0][1];
      const mom = p1h && hasToday ? (ref / p1h - 1) / atr : 0;
      const ps = actual.map(a => a[1]).concat([q.h ?? ref, q.l ?? ref]); const hh = Math.max(...ps), ll = Math.min(...ps);
      const pos = hh > ll ? (ref - ll) / (hh - ll) - 0.5 : 0;
      x = [1, tech, c5, c20, nw.s, day, mom, pos, dc.prevRet / atr, mktDay / atr];
      basis = `Haber: ${nw.pos} olumlu / ${nw.neg} olumsuz · Teknik: ${tech > 0 ? "+" : tech < 0 ? "−" : ""}${f1(Math.abs(tech))} · Gün içi: ${pc(ref / pc0 - 1)} · Son 1 saat: ${p1h && hasToday ? pc(ref / p1h - 1) : "—"} · BIST 100: ${pc(mktDay)}`;
    } else {
      // sonraki seans: önceki gün getirisi = son işlem gününün getirisi
      x = [1, tech, c5, c20, nw.s, 0, 0, 0, (q.cp != null ? q.cp / 100 : dc.prevRet) / atr, 0];
      basis = `Haber: ${nw.pos} olumlu / ${nw.neg} olumsuz · Teknik: ${tech > 0 ? "+" : tech < 0 ? "−" : ""}${f1(Math.abs(tech))} · Son gün: ${q.cp != null ? pc(q.cp / 100) : "—"} · 5 gün: ${sg.c5 != null ? pc(sg.c5 / 100) : "—"}`;
    }
    const cap = v => Math.max(-CAP * atr, Math.min(CAP * atr, v));
    const ph = mode === "live" ? "intra" : "open";
    const m2 = cap(dot(W[ph + "_f2"], x) * atr), mC = cap(dot(W[ph + "_fc"], x) * atr);
    // ---- yol şekli: ilk 2 saatte 2 saatlik tahmine doğru hızlı, sonra kapanış tahminine; gün içi varyans profiliyle yumuşatılmış ----
    const k0 = mode === "live" ? kNow : 0;
    const frac = (a, b, k) => CUM[b] > CUM[a] ? (CUM[k] - CUM[a]) / (CUM[b] - CUM[a]) : 1;
    const path = k => {
      if (k <= k0) return 0;
      if (k <= k2) return m2 * Math.pow(frac(k0, k2, k), 0.8);
      if (k2 >= 32) return m2;
      const u = frac(k2, 32, k); return m2 + (mC - m2) * Math.pow(u, 0.9);
    };
    const projP = k => clamp(ref * Math.exp(path(k)));
    const p2h = projP(k2), chg2h = (p2h / ref - 1) * 100;
    const dKey = chg2h >= 0.15 ? "up" : chg2h <= -0.15 ? "down" : "flat";
    const dTxt = dKey === "up" ? "▲ Yukarı" : dKey === "down" ? "▼ Aşağı" : "► Yatay";
    const s2 = sig(k2);
    const lo2 = clamp(p2h * Math.exp(-s2)), hi2 = clamp(p2h * Math.exp(s2));
    const tLab = mode === "live" ? `${stale ? "Son veriden sonraki" : "Önümüzdeki"} 2 saat (${hm(600 + 15 * kNow)} → ${hm(600 + 15 * k2)})` : `${dmy(target)} ${DAYS[new Date(target + "T12:00:00Z").getUTCDay()]} ilk 2 saat (10:00 → 12:00)`;
    const dT = q.t ? trParts(q.t) : now, upd = (dT.d !== now.d ? dmy(dT.d) + " " : "") + hm(dT.m) + (q.t && nowS - q.t > 25 * 60 && mode === "live" ? " (veri gecikmeli)" : "");

    const newsTxt = nw.n ? `Son 7 günde ${nw.n} hisse haberi hesaba katıldı (${nw.pos} olumlu, ${nw.neg} olumsuz; yeni haberler daha ağır).` : "Son 7 günde hisseye özel haber yok; tahmin teknik ve gün içi fiyat verisiyle çizildi.";
    // SVG
    const Wd = 1000, Hh = 300, L = 64, Rr = 16, T = 14, B = 30;
    const ks = []; for (let k = mode === "live" ? kNow : 0; k <= 32; k++) ks.push(k);
    const proj = ks.map(k => { const m = projP(k); return { k, m, lo: clamp(m * Math.exp(-sig(k))), hi: clamp(m * Math.exp(sig(k))) }; });
    let ymin = Math.min(...proj.map(p => p.lo), ...actual.map(a => a[1]), pc0), ymax = Math.max(...proj.map(p => p.hi), ...actual.map(a => a[1]), pc0);
    const pad = (ymax - ymin) * 0.08 || ref * 0.01; ymin -= pad; ymax += pad;
    const X = k => L + (Wd - L - Rr) * k / 32, Y = p => T + (Hh - T - B) * (1 - (p - ymin) / (ymax - ymin));
    const band = proj.map(p => `${X(p.k).toFixed(1)},${Y(p.hi).toFixed(1)}`).join(" ") + " " + proj.slice().reverse().map(p => `${X(p.k).toFixed(1)},${Y(p.lo).toFixed(1)}`).join(" ");
    const line = proj.map(p => `${X(p.k).toFixed(1)},${Y(p.m).toFixed(1)}`).join(" ");
    const act = actual.map(a => `${X(a[0]).toFixed(1)},${Y(a[1]).toFixed(1)}`).join(" ");
    let grid = ""; for (let i = 0; i <= 4; i++) { const p = ymin + (ymax - ymin) * i / 4, y = Y(p); grid += `<line x1="${L}" x2="${Wd - Rr}" y1="${y}" y2="${y}" stroke="#16202b"/><text x="${L - 6}" y="${y + 4}" text-anchor="end" fill="#7d8b99" font-size="13">${f2(p)}</text>`; }
    for (let k = 0; k <= 32; k += 4) grid += `<text x="${X(k)}" y="${Hh - 8}" text-anchor="middle" fill="#7d8b99" font-size="13">${hm(600 + 15 * k)}</text>`;
    const pcY = Y(pc0);
    const col = dKey === "up" ? "#7fd6a4" : dKey === "down" ? "#ff8a8a" : "#f0c36a";
    const svg = `<svg viewBox="0 0 ${Wd} ${Hh}" class="fcsvg" role="img" aria-label="${esc(code)} tahmini gün içi ilerleme grafiği">${grid}
      <line x1="${L}" x2="${Wd - Rr}" y1="${pcY}" y2="${pcY}" stroke="#3a4a5a" stroke-dasharray="3 4"/><text x="${Wd - Rr}" y="${pcY - 4}" text-anchor="end" fill="#7d8b99" font-size="12">${mode === "live" ? "önceki kapanış" : "son fiyat"} ${f2(pc0)}</text>
      <polygon points="${band}" fill="rgba(240,195,106,.14)" stroke="rgba(240,195,106,.35)"/>
      ${actual.length > 1 ? `<polyline points="${act}" fill="none" stroke="#6fb7ff" stroke-width="2.5"/>` : ""}
      <polyline points="${line}" fill="none" stroke="${col}" stroke-width="2.8" stroke-dasharray="7 5"/>
      <circle cx="${X(k2)}" cy="${Y(p2h)}" r="4.5" fill="${col}"/><text x="${X(k2) + (k2 > 26 ? -8 : 8)}" y="${Y(p2h) - 9}" text-anchor="${k2 > 26 ? "end" : "start"}" fill="${col}" font-size="13" font-weight="700">2 saat: ${f2(p2h)}</text>
      ${actual.length ? `<line x1="${X(k0)}" x2="${X(k0)}" y1="${T}" y2="${Hh - B}" stroke="#7d8b99" stroke-dasharray="2 4"/><circle cx="${X(k0)}" cy="${Y(ref)}" r="4" fill="#fff"/>` : ""}
    </svg>`;
    const eod = proj[proj.length - 1], pC = eod.m;
    box.innerHTML = `<div class="fc2h ${dKey}">
        <div class="fc2h-top"><span class="fcdir ${dKey}">${dTxt}</span><span class="fc2h-t">${esc(tLab)} tahmini</span><span class="fcupd">Güncelleme: ${upd} · Her 15 dk yenilenir</span></div>
        <div class="fc2h-r fc2h-target">Hedef: <b class="mono ${dKey === "up" ? "up" : dKey === "down" ? "down" : ""}">${f2(p2h)} ₺ (${pc(p2h / ref - 1)})</b> <span class="flat">· şu an ${f2(ref)} ₺</span></div>
        <div class="fc2h-r">Olası aralık: <b class="mono">${f2(lo2)} – ${f2(hi2)} ₺</b> <span class="flat fcnowrap">(${pc(lo2 / ref - 1)} … ${pc(hi2 / ref - 1)})</span></div>
        <div class="fc2h-b">${esc(basis)}</div>
        <div class="fc2h-n">Yön, 2 saatlik tahmini değişime göre: +%0,15 ve üstü Yukarı, −%0,15 ve altı Aşağı, arası Yatay. Tahmin haber, teknik puan, gün içi hareket ve piyasa yönünden geçmiş verilerle kalibre edildi; yön eğilimi zayıftır.${mode !== "live" ? " Piyasa kapalı; tahmin " + (mode === "pre" ? "bugünkü" : "sonraki") + " seansın ilk 2 saati için, gecelik açılış farkı dahil." : ""} Tahmindir, kesin değildir · Yatırım tavsiyesi değildir.</div>
      </div>
      <div class="fchead"><b>${mode === "post" ? "SONRAKİ İŞ GÜNÜ TAHMİNİ İLERLEME" : "BUGÜN TAHMİNİ İLERLEME"}</b> <small>${dmy(target)} · 15 dk adımlarla · tahmindir, kesin değildir</small></div>
      ${svg}
      <div class="fcleg"><span><i class="a"></i>gerçekleşen</span><span><i class="p"></i>tahmini yol</span><span><i class="b"></i>olası aralık (±1σ)</span></div>
      <div class="fcnote">${esc(newsTxt)} Kapanış için tahmini fiyat: <b class="mono">${f2(pC)} ₺ (${pc(pC / ref - 1)})</b>, olası aralık <b class="mono">${f2(eod.lo)} – ${f2(eod.hi)} ₺</b>. Aralık hissenin kendi günlük oynaklığına (ATR %${(atr * 100).toLocaleString("tr-TR", { maximumFractionDigits: 1 })}) ve gün içi saatlerin tipik oynaklığına göre hesaplandı; geçmiş testte fiyatların yaklaşık %76'sı bu aralıkta kaldı. Aralık ve tahmin Borsa İstanbul'un günlük ±%10 sınırını aşmaz. Yatırım tavsiyesi değildir.</div>`;
    try { box.insertAdjacentHTML("beforeend", tomorrow({ code, q, I, N, H, Q, sg, atr, nowS, now, qt, mode })); } catch (e) { /* yarın bloğu çizilemezse bugünkü grafik etkilenmez */ }
  }

  // ---- YARINKİ TAHMİNİ GRAFİK ----
  // Kalibrasyon (günlük OHLC, ~600 hisse, 25.03–25.12.2026, 114.716 hisse-günü; eğitim 03.12 öncesi, test 03.12–25.12, 10.609 gün):
  // ertesi gün açılış farkı ~ bugünkü mum (değişim, gövde, kapanışın gün aralığındaki yeri, fitiller), 5/20 gün, trend, kırılım, haber (7 gün, yarı ömür 2 gün).
  // Test korelasyonu açılış farkı için +0,20 (anlamlı ama orta); açılış→kapanış kısmı için +0,03 (çok zayıf, çoğunlukla piyasa geneli belirler).
  // Haberin ek katkısı testte küçük (+0,02/+0,04); şişirilmedi. Sabit terimler (dönem eğilimi) çıkarıldı.
  const WG = [0.2056, -0.1278, -0.0688, -0.0212, -0.0125, 0.0118, -0.0025, -0.0074, 0.0342, 0.0321];
  const WI = [-0.0522, -0.0012, 0.1183, 0.0125, -0.0544, -0.0001, 0.0009, 0.0231, 0.0028, -0.0469];
  function tomorrow(o) {
    const { code, q, I, N, H, sg, atr, nowS, now, qt } = o;
    const ref = q.p; if (!ref || !atr) return "";
    // bugünkü mum: açılış gün içi verisinden (yoksa önceki kapanış), yüksek/düşük kotasyondan
    const cd = qt.d; let op = null;
    if (I && I.b && I.b.length && trParts(I.b[0][0]).d === cd) { const b = I.b.find(b => b[5] > 0) || I.b[0]; op = b[1]; }
    const prev = q.pc || ref; if (op == null) op = prev;
    const hi = Math.max(q.h ?? ref, ref, op), lo = Math.min(q.l ?? ref, ref, op), rng = hi - lo;
    const cp = (ref / prev - 1) / atr, body = (ref - op) / ref / atr, loc = rng > 0 ? (ref - lo) / rng - 0.5 : 0;
    const uw = (hi - Math.max(op, ref)) / ref / atr, lw = (Math.min(op, ref) - lo) / ref / atr;
    const c5 = (sg.c5 || 0) / 100 / atr, c20 = (sg.c20 || 0) / 100 / atr;
    const trend = sg.ma20 && sg.ma50 ? ((ref > sg.ma50 ? 0.5 : -0.5) + (sg.ma20 > sg.ma50 ? 0.5 : -0.5)) : 0;
    const brk = (sg.h20 && ref > sg.h20 ? 1 : 0) - (sg.l20 && ref < sg.l20 ? 1 : 0);
    const nw = newsInfo(N && N.n, nowS);
    const x = [cp, body, loc, uw, lw, c5, c20, trend, brk, nw.s];
    const capG = v => Math.max(-1.2 * SD_GAP, Math.min(1.2 * SD_GAP, v));
    const g = capG(dot(WG, x)) * atr, ia = Math.max(-0.5 * SD_DAY, Math.min(0.5 * SD_DAY, dot(WI, x))) * atr;
    const target = nextWd(now.d);
    const lim = p => Math.max(ref * (1 - LIM), Math.min(ref * (1 + LIM), p));
    // yol: açılış farkı → açılış tepkisi (ilk 30 dk aynı yönde hafif uzama) → öğlen gevşeme → öğleden sonra devam / hafif geri çekilme
    const path = k => {
      if (k <= 2) return g * (1 + 0.25 * k / 2);
      if (k <= 16) { const u = (k - 2) / 14; return g * (1.25 - 0.35 * u) + ia * 0.3 * u; }
      const u = (k - 16) / 16; return g * (0.9 + 0.1 * u) + ia * (0.3 + 0.7 * Math.pow(u, 0.9));
    };
    const sig = k => atr * Math.sqrt(SD_GAP * SD_GAP + SD_DAY * SD_DAY * CUM[k]);
    const pts = []; for (let k = 0; k <= 32; k++) { const m = lim(ref * Math.exp(path(k))); pts.push({ k, m, lo: lim(m * Math.exp(-sig(k))), hi: lim(m * Math.exp(sig(k))) }); }
    const pOpen = pts[0].m, pClose = pts[32].m, ch = pClose / ref - 1;
    const dKey = ch >= 0.002 ? "up" : ch <= -0.002 ? "down" : "flat";
    const dTxt = dKey === "up" ? "▲ Yükseliş" : dKey === "down" ? "▼ Düşüş" : "► Yatay";
    const col = dKey === "up" ? "#7fd6a4" : dKey === "down" ? "#ff8a8a" : "#f0c36a";
    const f1 = v => Number(v).toLocaleString("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const tech = sg.sc != null ? sg.sc : 0;
    const candle = ref > prev * 1.0005 ? "Yeşil" : ref < prev * 0.9995 ? "Kırmızı" : "Nötr"; // önceki kapanışa göre gün yönü
    const tips = [];
    if (rng > 0 && loc >= 0.3) tips.push("gün zirvesine yakın kapanış"); else if (rng > 0 && loc <= -0.3) tips.push("gün dibine yakın kapanış");
    if (lw > 0.35 && lw > 2 * Math.abs(body) && uw < lw / 2) tips.push("çekiç (alt fitil uzun)");
    if (uw > 0.35 && uw > 2 * Math.abs(body) && lw < uw / 2) tips.push("kayan yıldız (üst fitil uzun)");
    if (brk > 0) tips.push("20 gün zirvesini kırdı"); else if (brk < 0) tips.push("20 gün dibini kırdı");
    else if (sg.h20 && ref >= sg.h20 * 0.98) tips.push("dirence yakın"); else if (sg.l20 && ref <= sg.l20 * 1.02) tips.push("desteğe yakın");
    const basis = `Bugünkü kapanış: ${candle} (${pc(ref / prev - 1)}) · Haber: ${nw.pos} olumlu / ${nw.neg} olumsuz · Teknik: ${tech > 0 ? "+" : tech < 0 ? "−" : ""}${f1(Math.abs(tech))} · Grafik: ${tips.length ? tips.join(", ") : "belirgin formasyon yok"}`;
    const title = o.mode === "post" ? "SONRAKİ İŞ GÜNÜ AÇILIŞ & GÜN TAHMİNİ" : "YARINKİ TAHMİNİ GRAFİK";
    const tDate = target.slice(8, 10) + "." + target.slice(5, 7) + "." + target.slice(0, 4);
    const Wd = 1000, Hh = 300, L = 64, Rr = 16, T = 14, B = 30;
    let ymin = Math.min(...pts.map(p => p.lo), ref), ymax = Math.max(...pts.map(p => p.hi), ref);
    const pad = (ymax - ymin) * 0.08 || ref * 0.01; ymin -= pad; ymax += pad;
    const X = k => L + (Wd - L - Rr) * k / 32, Y = p => T + (Hh - T - B) * (1 - (p - ymin) / (ymax - ymin));
    const band = pts.map(p => `${X(p.k).toFixed(1)},${Y(p.hi).toFixed(1)}`).join(" ") + " " + pts.slice().reverse().map(p => `${X(p.k).toFixed(1)},${Y(p.lo).toFixed(1)}`).join(" ");
    const line = pts.map(p => `${X(p.k).toFixed(1)},${Y(p.m).toFixed(1)}`).join(" ");
    let grid = ""; for (let i = 0; i <= 4; i++) { const p = ymin + (ymax - ymin) * i / 4, y = Y(p); grid += `<line x1="${L}" x2="${Wd - Rr}" y1="${y}" y2="${y}" stroke="#16202b"/><text x="${L - 6}" y="${y + 4}" text-anchor="end" fill="#7d8b99" font-size="13">${f2(p)}</text>`; }
    for (let k = 0; k <= 32; k += 4) grid += `<text x="${X(k)}" y="${Hh - 8}" text-anchor="middle" fill="#7d8b99" font-size="13">${hm(600 + 15 * k)}</text>`;
    const rY = Y(ref);
    // etiket, bugünkü kapanış çizgisiyle çakışmasın: çizgiye yakınsa çizginin öbür yanına
    const labY = p => { let y = Y(p) - 10; if (Math.abs(Y(p) - rY) < 26) y = Y(p) >= rY ? Y(p) + 22 : Y(p) - 12; if (Math.abs(y - 4 - rY) < 12 && y < Y(p)) y = Y(p) + 22; return Math.max(T + 12, Math.min(Hh - B - 4, y)).toFixed(1); };
    const svg = `<svg viewBox="0 0 ${Wd} ${Hh}" class="fcsvg" role="img" aria-label="${esc(code)} yarınki tahmini grafik">${grid}
      <line x1="${L}" x2="${Wd - Rr}" y1="${rY}" y2="${rY}" stroke="#3a4a5a" stroke-dasharray="3 4"/><text x="${Wd - Rr}" y="${rY - 4}" text-anchor="end" fill="#7d8b99" font-size="12">bugünkü kapanış ${f2(ref)}</text>
      <polygon points="${band}" fill="rgba(240,195,106,.14)" stroke="rgba(240,195,106,.35)"/>
      <polyline points="${line}" fill="none" stroke="${col}" stroke-width="2.8" stroke-dasharray="7 5"/>
      <circle cx="${X(0)}" cy="${Y(pOpen)}" r="4.5" fill="${col}"/><text x="${X(0) + 8}" y="${labY(pOpen)}" fill="${col}" font-size="13" font-weight="700" paint-order="stroke" stroke="#0b1117" stroke-width="4">Açılış: ${f2(pOpen)}</text>
      <circle cx="${X(32)}" cy="${Y(pClose)}" r="4.5" fill="${col}"/><text x="${X(32) - 8}" y="${labY(pClose)}" text-anchor="end" fill="${col}" font-size="13" font-weight="700" paint-order="stroke" stroke="#0b1117" stroke-width="4">Kapanış: ${f2(pClose)}</text>
    </svg>`;
    return `<div class="fctom">
      <div class="fchead"><b>${title} · ${tDate}</b> <small>${DAYS[new Date(target + "T12:00:00Z").getUTCDay()]} · 10:00–18:00 · 15 dk adımlarla</small></div>
      <div class="fc2h ${dKey}">
        <div class="fc2h-top"><span class="fcdir ${dKey}">${dTxt}</span><span class="fc2h-t">Gün sonu beklentisi</span></div>
        <div class="fc2h-r fc2h-target">Açılış: <b class="mono">${f2(pOpen)} ₺ (${pc(pOpen / ref - 1)})</b> · Kapanış hedefi: <b class="mono ${dKey === "up" ? "up" : dKey === "down" ? "down" : ""}">${f2(pClose)} ₺ (${pc(ch)})</b></div>
        <div class="fc2h-b">${esc(basis)}</div>
      </div>
      ${svg}
      <div class="fcleg"><span><i class="p"></i>tahmini yol</span><span><i class="b"></i>olası aralık (±1σ, gecelik fark dahil)</span></div>
      <div class="fcnote">Haberler, bugünkü kapanış mumu ve teknik/grafik tüyolarına göre çizilen tahmindir, kesin değildir · Yatırım tavsiyesi değildir. Geçmiş testte açılış yönü tahmini orta düzeyde tuttu; gün içi seyri ise çoğunlukla piyasanın geneli belirler, bu kısım zayıftır.${cd !== now.d ? " Veri " + dmy(cd) + " tarihli son fiyata göre." : ""}</div>
    </div>`;
  }

  function code() { const d = document.getElementById("detail"); if (!d || d.hidden) return null; const c = (document.getElementById("dbcode") || {}).textContent; return c && c.trim() || null; }
  function tick(force) { const c = code(); if (!c) { cur = null; return; } if (c !== cur || force) { cur = c; render(c); } else if (!document.getElementById("dfc") && document.getElementById("dchart")) render(c); }
  new MutationObserver(() => tick(false)).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
  window.addEventListener("hashchange", () => setTimeout(() => tick(true), 50));
  // 15 dk sınırlarında yenile
  (function sched() { const ms = 15 * 60000 - (Date.now() % (15 * 60000)) + 20000; timer = setTimeout(() => { tick(true); sched(); }, ms); })();
  tick(true);
})();
