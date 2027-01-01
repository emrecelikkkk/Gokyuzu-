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
      const probVar = idx.some(i => probArr[i] != null); // yedek kaynakta olasılık yoktur: karar miktardan verilir
      const probs = idx.map(i => Number(probArr[i] ?? 0));
      const precs = idx.map(i => Number(precArr[i] ?? 0));
      const sum = +precs.reduce((a, b) => a + b, 0).toFixed(1);
      const maxProb = probVar ? Math.round(Math.max(...probs)) : null;
      const onset = probVar ? probs.findIndex(p => p >= threshold) : precs.findIndex(p => p >= 0.2); // -1: yok, 0: ilk saat, k: k saat sonra
      return { sum, maxProb, onset, hours, threshold };
    }
    function describeNearTerm(s) {
      if (!s) return "Sonraki saatler için veri yok";
      if (s.maxProb == null) return s.onset >= 0 ? `Yağış bekleniyor (${s.sum} mm / ${s.hours} sa)` : `Sonraki ${s.hours} saatte belirgin yağış beklenmiyor`;
      if (s.onset === 0) return `Yağış bekleniyor (olasılık %${s.maxProb}, ${s.sum} mm / ${s.hours} sa)`;
      if (s.onset > 0) return `${s.onset} saat sonra yağış olasılığı %${s.threshold} üzerine çıkıyor (${s.sum} mm / ${s.hours} sa)`;
      return `Sonraki ${s.hours} saatte belirgin yağış beklenmiyor (en yüksek olasılık %${s.maxProb})`;
    }
    // Kar fazı uyarısı: izoterm nokta rakımının üstünde mi altında mı, yöne göre mesaj
    function snowPhaseMessage(freezingM, elevM, tempC) {
      const d = freezingM - elevM;
      // İzoterm rakımın altındayken: yüzey donma eşiğindeyse kar, değilse sınır durumu (yağmur/sulu kar)
      if (d < 0 && Number(tempC) <= 0.5) return `🌨️ Kar Yağışı Uyarısı: 0°C izotermi (${freezingM} m) nokta rakımının (${elevM} m) ${-d} m altında; yağış kar olarak düşmesi beklenir.`;
      if (d < 0) return `🌧️ Sınır durumu: 0°C izotermi (${freezingM} m) nokta rakımının (${elevM} m) ${-d} m altında, ama yüzey +${tempC}°C; yağış yağmur ya da sulu kar olabilir.`;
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

// ---- Özgün hava sahneleri (SVG, sıfırdan çizildi) ----
// Her tema için bir sahne: kişi + hava öğesi. Dış görsel kullanılmaz.
function sahneKisi({ mont, sapka, gozluk = false, sallama = 0, semsiye = false, atki = false }) {
  const kafa = "#f5d0b5";
  let parca = "";
  // bacaklar
  parca += `<rect x="90" y="108" width="8" height="40" rx="3" fill="#1e293b"/><rect x="102" y="108" width="8" height="40" rx="3" fill="#1e293b"/>`;
  // gövde (mont)
  parca += `<rect x="82" y="68" width="36" height="46" rx="12" fill="${mont}"/>`;
  // kollar
  parca += `<rect x="74" y="72" width="9" height="34" rx="4.5" fill="${mont}"/><rect x="117" y="72" width="9" height="34" rx="4.5" fill="${mont}"/>`;
  // atkı
  if (atki) parca += `<rect x="86" y="66" width="28" height="9" rx="4.5" fill="#f97316"/><circle cx="108" cy="78" r="3.5" fill="#fb923c"/>`;
  // kafa
  parca += `<circle cx="100" cy="56" r="14" fill="${kafa}"/>`;
  // gözlük
  if (gozluk) parca += `<rect x="90" y="52" width="8" height="5" rx="2" fill="#0f172a"/><rect x="102" y="52" width="8" height="5" rx="2" fill="#0f172a"/><rect x="98" y="53" width="4" height="1.5" fill="#0f172a"/>`;
  // şapkalar
  if (sapka === "gunes") {
    parca += `<rect x="88" y="36" width="24" height="12" rx="6" fill="#e2b04a"/><ellipse cx="100" cy="47" rx="28" ry="5" fill="#e2b04a"/>`;
  } else if (sapka === "bere") {
    parca += `<path d="M86 50 Q86 38 100 38 Q114 38 114 50 Z" fill="#3b82f6"/><circle cx="100" cy="37" r="4" fill="#ffffff"/>`;
  }
  // şemsiye
  if (semsiye) {
    parca += `<line x1="100" y1="42" x2="100" y2="92" stroke="#475569" stroke-width="2.5"/>`;
    parca += `<path d="M58 44 Q100 0 142 44 Q130 38 118 44 Q108 38 100 44 Q92 38 82 44 Q70 38 58 44 Z" fill="#ef4444"/>`;
  }
  return `<g transform="translate(${sallama} 0)">${parca}</g>`;
}

function sahneSvg(key) {
  const yagmur = (x0) => [0, 1, 2, 3, 4, 5].map(i => `<line x1="${x0 + i * 24}" y1="${18 + (i % 3) * 14}" x2="${x0 + i * 24 - 5}" y2="${34 + (i % 3) * 14}" stroke="#93c5fd" stroke-width="2" stroke-linecap="round" opacity="0.7"/>`).join("");
  const kar = [[30, 30], [60, 18], [150, 26], [172, 52], [40, 62], [160, 92], [24, 100], [178, 118]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.5" fill="#f1f5f9" opacity="0.85"/>`).join("");
  const bulut = (x, y, s = 1, op = 0.9) => `<g transform="translate(${x} ${y}) scale(${s})" opacity="${op}"><ellipse cx="0" cy="0" rx="24" ry="10" fill="#cbd5e1"/><ellipse cx="-12" cy="-6" rx="13" ry="10" fill="#e2e8f0"/><ellipse cx="8" cy="-8" rx="15" ry="12" fill="#e2e8f0"/></g>`;
  const svgSar = (icerik) => `<svg viewBox="0 0 200 160" xmlns="http://www.w3.org/2000/svg" role="img" aria-hidden="true">${icerik}</svg>`;
  switch (key) {
    case "clear_day":
      return svgSar(`<circle cx="158" cy="34" r="16" fill="#fbbf24"/><g stroke="#fbbf24" stroke-width="3" stroke-linecap="round"><line x1="158" y1="8" x2="158" y2="2"/><line x1="182" y1="34" x2="188" y2="34"/><line x1="176" y1="16" x2="180" y2="12"/><line x1="176" y1="52" x2="180" y2="56"/></g>` + sahneKisi({ mont: "#f59e0b", sapka: "gunes", gozluk: true }) + `<rect x="40" y="150" width="120" height="4" rx="2" fill="#334155" opacity="0.5"/>`);
    case "clear_night":
      return svgSar(`<path d="M160 22 A18 18 0 1 0 178 46 A14 14 0 1 1 160 22 Z" fill="#e2e8f0"/><circle cx="30" cy="30" r="1.8" fill="#e2e8f0"/><circle cx="54" cy="16" r="1.4" fill="#e2e8f0"/><circle cx="130" cy="58" r="1.4" fill="#e2e8f0"/><circle cx="20" cy="70" r="1.2" fill="#e2e8f0"/>` + sahneKisi({ mont: "#334155", sapka: "bere", atki: true }) + `<rect x="40" y="150" width="120" height="4" rx="2" fill="#334155" opacity="0.5"/>`);
    case "cloudy":
      return svgSar(bulut(60, 36, 1.1) + bulut(150, 50, 0.9, 0.75) + sahneKisi({ mont: "#64748b" }) + `<rect x="40" y="150" width="120" height="4" rx="2" fill="#334155" opacity="0.5"/>`);
    case "fog":
      return svgSar(`<g opacity="0.5">${bulut(70, 40, 1.2, 0.6)}${bulut(140, 70, 1, 0.5)}</g>` + sahneKisi({ mont: "#6b7280" }) + `<rect x="30" y="100" width="140" height="3" rx="1.5" fill="#cbd5e1" opacity="0.35"/><rect x="20" y="118" width="160" height="3" rx="1.5" fill="#cbd5e1" opacity="0.25"/>`);
    case "rain":
    case "storm":
      return svgSar(bulut(150, 22, 1.0, 0.95) + yagmur(30) + sahneKisi({ mont: "#facc15", semsiye: true }) + `<rect x="40" y="150" width="120" height="4" rx="2" fill="#334155" opacity="0.5"/>`);
    case "snow":
      return svgSar(kar + sahneKisi({ mont: "#1d4ed8", sapka: "bere", atki: true }) + `<rect x="40" y="150" width="120" height="4" rx="2" fill="#e2e8f0" opacity="0.8"/>`);
    default:
      return svgSar(sahneKisi({ mont: "#64748b" }));
  }
}

// ---- Kar fazı (güçlü): yağış var/yakında, izoterm nokta rakımına yakın VE yüzey sıcaklığı donma eşiğinde ----
// Eski kural yalnızca izoterm konumuna bakıyordu; yüzey +1°C iken "kar" diyordu.
function strongSnowPhaseFlag(hasPrecip, freezingDiffM, tempC) {
  return !!hasPrecip && freezingDiffM <= 100 && Number(tempC) <= 0.5;
}

// ---- Özet metni filtresi: hava ve konumla uyumsuz ifadeleri eler ----
// Bölgesel ifadeler (Trakya, Palandöken, Erciyes, Sarıkamış, Erzurum, Kars, Kayseri, Ahır Dağı) konuma özgü, genel metinde yer almamalı; sert ifadeler ılık havada söylenmez;
// kar ifadeleri kar kategorisi dışında kullanılmaz. Hepsi elenirse özgün liste döner (boş kalmasın).
// Özet sözünün türü. Ilıman görünen havada hissedilen 2°C ya da altındaysa soğuk sözleri seçilir.
function tavsiyeTuru({ kar, sicaklik, hissedilen, ruzgar, yagis }) {
  if (kar) return "snow";
  if (sicaklik <= 2) return "cold";
  if (ruzgar >= 35) return "wind";
  if (yagis) return "rain";
  if (sicaklik >= 32) return "hot";
  return hissedilen != null && Number(hissedilen) <= 2 ? "cold" : "mild";
}
// Ayaz ve buz sözleri gerçek sıcaklığa, ince giyim sözleri hissedilene bakar.
function filterAdviceMsgs(msgs, catKey, tempC, feelsC = tempC) {
  const t = Number(tempC), his = Number(feelsC);
  const kabul = m => {
    if (/Trakya|Palandöken|Erciyes|Sarıkamış|Erzurum|\bKars\b|Kayseri|Ahır Dağı/i.test(m)) return false;
    if (catKey !== "snow" && /\bkar|lapa/i.test(m)) return false;
    if (Number.isFinite(t) && t > 0 && /ayaz|jilet|dondurucu|buzluk|dondu|donuyor/i.test(m)) return false;
    if (Number.isFinite(t) && t > -3 && /jilet|dondurucu/i.test(m)) return false;
    // Soğukta (hissedilen ≤ 5°C) ince giyimi öneren mesajlar gösterilmez
    if (Number.isFinite(t) && t > 3 && /buzlan|buz kes|buz gel/i.test(m)) return false;
    if (Number.isFinite(his) && his <= 5 && /ince (ceket|bir|giy|kıyafet)|hafif giy|hafif kıyafet|tişört|kısa kol|\bşort/i.test(m)) return false;
    return true;
  };
  const sonuc = msgs.filter(kabul);
  if (sonuc.length) return sonuc;
  // Tüm mesajlar elendiyse soğukta güvenli varsayılan; diğer durumlarda eski davranış
  if (Number.isFinite(his) && his <= 5) return ["Hava soğuk: katmanlı ve sıcak giyinin."];
  return msgs;
}

// ---- Yağış türü tutarlılığı ----
// Model hava kodu (WMO) ile 2 saatlik yağış hızı çelişirse etiketi hıza göre düzeltir.
// Eşikler pratik seçimdir (0,5 ve 2,5 mm/sa); kalibrasyon sonrası gözden geçirilmeli.
//  - Çisenti kodu ama hız >= 0,5 mm/sa → Hafif Yağmur (61); >= 2,5 mm/sa → Orta Yağmur (63)
//  - Yağmur kodu ama hız < 0,1 mm/sa → Hafif Çisenti (51)
// Hız bilinmiyorsa (null) kod olduğu gibi kalır.
function tutarliYagisKodu(code, mmPerHour) {
  const c = Number(code);
  const h = mmPerHour == null ? null : Number(mmPerHour);
  if (h == null || !Number.isFinite(h)) return c;
  const cisenti = [51, 53, 55, 56, 57];
  const yagmur = [61, 63, 65];
  if (cisenti.includes(c)) {
    if (h >= 2.5) return 63;
    if (h >= 0.5) return 61;
    return c;
  }
  if (yagmur.includes(c) && h < 0.1) return 51;
  return c;
}

// ---- Sonraki 2 saat: kısa, tek cümlelik özet ----
// Ayrıntılar (mm, topluluk oranı) cümlenin sonunda kısa parantez/ek olarak gelir.
// simdiYagis: ekranda yazan durum yağışlı mı. Yağış varken ya da topluluğun %40'ı yağış derken "beklenmiyor" denmez.
function kisaYakinTakip(nearSummary, topluluk, simdiYagis = false, siddet = 0) {
  if (!nearSummary) return "Sonraki 2 saat için veri yok";
  let ana;
  if (nearSummary.onset === 0) ana = "önümüzdeki saatlerde yağış olası";
  else if (simdiYagis || (nearSummary.onset < 0 && topluluk != null && topluluk >= 40)) ana = `sonraki 2 saatte ${nearSummary.sum < 0.5 && siddet < 2 ? "hafif " : ""}yağış ${siddet ? "sürebilir" : "olası"}`;
  else if (nearSummary.onset > 0) ana = `${nearSummary.onset} saat içinde yağış olası`;
  else ana = "sonraki 2 saatte yağış beklenmiyor";
  const mm = nearSummary.sum > 0 ? ` (~${String(nearSummary.sum).replace(".", ",")} mm / 2 sa)` : "";
  const top = topluluk == null ? "" : ` • topluluk tahminlerinin yağış diyen payı: %${topluluk}`;
  const bas = ana.charAt(0).toUpperCase() + ana.slice(1);
  return `${bas}${mm}${top}`;
}

// ---- Saatlik şerit: simge, yağış olasılığı, sıcaklık (kendi simgelerimiz) ----
// Simgeler Unicode emojidir; hiçbir dış tasarım veya görsel kullanılmaz.
function saatSimgesi(code, isDay) {
  const c = Number(code);
  if (!Number.isFinite(c)) return "•";
  if (c === 0 || c === 1) return isDay ? "☀️" : "🌙";
  if (c === 2) return isDay ? "⛅" : "☁️";
  if (c === 3) return "☁️";
  if (c === 45 || c === 48) return "🌫️";
  if ([71, 73, 75, 77, 85, 86].includes(c)) return "❄️";
  if (c === 68) return "🌨️";
  if (c >= 95) return "⛈️";
  if ([51, 53, 55, 56, 57].includes(c)) return "🌦️";
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(c)) return "🌧️";
  return "☁️";
}

// Saat diliminde gündüz mü? (yaklaşık: 06:00–19:00 yerel)
function gunduzMu(saat) {
  return saat >= 6 && saat < 19;
}

// hourly nesnesinden başlangıç indeksinden itibaren `count` saatlik şerit üretir.
// Eksik alanlar (örn. weather_code) güvenli varsayılanla doldurulur.
function saatlikSerit(hourly, startIdx, count, tz, fmt, isDayFn) {
  const h = hourly || {};
  const pick = base => h[`${base}_best_match`] || h[base] || [];
  const times = h.time || [];
  const temps = pick("temperature_2m");
  const probs = pick("precipitation_probability");
  const precs = pick("precipitation");
  const codes = pick("weather_code");
  const winds = pick("wind_speed_10m");
  const out = [];
  for (let k = 0; k < count; k++) {
    const i = startIdx + k;
    if (i < 0 || i >= times.length) break;
    const ms = times[i] * 1000;
    const saat = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, timeZone: tz || undefined }).format(new Date(ms)));
    const code = codes[i];
    out.push({
      zaman: fmt ? fmt(ms) : String(saat).padStart(2, "0") + ":00",
      simge: saatSimgesi(kardanKodu(code, temps[i], precs[i]), typeof isDayFn === "function" ? isDayFn(ms) : gunduzMu(saat)),
      yagisYuzde: Math.round(Number(probs[i]) || 0),
      sicaklik: Math.round(Number(temps[i])),
      mm: Number(precs[i]) || 0,
      ruzgar: winds[i] == null || !Number.isFinite(Number(winds[i])) ? null : Math.round(Number(winds[i])),
      kod: code == null ? null : kardanKodu(code, temps[i], precs[i]),
    });
  }
  return out;
}

