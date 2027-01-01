// Birim testleri: core.js içindeki saf fonksiyonlar (DOM gerekmez).
const fs = require('fs'), vm = require('vm'), path = require('path'), assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '..', 'core.js'), 'utf8');
const ctx = { Date }; vm.createContext(ctx);
vm.runInContext(src + '\n;this.__e={' + [
  'escHtml','stdSurfacePressure','classifySurfacePressure','fmtTime','fmtDay','nearTermSummary',
  'describeNearTerm','snowPhaseMessage','memberKeys','alignEnsemble','ensembleRainProb','lapseDelta','aqiCategory','sunTimesUTC','rainSoonFlag','rainChangeEvent','rainSoonHyst','themeFor','visibilityClass','strongSnowPhaseFlag','filterAdviceMsgs','tavsiyeTuru','yagisGunleri','yagisGelisi','tutarliYagisKodu','kisaYakinTakip','saatSimgesi','saatlikSerit','onOnRiviBasligi','heroSimgesi','mmEtiket','yagisSaatiDuzelt','yukseklikDuzeltmesi','karmaAgirlikliDeger','dogrulukPayi','karmaDizi','yagisPenceresi','yagisCumlesi','radarDbz','radarOzeti','metarYagis','simdikiYagis','olcumKuru','sisKodu'
].join(',') + '};', ctx);
const F = ctx.__e;
// vm bağlamındaki diziler farklı realm'de; karşılaştırmadan önce düz JSON'a çevir
const plain = x => JSON.parse(JSON.stringify(x));
let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; console.log('  ✓', name); } catch (e) { fail++; console.log('  ✗', name, '\n    ', e.message); } };

console.log('escHtml');
t('escapes tags, quotes and ampersands', () => assert.strictEqual(F.escHtml(`<img src=x onerror="a">&'`), '&lt;img src=x onerror=&quot;a&quot;&gt;&amp;&#39;'));
t('handles null/undefined', () => assert.strictEqual(F.escHtml(undefined), ''));

console.log('pressure');
t('sea level standard = 1013.25 hPa', () => assert.ok(Math.abs(F.stdSurfacePressure(0) - 1013.25) < 1e-6));
t('1900 m standard ≈ 805 hPa', () => assert.ok(Math.abs(F.stdSurfacePressure(1900) - 805) < 1.5));
t('normal station pressure at altitude is not "low"', () => assert.strictEqual(F.classifySurfacePressure(805, 1900).label, 'Normal Basınç'));
t('genuine low at altitude is "low"', () => assert.strictEqual(F.classifySurfacePressure(790, 1900).label, 'Alçak Basınç'));
t('high at sea level is "high"', () => assert.strictEqual(F.classifySurfacePressure(1030, 0).label, 'Yüksek Basınç'));

console.log('time formatting');
t('fmtTime respects explicit zone (NY)', () => assert.strictEqual(F.fmtTime(Date.UTC(2026, 11, 8, 12, 0), 'America/New_York'), '07:00'));
t('fmtTime respects Istanbul zone', () => assert.strictEqual(F.fmtTime(Date.UTC(2026, 11, 8, 12, 0), 'Europe/Istanbul'), '15:00'));
t('fmtDay unix value uses location zone', () => assert.ok(F.fmtDay(Date.UTC(2026, 11, 8, 5, 0) / 1000, 'America/Los_Angeles').includes('7')));
t('fmtDay ISO string does not shift the day', () => assert.ok(F.fmtDay('2026-12-08').includes('8')));

console.log('near-term summary');
t('rain now -> onset 0', () => {
  const s = F.nearTermSummary([0.5, 0.2, 0], [70, 40, 10], 0, 2, 40);
  assert.strictEqual(s.onset, 0); assert.strictEqual(s.sum, 0.7); assert.strictEqual(s.maxProb, 70);
  assert.ok(F.describeNearTerm(s).startsWith('Yağış bekleniyor'));
});
t('rain in one hour -> onset 1', () => assert.ok(F.describeNearTerm(F.nearTermSummary([0, 1.2], [10, 60], 0, 2, 40)).startsWith('1 saat sonra')));
t('no rain -> onset -1', () => assert.ok(F.describeNearTerm(F.nearTermSummary([0, 0], [5, 20], 0, 2, 40)).includes('beklenmiyor')));
t('only next 2 hours counted (not daily total)', () => {
  const s = F.nearTermSummary([0, 0, 9, 9, 9], [0, 0, 90, 90, 90], 0, 2, 40);
  assert.strictEqual(s.sum, 0); assert.strictEqual(s.onset, -1);
});
t('index near array end is clipped', () => assert.strictEqual(F.nearTermSummary([0.3], [50], 0, 2, 40).sum, 0.3));
t('empty input -> null + message', () => { assert.strictEqual(F.nearTermSummary([], [], 5, 2, 40), null); assert.strictEqual(F.describeNearTerm(null), 'Sonraki saatler için veri yok'); });

