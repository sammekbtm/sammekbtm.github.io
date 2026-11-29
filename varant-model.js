/* Varant kâr / tahmini satış zamanı modeli (tarayıcı + Node).
   Dayanak: GBM ilk geçiş; varant: Black-Scholes (zaman değer kaybı dahil).
   Tahmindir, garanti değildir; backtest / ispatlanmış kazanma oranı yoktur. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.VRMODEL = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const AY = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
  const TZ = "Europe/Istanbul";

  function cdf(x) {
    if (!isFinite(x)) return x > 0 ? 1 : 0;
    const a1 = 0.254829592, a2 = -0.284496736, a3 = 1.421413741, a4 = -1.453152027, a5 = 1.061405429, p = 0.3275911;
    const s = x < 0 ? -1 : 1, z = Math.abs(x) / Math.SQRT2, t = 1 / (1 + p * z);
    const y = 1 - ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t * Math.exp(-z * z);
    return 0.5 * (1 + s * y);
  }
  function tickSize(p) {
    return p < 20 ? 0.01 : p < 50 ? 0.02 : p < 100 ? 0.05 : p < 250 ? 0.1 : p < 500 ? 0.25 : p < 1000 ? 0.5 : p < 2500 ? 1 : 2.5;
  }
  function rt(x, mode) {
    const t = tickSize(x), f = mode === "down" ? Math.floor : mode === "up" ? Math.ceil : Math.round;
    return +(f(x / t + 1e-9) * t).toFixed(2);
  }
  function bs(S, K, T, r, sig, call) {
    if (!(S > 0 && K > 0 && sig >= 0)) return null;
    if (T <= 1 / 365 / 4) return Math.max(0, call ? S - K : K - S);
    const a = Math.max(1e-8, sig * Math.sqrt(T));
    const d1 = (Math.log(S / K) + (r + 0.5 * sig * sig) * T) / a, d2 = d1 - a;
    const df = Math.exp(-r * T);
    return call ? S * cdf(d1) - K * df * cdf(d2) : K * df * cdf(-d2) - S * cdf(-d1);
  }
  function wp(S, K, T, r, sig, call, cr) {
    const v = bs(S, K, T, r, sig, call);
    if (v == null || cr == null) return null;
    const x = v * cr;
    return x > 0 ? rt(x) : 0;
  }

  function atTR(iso, hms) {
    return new Date(iso + "T" + (hms || "12:00:00") + "+03:00");
  }
  function isoTR(d) {
    return d.toLocaleDateString("en-CA", {timeZone: TZ});
  }
  function formatDate(iso) {
    if (!iso) return "—";
    const [y, m, d] = iso.split("-").map(Number);
    return d + " " + AY[m - 1] + " " + y;
  }
  function addTradingDays(fromIso, n) {
    if (!(n > 0)) return fromIso;
    let d = atTR(fromIso), added = 0;
    d.setDate(d.getDate() + 1);
    for (let i = 0; i < 800; i++) {
      const w = d.getDay();
      if (w !== 0 && w !== 6) {
        added++;
        if (added >= n) return isoTR(d);
      }
      d.setDate(d.getDate() + 1);
    }
    return isoTR(d);
  }
  function tradingDaysLeft(fromIso, expIso) {
    if (!fromIso || !expIso || expIso <= fromIso) return 0;
    let d = atTR(fromIso), n = 0;
    const end = atTR(expIso);
    d.setDate(d.getDate() + 1);
    for (let i = 0; i < 800 && d <= end; i++) {
      const w = d.getDay();
      if (w !== 0 && w !== 6) n++;
      d.setDate(d.getDate() + 1);
    }
    return n;
  }
  function yearsLeft(fromIso, expIso) {
    const a = atTR(fromIso, "00:00:00").getTime(), b = atTR(expIso, "00:00:00").getTime();
    return Math.max(0, (b - a) / 86400000 / 365.25);
  }

  function statsFromCloses(c) {
    if (!c || c.length < 20) return null;
    const rets = [];
    for (let i = Math.max(1, c.length - 60); i < c.length; i++) {
      if (c[i] > 0 && c[i - 1] > 0) rets.push(Math.log(c[i] / c[i - 1]));
    }
    if (rets.length < 15) return null;
    const m = rets.reduce((s, x) => s + x, 0) / rets.length;
    const v = rets.reduce((s, x) => s + (x - m) * (x - m), 0) / (rets.length - 1);
    const hv = Math.sqrt(Math.max(1e-10, v) * 252);
    let mu = (m * 252) * (rets.length / (rets.length + 30));
    const cap = Math.max(0.05, 2 * hv);
    if (mu > cap) mu = cap;
    if (mu < -cap) mu = -cap;
    return {mu: mu, hv: hv, n: rets.length};
  }

  // GBM ilk geçiş: P(τ_H ≤ t), t yıl. Vol = tarihsel σ, eğilim = yıllık drift μ.
  function hitProb(S, H, mu, sig, tYears) {
    if (!(S > 0 && H > 0 && sig > 0)) return null;
    if (!(tYears > 0)) return Math.abs(Math.log(H / S)) < 1e-12 ? 1 : 0;
    const b = Math.log(H / S);
    if (Math.abs(b) < 1e-12) return 1;
    const nu = mu - 0.5 * sig * sig;
    const side = b > 0 ? 1 : -1;
    const bAbs = Math.abs(b), nuEff = nu * side;
    const sigt = sig * Math.sqrt(tYears);
    const ex = Math.exp(Math.max(-80, Math.min(80, 2 * nuEff * bAbs / (sig * sig))));
    const p = cdf((-bAbs + nuEff * tYears) / sigt) + ex * cdf((-bAbs - nuEff * tYears) / sigt);
    return Math.max(0, Math.min(1, p));
  }

  function invertS(targetWp, K, T, r, sig, call, cr, guess) {
    if (!(targetWp > 0 && cr > 0 && K > 0 && sig >= 0)) return null;
    const y = targetWp / cr;
    const f = S => bs(S, K, T, r, sig, call);
    let lo = Math.max(0.01, (guess || K) * 0.2), hi = Math.max(K * 1.2, (guess || K) * 4);
    const maxS = K * 20, minS = K * 0.02;
    if (call) {
      for (let k = 0; k < 12 && hi <= maxS && (f(hi) == null || f(hi) < y); k++) hi = Math.min(maxS, hi * 1.5);
      if (f(hi) == null || f(hi) < y) return null;
      for (let k = 0; k < 8 && lo >= minS && f(lo) > y; k++) lo = Math.max(minS, lo * 0.7);
      for (let i = 0; i < 50; i++) {
        const mid = (lo + hi) / 2, p = f(mid);
        if (p == null) break;
        if (p < y) lo = mid; else hi = mid;
      }
    } else {
      for (let k = 0; k < 12 && lo >= minS && (f(lo) == null || f(lo) < y); k++) lo = Math.max(minS, lo * 0.6);
      if (f(lo) == null || f(lo) < y) return null;
      for (let k = 0; k < 8 && hi <= maxS && f(hi) > y; k++) hi = Math.min(maxS, hi * 1.4);
      for (let i = 0; i < 50; i++) {
        const mid = (lo + hi) / 2, p = f(mid);
        if (p == null) break;
        if (p > y) lo = mid; else hi = mid;
      }
    }
    return (lo + hi) / 2;
  }

  // Hedef varant fiyatına ulaşmak için tutarlı ufuk: her işlem günü t için
  // kalan vadede P TL üreten dayanak S*(t) bulunur, P(ilk geçiş ≤ t) hesaplanır.
  // t̂ = P≥%50 olan en kısa süre; yoksa en yüksek olasılıklı gün + 'zor' uyarısı.
  function etaToPrice(o) {
    const P = o.P, S = o.S, K = o.K, cr = o.cr, call = !!o.call;
    const sig = o.sig, mu = o.mu, hv = o.hv, today = o.today, exp = o.exp, r = o.r || 0;
    if (!(P > 0 && S > 0 && K > 0 && cr > 0 && sig > 0 && hv > 0 && today && exp)) return null;
    if (exp <= today) return {now: false, hard: true, expired: true, d: 0, date: exp, px: null, ph: null, pe: null, hs: null};
    const T0 = yearsLeft(today, exp);
    const nowPx = wp(S, K, T0, r, sig, call, cr);
    if (nowPx != null && P <= nowPx) {
      return {now: true, hard: false, d: 0, date: today, px: nowPx, ph: 1, pe: 1, hs: S};
    }
    const rem = tradingDaysLeft(today, exp);
    if (rem <= 0) return {now: false, hard: true, expired: true, d: 0, date: exp, px: nowPx, ph: null, pe: null, hs: null};
    const rows = [];
    for (let td = 1; td <= rem; td++) {
      const date = addTradingDays(today, td);
      const Trem = yearsLeft(date, exp);
      const hs = invertS(P, K, Trem, r, sig, call, cr, S);
      if (hs == null || !(hs > 0)) continue;
      // already past the barrier today? (wrong-side / already there)
      if ((call && hs <= S) || (!call && hs >= S)) {
        rows.push({d: td, date, px: wp(S, K, Trem, r, sig, call, cr), ph: 1, hs: S, pe: 1});
        continue;
      }
      const tY = td / 252;
      const ph = hitProb(S, hs, mu, hv, tY);
      const px = wp(hs, K, Trem, r, sig, call, cr);
      if (ph == null) continue;
      rows.push({d: td, date, px: px, ph: ph, hs: hs, pe: null});
    }
    if (!rows.length) return null;
    const pe = rows.reduce((m, x) => Math.max(m, x.ph), 0);
    rows.forEach(x => { x.pe = pe; });
    const ok = rows.filter(x => x.ph >= 0.5);
    const pick = ok.length ? ok[0] : rows.reduce((a, b) => a.ph >= b.ph ? a : b);
    return {
      now: false,
      hard: pick.ph < 0.5,
      d: pick.d,
      date: pick.date,
      px: pick.px,
      ph: +pick.ph.toFixed(3),
      pe: +pe.toFixed(3),
      hs: +pick.hs.toFixed(4)
    };
  }

  return {
    cdf, tickSize, rt, bs, wp, hitProb, invertS, etaToPrice,
    statsFromCloses, addTradingDays, tradingDaysLeft, yearsLeft, formatDate, isoTR
  };
});