// 12 saatlik tek cümlelik başlık (yalnızca şerit verisinden üretilir, uydurma yoktur)
function onOnRiviBasligi(serit, simdiYagis = false) {
  if (!serit || !serit.length) return "Önümüzdeki saatler için veri yok";
  const maxP = Math.max(...serit.map(s => s.yagisYuzde));
  const toplamMm = serit.reduce((a, s) => a + s.mm, 0);
  const minT = Math.min(...serit.map(s => s.sicaklik));
  const karVar = serit.some(s => s.kod != null && [71, 73, 75, 77, 85, 86].includes(s.kod));
  const yagisVar = maxP >= 40 || toplamMm >= 0.5;
  let cumle;
  if (!yagisVar && simdiYagis && simdiYagis !== "topluluk" && !yagisPenceresi(serit)) cumle = `Şu an ${simdiYagis === "olcum" ? "yağış var" : "çok hafif yağış olabilir"}; modeller sonraki saatlerde belirgin yağış göstermiyor`;
  else if (!yagisVar) cumle = yagisPenceresi(serit) || simdiYagis === "topluluk" ? "Önümüzdeki 12 saatte yalnızca çok hafif yağış olası" : "Önümüzdeki 12 saatte yağış beklenmiyor";
  else cumle = `Önümüzdeki 12 saatte ${karVar ? "kar" : "yağış"} olası${maxP > 0 ? ` (en yüksek %${maxP})` : ""}`;
  return `${cumle}, en düşük ${minT}°C`;
}

