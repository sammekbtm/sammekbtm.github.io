// Güçlü Destek Önerileri v4 — "şu an düşüşte ama 5 işlem günü içinde toparlanabilir" listesi.
// Her Actions çalışmasında yeniden hesaplanır: modeli (günde bir kez, yeni günlük mum gelince) geçmiş veriyle eğitip
// kalibre eder, bugünkü kurulumları puanlar, haber tonuyla süzer ve data/supports.json dosyasına yazar.
const E = require("../engine.js"), R = require("./rebound-model.js"), fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, ".."), HD = path.join(ROOT, "data/h"), ND = path.join(ROOT, "data/n"), LD = path.join(ROOT, "data/lv");
const OUT = path.join(ROOT, "data/supports.json"), MODEL = path.join(LD, "_rebound.json");
const MAX_ROWS = 20, COST = 0.002, FILL_DAYS = 3, HOLD_DAYS = 5, STATE = path.join(LD, "_supports_state.json"), MIN_G = 0.50, NEWS_VETO = -1.0;
const rd = f => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
const tz = {timeZone: "Europe/Istanbul"}, nowS = Date.now() / 1000;
const today = new Date(nowS * 1000).toLocaleDateString("en-CA", tz);
const hmNow = new Date(nowS * 1000).toLocaleTimeString("en-GB", {...tz, hour: "2-digit", minute: "2-digit", hour12: false});
// seans kapandıktan sonra (18:20+) bugünün mumu da tamamlanmış sayılır
const cutoff = hmNow >= "18:20" ? new Date((nowS + 86400) * 1000).toLocaleDateString("en-CA", tz) : today;
const f1 = (x, d = 1) => Number(x).toLocaleString("tr-TR", {minimumFractionDigits: d, maximumFractionDigits: d});

