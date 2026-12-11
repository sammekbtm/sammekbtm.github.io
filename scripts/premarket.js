// Açılış Öncesi Fırsat: her işlem günü seans öncesi (08:30 TR ve sonrası ilk çalışma) sıfırdan hesaplanır, gün boyu sabit kalır.
// Seans içi çalışmalar sadece durumu (alış oldu mu, hedef görüldü mü) günceller. Kurallar ve kalibrasyon: premarket-calib.json
const fs = require("fs"), path = require("path"), { execFileSync } = require("child_process");
const PM = require("./premarket-model.js"), CAL = require("./premarket-calib.json");
const ROOT = path.join(__dirname, ".."), OUT = path.join(ROOT, "data", "premarket.json"), STATE = path.join(ROOT, "data", "lv", "_pm_state.json");
const TMP = process.env.PM_DIR || "/tmp/pm_h", POOL = 30, AMOUNT = 10000, MIN_TL = 20;
const nowS = Date.now() / 1000, isoTR = t => new Date((t + 10800) * 1000).toISOString(), today = isoTR(nowS).slice(0, 10), hm = isoTR(nowS).slice(11, 16);
const wd = d => new Date(d + "T12:00:00Z").getUTCDay();
const nextWd = d => { let t = new Date(d + "T12:00:00Z"); do t = new Date(+t + 864e5); while ([0, 6].includes(t.getUTCDay())); return t.toISOString().slice(0, 10); };
const isWd = ![0, 6].includes(wd(today));
const target = isWd && hm < "18:15" ? today : nextWd(today);
const final = target === today && hm >= "08:30";
const look = (t, x) => (t.find(b => b[0] === null || x <= b[0]) || t[t.length - 1])[1];
const r4 = x => +(+x).toFixed(4);
let state = null; try { state = JSON.parse(fs.readFileSync(STATE)); } catch (e) {}
const need = !state || state.for !== target || (state.preview && final) || process.env.PM_FORCE;
function compute() {
  execFileSync(process.env.PYTHON || "python3", [path.join(__dirname, "premarket_fetch.py"), TMP], { stdio: "inherit", timeout: 180000 });
  const S = PM.load(TMP);
  for (const c in S) { const s = S[c]; let n = s.d.length; while (n && s.d[n - 1] >= target) n--; for (const k of ["d", "o", "h", "l", "c", "v"]) s[k] = s[k].slice(0, n); if (n < 70) delete S[c]; }
  const M = PM.market(S); let lastBar = ""; for (const c in S) { const d = S[c].d[S[c].d.length - 1]; if (d > lastBar) lastBar = d; }
  const rows = [], cand = [];
  for (const c in S) { const s = S[c];
    for (let i = 60; i < s.c.length; i++) {
      const f = PM.featAt(s, i, M); if (!f || f.medTL < 5e6 || f.C < 1) continue;
      if (i === s.c.length - 1) { if (s.d[i] === lastBar) cand.push({ c, f }); continue; }
      const bar = { o: s.o[i + 1], h: s.h[i + 1], l: s.l[i + 1], c: s.c[i + 1] }; if (!(bar.h >= bar.l) || bar.o <= 0) continue;
      const r = PM.sim(bar, f.C, f.atr, CAL.plan.k, { m: CAL.plan.m }); if (!r) continue;
      rows.push({ x: f.x, fill: r.fill, hit: r.hit || 0, ret: r.ret || 0, gd: bar.o <= f.C - PM.tick(f.C) ? 1 : 0, g: bar.o / f.C - 1 });
    } }
  const sub = rows.length > 250000 ? rows.filter((_, i) => i % Math.ceil(rows.length / 250000) === 0) : rows, fl = sub.filter(r => r.fill);
  const X = sub.map(r => r.x), mF = PM.logit(X, sub.map(r => r.fill)), mE = PM.ridge(fl.map(r => r.x), fl.map(r => r.ret), 50), mH = PM.logit(fl.map(r => r.x), fl.map(r => r.hit)),
    mG = PM.logit(X, sub.map(r => r.gd)), mGr = PM.ridge(X, sub.map(r => r.g));
  const sc = cand.map(({ c, f }) => { const pf = mF.f(f.x), er = mE.f(f.x); return { c, f, pf, er, s: pf * er }; }).sort((a, b) => b.s - a.s).slice(0, POOL);
  const items = sc.map(({ c, f, pf, er }) => {
    const L = PM.fl(f.C * (1 - CAL.plan.k * f.atr)), T = PM.ce(L * (1 + CAL.plan.m * f.atr)), eg = look(CAL.cal.eg, mGr.f(f.x));
    return { c, C: r4(f.C), L: r4(L), T: r4(T), atr: r4(f.atr), pf: r4(look(CAL.cal.pf, pf)), er: r4(look(CAL.cal.er, er)), ph: r4(look(CAL.cal.ph, mH.f(f.x))),
      pg: r4(look(CAL.cal.pg, mG.f(f.x))), eg: r4(eg), O: r4(f.C * (1 + eg)) };
  }).filter(it => it.er > 0);
  console.log(`açılış öncesi: ${target} için ${items.length} aday · eğitim ${rows.length} satır · son mum ${lastBar}`);
  return { v: 1, for: target, preview: !final, at: today + " " + hm, atTs: Math.round(nowS), lastBar, items };
}
if (need) { try { state = compute(); fs.mkdirSync(path.dirname(STATE), { recursive: true }); fs.writeFileSync(STATE, JSON.stringify(state)); }
  catch (e) { console.error("açılış öncesi hesap başarısız:", e.message); } }
if (!state) process.exit(0);
// gün içi durum (seçimler değişmez)
let Q = {}; try { Q = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "quotes.json"))).q || {}; } catch (e) {}
const items = state.items.map(it => { const o = { ...it }; const q = Q[it.c];
  if (state.for === today && q && q.t && isoTR(q.t).slice(0, 10) === today && hm >= "10:00") {
    const filled = q.l < it.L || q.p <= it.L, seen = filled && q.h >= it.T;
    o.st = { k: seen ? "hedef" : filled ? "alindi" : "bekliyor", p: q.p, h: q.h, l: q.l, u: isoTR(q.t).slice(11, 16), end: hm >= "18:10" };
  } return o; });
fs.writeFileSync(OUT, JSON.stringify({ ...state, items, amount: AMOUNT, minTL: MIN_TL, prefTL: 50, plan: CAL.plan, bt: CAL.bt, upd: today + " " + hm }));
console.log(`açılış öncesi: ${state.for} listesi (${state.preview ? "önizleme" : "kesin"}) · ${items.length} aday yazıldı`);