// ---- Gece/gündüz simgesi: gerçek güneş doğuş/batışına bağlı ----
// isDay: true (gündüz) | false (gece) | null/undefined (bilinmiyor → gündüz varsayılır)
// Güneş/gece farkı yalnızca açık hava simgelerinde (0, 1, 2) önemlidir; diğer kodlar aynı kalır.
function heroSimgesi(code, isDay, varsayilan) {
  const c = Number(code);
  const gunduz = isDay == null ? true : !!isDay;
  if (c === 0 || c === 1) return gunduz ? "☀️" : "🌙";
  if (c === 2) return gunduz ? "⛅" : "☁️";
  return varsayilan;
}

// ---- Yağış miktarı etiketi (mm), Türkçe ondalık virgül ----
// < 0,05 mm: boş (yağış yok sayılır). Örnek: 0.4 -> "0,4 mm"
function mmEtiket(mm) {
  const v = Number(mm);
  if (!Number.isFinite(v) || v < 0.05) return "";
  return `${v.toFixed(1).replace(".", ",")} mm`;
}

// ---- Saat damgası düzeltmesi: "önceki saat" → "bu saat" ----
// Open-Meteo'da yağış, yağış olasılığı ve yağışlı hava kodu, damgadan ÖNCEKİ saate aittir
// (14:00 değeri = 13:00–14:00). Uygulama 14:00 satırında 14:00–15:00'i gösterdiği için değerler bir saat öne alınır.
// Bulut/sis kodları anlıktır; onlar yerinde kalır. Son saatin karşılığı yoktur → null.
function yagisSaatiDuzelt(hourly) {
  if (!hourly) return hourly;
  const out = { ...hourly };
  const yagisli = c => c != null && Number(c) >= 51;
  for (const k of Object.keys(hourly)) {
    const a = hourly[k];
    if (!Array.isArray(a)) continue;
    if (k.startsWith("precipitation")) out[k] = a.map((_, i) => (i + 1 < a.length ? a[i + 1] : null));
    else if (k.startsWith("weather_code")) {
      out[k] = a.map((v, i) => (i + 1 < a.length && (yagisli(a[i + 1]) || yagisli(v)) ? a[i + 1] : v));
    }
  }
  return out;
}