console.log('snow phase message');
t('izoterm above site says metres above', () => assert.ok(F.snowPhaseMessage(2100, 1900, 1).includes('yalnızca 200 m üzerinde')));
t('izoterm below site says metres below', () => { const m = F.snowPhaseMessage(1500, 1900, 5); assert.ok(m.includes('400 m altında'), m); assert.ok(!m.includes('üzerinde'), m); });
t('izoterm exactly at site still warns', () => assert.ok(F.snowPhaseMessage(1900, 1900, 2).includes('yalnızca 0 m üzerinde')));

console.log('ensemble');
const ens = {
  time: [100, 200, 300],
  temperature_2m: [0, 0, 0],
  temperature_2m_member01: [1, 2, 3], temperature_2m_member02: [4, 5, 6],
  precipitation_member01: [0, 0.3, 0], precipitation_member02: [0, 0, 0],
};
t('memberKeys finds only member keys, sorted', () => assert.deepStrictEqual(plain(F.memberKeys(ens, 'temperature_2m')), ['temperature_2m_member01', 'temperature_2m_member02']));
t('alignEnsemble maps by timestamp (handles shifted/missing times)', () => {
  const aligned = F.alignEnsemble(ens, 'temperature_2m', [200, 999, 100]);
  assert.strictEqual(aligned.length, 2);
  assert.deepStrictEqual(aligned[0].slice(0, 1), [2]);      // t=200 -> 2
  assert.ok(Number.isNaN(aligned[0][1]));                   // t=999 missing -> NaN
  assert.strictEqual(aligned[0][2], 1);                     // t=100 -> 1
});
t('alignEnsemble returns [] without data', () => assert.deepStrictEqual(plain(F.alignEnsemble(null, 'temperature_2m', [1])), []));
t('ensembleRainProb counts members with >=0.2 mm in window', () => {
  const aligned = F.alignEnsemble(ens, 'precipitation', [100, 200, 300]);
  assert.strictEqual(F.ensembleRainProb(aligned, 0, 2, 0.2), 50); // member01 0.3 wet, member02 dry
  assert.strictEqual(F.ensembleRainProb(aligned, 2, 1, 0.2), 0);
});
t('ensembleRainProb null without members', () => assert.strictEqual(F.ensembleRainProb([], 0), null));

console.log('lapse rate');
t('no correction under 150 m difference', () => assert.strictEqual(F.lapseDelta(100), 0));
t('negative altitude diff -> warmer at model? (lift cools): +', () => assert.strictEqual(F.lapseDelta(-400), 2.6));
t('higher GPS altitude -> colder by 6.5 °C/km', () => assert.strictEqual(F.lapseDelta(1000), -6.5));

console.log('air quality');
t('EAQI bands', () => {
  assert.strictEqual(F.aqiCategory(15).label, 'İyi');
  assert.strictEqual(F.aqiCategory(35).label, 'Makul');
  assert.strictEqual(F.aqiCategory(55).label, 'Orta');
  assert.strictEqual(F.aqiCategory(75).label, 'Kötü');
  assert.strictEqual(F.aqiCategory(95).label, 'Çok Kötü');
  assert.strictEqual(F.aqiCategory(140).label, 'Aşırı Kötü');
});
t('missing AQI is handled', () => assert.strictEqual(F.aqiCategory(NaN).label, 'Veri yok'));

console.log('sun times (astronomical)');
const hm = (ms, tz) => new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit', timeZone: tz }).format(new Date(ms));
const inRange = (ms, from, to, tz) => { const s = hm(ms, tz); return s >= from && s <= to; };
t('Kahramanmaraş 8 Aralık: doğuş ~07:30, batış ~17:15 (TRT)', () => {
  const r = F.sunTimesUTC(37.59, 36.94, Date.UTC(2026, 11, 8, 12));
  assert.ok(inRange(r.rise, '07:20', '07:45', 'Europe/Istanbul'), hm(r.rise, 'Europe/Istanbul'));
  assert.ok(inRange(r.set, '17:05', '17:25', 'Europe/Istanbul'), hm(r.set, 'Europe/Istanbul'));
});
t('İstanbul 21 Haziran: doğuş ~05:30, batış ~20:40 (TRT)', () => {
  const r = F.sunTimesUTC(41.01, 28.98, Date.UTC(2026, 5, 21, 12));
  assert.ok(inRange(r.rise, '05:20', '05:40', 'Europe/Istanbul'), hm(r.rise, 'Europe/Istanbul'));
  assert.ok(inRange(r.set, '20:30', '20:50', 'Europe/Istanbul'), hm(r.set, 'Europe/Istanbul'));
});
t('equator at equinox: rise ~06:00 UTC, set ~18:00 UTC', () => {
  const r = F.sunTimesUTC(0, 0, Date.UTC(2026, 2, 20, 12));
  assert.ok(Math.abs(r.rise - Date.UTC(2026, 2, 20, 6, 0)) < 15 * 60000);
  assert.ok(Math.abs(r.set - Date.UTC(2026, 2, 20, 18, 0)) < 15 * 60000);
});
t('east longitude: solar noon earlier in UTC than at Greenwich', () => {
  const east = F.sunTimesUTC(0, 90, Date.UTC(2026, 2, 20, 12)), west = F.sunTimesUTC(0, -90, Date.UTC(2026, 2, 20, 12));
  assert.ok(east.rise < west.rise);
});
t('polar night returns null', () => assert.strictEqual(F.sunTimesUTC(80, 0, Date.UTC(2026, 11, 8, 12)), null));

