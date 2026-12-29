// Gökyüzü: istasyondan öğrenme ve yedek kaynaklar.
// Üst bölüm saf hesaplardır (testlerle doğrulanır), alt bölüm ağ istekleridir.

// Türkiye METAR istasyonları: [kod, ad, enlem, boylam, yükseklik m] (Iowa State arşivi; yerler OurAirports)
const TR_ISTASYON = [
  ["LTAB","Ankara Güvercinlik",39.935,32.741,819],
  ["LTAC","Ankara Esenboğa",40.128,32.995,952],
  ["LTAD","Ankara Etimesgut",39.95,32.689,809],
  ["LTAE","Ankara Mürted",40.079,32.566,843],
  ["LTAF","Adana Şakirpaşa",36.982,35.28,20],
  ["LTAG","Adana İncirlik",37.002,35.426,73],
  ["LTAH","Afyon",38.726,30.601,1009],
  ["LTAI","Antalya Havalimanı",36.899,30.801,54],
  ["LTAJ","Gaziantep",36.947,37.479,706],
  ["LTAL","Kastamonu",41.314,33.796,1073],
  ["LTAN","Konya",37.979,32.562,1034],
  ["LTAP","Merzifon",40.829,35.522,536],
  ["LTAR","Sivas",39.814,36.904,1597],
  ["LTAS","Zonguldak",41.506,32.089,13],
  ["LTAT","Malatya",38.435,38.091,862],
  ["LTAU","Kayseri",38.77,35.495,1056],
  ["LTAV","Sivrihisar",39.452,31.365,971],
  ["LTAW","Tokat",40.325,36.391,567],
  ["LTAY","Denizli Çardak",37.786,29.701,852],
  ["LTAZ","Nevşehir",38.772,34.535,945],
  ["LTBA","Atatürk Havalimanı",40.972,28.824,50],
  ["LTBD","Aydın",37.815,27.888,31],
  ["LTBF","Balıkesir",39.619,27.926,104],
  ["LTBG","Bandırma",40.318,27.978,52],
  ["LTBH","Çanakkale",40.138,26.427,7],
  ["LTBI","Eskişehir",39.784,30.582,787],
  ["LTBJ","İzmir Adnan Menderes",38.292,27.157,126],
  ["LTBL","İzmir Çiğli",38.513,27.01,5],
  ["LTBO","Uşak",38.681,29.472,883],
  ["LTBQ","Kocaeli Cengiz Topel",40.735,30.083,55],
  ["LTBR","Bursa Yenişehir",40.255,29.563,233],
  ["LTBS","Dalaman",36.713,28.793,6],
  ["LTBT","Akhisar",38.809,27.834,80],
  ["LTBU","Çorlu",41.138,27.919,175],
  ["LTBY","Eskişehir",39.812,30.519,789],
  ["LTCA","Elazığ",38.598,39.283,892],
  ["LTCB","Ordu-Giresun",40.967,38.086,3],
  ["LTCC","Diyarbakır",37.894,40.201,686],
  ["LTCD","Erzincan",39.71,39.527,1153],
  ["LTCE","Erzurum",39.957,41.17,1757],
  ["LTCF","Kars",40.562,43.115,1795],
  ["LTCG","Trabzon",40.995,39.79,32],
  ["LTCI","Van",38.468,43.332,1670],
  ["LTCJ","Batman",37.929,41.117,555],
  ["LTCK","Muş",38.748,41.661,1267],
  ["LTCL","Siirt",37.979,41.84,610],
  ["LTCM","Sinop",42.018,35.072,6],
  ["LTCN","Kahramanmaraş",37.539,36.954,525],
  ["LTCO","Ağrı",39.656,43.026,1665],
  ["LTCP","Adıyaman",37.731,38.469,675],
  ["LTCR","Mardin",37.223,40.632,527],
  ["LTCS","Şanlıurfa GAP",37.446,38.896,825],
  ["LTCT","Iğdır",39.977,43.877,945],
  ["LTCU","Bingöl",38.86,40.594,1069],
  ["LTCV","Şırnak",37.365,42.058,621],
  ["LTCW","Hakkâri",37.55,44.238,1951],
  ["LTDA","Hatay",36.361,36.286,82],
  ["LTDB","Çukurova",36.891,35.071,11],
  ["LTFA","İzmir Kaklıç",38.518,26.977,4],
  ["LTFB","İzmir Selçuk Efes",37.951,27.329,3],
  ["LTFC","Isparta",37.855,30.368,864],
  ["LTFD","Balıkesir Koca Seyit",39.553,27.01,15],
  ["LTFE","Milas-Bodrum",37.249,27.664,6],
  ["LTFG","Gazipaşa",36.299,32.297,28],
  ["LTFH","Samsun Çarşamba",41.254,36.568,5],
  ["LTFJ","Sabiha Gökçen",40.899,29.309,95],
  ["LTFK","Gökçeada",40.204,25.883,26],
  ["LTFM","İstanbul Havalimanı",41.275,28.732,99],
  ["LTFO","Rize–Artvin",41.18,40.849,5]
];

