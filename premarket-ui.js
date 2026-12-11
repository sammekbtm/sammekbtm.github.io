// Açılış Öncesi Fırsat bölümü (ayrı dosya; diğer bölümlere dokunmaz)
(function () {
  const box = document.getElementById("pmbox"); if (!box) return;
  const $p = id => document.getElementById(id);
  const nf2 = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), nf1 = new Intl.NumberFormat("tr-TR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }), nf0 = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 });
  const e = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const px = v => v == null ? "—" : nf2.format(v), pc = v => (v > 0 ? "+" : v < 0 ? "−" : "") + "%" + nf1.format(Math.abs(v * 100)), pr = v => "%" + nf0.format(v * 100);
  const todayTR = () => new Date(Date.now() + 10800000).toISOString().slice(0, 10);
  const dLong = d => new Date(d + "T12:00:00Z").toLocaleDateString("tr-TR", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
  const dm = s => s.slice(8, 10) + "." + s.slice(5, 7) + "." + s.slice(0, 4) + " " + s.slice(11, 16);
  let D = null, ALL = false;
  const amtEl = $p("pmAmt"); try { const a = +localStorage.getItem("pmAmt5"); if (a >= 100) amtEl.value = a; } catch (x) {}
  amtEl.addEventListener("input", () => { try { localStorage.setItem("pmAmt5", amtEl.value); } catch (x) {} render(); });
  $p("pmMore").addEventListener("click", () => { ALL = !ALL; render(); });
  function calc(it, amt) { const lot = Math.floor(amt / it.L); const inv = lot * it.L;
    return { lot, inv, exp: inv * it.er, tgt: lot * (it.T - it.L) - inv * 0.002 }; }
  function render() {
    const list = $p("pmList"), stamp = $p("pmStamp"), note = $p("pmNote"), more = $p("pmMore");
    if (!D || !D.items) { list.innerHTML = `<p class="loading">Liste yükleniyor…</p>`; return; }
    const t = todayTR(), amt = Math.max(100, +amtEl.value || D.amount || 5000);
    if (D.for < t) { list.innerHTML = `<p class="pmempty">Bugünün listesi henüz hazırlanmadı (seans öncesi 08:30–09:55 arasında hesaplanır). Önceki günün listesi geçersiz olduğu için gösterilmiyor.</p>`; stamp.innerHTML = ""; more.hidden = true; return; }
    const isToday = D.for === t;
    stamp.innerHTML = `<b>${isToday && !D.preview ? "Bugün" : dLong(D.for).replace(/^./, c => c.toUpperCase()) + " için"}</b> ${D.preview ? `<span class="pmtag">önizleme · son kapanışla (${D.lastBar.slice(8, 10)}.${D.lastBar.slice(5, 7)}) hesaplandı, o sabah seans öncesi sıfırdan yeniden hesaplanır</span>` : `<span class="pmtag ok">kesin liste · gün boyu değişmez</span>`} · Hesaplama: <b class="mono">${dm(D.at)}</b>${D.upd && D.upd !== D.at ? ` · durum güncellemesi ${D.upd.slice(11, 16)}` : ""} (TR saati)`;
    const rows = D.items.map(it => ({ it, m: calc(it, amt) })).filter(r => r.m.lot > 0 && r.m.exp >= (D.minTL || 20));
    const shown = ALL ? rows : rows.slice(0, 10);
    list.innerHTML = rows.length ? shown.map(({ it, m }) => {
      const st = it.st, s = !st ? "" : st.k === "hedef" ? `<span class="up">Alış gerçekleşti, hedef fiyat gün içinde görüldü</span>` : st.k === "alindi" ? `<span class="up">Alış gerçekleşti</span> · son ${px(st.p)} (${pc(st.p / it.L - 1)})${st.end ? " · gün sonu kapanışta satış" : ""}` : `Alış bekleniyor · son ${px(st.p)}`;
      return `<div class="pmcard" data-c="${e(it.c)}">
        <div class="pmhd"><b class="code">${e(it.c)}</b><span class="flat">önceki kapanış <b class="mono">${px(it.C)}</b></span>${m.exp >= (D.prefTL || 50) ? `<span class="pmtag ok">≥ 50 TL</span>` : ""}</div>
        <div class="pmrow"><span>Açılış tahmini</span><span><b class="mono">${px(it.O)}</b> <span class="${it.eg < 0 ? "down" : "up"}">${pc(it.eg)}</span><small>düşük açılma ihtimali <b>${pr(it.pg)}</b></small></span></div>
        <div class="pmrow"><span>Önerilen alış (limit)</span><span><b class="mono">${px(it.L)}</b> <span class="down">${pc(it.L / it.C - 1)}</span><small>bugün bu fiyattan alımın gerçekleşme ihtimali <b>${pr(it.pf)}</b></small></span></div>
        <div class="pmrow"><span>Gün içi hedef satış</span><span><b class="mono">${px(it.T)}</b> <span class="up">${pc(it.T / it.L - 1)}</span><small>alındıktan sonra hedefe gelme ihtimali <b>${pr(it.ph)}</b>; gelmezse gün sonunda kapanıştan satılır</small></span></div>
        <div class="pmrow pmer"><span>Beklenen kâr</span><span><b class="mono up">${nf0.format(m.exp)} TL</b><small>alış gerçekleşirse ortalama · ${nf0.format(m.lot)} lot ≈ ${nf0.format(m.inv)} TL · hedefe gelirse ${nf0.format(m.tgt)} TL · %0,2 maliyet dahil</small></span></div>
        <div class="pmft">${s ? s + " · " : ""}<span class="flat">hesaplama ${dm(D.at).slice(11)}</span></div>
      </div>`; }).join("") : `<p class="pmempty">Bu yatırım tutarıyla beklenen kârı 20 TL ve üstü olan hisse yok.</p>`;
    more.hidden = rows.length <= 10; more.textContent = ALL ? "Daha az göster" : `Tümünü göster (${rows.length})`;
    const b = D.bt; if (b && note) { const r = b.ret;
      note.className = "supwarn pmnote" + (r.m > 0 ? " pos" : "");
      note.innerHTML = r.m > 0 ? `<b>Geçmiş test (ileri test, ${b.from.slice(0, 4)}–${b.to.slice(0, 4)}, her gün ilk 10 hisse, ${nf0.format(b.picks)} öneri):</b> alış gerçekleşme ${pr(b.fillRate)}, alındıktan sonra gün içi hedefe gelme ${pr(b.hitRate)}, alınan işlem başına ortalama net sonuç <b>${pc(r.m)}</b> (95% aralık ${pc(r.lo)} … ${pc(r.hi)}, ${nf0.format(r.n)} işlem, %0,2 maliyet dahil). Kârın çoğu hedeften değil gün sonu kapanıştan gelir; önerilerin çoğunda alış hiç gerçekleşmez. Eski günlük verilerle hesaplandı (gerçek gün içi sıralama bilinmez, temkinli varsayıldı); kâr garantisi değildir.`
        : `<b>Dürüst uyarı:</b> İleri testte alınan işlem başına ortalama sonuç <b>${pc(r.m)}</b> (%0,2 maliyet dahil) — yani ortalamada zarar. Bilgi amaçlıdır.`; }
  }
  async function load() { try { const r = await fetch("data/premarket.json?t=" + Date.now(), { cache: "no-store" }); if (r.ok) D = await r.json(); } catch (x) {} render(); setTimeout(load, 60000); }
  load();
})();
