// istasyon.js saf fonksiyonları: öğrenme, taşıma, yedek kaynak çevirisi (ağ gerekmez).
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const ctx = { Intl, Date, console }; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'istasyon.js'), 'utf8') + ';this.F={olcumOku,saatBasi,eslestir,ogren,gecmisSinama,istasyonlaDuzelt,gunlukKaydir,metCevir,metKodu,kayitTazele,mgmNoktasi,mgmOlcumleri,mgmEslestir,mgmOgren,mgmSinama,yakinIstasyonlar,tasimaPayi};', ctx);
const F = ctx.F; let ok = 0, bad = 0;
const t = (n, f) => { try { f(); ok++; console.log('  ✓', n); } catch (e) { bad++; console.log('  ✗', n, '\n    ', e.message); } };
const near = (a, b, e, m) => assert.ok(Math.abs(a - b) <= e, `${m || ''} ${a} ~ ${b}`);
const T0 = 1797033600, H = 3600, MM = ['ecmwf_ifs025', 'icon_seamless', 'gfs_seamless'];
// Sentetik gerçek: gün içi dalga; modeller bilinen sapmayla
const truth = ts => 8 + 5 * Math.sin((ts / H % 24 - 8) / 24 * 2 * Math.PI) + Math.sin(ts / 200000);
const nz = (i, k) => Math.sin(i * 12.9898 + k * 78.233) * 0.6;
const N = 24 * 25, time = Array.from({ length: N }, (_, i) => T0 + i * H);
const prev = b => ({ hourly: Object.fromEntries([['time', time], ...MM.map((m, k) => ['temperature_2m_previous_day1_' + m, time.map((ts, i) => truth(ts) + b[k] + nz(i, k))])]) });