const OGR_MODELLER = ["ecmwf_ifs025", "icon_seamless", "gfs_seamless"];
const OGR = { gunSonum: 30, buzulme: 4, enAzGun: 7, sonumSaat: 5 };
const SAAT = 3600, GUN = 86400;

function kmUzaklik(a, b, c, d) {
  const r = Math.PI / 180;
  const x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}
function yakinIstasyonlar(lat, lon, n = 3, enCokKm = 80) {
  return TR_ISTASYON.map(([id, ad, la, lo, yuk]) => ({ id, ad, lat: la, lon: lo, yuk, km: kmUzaklik(lat, lon, la, lo) }))
    .filter(s => s.km <= enCokKm).sort((a, b) => a.km - b.km).slice(0, n);
}
// Ölçümün bu noktaya ne kadar taşınacağı (0–1): uzaklık ve yükseklik farkı arttıkça azalır.
// Kahramanmaraş'ta ölçüldü (Aralık 2026, 96 merkez ölçümü): 5,5 km ötedeki havalimanının son ölçümü
// 0,4 payla merkezin hatasını 1,47'den 1,25 °C'ye indirdi; payı 0,74'e çıkarmak ek kazanç vermedi (1,24).
function tasimaPayi(km, yukFark) {
  return Math.exp(-km / 15) * Math.exp(-Math.abs(yukFark || 0) / 150);
}

