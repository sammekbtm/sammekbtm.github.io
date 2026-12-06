// "Düşüşte ama 5 işlem günü içinde toparlanabilir" modeli.
// Günlük mumlardan (data/h) özellik çıkarır, geçmişte aynı kurulumların 5 işlem günü içinde +%X hedefe (gün içi tepe)
// ulaşıp ulaşmadığını ölçer, lojistik regresyonu ileri yürüyüşlü (walk-forward, embargolu) eğitir ve
// çıktıyı izotonik eşleme ile gerçekleşen isabet oranına kalibre eder. Hiçbir olasılık uydurulmaz.
"use strict";
const HORIZON = 5, MIN_TURN = 2e6, EMBARGO = 5;
const TARGETS = [0.03]; // +%4 ve üstü hedefler çapraz doğrulamada kalibrasyonu tutmadığı (isabet < tahmin) için kullanılmaz
const FEATS = ["r1", "r3", "r5", "r20", "rsi", "dLow20", "dLow50", "dd20", "gap20", "gap50", "ma2050", "volR", "atr", "pos", "downs"];
const avg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0;

// closes/high/low/vol dizilerinde i. gün kapanışı itibarıyla özellikler (yalnızca i ve öncesi kullanılır)
function features(S, i, mkt) {
  if (i < 60) return null;
  const c = S.c, h = S.h, l = S.l, v = S.v;
  const cl = c[i]; if (!(cl > 0)) return null;
  const lr = (a, b) => (c[a] > 0 && c[b] > 0) ? Math.log(c[a] / c[b]) * 100 : null;
  const r1 = lr(i, i - 1), r3 = lr(i, i - 3), r5 = lr(i, i - 5), r20 = lr(i, i - 20);
  if (r1 == null || r3 == null || r5 == null || r20 == null) return null;
  let g = 0, ls = 0, downs = 0;
  for (let k = i - 13; k <= i; k++) { const d = c[k] - c[k - 1]; if (d > 0) g += d; else ls -= d; }
  const rsi = ls === 0 ? 100 : 100 - 100 / (1 + g / ls);
  for (let k = i - 4; k <= i; k++) if (c[k] < c[k - 1]) downs++;
  let lo20 = Infinity, hi20 = -Infinity, lo50 = Infinity, s20 = 0, s50 = 0, v20 = 0, tr = 0, to = 0;
  for (let k = i - 49; k <= i; k++) { if (l[k] < lo50) lo50 = l[k]; s50 += c[k]; }
  for (let k = i - 19; k <= i; k++) { if (l[k] < lo20) lo20 = l[k]; if (h[k] > hi20) hi20 = h[k]; s20 += c[k]; v20 += v[k]; to += v[k] * c[k]; }
  for (let k = i - 13; k <= i; k++) tr += Math.max(h[k] - l[k], Math.abs(h[k] - c[k - 1]), Math.abs(l[k] - c[k - 1]));
  const ma20 = s20 / 20, ma50 = s50 / 50;
  v20 /= 20; to /= 20;
  const rng = h[i] - l[i];
  return {
    turn: to,
    x: [r1, r3, r5, r20, rsi, (cl - lo20) / cl * 100, (cl - lo50) / cl * 100, (hi20 - cl) / cl * 100, (cl / ma20 - 1) * 100, (cl / ma50 - 1) * 100,
      (ma20 / ma50 - 1) * 100, v20 > 0 ? Math.min(5, v[i] / v20) : 1, tr / 14 / cl * 100, rng > 0 ? (cl - l[i]) / rng : 0.5,
      downs]
  };
}
// "Düşüşte" kurulumu: son 3 günde ≥%2 ya da son 5 günde ≥%3 gerilemiş, dibe yakın (20g dip mesafesi sınırlı) ve likit
function isSetup(f) {
  const [r1, r3, r5, , rsi, dLow20] = f.x;
  return f.turn >= MIN_TURN && (r3 <= -2 || r5 <= -3 || r1 <= -2) && dLow20 <= 12 && rsi <= 60;
}
function prep(raw) { // raw: {code: {t,c,h,l,v}} tamamlanmış günler; tarih anahtarı ekle
  const all = {}, dset = new Set();
  for (const code in raw) { const H = raw[code]; if (!H || !H.c || H.c.length < 80) continue;
    const n = H.c.length, c = H.c.slice(), h = (H.h || []).map((x, i) => x ?? c[i]), l = (H.l || []).map((x, i) => x ?? c[i]), v = (H.v || []).map(x => x || 0);
    const d = H.t.map(t => new Date((t + 10800) * 1000).toISOString().slice(0, 10)); // İstanbul = UTC+3
    all[code] = {c, h, l, v, d, n}; d.forEach(x => dset.add(x)); }
  const dates = [...dset].sort();
  return {all, dates};
}
// özellikleri sabit-ölçekle standartlaştır
function fitScaler(X) { const k = X[0].length, mu = new Array(k).fill(0), sd = new Array(k).fill(0);
  for (const x of X) for (let j = 0; j < k; j++) mu[j] += x[j]; for (let j = 0; j < k; j++) mu[j] /= X.length;
  for (const x of X) for (let j = 0; j < k; j++) sd[j] += (x[j] - mu[j]) ** 2; for (let j = 0; j < k; j++) sd[j] = Math.sqrt(sd[j] / X.length) || 1;
  return {mu, sd}; }
