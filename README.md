# Çoklu Model Hava & Radar Analizi

ECMWF, GFS ve ICON modellerini yan yana gösteren, topluluk (ensemble) sıcaklık eğrisi, radar ve uydu görüntüleri içeren statik bir web uygulaması. Derleme adımı yoktur; doğrudan GitHub Pages üzerinde çalışır.

## Özellikler

- **Sıcaklık topluluk eğrisi:** ECMWF ensemble üyeleri (spaghetti) ve ana tahmin
- **Sonraki 2 saat:** saatlik yağış zamanlaması ve topluluk yağış oranı
- **Yağış ne zaman geliyor?:** ECMWF, ICON ve GFS'in gün gün oyu; yarısından çoğu en az 0,5 mm derse gün yağışlı sayılır. Gün isabeti henüz ölçülmedi
- **Yükseklik düzeltmesi:** GPS rakımı ile model rakımı farkına göre (−6.5 °C/km), tüm değerlerde tutarlı
- **Kar/yağmur fazı:** 0°C izotermi ile nokta rakımı karşılaştırması, kar üstü yağmur uyarısı
- **Karma sıcaklık:** başlangıçta %30 ECMWF + %70 ICON; Doğruluk deposunun haftalık Türkiye ölçümü (`results/turkiye.json`) payları kendiliğinden günceller, ulaşılamazsa uygulama aynen çalışır (ilk seçim: Türkiye'deki 50 havalimanının 45 günlük ölçümüyle seçildi: `tests/turkiye.html`)
- **İstasyon düzeltmesi (`istasyon.js`):** En yakın havalimanının (40 km içinde) son ölçümü ilk saatleri düzeltir. 4 km içindeyse modellerin sapması da öğrenilir; geçmiş sınamada işe yaramıyorsa kendiliğinden kapanır
- **Yedek kaynak:** Open-Meteo yanıt vermezse cihazdaki son tahmin ya da MET Norway
- **Yağış saati:** Open-Meteo'nun "önceki saat" damgası gösterilen saate hizalanır
- **Basınç:** istasyon basıncının model yüksekliğine göre standart atmosferden sapması
- **Hava kalitesi:** Open-Meteo European AQI
- **Radar ve uydu:** RainViewer, 10 dakikada bir yenilenir
- **PWA:** Service Worker ile uygulama kabuğu önbelleği (canlı veri önbelleğe alınmaz)

## Yerel çalıştırma

Service Worker yalnızca `https://` veya `localhost` üzerinde çalışır:

```bash
python3 -m http.server 8000
# http://localhost:8000 adresini açın
```

## Testler

```bash
npm install
npm test
```

- `tests/unit.test.js`: `core.js` içindeki saf hesaplama fonksiyonları (DOM gerekmez)
- `tests/e2e.test.js`: gerçek Chromium ile uçtan uca; dış API'ler taklit edilir, tarayıcı saat dilimi ile konum saat dilimi bilerek farklı tutulur

## Veri kaynakları ve atıf

- Hava verisi: [Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0). Ücretsiz katman yalnızca kişisel/ticari olmayan kullanım içindir; ticari yayında Open-Meteo API anahtarlı planı gerekir.
- Harita karoları: © OpenStreetMap katkıcıları. Yoğun trafik için kendi karo sağlayıcınızı kullanın.
- Radar: [RainViewer](https://www.rainviewer.com/)
- Yer adları: Nominatim (OpenStreetMap)

## Sınırlamalar

- **Arka plan bildirimi yok:** 2 saatlik bildirimler yalnızca uygulama açıkken çalışır. Sekme kapalıyken bildirim için sunucu tarafı Web Push gerekir; bu depoda yoktur.
- **Resmi uyarılar:** Bu uygulama resmi değildir. Resmi uyarılar için [MGM](https://www.mgm.gov.tr/) kontrol edin.
- **Yağış henüz kalibre edilmedi:** 12–28 Aralık 2026 havalimanı raporlarında 6 saatlik 67 pencerenin yalnızca 11'i yağışlıydı; model seçimi için az. ICON 11 yağışın 9'unu yakaladı, 6 kez boşa yağış dedi, toplamı 37 mm verdi (ölçülen 19 mm)
- **Kalibre değil:** "Uyum İndeksi" sezgisel bir göstergedir, istatistiksel bir olasılık değildir.
- **Yükseklik düzeltmesi:** Kış inversiyonlarında kuru adyabatik yaklaşım hataya açıktır.
- 
