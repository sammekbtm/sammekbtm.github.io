// Ucuz + uzun vadeli + yakın kazanç listesi ve bülten backtesti.
"use strict";
const VM = require("../varant-model.js");
const fs = require("fs");
const path = require("path");
const RULE = VM.RULE;

function sentence(buy, date, tgt) {
  const trp = x => Number(x).toLocaleString("tr-TR", {minimumFractionDigits: x < 1 ? 2 : 2, maximumFractionDigits: x < 1 ? 4 : 2});
  return `${trp(buy)} TL'den al, ~${VM.formatDate(date)} civarı ${trp(tgt)} TL'den sat`;
}

function alignScore(call, L, nn) {
  const ns = nn ? nn.s : 0;
  const news = Math.max(0, Math.min(1, 0.5 + (call ? ns : -ns) / 4));
  let tech = 0.5;
  if (L && L.reg) {
    if (/up|breakout/.test(L.reg)) tech = call ? 0.85 : 0.2;
    else if (/down/.test(L.reg)) tech = call ? 0.2 : 0.85;
  }
  return 0.5 * news + 0.5 * tech;
}

function planFor(w, ctx) {
  const today = ctx.today;
  if (!VM.passesCheapLong(w, today)) return null;
  const call = w.tp === "C";
  const U = ctx.up && ctx.up[w.u];
  const S = (U && U.S) || (ctx.S && ctx.S[w.u]);
  const hv = (U && U.hv) || (ctx.hv && ctx.hv[w.u]);
  const mu0 = (U && U.mu) || (ctx.mu && ctx.mu[w.u]);
  if (!(S > 0 && hv > 0 && mu0 != null)) return null;
  const mid = VM.midPx(w);
  const rawPx = (w.p > 0) ? w.p : mid;
  if (!(rawPx >= RULE.minPx && rawPx <= RULE.maxPx)) return null;
  const T = Math.max(0, VM.dteOn(today, w.x)) / 365.25;
  let sig = w.sg;
  if (!(sig > 0) && mid > 0 && w.k > 0 && w.cr > 0 && T > 0) {
    sig = VM.ivSolve(mid / w.cr, S, w.k, T, 0, call);
  }
  if (!(sig > 0)) sig = hv;
  const buy = VM.rt(rawPx);
  if (!(buy > 0)) return null;
  const stop = (w.st != null && w.st < buy) ? w.st : null;
  const L = ctx.lv && ctx.lv[w.u];
  const nn = ctx.nn && ctx.nn[w.u];
  const tr = VM.trendFromCloses(ctx.closes && ctx.closes[w.u]) || {};
  const trend = (U && U.trend != null) ? U.trend : tr.trend;
  const res = (L && L.t1 && L.t1.p) || (U && U.res != null ? U.res : tr.res);
  const reg = (L && L.reg) || (U && U.reg) || tr.reg;
  const pl = VM.bestPlan({
    buy, stop, S, K: w.k, cr: w.cr, call, sig, mu: mu0, hv,
    today, exp: w.x,
    extras: [w.t1, w.t2].filter(x => x > 0),
    reg, news: nn ? nn.s : 0, trend, res
  });
  if (!pl || !(pl.ev > 0)) return null;
  // Güven > %50: yuvarlanmış yüzde en az 51; hedefe zaten ulaşılmış (ph≈1, d=0) elenir.
  if (!(pl.p > 0.5) || Math.round(pl.p * 100) < 51) return null;
  if (pl.p >= 0.999 || pl.d === 0) return null;
  const align = alignScore(call, L, nn);
  const sc = VM.rankScore(pl, Object.assign({}, w, {buy, dte: w.dte != null ? w.dte : VM.dteOn(today, w.x)}), align);
  return {buy, stop, pl, sc, align, sig, mid};
}

