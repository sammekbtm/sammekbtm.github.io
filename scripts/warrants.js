// Varant seviyeleri, haber cümleleri ve Fırsat listesi.
// Girdi: data/warrants_raw.json (BIST günlük bülten) + data/lv + data/h + data/n + data/quotes.json
// Çıktı: data/warrants.json (günlük sabit alış/satış/stop; haber cümlesi her çalışmada yenilenir)
"use strict";
const E = require("../engine.js"), VM = require("../varant-model.js"), fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, ".."), D = path.join(ROOT, "data");
const ISSUER = {IYM: "İş Yatırım", IYF: "İnfo Yatırım", GRM: "Garanti BBVA", GSI: "Ünlü Menkul", BNP: "BNP Paribas / TEB", AKM: "Ak Yatırım"};
const rd = f => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
const now = Date.now() / 1000, tz = {timeZone: "Europe/Istanbul"};
const today = new Date(now * 1000).toLocaleDateString("en-CA", tz);
const tr2 = x => Number(x).toLocaleString("tr-TR", {minimumFractionDigits: 2, maximumFractionDigits: 2});
const trp = x => Number(x).toLocaleString("tr-TR", {minimumFractionDigits: x < 1 ? 2 : 2, maximumFractionDigits: x < 1 ? 4 : 2});

function cdf(x) { // standart normal CDF (Abramowitz-Stegun)
  if (!isFinite(x)) return x > 0 ? 1 : 0;
  const a1 = 0.254829592, a2 = -0.284496736, a3 = 1.421413741, a4 = -1.453152027, a5 = 1.061405429, p = 0.3275911;
  const s = x < 0 ? -1 : 1, z = Math.abs(x) / Math.SQRT2, t = 1 / (1 + p * z);
  const y = 1 - ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t * Math.exp(-z * z);
  return 0.5 * (1 + s * y);
}
function bs(S, K, T, r, sig, call) {
  if (!(S > 0 && K > 0 && sig >= 0)) return null;
  if (T <= 1 / 365 / 4) return Math.max(0, call ? S - K : K - S);
  const a = Math.max(1e-8, sig * Math.sqrt(T));
  const d1 = (Math.log(S / K) + (r + 0.5 * sig * sig) * T) / a, d2 = d1 - a;
  const df = Math.exp(-r * T);
  return call ? S * cdf(d1) - K * df * cdf(d2) : K * df * cdf(-d2) - S * cdf(-d1);
}
function ivSolve(target, S, K, T, r, call) {
  if (!(target > 0 && S > 0 && K > 0 && T > 0)) return null;
  const inn = Math.max(0, call ? S - K : K - S);
  if (target < inn * 0.5 && inn > 0) return null; // fiyat içsel değerin çok altında: kalibre edilemez
  let lo = 0.01, hi = 4;
  const plo = bs(S, K, T, r, lo, call), phi = bs(S, K, T, r, hi, call);
  if (plo == null || phi == null) return null;
  if (target <= plo) return lo;
  if (target >= phi) return hi;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2, p = bs(S, K, T, r, mid, call);
    if (p == null) break;
    if (Math.abs(p - target) < 1e-5) return mid;
    if (p > target) hi = mid; else lo = mid;
  }
  return (lo + hi) / 2;
}
function histVol(H) {
  const c = (H && H.c) || [];
  if (c.length < 20) return null;
  const rets = [];
  for (let i = Math.max(1, c.length - 60); i < c.length; i++) {
    if (c[i] > 0 && c[i - 1] > 0) rets.push(Math.log(c[i] / c[i - 1]));
  }
  if (rets.length < 15) return null;
  const m = rets.reduce((s, x) => s + x, 0) / rets.length;
  const v = rets.reduce((s, x) => s + (x - m) * (x - m), 0) / (rets.length - 1);
  return Math.sqrt(Math.max(1e-10, v) * 252);
}
function dte(exp) {
  const a = new Date(today + "T00:00:00+03:00").getTime();
  const b = new Date(exp + "T00:00:00+03:00").getTime();
  return Math.round((b - a) / 86400000);
}
function Tyears(exp) { return Math.max(0, dte(exp)) / 365.25; }
function midPx(w) {
  if (w.b > 0 && w.a > 0) return (w.b + w.a) / 2;
  if (w.p > 0) return w.p;
  if (w.b > 0) return w.b;
  if (w.a > 0) return w.a;
  return null;
}
function wp(S, K, T, r, sig, call, cr) {
  const v = bs(S, K, T, r, sig, call);
  if (v == null || cr == null) return null;
  const x = v * cr;
  return x > 0 ? E.rt(x) : 0;
}