console.log('rain change alerts');
t('rainSoonFlag: hourly onset within 2h -> true', () => assert.strictEqual(F.rainSoonFlag({ onset: 1 }, null), true));
t('rainSoonFlag: ensemble share above threshold -> true', () => assert.strictEqual(F.rainSoonFlag({ onset: -1 }, 55), true));
t('rainSoonFlag: neither -> false', () => assert.strictEqual(F.rainSoonFlag({ onset: -1 }, 10), false));
t('rainChangeEvent: first record never notifies', () => assert.strictEqual(F.rainChangeEvent(null, true), null));
t('rainChangeEvent: dry -> rain = start', () => assert.strictEqual(F.rainChangeEvent('0', true), 'start'));
t('rainChangeEvent: rain -> dry = stop', () => assert.strictEqual(F.rainChangeEvent('1', false), 'stop'));
t('rainChangeEvent: unchanged -> no alert (no spam)', () => { assert.strictEqual(F.rainChangeEvent('1', true), null); assert.strictEqual(F.rainChangeEvent('0', false), null); });

t('rainSoonHyst: flapping 35-40-45 does not toggle repeatedly', () => {
  const series = [35, 40, 35, 40, 45, 40, 35, 40, 35, 45, 40];
  let on = false, alerts = 0, prev = null;
  for (const p of series) {
    on = F.rainSoonHyst(on, { onset: -1 }, p);
    const ev = F.rainChangeEvent(prev === null ? null : (prev ? '1' : '0'), on);
    if (ev) alerts++;
    prev = on;
  }
  assert.ok(alerts <= 1, 'alerts=' + alerts);
});
t('rainSoonHyst: stays on until below off-threshold', () => {
  assert.strictEqual(F.rainSoonHyst(true, { onset: -1 }, 30), true);
  assert.strictEqual(F.rainSoonHyst(true, { onset: -1 }, 20), false);
  assert.strictEqual(F.rainSoonHyst(false, { onset: -1 }, 30), false);
});
console.log('weather theme');
t('clear day / night', () => { assert.strictEqual(F.themeFor(0, 1), 'clear_day'); assert.strictEqual(F.themeFor(0, 0), 'clear_night'); });
t('snow codes (incl. showers)', () => { assert.strictEqual(F.themeFor(71, 1), 'snow'); assert.strictEqual(F.themeFor(86, 0), 'snow'); });
t('rain codes incl. showers', () => { assert.strictEqual(F.themeFor(61, 1), 'rain'); assert.strictEqual(F.themeFor(82, 1), 'rain'); });
t('fog and thunderstorm', () => { assert.strictEqual(F.themeFor(45, 1), 'fog'); assert.strictEqual(F.themeFor(95, 1), 'storm'); });
t('missing code falls back to cloudy', () => assert.strictEqual(F.themeFor(undefined, 1), 'cloudy'));

console.log('visibility');
t('visibility bands in meters', () => { assert.strictEqual(F.visibilityClass(500), 'fog'); assert.strictEqual(F.visibilityClass(3000), 'mist'); assert.strictEqual(F.visibilityClass(10000), 'open'); });
t('missing visibility is NOT assumed open', () => { assert.strictEqual(F.visibilityClass(undefined), 'none'); assert.strictEqual(F.visibilityClass(null), 'none'); assert.strictEqual(F.visibilityClass(NaN), 'none'); });
t('boundary: exactly 1000 m is mist, not fog', () => assert.strictEqual(F.visibilityClass(1000), 'mist'));

console.log('snow phase consistency');
t('drizzle at +1 C with freezing level below site is NOT snow (was the bug)', () => assert.strictEqual(F.strongSnowPhaseFlag(true, -55, 1), false));
t('real freezing surface (-1 C) with precip is snow', () => assert.strictEqual(F.strongSnowPhaseFlag(true, -55, -1), true));
t('no precipitation -> never snow phase', () => assert.strictEqual(F.strongSnowPhaseFlag(false, -55, -3), false));
t('freezing level far above site -> not snow phase', () => assert.strictEqual(F.strongSnowPhaseFlag(true, 300, -3), false));

