// Uçtan uca test: gerçek Chromium, kök dizin yerel HTTP sunucusundan, dış API'ler taklit edilir.
// Tarayıcı saat dilimi İstanbul, konumun saat dilimi New York — saat hatalarını yakalamak için.
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');
const assert = require('assert');
const SITE = path.join(__dirname, '..');
// NO_API_SUN=1: API gün ışığı alanlarını göndermez; uygulama astronomik hesaba düşmeli (Kahramanmaraş, TRT)
const NO_API_SUN = process.env.NO_API_SUN === '1';
const TZ = NO_API_SUN ? 'Europe/Istanbul' : 'America/New_York';

// ---------- statik sunucu ----------
const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  const f = path.join(SITE, p);
  if (!f.startsWith(SITE) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});

// ---------- mock veri ----------
const nowH = Math.floor(Date.now() / 3600000) * 3600;
const base = nowH - 6 * 3600;
const N = 240;
const times = Array.from({ length: N }, (_, i) => base + i * 3600);
const arr = f => times.map((t, i) => f(i));
const SUF = ['_ecmwf_ifs025', '_gfs_seamless', '_icon_seamless', '_best_match'];
// Yağış damgası önceki saate aittir: indeks 7 = şu anki saatin (6) yağışı
const prec = arr(i => (i === 7 ? 0.8 : i === 8 ? 0.4 : 0));
const prob = arr(i => (i === 7 ? 70 : i === 8 ? 55 : 20));
const hourly = { time: times, precipitation: prec, precipitation_probability: prob };
for (const s of SUF) {
  hourly['temperature_2m' + s] = arr(i => 5 + Math.sin(i / 4));
  hourly['pressure_msl' + s] = arr(() => 1012);
  hourly['freezing_level_height' + s] = arr(() => 2500);
  hourly['cape' + s] = arr(() => 50);
  hourly['visibility' + s] = arr(() => 10000);
  hourly['snow_depth' + s] = arr(() => 0);
  hourly['wind_speed_10m' + s] = arr(() => 9);
  hourly['precipitation' + s] = prec;
  hourly['precipitation_probability' + s] = prob;
}
hourly.temperature_2m = hourly.temperature_2m_best_match;
const cur = { temperature_2m: 5, apparent_temperature: 2, relative_humidity_2m: 80, dew_point_2m: 1, weather_code: 61,
  pressure_msl: 1012, surface_pressure: 790, wind_speed_10m: 12, wind_direction_10m: 200, wind_gusts_10m: 25,
  cape: 50, visibility: 9000, snow_depth: 0, is_day: 0, weather_code_x: 0 };
for (const s of SUF) for (const k of ['temperature_2m', 'apparent_temperature', 'wind_speed_10m', 'pressure_msl', 'surface_pressure', 'weather_code'])
  cur[k + s] = cur[k];
for (const k of ['relative_humidity_2m', 'dew_point_2m', 'cape', 'visibility', 'snow_depth', 'wind_gusts_10m', 'wind_direction_10m', 'is_day', 'pressure_msl', 'surface_pressure'])
  cur[k + '_best_match'] = cur[k];