const raw = rd(path.join(D, "warrants_raw.json"));
if (!raw || !raw.items || !raw.items.length) {
  console.error("warrants_raw.json yok veya boş — önce scripts/update.py çalışmalı");
  process.exit(0);
}
const Q = (rd(path.join(D, "quotes.json")) || {}).q || {};
const prev = rd(path.join(D, "warrants.json"));
const wrMeta = rd(path.join(D, "wr", "_meta.json"));
const savedLv = rd(path.join(D, "wr", "levels.json"));
const reset = !wrMeta || wrMeta.date !== today || !savedLv;

const cache = {};
function loadLV(c) { if (cache[c] !== undefined) return cache[c]; cache[c] = rd(path.join(D, "lv", c + ".json")); return cache[c]; }
function loadN(c) { return ((rd(path.join(D, "n", c + ".json")) || {}).n) || []; }
function loadH(c) { return rd(path.join(D, "h", c + ".json")); }

const R = 0; // kısa vadede faiz etkisi zayıf; piyasa fiyatından implied vol kalibre edilir
const items = [];
const lvMap = reset ? {} : (savedLv || {});
let nLvl = 0, nIv = 0, nHv = 0;

for (const w of raw.items) {
  const call = w.tp === "C";
  const days = dte(w.x);
  const T = Tyears(w.x);
  const L = loadLV(w.u);
  const news = loadN(w.u);
  const nn = E.newsScore(news, now);
  const S = (Q[w.u] && Q[w.u].p) || (L && L.ref) || null;
  const mkt = midPx(w);
  const H = loadH(w.u);
  let sig = null, sigSrc = null;
  if (S > 0 && T > 0 && w.k > 0 && w.cr > 0 && mkt > 0) {
    sig = ivSolve(mkt / w.cr, S, w.k, T, R, call);
    if (sig != null) { sigSrc = "iv"; nIv++; }
  }
  if (sig == null) {
    sig = histVol(H);
    if (sig != null) { sigSrc = "hv"; nHv++; }
  }
  const warn = [];
  if (days <= 7) warn.push("vadeye_az");
  if (days <= 0) warn.push("vade_doldu");
  const illiquid = !(w.tv >= 50000) || !(w.b > 0 && w.a > 0);
  if (illiquid) warn.push("likidite_dusuk");
  if (S > 0 && w.k > 0) {
    const mny = call ? (S - w.k) / S : (w.k - S) / S; // >0 ITM
    if (mny < -0.12) warn.push("derin_otm");
  }
  if (w.b > 0 && w.a > 0 && w.b && (w.a - w.b) / ((w.a + w.b) / 2) > 0.25) warn.push("genis_makas");
  if (!mkt) warn.push("fiyat_yok");
  if (sigSrc === "hv") warn.push("tarihsel_vol");

  // günlük sabit seviyeler
  let lv = lvMap[w.c];
  if (reset || !lv) {
    lv = null;
    if (L && sig != null && S > 0 && w.cr > 0 && T > 0) {
      const buyS = call ? (L.nb && L.nb.p) : (L.t1 && L.t1.p);
      const t1S = call ? (L.t1 && L.t1.p) : (L.nb && L.nb.p);
      const t2S = call ? (L.t2 && L.t2.p) : (L.db && L.db.p);
      const stS = call ? L.st : (L.t2 && L.t2.p) || (L.ref && L.atr ? L.ref + 1.2 * L.atr : null);
      const buy = buyS ? wp(buyS, w.k, T, R, sig, call, w.cr) : null;
      const t1 = t1S ? wp(t1S, w.k, T, R, sig, call, w.cr) : null;
      const t2 = t2S ? wp(t2S, w.k, T, R, sig, call, w.cr) : null;
      const st = stS ? wp(stS, w.k, T, R, sig, call, w.cr) : null;
      lv = {buy, t1, t2, st, sig: +sig.toFixed(4), src: sigSrc};
      // anlamsız sıralama (call: st < buy < t1) bozulursa yine de kaydet, uyarı ekle
      if (call && buy != null && t1 != null && t1 <= buy) lv.inv = 1;
      if (!call && buy != null && t1 != null && t1 <= buy) lv.inv = 1;
      nLvl++;
    }
    lvMap[w.c] = lv;
  }

  // haber + teknik cümle
  const rec = recommend(w, L, nn, news, lv, S, days);
  const it = {
    c: w.c, u: w.u, tp: w.tp, x: w.x, k: w.k, cr: w.cr, iss: w.iss,
    p: w.p, b: w.b, a: w.a, v: w.v, tv: w.tv, cp: w.cp, dte: days,
    buy: lv && lv.buy, t1: lv && lv.t1, t2: lv && lv.t2, st: lv && lv.st
  };
  if (lv && lv.sig != null) it.sg = lv.sig;
  if (lv && lv.buy != null && w.p > 0) it.bp = +((w.p - lv.buy) / lv.buy * 100).toFixed(1);
  if (lv && lv.t1 != null && w.p > 0) it.t1p = +((lv.t1 - w.p) / w.p * 100).toFixed(1);
  if (lv && lv.st != null && w.p > 0) it.stp = +((lv.st - w.p) / w.p * 100).toFixed(1);
  if (warn.length) it.w = warn;
  if (rec) { it.rec = rec.s; it.act = rec.act; }
  items.push(it);
}