t('izoterm below site but surface +1 C -> boundary message, not snow', () => {
  const m = F.snowPhaseMessage(1100, 1144, 1); assert.ok(m.includes('Sınır durumu'), m); assert.ok(!m.includes('Kar Yağışı'), m);
});
t('izoterm below site and surface below 0 -> snow message', () => assert.ok(F.snowPhaseMessage(1100, 1144, -2).includes('Kar Yağışı Uyarısı')));
console.log('advice filter');
t('regional names removed everywhere', () => assert.deepStrictEqual(F.filterAdviceMsgs(['Be ya, Trakya\'ya yağmur var', 'Sıcak çorba'], 'rain', 5), ['Sıcak çorba']));
t('snow phrases removed outside snow category', () => assert.deepStrictEqual(F.filterAdviceMsgs(['Lapa lapa karlı; kalın giyin', 'Serin, rüzgarlı'], 'cold', 2), ['Serin, rüzgarlı']));
t('snow phrases kept in snow category', () => assert.strictEqual(F.filterAdviceMsgs(['Lapa lapa karlı; kalın giyin'], 'snow', -2).length, 1));
t('harsh cold phrase removed at +2 C', () => assert.deepStrictEqual(F.filterAdviceMsgs(['Uşağum, dışarısı jilet gibi kesiyor', 'Ilık bir gün'], 'cold', 2), ['Ilık bir gün']));
t('harsh phrase kept at -6 C', () => assert.strictEqual(F.filterAdviceMsgs(['dışarısı jilet gibi kesiyor'], 'cold', -6).length, 1));
t('other regional names removed too (Sarıkamış, Kars)', () => assert.deepStrictEqual(F.filterAdviceMsgs(['Sarıkamış soğuğu gelmiş', 'Kars ayazı var', 'Sıcak çorba'], 'cold', 2), ['Sıcak çorba']));
t('freezing exaggeration removed above 0 C', () => assert.deepStrictEqual(F.filterAdviceMsgs(['Kulaklar dondu, kalın giy', 'Ilık hava'], 'cold', 1), ['Ilık hava']));
// Kahramanmaraş, 1 Ocak: 5,4°, hissedilen 2°; "ince bir ceket al yeter" yazıyordu
const HV = { kar: false, sicaklik: 5.4, hissedilen: 2, ruzgar: 3, yagis: false };
t('mild air that feels cold gets cold advice', () => { assert.strictEqual(F.tavsiyeTuru(HV), 'cold'); assert.strictEqual(F.tavsiyeTuru({ ...HV, hissedilen: 4 }), 'mild'); assert.strictEqual(F.tavsiyeTuru({ ...HV, yagis: true }), 'rain'); assert.strictEqual(F.tavsiyeTuru({ ...HV, kar: true }), 'snow'); });
t('thin clothing follows the felt temperature, ice follows the real one', () => assert.deepStrictEqual(F.filterAdviceMsgs(['ince bir ceket al yeter', 'akşam buzlanmaya dikkat', 'sıkı sarın'], 'cold', 5.4, 2), ['sıkı sarın']));
t('never returns empty list', () => assert.strictEqual(F.filterAdviceMsgs(['Trakya'], 'rain', 5).length, 1));

console.log('precipitation type consistency');
t('drizzle code with 1.1 mm/2h (0.55 mm/h) becomes Hafif Yağmur', () => assert.strictEqual(F.tutarliYagisKodu(51, 0.55), 61));
t('drizzle with heavy rate becomes Orta Yağmur', () => assert.strictEqual(F.tutarliYagisKodu(53, 3), 63));
t('light drizzle rate stays drizzle', () => assert.strictEqual(F.tutarliYagisKodu(51, 0.2), 51));
t('rain code with almost no rain becomes Hafif Çisenti', () => assert.strictEqual(F.tutarliYagisKodu(61, 0.02), 51));
t('unknown rate keeps code', () => assert.strictEqual(F.tutarliYagisKodu(61, null), 61));
t('non-precip code untouched', () => assert.strictEqual(F.tutarliYagisKodu(0, 0.6), 0));