// METAR CSV → [{ts, t}]
function olcumOku(csv) {
  const satir = String(csv).trim().split("\n"), bas = satir[0].split(",");
  const iv = bas.indexOf("valid"), it = bas.indexOf("tmpc");
  if (iv < 0 || it < 0) throw new Error("Beklenmeyen ölçüm yanıtı");
  const out = [];
  for (const l of satir.slice(1)) {
    const c = l.split(","), ts = Date.parse(String(c[iv]).replace(" ", "T") + "Z") / 1000;
    const t = c[it] === "" || c[it] === "M" ? NaN : Number(c[it]);
    if (Number.isFinite(ts) && Number.isFinite(t) && t > -60 && t < 60) out.push({ ts, t });
  }
  return out.sort((a, b) => a.ts - b.ts);
}
// Raporlar saat başında gelmez: saat başı değeri iki yandaki rapordan ara değerle bulunur
function saatBasi(olcum) {
  const m = new Map();
  for (let i = 1; i < olcum.length; i++) {
    const p = olcum[i - 1], n = olcum[i];
    if (n.ts === p.ts || n.ts - p.ts > 1.6 * SAAT) continue;
    for (let t = Math.ceil(p.ts / SAAT) * SAAT; t <= n.ts; t += SAAT) m.set(t, p.t + (n.t - p.t) * (t - p.ts) / (n.ts - p.ts));
  }
  return m;
}
// Dünkü tahminler + ölçümler → [{ts, f: {model: tahmin}, o}]; yalnızca bütün modelleri olan saatler
function eslestir(prev, olcumMap) {
  const h = (prev && prev.hourly) || {}, out = [];
  (h.time || []).forEach((ts, i) => {
    const o = olcumMap.get(ts); if (o == null) return;
    const f = {};
    for (const m of OGR_MODELLER) {
      const v = (h[`temperature_2m_previous_day1_${m}`] || [])[i];
      if (v == null || !Number.isFinite(Number(v))) return;
      f[m] = Number(v);
    }
    out.push({ ts, f, o });
  });
  return out;
}
// Her modelin saat saat sapması ve düzeltmeden sonra kalan hatası. `kadar` anından sonraki veri kullanılmaz.
function ogren(ciftler, kadar) {
  const v = ciftler.filter(c => c.ts <= kadar);
  if (v.length < OGR.enAzGun * 24 * 0.5) return null;
  const agir = v.map(c => Math.exp(-(kadar - c.ts) / GUN / OGR.gunSonum)), out = {};
  for (const m of OGR_MODELLER) {
    const S = Array(24).fill(0), W = Array(24).fill(0);
    v.forEach((c, i) => { const h = Math.floor(c.ts / SAAT) % 24; S[h] += agir[i] * (c.f[m] - c.o); W[h] += agir[i]; });
    // Komşu saatlerle yumuşat; az veri varsa sıfıra çek
    const sapma = S.map((_, h) => {
      let s = 0, w = 0, k = 0;
      for (let j = 0; j < 24; j++) {
        const d = Math.min((h - j + 24) % 24, (j - h + 24) % 24), g = Math.exp(-0.5 * d * d);
        s += g * S[j]; w += g * W[j]; k += g;
      }
      return s / (w + OGR.buzulme * k);
    });
    let e2 = 0, sw = 0;
    v.forEach((c, i) => { e2 += agir[i] * (c.f[m] - sapma[Math.floor(c.ts / SAAT) % 24] - c.o) ** 2; sw += agir[i]; });
    out[m] = { sapma, pay: 1 / Math.max(0.05, e2 / sw) ** 2 };
  }
  const top = OGR_MODELLER.reduce((a, m) => a + out[m].pay, 0);
  for (const m of OGR_MODELLER) out[m].pay /= top;
  return out;
}
function ogrenilmisDeger(bilgi, f, ts) {
  const h = Math.floor(ts / SAAT) % 24;
  let s = 0, w = 0;
  for (const m of OGR_MODELLER) {
    if (f[m] == null || !Number.isFinite(Number(f[m]))) continue;
    s += bilgi[m].pay * (Number(f[m]) - bilgi[m].sapma[h]); w += bilgi[m].pay;
  }
  return w > 0 ? s / w : null;
}
// Geçmişe dönük sınama: her gün, yalnızca bir gün önce bilinen ölçümlerle öğrenilip tahmin edilir
function gecmisSinama(ciftler) {
  if (!ciftler.length) return null;
  const gunler = [...new Set(ciftler.map(c => Math.floor(c.ts / GUN)))].sort((a, b) => a - b);
  const top = { ogr: 0, karma: 0 }; OGR_MODELLER.forEach(m => { top[m] = 0; });
  let n = 0, gun = 0;
  for (const g of gunler) {
    const b = ogren(ciftler, (g - 1) * GUN); if (!b) continue;
    gun++;
    for (const c of ciftler) if (Math.floor(c.ts / GUN) === g) {
      top.ogr += Math.abs(ogrenilmisDeger(b, c.f, c.ts) - c.o);
      top.karma += Math.abs(harmanDeger(c.f) - c.o);
      OGR_MODELLER.forEach(m => { top[m] += Math.abs(c.f[m] - c.o); });
      n++;
    }
  }
  if (n < 150) return null;
  const hata = Object.fromEntries(Object.entries(top).map(([k, v]) => [k, v / n]));
  // Öğrenme ancak bu istasyonda sabit harmandan ölçülebilir biçimde iyiyse kullanılır
  return { hata, n, gun, kullan: hata.ogr < hata.karma - 0.02 };
}

