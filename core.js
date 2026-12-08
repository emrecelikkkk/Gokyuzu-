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