console.log('short near-term summary');
t('no data', () => assert.strictEqual(F.kisaYakinTakip(null, null), 'Sonraki 2 saat için veri yok'));
t('rain now', () => assert.ok(F.kisaYakinTakip({ onset: 0, sum: 0.6, hours: 2 }, 25).startsWith('Önümüzdeki saatlerde yağış olası (~0,6 mm / 2 sa)')));
t('rain later', () => assert.ok(F.kisaYakinTakip({ onset: 1, sum: 0, hours: 2 }, null).startsWith('1 saat içinde yağış olası')));
t('no rain', () => assert.strictEqual(F.kisaYakinTakip({ onset: -1, sum: 0, hours: 2 }, 10), 'Sonraki 2 saatte yağış beklenmiyor • topluluk tahminlerinin yağış diyen payı: %10'));

console.log('hourly strip');
t('icons: clear day/night, rain, snow, storm', () => {
  assert.strictEqual(F.saatSimgesi(0, true), '☀️'); assert.strictEqual(F.saatSimgesi(0, false), '🌙');
  assert.strictEqual(F.saatSimgesi(61, true), '🌧️'); assert.strictEqual(F.saatSimgesi(71, false), '❄️'); assert.strictEqual(F.saatSimgesi(95, true), '⛈️');
});
t('missing code gives neutral placeholder, not a crash', () => assert.strictEqual(F.saatSimgesi(undefined, true), '•'));
t('strip builds N items from best_match keys with fallback', () => {
  const time = [0, 3600, 7200];
  const hourly = { time, temperature_2m_best_match: [5.4, 6.6, 7.2], precipitation_probability: [10, 60, 70], precipitation: [0, 0.4, 0.7], weather_code: [0, 61, 61] };
  const s = F.saatlikSerit(hourly, 0, 3, 'UTC');
  assert.strictEqual(s.length, 3);
  assert.strictEqual(s[1].yagisYuzde, 60); assert.strictEqual(s[1].sicaklik, 7); assert.strictEqual(s[1].simge, '🌧️');
});
t('strip stops at end of data', () => assert.strictEqual(F.saatlikSerit({ time: [0] }, 0, 12, 'UTC').length, 1));
t('headline: no rain', () => {
  const s = Array.from({ length: 12 }, () => ({ yagisYuzde: 5, mm: 0, sicaklik: 4, kod: 0 }));
  assert.ok(F.onOnRiviBasligi(s).startsWith('Önümüzdeki 12 saatte yağış beklenmiyor'));
});
t('headline: snow when snow code present', () => {
  const s = Array.from({ length: 12 }, (_, i) => ({ yagisYuzde: i < 3 ? 80 : 10, mm: i < 3 ? 0.5 : 0, sicaklik: -1, kod: i < 3 ? 71 : 3 }));
  const b = F.onOnRiviBasligi(s); assert.ok(b.includes('kar olası (en yüksek %80)') && b.includes('en düşük -1°C'), b);
});
t('headline: empty input', () => assert.ok(F.onOnRiviBasligi([]).includes('veri yok')));

console.log('day/night icons');
t('hero clear icon: sun by day, moon at night', () => { assert.strictEqual(F.heroSimgesi(0, true, '🌡'), '☀️'); assert.strictEqual(F.heroSimgesi(0, false, '🌡'), '🌙'); });
t('hero partly cloudy: sun-cloud by day, cloud at night', () => { assert.strictEqual(F.heroSimgesi(2, true, '?'), '⛅'); assert.strictEqual(F.heroSimgesi(2, false, '?'), '☁️'); });
t('hero: other codes keep the given default', () => assert.strictEqual(F.heroSimgesi(61, false, '🌧️'), '🌧️'));
t('hero: unknown day state assumes day', () => assert.strictEqual(F.heroSimgesi(0, null, '?'), '☀️'));
t('strip uses real day/night callback (18:00 after sunset is a moon)', () => {
  const time = [0, 3600];
  const hourly = { time, weather_code: [0, 0] };
  const s = F.saatlikSerit(hourly, 0, 2, 'UTC', () => '18:00', () => false);
  assert.strictEqual(s[0].simge, '🌙'); assert.strictEqual(s[1].simge, '🌙');
});
t('strip default (no callback) uses clock hours: 00:00 is night', () => assert.strictEqual(F.saatlikSerit({ time: [0], weather_code: [0] }, 0, 1, 'UTC')[0].simge, '🌙'));

console.log('precipitation label');
t('amount formatted with Turkish decimal comma', () => assert.strictEqual(F.mmEtiket(0.4), '0,4 mm'));
t('trace amounts are hidden', () => assert.strictEqual(F.mmEtiket(0.02), ''));
t('missing amount is hidden, not NaN', () => { assert.strictEqual(F.mmEtiket(undefined), ''); assert.strictEqual(F.mmEtiket(null), ''); });
t('larger amounts keep one decimal', () => assert.strictEqual(F.mmEtiket(12.36), '12,4 mm'));