const zs = (x, sc) => x.map((v, j) => Math.max(-4, Math.min(4, (v - sc.mu[j]) / sc.sd[j])));
function sigm(z) { return 1 / (1 + Math.exp(-z)); }
function fitLogit(X, y, lam = 1.0, iters = 400) { // L2'li lojistik regresyon, Adam
  const k = X[0].length, n = X.length, w = new Array(k).fill(0); let b = 0;
  const m = new Array(k + 1).fill(0), vv = new Array(k + 1).fill(0), b1 = .9, b2 = .999, lr = .05;
  for (let it = 1; it <= iters; it++) {
    const gw = new Array(k).fill(0); let gb = 0;
    for (let i = 0; i < n; i++) { let z = b; const x = X[i]; for (let j = 0; j < k; j++) z += w[j] * x[j];
      const e = sigm(z) - y[i]; gb += e; for (let j = 0; j < k; j++) gw[j] += e * x[j]; }
    for (let j = 0; j < k; j++) gw[j] = gw[j] / n + lam * w[j] / n; gb /= n;
    const g = gw.concat([gb]);
    for (let j = 0; j <= k; j++) { m[j] = b1 * m[j] + (1 - b1) * g[j]; vv[j] = b2 * vv[j] + (1 - b2) * g[j] * g[j];
      const upd = lr * (m[j] / (1 - b1 ** it)) / (Math.sqrt(vv[j] / (1 - b2 ** it)) + 1e-8); if (j < k) w[j] -= upd; else b -= upd; }
  }
  return {w, b};
}
const predictRaw = (mod, x) => { let z = mod.b; for (let j = 0; j < x.length; j++) z += mod.w[j] * x[j]; return sigm(z); };
// izotonik regresyon (PAV): [{p, y}] -> basamaklı eşleme
function isotonic(pts) {
  const s = pts.slice().sort((a, b) => a.p - b.p); const blocks = [];
  for (const q of s) { blocks.push({sy: q.y, n: 1, lo: q.p, hi: q.p});
    while (blocks.length > 1 && blocks[blocks.length - 2].sy / blocks[blocks.length - 2].n >= blocks[blocks.length - 1].sy / blocks[blocks.length - 1].n) {
      const b = blocks.pop(), a = blocks.pop(); blocks.push({sy: a.sy + b.sy, n: a.n + b.n, lo: a.lo, hi: b.hi}); } }
  return blocks.map(b => ({lo: b.lo, hi: b.hi, v: b.sy / b.n, n: b.n}));
}
// Platt kalibrasyonu: ham olasılığın logit'inden gerçekleşen oranı 2 parametreyle öğrenir (rejim değişimlerine izotonikten daha dayanıklı)
const lg = p => { p = Math.min(0.999, Math.max(0.001, p)); return Math.log(p / (1 - p)); };
function platt(pts) { const X = pts.map(q => [lg(q.p)]), m = fitLogit(X, pts.map(q => q.y), 0, 500); return {a: m.w[0], b: m.b}; }
function applyPlatt(c, p) { return sigm(c.a * lg(p) + c.b); }
function applyIso(map, p) { if (!map.length) return p; if (p <= map[0].hi) return map[0].v; for (const b of map) if (p <= b.hi) return b.v; return map[map.length - 1].v; }
function wilson(k, n, z = 1.96) { if (!n) return [0, 1]; const p = k / n, d = 1 + z * z / n, c = p + z * z / (2 * n), a = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)); return [(c - a) / d, (c + a) / d]; }

