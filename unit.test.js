// Birim testleri: core.js içindeki saf fonksiyonlar (DOM gerekmez).
const fs = require('fs'), vm = require('vm'), path = require('path'), assert = require('assert');
const src = fs.readFileSync(path.join(__dirname, '..', 'core.js'), 'utf8');
const ctx = {}; vm.createContext(ctx);
vm.runInContext(src + '\n;this.__e={' + [
  'escHtml','stdSurfacePressure','classifySurfacePressure','fmtTime','fmtDay','nearTermSummary',
  'describeNearTerm','snowPhaseMessage','memberKeys','alignEnsemble','ensembleRainProb','lapseDelta','aqiCategory'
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

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