function pickList(items, ctx) {
  const cands = [];
  for (const w of items) {
    const got = planFor(w, ctx);
    if (!got) continue;
    cands.push({w, got});
  }
  cands.sort((a, b) => b.got.pl.p - a.got.pl.p || b.got.pl.ev - a.got.pl.ev);
  const out = [], perU = {};
  for (const row of cands) {
    const u = row.w.u;
    perU[u] = (perU[u] || 0) + 1;
    if (perU[u] > RULE.maxPerU) continue;
    const {buy, stop, pl, sc, sig, mid} = row.got;
    const w = row.w;
    const dte = w.dte != null ? w.dte : VM.dteOn(ctx.today, w.x);
    const rec = sentence(buy, pl.date, pl.tgt);
    out.push({
      c: w.c, u: w.u, tp: w.tp, x: w.x, k: w.k, cr: w.cr, iss: w.iss,
      p: w.p, b: w.b, a: w.a, tv: w.tv, dte,
      buy, t1: pl.tgt, t2: w.t2, st: stop, sg: +(+sig).toFixed(4),
      tgt: pl.tgt, etaD: pl.d, etaDt: pl.date, ph: pl.p, ev: +pl.ev.toFixed(4),
      pot: +(pl.pot * 100).toFixed(1),
      rec, act: "al", sc: +sc.toFixed(1), hard: pl.hard ? 1 : 0
    });
    if (out.length >= RULE.maxList) break;
  }
  return {list: out, nCand: cands.length};
}

function loadCache(dir) {
  if (!fs.existsSync(dir)) return [];
  const files = fs.readdirSync(dir).filter(f => /^\d{8}\.json$/.test(f)).sort();
  const days = [];
  for (const f of files) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
      if (j && j.date && Array.isArray(j.items) && j.items.length) days.push(j);
    } catch { /* atla */ }
  }
  return days;
}

function runBacktest(dir, histRows, opts) {
  opts = opts || {};
  const days = loadCache(dir);
  const horizon = RULE.horizon;
  if (days.length < horizon + 10) {
    return {ok: false, why: "yetersiz bülten geçmişi (" + days.length + " gün); gösterilen olasılıklar model tahminidir."};
  }
  // son 60 işlem gününü kullan (daha eskiyi alma)
  const use = days.slice(-60);
  const pxMap = {};
  for (const day of use) {
    const m = {};
    for (const it of day.items) {
      const px = VM.midPx(it);
      if (px > 0) m[it.c] = px;
    }
    pxMap[day.date] = m;
  }
  const dates = use.map(d => d.date);
  let nPicks = 0, nHit = 0, daySum = 0, nDays = 0, nMiss = 0;
  const end = dates.length - horizon;
  for (let i = 0; i < end; i++) {
    const today = dates[i];
    const up = {}, closes = {};
    const unders = new Set(use[i].items.map(x => x.u));
    for (const u of unders) {
      const rows = histRows[u];
      if (!rows) continue;
      const c = [];
      for (const r of rows) if (r.d <= today) c.push(r.c);
      const st = VM.statsFromCloses(c);
      if (!st || !(c[c.length - 1] > 0)) continue;
      const tr = VM.trendFromCloses(c);
      up[u] = {S: c[c.length - 1], mu: st.mu, hv: st.hv, trend: tr.trend, res: tr.res};
      closes[u] = c;
    }
    const items = use[i].items.map(w => Object.assign({dte: VM.dteOn(today, w.x)}, w));
    const {list} = pickList(items, {today, up, closes, lv: {}, nn: {}});
    if (!list.length) continue;
    nDays++;
    for (const it of list) {
      nPicks++;
      let hit = false, took = null;
      for (let k = 1; k <= horizon; k++) {
        const px = pxMap[dates[i + k]] && pxMap[dates[i + k]][it.c];
        if (!(px > 0)) continue;
        if (px >= it.tgt) { hit = true; took = k; break; }
      }
      if (hit) { nHit++; daySum += took; }
      else nMiss++;
    }
  }
  if (!nPicks) return {ok: false, why: "geçmiş bültenlerde kurala uyan aday bulunamadı; gösterilen olasılıklar model tahminidir."};
  const pct = nHit / nPicks * 100;
  const avg = nHit ? daySum / nHit : null;
  return {
    ok: true,
    nDays, nPicks, nHit, nMiss,
    pct: +pct.toFixed(1),
    avgDays: avg != null ? +avg.toFixed(1) : null,
    horizon,
    from: dates[0],
    to: dates[dates.length - 1],
    nBulletins: use.length,
    rule: `vade≥${RULE.minDte}g, fiyat ${RULE.minPx}–${RULE.maxPx} TL, ufuk ${horizon} işlem günü, Güven>%50, hedef +%15–%100`
  };
}

module.exports = {pickList, planFor, runBacktest, loadCache, sentence, RULE};
