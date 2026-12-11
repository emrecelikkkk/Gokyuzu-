// Saf (DOM'dan bağımsız) hesaplama yardımcıları — testlerle doğrulanır.
// ==== PURE:BEGIN ====
    function escHtml(s) {
      return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    }
    // Standart atmosfer yüzey basıncı (hPa) — yükseklik (m) için beklenen değer
    function stdSurfacePressure(h) {
      return 1013.25 * Math.pow(1 - 2.25577e-5 * h, 5.25588);
    }
    // Yüzey basıncı anomalisi ile sinoptik etiket (MSL yerine istasyon basıncı kullanılır)
    function classifySurfacePressure(surfHpa, elevM) {
      const anomaly = +(surfHpa - stdSurfacePressure(elevM)).toFixed(1);
      const label = anomaly <= -6 ? "Alçak Basınç" : anomaly >= 6 ? "Yüksek Basınç" : "Normal Basınç";
      return { anomaly, label };
    }
    // Saat/gün biçimlendirme — konumun kendi saat diliminde (tarayıcı saatinden bağımsız)
    function fmtTime(ms, tz) {
      return new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone: tz || undefined }).format(new Date(ms));
    }
    function fmtDay(v, tz) {
      if (typeof v === "number") {
        return new Date(v * 1000).toLocaleDateString("tr-TR", { weekday: "short", day: "numeric", month: "short", timeZone: tz || undefined });
      }
      // "YYYY-MM-DD" biçimi: öğlen olarak yorumla ki gün kayması olmasın
      return new Date(String(v) + "T12:00:00").toLocaleDateString("tr-TR", { weekday: "short", day: "numeric", month: "short" });
    }
    // Sonraki `hours` saatin yağış özeti (saatlik veriden, günlük toplam değil)
    function nearTermSummary(precArr, probArr, startIdx, hours = 2, threshold = 40) {
      const idx = Array.from({ length: hours }, (_, k) => startIdx + k).filter(i => i < precArr.length);
      if (!idx.length) return null;
      const probs = idx.map(i => Number(probArr[i] ?? 0));
      const precs = idx.map(i => Number(precArr[i] ?? 0));
      const sum = +precs.reduce((a, b) => a + b, 0).toFixed(1);
      const maxProb = Math.round(Math.max(...probs));
      const onset = probs.findIndex(p => p >= threshold); // -1: yok, 0: ilk saat, k: k saat sonra
      return { sum, maxProb, onset, hours, threshold };
    }
    function describeNearTerm(s) {
      if (!s) return "Sonraki saatler için veri yok";
      if (s.onset === 0) return `Yağış bekleniyor (olasılık %${s.maxProb}, ${s.sum} mm / ${s.hours} sa)`;
      if (s.onset > 0) return `${s.onset} saat sonra yağış olasılığı %${s.threshold} üzerine çıkıyor (${s.sum} mm / ${s.hours} sa)`;
      return `Sonraki ${s.hours} saatte belirgin yağış beklenmiyor (en yüksek olasılık %${s.maxProb})`;
    }
    // Kar fazı uyarısı: izoterm nokta rakımının üstünde mi altında mı, yöne göre mesaj
    function snowPhaseMessage(freezingM, elevM, tempC) {
      const d = freezingM - elevM;
      if (d < 0) return `🌨️ Kar Yağışı Uyarısı: 0°C izotermi (${freezingM} m) nokta rakımının (${elevM} m) ${-d} m altında; yağış kar olarak düşmesi beklenir.`;
      return `🌨️ Yağış Fazı Uyarısı: Sıcaklık ${tempC}°C olsa da 0°C izotermi (${freezingM} m) nokta rakımının (${elevM} m) yalnızca ${d} m üzerinde! Sulu kar / kar geçişi riski var.`;
    }
    // ==== PURE:END ====