// ---- Doğruluk deposundaki MGM merkez ölçümleri ----
// Günde ~8 ölçüm vardır; bu yüzden harmanın tek sapması öğrenilir (saate göre çok yumuşak).
// Sınama (yürüyen, 16–28 Aralık 2026, 56 ölçüm; o günkü 50/50 karmayla): harman 1,41 °C → öğrenmeyle 1,13 → ~3 saatlik ölçümle 0,77.
// Merkezde karmaya GFS eşit payla katılınca öğrenmeli hata 1,12 → 1,06 oldu (iki yarıda da iyi, ama fark küçük: 56 ölçüm).
// Havalimanında GFS karmayı bozdu (1,19 → 1,30); bu yüzden yalnızca `gfs: true` olan noktada katılır.
// Aynı sınamada havalimanından öğrenmek merkezi kötüleştirdi (1,25 → 1,34); o yüzden merkezde kullanılmaz.
const MGM_NOKTA = [
  { ad: "Kahramanmaraş Merkez (MGM)", anahtar: "Kahramanmaras", lat: 37.5858, lon: 36.9371, yuk: 572, enCokKm: 10, gfs: true },
  { ad: "İstanbul Bakırköy (MGM)", anahtar: "Istanbul", lat: 40.98, lon: 28.87, yuk: 20, enCokKm: 10 },
];
function mgmNoktasi(lat, lon) {
  return MGM_NOKTA.map(n => ({ ...n, km: kmUzaklik(lat, lon, n.lat, n.lon) })).filter(n => n.km <= n.enCokKm).sort((a, b) => a.km - b.km)[0] || null;
}
function mgmOlcumleri(j, anahtar) {
  const k = j && j.konumlar && j.konumlar[anahtar];
  return ((k && k.olcumler) || []).map(o => ({ ts: Date.parse(o.zaman) / 1000, t: o.sicaklik == null ? NaN : Number(o.sicaklik) }))
    .filter(o => Number.isFinite(o.ts) && Number.isFinite(o.t) && o.t > -50 && o.t < 60);
}
function diziAra(time, a, ts) {
  const i = time.findIndex(t => t > ts) - 1;
  if (!a || i < 0 || a[i] == null || a[i + 1] == null) return null;
  return a[i] + (a[i + 1] - a[i]) * (ts - time[i]) / (time[i + 1] - time[i]);
}
function mgmEslestir(prev, olcum) {
  const h = (prev && prev.hourly) || {}, out = [];
  for (const o of olcum) {
    const f = {};
    for (const m of OGR_MODELLER) f[m] = diziAra(h.time || [], h[`temperature_2m_previous_day1_${m}`], o.ts);
    if (OGR_MODELLER.every(m => f[m] != null)) out.push({ ts: o.ts, f, o: o.t });
  }
  return out;
}
const harmanDeger = (f, gfs) => (gfs ? (f.ecmwf_ifs025 + f.icon_seamless + f.gfs_seamless) / 3 : 0.3 * f.ecmwf_ifs025 + 0.7 * f.icon_seamless); // paylar core.js ile aynı olmalı
function mgmOgren(ciftler, kadar, gfs = false) {
  const v = ciftler.filter(c => c.ts <= kadar);
  if (v.length < 20) return null;
  return { sapma: Array.from({ length: 24 }, (_, h) => {
    let s = 0, w = 0;
    for (const c of v) {
      const d0 = Math.abs(h - (c.ts / SAAT) % 24), d = Math.min(d0, 24 - d0), g = Math.exp(-(kadar - c.ts) / GUN / 14) * Math.exp(-0.5 * (d / 6) ** 2);
      s += g * (harmanDeger(c.f, gfs) - c.o); w += g;
    }
    return s / (w + 2);
  }), gfs };
}
function mgmSinama(ciftler, gfs = false) {
  const top = { ogr: 0, karma: 0 }; OGR_MODELLER.forEach(m => { top[m] = 0; });
  let n = 0; const gun = new Set();
  for (const c of ciftler) {
    const b = mgmOgren(ciftler, c.ts - GUN, gfs); if (!b) continue;
    const k = harmanDeger(c.f);
    top.ogr += Math.abs(harmanDeger(c.f, gfs) - b.sapma[Math.floor(c.ts / SAAT) % 24] - c.o); top.karma += Math.abs(k - c.o);
    OGR_MODELLER.forEach(m => { top[m] += Math.abs(c.f[m] - c.o); });
    n++; gun.add(Math.floor(c.ts / GUN));
  }
  if (n < 30) return null;
  const hata = Object.fromEntries(Object.entries(top).map(([k, v]) => [k, v / n]));
  return { hata, n, gun: gun.size, kullan: hata.ogr < hata.karma - 0.02 };
}