console.log('preceding-hour timestamps');
t('precipitation and probability move one hour earlier', () => {
  const d = plain(F.yagisSaatiDuzelt({ time: [0, 3600, 7200], precipitation: [0, 2, 0], precipitation_member01: [1, 0, 3], precipitation_probability_best_match: [10, 80, 5], temperature_2m: [1, 2, 3] }));
  assert.deepStrictEqual(d.precipitation, [2, 0, null]);
  assert.deepStrictEqual(d.precipitation_member01, [0, 3, null]);
  assert.deepStrictEqual(d.precipitation_probability_best_match, [80, 5, null]);
  assert.deepStrictEqual(d.temperature_2m, [1, 2, 3]);
  assert.deepStrictEqual(d.time, [0, 3600, 7200]);
});
t('rain codes move, cloud and fog codes stay', () => assert.deepStrictEqual(plain(F.yagisSaatiDuzelt({ weather_code: [0, 45, 61, 3, 2] }).weather_code), [0, 61, 3, 3, 2]));
t('missing hourly block is tolerated', () => assert.strictEqual(F.yagisSaatiDuzelt(null), null));

console.log('hourly wind in strip');
t('strip item carries hourly wind speed (rounded km/sa)', () => {
  const s = F.saatlikSerit({ time: [0, 3600], wind_speed_10m_best_match: [6.4, 27.8], weather_code: [0, 0] }, 0, 2, 'UTC');
  assert.strictEqual(s[0].ruzgar, 6); assert.strictEqual(s[1].ruzgar, 28);
});
t('missing wind is null, not NaN', () => assert.strictEqual(F.saatlikSerit({ time: [0], weather_code: [0] }, 0, 1, 'UTC')[0].ruzgar, null));

console.log('altitude correction safety');
t('no GPS altitude -> no correction', () => assert.strictEqual(F.yukseklikDuzeltmesi(null, 5, 1000).uygulandi, false));
t('poor GPS accuracy -> no correction', () => assert.strictEqual(F.yukseklikDuzeltmesi(2300, 80, 1900).uygulandi, false));
t('missing accuracy -> no correction', () => assert.strictEqual(F.yukseklikDuzeltmesi(2300, null, 1900).uygulandi, false));
t('huge mismatch (2147 m) is rejected, not applied (regression case)', () => {
  const r = F.yukseklikDuzeltmesi(3900, 8, 1753); assert.strictEqual(r.uygulandi, false); assert.strictEqual(r.delta, 0);
});
t('reasonable reliable difference is applied', () => {
  const r = F.yukseklikDuzeltmesi(2100, 8, 1900); assert.strictEqual(r.uygulandi, true); assert.strictEqual(r.delta, -1.3);
});
t('accurate 400 m difference (mountain grid) is applied', () => { const r = F.yukseklikDuzeltmesi(2300, 5, 1900); assert.strictEqual(r.uygulandi, true); assert.strictEqual(r.delta, -2.6); });
t('small difference below 150 m is not applied', () => assert.strictEqual(F.yukseklikDuzeltmesi(1950, 5, 1900).uygulandi, false));

console.log('karma blend (skill-weighted)');
t('blend is 30% ECMWF + 70% ICON; GFS has no influence', () => assert.strictEqual(F.karmaAgirlikliDeger({ ecmwf: 10, gfs: 99, icon: 4 }), 5.8));
t('equal inputs give the same value', () => assert.strictEqual(F.karmaAgirlikliDeger({ ecmwf: 7, gfs: 7, icon: 7 }), 7));
t('missing model is re-normalized, not zero-filled', () => assert.strictEqual(F.karmaAgirlikliDeger({ ecmwf: 10, gfs: null, icon: 10 }), 10));
t('all missing -> null', () => assert.strictEqual(F.karmaAgirlikliDeger({}), null));
t('hourly blend array per index', () => {
  const h = { temperature_2m_ecmwf_ifs025: [10, 5], temperature_2m_gfs_seamless: [10, 5], temperature_2m_icon_seamless: [10, null] };
  const d = F.karmaDizi(h, 'temperature_2m'); assert.strictEqual(d[0], 10); assert.strictEqual(d[1], 5);
});
t('hourly blend returns null without model arrays', () => assert.strictEqual(F.karmaDizi({}, 'temperature_2m'), null));

console.log('nationwide weights from Doğruluk');
const PJ = { olusturma: '2026-12-29T20:00:00Z', istasyonSayisi: 50, pay: { ecmwf: 0.2, icon: 0.75, gfs: 0.05 } }, PS = Date.parse('2026-12-30T00:00:00Z');
t('valid result accepted', () => assert.deepStrictEqual(plain(F.dogrulukPayi(PJ, PS)), PJ.pay));
t('bad sums, few stations, stale or broken files are rejected', () => {
  for (const x of [null, {}, { ...PJ, pay: { ecmwf: 0.9, icon: 0.9, gfs: 0 } }, { ...PJ, pay: { ecmwf: -0.1, icon: 1.1, gfs: 0 } }, { ...PJ, pay: { ecmwf: '0.3', icon: 0.7, gfs: 0 } }, { ...PJ, istasyonSayisi: 5 }, { ...PJ, olusturma: '2026-09-01T00:00:00Z' }, { ...PJ, olusturma: 'x' }]) assert.strictEqual(F.dogrulukPayi(x, PS), null, JSON.stringify(x));
});