// veri kümesi: her kurulum için {code, di (tarih indeksi), x, y[hedef]}
function buildSamples(P) {
  const rows = [];
  for (const code in P.all) { const S = P.all[code];
    for (let i = 60; i < S.n - HORIZON; i++) {
      const f = features(S, i, S.m); if (!f || !isSetup(f)) continue;
      let mx = 0; const cm = []; for (let k = i + 1; k <= i + HORIZON; k++) { if (S.h[k] > mx) mx = S.h[k]; cm.push(mx / S.c[i] - 1); }
      rows.push({code, date: S.d[i], x: f.x, up: cm[HORIZON - 1], cm}); } }
  rows.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  return rows;
}
module.exports = {HORIZON, MIN_TURN, EMBARGO, TARGETS, FEATS, features, isSetup, prep, buildSamples, fitScaler, zs, fitLogit, predictRaw, isotonic, applyIso, platt, applyPlatt, wilson, avg};

/* ===== Alış (giriş) modeli: limit / destek / kırılım emirleri =====
   Kurulum günü i kapanışından sonra sonraki FILL_DAYS işlem gününde emrin dolması, dolduktan sonra
   HORIZON işlem günü içinde hedefe (alış × 1.03) stop'tan ÖNCE değmesi. Aynı gün hem stop hem hedef olursa
   (sıra bilinmediği için) başarısız sayılır; dolum günü sonrası günler değerlendirilir. */
