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
    return `<div class="vr-rec ${cls}"><p>${esc(it.rec)}</p>${news ? `<p class="vr-news">Dayandığı haberler: ${news}</p>` : ""}</div>`;
  }

  function renderOpp() {
    const tb = $("#vrOpp tbody"), th = $("#vrOpp thead");
    if (!tb) return;
    th.innerHTML = `<tr><th>Kod</th><th>Dayanak</th><th>Tür</th><th class="r">Son</th><th class="r">Alış önerisi</th><th class="r">Satış (Hedef 1)</th><th class="r">Skor</th><th>Öneri / haber</th></tr>`;
    const opp = (W && W.opp) || [];
    if (!opp.length) { tb.innerHTML = `<tr><td colspan="8" class="flat">Şu an skorlanan fırsat yok (vade, likidite veya seviye süzgecinden geçen varant bulunamadı).</td></tr>`; return; }
    tb.innerHTML = opp.map(it => `<tr data-vr="${esc(it.c)}">
      <td class="code">${esc(it.c)}</td>
      <td class="code">${esc(it.u)}</td>
      <td>${typ(it.tp)}</td>
      <td class="r">${fp(it.p)}${it.bp != null ? `<div class="small">${fpct(it.bp)} alışa</div>` : ""}</td>
      <td class="r">${fp(it.buy)}</td>
      <td class="r">${fp(it.t1)}${it.t1p != null ? `<div class="small">${fpct(it.t1p)}</div>` : ""}</td>
      <td class="r"><b class="vr-score">${F2.format(it.sc)}</b></td>
      <td class="vr-recell">${recBlock(it)}</td>
    </tr>`).join("");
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
      <td class="code">${esc(it.c)}</td><td class="code">${esc(it.u)}</td><td>${typ(it.tp)}</td>
      <td class="r">${fp(it.k)}</td><td>${vd(it.x)}${it.dte != null ? ` <span class="flat">(${it.dte}g)</span>` : ""}</td>
      <td class="r">${fp(it.p)}</td><td class="r">${fp(it.buy)}</td><td class="r">${fp(it.t1)}</td>
      <td class="r">${it.tv != null ? nf(0).format(Math.round(it.tv)) : "—"}</td>
      <td>${warnTags(it.w)}</td>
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
    renderOpp();
    renderList();
  }

  function calc(it, mode, amount, buy, sell1, sell2, stop, comm) {
    const px = buy || 0;
    if (!(px > 0) || !(amount > 0)) return null;
    const n = mode === "adet" ? Math.floor(amount) : Math.floor(amount / px);
    if (!(n > 0)) return null;
    const cost = n * px;
    const fee = (comm || 0) / 100;
    const at = (sell, label) => {
      if (sell == null) return null;
      const proceeds = n * sell;
      const pnl = proceeds - cost - (cost + proceeds) * fee;
      return {label, sell, pnl, pct: cost ? pnl / cost * 100 : 0, proceeds};
    };
    return {n, cost, t1: at(sell1, "Hedef 1"), t2: at(sell2, "Hedef 2"), st: at(stop, "Stop")};
  }

  function renderCalcResult(r) {
    if (!r) return `<p class="flat">Geçerli tutar / adet ve alış fiyatı girin.</p>`;
    const line = (x, bad) => !x ? "" : `<div class="${x.pnl < 0 || bad ? "down" : "up"}"><b>${esc(x.label)}</b> @ ${fp(x.sell)} TL → ${x.pnl >= 0 ? "+" : ""}${fp(x.pnl)} TL (${fpct(x.pct)})</div>`;
    return `<div class="vr-out">
      <div>Adet: <b class="mono">${r.n.toLocaleString("tr-TR")}</b> · Maliyet: <b class="mono">${fp(r.cost)} TL</b></div>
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
        <p class="small">Alış ve satış varsayılanı önerilen seviyelerdir; elle değiştirebilirsin. Komisyon isteğe bağlıdır (yüzde, gidiş-dönüşe bir kez uygulanır).</p>
        <div class="vr-grid">
          <label>Giriş türü
            <select id="vcMode"><option value="tl">Tutar (TL)</option><option value="adet">Adet</option></select>
          </label>
          <label id="vcAmtL">Tutar (TL)<input id="vcAmt" inputmode="decimal" value="10000"></label>
          <label>Alış (TL)<input id="vcBuy" inputmode="decimal" value="${it.buy ?? mid ?? ""}"></label>
          <label>Satış Hedef 1 (TL)<input id="vcT1" inputmode="decimal" value="${it.t1 ?? ""}"></label>
          <label>Satış Hedef 2 (TL)<input id="vcT2" inputmode="decimal" value="${it.t2 ?? ""}"></label>
          <label>Stop (TL)<input id="vcSt" inputmode="decimal" value="${it.st ?? ""}"></label>
          <label>Komisyon % (ops.)<input id="vcFee" inputmode="decimal" placeholder="0"></label>
        </div>
        <div id="vcOut" class="vr-out"></div>
      </form>
      <p class="disc">Yatırım tavsiyesi değildir; varantlar kaldıraçlı ve risklidir. Anaparanın tamamı kaybedilebilir. Fiyatlar bülten kapanışıdır.</p>`;
    const run = () => {
      const mode = $("#vcMode").value;
      const num = s => { const v = String(s || "").replace(",", "."); const n = parseFloat(v); return isFinite(n) ? n : null; };
      $("#vcAmtL").firstChild.textContent = mode === "adet" ? "Adet" : "Tutar (TL)";
      const r = calc(it, mode, num($("#vcAmt").value), num($("#vcBuy").value), num($("#vcT1").value), num($("#vcT2").value), num($("#vcSt").value), num($("#vcFee").value) || 0);
      $("#vcOut").innerHTML = renderCalcResult(r);
    };
    box.querySelectorAll("#vrCalc input, #vrCalc select").forEach(el => el.addEventListener("input", run));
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