function newsLinks(titles, news) {
  const out = [];
  for (const t of titles || []) {
    const hit = (news || []).find(x => x.t === t);
    if (hit && hit.u) out.push({t: hit.t, u: hit.u, s: hit.s || ""});
    else out.push({t, u: "", s: ""});
  }
  return out;
}

function recommend(w, L, nn, news, lv, S, days) {
  if (!L || !lv || lv.buy == null) return null;
  const call = w.tp === "C";
  const typ = call ? "alım" : "satım";
  const ns = nn ? nn.s : 0;
  const tops = (nn && nn.top) || [];
  const titles = tops.map(x => x[0]);
  const links = newsLinks(titles, news);
  const buy = lv.buy, t1 = lv.t1, st = lv.st;
  const techUp = /up|breakout/.test(L.reg || "");
  const techDn = /down/.test(L.reg || "");
  const newsPos = ns >= 0.5, newsNeg = ns <= -0.5;
  const newsNote = newsPos ? "haberler olumlu" : newsNeg ? "haberler olumsuz" : (titles.length ? "haber etkisi sınırlı; başlıklar aşağıda" : "güncel şirket haberi yok; yalnızca teknik seviyeler kullanıldı");
  const techNote = L.rl ? `teknik görünüm: ${L.rl}` : "teknik seviye mevcut";
  const waitCall = call && newsNeg;
  const waitPut = !call && newsPos;
  const waitTech = call ? techDn && !newsPos : techUp && !newsNeg;
  const wait = waitCall || waitPut || waitTech || (days <= 2);
  let act, s;
  if (days <= 0) {
    act = "yok";
    s = `Vade dolmuş veya bugün; yeni giriş önerilmez.`;
  } else if (waitCall) {
    act = "bekle";
    s = `Şu an almak mantıklı değil; beklemek uygun. Dayanak ${w.u} için olumsuz haber etkisi var, ${typ} varantında uygun giriş yok.`;
  } else if (waitPut) {
    act = "bekle";
    s = `Şu an almak mantıklı değil; beklemek uygun. Dayanak ${w.u} için olumlu haberler var; ${typ} varantı bu görünümle örtüşmüyor.`;
  } else if (days <= 2) {
    act = "bekle";
    s = `Vadeye ${days} gün kaldığı için yeni giriş riskli; beklemek / mevcut pozisyonu kapatmak daha mantıklı.`;
  } else if (waitTech) {
    act = "bekle";
    s = `Şu an almak mantıklı değil; beklemek uygun. Dayanak ${w.u}: ${techNote}; ${newsNote}.`;
  } else if (buy != null && t1 != null && t1 > buy) {
    act = "al";
    const stBit = st != null ? ` Stop: ${trp(st)} TL.` : "";
    s = `${trp(buy)} TL'den almak mantıklı, ${trp(t1)} TL'den satmak mantıklı.${stBit} Dayanak ${w.u}: ${techNote}; ${newsNote}.`;
  } else {
    act = "bekle";
    s = `Uygun giriş yok; beklemek mantıklı. Dayanak ${w.u}: ${techNote}; ${newsNote}.`;
  }
  return {s, act, news: links};
}