const FILL_DAYS = 3, GRID_A = [0, 0.4, 0.8, 1.2], STOP_ATR = 2, STOP_MIN = +process.env.SMIN || 0.04, STOP_MAX = +process.env.SMAX || 0.07, TGT = 0.03;
const tickSize = p => p < 20 ? 0.01 : p < 50 ? 0.02 : p < 100 ? 0.05 : p < 250 ? 0.1 : p < 500 ? 0.25 : p < 1000 ? 0.5 : p < 2500 ? 1 : 2.5;
const rtk = (x, up) => { const t = tickSize(x); return +((up ? Math.ceil(x / t - 1e-9) : Math.round(x / t)) * t).toFixed(2); };
function atrAt(S, i) { let tr = 0; for (let k = i - 13; k <= i; k++) tr += Math.max(S.h[k] - S.l[k], Math.abs(S.h[k] - S.c[k - 1]), Math.abs(S.l[k] - S.c[k - 1])); return tr / 14; }
// aday giriş emirleri (yalnızca i ve öncesi veriyle)
function entries(S, i) {
  const ref = S.c[i], A = atrAt(S, i), out = [], seen = new Set();
  const add = (type, buy, kind) => { buy = rtk(buy); const a = (ref - buy) / A; if (kind === "stop" ? !(a < 0 && a >= -1.0) : !(a >= 0 && a <= 1.6)) return; if (!(buy > 0) || seen.has(type + "|" + buy)) return; seen.add(type + "|" + buy);
    out.push({type, buy, a, stop: rtk(buy * (1 - Math.min(STOP_MAX, Math.max(STOP_MIN, STOP_ATR * A / ref)))), tg: rtk(buy * (1 + TGT), true), kind: kind || "limit"}); };
  for (const a of GRID_A) add(0, ref - a * A);
  let lo5 = Infinity, lo20 = Infinity, lo50 = Infinity;
  for (let k = i - 4; k <= i; k++) lo5 = Math.min(lo5, S.l[k]); for (let k = i - 19; k <= i; k++) lo20 = Math.min(lo20, S.l[k]); for (let k = i - 49; k <= i; k++) lo50 = Math.min(lo50, S.l[k]);
  for (const lv of [lo5, lo20, lo50]) add(1, lv + 0.1 * A);          // destek üstüne limit alış
  add(2, S.h[i] + tickSize(S.h[i]), "stop");                          // dünün tepesi aşılırsa al (kırılım teyidi)
  return {ref, A, list: out};
}
// simülasyon: gerçek sonraki mumlarla
function simEntry(S, i, e) {
  if (i + FILL_DAYS + HORIZON + 1 >= S.n) return null;
  let f = -1;
  for (let k = i + 1; k <= i + FILL_DAYS; k++) { if (e.kind === "stop" ? S.h[k] >= e.buy : S.l[k] <= e.buy) { f = k; break; } }
  if (f < 0) return {fill: 0};
  // Güven hedefi: dolumdan sonraki 5 işlem günü içinde hedefe (gün içi tepe) değme (dolum günü sayılmaz; stop'tan bağımsız)
  let win = 0, hd = 0, stopFirst = 0, ret = null, stopped = S.l[f] <= e.stop;
  if (stopped) { ret = e.stop / e.buy - 1; stopFirst = 1; }
  for (let k = f + 1; k <= f + HORIZON; k++) { const hitStop = S.l[k] <= e.stop, hitT = S.h[k] >= e.tg;
    if (!win && hitT) { win = 1; hd = k - f; }
    if (!stopped && hitStop) { stopped = true; stopFirst = win && hd < k - f ? 0 : 1; if (ret == null) ret = e.stop / e.buy - 1; }  // aynı gün: sıra bilinmez, stop önce sayılır
    if (!stopped && hitT && ret == null) ret = e.tg / e.buy - 1; }
  if (ret == null) ret = S.c[f + HORIZON] / e.buy - 1; // ne hedef ne stop: 5. gün kapanışında çık
  return {fill: 1, win, fd: f - i, hd, ret, stopFirst};
}
const entryX = (x, e) => x.concat([e.a, e.a * e.a, e.type === 1 ? 1 : 0, e.type === 2 ? 1 : 0, (e.tg / e.buy - 1) * 100 / x[12], (e.buy - e.stop) / e.buy * 100 / x[12]]);
function buildEntrySamples(P) {
  const rows = [];
  for (const code in P.all) { const S = P.all[code];
    for (let i = 60; i < S.n - FILL_DAYS - HORIZON - 1; i++) {
      const f = features(S, i); if (!f || !isSetup(f)) continue;
      const E = entries(S, i);
      for (const e of E.list) { const r = simEntry(S, i, e); if (!r) continue;
        rows.push({code, date: S.d[i], x: entryX(f.x, e), fill: r.fill, win: r.win || 0, ret: r.ret || 0, sf: r.stopFirst || 0, hd: r.hd || 0, fd: r.fd || 0, type: e.type, a: e.a, sk: code + "|" + S.d[i]}); } } }
  rows.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  return rows;
}
module.exports.FILL_DAYS = FILL_DAYS; module.exports.STOP_ATR = STOP_ATR; module.exports.TGT = TGT; module.exports.entries = entries; module.exports.entryX = entryX;
module.exports.buildEntrySamples = buildEntrySamples; module.exports.simEntry = simEntry; module.exports.rtk = rtk;