// ---- Ensemble (topluluk) yardımcıları ----
// Open-Meteo ensemble yanıtında üyeler "<değişken>_memberNN" anahtarlarıyla gelir.
function memberKeys(hourly, varName) {
  const re = new RegExp("^" + varName + "_member\\d+$");
  return Object.keys(hourly || {}).filter(k => re.test(k)).sort();
}
// Ensemble zaman serisini ANA tahminin zaman ekseniyle eşler (saat kayması olmasın diye zaman damgasıyla)
function alignEnsemble(ensHourly, varName, mainTimes) {
  if (!ensHourly || !ensHourly.time) return [];
  const pos = new Map(ensHourly.time.map((t, i) => [t, i]));
  return memberKeys(ensHourly, varName).map(k => {
    const src = ensHourly[k];
    return mainTimes.map(t => {
      const i = pos.get(t);
      return i === undefined || src[i] == null ? NaN : Number(src[i]);
    });
  });
}
// Sonraki `hours` saatte, toplam yağışı >= eşik olan üye oranı (%)
function ensembleRainProb(alignedPrecMembers, startIdx, hours = 2, thresholdMm = 0.2) {
  if (!alignedPrecMembers.length) return null;
  let wet = 0;
  for (const m of alignedPrecMembers) {
    let sum = 0;
    for (let k = 0; k < hours; k++) {
      const v = m[startIdx + k];
      if (Number.isFinite(v)) sum += v;
    }
    if (sum >= thresholdMm) wet++;
  }
  return Math.round((wet / alignedPrecMembers.length) * 100);
}

// ---- Yükseklik (lapse rate) düzeltmesi ----
// Model yüzeyi ile GPS rakımı arasındaki fark 150 m'den büyükse uygulanır. Kuru adyabatik -6.5 °C/km.
// Not: Kış inversiyonlarında bu yaklaşım hataya açıktır; bu yüzden yalnızca büyük farklarda devreye girer.
function lapseDelta(altDiffM) {
  if (Math.abs(altDiffM) < 150) return 0;
  return +((-6.5 * altDiffM) / 1000).toFixed(1);
}

// ---- Hava kalitesi (Open-Meteo european_aqi, 0-20 İyi … 100+ Çok Kötü) ----
function aqiCategory(aqi) {
  if (!Number.isFinite(aqi)) return { label: "Veri yok", cls: "badge-warn" };
  if (aqi <= 20) return { label: "İyi", cls: "badge-good" };
  if (aqi <= 40) return { label: "Makul", cls: "badge-good" };
  if (aqi <= 60) return { label: "Orta", cls: "badge-warn" };
  if (aqi <= 80) return { label: "Kötü", cls: "badge-bad" };
  if (aqi <= 100) return { label: "Çok Kötü", cls: "badge-bad" };
  return { label: "Aşırı Kötü", cls: "badge-bad" };
}

// ---- Güneş doğuş/batışı (astronomik hesap, NOAA/Alman Almanak yaklaşımı) ----
// lat: enlem (°, kuzey +), lon: boylam (°, doğu +), dayMs: hedef günün UTC öğlen anı (ms).
// Dönüş: { rise, set } (ms, UTC) veya kutup gündüzü/gecesinde null.
function sunTimesUTC(lat, lon, dayMs) {
  const rad = d => d * Math.PI / 180;
  const deg = r => r * 180 / Math.PI;
  const jd = dayMs / 86400000 + 2440587.5;
  const n = Math.round(jd - 2451545.0 + 0.0008);     // gün sayısı (J2000'den)
  const js = n - lon / 360;                           // ortalama güneş öğlesi (doğu boylamda öğle daha erken)
  const M = (357.5291 + 0.98560028 * js) % 360;       // ortalama anomali (°)
  const C = 1.9148 * Math.sin(rad(M)) + 0.02 * Math.sin(rad(2 * M)) + 0.0003 * Math.sin(rad(3 * M));
  const lambda = (M + C + 180 + 102.9372) % 360;      // ekliptik boylam (°)
  const jt = 2451545.0 + js + 0.0053 * Math.sin(rad(M)) - 0.0069 * Math.sin(rad(2 * lambda)); // öğle (JD)
  const sinDec = Math.sin(rad(lambda)) * Math.sin(rad(23.4397));
  const dec = Math.asin(sinDec);
  // -0.833°: güneş yarıçapı + atmosferik kırılma
  const cosW = (Math.sin(rad(-0.833)) - Math.sin(rad(lat)) * sinDec) / (Math.cos(rad(lat)) * Math.cos(dec));
  if (cosW > 1 || cosW < -1) return null;             // kutup gündüzü / gecesi
  const w = deg(Math.acos(cosW));
  const toMs = j => (j - 2440587.5) * 86400000;
  return { rise: toMs(jt - w / 360), set: toMs(jt + w / 360) };
}