// Saatlik karma diziyi düzeltir: önce öğrenilen sapma, sonra son ölçümün sönen etkisi.
// Dönen: { dizi, simdiFark } — dizi hourly.time ile aynı uzunlukta.
function istasyonlaDuzelt(hourly, karma, ist, noktaYuk, simdiS) {
  if (!ist || !Array.isArray(karma)) return { dizi: karma, simdiFark: 0 };
  const mgm = ist.tur === "mgm", time = hourly.time || [];
  const T = mgm ? Math.exp(-Math.max(0, ist.istasyon.km - 2) / 8) * Math.exp(-Math.abs(ist.istasyon.yuk - noktaYuk) / 150) : tasimaPayi(ist.istasyon.km, ist.istasyon.yuk - noktaYuk);
  let dizi = karma.map((v, i) => {
    if (v == null || !(ist.sinama && ist.sinama.kullan && ist.bilgi)) return v;
    const f = Object.fromEntries(OGR_MODELLER.map(m => [m, (hourly[`temperature_2m_${m}`] || [])[i]]));
    if (mgm) {
      // Sapma hangi karmayla öğrenildiyse ona uygulanır; model eksikse o saat düzeltilmez
      if (OGR_MODELLER.some(m => f[m] == null)) return v;
      return v + T * (harmanDeger(f, ist.bilgi.gfs) - ist.bilgi.sapma[Math.floor(time[i] / SAAT) % 24] - v);
    }
    if (OGR_MODELLER.every(m => f[m] == null)) return v;
    return v + T * (ogrenilmisDeger(ist.bilgi, f, time[i]) - v);
  });
  const o = ist.olcum, enEski = (mgm ? 7 : 2) * SAAT, sonum = (mgm ? 8 : OGR.sonumSaat) * SAAT;
  if (o && simdiS - o.ts < enEski && simdiS - o.ts > -900 && time.length > 1) {
    const bek = diziAra(time, dizi, Math.max(o.ts, time[0]));
    if (bek != null) {
      // Ölçümü noktanın yüksekliğine taşı (−6,5 °C/km)
      const fark = Math.max(-6, Math.min(6, o.t - 6.5 * (noktaYuk - ist.istasyon.yuk) / 1000 - bek)) * T;
      dizi = dizi.map((v, i) => (v == null || time[i] < o.ts - SAAT ? v : v + fark * Math.exp(-Math.max(0, time[i] - o.ts) / sonum)));
    }
  }
  const a = diziAra(time, dizi, simdiS), b = diziAra(time, karma, simdiS);
  return { dizi: dizi.map(v => (v == null ? v : Math.round(v * 10) / 10)), simdiFark: a != null && b != null ? a - b : 0 };
}
// Günlük uç değerleri, o günün saatlik düzeltmesi kadar kaydırır
function gunlukKaydir(time, eski, yeni, gunBas, deger, tur) {
  const uc = tur === "max" ? Math.max : Math.min, E = [], Y = [];
  time.forEach((t, i) => { if (t >= gunBas && t < gunBas + GUN && eski[i] != null && yeni[i] != null) { E.push(eski[i]); Y.push(yeni[i]); } });
  return E.length ? deger + uc(...Y) - uc(...E) : deger;
}

