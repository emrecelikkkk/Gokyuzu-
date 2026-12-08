    // Service Worker: sw.js dosyası aynı kökenden yüklenir (blob: URL'si tarayıcılarda reddedilir).
    (function registerServiceWorker() {
      const secure = location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1";
      if ("serviceWorker" in navigator && secure) {
        navigator.serviceWorker.register("sw.js").catch(() => {});
      }
    })();

    const DEFAULT_PINS = [
      { name: "Kahramanmaraş", lat: 37.5858, lon: 36.9371 }
    ];

    let savedPins = [];
    try {
      savedPins = JSON.parse(localStorage.getItem("hava_v3_pins")) || DEFAULT_PINS;
    } catch (_) { savedPins = DEFAULT_PINS; }

    let lastSavedGps = null;
    try {
      lastSavedGps = JSON.parse(localStorage.getItem("hava_last_gps"));
    } catch (_) { lastSavedGps = null; }

    const initialLoc = lastSavedGps || savedPins[0];

    let state = {
      name: initialLoc.name,
      lat: initialLoc.lat,
      lon: initialLoc.lon,
      gpsAltitude: initialLoc.altitude ?? null,
      homeLoc: lastSavedGps ? { ...lastSavedGps } : null,
      weatherCode: 3,
      isDay: 1,
      radarMode: "radar",
      lastSummary: null
    };

    let activeFetchController = null;
    let isLocating = false;

    const WMO_TR = {
      0: "Açık", 1: "Çoğunlukla Açık", 2: "Parçalı Bulutlu", 3: "Çok Bulutlu",
      45: "Sisli", 48: "Kırağılı Sis", 51: "Hafif Çisenti", 53: "Orta Çisenti",
      61: "Hafif Yağmur", 63: "Orta Yağmur", 65: "Kuvvetli Yağmur",
      71: "Hafif Kar", 73: "Orta Kar", 75: "Yoğun Kar",
      80: "Hafif Sağanak", 81: "Orta Sağanak", 82: "Şiddetli Sağanak",
      85: "Kar Sağanağı", 95: "Gök Gürültülü Fırtına"
    };
    const getWmoText = c => WMO_TR[c] || "Değişken";
    const isRain = c => (c >= 51 && c <= 67) || (c >= 80 && c <= 82) || c >= 95;
    const isSnow = c => (c >= 71 && c <= 77) || c === 85 || c === 86;
    const getWmoEmoji = c => isSnow(c) ? "❄️" : isRain(c) ? "🌧️" : (c === 0 || c === 1) ? "☀️" : c === 2 ? "⛅" : "☁️";

    async function fetchJsonWithTimeout(url, options = {}, timeoutMs = 10000) {
      const ctrl = new AbortController();
      const externalSignal = options.signal;
      if (externalSignal) {
        if (externalSignal.aborted) ctrl.abort();
        else externalSignal.addEventListener("abort", () => ctrl.abort(), { once: true });
      }
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        const res = await fetch(url, { ...options, signal: ctrl.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return await res.json();
      } finally {
        clearTimeout(timer);
      }
    }

    function renderSavedPins() {
      const bar = document.getElementById("savedPinsBar");
      bar.innerHTML = savedPins.map((p, idx) => `
        <div class="pin-chip ${Math.abs(p.lat - state.lat) < 0.01 && Math.abs(p.lon - state.lon) < 0.01 ? "active" : ""}" data-idx="${idx}">
          <span>📌 ${escHtml(p.name)}</span>
          ${savedPins.length > 1 ? `<span class="del-pin" data-del="${idx}">✕</span>` : ""}
        </div>
      `).join("");
    }

    document.getElementById("savedPinsBar").addEventListener("click", e => {
      const del = e.target.closest("[data-del]");
      if (del) {
        savedPins.splice(Number(del.dataset.del), 1);
        localStorage.setItem("hava_v3_pins", JSON.stringify(savedPins));
        renderSavedPins();
        return;
      }
      const chip = e.target.closest("[data-idx]");
      if (!chip) return;
      const p = savedPins[Number(chip.dataset.idx)];
      state.name = p.name; state.lat = p.lat; state.lon = p.lon;
      state.gpsAltitude = null;
      loadAllWeatherData();
    });

    document.getElementById("savePinBtn").addEventListener("click", () => {
      if (!savedPins.some(p => Math.abs(p.lat - state.lat) < 0.01 && Math.abs(p.lon - state.lon) < 0.01)) {
        savedPins.unshift({ name: state.name.split(",")[0], lat: state.lat, lon: state.lon });
        if (savedPins.length > 6) savedPins.pop();
        localStorage.setItem("hava_v3_pins", JSON.stringify(savedPins));
        renderSavedPins();
        showToast("⭐ Konum Kaydedildi", `${state.name} üst çubuktaki favori noktalarınıza eklendi.`);
      } else {
        showToast("ℹ️ Zaten Kayıtlı", `${state.name} favori listenizde mevcut.`);
      }
    });

    function showToast(title, body, statusMsg = "Sistem hazır") {
      const t = document.getElementById("pushToast");
      document.getElementById("pushToastTitle").textContent = title;
      document.getElementById("pushToastBody").textContent = body;
      document.getElementById("pushToastStatus").textContent = statusMsg;
      t.classList.add("show");
      clearTimeout(t._hideTimer);
      t._hideTimer = setTimeout(() => t.classList.remove("show"), 6500);
    }
    document.getElementById("pushToastClose").addEventListener("click", () => document.getElementById("pushToast").classList.remove("show"));

    async function sendWeatherNotification(tagPrefix = "auto") {
      if (!state.lastSummary) return;
      const title = `${state.lastSummary.icon} ${state.name}: ${Math.round(state.lastSummary.temp)}°`;
      const body = state.lastSummary.advice;
      if ("Notification" in window && Notification.permission === "granted") {
        try {
          const reg = navigator.serviceWorker ? await navigator.serviceWorker.getRegistration() : null;
          if (reg && reg.showNotification) {
            await reg.showNotification(title, { body, tag: `${tagPrefix}-${Date.now()}` });
          } else {
            new Notification(title, { body });
          }
        } catch (_) {}
      }
      showToast(title, body, tagPrefix === "test" ? "✓ Test bildirimi gönderildi" : "✓ 2 saatlik periyodik güncelleme");
    }

    document.getElementById("testNotifBtn").addEventListener("click", async () => {
      if ("Notification" in window && Notification.permission === "default") {
        try { await Notification.requestPermission(); } catch (_) {}
      }
      await sendWeatherNotification("test");
    });

    // Gerçek 2 Saatlik Bildirim Zamanlayıcısı
    let notifIntervalId = null;
    const TWO_HOURS_MS = 2 * 60 * 60 * 1000;

    function start2HourScheduler() {
      if (notifIntervalId) clearInterval(notifIntervalId);
      if (!localStorage.getItem("hava_notif_last_sent")) {
        localStorage.setItem("hava_notif_last_sent", String(Date.now()));
      }
      notifIntervalId = setInterval(async () => {
        if (localStorage.getItem("hava_notif_2h_enabled") !== "1") return;
        const lastSent = Number(localStorage.getItem("hava_notif_last_sent") || 0);
        if (Date.now() - lastSent >= TWO_HOURS_MS) {
          localStorage.setItem("hava_notif_last_sent", String(Date.now()));
          await loadAllWeatherData(false);
          if (state.lastLoadOk) await sendWeatherNotification("auto-2h");
        }
      }, 60 * 1000);
    }

    function stop2HourScheduler() {
      if (notifIntervalId) {
        clearInterval(notifIntervalId);
        notifIntervalId = null;
      }
    }

    document.getElementById("notifToggleBtn").addEventListener("click", async () => {
      const btn = document.getElementById("notifToggleBtn");
      const active = localStorage.getItem("hava_notif_2h_enabled") === "1";
      if (active) {
        localStorage.setItem("hava_notif_2h_enabled", "0");
        stop2HourScheduler();
        btn.classList.remove("btn-notif-active");
        btn.textContent = "🔔 2s Bildirim";
        showToast("🔕 2 Saatlik Takip Kapatıldı", "Otomatik 2 saatlik bildirimler durduruldu.", "Durum: Kapalı");
      } else {
        if ("Notification" in window && Notification.permission === "default") {
          try { await Notification.requestPermission(); } catch (_) {}
        }
        localStorage.setItem("hava_notif_2h_enabled", "1");
        localStorage.setItem("hava_notif_last_sent", String(Date.now()));
        start2HourScheduler();
        btn.classList.add("btn-notif-active");
        btn.textContent = "🔔 2s Bildirim: Açık";
        showToast("🔔 2 Saatlik Takip Açık", "Uygulama açıkken her 2 saatte bir güncel özet gösterilir. Sekme kapalıyken bildirim gelmez.", "Durum: Aktif (2 saatte bir)");
      }
    });

    if (localStorage.getItem("hava_notif_2h_enabled") === "1") {
      document.getElementById("notifToggleBtn").classList.add("btn-notif-active");
      document.getElementById("notifToggleBtn").textContent = "🔔 2s Bildirim: Açık";
      start2HourScheduler();
    }

    document.querySelectorAll(".tab-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const card = btn.closest(".card");
        card.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        card.querySelectorAll(".tab-pane").forEach(p => p.classList.remove("active"));
        document.getElementById(btn.dataset.tab).classList.add("active");
      });
    });

    function degToCompass(deg) {
      const dirs = ["K", "KKD", "KD", "DKD", "D", "DGD", "GD", "GGD", "G", "GGB", "GB", "BGB", "B", "BKB", "KB", "KKB"];
      return dirs[Math.round(deg / 22.5) % 16];
    }

    async function resolvePlaceName(lat, lon) {
      try {
        const r = await fetchJsonWithTimeout(
          `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}&accept-language=tr`,
          {},
          5000
        );
        const a = r.address || {};
        return [a.village || a.town || a.district || a.county, a.province || a.city].filter(Boolean).join(", ") || `${lat.toFixed(2)}°K, ${lon.toFixed(2)}°D`;
      } catch (_) {
        return `${lat.toFixed(2)}°K, ${lon.toFixed(2)}°D`;
      }
    }

    // 3 Kademeli Stabil Konum Alma (Hızlı Ağ -> Yüksek Hassasiyetli GPS -> IP Fallback)
    function getPositionPromise(options) {
      return new Promise((resolve, reject) => {
        if (!navigator.geolocation) return reject(new Error("Tarayıcı konum desteklemiyor"));
        navigator.geolocation.getCurrentPosition(resolve, reject, options);
      });
    }

    async function getIpFallbackLocation() {
      try {
        const d = await fetchJsonWithTimeout("https://get.geojs.io/v1/ip/geo.json", {}, 5000);
        if (d && d.latitude && d.longitude) {
          return {
            lat: +Number(d.latitude).toFixed(4),
            lon: +Number(d.longitude).toFixed(4),
            name: [d.city, d.region].filter(Boolean).join(", ") || "Ağ Konumu",
            altitude: null,
            source: "IP"
          };
        }
      } catch (_) {}
      return null;
    }

    async function acquireStableLocation(manualTrigger = true) {
      if (isLocating) return;
      isLocating = true;
      const gpsBtn = document.getElementById("gpsBtn");
      const origText = gpsBtn.textContent;
      gpsBtn.disabled = true;
      gpsBtn.textContent = "⏳ Konum...";

      try {
        let coords = null;
        let accuracyLabel = "";

        try {
          const fastPos = await getPositionPromise({
            enableHighAccuracy: false,
            timeout: 6000,
            maximumAge: 180000
          });
          coords = fastPos.coords;
          accuracyLabel = `±${Math.round(coords.accuracy)} m`;
        } catch (err1) {
          if (err1 && err1.code === 1) throw err1;
          const hiPos = await getPositionPromise({
            enableHighAccuracy: true,
            timeout: 10000,
            maximumAge: 60000
          });
          coords = hiPos.coords;
          accuracyLabel = `GPS ±${Math.round(coords.accuracy)} m`;
        }

        if (coords) {
          const lat = +coords.latitude.toFixed(4);
          const lon = +coords.longitude.toFixed(4);
          const alt = (coords.altitude != null && !Number.isNaN(coords.altitude)) ? Math.round(coords.altitude) : null;
          state.lat = lat;
          state.lon = lon;
          state.gpsAltitude = alt;
          state.name = `${lat.toFixed(2)}°K, ${lon.toFixed(2)}°D`;
          await loadAllWeatherData(true);

          const resolvedHome = { name: state.name, lat: state.lat, lon: state.lon, altitude: alt };
          state.homeLoc = resolvedHome;
          localStorage.setItem("hava_last_gps", JSON.stringify(resolvedHome));

          if (manualTrigger) {
            const altNote = alt != null ? ` • GPS Rakım: ${alt} m` : "";
            showToast("📍 Konum Güncellendi", `${state.name} (${accuracyLabel}${altNote})`, "Konum kaynağı: Cihaz GPS/Ağ");
          }
          return;
        }
      } catch (gpsErr) {
        const ipLoc = await getIpFallbackLocation();
        if (ipLoc) {
          state.lat = ipLoc.lat;
          state.lon = ipLoc.lon;
          state.gpsAltitude = null;
          state.name = ipLoc.name;
          state.homeLoc = { name: ipLoc.name, lat: ipLoc.lat, lon: ipLoc.lon, altitude: null };
          localStorage.setItem("hava_last_gps", JSON.stringify(state.homeLoc));
          await loadAllWeatherData(false);
          if (manualTrigger) {
            const reason = gpsErr && gpsErr.code === 1
              ? "Konum izni kapalı olduğu için yaklaşık ağ konumu kullanıldı."
              : "GPS sinyali alınamadı, yaklaşık ağ konumu kullanıldı.";
            showToast("🌐 Yaklaşık Konum Alındı", `${state.name} • ${reason}`, "Konum kaynağı: Ağ (IP)");
          }
        } else if (manualTrigger) {
          const errMsg = gpsErr && gpsErr.code === 1
            ? "Tarayıcı ayarlarından konum izni vermeniz gerekiyor."
            : "Konum servisine ulaşılamadı. Şehir aramayı veya haritaya tıklamayı kullanabilirsiniz.";
          showToast("⚠️ Konum Alınamadı", errMsg, "Konum hatası");
        }
      } finally {
        isLocating = false;
        gpsBtn.disabled = false;
        gpsBtn.textContent = origText;
      }
    }



    const DIALECT_DAYS = [
      {
        region: "Pazar • Trakya Ağzı",
        snow: [
          "Be ya, Trakya'ya kar inmiş; sıkı giyin kızanım, yollarda kayıp da horon tepmeyelim!",
          "Her yer bembeyaz olmuş be ya; sobayı harla, dışarı çıkacaksan botları çek ayağına!",
          "Kar yağışı başlamış mari; atkıyı bereni takmadan sakın kapıdan adım atma!",
          "Kış masalı gelmiş be ya ama zemin buz tutmuş; adımına dikkat et kızanım!",
          "Lapa lapa yağıyor be ya; sıcak çayını demle, pencereden seyretmesi pek keyifli!"
        ],
        cold: [
          "Be ya, dışarısı buzluk gibi kesiyor; lahana gibi kat kat giyin, akşam ayazına yenilme!",
          "Mari bu nasıl soğuk, kulaklar dondu; kalın montu çekmeden sokağa çıkma kızanım!",
          "Balkanlar'dan serin hava değil bildiğin buz gelmiş be ya; eldiveni bereyi unutma!",
          "Hava bayağı keskin be ya; arabada cam suyunu kontrol et, gizli buzlanmaya dikkat!",
          "Ayaz fena yokluyor kızanım; sıkı sarın, akşam serinliğine ince ceketle yakalanma!"
        ],
        wind: [
          "Be ya, poyraz bugün pek hızlı esiyor; şapkana sahip çık, ayçiçeği gibi eğilmeyelim!",
          "Mari rüzgar saç baş bırakmadı; rüzgarlığı çek, çatı ve ağaç altlarından uzak dur!",
          "Rüzgar bugün hızını alamamış be ya; balkondaki hafif eşyaları içeri al kızanım!",
          "Sert esiyor be ya; açık alanda yürürken yelken açmamaya dikkat et!",
          "Poyraz yokluyor kızanım; kapıyı pencereyi sağlama al, tedbirli ol!"
        ],
        rain: [
          "Be ya, bulutlar musluğu açıyor; şemsiyeni evde unutursan ıslanma garantili kızanım!",
          "Mari gökyüzü karardı, yağmur kapıda; su geçirmez ayakkabıyı çek ayağına!",
          "Yağmur geliyor be ya; yollarda su birikintisine dikkat et, ıslanıp üşütme!",
          "Gökyüzü bereketli bugün kızanım; yağmurluğu yanına almadan yola çıkma!",
          "Şemsiyesiz çıkana sürpriz duş var be ya; tedbirini al da öyle çık!"
        ],
        hot: [
          "Be ya, güneş bugün mesaiyi abartmış; gölgeyi sev, bol su iç kızanım!",
          "Mari asfalt bile terliyor; açık renk kıyafet giy, öğle sıcağında güneşin altında kalma!",
          "Sıcaklık tavan yapmış be ya; suyunu yanından ayırma, serin yerden şaşma!",
          "Tam karpuz-peynir havası be ya; şapkanı gözlüğünü tak, kendini yorma!",
          "Güneş tepede kızanım; bol sıvı tüket, öğlen sıcağında gölgeyi kolla!"
        ],
        mild: [
          "Be ya, hava tam kıvamında; ne terletir ne dondurur, çık dışarı keyfini sür kızanım!",
          "Mari gökyüzü cömert davranmış; şöyle bir yürüyüş yapıp çay içmelik tam ayarında hava!",
          "Hava mis gibi be ya; ne üşütür ne bunaltır, akşam serinliğine ince bir şey al yeter!",
          "Bugün hava durumu bile güler yüzlü kızanım; planlarını hiç erteleme!",
          "Ayçiçeği gibi açtı hava be ya; temiz havanın tadını çıkar!"
        ]
      },
      {
        region: "Pazartesi • Kayseri Ağzı",
        snow: [
          "Gadasını aldığım, Erciyes'in karı şehre inmiş; nörüyon, botları çekmeden dışarı adım atma!",
          "Hava lapa lapa karlı; sucuk ekmek mangalı yakmayacaksan kalın giyin, yollarda kayıp düşme!",
          "Her yer bembeyaz olmuş gadası; sıkı sarın, ayaz kulakları yokluyor!",
          "Kar yağışı mesaiye başlamış; gadasını aldığım, atkıyı bereni tak da öyle çık!",
          "Erciyes bembeyaz gelinliğini giymiş gadası; zemin kaygan, adımına sahip çık!"
        ],
        cold: [
          "Gadasını aldığım, dışarısı buzluk gibi; lahana gibi kat kat giyin, akşam gizli buzlanmaya dikkat et!",
          "Nörüyon, bu ayazda ince ceketle gezilmez; kombiyi aç, dışarı çıkacaksan kalın montu sırtına geçir!",
          "Erciyes'ten sert esiyor gadası; eldiveni bereyi unutma, yollarda buzlanma var!",
          "Hava bayağı keskin gadasını aldığım; sıkı giyin, akşam ayazına kalma!",
          "Bugün tam mantı ve sıcak çorba havası gadası; dışarı çıkacaksan kat kat giyin!"
        ],
        wind: [
          "Gadasını aldığım, rüzgar bugün pek hırçın; şapkana sahip çık, açık alanda uçmayalım!",
          "Nörüyon, rüzgar saç baş bırakmıyor; rüzgarlığı çek, çatı ve ağaç altlarına dikkat et!",
          "Bugün rüzgar sert esiyor gadası; hafif eşyaları balkonda bırakma!",
          "Erciyes rüzgarı yokluyor gadasını aldığım; dışarıda yürürken tedbirli ol!",
          "Rüzgar bugün mesai yapıyor gadası; kapı pencereyi kontrol et!"
        ],
        rain: [
          "Gadasını aldığım, bulutlar musluğu açıyor; şemsiyeni evde unutursan ıslanma garantili!",
          "Nörüyon, yağmur kapıda; su geçirmez ayakkabıyı çek, yollarda su birikintisine dikkat et!",
          "Gökyüzü bereketli bugün gadası; yağmurluğu yanına almadan kapıdan çıkma!",
          "Şemsiyesiz çıkana sürpriz var gadasını aldığım; ıslanıp üşütme!",
          "Bulutlar toplanmış gadası; yolda takip mesafesini koru, tedbirli git!"
        ],
        hot: [
          "Gadasını aldığım, güneş bugün mesaiyi abartmış; gölgeyi sev, bol su iç!",
          "Nörüyon, asfalt bile terliyor; açık renk giyin, öğle sıcağında güneşin altında kalma!",
          "Hava fırın gibi gadası; suyunu yanından ayırma, serin yerden şaşma!",
          "Güneş tepede gadasını aldığım; şapkanı gözlüğünü tak, kendini yorma!",
          "Sıcaklık yükselmiş gadası; bol su iç, gölgeden ayrılma!"
        ],
        mild: [
          "Gadasını aldığım, hava tam kıvamında; ne terletir ne dondurur, dışarı çıkıp keyfini çıkar!",
          "Nörüyon, gökyüzü bugün cömert; şöyle bir yürüyüş yapıp çay içmelik tam ayarında hava!",
          "Hava mis gibi gadası; ne üşütür ne bunaltır, akşam serinliğine ince bir şey al yeter!",
          "Bugün hava durumu bile güler yüzlü gadasını aldığım; planlarını erteleme!",
          "Tam çarşı pazar gezmelik hava gadası; temiz havanın tadını çıkar!"
        ]
      },
      {
        region: "Salı • Erzurum Ağzı",
        snow: [
          "Dadaş, Palandöken'in karı kapıya dayanmış; kalın giyin, buzda kayıp da belini incitme!",
          "Hele bak, kar yağışı başlamış; kıtlama çayını demle, dışarı çıkacaksan botları sıkı bağla!",
          
