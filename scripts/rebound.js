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
  const med = (a, q) => a.length ? a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * q))] : null;
  const eta = {hit: [med(win.map(o => o.hd), 0.5), med(win.map(o => o.hd), 0.75)], fill: [med(fl.map(o => o.fd), 0.5), med(fl.map(o => o.fd), 0.75)]};
  return {models: {fill: {sc: mf.sc, mod: mf.mod, cal: calF}, cond: {sc: mc.sc, mod: mc.mod, cal: calC}}, bt, eta};
}

const TYPE_TXT = {0: "Limit alış", 1: "Destek üstü limit alış", 2: "Kırılım alışı (dünün tepesi aşılırsa)"};
function main() {
  fs.mkdirSync(LD, {recursive: true});
  const codes = fs.readdirSync(HD).filter(f => f.endsWith(".json")).map(f => f.slice(0, -5));
  const raw = {}; for (const c of codes) { const H = rd(path.join(HD, c + ".json")); if (H && H.c && H.c.length) raw[c] = E.completed(H, cutoff); }
  const P = R.prep(raw), lastDate = P.dates[P.dates.length - 1];
  const key = "v3b|" + lastDate + "|" + Object.keys(P.all).length;
  let M = rd(MODEL);
  if (!M || M.key !== key) { const t0 = Date.now(); M = {key, ...trainEntry(P), at: Math.round(nowS)}; fs.writeFileSync(MODEL, JSON.stringify(M)); console.log(`rebound: model + kalibrasyon yeniden hesaplandı (${((Date.now() - t0) / 1000).toFixed(1)} sn)`); }
  else console.log("rebound: model önbellekten (" + key + ")");
  const bt = M.bt, Q = (rd(path.join(ROOT, "data/quotes.json")) || {}).q || {};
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
  const items = []; let vetoed = 0, moved = 0;
  for (const x of cands) {
    const {c, S, i, f, e, A, ref} = x, q = Q[c] || {}, p = q.p != null ? q.p : ref;
    // fiyat bu plandan kopmuşsa (hedefe yaklaşmış, stopa inmiş ya da alış seviyesinden 0,5 ATR'den fazla yukarı kaçmış) öneri anlamsız
    if (p >= e.tg || p <= e.stop || p > Math.max(ref, e.buy) + 0.5 * A) { moved++; continue; }
    const news = (rd(path.join(ND, c + ".json")) || {}).n || [], nn = E.newsScore(news, nowS);
    if (nn.s <= NEWS_VETO) { vetoed++; continue; }
    const [r1, r3, r5, , rsi, dLow20, , dd20, , gap50, , volR] = f.x;
    const sg = v => (v > 0 ? "%+" : "%").concat(f1(v)).replace("-", "−");
    const w = [(r1 <= -1.5 ? `son gün ${sg(r1)}, ` : "") + (r3 <= -1.5 ? `3 günde ${sg(r3)}, ` : "") + `5 günde ${sg(r5)}`, `RSI ${Math.round(rsi)}${rsi <= 35 ? " (aşırı satım)" : ""}`, `20 günlük dibe %${f1(dLow20)} uzak`];
    if (volR >= 1.3) w.push(`hacim ${f1(volR)}× ortalama`);
    w.push(gap50 < 0 ? `50 günlük ort. altında` : `50 günlük ort. üstünde`);
    const lv = L(c); if (lv && lv.db && Math.abs(e.buy - lv.db.p) / e.buy <= 0.03) w.push(`güçlü destek ${f1(lv.db.p, 2)} yakın`);
    const it = {c, p: +p.toFixed(2), ref: +ref.toFixed(2), bt: e.type, bl: TYPE_TXT[e.type], buy: e.buy, fl: Math.round(x.gf * 100), tg: e.tg, st: e.stop, g: Math.round(x.gc * 100), j: Math.round(x.j * 100),
      rr: +((e.tg - e.buy) / (e.buy - e.stop)).toFixed(2), why: w.join(" · "), rsi: Math.round(rsi), raw: +x.craw.toFixed(3)};
    if (nn.n && nn.top.length) { const t = nn.top[0], src = news.find(z => z.t === t[0]); it.nw = {t: t[0], tone: t[1], u: src && src.u || null, s: nn.s}; }
    items.push(it);
  }
  items.sort((a, b) => b.g - a.g || b.j - a.j || b.raw - a.raw);
  const out = items.slice(0, MAX_ROWS);
  fs.writeFileSync(OUT, JSON.stringify({v: 3, date: today, u: Math.round(nowS), asof: lastDate, n: items.length, nSetup, nCand: cands.length, vetoed, moved, shown: out.length, items: out,
    bt: {...bt, eta: M.eta, trainedAt: M.at}}));
  console.log(`güçlü destek v3: son mum ${lastDate} · ${nSetup} düşüşte kurulum · alış+Güven kuralını geçen ${cands.length} · haber elenen ${vetoed} · plandan kopan ${moved} · listelenen ${out.length}/${items.length}`);
}
try { main(); } catch (e) { console.error("rebound hata (eski dosya korunur):", e && e.stack || e); }