console.log('near-term text never contradicts the shown weather');
const kuru = { sum: 0.1, maxProb: 30, onset: -1, hours: 2, threshold: 40 };
t('drizzle now + dry-looking hours -> light rain, not "beklenmiyor"', () => { const x = F.kisaYakinTakip(kuru, 86, true); assert.ok(x.includes('hafif yağış olası') && !x.includes('beklenmiyor'), x); });
t('strong ensemble signal alone also avoids "beklenmiyor"', () => assert.ok(!F.kisaYakinTakip(kuru, 86).includes('beklenmiyor')));
t('really dry stays dry', () => assert.ok(F.kisaYakinTakip({ ...kuru, sum: 0 }, 5, false).includes('yağış beklenmiyor')));

// Erzurum, 29 Aralık: gece 01–03 karı özet cümlesinde yoktu
const mmSerit = a => a.map((mm, i) => ({ zaman: String((22 + i) % 24).padStart(2, '0') + ':00', mm }));
t('all wet spells are in the sentence', () => assert.strictEqual(F.yagisCumlesi(F.yagisPenceresi(mmSerit([0, 0, 0, .3, .7, .2, 0, 0, .1, .9, .9, .8]))), 'Yağış 01:00–03:00 ve 06:00–09:00 arası, toplam ~3,9 mm bekleniyor.'));
t('single spell sentence unchanged', () => assert.strictEqual(F.yagisCumlesi(F.yagisPenceresi(mmSerit([.1, .1, 0]))), 'Yağış 22:00–23:00 arası, toplam ~0,2 mm bekleniyor.'));
t('three spells are summarised as intermittent', () => assert.strictEqual(F.yagisCumlesi(F.yagisPenceresi(mmSerit([.1, 0, .2, 0, .3]))), 'Yağış 22:00–02:00 arası aralıklı, toplam ~0,6 mm bekleniyor.'));

// Kahramanmaraş, 30 Aralık 07:09: dışarıda sağanak, ekranda "Hafif Çisenti"
t('radar colours map to dBZ', () => { assert.strictEqual(F.radarDbz(0, 0x55, 0x88, 255), 30); assert.strictEqual(F.radarDbz(0xff, 0xaa, 0, 255), 40); assert.strictEqual(F.radarDbz(0xde, 0xd0, 0x97, 0xbe), 0); assert.strictEqual(F.radarDbz(0, 0, 0, 0), 0); });
t('radar summary: near cell seen, single noise pixel ignored', () => {
  const n = 64, v = new Uint8ClampedArray(n * n * 4), boya = (x, y) => v.set([0, 0x55, 0x88, 255], ((32 + y) * n + 32 + x) * 4);
  boya(0, 0); assert.deepStrictEqual(plain(F.radarOzeti(v, n, 1)), { nokta: 0, yakin: 0 });
  for (let i = 0; i < 4; i++) boya(-3, i); assert.deepStrictEqual(plain(F.radarOzeti(v, n, 1)), { nokta: 0, yakin: 30 });
});
t('METAR weather codes', () => { assert.strictEqual(F.metarYagis('-RA').siddet, 1); assert.strictEqual(F.metarYagis('+SHRA').siddet, 3); assert.ok(F.metarYagis('SHRA').saganak); assert.ok(F.metarYagis('SN').kar); for (const w of ['', 'VCSH', 'BR', 'FG', 'RERA']) assert.strictEqual(F.metarYagis(w), null, w); });
t('airport rain + strong cell nearby → not drizzle', () => assert.strictEqual(F.simdikiYagis(51, F.metarYagis('-RA'), { nokta: 0, yakin: 30 }, 6).kod, 63));
t('heavy echo overhead → shower', () => assert.strictEqual(F.simdikiYagis(3, null, { nokta: 40, yakin: 41 }, 12).kod, 82));
t('nearby echo alone does not claim rain', () => assert.strictEqual(F.simdikiYagis(3, null, { nokta: 0, yakin: 35 }, 12), null));
t('nothing measured → model decides', () => assert.strictEqual(F.simdikiYagis(51, null, { nokta: 0, yakin: 0 }, 6), null));
t('raining now is never followed by "yağış beklenmiyor"', () => assert.ok(F.onOnRiviBasligi([{ zaman: '07:00', yagisYuzde: 18, mm: 0, sicaklik: 5, kod: 45 }], 'olcum').startsWith('Şu an yağış var')));

