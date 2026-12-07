"""Gölge takip için günlük mumları indirir (siteye ait data/ klasörüne dokunmaz). Kullanım: python scripts/shadow_fetch.py HEDEF_KLASOR"""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
import update as U
from concurrent.futures import ThreadPoolExecutor
out = sys.argv[1]; os.makedirs(out, exist_ok=True)
codes = list(json.load(open(os.path.join(os.path.dirname(__file__), "..", "data", "tickers.json"))))
def one(c):
    r = U.get(f"https://query1.finance.yahoo.com/v8/finance/chart/{c}.IS", {"range": "1y", "interval": "1d"})
    if not r: return c, None
    try:
        res = r.json()["chart"]["result"][0]; ts = res.get("timestamp") or []; q = res["indicators"]["quote"][0]
        rows = [(t, cl, v or 0, hi, lo) for t, cl, v, hi, lo in zip(ts, q["close"], q["volume"], q["high"], q["low"]) if cl is not None and hi is not None and lo is not None]
        return c, {"t": [x[0] for x in rows], "c": [x[1] for x in rows], "v": [x[2] for x in rows], "h": [x[3] for x in rows], "l": [x[4] for x in rows]} if rows else None
    except Exception: return c, None
ok = 0
with ThreadPoolExecutor(8) as ex:
    for c, h in ex.map(one, codes):
        if h: json.dump(h, open(os.path.join(out, c + ".json"), "w")); ok += 1
print(f"gölge veri: {ok}/{len(codes)} hisse")
if ok < len(codes) * 0.6: sys.exit(1)