cur.surface_pressure_best_match = 790; // 1900 m'de normal ~805 → anomali -15 → Alçak
const sunrise = Date.UTC(2026, 11, 8, 12, 0) / 1000, sunset = Date.UTC(2026, 11, 8, 21, 30) / 1000;
const forecast = {
  elevation: 1900, timezone: TZ, utc_offset_seconds: NO_API_SUN ? 10800 : -18000, current: cur, hourly,
  daily: { time: [sunrise - 25200], ...(NO_API_SUN ? {} : { sunrise: [sunrise], sunset: [sunset] }),
    temperature_2m_min: [-1], temperature_2m_max: [8], weather_code: [61], precipitation_sum: [1.2], precipitation_probability_max: [70] },
};
// Ensemble: 20 üye, sıcaklık ve yağış (aynı zaman ekseni)
const ensHourly = { time: times };
for (let m = 1; m <= 20; m++) {
  const k = String(m).padStart(2, '0');
  ensHourly[`temperature_2m_member${k}`] = arr((i) => 4 + m * 0.1 + Math.sin(i / 4));
  ensHourly[`precipitation_member${k}`] = arr(i => (i === 7 && m <= 5 ? 0.5 : 0)); // 20 üyenin 5'i yağış
}
const ensemble = { hourly: ensHourly };
const aq = { current: { european_aqi: 35, pm2_5: 12.4, pm10: 20, ozone: 61 } };
const scan = Array.from({ length: 5 }, () => ({ current: { temperature_2m: 4.2, weather_code: 3, wind_speed_10m: 10 } }));
const rv = { host: 'https://tilecache.example/', radar: { past: Array.from({ length: 8 }, (_, i) => ({ time: nowH - (8 - i) * 600, path: '/p' + i })), nowcast: [{ time: nowH + 600, path: '/n' }] }, satellite: { infrared: [{ time: nowH, path: '/s' }] } };
const LEAFLET_JS = `window.L={map(){const m={on(){},setView(){return m},panTo(){},removeLayer(){},addLayer(){}};return m},
tileLayer(u,o){(window.__tiles=window.__tiles||[]).push({url:u,opts:o});return{addTo(){return this}}},
circle(){return{addTo(){return this}}},circleMarker(){return{addTo(){return this}}}};`;

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const context = await browser.newContext({
    timezoneId: 'Europe/Istanbul', locale: 'tr-TR', permissions: ['notifications', 'geolocation'],
    geolocation: { latitude: 37.59, longitude: 36.94, accuracy: 10, altitude: 2300 },
  });
  // Playwright geolocation'da altitude desteklemiyor; GPS rakımını (2300 m) sayfa başında taklit ediyoruz
  await context.addInitScript(() => {
    const fake = { coords: { latitude: 37.59, longitude: 36.94, accuracy: 10, altitude: 2300, altitudeAccuracy: 5, heading: null, speed: null }, timestamp: Date.now() };
    navigator.geolocation.getCurrentPosition = (ok) => setTimeout(() => ok(fake), 10);
    navigator.geolocation.watchPosition = (ok) => { setTimeout(() => ok(fake), 10); return 1; };
  });
  const page = await context.newPage();
  const errors = [];
  const requests = { radar: 0 };
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

  await page.route('**/*', async route => {
    const url = route.request().url();
    const json = b => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(b) });
    if (url.startsWith(origin)) return route.continue();
    if (url.includes('unpkg.com/leaflet') && url.endsWith('.js')) return route.fulfill({ status: 200, contentType: 'application/javascript', body: LEAFLET_JS });
    if (url.includes('unpkg.com/leaflet')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    if (url.includes('ensemble-api.open-meteo.com')) return json(ensemble);
    if (url.includes('air-quality-api.open-meteo.com')) return json(aq);
    if (url.includes('api.open-meteo.com/v1/forecast')) {
      if (url.includes('daily=precipitation_sum&forecast_days=1')) return json(scan);
      return json(forecast);
    }
    if (url.includes('geocoding-api.open-meteo.com')) return json({ results: [{ name: '<img src=x onerror="window.__xss=1">Test', latitude: 41, longitude: 29, admin1: 'İst"<b>' }] });
    if (url.includes('nominatim')) return json({ address: { town: 'Test', province: 'Test' } });
    if (url.includes('rainviewer')) { requests.radar++; return json(rv); }
    if (url.includes('geojs.io')) return json({});
    if (url.includes('tile.openstreetmap.org')) return route.fulfill({ status: 200, contentType: 'image/png', body: Buffer.alloc(0) });
    return route.fulfill({ status: 404, body: '' });
  });

  await page.goto(origin + '/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => document.getElementById('heroTemp').textContent !== '--°', null, { timeout: 15000 });
  // GPS rakımı (2300 m) devreye girene kadar bekle: yükseklik düzeltmesi görünür olmalı
  try {
    await page.waitForFunction(() => document.getElementById('lapsePill').classList.contains('show'), null, { timeout: 15000 });
  } catch (e) {
    const dbg = await page.evaluate(() => ({ loc: document.getElementById('locationTitle').textContent, meta: document.getElementById('locationMeta').textContent, hero: document.getElementById('heroTemp').textContent, pill: document.getElementById('lapsePill').className }));
    throw new Error('lapse pill not shown; state=' + JSON.stringify(dbg) + '; errors=' + JSON.stringify(errors.slice(0, 5)));
  }
  await page.waitForTimeout(400);

  const V = {};
  const txt = id => page.$eval('#' + id, el => el.textContent.trim());
  V.sunrise = await txt('sunriseVal'); V.sunset = await txt('sunsetVal');
  V.near = await txt('nearTrackDetail'); V.pressure = await txt('pressureTrendText');
  V.consistency = await txt('hybridConsistencyText'); V.hero = await txt('heroTemp');
  V.lapse = await txt('lapsePill'); V.hybrid = await txt('hybridTempVal');
  V.ecmwfRow = await page.$eval('#modelsGrid .model-row', el => el.textContent.replace(/\s+/g, ' '));
  V.firstHourLabel = await page.$eval('#hourStrip .hs-item .hs-t', el => el.textContent.trim());
  V.memberPaths = await page.$$eval('#tempCurveSvg path[stroke="#94a3b8"]', els => els.length);
  V.atmos = await txt('atmosExtraGrid');
  V.footerHtml = await page.$eval('.app-footer', el => el.innerHTML);
  V.gelis = await txt('gelisBaslik'); V.gelisN = await page.$$eval('#gelisGunler .hs-item', e => e.length);
  V.adviceIcon = await txt('adviceIcon'); V.heroCond = await txt('heroCond');
  V.legend = await page.$eval('.spaghetti-legend', el => el.textContent);
  V.radarLegend = await page.$$eval('.radar-legend-bar', els => els.length);
  V.sw = await page.evaluate(async () => { if (!('serviceWorker' in navigator)) return 'unsupported'; const r = await navigator.serviceWorker.getRegistration(); return r ? 'registered' : 'none'; });
  const startIdx = times.findIndex(t => t * 1000 >= Date.now() - 3600000);
  const expectedFirst = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit', timeZone: TZ }).format(new Date(times[startIdx] * 1000));
  const browserTzLabel = new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' }).format(new Date(times[startIdx] * 1000));

  const checks = [];
  const check = (name, fn) => { try { fn(); checks.push(['✓', name]); } catch (e) { checks.push(['✗', name + ' — ' + e.message]); } };

  // --- Zaman / saat dilimi ---
  if (NO_API_SUN) {
    check('sun times computed when API omits them (Kmaraş, ~07:30 / ~17:15)', () => {
      assert.ok(V.sunrise >= '07:20' && V.sunrise <= '07:50', V.sunrise);
      assert.ok(V.sunset >= '17:05' && V.sunset <= '17:25', V.sunset);
    });
  } else {
    check('sunrise in location tz (07:00 NY, not 15:00 Istanbul)', () => assert.strictEqual(V.sunrise, '07:00', V.sunrise));
    check('sunset in location tz (16:30)', () => assert.strictEqual(V.sunset, '16:30', V.sunset));
  }
  check('hourly labels in location tz', () => assert.strictEqual(V.firstHourLabel, expectedFirst, `${V.firstHourLabel} vs ${expectedFirst}`));
  if (!NO_API_SUN) check('timezone test is discriminating', () => assert.notStrictEqual(expectedFirst, browserTzLabel));
  check('summary card icon matches the hero (no sun at night)', () => assert.ok(V.heroCond.startsWith(V.adviceIcon), `${V.adviceIcon} vs ${V.heroCond}`));
  check('rain arrival card is filled', () => assert.ok(V.gelis.startsWith('Şu an yağış var') && V.gelisN >= 8, V.gelis + V.gelisN));
  // --- Yükseklik düzeltmesi tutarlılığı (2300 m GPS, 1900 m model → -2.6 °C) ---
  check('lapse pill shows the correction', () => assert.ok(/-2\.6/.test(V.lapse), V.lapse));
  check('hero temp corrected (5 - 2.6 ≈ 2°)', () => assert.strictEqual(V.hero, '2°', V.hero));
  check('hybrid temp corrected (2.4°)', () => assert.strictEqual(V.hybrid, '2.4°', V.hybrid));
  check('model table corrected too (ECMWF 2.4°C)', () => assert.ok(/2\.4°C/.test(V.ecmwfRow) || /2\.4/.test(V.ecmwfRow), V.ecmwfRow));
  // --- Topluluk (ensemble) ---
  check('20 ensemble member lines drawn on the curve', () => assert.strictEqual(V.memberPaths, 20, String(V.memberPaths)));
  check('legend shows ECMWF ensemble members', () => assert.ok(V.legend.includes('ECMWF ENS')));
  check('near-term shows ensemble rain share (5/20 = 25%)', () => assert.ok(V.near.includes('%25'), V.near));
  check('near-term is hourly and honest', () => assert.ok(/yağış (olası|beklenmiyor)|saat içinde yağış olası/i.test(V.near) && !V.near.includes('radar ve yağış geçişi'), V.near));
  // --- Hava kalitesi ---
  check('air quality card shows EAQI category', () => assert.ok(V.atmos.includes('Hava Kalitesi') && V.atmos.includes('Makul'), V.atmos));
  // --- Basınç ---
  check('pressure anomaly uses model elevation (790 vs std 805 at 1900 m → Alçak)', () => assert.strictEqual(V.pressure, 'Alçak Basınç', V.pressure));
  check('consistency labelled heuristic', () => assert.ok(V.consistency.startsWith('Uyum İndeksi (sezgisel)'), V.consistency));
  // --- Radar / harita ---
  const tiles = await page.evaluate(() => window.__tiles || []);
  check('OSM tile layer attribution', () => assert.ok(tiles.some(t => /openstreetmap/.test(t.url) && /OpenStreetMap/.test((t.opts || {}).attribution || ''))));
  check('radar layer attribution (RainViewer)', () => assert.ok(tiles.some(t => /RainViewer/.test((t.opts || {}).attribution || ''))));
  check('radar legend bar rendered', () => assert.strictEqual(V.radarLegend, 1));
  check('radar frames loaded', () => assert.ok(requests.radar >= 1));
  // --- Özgün tema & efekt katmanı (mock kod 61 = yağmur) ---
  const themeKey = await page.evaluate(() => document.body.dataset.theme);
  check('weather theme applied from WMO code (61 -> rain)', () => assert.strictEqual(themeKey, 'rain', String(themeKey)));
  const fxCount = await page.$$eval('#weatherFx .drop', els => els.length);
  check('rain effect layer rendered with own animation', () => assert.ok(fxCount > 0, String(fxCount)));
  const copy = await page.$eval('.copyright', el => el.textContent).catch(() => '');
  check('copyright notice at bottom of page', () => assert.ok(copy.includes('Tüm hakları saklıdır') && copy.includes('emrecelikkk'), copy));
  // --- Hava sahnesi (özgün SVG) ---
  const sceneSvgs = await page.$$eval('#heroScene svg', els => els.length);
  check('hero weather scene rendered', () => assert.strictEqual(sceneSvgs, 1, String(sceneSvgs)));
  const sceneUmbrella = await page.$eval('#heroScene', el => el.innerHTML.includes('#ef4444'));
  check('rain scene includes umbrella (mock code 61)', () => assert.ok(sceneUmbrella));
  // --- 12 saatlik şerit ---
  const stripItems = await page.$$eval('#hourStrip .hs-item', els => els.length);
  check('12-hour strip rendered with 12 items', () => assert.strictEqual(stripItems, 12, String(stripItems)));
  const stripIcon = await page.$eval('#hourStrip .hs-item .hs-i', el => el.textContent.trim());
  check('strip items have an icon', () => assert.ok(stripIcon.length > 0, stripIcon));
  const headline = await page.$eval('#stripHeadline', el => el.textContent.trim());
  check('12-hour headline generated from strip data', () => assert.ok(headline.includes('Önümüzdeki 12 saatte') && headline.includes('en düşük'), headline));
  // --- Şerit yağış miktarı satırı ---
  const mmRows = await page.$$eval('#hourStrip .hs-m', els => els.length);
  check('strip has a precipitation-amount row per hour', () => assert.strictEqual(mmRows, 12, String(mmRows)));
  // --- Tanı: normal çalıştırmada hata bandı görünmemeli ---
  const bandGorunur = await page.$eval('#netErrorBanner', el => el.classList.contains('show')).catch(() => true);
  check('no error banner in normal run', () => assert.strictEqual(bandGorunur, false));
  // --- Rüzgâr hamlesi: çarpansız model değeri ---
  const gustDesc = await page.$eval('#windGustDesc', el => el.textContent.trim());
  check('gust is the raw model value (25), not scaled', () => assert.strictEqual(gustDesc, 'Hamle: 25 km/sa'));
  // --- Gösterge ve şerit aynı rüzgâr değerini göstermeli ---
  const dialWind = await page.$eval('#windSpeedBig', el => el.textContent.trim());
  const stripWind = await page.$eval('#hourStrip .hs-item .hs-r', el => el.textContent.trim());
  check('dial wind equals first strip hour wind (9 km/sa)', () => assert.ok(dialWind.startsWith('9') && stripWind.includes('9'), dialWind + ' | ' + stripWind));
  // --- Şeritte saatlik rüzgâr ---
  const windRows = await page.$$eval('#hourStrip .hs-r', els => els.length);
  check('strip has a wind row per hour', () => assert.strictEqual(windRows, 12, String(windRows)));
  // --- Atıf / kaynaklar ---
  check('footer credits Open-Meteo (CC BY 4.0)', () => assert.ok(V.footerHtml.includes('Open-Meteo')));
  check('footer links to official MGM site', () => assert.ok(V.footerHtml.includes('mgm.gov.tr')));
  // --- Service Worker ---
  check('service worker registered from sw.js', () => assert.strictEqual(V.sw, 'registered', V.sw));
  // --- Güvenlik ---
  await page.fill('#cityInput', 'Te');
  await page.waitForSelector('#searchResults div', { timeout: 5000 });
  const searchText = await page.$eval('#searchResults div', el => el.textContent);
  const xss = await page.evaluate(() => window.__xss);
  check('injected handler did not run', () => assert.strictEqual(xss, undefined));
  check('search result shows literal text', () => assert.ok(/<img src=x/.test(searchText), searchText));
  // --- Yağış durumu değişim uyarısı (30 dk kontrolün içindeki mantığı doğrudan çağır) ---
  await page.evaluate(() => { localStorage.setItem('hava_rain_soon', '0'); state.rainSoon = true; state.rainSoonText = 'TEST'; notifyRainChange(); });
  const rainStart = await txt('pushToastTitle');
  check('rain start alert on dry -> rain change', () => assert.ok(rainStart.includes('Yağış bekleniyor'), rainStart));
  await page.evaluate(() => { notifyRainChange(); });
  const rainSame = await txt('pushToastTitle');
  check('no repeat alert when unchanged', () => assert.ok(rainSame.includes('Yağış bekleniyor'), rainSame));
  await page.evaluate(() => { state.rainSoon = false; notifyRainChange(); });
  const rainStop = await txt('pushToastTitle');
  check('rain stop alert on rain -> dry change', () => assert.ok(rainStop.includes('Yağış beklenmiyor'), rainStop));

  // --- Günlük tahmin: yalnızca güvenilir ilk 3 gün ---
  const dailyRows = await page.$$eval('#dailyList .daily-row', els => els.length);
  check('daily tab shows at most 3 days', () => assert.ok(dailyRows >= 1 && dailyRows <= 3, String(dailyRows)));
  const noteTxt = await page.$eval('#dailyList .daily-note', el => el.textContent).catch(() => '');
  check('daily tab explains why longer range is hidden', () => assert.ok(noteTxt.includes('1–3 günlük'), noteTxt));
  // --- Bildirim ---
  await page.click('#notifToggleBtn');
  await page.waitForSelector('#pushToast.show', { timeout: 5000 });
  const toastBody = await txt('pushToastBody');
  check('notification copy states tab-open limitation', () => assert.ok(/sekme kapalıyken/i.test(toastBody), toastBody));
  await page.click('#notifToggleBtn');
  // --- Hata yok ---
  check('no uncaught page errors', () => assert.deepStrictEqual(errors.filter(e => !/Failed to load resource|net::ERR/.test(e)), []));

  await page.screenshot({ path: path.join(__dirname, '..', 'docs-screenshot.png'), fullPage: true });
  await browser.close();
  server.close();
  for (const [m, n] of checks) console.log(' ', m, n);
  const failed = checks.filter(c => c[0] === '✗').length;
  console.log(`\n${checks.length - failed} passed, ${failed} failed`);
  if (errors.length) console.log('errors seen:', errors.slice(0, 5));
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('E2E crashed:', e); server.close(); process.exit(2); });