// ---- Yükseklik düzeltmesi kararı (GÜVENLİ) ----
// Telefon GPS yüksekliği güvenilmezdir. Düzeltme yalnızca şu koşullarda uygulanır:
//  - GPS yüksekliğinin doğruluğu ±30 m veya daha iyi
//  - GPS ile model yüksekliği arasındaki fark 600 m'den küçük (dağlık ızgara sapmaları için)
// Aksi halde düzeltme yapılmaz ve nedeni belirtilir (uydurma değer üretilmez).
function yukseklikDuzeltmesi(gpsAlt, gpsAltAcc, modelElevM) {
  const g = Number(gpsAlt), m = Number(modelElevM);
  if (gpsAlt == null || !Number.isFinite(g) || !Number.isFinite(m)) {
    return { delta: 0, uygulandi: false, farkM: 0, neden: "GPS yüksekliği yok" };
  }
  const acc = Number(gpsAltAcc);
  if (gpsAltAcc == null || !Number.isFinite(acc) || acc > 30) {
    return { delta: 0, uygulandi: false, farkM: 0, neden: "GPS yükseklik doğruluğu düşük" };
  }
  const fark = g - m;
  if (Math.abs(fark) > 600) {
    return { delta: 0, uygulandi: false, farkM: fark, neden: "GPS ile model yüksekliği arasında çok büyük fark" };
  }
  const delta = lapseDelta(fark); // 150 m altında 0 döner
  return { delta, uygulandi: delta !== 0, farkM: fark, neden: delta !== 0 ? "uygulandı" : "fark küçük" };
}