// Fırsat Varantları
function scoreOf(it, L, nn) {
  if (!L || it.buy == null || it.t1 == null || it.t1 <= it.buy) return null;
  if ((it.w || []).includes("vadeye_az") || (it.w || []).includes("vade_doldu")) return null;
  if ((it.w || []).includes("likidite_dusuk")) return null;
  if ((it.dte || 0) < 7) return null;
  const call = it.tp === "C";
  const S = (Q[it.u] && Q[it.u].p) || L.ref;
  // teknik: hedefe yer, stop üstünde, alışa yakınlık (dayanak)
  let tech = 0.4;
  if (S && L.st && L.t1) {
    if (call && S > L.st && S < L.t1) tech += 0.3;
    if (!call && S < (L.t1 || S) && S > (L.st || 0)) tech += 0.15;
    const buyS = call ? (L.nb && L.nb.p) : (L.t1 && L.t1.p);
    if (buyS && S) tech += 0.3 * Math.exp(-Math.abs(S - buyS) / Math.max(0.01, S) * 25);
  }
  if (/up|breakout/.test(L.reg || "")) tech += call ? 0.2 : -0.15;
  if (/down/.test(L.reg || "")) tech += call ? -0.15 : 0.2;
  tech = Math.max(0, Math.min(1, tech));
  // haber: call için olumlu, put için olumsuz
  const ns = nn ? nn.s : 0;
  const news = Math.max(0, Math.min(1, 0.5 + (call ? ns : -ns) / 4));
  // fiyat uygun: son fiyat önerilen alışa yakın veya altında
  let cheap = 0.3;
  if (it.p > 0 && it.buy > 0) {
    const rel = (it.p - it.buy) / it.buy;
    cheap = rel <= 0 ? 1 : Math.exp(-rel * 8);
  }
  // R/R
  const risk = it.buy - (it.st != null ? it.st : it.buy * 0.5);
  const rr = risk > 0 ? (it.t1 - it.buy) / risk : 0;
  const rrN = Math.max(0, Math.min(1, rr / 3));
  // likidite
  const liq = Math.max(0, Math.min(1, Math.log10(1 + (it.tv || 0)) / 7));
  const score = 100 * (0.25 * tech + 0.25 * news + 0.20 * cheap + 0.20 * rrN + 0.10 * liq);
  return {score: +score.toFixed(1), tech: +tech.toFixed(2), news: +news.toFixed(2), cheap: +cheap.toFixed(2), rr: +rr.toFixed(2), liq: +liq.toFixed(2)};
}

