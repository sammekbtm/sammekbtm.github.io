// DONDURULMUŞ kurallar (07.12.2026): "50 günlük ort. üstü + piyasa yükselişte + kırılım alışı".
// Bu dosyadaki parametreler değiştirilmemelidir; değişirse yeni bir sürüm adıyla (RULES_VERSION) ayrı takip açılır.
"use strict";
const M = require("./rebound-model.js");
const RULES_VERSION = "breakout-v1-2026-12-07";
const COST = 0.002, FILL_DAYS = 3, HOLD = 10;
const CONFIGS = [
  {id: "A2", txt: "hedef alış + 2 ATR", tg: (B, A) => B + 2 * A},
  {id: "A1.5", txt: "hedef alış + 1,5 ATR", tg: (B, A) => B + 1.5 * A},
  {id: "P8", txt: "hedef alış + %8", tg: B => B * 1.08},
  {id: "P10", txt: "hedef alış + %10", tg: B => B * 1.10}];
const tick = p => p < 20 ? 0.01 : p < 50 ? 0.02 : p < 100 ? 0.05 : p < 250 ? 0.1 : p < 500 ? 0.25 : p < 1000 ? 0.5 : p < 2500 ? 1 : 2.5;
// piyasa rejimi: her tarihte hisselerin 20 günlük getirisinin medyanı
function market20(P) { const b = {}; for (const c in P.all) { const S = P.all[c]; for (let i = 20; i < S.n; i++) if (S.c[i] > 0 && S.c[i - 20] > 0) (b[S.d[i]] ||= []).push(S.c[i] / S.c[i - 20] - 1); }
  const mk = {}; for (const d in b) { const a = b[d].sort((x, y) => x - y); mk[d] = a[a.length >> 1]; } return mk; }
// i günü kapanışında sinyal var mı? (yalnızca i ve öncesi)
function signalAt(S, i, mk) {
  const F = M.features(S, i); if (!F || !M.isSetup(F)) return null;
  const ref = S.c[i]; let s50 = 0; for (let k = i - 49; k <= i; k++) s50 += S.c[k];
  if (!(ref > s50 / 50)) return null; const m20 = mk[S.d[i]]; if (!(m20 > 0)) return null;
  const A = F.x[12] / 100 * ref, buy = +(S.h[i] + tick(S.h[i])).toFixed(4);
  return {date: S.d[i], ref, A: +A.toFixed(4), buy, m20: +m20.toFixed(4), rsi: +F.x[4].toFixed(1)};
}
// sinyalin sonucu: bars = sinyal gününden SONRAKİ günlük mumlar [{d,h,l,c}]
function outcome(sig, bars) {
  let f = -1; for (let k = 0; k < Math.min(FILL_DAYS, bars.length); k++) if (bars[k].h >= sig.buy) { f = k; break; }
  if (f < 0) return {status: bars.length >= FILL_DAYS ? "dolmadı" : "alış bekleniyor"};
  const b = bars[f], B = b.l > sig.buy ? (b.h + b.l) / 2 : sig.buy, res = {status: "açık", fillD: b.d, B: +B.toFixed(4), cfg: {}};
  let allDone = true;
  for (const C of CONFIGS) { const tg = C.tg(B, sig.A); let r = null, how = null, d = null;
    for (let k = f + 1; k <= f + HOLD && k < bars.length; k++) if (bars[k].h >= tg) { r = tg / B - 1 - COST; how = "hedef"; d = bars[k].d; break; }
    if (r == null && bars.length > f + HOLD) { r = bars[f + HOLD].c / B - 1 - COST; how = "süre"; d = bars[f + HOLD].d; }
    if (r == null) allDone = false;
    res.cfg[C.id] = {tg: +tg.toFixed(4), ret: r == null ? null : +r.toFixed(5), how, d}; }
  if (allDone) res.status = "kapandı";
  return res;
}
module.exports = {RULES_VERSION, COST, FILL_DAYS, HOLD, CONFIGS, market20, signalAt, outcome};