// ---- Karma sıcaklık: ECMWF + ICON harmanı ----
// Türkiye'deki 50 havalimanının 45 günlük saatlik ölçümüyle seçildi (Kasım ortası–29 Aralık 2026, tests/turkiye.html).
// 1 gün önceki tahminin ortalama mutlak hatası (°C): %30 ECMWF + %70 ICON 1,35; 50/50 1,40; ICON 1,37; ECMWF 1,74; GFS 1,89.
// 50/50'ye göre 50 istasyonun 39'unda iyi. İstasyonların yarısında seçilen pay, görülmeyen yarıda da kazandı
// (1,45 → 1,41 ve 1,36 → 1,28). GFS eşit payla katılınca hata 1,47'ye çıktı; bu yüzden katılmaz.
// Sınırlar: tek mevsim; havalimanları (şehir merkezi değil).
// Bu paylar başlangıç değeridir: Doğruluk deposunun haftalık Türkiye ölçümü daha yenisini bulursa o kullanılır.
const KARMA_SICAKLIK_AGIRLIK = { ecmwf: 0.3, icon: 0.7, gfs: 0 };

// Doğruluk sonucunu denetler; geçerliyse payları, değilse null döndürür (o zaman başlangıç payları kalır).
function dogrulukPayi(j, simdiMs) {
  const p = j && j.pay, d = p && [p.ecmwf, p.icon, p.gfs];
  if (!d || !d.every(v => typeof v === "number" && v >= 0 && v <= 1) || Math.abs(d[0] + d[1] + d[2] - 1) > 0.011) return null;
  if (!(j.istasyonSayisi >= 30)) return null;
  const yas = simdiMs - Date.parse(j.olusturma);
  if (!(yas > -86400000 && yas < 60 * 86400000)) return null; // 60 günden eski ölçüm başka mevsime ait olabilir
  return { ecmwf: d[0], icon: d[1], gfs: d[2] };
}

// Verilen değerlerden (eksik olanlar hariç) ağırlıklı ortalama; ağırlıklar yeniden normalize edilir.
function karmaAgirlikliDeger(degerler, agirlik) {
  const w = agirlik || KARMA_SICAKLIK_AGIRLIK;
  let toplam = 0, agirlikToplam = 0;
  for (const m of Object.keys(w)) {
    const v = Number(degerler && degerler[m]);
    if (degerler && degerler[m] != null && Number.isFinite(v)) { toplam += v * w[m]; agirlikToplam += w[m]; }
  }
  return agirlikToplam > 0 ? Math.round((toplam / agirlikToplam) * 10) / 10 : null;
}

// Saatlik dizi: her indeks için üç modelin ağırlıklı harmanı. Model dizisi yoksa null döner.
function karmaDizi(hourly, base, agirlik) {
  const h = hourly || {};
  const modeller = { ecmwf: `${base}_ecmwf_ifs025`, gfs: `${base}_gfs_seamless`, icon: `${base}_icon_seamless` };
  const diziler = Object.fromEntries(Object.entries(modeller).map(([k, key]) => [k, h[key]]));
  const n = Math.max(0, ...Object.values(diziler).map(d => (d ? d.length : 0)));
  if (!n) return null;
  const sonuc = new Array(n);
  for (let i = 0; i < n; i++) {
    const degerler = Object.fromEntries(Object.entries(diziler).map(([k, d]) => [k, d ? d[i] : null]));
    sonuc[i] = karmaAgirlikliDeger(degerler, agirlik);
  }
  return sonuc;
}

