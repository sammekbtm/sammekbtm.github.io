// Güçlü Destek Önerileri v2 — "şu an düşüşte ama 5 işlem günü içinde toparlanabilir" listesi.
// Her Actions çalışmasında yeniden hesaplanır: modeli (günde bir kez, yeni günlük mum gelince) geçmiş veriyle eğitip
// kalibre eder, bugünkü kurulumları puanlar, haber tonuyla süzer ve data/supports.json dosyasına yazar.
const E = require("../engine.js"), R = require("./rebound-model.js"), fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, ".."), HD = path.join(ROOT, "data/h"), ND = path.join(ROOT, "data/n"), LD = path.join(ROOT, "data/lv");
const OUT = path.join(ROOT, "data/supports.json"), MODEL = path.join(LD, "_rebound.json");
const MAX_ROWS = 40, MIN_G = 0.50, NEWS_VETO = -1.0;
const rd = f => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
const tz = {timeZone: "Europe/Istanbul"}, nowS = Date.now() / 1000;
const today = new Date(nowS * 1000).toLocaleDateString("en-CA", tz);
const hmNow = new Date(nowS * 1000).toLocaleTimeString("en-GB", {...tz, hour: "2-digit", minute: "2-digit", hour12: false});
// seans kapandıktan sonra (18:20+) bugünün mumu da tamamlanmış sayılır
const cutoff = hmNow >= "18:20" ? new Date((nowS + 86400) * 1000).toLocaleDateString("en-CA", tz) : today;
const f1 = (x, d = 1) => Number(x).toLocaleString("tr-TR", {minimumFractionDigits: d, maximumFractionDigits: d});

