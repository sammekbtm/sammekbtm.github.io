/* sammekBTM varant bölümü. Mevcut hisse akışına karışmaz; yalnızca #/varantlar. */
(function () {
  "use strict";
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
  const nf = d => new Intl.NumberFormat("tr-TR", {minimumFractionDigits: d, maximumFractionDigits: d});
  const F2 = nf(2);
  function fp(x) { if (x == null || x === "") return "—"; const a = Math.abs(x); return (a >= 1000 ? F2 : a < 1 ? nf(4) : F2).format(x); }
  function fpct(x) { return x == null ? "—" : (x > 0 ? "+" : "") + F2.format(x) + "%"; }
  function typ(t) { return t === "C" ? "Alım" : t === "P" ? "Satım" : t || "—"; }
  function issName(c) { return (W && W.iss && W.iss[c]) || c || "—"; }
  function vd(s) { if (!s) return "—"; const [y,m,d] = s.split("-"); return d + "." + m + "." + y; }
  const onPage = () => /^#\/varantlar(\/|$)/.test(location.hash);
  const openCode = () => { const m = location.hash.match(/^#\/varantlar\/([A-Z0-9]{3,8})$/); return m ? m[1] : null; };

  let W = null, LIMIT = 80, sortK = "tv", sortAsc = false;

  async function load() {
    if (W && W.items) return W;
    try {
      const r = await fetch("data/warrants.json?t=" + Date.now(), {cache: "no-store"});
      if (!r.ok) throw new Error(r.status);
      W = await r.json();
    } catch (e) {
      W = {items: [], opp: [], unders: [], iss: {}, err: true};
    }
    return W;
  }

  function showPage() {
    const on = onPage();
    const home = $("#home"), box = $("#varants");
    if (home) home.hidden = on;
    if (box) box.hidden = !on;
    if (on) { render(); const c = openCode(); if (c) openDetail(c); else closeDetail(true); }
    else closeDetail(true);
  }

  function warnTags(w) {
    const map = {vadeye_az: "Vadeye az kaldı", vade_doldu: "Vade doldu", likidite_dusuk: "Likidite düşük", derin_otm: "Derin OTM", genis_makas: "Geniş makas", fiyat_yok: "Fiyat yok", tarihsel_vol: "Tarihsel vol."};
    return (w || []).map(k => `<span class="vr-tag">${esc(map[k] || k)}</span>`).join(" ");
  }

  function recBlock(it, short) {
    if (!it.rec) return short ? "" : `<p class="vr-rec muted">Bu dayanak için teknik seviye veya model üretilemedi (endeks/emtia/yabancı dayanak veya yetersiz veri).</p>`;
    const cls = it.act === "al" ? "go" : it.act === "bekle" ? "wait" : "";
    const news = (it.hn || (W.news && W.news[it.u]) || []).map(h => h.u ? `<a href="${esc(h.u)}" target="_blank" rel="noopener">${esc(h.t)}</a>` : esc(h.t)).join(" · ");
    return `<div class="vr-rec ${cls}"><p>${esc(it.rec)}</p>${news ? `<p class="vr-news">Dayandığı haberler: ${news}</p>` : ""}${short ? "" : etaMini(it)}</div>`;
  }

  function todayISO() {
    return (W && W.levelsDate) || new Date().toLocaleDateString("en-CA", {timeZone: "Europe/Istanbul"});
  }
  function fpctM(p) {
    if (p == null) return "—";
    return "%" + nf(p * 100 >= 10 || p * 100 === 0 ? 0 : 1).format(p * 100);
  }
  function guvenPh(it) {
    if (it && it.ph != null && isFinite(it.ph)) return it.ph;
    const tgt = it && (it.tgt != null ? it.tgt : it.t1);
    const e = etaOf(it, tgt);
    return e && e.ph != null && isFinite(e.ph) ? e.ph : null;
  }
  function dteLeft(it) {
    if (!it || it.dte == null) return "—";
    if (it.dte <= 0) return "Vade doldu";
    return it.dte + " gün kaldı";
  }
  function guvenBadge(it) {
    const ph = guvenPh(it);
    const pct = ph == null ? "—" : fpctM(ph);
    const tip = ph == null
      ? "Bu varant için model hedef olasılığı yok"
      : "Güven: modelin hedefe ulaşma olasılığı (tahmindir, garanti değildir)";
    return `<div class="vr-guven" title="${esc(tip)}"><span class="lab">Güven</span><b>${pct}</b><span class="dte">${esc(dteLeft(it))}</span></div>`;
  }
  function etaOf(it, P) {
    const M = window.VRMODEL, u = W && W.up && W.up[it.u];
    if (!M || !u || !(it.sg > 0) || !(P > 0) || !it.x) return null;
    try {
      return M.etaToPrice({
        P, S: u.S, K: it.k, cr: it.cr, call: it.tp === "C",
        sig: it.sg, mu: u.mu, hv: u.hv,
        today: todayISO(), exp: it.x
      });
    } catch (e) { return null; }
  }
  function etaSentence(e) {
    if (!e) return "";
    if (e.expired) return "Vade dolmuş veya bugün; satış zamanı tahmini yok.";
    if (e.now) return "Seçilen satış fiyatı mevcut model fiyatının eşitinde veya altında; beklemeye gerek yok.";
    const M = window.VRMODEL;
    const when = "~" + e.d + " işlem günü içinde (" + M.formatDate(e.date) + ")";
    const ph = "Bu süre içinde ulaşma ihtimali (model tahmini): " + fpctM(e.ph) + ".";
    if (e.hard) {
      return "Vadeden önce hedefe ulaşması zor. Modele göre en olası pencere " + when +
        (e.hs ? "; dayanak ~" + fp(e.hs) + " TL olursa " : "; ") + fp(e.px) + " TL olabilir. " + ph;
    }
    return "Tahmini: " + when + " " + fp(e.px) + " TL olabilir. " + ph;
  }
  function etaMini(it) {
    const e = etaOf(it, it.t1);
    if (!e || e.expired) return "";
    return `<p class="vr-eta-mini">${esc(etaSentence(e))}</p>`;
  }
  function etaTimeline(e, exp) {
    if (!e || e.expired) return "";
    const M = window.VRMODEL, t0 = todayISO(), tSell = e.now ? t0 : e.date, tExp = exp;
    const span = Math.max(1, M.yearsLeft(t0, tExp) * 365.25);
    const raw = e.now ? 0 : M.yearsLeft(t0, tSell) * 365.25 / span * 100;
    const pos = Math.max(8, Math.min(e.hard ? 78 : 86, raw));
    return `<div class="vr-tl" role="img" aria-label="Bugün, tahmini satış ve vade zaman çizelgesi">
      <div class="vr-tl-bar"></div>
      <span class="vr-tl-pt start"><b>Bugün</b><i>${esc(M.formatDate(t0))}</i></span>
      <span class="vr-tl-pt aim${e.hard ? " hard" : ""}" style="left:${pos}%"><b>Tahmini satış</b><i>${esc(M.formatDate(tSell))}</i></span>
      <span class="vr-tl-pt end"><b>Vade</b><i>${esc(M.formatDate(tExp))}</i></span>
    </div>`;
  }
  function renderEta(it, p1, p2) {
    const box = $("#vrEtaBox");
    if (!box) return;
    const rows = [
      {lab: "Hedef 1", P: p1},
      {lab: "Hedef 2", P: p2}
    ];
    const parts = rows.map(r => {
      if (!(r.P > 0)) return `<div class="vr-eta-item"><b>${esc(r.lab)}</b><p class="flat">Satış fiyatı girilmedi.</p></div>`;
      const e = etaOf(it, r.P);
      if (!e) return `<div class="vr-eta-item"><b>${esc(r.lab)} · ${fp(r.P)} TL</b><p class="flat">Bu varant için tahmin üretilemedi (dayanak verisi veya volatilite yok).</p></div>`;
      return `<div class="vr-eta-item${e.hard ? " hard" : ""}">
        <b>${esc(r.lab)} · ${fp(r.P)} TL</b>
        <p class="vr-eta-s">${esc(etaSentence(e))}</p>
        ${etaTimeline(e, it.x)}
      </div>`;
    }).join("");
    box.innerHTML = parts + `<p class="disc vr-eta-note">Tahmindir, garanti değildir. Model, dayanak için tarihsel volatilite ve getiri eğilimini (GBM ilk geçiş) ve varantın kalan vadesindeki Black-Scholes değerini kullanır; uydurma bir kazanma oranı değildir.</p>`;
  }

  function etaDate(iso) {
    return (window.VRMODEL && iso) ? window.VRMODEL.formatDate(iso) : vd(iso);
  }
  function renderBt() {
    const how = $("#vrHow"), el = $("#vrBt");
    const R = (W && W.rule) || {};
    if (how) {
      const minP = R.minPx != null ? String(R.minPx).replace(".", ",") : "0,03";
      const maxP = R.maxPx != null ? String(R.maxPx).replace(".", ",") : "1,00";
      how.innerHTML = `Zorunlu süzgeç: Güven (hedefe ulaşma olasılığı) %50’nin üstünde; vadeye kalan gün ≥ ${R.minDte || 19}; varant fiyatı ${minP}–${maxP} TL; hacim ≥ ${((R.minTv || 50000) / 1000).toFixed(0)} bin TL ve makas ≤ %${Math.round((R.maxSpread || 0.25) * 100)}. Hedef +%15 ile +%100 arasında gerçek modelle denenir; beklenen değeri pozitif ve ≤ ${R.horizon || 10} işlem günü içinde olan, eşiği geçen plan seçilir. Zaten hedefe ulaşmış durumlar alınmaz. Sıra Güven’e göredir (yüksekten düşüğe); dayanak başına en fazla ${R.maxPerU || 2} varant. Satırdaki olasılık model tahminidir.`;
    }
    if (!el) return;
    const bt = W && W.bt;
    if (bt && bt.ok) {
      const pct = String(bt.pct).replace(".", ",");
      const avg = String(bt.avgDays).replace(".", ",");
      el.innerHTML = `<b>İstatistik:</b> geçmişte bu listede olanların %${esc(pct)}'i ~${esc(avg)} işlem gününde hedefe ulaştı (${bt.nHit}/${bt.nPicks} aday, ${bt.nDays} bülten günü, ${vd(bt.from)}–${vd(bt.to)} Borsa İstanbul bültenleri). <b>Kesin değildir, yatırım tavsiyesi değildir.</b>`;
    } else {
      el.innerHTML = `Bu liste için yeterli bülten ölçümü yok; satırdaki olasılıklar <b>model tahminidir</b>. ${bt && bt.why ? esc(bt.why) : ""} <b>Kesin değildir, yatırım tavsiyesi değildir.</b>`;
    }
  }
  function renderOpp() {
    const tb = $("#vrOpp tbody"), th = $("#vrOpp thead");
    if (!tb) return;
    th.innerHTML = `<tr>
      <th>Kod</th><th>Dayanak</th><th>Tür</th>
      <th class="r">Fiyat</th><th class="r">Kalan gün</th>
      <th class="r">Alış</th><th class="r">Hedef satış</th>
      <th>Tahmini satış</th><th class="r">Olasılık</th>
      <th class="r">Potansiyel</th><th class="r">Stop</th>
      <th>Gerekçe</th></tr>`;
    const opp = (W && W.opp) || [];
    if (!opp.length) { tb.innerHTML = `<tr><td colspan="12" class="flat">Şu an kurala uyan varant yok (vade ≥ 19 gün, fiyat ≤ 1 TL, likidite ve yakın hedef süzgeci).</td></tr>`; return; }
    tb.innerHTML = opp.map(it => {
      const news = (it.hn || (W.news && W.news[it.u]) || []).map(h => h.u ? `<a href="${esc(h.u)}" target="_blank" rel="noopener">${esc(h.t)}</a>` : esc(h.t)).join(" · ");
      const tgt = it.tgt != null ? it.tgt : it.t1;
      return `<tr data-vr="${esc(it.c)}">
      <td class="code">${esc(it.c)}${guvenBadge(it)}</td>
      <td class="code">${esc(it.u)}</td>
      <td>${typ(it.tp)}</td>
      <td class="r">${fp(it.p)}</td>
      <td class="r">${it.dte != null ? it.dte : "—"}</td>
      <td class="r">${fp(it.buy)}</td>
      <td class="r">${fp(tgt)}</td>
      <td>${it.etaDt ? esc(etaDate(it.etaDt)) : "—"}${it.etaD != null ? `<div class="small">~${it.etaD} işlem günü</div>` : ""}</td>
      <td class="r">${it.ph != null ? fpctM(it.ph) : "—"}<div class="small flat">model tahmini</div></td>
      <td class="r">${it.pot != null ? fpct(it.pot) : "—"}</td>
      <td class="r">${fp(it.st)}</td>
      <td class="vr-recell"><div class="vr-rec go"><p>${esc(it.rec || "")}</p>${news ? `<p class="vr-news">${news}</p>` : ""}</div></td>
    </tr>`;
    }).join("");
  }

  function filtered() {
    const q = ($("#vrQ")?.value || "").trim().toLocaleUpperCase("tr-TR");
    const und = $("#vrUnd")?.value || "";
    const tp = $("#vrTp")?.value || "";
    const xd = $("#vrXd")?.value || "";
    let rows = (W.items || []).slice();
    if (q) rows = rows.filter(x => x.c.includes(q) || (x.u && x.u.includes(q)));
    if (und) rows = rows.filter(x => x.u === und);
    if (tp) rows = rows.filter(x => x.tp === tp);
    if (xd) rows = rows.filter(x => x.x === xd);
    const k = sortK, dir = sortAsc ? 1 : -1;
    rows.sort((a, b) => {
      const va = a[k], vb = b[k];
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (typeof va === "string") return va.localeCompare(vb, "tr") * dir;
      return (va - vb) * dir;
    });
    return rows;
  }

  function renderList() {
    const tb = $("#vrList tbody"), th = $("#vrList thead");
    if (!tb) return;
    th.innerHTML = `<tr>
      <th data-k="c">Kod</th><th data-k="u">Dayanak</th><th data-k="tp">Tür</th>
      <th data-k="k" class="r">Kullanım</th><th data-k="x">Vade</th>
      <th data-k="p" class="r">Son</th><th data-k="buy" class="r">Alış önerisi</th>
      <th data-k="t1" class="r">Satış (Hedef 1)</th><th data-k="tv" class="r">Hacim (TL)</th>
      <th>Uyarı</th></tr>`;
    th.querySelectorAll("th[data-k]").forEach(el => el.classList.toggle("sorted", el.dataset.k === sortK));
    const rows = filtered();
    const shown = rows.slice(0, LIMIT);
    $("#vrCnt").textContent = `${shown.length} / ${rows.length} · bültende ${W.n || 0} varant`;
    tb.innerHTML = shown.map(it => `<tr data-vr="${esc(it.c)}">
      <td class="code">${esc(it.c)}${guvenBadge(it)}</td><td class="code">${esc(it.u)}</td><td data-lab="Tür">${typ(it.tp)}</td>
      <td class="r" data-lab="Kullanım">${fp(it.k)}</td><td data-lab="Vade">${vd(it.x)}</td>
      <td class="r" data-lab="Son">${fp(it.p)}</td><td class="r" data-lab="Alış önerisi">${fp(it.buy)}</td><td class="r" data-lab="Satış (Hedef 1)">${fp(it.t1)}</td>
      <td class="r" data-lab="Hacim (TL)">${it.tv != null ? nf(0).format(Math.round(it.tv)) : "—"}</td>
      <td data-lab="Uyarı">${warnTags(it.w)}</td>
    </tr>`).join("") || `<tr><td colspan="10" class="flat">Eşleşen varant yok.</td></tr>`;
    const more = $("#vrMoreBox");
    if (more) more.hidden = rows.length <= LIMIT;
  }

  function fillFilters() {
    const und = $("#vrUnd"), xd = $("#vrXd");
    if (!und || und.dataset.ok) return;
    const us = (W.unders || []).slice().sort((a, b) => a.localeCompare(b, "tr"));
    und.innerHTML = `<option value="">Tüm dayanaklar</option>` + us.map(u => `<option value="${esc(u)}">${esc(u)}</option>`).join("");
    const xs = [...new Set((W.items || []).map(x => x.x).filter(Boolean))].sort();
    xd.innerHTML = `<option value="">Tüm vadeler</option>` + xs.map(x => `<option value="${esc(x)}">${vd(x)}</option>`).join("");
    und.dataset.ok = "1";
  }

  function render() {
    if (!W) return;
    const src = $("#vrSrc");
    if (src) src.innerHTML = W.err
      ? "Varant verisi henüz yok (güncelleme bekleniyor)."
      : `Kaynak: Borsa İstanbul Pay Piyasası günlük bülteni${W.date ? " (" + vd(W.date) + ")" : ""}. ${esc(W.delay || "")}`;
    fillFilters();
    renderBt();
    renderOpp();
    renderList();
  }

  function calc(it, mode, amount, buy, sell1, sell2, stop, comm) {
    const px = buy || 0;
    if (!(px > 0) || !(amount > 0)) return null;
    const n = (mode === "lot" || mode === "adet") ? Math.floor(amount) : Math.floor(amount / px);
    if (!(n > 0)) return null;
    const cost = n * px;
    const fee = (comm || 0) / 100;
    const at = (sell, label) => {
      if (sell == null) return null;
      const proceeds = n * sell;
      const pnl = proceeds - cost - (cost + proceeds) * fee;
      return {label, sell, pnl, pct: cost ? pnl / cost * 100 : 0, proceeds};
    };
    return {n, cost, mode, t1: at(sell1, "Hedef 1"), t2: at(sell2, "Hedef 2"), st: at(stop, "Stop")};
  }

  function renderCalcResult(r) {
    if (!r) return `<p class="flat">Geçerli tutar / lot adedi ve alış fiyatı girin.</p>`;
    const line = (x, bad) => !x ? "" : `<div class="${x.pnl < 0 || bad ? "down" : "up"}"><b>${esc(x.label)}</b> @ ${fp(x.sell)} TL → ${x.pnl >= 0 ? "+" : ""}${fp(x.pnl)} TL (${fpct(x.pct)})</div>`;
    return `<div class="vr-out">
      <div>Lot / adet: <b class="mono">${r.n.toLocaleString("tr-TR")}</b> <span class="flat">(1 lot = 1 adet)</span> · Maliyet: <b class="mono">${fp(r.cost)} TL</b></div>
      ${line(r.t1)}${line(r.t2)}${line(r.st, true)}
    </div>`;
  }

  function openDetail(c) {
    const it = (W.items || []).find(x => x.c === c);
    const box = $("#vrDetail"), body = $("#vrBody");
    if (!box || !body) return;
    box.hidden = false; document.body.style.overflow = "hidden";
    $("#vrDbcode").textContent = c;
    if (!it) { body.innerHTML = `<p>Varant bulunamadı.</p>`; return; }
    const mid = it.p ?? ((it.b && it.a) ? (it.b + it.a) / 2 : it.b || it.a);
    body.innerHTML = `
      <div class="dh vr-dh">
        <div><div class="code">${esc(it.c)}</div><div class="nm">${typ(it.tp)} varantı · dayanak <a href="#/${esc(it.u)}">${esc(it.u)}</a> · ${esc(issName(it.iss))}</div></div>
        <div><div class="px ${it.cp > 0 ? "up" : it.cp < 0 ? "down" : ""}">${fp(it.p)}</div><div class="ch ${it.cp > 0 ? "up" : it.cp < 0 ? "down" : ""}">${fpct(it.cp)}</div></div>
      </div>
      <div class="stats vr-stats">
        <div><span>Kullanım fiyatı</span><b>${fp(it.k)}</b></div>
        <div><span>Vade</span><b>${vd(it.x)}${it.dte != null ? " · " + it.dte + " gün" : ""}</b></div>
        <div><span>Dönüşüm oranı</span><b>${it.cr ?? "—"}</b></div>
        <div><span>Alış / satış kotasyonu</span><b>${fp(it.b)} / ${fp(it.a)}</b></div>
        <div><span>Hacim (TL)</span><b>${it.tv != null ? nf(0).format(Math.round(it.tv)) : "—"}</b></div>
        <div><span>Hacim (adet)</span><b>${it.v != null ? nf(0).format(it.v) : "—"}</b></div>
      </div>
      ${warnTags(it.w) ? `<div class="vr-warns">${warnTags(it.w)}</div>` : ""}
      ${recBlock(it)}
      <div class="orders vr-lv">
        <h3>Önerilen seviyeler <small>dayanak emir seviyelerinin Black-Scholes dönüşümü; gün boyu sabit</small></h3>
        <table class="vr-table"><tbody>
          <tr><td>Alış (önerilen)</td><td class="r mono">${fp(it.buy)}</td><td class="r">${it.bp != null ? fpct(it.bp) + " son fiyata göre" : ""}</td></tr>
          <tr><td>Satış · Hedef 1</td><td class="r mono">${fp(it.t1)}</td><td class="r">${it.t1p != null ? fpct(it.t1p) : ""}</td></tr>
          <tr><td>Satış · Hedef 2</td><td class="r mono">${fp(it.t2)}</td><td class="r"></td></tr>
          <tr><td>Stop</td><td class="r mono">${fp(it.st)}</td><td class="r">${it.stp != null ? fpct(it.stp) : ""}</td></tr>
        </tbody></table>
        <p class="disc">Dayanak ${esc(it.u)} için yakın alış / hedef / stop, varantın kullanım fiyatı, vadesi ve dönüşüm oranıyla fiyatlanır. Volatilite mümkünse piyasa fiyatından (implied), değilse dayanak tarihsel oynaklıktan alınır. Yatırım tavsiyesi değildir.</p>
      </div>
      <form class="vr-calc glass" id="vrCalc">
        <h3>Kâr hesaplayıcı</h3>
        <p class="small">Borsa İstanbul varant-sertifika piyasasında <b>1 lot = 1 adet</b> varanttır. Alış ve satış varsayılanı önerilen seviyelerdir; elle değiştirebilirsin. Komisyon isteğe bağlıdır (yüzde, gidiş-dönüşe bir kez uygulanır).</p>
        <div class="vr-modes" role="tablist" aria-label="Hesap girişi">
          <button type="button" class="vr-mode on" data-mode="tl">Tutar (TL)</button>
          <button type="button" class="vr-mode" data-mode="lot">Lot adedi</button>
        </div>
        <input type="hidden" id="vcMode" value="tl">
        <div class="vr-grid">
          <label id="vcAmtL">Tutar (TL)<input id="vcAmt" inputmode="decimal" value="10000"></label>
          <label>Alış (TL)<input id="vcBuy" inputmode="decimal" value="${it.buy ?? mid ?? ""}"></label>
          <label>Satış Hedef 1 (TL)<input id="vcT1" inputmode="decimal" value="${it.t1 ?? ""}"></label>
          <label>Satış Hedef 2 (TL)<input id="vcT2" inputmode="decimal" value="${it.t2 ?? ""}"></label>
          <label>Stop (TL)<input id="vcSt" inputmode="decimal" value="${it.st ?? ""}"></label>
          <label>Komisyon % (ops.)<input id="vcFee" inputmode="decimal" placeholder="0"></label>
        </div>
        <div id="vcOut" class="vr-out"></div>
      </form>
      <section class="vr-eta glass" id="vrEta">
        <h3>Tahmini satış zamanı</h3>
        <p class="small">Hedef fiyata ne zaman ulaşılabileceği, dayanak hissenin tarihsel volatilitesi ve getiri eğilimiyle kestirilir; o tarihte varantın değeri zaman kaybı dahil yeniden hesaplanır. Satış fiyatını değiştirirsen tahmin de güncellenir. <b>Tahmindir, garanti değildir.</b></p>
        <div id="vrEtaBox"></div>
      </section>
      <p class="disc">Yatırım tavsiyesi değildir; varantlar kaldıraçlı ve risklidir. Anaparanın tamamı kaybedilebilir. Fiyatlar bülten kapanışıdır.</p>`;
    const saved = {tl: "10000", lot: "10000"};
    const run = () => {
      const mode = $("#vcMode").value;
      const num = s => { const v = String(s || "").replace(",", "."); const n = parseFloat(v); return isFinite(n) ? n : null; };
      $("#vcAmtL").firstChild.textContent = mode === "lot" ? "Lot adedi" : "Tutar (TL)";
      const r = calc(it, mode, num($("#vcAmt").value), num($("#vcBuy").value), num($("#vcT1").value), num($("#vcT2").value), num($("#vcSt").value), num($("#vcFee").value) || 0);
      $("#vcOut").innerHTML = renderCalcResult(r);
      renderEta(it, num($("#vcT1").value), num($("#vcT2").value));
    };
    box.querySelectorAll("#vrCalc input").forEach(el => el.addEventListener("input", run));
    box.querySelectorAll(".vr-mode").forEach(btn => btn.addEventListener("click", () => {
      const prev = $("#vcMode").value, next = btn.dataset.mode;
      if (prev === next) return;
      saved[prev] = $("#vcAmt").value;
      $("#vcMode").value = next;
      $("#vcAmt").value = saved[next] || "";
      box.querySelectorAll(".vr-mode").forEach(b => b.classList.toggle("on", b === btn));
      run();
    }));
    run();
  }

  function closeDetail(fromRoute) {
    const box = $("#vrDetail");
    if (box) box.hidden = true;
    if (onPage()) document.body.style.overflow = "";
    if (!fromRoute && openCode()) history.pushState("", "", "#/varantlar");
  }

  function bind() {
    document.addEventListener("click", e => {
      const tr = e.target.closest("[data-vr]");
      if (tr && $("#varants") && !$("#varants").hidden) {
        location.hash = "#/varantlar/" + tr.dataset.vr;
        return;
      }
      if (e.target.id === "vrBack" || e.target.id === "vrClose" || e.target.id === "vrDetail") closeDetail();
    });
    document.addEventListener("keydown", e => { if (e.key === "Escape" && openCode()) closeDetail(); });
    ["#vrQ", "#vrUnd", "#vrTp", "#vrXd"].forEach(s => {
      document.addEventListener("input", ev => { if (ev.target && ev.target.closest && ev.target.closest(s)) { LIMIT = 80; renderList(); } });
      document.addEventListener("change", ev => { if (ev.target && ev.target.closest && ev.target.closest(s)) { LIMIT = 80; renderList(); } });
    });
    document.addEventListener("click", e => {
      const th = e.target.closest("#vrList th[data-k]");
      if (!th) return;
      if (sortK === th.dataset.k) sortAsc = !sortAsc; else { sortK = th.dataset.k; sortAsc = false; }
      renderList();
    });
    document.addEventListener("click", e => { if (e.target.id === "vrMore") { LIMIT += 80; renderList(); } });
    window.addEventListener("hashchange", () => { if (W) showPage(); });
  }

  bind();
  (async () => {
    await load();
    if (onPage()) showPage();
    // if user navigates later, hashchange + ensure data
    const orig = window.addEventListener;
    window.addEventListener("hashchange", async () => {
      if (onPage() && !W.items) { await load(); showPage(); }
      else if (onPage()) showPage();
      else {
        const home = $("#home"), box = $("#varants");
        if (home) home.hidden = false;
        if (box) box.hidden = true;
        closeDetail(true);
      }
    });
  })();
})();