// ---- Yağış penceresi: ardışık yağışlı saatlerin başlangıcı, bitişi ve toplamı ----
// Girdi: saatlik şerit öğeleri ({zaman, mm}). esikMm altındaki saatler yağışsız sayılır.
// En uzun ardışık yağışlı dilimi döndürür; dilimler: bütün yağışlı dilimler (zaman sırasıyla). Yağış yoksa null.
function yagisPenceresi(serit, esikMm) {
  const esik = esikMm == null ? 0.1 : esikMm;
  if (!Array.isArray(serit) || !serit.length) return null;
  let bas = -1, son = -1, top = 0, en = null;
  const hepsi = [];
  const kapat = () => {
    if (bas >= 0) hepsi.push({ bas, son, top });
    if (bas >= 0 && (!en || son - bas > en.son - en.bas)) en = { bas, son, top };
    bas = -1;
  };
  serit.forEach((x, i) => {
    const mm = Number(x && x.mm) || 0;
    if (mm >= esik) {
      if (bas < 0) { bas = i; top = 0; }
      son = i; top += mm;
    } else kapat();
  });
  kapat();
  if (!en) return null;
  return {
    baslangic: serit[en.bas].zaman,
    bitis: serit[en.son].zaman,
    toplamMm: Math.round(en.top * 10) / 10,
    saatSayisi: en.son - en.bas + 1,
    dilimler: hepsi.map(d => ({ baslangic: serit[d.bas].zaman, bitis: serit[d.son].zaman })),
    genelToplamMm: Math.round(hepsi.reduce((t, d) => t + d.top, 0) * 10) / 10,
  };
}

// Kullanıcıya gösterilecek tek cümle. Yağış yoksa boş metin.
function yagisCumlesi(p) {
  if (!p) return "";
  const d = p.dilimler || [p], yaz = x => (x.baslangic === x.bitis ? x.baslangic : `${x.baslangic}–${x.bitis}`);
  const son = d[d.length - 1];
  // İki dilim ayrı ayrı yazılır; daha fazlası "aralıklı" diye özetlenir. Toplam her zaman bütün dilimleri kapsar.
  const aralik = d.length > 2 ? `${d[0].baslangic}–${son.bitis} arası aralıklı`
    : d.map(yaz).join(" ve ") + (son.baslangic === son.bitis ? " civarı" : " arası");
  return `Yağış ${aralik}, toplam ~${String(p.genelToplamMm ?? p.toplamMm).replace(".", ",")} mm bekleniyor.`;
}

// Sonraki n saatin ortalama yağış hızı (mm/sa). Veri yoksa null.
// Etiket kararını 2 saatlik özet ile birlikte besler; böylece 12 saatlik özetle çelişmez.
function ilkSaatlerYagisHizi(yagisDizisi, startIdx, n) {
  if (!Array.isArray(yagisDizisi)) return null;
  const degerler = [];
  for (let i = 0; i < n; i++) {
    const v = Number(yagisDizisi[startIdx + i]);
    if (startIdx + i >= 0 && startIdx + i < yagisDizisi.length && Number.isFinite(v)) degerler.push(v);
  }
  if (!degerler.length) return null;
  return Math.round((degerler.reduce((a, b) => a + b, 0) / degerler.length) * 100) / 100;
}

// ---- Yüzey sıcaklığına göre kar kodu (sezgisel kural) ----
// Yağış beklenen ve yüzey sıcaklığı 2°C ve altındaysa yağmur/çisenti kodu kara çevrilir.
// Yağış hızı ≥ 1 mm/sa → Orta Kar (73), daha hafif → Hafif Kar (71). Yağış yoksa kod değişmez.
// Bu bir ıslak termometre hesabı değil; kalibrasyonla doğrulanana kadar sezgisel bir kuraldır.
function kardanKodu(code, tempC, mmH) {
  const c = Number(code), t = Number(tempC), r = Number(mmH) || 0;
  if (!Number.isFinite(c) || !Number.isFinite(t)) return c;
  const yagisKodlari = [51, 53, 55, 56, 57, 61, 63, 65, 80, 81, 82];
  if (!yagisKodlari.includes(c)) return c;
  if (t > 2 || r < 0.05) return c;
  return r >= 1 ? 73 : 71;
}

// ==== Şu anki yağış: ölçüm (radar + havalimanı) ====
// Modeller yerel sağanağı kaçırabilir; "şu an" bilgisi ölçüm varsa ölçümden yazılır.
// RainViewer "Universal Blue" renkleri: 15 dBZ'den başlayarak 1'er dBZ. Altındaki renkler yarı saydamdır.
const RADAR_RENK = "88ddee 6cd1eb 51c5e8 36bae5 1baee2 00a3e0 009ad5 0091ca 0088bf 007fb4 0077aa 0070a3 00699c 006295 005b8e 005588 005180 004e78 004a70 004768 ffee00 ffe000 ffd200 ffc500 ffb700 ffaa00 ff9f00 ff9500 ff8b00 ff8100 ff4400 f23600 e62800 d91b00 cd0d00 c10000 a80000 8f0000 760000 5d0000 ffaaff"
  .split(" ").map(h => [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4), 16)]);