// Alış emrinin dolması (FILL) ve dolduktan sonra hedefe stop'tan önce ulaşma (COND) için iki ayrı model; ikisi de çapraz doğrulamayla kalibre.
const MIN_FILL = 0.50, FILL_EDGES = [0.5, 0.6, 0.7, 0.8, 0.9, 1.01], COND_EDGES = [0.5, 0.52, 0.54, 0.56, 0.58, 1.01], EMB = 10;
const capOf = (arr, edges, key, ykey) => edges.slice(0, -1).map((lo, k) => { const g = arr.filter(o => o[key] >= lo && o[key] < edges[k + 1]); return g.length ? g.reduce((s, o) => s + o[ykey], 0) / g.length : 0; });
const capApply = (v, edges, caps) => { const k = edges.findIndex((lo, j) => v >= lo && v < edges[j + 1]); return k < 0 ? v : Math.min(v, caps[k]); };
function trainEntry(P) {
  const rows = R.buildEntrySamples(P), dates = P.dates, di = {}; dates.forEach((d, k) => di[d] = k); rows.forEach(r => r.di = di[r.date]);
  const sd = [...new Set(rows.map(r => r.di))].sort((a, b) => a - b);
  const trainEnd = sd[Math.floor(sd.length * 0.40)], rest = sd.filter(d => d > trainEnd), nF = 4, per = Math.ceil(rest.length / nF);
  const blocks = []; for (let f = 0; f < nF; f++) blocks.push([rest[f * per], rest[Math.min(rest.length - 1, (f + 1) * per - 1)]]);
  const fit = (sub, yf) => { const sc = R.fitScaler(sub.map(r => r.x)); return {sc, mod: R.fitLogit(sub.map(r => R.zs(r.x, sc)), sub.map(yf), 50, 250)}; };
  const pr = (m, r) => R.predictRaw(m.mod, R.zs(r.x, m.sc));
  const oos = [];
  blocks.forEach(([a, b], bi) => {
    const tr = rows.filter(r => r.di < a - EMB), mf = fit(tr, r => r.fill), mc = fit(tr.filter(r => r.fill), r => r.win);
    for (const r of rows) if (r.di >= a && r.di <= b) oos.push({bi, di: r.di, sk: r.sk, type: r.type, a: r.a, pf: pr(mf, r), pc: pr(mc, r), fill: r.fill, win: r.win, ret: r.ret, sf: r.sf, hd: r.hd, fd: r.fd});
  });
  const mf = fit(rows, r => r.fill), mc = fit(rows.filter(r => r.fill), r => r.win);
  const calF = R.platt(oos.map(o => ({p: o.pf, y: o.fill}))), calC = R.platt(oos.filter(o => o.fill).map(o => ({p: o.pc, y: o.win})));
  // çapraz doğrulama: her blok, diğer blokların dışarıdan tahminleriyle kalibre edilir
  const cf = {}, cc = {}; for (let bi = 0; bi < nF; bi++) { cf[bi] = R.platt(oos.filter(o => o.bi !== bi).map(o => ({p: o.pf, y: o.fill}))); cc[bi] = R.platt(oos.filter(o => o.bi !== bi && o.fill).map(o => ({p: o.pc, y: o.win}))); }
  for (const o of oos) { o.cf = R.applyPlatt(cf[o.bi], o.pf); o.cc = R.applyPlatt(cc[o.bi], o.pc); }
  const capF = capOf(oos, FILL_EDGES, "cf", "fill"), capC = capOf(oos.filter(o => o.fill), COND_EDGES, "cc", "win");
  for (const o of oos) { o.gf = capApply(o.cf, FILL_EDGES, capF); o.gc = capApply(o.cc, COND_EDGES, capC); o.j = o.gf * o.gc; }
  // gerçek seçim kuralı: dolum ≥ %50 ve koşullu Güven ≥ %50 olan adaylardan birleşik olasılığı en yüksek olan
  const by = {}; for (const o of oos) (by[o.sk] ||= []).push(o);
  const selectPicks = () => { const out = []; let n = 0; for (const k in by) { n++; const el = by[k].filter(o => o.gf >= MIN_FILL && o.gc >= 0.5); if (!el.length) continue; el.sort((x, y) => y.j - x.j || y.a - x.a); out.push(el[0]); } return {out, n}; };
  let sel = selectPicks();
  // seçilenlerde (seçim yanlılığı dahil) kova bazında gerçekleşen isabetle ikinci tavan: model seçilenlerde şişiyorsa Güven aşağı çekilir, %50 altına inenler listeden düşer
  const capC2 = capOf(sel.out.filter(o => o.fill), COND_EDGES, "gc", "win");
  for (const o of oos) { o.gc = capApply(o.gc, COND_EDGES, capC2); o.j = o.gf * o.gc; }
  sel = selectPicks(); const picks = sel.out, nSk = sel.n;
  const wil = (k, n) => { const w = R.wilson(k, n); return [+w[0].toFixed(3), +w[1].toFixed(3)]; };
  const fl = picks.filter(o => o.fill), win = fl.filter(o => o.win);
  const hit = (arr, y) => arr.length ? +(arr.reduce((s, o) => s + o[y], 0) / arr.length).toFixed(3) : null;
  const mean = (arr, y) => arr.length ? +(arr.reduce((s, o) => s + o[y], 0) / arr.length).toFixed(3) : null;
  const bt = {
    from: dates[blocks[0][0]], to: dates[blocks[blocks.length - 1][1]], setupDays: sd.length, candidates: oos.length, stockDays: nSk, picks: picks.length, pickDays: new Set(picks.map(o => o.di)).size,
    fill: {rate: hit(picks, "fill"), ci: wil(fl.length, picks.length), meanP: mean(picks, "gf"), n: picks.length},
    cond: {rate: hit(fl, "win"), ci: wil(win.length, fl.length), meanP: mean(fl, "gc"), n: fl.length},
    joint: {rate: +(win.length / picks.length).toFixed(3), ci: wil(win.length, picks.length), meanP: mean(picks, "j"), n: picks.length},
    fillBuckets: FILL_EDGES.slice(0, -1).map((lo, k) => { const g = oos.filter(o => o.gf >= lo && o.gf < FILL_EDGES[k + 1]); return {lo, hi: Math.min(1, FILL_EDGES[k + 1]), n: g.length, rate: hit(g, "fill"), meanP: mean(g, "gf")}; }),
    condBuckets: COND_EDGES.slice(0, -1).map((lo, k) => { const g = oos.filter(o => o.fill && o.gc >= lo && o.gc < COND_EDGES[k + 1]); return {lo, hi: Math.min(1, COND_EDGES[k + 1]), n: g.length, rate: hit(g, "win"), meanP: mean(g, "gc")}; }),
    ret: {mean: mean(fl, "ret"), n: fl.length, stopFirst: mean(fl, "sf")},
    byType: [0, 1, 2].map(t => { const g = picks.filter(o => o.type === t), f = g.filter(o => o.fill); return {type: t, n: g.length, nFill: f.length, fill: hit(g, "fill"), cond: hit(f, "win"), ret: mean(f, "ret"), sf: mean(f, "sf")}; }),
    baseFill: hit(oos, "fill"), baseCond: hit(oos.filter(o => o.fill), "win"), capF, capC, capC2
  };
  // beklenen getiri: seçilen ve alışı gerçekleşen işlemlerin, Güven kovasına göre geçmişte gerçekleşen ortalama getirisi (maliyet ayrıca düşülür)
  bt.erB = COND_EDGES.slice(0, -1).map((lo, k) => { const g = fl.filter(o => o.gc >= lo && o.gc < COND_EDGES[k + 1]); return g.length >= 100 ? +(g.reduce((s, o) => s + o.ret, 0) / g.length).toFixed(4) : null; });
  bt.erAll = fl.length ? +(fl.reduce((s, o) => s + o.ret, 0) / fl.length).toFixed(4) : null;
  const med = (a, q) => a.length ? a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))] : null;
  const eta = {hit: [med(win.map(o => o.hd), 0.5), med(win.map(o => o.hd), 0.75)], fill: [med(fl.map(o => o.fd), 0.5), med(fl.map(o => o.fd), 0.75)]};
  return {models: {fill: {sc: mf.sc, mod: mf.mod, cal: calF}, cond: {sc: mc.sc, mod: mc.mod, cal: calC}}, bt, eta};
}

