"""Açılış Öncesi Fırsat için 5 yıllık günlük OHLC indirir (site data/ klasörüne yazmaz). Kullanım: python scripts/premarket_fetch.py HEDEF_KLASOR"""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
import update as U
from concurrent.futures import ThreadPoolExecutor
out = sys.argv[1]; os.makedirs(out, exist_ok=True)
codes = list(json.load(open(os.path.join(os.path.dirname(__file__), "..", "data", "tickers.json"))))
def one(c):
    r = U.get(f"https://query1.finance.yahoo.com/v8/finance/chart/{c}.IS", {"range": "5y", "interval": "1d"})
    if not r: return c, None
    try:
        res = r.json()["chart"]["result"][0]; ts = res.get("timestamp") or []; q = res["indicators"]["quote"][0]
        rows = [x for x in zip(ts, q["open"], q["high"], q["low"], q["close"], q["volume"]) if None not in x[1:5]]
        return c, ({k: [x[i] for x in rows] for i, k in enumerate("tohlcv")} if rows else None)
    except Exception: return c, None
ok = 0
with ThreadPoolExecutor(8) as ex:
    for c, h in ex.map(one, codes):
        if h: json.dump(h, open(os.path.join(out, c + ".json"), "w")); ok += 1
print(f"açılış öncesi veri: {ok}/{len(codes)} hisse")
if ok < len(codes) * 0.6: sys.exit(1)