function radarDbz(r, g, b, a) {
  if (a < 250) return 0;
  let en = 0, uz = Infinity;
  RADAR_RENK.forEach((c, i) => { const u = (c[0] - r) ** 2 + (c[1] - g) ** 2 + (c[2] - b) ** 2; if (u < uz) { uz = u; en = i; } });
  return uz > 1200 ? 0 : 15 + en;
}
// Merkezi konum olan kare görüntü (RGBA) → tam üstteki (1,5 km) ve yakındaki (5 km) yağış yankısı.
// Tek tük parazit noktası sayılmasın diye en yüksek değil, dördüncü en yüksek değer alınır.
function radarOzeti(veri, boy, kmPiksel) {
  const m = boy / 2, R = Math.ceil(5 / kmPiksel), nokta = [], yakin = [];
  for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
    const km = Math.hypot(x, y) * kmPiksel; if (km > 5) continue;
    const i = (Math.floor(m + y) * boy + Math.floor(m + x)) * 4, d = radarDbz(veri[i], veri[i + 1], veri[i + 2], veri[i + 3]);
    yakin.push(d); if (km <= 1.5) nokta.push(d);
  }
  const sec = l => l.sort((p, q) => q - p)[Math.min(3, l.length - 1)] || 0;
  return { nokta: sec(nokta), yakin: sec(yakin) };
}
// dBZ → şiddet: 20 ≈ 0,6 mm/sa, 28 ≈ 2 mm/sa, 38 ≈ 9 mm/sa (Marshall-Palmer)
const dbzSiddet = d => (d >= 38 ? 3 : d >= 28 ? 2 : d >= 20 ? 1 : 0);
// METAR hava kodu ("-RA", "+SHRA", "TSRA", "SN" …). VC (çevrede) ve RE (geçmiş) sayılmaz.
function metarYagis(wx) {
  let en = null;
  for (const k of String(wx || "").toUpperCase().split(/\s+/)) {
    if (/^(VC|RE)/.test(k) || !/(RA|DZ|SN|SG|PL|GR|GS)/.test(k)) continue;
    const siddet = k[0] === "+" ? 3 : k[0] === "-" || /^DZ/.test(k) ? 1 : 2;
    if (!en || siddet > en.siddet) en = { siddet, kar: /SN|SG/.test(k) && !/RA|DZ/.test(k), saganak: /SH/.test(k), oraj: /TS/.test(k) };
  }
  return en;
}
// metar: metarYagis sonucu ya da null; radar: radarOzeti sonucu ya da null. Ölçülen yağış yoksa null (model yazar).
// 5 km içindeki yankı tek başına "yağıyor" demek değildir; yalnızca yağış başka yoldan da biliniyorsa şiddeti yükseltir.
function simdikiYagis(modelKod, metar, radar, sicaklik) {
  const ust = radar ? dbzSiddet(radar.nokta) : 0;
  if (!metar && !ust && !(modelKod >= 51 && radar && dbzSiddet(radar.yakin))) return null;
  const s = Math.max(metar ? metar.siddet : 0, ust, radar ? dbzSiddet(radar.yakin) : 0);
  const kar = metar ? metar.kar : sicaklik <= 1;
  const saganak = !kar && ((metar && metar.saganak) || (radar && Math.max(radar.nokta, radar.yakin) >= 35));
  const kod = metar && metar.oraj ? 95 : (kar ? [71, 73, 75] : saganak ? [80, 81, 82] : [61, 63, 65])[s - 1];
  return { kod, siddet: s, kaynak: [radar && dbzSiddet(radar.yakin) ? "radar" : "", metar ? "havalimanı" : ""].filter(Boolean).join(" ve ") };
}

// Hem havalimanı hem radar kuru diyorsa modelin hafif yağışı "şu an" diye yazılmaz. Tek ölçüm yetmez:
// radar dağ arkasını, havalimanı da birkaç km ötedeki yağışı kaçırabilir. Orta ve kuvvetli yağış koduna dokunulmaz.
function olcumKuru(modelKod, havalimaniKuru, radar) {
  return !!havalimaniKuru && !!radar && !dbzSiddet(radar.nokta) && !dbzSiddet(radar.yakin) && [51, 53, 55, 56, 57, 61, 66, 71, 77, 80, 85].includes(Number(modelKod));
}
// Sis kodu, aynı tahminin görüş mesafesiyle çelişiyorsa (5 km ve üstü) "kapalı" yapılır.
const sisKodu = (kod, gorusM) => ((Number(kod) === 45 || Number(kod) === 48) && gorusM != null && Number(gorusM) >= 5000 ? 3 : kod);

