// Açılış Öncesi Fırsat: özellikler, simülasyon ve küçük ML araçları (araştırma: walk-forward 2023-2026)
const tick = p => p < 20 ? 0.01 : p < 50 ? 0.02 : p < 100 ? 0.05 : p < 250 ? 0.1 : p < 500 ? 0.25 : p < 1000 ? 0.5 : p < 2500 ? 1 : 2.5;
const dkey = t => new Date((t + 10800) * 1000).toISOString().slice(0, 10);
const NF = 18;
function load(dir) {
  const S = {};
  for (const f of fs.readdirSync(dir)) if (f.endsWith(".json")) {
    const d = JSON.parse(fs.readFileSync(path.join(dir, f)));
    if (!d.t || d.t.length < 70) continue;
    S[f.slice(0, -5)] = { d: d.t.map(dkey), o: d.o, h: d.h, l: d.l, c: d.c, v: d.v.map(x => x || 0) };
  }
  return S;
}
function market(S) { // tarih -> medyan 1g ve 5g getiri
  const r1 = {}, r5 = {};
  for (const c in S) { const s = S[c]; for (let i = 5; i < s.c.length; i++) { (r1[s.d[i]] = r1[s.d[i]] || []).push(s.c[i] / s.c[i - 1] - 1); (r5[s.d[i]] = r5[s.d[i]] || []).push(s.c[i] / s.c[i - 5] - 1); } }
  const med = a => { a.sort((x, y) => x - y); return a[a.length >> 1]; };
  const M = {}; for (const k in r1) if (r1[k].length >= 50) M[k] = [med(r1[k]), med(r5[k])];
  return M;
}
// i: son bilinen gün (t). x: özellikler; ATR ve likidite de döner
function featAt(s, i, M) {
  if (i < 60) return null;
  const c = s.c, h = s.h, l = s.l, o = s.o, v = s.v, C = c[i];
  if (!(C > 0)) return null;
  let tr = 0; for (let j = i - 13; j <= i; j++) tr += Math.max(h[j], c[j - 1]) - Math.min(l[j], c[j - 1]);
  const atr = tr / 14 / C;
  let tlv = []; for (let j = i - 19; j <= i; j++) tlv.push(v[j] * c[j]); tlv.sort((a, b) => a - b); const medTL = tlv[10];
  let ma = 0; for (let j = i - 19; j <= i; j++) ma += c[j]; ma /= 20;
  let lo20 = Infinity, hi20 = -Infinity; for (let j = i - 19; j <= i; j++) { lo20 = Math.min(lo20, l[j]); hi20 = Math.max(hi20, h[j]); }
  let g = 0, gd = 0, up = 0, co = 0; for (let j = i - 19; j <= i; j++) { const gg = o[j] / c[j - 1] - 1; g += gg; gd += gg < -0.002 ? 1 : 0; up += h[j] / o[j] - 1; co += c[j] / o[j] - 1; }
  let gn = 0, ls = 0; for (let j = i - 13; j <= i; j++) { const d = c[j] - c[j - 1]; if (d > 0) gn += d; else ls -= d; }
  const rsi = ls === 0 ? 100 : 100 - 100 / (1 + gn / ls);
  let va = 0; for (let j = i - 20; j < i; j++) va += v[j]; va /= 20;
  const m = M[s.d[i]] || [0, 0];
  const r1 = C / c[i - 1] - 1;
  const dow = new Date(s.d[i] + "T12:00:00Z").getUTCDay(); // t günü; Cuma -> ertesi Pazartesi
  const x = [r1, C / c[i - 5] - 1, C / c[i - 20] - 1, h[i] > l[i] ? (C - l[i]) / (h[i] - l[i]) : 0.5, (C - ma) / (atr * C), atr,
    Math.log((v[i] + 1) / (va + 1)), m[0], m[1], g / 20, gd / 20, up / 20, co / 20, dow === 5 ? 1 : 0, r1 > 0.095 ? 1 : 0, rsi / 100,
    Math.log10(medTL + 1), (C - lo20) / (atr * C)];
  return { x, atr, medTL, C };
}

const fs = require("fs"), path = require("path");