// ---- Yedek kaynak: MET Norway yanıtını uygulamanın beklediği biçime çevirir ----
// Yağış olasılığı, görüş, CAPE ve 0 °C seviyesi bu kaynakta yoktur; uydurulmaz, null kalır.
function metKodu(s) {
  s = String(s || "");
  const guc = /^light/.test(s) ? 0 : /^heavy/.test(s) ? 2 : 1;
  if (/thunder/.test(s)) return 95;
  if (/sleet/.test(s)) return 68;
  if (/snow/.test(s)) return [71, 73, 75][guc];
  if (/rainshowers/.test(s)) return [80, 81, 82][guc];
  if (/rain/.test(s)) return [61, 63, 65][guc];
  if (/fog/.test(s)) return 45;
  if (/^clearsky/.test(s)) return 0;
  if (/^fair/.test(s)) return 1;
  if (/^partlycloudy/.test(s)) return 2;
  return 3;
}
function ofsetSn(tz, ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric" }).formatToParts(new Date(ms)).map(x => [x.type, Number(x.value)]));
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - ms) / 60000) * 60;
}
function metCevir(j, tz, simdiMs) {
  const s = j && j.properties && j.properties.timeseries;
  if (!s || s.length < 12) throw new Error("Yedek kaynak yanıtı beklenmedik");
  const T = s.map(x => Date.parse(x.time) / 1000), t0 = T[0], n = Math.floor((Math.min(T[T.length - 1], t0 + 4 * GUN) - t0) / SAAT) + 1;
  const h = { time: Array.from({ length: n }, (_, i) => t0 + i * SAAT) };
  const alan = { temperature_2m: ["air_temperature", 1], relative_humidity_2m: ["relative_humidity", 1], dew_point_2m: ["dew_point_temperature", 1], apparent_temperature: ["apparent_air_temperature", 1], pressure_msl: ["air_pressure_at_sea_level", 1], wind_speed_10m: ["wind_speed", 3.6], wind_direction_10m: ["wind_from_direction", 1] };
  for (const k of [...Object.keys(alan), "precipitation", "weather_code"]) h[k] = Array(n).fill(null);
  s.forEach((x, k) => {
    const i = (T[k] - t0) / SAAT, d = x.data.instant.details, ad = k + 1 < s.length ? Math.max(1, (T[k + 1] - T[k]) / SAAT) : 1;
    const bir = x.data.next_1_hours, blok = bir || x.data.next_6_hours, sonra = s[k + 1] && s[k + 1].data.instant.details;
    for (let a = 0; a < ad && i + a < n; a++) {
      for (const [ad2, [kay, c]] of Object.entries(alan)) {
        const v = d[kay], w = sonra ? sonra[kay] : v;
        if (v == null) continue;
        h[ad2][i + a] = (kay === "wind_from_direction" || w == null ? v : v + (w - v) * a / ad) * c;
      }
      if (blok) {
        h.precipitation[i + a] = ((blok.details && blok.details.precipitation_amount) || 0) / (bir ? 1 : 6);
        h.weather_code[i + a] = metKodu(blok.summary && blok.summary.symbol_code);
      }
    }
  });
  const yuk = (j.geometry && j.geometry.coordinates && j.geometry.coordinates[2]) || 0, of = ofsetSn(tz, simdiMs);
  let k = h.time.findIndex(t => t * 1000 >= simdiMs - 3600000); if (k < 0) k = 0;
  const current = Object.fromEntries([...Object.keys(alan), "weather_code"].map(a => [a, h[a][k]]));
  current.surface_pressure = current.pressure_msl == null ? null : current.pressure_msl * Math.pow(1 - 2.25577e-5 * yuk, 5.25588);
  const gun0 = Math.floor((h.time[k] + of) / GUN) * GUN - of;
  const daily = { time: [], temperature_2m_min: [], temperature_2m_max: [], precipitation_sum: [], precipitation_probability_max: [], weather_code: [] };
  for (let g = 0; g < 3; g++) {
    const b = gun0 + g * GUN, ix = h.time.map((t, i) => i).filter(i => h.time[i] >= b && h.time[i] < b + GUN && i >= k && h.temperature_2m[i] != null);
    if (!ix.length) break;
    const t = ix.map(i => h.temperature_2m[i]);
    daily.time.push(b); daily.temperature_2m_min.push(Math.min(...t)); daily.temperature_2m_max.push(Math.max(...t));
    daily.precipitation_sum.push(ix.reduce((a, i) => a + (h.precipitation[i] || 0), 0));
    daily.precipitation_probability_max.push(null);
    daily.weather_code.push(Math.max(...ix.map(i => h.weather_code[i] ?? 0)));
  }
  return { elevation: yuk, timezone: tz, utc_offset_seconds: of, current, hourly: h, daily };
}

// Cihazdaki eski tahmini bugüne taşır: "şu an" değerleri saatlik diziden okunur, geçen günler atılır
function kayitTazele(res, simdiMs) {
  const h = res.hourly, i = h.time.findIndex(t => t * 1000 >= simdiMs - 3600000);
  if (i < 0 || h.time.length - i < 12) return null;
  const current = { ...res.current };
  for (const s of ["", "_ecmwf_ifs025", "_gfs_seamless", "_icon_seamless", "_best_match"]) {
    const yeni = (h["temperature_2m" + s] || [])[i], eski = current["temperature_2m" + s];
    if (yeni != null && eski != null && current["apparent_temperature" + s] != null) current["apparent_temperature" + s] += yeni - eski;
    for (const a of ["temperature_2m", "weather_code", "pressure_msl", "wind_speed_10m"]) if ((h[a + s] || [])[i] != null) current[a + s] = h[a + s][i];
  }
  const d = res.daily, k = d.time.findIndex(t => (t + GUN) * 1000 > simdiMs);
  if (k < 0) return null;
  return { ...res, current, daily: Object.fromEntries(Object.entries(d).map(([a, v]) => [a, Array.isArray(v) ? v.slice(k) : v])) };
}