function trainAll(P) {
  const rows = R.buildSamples(P), dates = P.dates, di = {}; dates.forEach((d, k) => di[d] = k); rows.forEach(r => r.di = di[r.date]);
  const sd = [...new Set(rows.map(r => r.di))].sort((a, b) => a - b);
  const trainEnd = sd[Math.floor(sd.length * 0.40)], rest = sd.filter(d => d > trainEnd), nF = 4, per = Math.ceil(rest.length / nF);
  const blocks = []; for (let f = 0; f < nF; f++) blocks.push([rest[f * per], rest[Math.min(rest.length - 1, (f + 1) * per - 1)]]);
  const fit = (sub, T) => { const sc = R.fitScaler(sub.map(r => r.x)); return {sc, mod: R.fitLogit(sub.map(r => R.zs(r.x, sc)), sub.map(r => r.up >= T ? 1 : 0), 50)}; };
  const hitDay = (r, T) => { for (let k = 0; k < R.HORIZON; k++) if (r.cm[k] >= T) return k + 1; return 0; };
  const oos = {}, models = {};
  for (const T of R.TARGETS) {
    oos[T] = [];
    blocks.forEach(([a, b], bi) => {
      const m = fit(rows.filter(r => r.di < a - R.EMBARGO), T);
      for (const r of rows) if (r.di >= a && r.di <= b) oos[T].push({bi, di: r.di, code: r.code, p: R.predictRaw(m.mod, R.zs(r.x, m.sc)), y: r.up >= T ? 1 : 0, hd: hitDay(r, T)});
    });
    const m = fit(rows, T); // üretim modeli: tüm veriyle
    models[T] = {sc: m.sc, mod: m.mod, cal: R.platt(oos[T].map(o => ({p: o.p, y: o.y})))};
  }
  // çapraz doğrulama: her blok için kalibrasyon başka blokların dışarıdan tahminleriyle kurulur (blok kendi kalibrasyonuna girmez)
  const cal = {};
  for (const T of R.TARGETS) { cal[T] = {};
    for (let bi = 0; bi < blocks.length; bi++) { cal[T][bi] = R.platt(oos[T].filter(o => o.bi !== bi).map(o => ({p: o.p, y: o.y}))); }
    for (const o of oos[T]) o.cp = R.applyPlatt(cal[T][o.bi], o.p); }
  // gerçek kural simülasyonu: (hisse, gün) için en büyük hedef T, kalibre p ≥ %50
  const byKey = {}; for (const T of R.TARGETS) for (const o of oos[T]) (byKey[o.code + "|" + o.di] ||= {})[T] = o;
  const picks = [];
  for (const k in byKey) { const g = byKey[k]; for (const T of R.TARGETS.slice().reverse()) if (g[T] && g[T].cp >= MIN_G) { picks.push({T, ...g[T]}); break; } }
  const nAll = Object.keys(byKey).length;
  const base = {}; for (const T of R.TARGETS) base[T] = +(oos[T].reduce((s, o) => s + o.y, 0) / oos[T].length).toFixed(3);
  const sum = (arr) => { const n = arr.length, k = arr.reduce((s, o) => s + o.y, 0), w = R.wilson(k, n); return {n, hit: n ? +(k / n).toFixed(3) : null, ci: [+w[0].toFixed(3), +w[1].toFixed(3)], meanG: n ? +(arr.reduce((s, o) => s + o.cp, 0) / n).toFixed(3) : null, days: new Set(arr.map(o => o.di)).size}; };
  const bt = {
    from: dates[blocks[0][0]], to: dates[blocks[blocks.length - 1][1]], setups: nAll, trainRows: rows.length, base,
    picks: sum(picks), byT: {}, buckets: []
  };
  for (const T of R.TARGETS) bt.byT[T] = sum(picks.filter(o => o.T === T));
  for (const [lo, hi] of [[0.5, 0.55], [0.55, 0.6], [0.6, 1.01]]) bt.buckets.push({lo, hi: Math.min(hi, 1), ...sum(picks.filter(o => o.cp >= lo && o.cp < hi))});
  // Gösterilen Güven = min(kalibre olasılık, kendi kovasında gerçekleşen çapraz doğrulama isabet oranı): geçmişte tutmayan bir oran asla gösterilmez
  const edges = [0.5, 0.55, 0.6, 1.01]; bt.edges = edges; bt.cap = edges.slice(0, -1).map((lo, k) => { const g = picks.filter(o => o.cp >= lo && o.cp < edges[k + 1]); return g.length ? g.reduce((s, o) => s + o.y, 0) / g.length : 0; });
  for (const o of picks) { const k = edges.findIndex((lo, j) => o.cp >= lo && o.cp < edges[j + 1]); o.g = Math.min(o.cp, bt.cap[k]); }
  bt.shown = sum(picks.map(o => ({...o, cp: o.g})).filter(o => o.cp >= MIN_G));
  // tahmini süre: isabet eden seçimlerde hedefe ilk değme gününün medyanı
  const eta = {}; for (const T of R.TARGETS) { const d = picks.filter(o => o.T === T && o.y && o.hd).map(o => o.hd).sort((a, b) => a - b); eta[T] = d.length ? [d[d.length >> 1], d[Math.min(d.length - 1, Math.floor(d.length * 0.75))]] : null; }
  return {models, bt, eta};
}