const cands = [];
for (const it of items) {
  const L = loadLV(it.u);
  const nn = E.newsScore(loadN(it.u), now);
  const sc = scoreOf(it, L, nn);
  if (!sc) continue;
  it.sc = sc.score;
  cands.push({it, sc, L, nn});
}
cands.sort((a, b) => b.sc.score - a.sc.score);
const picked = [], perU = {};
for (const row of cands) {
  if (row.it.act && row.it.act !== "al") continue;
  const u = row.it.u; perU[u] = (perU[u] || 0) + 1;
  if (perU[u] > 3) continue;
  picked.push(row);
  if (picked.length >= 10) break;
}
const newsByU = {};
for (const {it} of picked) {
  if (newsByU[it.u]) continue;
  const news = loadN(it.u), nn = E.newsScore(news, now);
  newsByU[it.u] = newsLinks((nn.top || []).map(x => x[0]), news);
}
const opp = picked.map(({it, sc}) => ({
  c: it.c, u: it.u, tp: it.tp, x: it.x, k: it.k, cr: it.cr, iss: it.iss,
  p: it.p, b: it.b, a: it.a, tv: it.tv, dte: it.dte,
  buy: it.buy, t1: it.t1, t2: it.t2, st: it.st, bp: it.bp, t1p: it.t1p,
  rec: it.rec, act: it.act, hn: newsByU[it.u] || [],
  sc: sc.score, how: sc, sg: it.sg
}));

fs.mkdirSync(path.join(D, "wr"), {recursive: true});
fs.writeFileSync(path.join(D, "wr", "levels.json"), JSON.stringify(lvMap));
fs.writeFileSync(path.join(D, "wr", "_meta.json"), JSON.stringify({date: today, setAt: Math.round(now), n: Object.keys(lvMap).length, reset: !!reset}));
const unders = [...new Set(items.map(x => x.u))].sort();
const newsAll = {};
for (const u of unders) {
  if (!loadLV(u)) continue;
  const news = loadN(u), nn = E.newsScore(news, now);
  const links = newsLinks((nn.top || []).map(x => x[0]), news);
  if (links.length) newsAll[u] = links;
}
const up = {};
for (const u of unders) {
  const L = loadLV(u), H = loadH(u);
  if (!L) continue;
  const st = VM.statsFromCloses(H && H.c);
  const S = (Q[u] && Q[u].p) || L.ref;
  if (!(S > 0) || !st) continue;
  up[u] = {
    S: +(+S).toFixed(4), mu: +st.mu.toFixed(4), hv: +st.hv.toFixed(4),
    atr: L.atr != null ? +(+L.atr).toFixed(4) : null,
    nb: L.nb && L.nb.p, t1: L.t1 && L.t1.p, t2: L.t2 && L.t2.p,
    db: L.db && L.db.p, st: L.st
  };
}

const out = {
  u: Math.round(now), date: raw.date, src: raw.src, levelsDate: today,
  n: items.length, eq: items.filter(x => loadLV(x.u)).length,
  delay: "Fiyatlar Borsa İstanbul Pay Piyasası günlük bülteninin kapanışıdır (seans içi canlı kotasyon değildir).",
  etaHow: "Tahmini satış zamanı: dayanak için tarihsel volatilite ve getiri eğilimiyle GBM ilk geçiş olasılığı; o tarihte varant Black-Scholes ile (kalan vade, zaman değer kaybı dahil) fiyatlanır. İhtimal model tahminidir, garanti değildir.",
  items, opp, unders, news: newsAll, up,
  iss: ISSUER
};
fs.writeFileSync(path.join(D, "warrants.json"), JSON.stringify(out));
console.log(`varant seviyeleri: ${reset ? "YENİDEN KURULDU" : "sabit (haber cümlesi güncellendi)"} · ${today} · ${items.length} varant · seviye ${nLvl} · iv ${nIv} · hist-vol ${nHv} · fırsat ${opp.length} / ${cands.length} aday`);