// ==== Ağ bölümü (yalnızca tarayıcıda) ====
const depo = {
  oku(k, enCokMs) { try { const c = JSON.parse(localStorage.getItem("gok_" + k)); return c && Date.now() - c.at < enCokMs ? c : null; } catch (_) { return null; } },
  yaz(k, v) { try { localStorage.setItem("gok_" + k, JSON.stringify({ at: Date.now(), v })); } catch (_) {} },
};
async function metinAl(url, ms) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { const r = await fetch(url, { signal: c.signal }); if (!r.ok) throw new Error("HTTP " + r.status); return await r.text(); } finally { clearTimeout(t); }
}
async function olcumGetir(id, gun) {
  const a = new Date(Date.now() - gun * GUN * 1000), b = new Date(Date.now() + GUN * 1000);
  const f = (d, n) => `year${n}=${d.getUTCFullYear()}&month${n}=${d.getUTCMonth() + 1}&day${n}=${d.getUTCDate()}`;
  return olcumOku(await metinAl(`https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station=${id}&data=tmpc&${f(a, 1)}&${f(b, 2)}&tz=Etc/UTC&format=onlycomma&latlon=no&missing=M&trace=T&direct=no&report_type=3&report_type=4`, 20000));
}
// Son ölçüm (10 dk önbellek): bütün Türkiye tek istekte
async function sonOlcum(id) {
  let c = depo.oku("canli", 10 * 60000);
  if (!c) {
    const j = JSON.parse(await metinAl("https://mesonet.agron.iastate.edu/api/1/currents.json?network=TR__ASOS", 12000));
    const v = {};
    for (const x of j.data || []) { const ts = Date.parse(x.utc_valid) / 1000; if (ts && typeof x.tmpf === "number") v[x.station] = { ts, t: Math.round((x.tmpf - 32) / 1.8) }; }
    depo.yaz("canli", v); c = { v };
  }
  return c.v[id] || null;
}
const oncekiTahmin = (s, gun) => metinAl(`https://previous-runs-api.open-meteo.com/v1/forecast?latitude=${s.lat}&longitude=${s.lon}&elevation=${s.yuk}&hourly=temperature_2m_previous_day1&models=${OGR_MODELLER.join(",")}&past_days=${gun}&forecast_days=1&timeformat=unixtime&timezone=GMT`, 25000).then(JSON.parse);
// Doğruluk deposunun yayımladığı MGM kayıtları (her ~3 saatte yenilenir)
const DOGRULUK = "https://emrecelikkkk.github.io/Dogruluk-/results/";
async function mgmBilgisi(n) {
  const ck = depo.oku("mgmson", 10 * 60000);
  let son = ck && ck.v;
  if (!son) { son = JSON.parse(await metinAl(DOGRULUK + "mgm-latest.json", 12000)).konumlar || {}; son = Object.fromEntries(Object.keys(son).map(k => [k, mgmOlcumleri({ konumlar: son }, k).slice(-1)[0] || null])); depo.yaz("mgmson", son); }
  const sonuc = { tur: "mgm", istasyon: n, olcum: son[n.anahtar] || null, bilgi: null, sinama: null };
  const c = depo.oku("ogrmgm2_" + n.anahtar, 12 * SAAT * 1000);
  if (c) return { ...sonuc, ...c.v };
  if (depo.oku("yokmgm_" + n.anahtar, SAAT * 1000)) return sonuc;
  try {
    const gunler = Array.from({ length: 21 }, (_, i) => new Date(Date.now() + 3 * SAAT * 1000 - i * GUN * 1000).toISOString().slice(0, 10));
    const [prev, ...dosya] = await Promise.all([oncekiTahmin(n, 21), ...gunler.map(g => metinAl(`${DOGRULUK}mgm/mgm-${g}.json`, 15000).then(JSON.parse).catch(() => null))]);
    const olcum = dosya.flatMap(d => mgmOlcumleri(d, n.anahtar)).sort((a, b) => a.ts - b.ts);
    const cift = mgmEslestir(prev, olcum), v = { bilgi: mgmOgren(cift, Date.now() / 1000, !!n.gfs), sinama: mgmSinama(cift, !!n.gfs) };
    depo.yaz("ogrmgm2_" + n.anahtar, v);
    return { ...sonuc, ...v };
  } catch (_) { depo.yaz("yokmgm_" + n.anahtar, 1); return sonuc; }
}
// Önce MGM merkez ölçümü; yoksa en yakın havalimanı. Havalimanından öğrenme yalnızca 4 km içinde ve benzer yükseklikte
// kullanılır; daha uzakta yalnızca son ölçümü, uzaklıkla azalan payla ilk saatleri düzeltir.
async function istasyonBilgisi(lat, lon) {
  const n = mgmNoktasi(lat, lon);
  let mgm = null;
  if (n) {
    mgm = await mgmBilgisi(n).catch(() => null);
    if (mgm && mgm.olcum && Date.now() / 1000 - mgm.olcum.ts < 7 * SAAT) return mgm;
    if (mgm && mgm.sinama && mgm.sinama.kullan) return mgm; // ölçüm eskiyse öğrenilen sapma yine geçerli
  }
  for (const s of yakinIstasyonlar(lat, lon, 3, 40)) {
    const olcum = await sonOlcum(s.id).catch(() => null);
    const sonuc = { tur: "metar", istasyon: s, bilgi: null, sinama: null, olcum };
    if (s.km > 4) { if (olcum) return sonuc; continue; }
    const c = depo.oku("ogr3_" + s.id, 12 * SAAT * 1000);
    if (c) return { ...sonuc, ...c.v };
    if (!depo.oku("yok_" + s.id, SAAT * 1000)) {
      try {
        const [liste, prev] = await Promise.all([olcumGetir(s.id, 45), oncekiTahmin(s, 45)]);
        const cift = eslestir(prev, saatBasi(liste)), sinama = gecmisSinama(cift), bilgi = ogren(cift, Date.now() / 1000);
        if (sinama && bilgi && sinama.hata.ogr < 4.5) { depo.yaz("ogr3_" + s.id, { bilgi, sinama }); return { ...sonuc, bilgi, sinama }; }
      } catch (_) {}
      depo.yaz("yok_" + s.id, 1);
    }
    if (olcum) return sonuc;
  }
  return mgm;
}
// Ana kaynak → yakın kayıt (3 sa) → MET Norway → eski kayıt (24 sa)
async function tahminGetir(url, lat, lon, signal) {
  try {
    const res = await fetchJsonWithTimeout(url, { signal }, 11000);
    res.hourly = yagisSaatiDuzelt(res.hourly); // yağış alanları "önceki saat" damgalıdır
    const kes = Object.fromEntries(Object.entries(res.hourly).map(([k, v]) => [k, Array.isArray(v) ? v.slice(0, 96) : v]));
    depo.yaz("son", { lat, lon, res: { ...res, hourly: kes } });
    return { res, kaynak: "ana", at: Date.now() };
  } catch (err) {
    if (signal && signal.aborted) throw err;
    const kayit = ms => {
      const c = depo.oku("son", ms);
      if (!c || kmUzaklik(lat, lon, c.v.lat, c.v.lon) > 10) return null;
      const res = kayitTazele(c.v.res, Date.now());
      return res && { res, kaynak: "kayit", at: c.at };
    };
    const yeni = kayit(3 * SAAT * 1000); if (yeni) return yeni;
    try {
      const j = await fetchJsonWithTimeout(`https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`, { signal }, 11000);
      const tr = lat > 35.8 && lat < 42.2 && lon > 25.6 && lon < 44.9;
      return { res: metCevir(j, tr ? "Europe/Istanbul" : Intl.DateTimeFormat().resolvedOptions().timeZone, Date.now()), kaynak: "met", at: Date.now() };
    } catch (_) {
      if (signal && signal.aborted) throw err;
      const eski = kayit(24 * SAAT * 1000); if (eski) return eski;
      throw err;
    }
  }
}
