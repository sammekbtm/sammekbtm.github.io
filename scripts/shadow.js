// Gölge (kağıt) takip — sitede GÖRÜNMEZ. Dondurulmuş kırılım kuralları (shadow-rules.js) için 07.12.2026 ve sonrası
// sinyalleri kaydeder; alışın gerçekleşmesini ve sonucu (hedef / 10 gün süre) günlük mumlarla izler.
// Kullanım: node scripts/shadow.js VERI_KLASORU KAYIT_KLASORU   (kayıt klasörü shadow-log dalındaki shadow/ dizini)
"use strict";
const M = require("./rebound-model.js"), R = require("./shadow-rules.js"), fs = require("fs"), path = require("path");
const [DATA, OUTD] = process.argv.slice(2); fs.mkdirSync(OUTD, {recursive: true});
const START = process.env.SHADOW_START || "2026-12-07" /* SHADOW_START yalnızca yerel test içindir */, FILE = path.join(OUTD, R.RULES_VERSION + ".json"), CSV = path.join(OUTD, R.RULES_VERSION + ".csv");
const nowS = Date.now() / 1000, iso = t => new Date((t + 10800) * 1000).toISOString(), today = iso(nowS).slice(0, 10), hm = iso(nowS).slice(11, 16);
const cutoff = hm >= "18:20" ? iso(nowS + 86400).slice(0, 10) : today; // seans bitmeden bugünün mumu tamamlanmış sayılmaz
const rd = f => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
const raw = {};
for (const f of fs.readdirSync(DATA)) { const H = rd(path.join(DATA, f)); if (!H || !H.t) continue; let k = H.t.length; while (k && iso(H.t[k - 1]).slice(0, 10) >= cutoff) k--;
  raw[f.slice(0, -5)] = {t: H.t.slice(0, k), c: H.c.slice(0, k), h: H.h.slice(0, k), l: H.l.slice(0, k), v: H.v.slice(0, k)}; }
const P = M.prep(raw), mk = R.market20(P), lastDate = P.dates[P.dates.length - 1];
const S0 = rd(FILE) || {rules: R.RULES_VERSION, start: START, frozen: "2026-12-07", desc: "50 günlük ort. üstü + piyasa (hisselerin 20g medyan getirisi) > 0 + düşüş kurulumu; alış: sinyal günü tepesi + 1 adım (3 iş günü içinde), zarar kes yok, 10 iş günü, maliyet %0,2, hedef gün içi tepeyle (dolum günü sayılmaz)", configs: R.CONFIGS.map(C => ({id: C.id, txt: C.txt})), signals: {}, runs: []};
let added = 0;
// yeni sinyaller (START ve sonrası, tamamlanmış günler); kayıtlı sinyalin girdileri bir daha değişmez
for (const c in P.all) { const S = P.all[c];
  for (let i = 60; i < S.n; i++) { if (S.d[i] < START) continue; const key = c + "|" + S.d[i]; if (S0.signals[key]) continue;
    const sg = R.signalAt(S, i, mk); if (!sg) continue; S0.signals[key] = {c, ...sg, seen: Math.round(nowS)}; added++; } }
// sonuçları güncelle (her çalışmada gerçek mumlardan yeniden hesaplanır)
const CI = {}; for (const c in P.all) { const S = P.all[c], m = {}; S.d.forEach((d, k) => m[d] = S.c[k]); CI[c] = m; }
const bench = (d0, d1) => { const a = []; for (const c in CI) { const x = CI[c][d0], y = CI[c][d1]; if (x > 0 && y > 0) a.push(y / x - 1); } a.sort((p, q) => p - q); return a.length ? a[a.length >> 1] : null; };
for (const key in S0.signals) { const s = S0.signals[key], S = P.all[s.c]; if (!S) continue;
  const bars = []; for (let k = 0; k < S.n; k++) if (S.d[k] > s.date) bars.push({d: S.d[k], h: S.h[k], l: S.l[k], c: S.c[k]});
  const o = R.outcome(s, bars); s.o = o;
  if (o.cfg) for (const id in o.cfg) { const x = o.cfg[id]; if (x.ret != null && x.d) { const b = bench(s.date, x.d); x.ex = b == null ? null : +(x.ret - b).toFixed(5); } } }
// özet (haftalık kümeli %95 aralık)
const wk = d => Math.floor((Date.parse(d) / 864e5 + 3) / 7);
function st(a) { const n = a.length; if (!n) return {n: 0}; const m = a.reduce((s, o) => s + o.r, 0) / n, W = {};
  for (const o of a) { const k = wk(o.d); (W[k] ||= [0, 0]); W[k][0]++; W[k][1] += o.r; }
  let v = 0; for (const k in W) v += (W[k][1] - W[k][0] * m) ** 2; const nw = Object.keys(W).length, se = nw > 1 ? Math.sqrt(v * nw / (nw - 1)) / n : null;
  return {n, weeks: nw, m: +m.toFixed(5), lo: se == null ? null : +(m - 1.96 * se).toFixed(5), hi: se == null ? null : +(m + 1.96 * se).toFixed(5)}; }
const sig = Object.values(S0.signals), summary = {signals: sig.length, filled: sig.filter(s => s.o && s.o.cfg).length, unfilled: sig.filter(s => s.o && s.o.status === "dolmadı").length, cfg: {}};
for (const C of R.CONFIGS) { const cl = sig.filter(s => s.o && s.o.cfg && s.o.cfg[C.id].ret != null);
  summary.cfg[C.id] = {raw: st(cl.map(s => ({d: s.date, r: s.o.cfg[C.id].ret}))), excess: st(cl.filter(s => s.o.cfg[C.id].ex != null).map(s => ({d: s.date, r: s.o.cfg[C.id].ex}))),
    hit: cl.length ? +(cl.filter(s => s.o.cfg[C.id].how === "hedef").length / cl.length).toFixed(3) : null, open: sig.filter(s => s.o && s.o.cfg && s.o.cfg[C.id].ret == null).length}; }
S0.summary = summary; S0.lastBar = lastDate; S0.updated = iso(nowS).slice(0, 16).replace("T", " ") + " (TR)";
S0.runs = [{at: S0.updated, lastBar: lastDate, added, market20: mk[lastDate] != null ? +mk[lastDate].toFixed(4) : null, stocks: Object.keys(P.all).length}, ...(S0.runs || [])].slice(0, 200);
fs.writeFileSync(FILE, JSON.stringify(S0, null, 1));
const rows = [["sinyal_tarihi", "hisse", "kapanis", "ATR", "alis_emri", "piyasa20", "durum", "dolum_tarihi", "dolum_fiyati", ...R.CONFIGS.flatMap(C => [C.id + "_hedef", C.id + "_getiri", C.id + "_sonuc", C.id + "_piyasaya_gore"])]];
for (const s of sig.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.c < b.c ? -1 : 1)) { const o = s.o || {};
  rows.push([s.date, s.c, s.ref, s.A, s.buy, s.m20, o.status || "", o.fillD || "", o.B || "", ...R.CONFIGS.flatMap(C => { const x = o.cfg && o.cfg[C.id] || {}; return [x.tg ?? "", x.ret ?? "", x.how ?? "", x.ex ?? ""]; })]); }
fs.writeFileSync(CSV, rows.map(r => r.join(",")).join("\n") + "\n");
console.log(`gölge takip ${R.RULES_VERSION}: son mum ${lastDate} · piyasa20 ${mk[lastDate] != null ? (mk[lastDate] * 100).toFixed(2) + "%" : "-"} · yeni sinyal ${added} · toplam ${sig.length} · dolan ${summary.filled}`);