// Kahramanmaraş, 30 Aralık 08:55: havalimanı ve radar kuru, ekranda "Hafif Çisenti"
t('airport and radar both dry → no model drizzle', () => assert.strictEqual(F.olcumKuru(51, true, { nokta: 0, yakin: 0 }), true));
t('one dry source, nearby echo or heavier rain is not overruled', () => { assert.ok(!F.olcumKuru(51, true, null)); assert.ok(!F.olcumKuru(51, false, { nokta: 0, yakin: 0 })); assert.ok(!F.olcumKuru(51, true, { nokta: 0, yakin: 30 })); assert.ok(!F.olcumKuru(63, true, { nokta: 0, yakin: 0 })); });
t('stray weak echo (<20 dBZ) still counts as dry', () => assert.ok(F.olcumKuru(51, true, { nokta: 16, yakin: 18 })));
t('12 h headline agrees with a 62% ensemble', () => assert.ok(F.onOnRiviBasligi([{ zaman: '09:00', yagisYuzde: 5, mm: 0, sicaklik: 6, kod: 3 }], 'topluluk').includes('çok hafif yağış olası')));
t('fog code with clear visibility becomes overcast', () => { assert.strictEqual(F.sisKodu(45, 23700), 3); assert.strictEqual(F.sisKodu(45, 600), 45); assert.strictEqual(F.sisKodu(45, null), 45); });

console.log('when does rain arrive');
// 1 Ocak 2027 Cuma 10:00 TRT; fn(model, gün, saat) -> mm
const YT0 = Date.UTC(2027, 0, 1, 7) / 1000, ySaat = (fn, kod = 61, n = 230) => {
  const time = Array.from({ length: n }, (_, i) => YT0 + i * 3600), h = { time };
  ['ecmwf_ifs025', 'icon_seamless', 'gfs_seamless'].forEach((m, k) => { h['precipitation_' + m] = time.map((t, i) => fn(k, Math.floor((i + 10) / 24), (i + 10) % 24)); h['weather_code_' + m] = time.map(() => kod); });
  return h;
};
const yaz = (fn, simdi, hafif, kod, n) => F.yagisGelisi(F.yagisGunleri(ySaat(fn, kod, n), 0, 10800), 'Europe/Istanbul', simdi, hafif);
t('Monday evening rain, all models', () => assert.deepStrictEqual(plain(yaz((k, g, s) => (g === 3 && s >= 20 ? 1 : 0))), { baslik: 'Yağış Pazartesi (4 Ocak) akşam bekleniyor.', not: '' }));
t('one model alone is not rain, but is mentioned', () => { const x = yaz((k, g) => ((g === 2 && k === 2) || (g >= 4 && g <= 6) ? 0.3 : 0)); assert.strictEqual(x.baslik, 'Yağış Salı (5 Ocak) günü geliyor gibi.'); assert.ok(x.not.includes('3 gün üst üste') && x.not.includes('Yalnızca GFS daha erken, Pazar (3 Ocak)'), x.not); });
t('far days are worded as uncertain', () => assert.ok(yaz((k, g) => (g === 7 ? 1 : 0)).baslik.includes('henüz kesin değil')));
t('dry horizon counts only days with two models', () => { assert.strictEqual(yaz((k, g) => (k > 0 && g > 5 ? null : 0)).baslik, 'Önümüzdeki 6 günde belirgin yağış görünmüyor.'); });
t('snow is called snow', () => assert.strictEqual(yaz((k, g, s) => (g === 1 && s === 8 ? 2 : 0), false, false, 73).baslik, 'Kar yarın sabah bekleniyor.'));
t('raining now → first dry day', () => assert.deepStrictEqual(plain(yaz((k, g) => (g < 2 ? 1 : 0), true)), { baslik: 'Şu an yağış var.', not: 'İlk kuru gün: Pazar (3 Ocak).' }));
t('light rain in the 12 h strip is not contradicted', () => { const x = yaz((k, g) => (g === 3 ? 1 : 0), false, true); assert.ok(x.baslik.startsWith('Belirgin yağış') && x.not.startsWith('Önümüzdeki saatlerde çok hafif'), x.not); });
t('backup source (single forecast) and no data', () => { const h = { time: ySaat(() => 0).time, precipitation: ySaat((k, g) => (g === 2 ? 1 : 0)).precipitation_ecmwf_ifs025 }; assert.ok(F.yagisGelisi(F.yagisGunleri(h, 0, 10800), 'Europe/Istanbul').baslik.startsWith('Yağış Pazar')); assert.strictEqual(F.yagisGelisi(F.yagisGunleri({}, 0, 0), 'Europe/Istanbul'), null); });

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
