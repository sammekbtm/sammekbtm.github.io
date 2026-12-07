# shadow-log — gölge (kağıt) takip kayıtları

Bu dal sitede yayınlanmaz. `.github/workflows/shadow.yml` her iş günü seans kapanışından sonra
dondurulmuş kırılım kurallarını (`scripts/shadow-rules.js`, sürüm `breakout-v1-2026-12-07`) çalıştırır ve sonuçları buraya yazar.

- `shadow/breakout-v1-2026-12-07.json` — tüm sinyaller (dondurulmuş girdiler), alış gerçekleşmesi, 4 ayarın sonucu, özet ve çalışma günlüğü
- `shadow/breakout-v1-2026-12-07.csv` — aynı kayıtların tablo hâli

Kurallar: düşüş kurulumu + kapanış 50 günlük ortalamanın üstünde + piyasa (hisselerin 20 günlük medyan getirisi) > 0.
Alış: sinyal günü tepesi + 1 fiyat adımı (3 iş günü içinde değerse). Zarar kes yok, en çok 10 iş günü, maliyet %0,2.
Ayarlar: A2 (alış+2 ATR), A1.5 (alış+1,5 ATR), P8 (+%8), P10 (+%10). Takip 07.12.2026 ve sonrası sinyalleri kapsar.