function main() {
  fs.mkdirSync(LD, {recursive: true});
  const codes = fs.readdirSync(HD).filter(f => f.endsWith(".json")).map(f => f.slice(0, -5));
  const raw = {}; for (const c of codes) { const H = rd(path.join(HD, c + ".json")); if (H && H.c && H.c.length) raw[c] = E.completed(H, cutoff); }
  const P = R.prep(raw), lastDate = P.dates[P.dates.length - 1];
  const key = lastDate + "|" + Object.keys(P.all).length;
  let M = rd(MODEL);
  if (!M || M.key !== key) { const t0 = Date.now(); M = {key, ...trainAll(P), at: Math.round(nowS)}; fs.writeFileSync(MODEL, JSON.stringify(M)); console.log(`rebound: model yeniden eğitildi (${((Date.now() - t0) / 1000).toFixed(1)} sn)`); }
  else console.log("rebound: model önbellekten (" + key + ")");

  const Q = (rd(path.join(ROOT, "data/quotes.json")) || {}).q || {};
  const cands = []; let nSetup = 0;
  for (const c in P.all) {
    const S = P.all[c], i = S.n - 1; if (S.d[i] < P.dates[P.dates.length - 3]) continue; // bayat/halt olmuş hisse
    const f = R.features(S, i, S.m); if (!f || !R.isSetup(f)) continue; nSetup++;
    let pick = null;
    for (const T of R.TARGETS.slice().reverse()) { const m = M.models[T], raw = R.predictRaw(m.mod, R.zs(f.x, m.sc)), g = R.applyPlatt(m.cal, raw);
      const k = M.bt.edges.findIndex((lo, j) => g >= lo && g < M.bt.edges[j + 1]); if (k < 0) continue;
      const gs = Math.min(g, M.bt.cap[k]); if (gs >= MIN_G && Math.round(gs * 100) >= 50) { pick = {T, g: gs, raw}; break; } }
    if (!pick) continue;
    cands.push({c, S, i, f, ...pick});
  }
  const L = c => rd(path.join(LD, c + ".json"));
  const items = []; let vetoed = 0, bounced = 0;
  for (const x of cands) {
    const {c, S, i, f, T} = x, ref = S.c[i], q = Q[c] || {}, p = q.p != null ? q.p : ref;
    const tg = E.rt(ref * (1 + T), "up");
    if (p >= tg || p > ref * (1 + 0.4 * T)) { bounced++; continue; } // zaten toparlanmış / hedefe ulaşmış: öneri anlamsız
    const news = (rd(path.join(ND, c + ".json")) || {}).n || [], nn = E.newsScore(news, nowS);
    if (nn.s <= NEWS_VETO) { vetoed++; continue; }
    const [r1, r3, r5, r20, rsi, dLow20, dLow50, dd20, gap20, gap50, ma2050, volR, atr] = f.x;
    const sg = v => (v > 0 ? "%+" : "%") .concat(f1(v)).replace("-", "−");
    const w = [(r1 <= -1.5 ? `son gün ${sg(r1)}, ` : "") + (r3 <= -1.5 ? `3 günde ${sg(r3)}, ` : "") + `5 günde ${sg(r5)}`, `RSI ${Math.round(rsi)}${rsi <= 35 ? " (aşırı satım)" : ""}`, `20 günlük dibe %${f1(dLow20)} uzak`, `zirveden %${f1(dd20)} geri`];
    if (volR >= 1.3) w.push(`hacim ${f1(volR)}× ortalama`);
    w.push(gap50 < 0 ? `50 günlük ortalamanın %${f1(-gap50)} altında` : `50 günlük ortalamanın üstünde (trend korunuyor)`);
    const lv = L(c); if (lv && lv.db && Math.abs(p - lv.db.p) / p <= 0.04) w.push(`güçlü destek ${f1(lv.db.p, 2)}`);
    const it = {c, p: +p.toFixed(2), ref: +ref.toFixed(2), T, tg, g: Math.round(x.g * 100), d: M.eta[T] || null, why: w.join(" · "), rsi: Math.round(rsi), r5: +r5.toFixed(1), raw: +x.raw.toFixed(3)};
    if (nn.n && nn.top.length) { const t = nn.top[0], src = news.find(z => z.t === t[0]); it.nw = {t: t[0], tone: t[1], u: src && src.u || null, s: nn.s}; }
    items.push(it);
  }
  items.sort((a, b) => b.g - a.g || b.raw - a.raw);
  const out = items.slice(0, MAX_ROWS);
  const bt = M.bt;
  fs.writeFileSync(OUT, JSON.stringify({v: 2, date: today, u: Math.round(nowS), asof: lastDate, n: items.length, nSetup, nCand: cands.length, vetoed, bounced, shown: out.length, items: out,
    bt: {shown: bt.shown, cap: bt.cap, from: bt.from, to: bt.to, setups: bt.setups, base: bt.base, picks: bt.picks, byT: bt.byT, buckets: bt.buckets, eta: M.eta, trainedAt: M.at}}));
  console.log(`güçlü destek v2: son mum ${lastDate} · ${nSetup} düşüşte kurulum · model ≥%50: ${cands.length} · haber olumsuz elenen ${vetoed} · zaten toparlanan ${bounced} · listelenen ${out.length}/${items.length}`);
}
try { main(); } catch (e) { console.error("rebound hata (eski dosya korunur):", e && e.stack || e); }