// ---- Yağış ne zaman geliyor? (10 güne kadar) ----
// Her modelin saatlik yağışı yerel günlere bölünür. Gün, modellerin yarısından çoğu en az 0,5 mm verirse yağışlı sayılır.
// En az iki modelin verisi olmayan güne gelince durulur (yedek kaynakta tek model vardır). Bugün için yalnızca kalan saatler sayılır.
const YAGIS_GUN_MM = 0.5;
function yagisGunleri(hourly, startIdx, utcOffS) {
  const h = hourly || {}, zaman = h.time || [], GUN_S = 86400, of = Number(utcOffS) || 0;
  let kaynak = [["ECMWF", "_ecmwf_ifs025"], ["ICON", "_icon_seamless"], ["GFS", "_gfs_seamless"]].filter(([, s]) => (h["precipitation" + s] || []).some(v => v != null));
  const tek = !kaynak.length;
  if (tek) kaynak = [["MET Norway", ""]];
  const gunNo = i => Math.floor((zaman[i] + of) / GUN_S), ilk = gunNo(startIdx), out = [];
  for (let g = 0; g < 10; g++) {
    const ix = []; for (let i = startIdx; i < zaman.length; i++) if (gunNo(i) === ilk + g) ix.push(i);
    if (!ix.length || (g > 0 && ix.length < 20)) break;
    const oylar = [];
    for (const [ad, s] of kaynak) {
      const p = h["precipitation" + s] || [], kod = h["weather_code" + s] || [], dolu = ix.filter(i => p[i] != null);
      if (!dolu.length || dolu.length < ix.length * 0.8) continue;
      const mm = dolu.reduce((t, i) => t + Number(p[i]), 0), yas = dolu.filter(i => Number(p[i]) >= 0.1);
      const karli = yas.filter(i => [71, 73, 75, 77, 85, 86].includes(Number(kod[i]))).length;
      oylar.push({ ad, mm, yagis: mm >= YAGIS_GUN_MM, kar: yas.length > 0 && karli > yas.length / 2, saat: yas.map(i => Math.floor(((zaman[i] + of) % GUN_S) / 3600)) });
    }
    if (oylar.length < (tek ? 1 : 2)) break;
    const evet = oylar.filter(o => o.yagis), yagis = evet.length > oylar.length / 2;
    // Başlangıç: yağış diyen modellerin çoğunda yağışın görüldüğü ilk 6 saatlik dilim
    const dilim = yagis ? [0, 1, 2, 3].find(d => evet.filter(o => o.saat.some(x => Math.floor(x / 6) === d)).length > evet.length / 2) : undefined;
    out.push({ g, ms: ((ilk + g) * GUN_S - of + 43200) * 1000, oy: evet.length, n: oylar.length, diyen: evet.map(o => o.ad), yagis, kar: yagis && evet.filter(o => o.kar).length > evet.length / 2, dilim: dilim ?? null });
  }
  return out;
}
// Ekrandaki cümleler. simdi: şu an yağış var. hafif: 12 saatlik şeritte az da olsa yağış var (iki kart çelişmesin).
function yagisGelisi(gunler, tz, simdi = false, hafif = false) {
  if (!gunler || !gunler.length) return null;
  const f = (ms, o) => new Intl.DateTimeFormat("tr-TR", { ...o, timeZone: tz || undefined }).format(new Date(ms));
  const ad = d => d.g === 0 ? "bugün" : d.g === 1 ? "yarın" : `${f(d.ms, { weekday: "long" })} (${f(d.ms, { day: "numeric", month: "long" })})`;
  const buyut = s => s.charAt(0).toLocaleUpperCase("tr-TR") + s.slice(1), son = gunler[gunler.length - 1], not = [];
  if (simdi) {
    const kuru = gunler.find(d => d.g > 0 && !d.yagis);
    return { baslik: "Şu an yağış var.", not: kuru ? `İlk kuru gün: ${ad(kuru)}.` : `${buyut(ad(son))} dahil her gün yağış görünüyor.` };
  }
  const gelis = gunler.find(d => d.yagis), once = gunler.filter(d => !d.yagis && d.oy > 0 && (!gelis || d.g < gelis.g))[0];
  let baslik;
  if (!gelis) baslik = son.g === 0 ? "Bugün belirgin yağış görünmüyor." : `Önümüzdeki ${son.g + 1} günde belirgin yağış görünmüyor.`;
  else {
    const ne = `${hafif && gelis.g > 0 ? "belirgin " : ""}${gelis.kar ? "kar" : "yağış"}`, dl = ["sabaha karşı", "sabah", "öğleden sonra", "akşam"][gelis.dilim];
    if (gelis.g <= 3) baslik = `${buyut(ne)} ${ad(gelis)}${dl ? ` ${dl}` : ""} bekleniyor.`;
    else if (gelis.g <= 5) baslik = `${buyut(ne)} ${ad(gelis)} günü geliyor gibi.`;
    else baslik = `${buyut(ne)} ${ad(gelis)} civarında gelebilir, henüz kesin değil.`;
    let bit = gelis; for (const d of gunler) if (d.g === bit.g + 1 && d.yagis) bit = d;
    if (bit.g > gelis.g) not.push(`${bit.g - gelis.g + 1} gün üst üste yağışlı görünüyor.`);
    if (gelis.g >= 4) not.push("Günü bir iki gün oynayabilir.");
  }
  if (hafif && !(gelis && gelis.g === 0)) not.unshift("Önümüzdeki saatlerde çok hafif yağış olabilir.");
  if (once) not.push(`Yalnızca ${once.diyen.join(" ve ")} ${gelis ? "daha erken, " : ""}${ad(once)} için yağış gösteriyor.`);
  return { baslik, not: not.join(" ") };
}