// 07.12.2026 ızgara çalışması (2 yıllık veri, 36.300 ayar; eğitim 03.2025–02.2026, ileri test 23.03–04.12.2026, %0,2 maliyet):
// eğitimde seçilen ayarların hiçbiri ileri dönemde kârlı çıkmadı. Ayrıntı raporda; sayfadaki not buna dayanır.
const GRID = {configs: 36300, train: "03.2025–02.2026", test: "23.03.2026–04.12.2026", stable: 118, stablePosOOS: 0, bestTrain: {n: 2527, m: -0.0403, lo: -0.1115, hi: 0.0308}, wfBest: {m: 0.0074, lo: -0.0178, hi: 0.0325, n: 1147}};
const TYPE_TXT = {0: "Limit alış", 1: "Destek üstü limit alış", 2: "Kırılım alışı (dünün tepesi aşılırsa)"};

// Yükseliş potansiyeli süzgeci: hisse detayındaki "ÖZET / POTANSİYEL" ile aynı kural.
// toplam = teknik puan (quotes.json sig.sc) + haber puanı (son 7 gün: (olumlu − olumsuz başlık) × 0,5, −2..+2 arası).
// toplam ≥ 0,75 → detay sayfası "YUKARI YÖNLÜ POTANSİYEL" (veya ≥ 2,5 "GÜÇLÜ YUKARI POTANSİYEL SİNYALLERİ") der. Yalnızca bunlar listelenir.
const UP_MIN = 0.75;
function upsideOf(c, SIG) {
  const s = SIG[c]; if (!s || s.sc == null) return null;
  const news = (rd(path.join(ND, c + ".json")) || {}).n || [], recent = news.filter(x => nowS - x.d < 7 * 86400);
  const ns = Math.max(-2, Math.min(2, (recent.filter(x => x.x > 0).length - recent.filter(x => x.x < 0).length) * 0.5));
  return +(s.sc + ns).toFixed(2);
}
function main() {
  fs.mkdirSync(LD, {recursive: true});
  const codes = fs.readdirSync(HD).filter(f => f.endsWith(".json")).map(f => f.slice(0, -5));
  const raw = {}; for (const c of codes) { const H = rd(path.join(HD, c + ".json")); if (H && H.c && H.c.length) raw[c] = E.completed(H, cutoff); }
  const P = R.prep(raw), lastDate = P.dates[P.dates.length - 1];
  const key = "v4|" + lastDate + "|" + Object.keys(P.all).length;
  let M = rd(MODEL);
  if (!M || M.key !== key) { const t0 = Date.now(); M = {key, ...trainEntry(P), at: Math.round(nowS)}; fs.writeFileSync(MODEL, JSON.stringify(M)); console.log(`rebound: model + kalibrasyon yeniden hesaplandı (${((Date.now() - t0) / 1000).toFixed(1)} sn)`); }
  else console.log("rebound: model önbellekten (" + key + ")");
  const bt = M.bt, QD = rd(path.join(ROOT, "data/quotes.json")) || {}, Q = QD.q || {}, SIG = QD.sig || {};
  const upCache = {}, upOf = c => c in upCache ? upCache[c] : (upCache[c] = upsideOf(c, SIG)), hasUp = c => { const u = upOf(c); return u != null && u >= UP_MIN; };
  const gF = r => capApply(R.applyPlatt(M.models.fill.cal, r), FILL_EDGES, bt.capF), gC = r => capApply(capApply(R.applyPlatt(M.models.cond.cal, r), COND_EDGES, bt.capC), COND_EDGES, bt.capC2);
  const cands = []; let nSetup = 0, nEl = 0;
  for (const c in P.all) {
    const S = P.all[c], i = S.n - 1; if (S.d[i] < P.dates[P.dates.length - 3]) continue;
    const f = R.features(S, i); if (!f || !R.isSetup(f)) continue; nSetup++;
    const E0 = R.entries(S, i); let best = null;
    for (const e of E0.list) {
      const x = R.entryX(f.x, e), fr = R.predictRaw(M.models.fill.mod, R.zs(x, M.models.fill.sc)), cr = R.predictRaw(M.models.cond.mod, R.zs(x, M.models.cond.sc));
      const gf = gF(fr), gc = gC(cr); if (!(gf >= MIN_FILL && gc >= MIN_G && Math.round(gc * 100) >= 50 && Math.round(gf * 100) >= 50)) continue;
      const o = {e, gf, gc, j: gf * gc, craw: cr}; if (!best || o.j > best.j || (o.j === best.j && e.a > best.e.a)) best = o;
    }
    if (best) { nEl++; cands.push({c, S, i, f, A: E0.A, ref: E0.ref, ...best}); }
  }
  const L = c => rd(path.join(LD, c + ".json"));
  const items = []; let vetoed = 0, moved = 0, nNoUp = 0;
  for (const x of cands) {
    const {c, S, i, f, e, A, ref} = x, q = Q[c] || {}, p = q.p != null ? q.p : ref;
    // fiyat bu plandan kopmuşsa (hedefe yaklaşmış, stopa inmiş ya da alış seviyesinden 0,5 ATR'den fazla yukarı kaçmış) öneri anlamsız
    if (p >= e.tg || p <= e.stop || p > Math.max(ref, e.buy) + 0.5 * A) { moved++; continue; }
    const news = (rd(path.join(ND, c + ".json")) || {}).n || [], nn = E.newsScore(news, nowS);
    if (nn.s <= NEWS_VETO) { vetoed++; continue; }
    if (!hasUp(c)) { nNoUp++; continue; } // yükseliş potansiyeli yoksa (detay sayfası kuralı) listeye girmez
    const [r1, r3, r5, , rsi, dLow20, , dd20, , gap50, , volR] = f.x;
    const sg = v => (v > 0 ? "%+" : "%").concat(f1(v)).replace("-", "−");
    const w = [(r1 <= -1.5 ? `son gün ${sg(r1)}, ` : "") + (r3 <= -1.5 ? `3 günde ${sg(r3)}, ` : "") + `5 günde ${sg(r5)}`, `RSI ${Math.round(rsi)}${rsi <= 35 ? " (aşırı satım)" : ""}`, `20 günlük dibe %${f1(dLow20)} uzak`];
    if (volR >= 1.3) w.push(`hacim ${f1(volR)}× ortalama`);
    w.push(gap50 < 0 ? `50 günlük ort. altında` : `50 günlük ort. üstünde`);
    const lv = L(c); if (lv && lv.db && Math.abs(e.buy - lv.db.p) / e.buy <= 0.03) w.push(`güçlü destek ${f1(lv.db.p, 2)} yakın`);
    const it = {up: upOf(c), c, p: +p.toFixed(2), ref: +ref.toFixed(2), bt: e.type, bl: TYPE_TXT[e.type], buy: e.buy, fl: Math.round(x.gf * 100), tg: e.tg, st: e.stop, g: Math.round(x.gc * 100), j: Math.round(x.j * 100),
      rr: +((e.tg - e.buy) / (e.buy - e.stop)).toFixed(2), why: w.join(" · "), rsi: Math.round(rsi), raw: +x.craw.toFixed(3)};
    if (nn.n && nn.top.length) { const t = nn.top[0], src = news.find(z => z.t === t[0]); it.nw = {t: t[0], tone: t[1], u: src && src.u || null, s: nn.s}; }
    items.push(it);
  }
  // beklenen kâr (maliyet düşülmüş): alış gerçekleşme × (o Güven kovasında geçmişte gerçekleşen ortalama getiri − maliyet)
  const erOf = g => { const k = COND_EDGES.findIndex((lo, j) => g >= lo && g < COND_EDGES[j + 1]); const v = k >= 0 && bt.erB && bt.erB[k] != null ? bt.erB[k] : bt.erAll; return v == null ? null : v - COST; };
  for (const it of items) { const er = erOf(it.g / 100); it.erf = er == null ? null : +(er * 100).toFixed(2); it.er = er == null ? null : +(it.fl / 100 * er * 100).toFixed(2); }
  items.sort((a, b) => (b.erf ?? -99) - (a.erf ?? -99) || b.g - a.g || b.fl - a.fl); // alış gerçekleşirse beklenen kâr; eşitse Güven, sonra alış ihtimali

  // ---- kalıcı takip: açık planlar kapanış koşulu oluşana kadar sabit kalır ----
  const ST0 = rd(STATE) || {open: [], closed: []};
  const barsAfter = (c, d0) => { const H = rd(path.join(HD, c + ".json")); const out = [];
    if (H && H.t) for (let k = 0; k < H.t.length; k++) { const d = new Date((H.t[k] + 10800) * 1000).toISOString().slice(0, 10); if (d > d0) out.push({d, h: H.h[k] ?? H.c[k], l: H.l[k] ?? H.c[k], c: H.c[k]}); }
    const q = Q[c]; if (q && q.p != null && q.t) { const d = new Date((q.t + 10800) * 1000).toISOString().slice(0, 10); if (d > d0) { const last = out[out.length - 1];
      const qb = {d, h: q.h ?? q.p, l: q.l ?? q.p, c: q.p}; if (last && last.d === d) { last.h = Math.max(last.h, qb.h); last.l = Math.min(last.l, qb.l); last.c = qb.c; } else out.push(qb); } }
    return out; };
  const open = [], closed = ST0.closed || []; let nClosed = 0;
  for (const pl of ST0.open || []) {
    // gün içinde açılan planda o günün mumu (öneriden önceki fiyatları da içerdiği için) sayılmaz
    const oD = new Date((pl.opened + 10800) * 1000).toISOString().slice(0, 10), oHM = new Date((pl.opened + 10800) * 1000).toISOString().slice(11, 16);
    const bars = barsAfter(pl.c, oHM >= "10:00" && oD > pl.asof ? oD : pl.asof); let st = null, ret = null, fillD = pl.fillD || null;
    let k0 = 0;
    if (!fillD) { for (let k = 0; k < Math.min(FILL_DAYS, bars.length); k++) { const b = bars[k]; if (pl.kind === "stop" ? b.h >= pl.buy : b.l <= pl.buy) { fillD = b.d; k0 = k; break; } }
      if (!fillD && bars.length >= FILL_DAYS) st = "alış gerçekleşmedi"; }
    else k0 = bars.findIndex(b => b.d === fillD);
    if (fillD && !st) {
      if (bars[k0] && bars[k0].l <= pl.st) { st = "zarar kes"; ret = pl.st / pl.buy - 1 - COST; }
      for (let k = k0 + 1; !st && k < bars.length && k <= k0 + HOLD_DAYS; k++) { const b = bars[k];
        if (b.l <= pl.st) { st = "zarar kes"; ret = pl.st / pl.buy - 1 - COST; } else if (b.h >= pl.tg) { st = "satış fiyatına ulaştı"; ret = pl.tg / pl.buy - 1 - COST; } }
      if (!st && bars.length > k0 + HOLD_DAYS) { st = "süre doldu"; ret = bars[k0 + HOLD_DAYS].c / pl.buy - 1 - COST; }
    }
    if (st) nClosed++, closed.unshift({c: pl.c, buy: pl.buy, tg: pl.tg, st: pl.st, opened: pl.opened, fillD, res: st, ret: ret == null ? null : +(ret * 100).toFixed(2), at: Math.round(nowS)});
    else { const q = Q[pl.c] || {}; open.push({...pl, fillD, p: q.p != null ? +q.p.toFixed(2) : pl.p}); }
  }
  const have = new Set(open.map(x => x.c)), recent = new Set(closed.filter(x => nowS - x.at < 3 * 86400).map(x => x.c));
  let nShown = open.filter(x => hasUp(x.c)).length;
  for (const it of items) { if (nShown >= MAX_ROWS) break; if (have.has(it.c) || recent.has(it.c)) continue; nShown++;
    open.push({...it, kind: it.bt === 2 ? "stop" : "limit", asof: lastDate, opened: Math.round(nowS)}); have.add(it.c); }
  open.sort((a, b) => (b.erf ?? -99) - (a.erf ?? -99) || b.g - a.g || b.fl - a.fl);
  // açık planlar takipte kalır (satış/zarar kes/süre ile kapanır) ama yükseliş potansiyeli olmayanlar gösterilmez
  const shownOpen = open.filter(x => hasUp(x.c)).map(x => ({...x, up: upOf(x.c)})).slice(0, MAX_ROWS);
  const ST1 = {open, closed: closed.slice(0, 30), u: Math.round(nowS)}; fs.writeFileSync(STATE, JSON.stringify(ST1));
  const done = ST1.closed.filter(x => x.ret != null), doneStat = done.length ? {n: done.length, hit: done.filter(x => x.res === "satış fiyatına ulaştı").length, m: +(done.reduce((s, x) => s + x.ret, 0) / done.length).toFixed(2)} : null;
  fs.writeFileSync(OUT, JSON.stringify({v: 4, date: today, u: Math.round(nowS), asof: lastDate, n: items.length, nSetup, nCand: cands.length, vetoed, moved, shown: shownOpen.length, items: shownOpen, upMin: UP_MIN, nNoUp,
    closed: ST1.closed.slice(0, 8), doneStat, grid: GRID, cost: COST, bt: {...bt, eta: M.eta, trainedAt: M.at}}));
  console.log(`güçlü destek v4: son mum ${lastDate} · ${nSetup} düşüşte kurulum · aday ${items.length} · açık plan ${open.length} (gösterilen ${shownOpen.length}, yükseliş potansiyeli yok diye elenen aday ${nNoUp}) · bu çalışmada kapanan ${nClosed}`);
}
try { main(); } catch (e) { console.error("rebound hata (eski dosya korunur):", e && e.stack || e); }