t('station CSV parsed, missing dropped', () => assert.deepStrictEqual(JSON.parse(JSON.stringify(F.olcumOku('station,valid,tmpc\nLTCN,2026-12-12 00:20,5.0\nLTCN,2026-12-12 00:50,M'))), [{ ts: Date.UTC(2026, 11, 12, 0, 20) / 1000, t: 5 }]));
t('on-the-hour value interpolated, long gaps skipped', () => { const m = F.saatBasi([{ ts: H - 1200, t: 4 }, { ts: H + 1200, t: 6 }, { ts: 9 * H, t: 0 }]); near(m.get(H), 5, 1e-9); assert.strictEqual(m.size, 1); });
t('airport learning recovers known bias and is enabled', () => {
  const c = F.eslestir(prev([2, -1, 1]), new Map(time.map(x => [x, truth(x)]))); const b = F.ogren(c, T0 + N * H), s = F.gecmisSinama(c);
  near(b.ecmwf_ifs025.sapma[5], 2, 0.6); near(b.icon_seamless.sapma[5], -1, 0.5); assert.ok(s.kullan && s.hata.ogr < s.hata.karma);
});
t('learning stays off when there is nothing to learn', () => { const s = F.gecmisSinama(F.eslestir(prev([0, 0, 0]), new Map(time.map(x => [x, truth(x)])))); assert.ok(!s.kullan || s.hata.ogr < s.hata.karma - 0.02); });
t('no future data is used', () => { const c = F.eslestir(prev([2, 2, 2]), new Map(time.map(x => [x, truth(x)]))); const k = T0 + 12 * 86400; const a = F.ogren(c, k), b = F.ogren(c.map(x => x.ts > k ? { ...x, o: 99 } : x), k); assert.deepStrictEqual(JSON.stringify(a), JSON.stringify(b)); });
const olc = Array.from({ length: 24 * 8 }, (_, i) => ({ ts: T0 + 1800 + i * 3 * H })).filter(o => o.ts < T0 + 24 * 86400).map(o => ({ ...o, t: truth(o.ts) }));
t('MGM learning removes a cold bias', () => { const c = F.mgmEslestir(prev([-1.5, -1.5, 0]), olc), s = F.mgmSinama(c), b = F.mgmOgren(c, T0 + N * H); assert.ok(s.kullan, JSON.stringify(s)); near(b.sapma[3], -1.5, 0.5); });
t('GFS joins the blend only when learned with it', () => {
  const h = { time: time.slice(0, 48), temperature_2m_ecmwf_ifs025: Array(48).fill(10), temperature_2m_icon_seamless: Array(48).fill(10), temperature_2m_gfs_seamless: Array(48).fill(13) };
  const go = gfs => F.istasyonlaDuzelt(h, Array(48).fill(10), { tur: 'mgm', istasyon: { km: 0, yuk: 572 }, olcum: null, sinama: { kullan: true }, bilgi: { sapma: Array(24).fill(-1), gfs } }, 572, T0).dizi[5];
  assert.strictEqual(go(false), 11); assert.strictEqual(go(true), 12);
});
t('MGM record parsed, missing temperature dropped', () => assert.strictEqual(F.mgmOlcumleri({ konumlar: { K: { olcumler: [{ zaman: '2026-12-28T01:04:00.000Z', sicaklik: 9.2 }, { zaman: '2026-12-28T02:04:00.000Z', sicaklik: null }] } } }, 'K').length, 1));
t('city centre uses MGM, distant place does not', () => { assert.strictEqual(F.mgmNoktasi(37.59, 36.94).anahtar, 'Kahramanmaras'); assert.strictEqual(F.mgmNoktasi(39.9, 32.8), null); });
const fc = { time: time.slice(0, 48), ...Object.fromEntries(MM.map(m => ['temperature_2m_' + m, time.slice(0, 48).map(() => 10)])) }, duz10 = Array(48).fill(10);
t('fresh measurement pulls first hours and fades', () => {
  const r = F.istasyonlaDuzelt(fc, duz10, { tur: 'mgm', istasyon: { km: 0, yuk: 572 }, olcum: { ts: T0 + 5 * H, t: 13 }, bilgi: null, sinama: null }, 572, T0 + 6 * H);
  assert.strictEqual(r.dizi[2], 10); near(r.dizi[5], 13, 0.05); assert.ok(r.dizi[12] < r.dizi[6]); near(r.dizi[47], 10, 0.1); assert.ok(r.simdiFark > 2);
});
t('stale measurement is ignored', () => near(F.istasyonlaDuzelt(fc, duz10, { tur: 'mgm', istasyon: { km: 0, yuk: 572 }, olcum: { ts: T0, t: 20 } }, 572, T0 + 9 * H).simdiFark, 0, 1e-9));
t('no station -> unchanged', () => assert.strictEqual(F.istasyonlaDuzelt(fc, duz10, null, 572, T0).dizi, duz10));
t('Maraş airport share at city centre is about 0.4-0.5', () => { const s = F.yakinIstasyonlar(37.5858, 36.9371)[0]; assert.strictEqual(s.id, 'LTCN'); const p = F.tasimaPayi(s.km, 62); assert.ok(p > 0.38 && p < 0.5, String(p)); });
t('daily extreme shifts with hourly correction', () => near(F.gunlukKaydir([0, H, 2 * H], [1, 5, 3], [2, 7, 4], 0, 5.4, 'max'), 7.4, 1e-9));
const met = { geometry: { coordinates: [36.9, 37.6, 587] }, properties: { timeseries: Array.from({ length: 60 }, (_, i) => ({ time: new Date((T0 + i * H) * 1000).toISOString(), data: { instant: { details: { air_temperature: i, relative_humidity: 80, dew_point_temperature: 1, apparent_air_temperature: i - 2, air_pressure_at_sea_level: 1015, wind_speed: 10, wind_from_direction: 90 } }, next_1_hours: { summary: { symbol_code: i === 3 ? 'lightrain' : 'clearsky_night' }, details: { precipitation_amount: i === 3 ? 0.4 : 0 } } } })) } };
t('MET Norway converted, missing fields stay missing', () => {
  const r = F.metCevir(met, 'Europe/Istanbul', (T0 + 600) * 1000);
  assert.strictEqual(r.current.temperature_2m, 0); assert.strictEqual(r.current.wind_speed_10m, 36); assert.strictEqual(r.hourly.precipitation[3], 0.4); assert.strictEqual(r.hourly.weather_code[3], 61);
  assert.strictEqual(r.utc_offset_seconds, 10800); assert.strictEqual(r.hourly.precipitation_probability, undefined); assert.strictEqual(r.daily.precipitation_probability_max[0], null); assert.strictEqual(r.daily.temperature_2m_max[0], 20);
});
t('symbols map to WMO codes', () => assert.deepStrictEqual(['heavysnow', 'sleet', 'rainandthunder', 'lightrainshowers_day', 'cloudy', 'fair_day'].map(F.metKodu).join(), '75,68,95,80,3,1'));
t('saved forecast is moved to now', () => { const r = F.kayitTazele({ current: { temperature_2m: 1, apparent_temperature: 0 }, hourly: { time: time.slice(0, 48), temperature_2m: time.slice(0, 48).map((_, i) => i) }, daily: { time: [T0, T0 + 86400], temperature_2m_max: [1, 2] } }, (T0 + 26 * H) * 1000); assert.strictEqual(r.current.temperature_2m, 25); assert.strictEqual(r.current.apparent_temperature, 24); assert.strictEqual(r.daily.temperature_2m_max[0], 2); });
console.log(`\n${ok} passed, ${bad} failed`); process.exit(bad ? 1 : 0);