// ---- Yağış durumu değişim uyarısı ----
// Yağış "yakında" sayılır: sonraki 2 saatte saatlik olasılık eşiği aşılırsa VEYA topluluk oranı eşiği aşarsa.
function rainSoonFlag(nearSummary, toplulukPct, threshold = 40) {
  const hourly = !!(nearSummary && nearSummary.onset >= 0);
  const ens = toplulukPct != null && toplulukPct >= threshold;
  return hourly || ens;
}
// Önceki durum ("1"/"0"/null) ile şimdiki durumu karşılaştırır.
// null: bildirim yok (ilk kayıt ya da değişiklik yok), "start": yağış geldi, "stop": yağış beklenmiyor.
function rainChangeEvent(prevFlag, nowRain) {
  if (prevFlag == null) return null;
  const prev = prevFlag === "1";
  if (prev === !!nowRain) return null;
  return nowRain ? "start" : "stop";
}

// Histerezisli yağış durumu: açmak için eşik (on), kapatmak için daha düşük eşik (off).
// Eşik çevresinde gidip gelen tahmin, her ölçümde uyarı üretmesin diye.
function rainSoonHyst(wasOn, nearSummary, toplulukPct, on = 40, off = 25) {
  const hourlyOn = !!(nearSummary && nearSummary.onset >= 0);
  const ens = toplulukPct;
  if (wasOn) return hourlyOn || (ens != null && ens >= off);
  return hourlyOn || (ens != null && ens >= on);
}

// ---- Özgün hava teması (WMO kodundan) ----
// Renkler ve animasyonlar bu projeye aittir. Hiçbir dış tasarım veya görsel kullanılmaz.
const TEMALAR = {
  clear_day:   { top: "#2f6fb0", bottom: "#0b1628", fx: null },
  clear_night: { top: "#0d1b3a", bottom: "#050a16", fx: "stars" },
  cloudy:      { top: "#3b4a5f", bottom: "#0b1628", fx: null },
  fog:         { top: "#4a5563", bottom: "#111826", fx: null },
  rain:        { top: "#1f3550", bottom: "#070d1a", fx: "rain" },
  snow:        { top: "#5d8fb8", bottom: "#132338", fx: "snow" },
  storm:       { top: "#1a1f2e", bottom: "#05070d", fx: "rain" },
};
function themeFor(code, isDay) {
  const c = Number(code);
  if (!Number.isFinite(c)) return "cloudy";
  if (c === 0 || c === 1) return isDay ? "clear_day" : "clear_night";
  if (c === 2 || c === 3) return "cloudy";
  if (c === 45 || c === 48) return "fog";
  if ([71, 73, 75, 77, 85, 86].includes(c)) return "snow";
  if (c >= 95) return "storm";
  if (c >= 51) return "rain";
  return "cloudy";
}

// ---- Yatay görüş sınıflandırması ----
// Girdi: görüş mesafesi (metre) ya da null/NaN (veri yok).
// Eşikler: <1 km yoğun sis, 1-5 km puslu, >=5 km açık. Veri yoksa "none" (açık varsayılmaz).
function visibilityClass(visM) {
  const v = Number(visM);
  if (visM == null || !Number.isFinite(v)) return "none";
  if (v < 1000) return "fog";
  if (v < 5000) return "mist";
  return "open";
}