const COST = 0.002;
const fl = (p) => { const t = tick(p); return Math.floor(p / t + 1e-9) * t; };
const ce = (p) => { const t = tick(p); return Math.ceil(p / t - 1e-9) * t; };
// bar: {o,h,l,c}; C önceki kapanış; k: alış ATR çarpanı; tg: {pc:1} veya {m}
function sim(bar, C, atr, k, tg) {
  const L = fl(C * (1 - k * atr));
  const T = tg.pc ? C : ce(L * (1 + tg.m * atr));
  if (T <= L) return null;
  const gapDown = bar.o < C;
  if (bar.o > L && !(bar.l < L)) return { fill: 0, gapDown, L, T }; // gün içinde: dokunma yetmez, altına inmeli
  let px, hit;
  if (bar.o <= L) { px = bar.o; hit = bar.h >= T; }      // açılışta doldu: gün tepesi açılıştan sonra
  else { px = L; hit = bar.c >= T; }                       // gün içinde doldu: sıra bilinmez -> temkinli
  const ret = (hit ? T : bar.c) / px - 1 - COST;
  return { fill: 1, hit: hit ? 1 : 0, ret, gapDown, L, T, px };
}

// küçük ML araçları: standardize, ridge lineer, lojistik (IRLS)
function solve(A, b) { const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < n; i++) { let p = i; for (let j = i + 1; j < n; j++) if (Math.abs(M[j][i]) > Math.abs(M[p][i])) p = j; [M[i], M[p]] = [M[p], M[i]];
    for (let j = i + 1; j < n; j++) { const f = M[j][i] / M[i][i]; for (let k = i; k <= n; k++) M[j][k] -= f * M[i][k]; } }
  const x = Array(n).fill(0); for (let i = n - 1; i >= 0; i--) { let s = M[i][n]; for (let k = i + 1; k < n; k++) s -= M[i][k] * x[k]; x[i] = s / M[i][i]; } return x; }
function stdz(X) { const d = X[0].length, mu = Array(d).fill(0), sd = Array(d).fill(0);
  for (const x of X) for (let j = 0; j < d; j++) mu[j] += x[j]; for (let j = 0; j < d; j++) mu[j] /= X.length;
  for (const x of X) for (let j = 0; j < d; j++) sd[j] += (x[j] - mu[j]) ** 2; for (let j = 0; j < d; j++) sd[j] = Math.sqrt(sd[j] / X.length) || 1;
  return { mu, sd }; }
const clip = v => v > 4 ? 4 : v < -4 ? -4 : v;
const tf = (x, s) => [1, ...x.map((v, j) => clip((v - s.mu[j]) / s.sd[j]))];
function ridge(X, y, lam = 10) { const s = stdz(X), d = X[0].length + 1, A = Array.from({ length: d }, () => Array(d).fill(0)), b = Array(d).fill(0);
  for (let i = 0; i < X.length; i++) { const z = tf(X[i], s); for (let a = 0; a < d; a++) { b[a] += z[a] * y[i]; for (let c = a; c < d; c++) A[a][c] += z[a] * z[c]; } }
  for (let a = 0; a < d; a++) { for (let c = 0; c < a; c++) A[a][c] = A[c][a]; if (a) A[a][a] += lam; }
  const w = solve(A, b); return { s, w, f: x => { const z = tf(x, s); let v = 0; for (let j = 0; j < d; j++) v += w[j] * z[j]; return v; } }; }
function logit(X, y, lam = 1, it = 8) { const s = stdz(X), d = X[0].length + 1, Z = X.map(x => tf(x, s)); let w = Array(d).fill(0);
  for (let t = 0; t < it; t++) { const A = Array.from({ length: d }, () => Array(d).fill(0)), g = Array(d).fill(0);
    for (let i = 0; i < Z.length; i++) { const z = Z[i]; let e = 0; for (let j = 0; j < d; j++) e += w[j] * z[j]; const p = 1 / (1 + Math.exp(-e)), q = p * (1 - p);
      for (let a = 0; a < d; a++) { g[a] += (y[i] - p) * z[a]; for (let c = a; c < d; c++) A[a][c] += q * z[a] * z[c]; } }
    for (let a = 0; a < d; a++) { for (let c = 0; c < a; c++) A[a][c] = A[c][a]; A[a][a] += lam; g[a] -= lam * w[a]; }
    const dw = solve(A, g); w = w.map((v, j) => v + dw[j]); }
  return { s, w, f: x => { const z = tf(x, s); let e = 0; for (let j = 0; j < d; j++) e += w[j] * z[j]; return 1 / (1 + Math.exp(-e)); } }; }

module.exports = { load, market, featAt, tick, NF, dkey, sim, COST, fl, ce, ridge, logit };
